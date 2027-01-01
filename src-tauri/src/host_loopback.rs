// Minimal Rust loopback host for Android (and shared contract tests).
// Serves TP1 (/x/capabilities), TP2 (/x/diag), /x/store/keys, /x/store/proxy (streaming SSE), and /x/media.
#![allow(dead_code)]
use axum::{
    body::Body,
    extract::{Path, Query, State},
    http::{HeaderMap, HeaderName, HeaderValue, Method, StatusCode},
    response::{IntoResponse, Response},
    routing::{any, get, post, put},
    Json, Router,
};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    collections::{HashMap, VecDeque},
    fs,
    path::PathBuf,
    sync::{Arc, Mutex},
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};
use tokio::net::TcpListener;
use url::Url;

const POLICY_RAW: &str = include_str!("../../shared/host-policy.json");
const KEY_MARKER: &str = "ogs:";
const MAX_RECENT_EVENTS: usize = 20;
const MAX_MEDIA_HOPS: usize = 20;
const MAX_MEDIA_BYTES: usize = 100 * 1024 * 1024;

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HostPolicy {
    pub keyed_hosts: HashMap<String, String>,
    pub providers: Vec<String>,
    pub media_domains: Vec<String>,
    pub media_exact_hosts: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct DiagEvent {
    pub ts: String,
    pub op: String,
    pub kind: String,
    pub code: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub status: Option<u16>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ms: Option<u64>,
}

#[derive(Debug, Default)]
struct DiagCounters {
    proxy_ok: u64,
    proxy_err: u64,
    media_ok: u64,
    media_err: u64,
    recent_events: VecDeque<DiagEvent>,
}

#[derive(Clone)]
pub struct LoopbackState {
    pub policy: Arc<HostPolicy>,
    pub policy_hash: String,
    pub data_dir: PathBuf,
    pub session_token: Option<String>,
    pub started_at: Instant,
    pub host_ready_ms: u64,
    pub client: reqwest::Client,
    diag: Arc<Mutex<DiagCounters>>,
    keys_lock: Arc<Mutex<()>>,
}

pub fn policy_hash_hex() -> String {
    let mut hasher = Sha256::new();
    hasher.update(POLICY_RAW.as_bytes());
    let digest = hasher.finalize();
    let hex: String = digest.iter().map(|b| format!("{b:02x}")).collect();
    hex.chars().take(12).collect()
}

pub fn load_policy() -> HostPolicy {
    serde_json::from_str(POLICY_RAW).expect("invalid shared/host-policy.json")
}

fn now_iso_approx() -> String {
    let secs = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs();
    format!("{secs}")
}

fn mask_of(key: &str) -> String {
    let tail: String = key
        .chars()
        .rev()
        .take(4)
        .collect::<Vec<_>>()
        .into_iter()
        .rev()
        .collect();
    format!("{KEY_MARKER}****{tail}")
}

fn media_host_allowed(policy: &HostPolicy, hostname: &str) -> bool {
    let h = hostname.to_ascii_lowercase();
    if policy.media_exact_hosts.iter().any(|e| e.eq_ignore_ascii_case(&h)) {
        return true;
    }
    policy
        .media_domains
        .iter()
        .any(|d| h == *d || h.ends_with(&format!(".{d}")))
}

fn media_url_allowed(policy: &HostPolicy, url: &Url) -> bool {
    if url.scheme() != "https" || url.port().is_some() {
        return false;
    }
    match url.host_str() {
        Some(h) => media_host_allowed(policy, h),
        None => false,
    }
}

fn should_drop_request_header(name: &str) -> bool {
    let n = name.to_ascii_lowercase();
    matches!(
        n.as_str(),
        "host"
            | "connection"
            | "content-length"
            | "transfer-encoding"
            | "authorization"
            | "x-api-key"
            | "proxy-authorization"
            | "cookie"
            | "origin"
            | "referer"
            | "accept-encoding"
            | "keep-alive"
            | "upgrade"
    ) || n.starts_with("x-ogs")
        || n.starts_with("sec-")
}

fn should_drop_response_header(name: &str) -> bool {
    let n = name.to_ascii_lowercase();
    matches!(
        n.as_str(),
        "set-cookie"
            | "set-cookie2"
            | "content-encoding"
            | "content-length"
            | "transfer-encoding"
            | "connection"
            | "keep-alive"
            | "www-authenticate"
            | "strict-transport-security"
    ) || n.starts_with("access-control-")
}

impl LoopbackState {
    pub fn new(data_dir: PathBuf, session_token: Option<String>, host_ready_ms: u64) -> Self {
        let client = reqwest::Client::builder()
            .redirect(reqwest::redirect::Policy::none())
            .connect_timeout(Duration::from_secs(15))
            .build()
            .expect("failed to build reqwest client");
        Self {
            policy: Arc::new(load_policy()),
            policy_hash: policy_hash_hex(),
            data_dir,
            session_token,
            started_at: Instant::now(),
            host_ready_ms,
            client,
            diag: Arc::new(Mutex::new(DiagCounters::default())),
            keys_lock: Arc::new(Mutex::new(())),
        }
    }

    fn record(&self, op: &str, kind: &str, code: &str, status: Option<u16>, ms: Option<u64>) {
        if let Ok(mut d) = self.diag.lock() {
            match (op, kind) {
                ("proxy", "ok") => d.proxy_ok += 1,
                ("proxy", _) => d.proxy_err += 1,
                ("media", "ok") => d.media_ok += 1,
                ("media", _) => d.media_err += 1,
                _ => {}
            }
            if kind != "ok" {
                d.recent_events.push_back(DiagEvent {
                    ts: now_iso_approx(),
                    op: op.chars().take(24).collect(),
                    kind: kind.chars().take(24).collect(),
                    code: code.chars().take(64).collect(),
                    status,
                    ms,
                });
                while d.recent_events.len() > MAX_RECENT_EVENTS {
                    d.recent_events.pop_front();
                }
            }
        }
    }

    fn keys_path(&self) -> PathBuf {
        self.data_dir.join("keys.json")
    }

    fn read_keys_map(&self) -> HashMap<String, String> {
        let raw = match fs::read_to_string(self.keys_path()) {
            Ok(s) => s,
            Err(_) => return HashMap::new(),
        };
        serde_json::from_str::<HashMap<String, String>>(&raw).unwrap_or_default()
    }

    fn write_keys_map(&self, map: &HashMap<String, String>) -> Result<(), String> {
        fs::create_dir_all(&self.data_dir).map_err(|e| e.to_string())?;
        let path = self.keys_path();
        let tmp = self.data_dir.join("keys.json.tmp");
        let content = serde_json::to_string_pretty(map).map_err(|e| e.to_string())?;
        fs::write(&tmp, content).map_err(|e| e.to_string())?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let _ = fs::set_permissions(&tmp, fs::Permissions::from_mode(0o600));
        }
        fs::rename(&tmp, &path).map_err(|e| e.to_string())?;
        Ok(())
    }

    fn check_token(&self, headers: &HeaderMap) -> bool {
        match &self.session_token {
            None => true,
            Some(expected) => headers
                .get("x-ogs-token")
                .and_then(|v| v.to_str().ok())
                .map(|v| v == expected)
                .unwrap_or(false),
        }
    }
}

fn with_cors(mut res: Response, req_headers: &HeaderMap) -> Response {
    if let Some(origin) = req_headers.get("origin").and_then(|v| v.to_str().ok()) {
        let allowed = origin == "http://tauri.localhost"
            || origin == "https://tauri.localhost"
            || origin.starts_with("http://127.0.0.1:")
            || origin.starts_with("http://localhost:");
        if allowed {
            if let Ok(val) = HeaderValue::from_str(origin) {
                res.headers_mut().insert("access-control-allow-origin", val);
                res.headers_mut().insert(
                    "access-control-allow-headers",
                    HeaderValue::from_static(
                        "content-type,x-ogs,x-ogs-automated,x-ogs-token,x-ogs-target,x-ogs-method,x-ogs-auth,accept",
                    ),
                );
                res.headers_mut().insert(
                    "access-control-allow-methods",
                    HeaderValue::from_static("GET,HEAD,POST,PUT,DELETE,PATCH,OPTIONS"),
                );
            }
        }
    }
    res.headers_mut()
        .insert("cache-control", HeaderValue::from_static("no-store"));
    res
}

async fn handle_options(req_headers: HeaderMap) -> Response {
    with_cors(StatusCode::NO_CONTENT.into_response(), &req_headers)
}

async fn handle_capabilities(
    State(state): State<LoopbackState>,
    req_headers: HeaderMap,
) -> Response {
    if !state.check_token(&req_headers) {
        return with_cors((StatusCode::FORBIDDEN, "forbidden").into_response(), &req_headers);
    }
    let body = json!({
        "host": "rust",
        "platform": std::env::consts::OS,
        "policyHash": state.policy_hash,
        "hostReadyMs": state.host_ready_ms,
        "flags": {
            "proxy": true,
            "keys": true,
            "mediaRelay": true,
            "sqlite": false,
            "webResearch": false,
            "mcpStdio": false,
            "hostAccounts": false,
            "colorIo": false,
            "heavyWasm": false
        }
    });
    with_cors((StatusCode::OK, Json(body)).into_response(), &req_headers)
}

async fn handle_diag(State(state): State<LoopbackState>, req_headers: HeaderMap) -> Response {
    if !state.check_token(&req_headers) {
        return with_cors((StatusCode::FORBIDDEN, "forbidden").into_response(), &req_headers);
    }
    let (proxy_ok, proxy_err, media_ok, media_err, recent) = match state.diag.lock() {
        Ok(d) => (
            d.proxy_ok,
            d.proxy_err,
            d.media_ok,
            d.media_err,
            d.recent_events.iter().cloned().collect::<Vec<_>>(),
        ),
        Err(_) => (0, 0, 0, 0, Vec::new()),
    };
    let body = json!({
        "host": "rust",
        "uptimeMs": state.started_at.elapsed().as_millis() as u64,
        "rssBytes": 0,
        "policyHash": state.policy_hash,
        "counters": {
            "proxyOk": proxy_ok,
            "proxyErr": proxy_err,
            "mediaOk": media_ok,
            "mediaErr": media_err
        },
        "recentEvents": recent
    });
    with_cors((StatusCode::OK, Json(body)).into_response(), &req_headers)
}

async fn handle_keys_get(State(state): State<LoopbackState>, req_headers: HeaderMap) -> Response {
    if !state.check_token(&req_headers) {
        return with_cors((StatusCode::FORBIDDEN, "forbidden").into_response(), &req_headers);
    }
    let _g = state.keys_lock.lock();
    let map = state.read_keys_map();
    let mut providers = serde_json::Map::new();
    for p in &state.policy.providers {
        if let Some(val) = map.get(p) {
            let last4: String = val
                .chars()
                .rev()
                .take(4)
                .collect::<Vec<_>>()
                .into_iter()
                .rev()
                .collect();
            providers.insert(p.clone(), json!({ "set": true, "last4": last4, "where": "file" }));
        } else {
            providers.insert(p.clone(), json!({ "set": false }));
        }
    }
    let body = json!({
        "providers": Value::Object(providers),
        "migrated": [],
        "failed": []
    });
    with_cors((StatusCode::OK, Json(body)).into_response(), &req_headers)
}

#[derive(Deserialize)]
struct KeyPutBody {
    key: String,
}

async fn handle_key_put(
    State(state): State<LoopbackState>,
    Path(provider): Path<String>,
    req_headers: HeaderMap,
    Json(payload): Json<KeyPutBody>,
) -> Response {
    if !state.check_token(&req_headers)
        || req_headers.get("x-ogs").and_then(|v| v.to_str().ok()) != Some("1")
    {
        return with_cors(
            (StatusCode::FORBIDDEN, "writes only from the app").into_response(),
            &req_headers,
        );
    }
    if !state.policy.providers.iter().any(|p| p == &provider) {
        return with_cors((StatusCode::NOT_FOUND, "unknown provider").into_response(), &req_headers);
    }
    let trimmed = payload.key.trim();
    if trimmed.len() < 4 || trimmed.starts_with(KEY_MARKER) {
        return with_cors((StatusCode::BAD_REQUEST, "not a key").into_response(), &req_headers);
    }
    let _g = state.keys_lock.lock();
    let mut map = state.read_keys_map();
    map.insert(provider.clone(), trimmed.to_string());
    if let Err(e) = state.write_keys_map(&map) {
        return with_cors(
            (StatusCode::INTERNAL_SERVER_ERROR, format!("write failed: {e}")).into_response(),
            &req_headers,
        );
    }
    let mut providers = serde_json::Map::new();
    for p in &state.policy.providers {
        if let Some(val) = map.get(p) {
            let last4: String = val
                .chars()
                .rev()
                .take(4)
                .collect::<Vec<_>>()
                .into_iter()
                .rev()
                .collect();
            providers.insert(p.clone(), json!({ "set": true, "last4": last4, "where": "file" }));
        } else {
            providers.insert(p.clone(), json!({ "set": false }));
        }
    }
    let body = json!({
        "mask": mask_of(trimmed),
        "where": "file",
        "providers": Value::Object(providers)
    });
    with_cors((StatusCode::OK, Json(body)).into_response(), &req_headers)
}

async fn handle_key_delete(
    State(state): State<LoopbackState>,
    Path(provider): Path<String>,
    req_headers: HeaderMap,
) -> Response {
    if !state.check_token(&req_headers)
        || req_headers.get("x-ogs").and_then(|v| v.to_str().ok()) != Some("1")
    {
        return with_cors(
            (StatusCode::FORBIDDEN, "writes only from the app").into_response(),
            &req_headers,
        );
    }
    if !state.policy.providers.iter().any(|p| p == &provider) {
        return with_cors((StatusCode::NOT_FOUND, "unknown provider").into_response(), &req_headers);
    }
    let _g = state.keys_lock.lock();
    let mut map = state.read_keys_map();
    map.remove(&provider);
    let _ = state.write_keys_map(&map);
    with_cors(StatusCode::NO_CONTENT.into_response(), &req_headers)
}

async fn handle_proxy(
    State(state): State<LoopbackState>,
    req_headers: HeaderMap,
    body: Body,
) -> Response {
    let started = Instant::now();
    if !state.check_token(&req_headers)
        || req_headers.get("x-ogs").and_then(|v| v.to_str().ok()) != Some("1")
    {
        return with_cors(
            (StatusCode::FORBIDDEN, Json(json!({ "error": "writes only from the app" }))).into_response(),
            &req_headers,
        );
    }
    let target_raw = req_headers
        .get("x-ogs-target")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("");
    let target = match Url::parse(target_raw) {
        Ok(u) => u,
        Err(_) => {
            return with_cors(
                (StatusCode::BAD_REQUEST, Json(json!({ "error": "bad target" }))).into_response(),
                &req_headers,
            );
        }
    };
    let host = target.host_str().unwrap_or("").to_ascii_lowercase();
    let provider = match state.policy.keyed_hosts.get(&host) {
        Some(p) if target.scheme() == "https" && target.port().is_none() && target.username().is_empty() && target.password().is_none() => p.clone(),
        _ => {
            state.record("proxy", "error", "host_not_allowed", Some(403), Some(started.elapsed().as_millis() as u64));
            return with_cors(
                (StatusCode::FORBIDDEN, Json(json!({ "error": format!("host not allowed: {host}") }))).into_response(),
                &req_headers,
            );
        }
    };
    let method_str = req_headers
        .get("x-ogs-method")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("GET")
        .to_ascii_uppercase();
    let method = match method_str.as_str() {
        "GET" => reqwest::Method::GET,
        "POST" => reqwest::Method::POST,
        "PUT" => reqwest::Method::PUT,
        "DELETE" => reqwest::Method::DELETE,
        "PATCH" => reqwest::Method::PATCH,
        _ => {
            return with_cors(
                (StatusCode::BAD_REQUEST, Json(json!({ "error": "bad method" }))).into_response(),
                &req_headers,
            );
        }
    };

    let mut req_builder = state.client.request(method.clone(), target.as_str());
    for (k, v) in &req_headers {
        if !should_drop_request_header(k.as_str()) {
            req_builder = req_builder.header(k.as_str(), v.as_bytes());
        }
    }

    if req_headers.get("x-ogs-auth").and_then(|v| v.to_str().ok()) == Some("1") {
        let key = {
            let _g = state.keys_lock.lock();
            state.read_keys_map().get(&provider).cloned()
        };
        let Some(k) = key else {
            state.record("proxy", "error", &format!("{provider}:missing_key"), Some(401), Some(started.elapsed().as_millis() as u64));
            return with_cors(
                (StatusCode::UNAUTHORIZED, Json(json!({ "error": format!("No {provider} key is stored. Add it in Settings.") }))).into_response(),
                &req_headers,
            );
        };
        if provider == "fal" {
            req_builder = req_builder.header("authorization", format!("Key {k}"));
        } else if provider == "nanogpt" {
            req_builder = req_builder
                .header("authorization", format!("Bearer {k}"))
                .header("x-api-key", k);
        } else {
            req_builder = req_builder.header("authorization", format!("Bearer {k}"));
        }
    }

    if method != reqwest::Method::GET && method != reqwest::Method::DELETE {
        req_builder = req_builder.body(reqwest::Body::wrap_stream(body.into_data_stream()));
    }

    let upstream = match req_builder.send().await {
        Ok(r) => r,
        Err(err) => {
            let code = if err.is_timeout() {
                "timeout"
            } else if err.is_connect() {
                "connect_error"
            } else {
                "network_error"
            };
            state.record("proxy", "error", &format!("{provider}:{code}"), Some(502), Some(started.elapsed().as_millis() as u64));
            return with_cors(
                (StatusCode::BAD_GATEWAY, Json(json!({ "error": format!("Could not reach {host} ({code})"), "cause": code }))).into_response(),
                &req_headers,
            );
        }
    };

    let status = StatusCode::from_u16(upstream.status().as_u16()).unwrap_or(StatusCode::BAD_GATEWAY);
    if status.as_u16() >= 400 {
        state.record("proxy", "error", &format!("{provider}:http_{}", status.as_u16()), Some(status.as_u16()), Some(started.elapsed().as_millis() as u64));
    } else {
        state.record("proxy", "ok", &provider, Some(status.as_u16()), Some(started.elapsed().as_millis() as u64));
    }

    let mut out_headers = HeaderMap::new();
    for (k, v) in upstream.headers() {
        if !should_drop_response_header(k.as_str()) {
            if let (Ok(hn), Ok(hv)) = (
                HeaderName::from_bytes(k.as_str().as_bytes()),
                HeaderValue::from_bytes(v.as_bytes()),
            ) {
                out_headers.append(hn, hv);
            }
        }
    }

    let stream = upstream.bytes_stream();
    let mut resp = Response::new(Body::from_stream(stream));
    *resp.status_mut() = status;
    *resp.headers_mut() = out_headers;
    with_cors(resp, &req_headers)
}

#[derive(Deserialize)]
struct MediaQuery {
    url: Option<String>,
}

async fn handle_media(
    State(state): State<LoopbackState>,
    method: Method,
    Query(query): Query<MediaQuery>,
    req_headers: HeaderMap,
) -> Response {
    let started = Instant::now();
    if !state.check_token(&req_headers) {
        return with_cors((StatusCode::FORBIDDEN, "forbidden").into_response(), &req_headers);
    }
    if method != Method::GET && method != Method::HEAD {
        return with_cors((StatusCode::METHOD_NOT_ALLOWED, "method not allowed").into_response(), &req_headers);
    }
    let raw = query.url.unwrap_or_default();
    let mut url = match Url::parse(&raw) {
        Ok(u) => u,
        Err(_) => return with_cors((StatusCode::BAD_REQUEST, "bad url").into_response(), &req_headers),
    };
    if !media_url_allowed(&state.policy, &url) {
        state.record("media", "error", "host_not_allowed", Some(403), Some(started.elapsed().as_millis() as u64));
        return with_cors((StatusCode::FORBIDDEN, "host not allowed").into_response(), &req_headers);
    }

    let req_method = if method == Method::HEAD { reqwest::Method::HEAD } else { reqwest::Method::GET };
    let mut upstream = match state.client.request(req_method.clone(), url.as_str()).timeout(Duration::from_secs(30)).send().await {
        Ok(r) => r,
        Err(_) => {
            state.record("media", "error", "upstream_failed", Some(502), Some(started.elapsed().as_millis() as u64));
            return with_cors((StatusCode::BAD_GATEWAY, "upstream failed").into_response(), &req_headers);
        }
    };

    for hop in 1..=MAX_MEDIA_HOPS {
        if !(300..400).contains(&upstream.status().as_u16()) {
            break;
        }
        let Some(loc) = upstream.headers().get("location").and_then(|v| v.to_str().ok()) else {
            break;
        };
        if hop == MAX_MEDIA_HOPS {
            state.record("media", "error", "too_many_redirects", Some(508), Some(started.elapsed().as_millis() as u64));
            return with_cors((StatusCode::LOOP_DETECTED, "too many redirects").into_response(), &req_headers);
        }
        let next = match url.join(loc) {
            Ok(u) if media_url_allowed(&state.policy, &u) => u,
            _ => {
                state.record("media", "error", "redirect_refused", Some(403), Some(started.elapsed().as_millis() as u64));
                return with_cors((StatusCode::FORBIDDEN, "host not allowed").into_response(), &req_headers);
            }
        };
        url = next;
        upstream = match state.client.request(req_method.clone(), url.as_str()).timeout(Duration::from_secs(30)).send().await {
            Ok(r) => r,
            Err(_) => {
                state.record("media", "error", "upstream_failed", Some(502), Some(started.elapsed().as_millis() as u64));
                return with_cors((StatusCode::BAD_GATEWAY, "upstream failed").into_response(), &req_headers);
            }
        };
    }

    if !upstream.status().is_success() {
        let code = StatusCode::from_u16(upstream.status().as_u16()).unwrap_or(StatusCode::BAD_GATEWAY);
        state.record("media", "error", "upstream_failed", Some(code.as_u16()), Some(started.elapsed().as_millis() as u64));
        return with_cors((code, "upstream failed").into_response(), &req_headers);
    }

    if let Some(len) = upstream.content_length() {
        if len as usize > MAX_MEDIA_BYTES {
            state.record("media", "error", "media_too_large", Some(413), Some(started.elapsed().as_millis() as u64));
            return with_cors((StatusCode::PAYLOAD_TOO_LARGE, "media too large").into_response(), &req_headers);
        }
    }

    let ct = upstream
        .headers()
        .get("content-type")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("application/octet-stream")
        .to_string();
    let safe_ct = if ct.starts_with("image/")
        || ct.starts_with("video/")
        || ct.starts_with("audio/")
        || ct.starts_with("model/")
        || ct.starts_with("application/octet-stream")
        || ct.starts_with("application/zip")
    {
        ct
    } else {
        "application/octet-stream".to_string()
    };

    state.record("media", "ok", "relay", Some(200), Some(started.elapsed().as_millis() as u64));
    let mut resp = if method == Method::HEAD {
        Response::new(Body::empty())
    } else {
        Response::new(Body::from_stream(upstream.bytes_stream()))
    };
    *resp.status_mut() = StatusCode::OK;
    if let Ok(hv) = HeaderValue::from_str(&safe_ct) {
        resp.headers_mut().insert("content-type", hv);
    }
    resp.headers_mut()
        .insert("x-content-type-options", HeaderValue::from_static("nosniff"));
    resp.headers_mut()
        .insert("content-security-policy", HeaderValue::from_static("sandbox"));
    with_cors(resp, &req_headers)
}

pub fn build_router(state: LoopbackState) -> Router {
    Router::new()
        .route("/x/capabilities", get(handle_capabilities).options(handle_options))
        .route("/x/diag", get(handle_diag).options(handle_options))
        .route("/x/store/keys", get(handle_keys_get).options(handle_options))
        .route(
            "/x/store/keys/{provider}",
            put(handle_key_put).delete(handle_key_delete).options(handle_options),
        )
        .route("/x/store/proxy", post(handle_proxy).options(handle_options))
        .route("/x/media", any(handle_media))
        .with_state(state)
}

pub async fn spawn_loopback(
    data_dir: PathBuf,
    session_token: Option<String>,
) -> Result<(String, tokio::task::JoinHandle<()>), String> {
    let boot = Instant::now();
    let listener = TcpListener::bind("127.0.0.1:0")
        .await
        .map_err(|e| format!("Failed to bind Rust loopback: {e}"))?;
    let addr = listener.local_addr().map_err(|e| e.to_string())?;
    let state = LoopbackState::new(data_dir, session_token, boot.elapsed().as_millis() as u64);
    let app = build_router(state);
    let handle = tokio::spawn(async move {
        let _ = axum::serve(listener, app).await;
    });
    Ok((format!("http://127.0.0.1:{}", addr.port()), handle))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[derive(Deserialize)]
    struct ContractFile {
        cases: Vec<ContractCase>,
    }

    #[derive(Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct ContractCase {
        name: String,
        method: String,
        path: String,
        headers: Option<HashMap<String, String>>,
        body: Option<Value>,
        expect_status: u16,
        expect_json: Option<ExpectJson>,
    }

    #[derive(Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct ExpectJson {
        has_policy_hash: Option<bool>,
        required_flags: Option<Vec<String>>,
        has_uptime_ms: Option<bool>,
        has_counters: Option<Vec<String>>,
        has_recent_events_array: Option<bool>,
        has_providers_map: Option<bool>,
        mask: Option<String>,
        must_not_contain: Option<String>,
    }

    #[tokio::test]
    async fn shared_loopback_contract_passes_in_rust() {
        let raw = include_str!("../../tests/contract/loopback.json");
        let contract: ContractFile = serde_json::from_str(raw).expect("valid loopback.json");
        let tmp = std::env::temp_dir().join(format!(
            "ogs-rust-loopback-test-{}",
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap_or_default()
                .as_nanos()
        ));
        fs::create_dir_all(&tmp).unwrap();

        let (base_url, server_handle) = spawn_loopback(tmp.clone(), None).await.unwrap();
        let client = reqwest::Client::builder().no_proxy().build().unwrap();
        let expected_hash = policy_hash_hex();

        for tc in contract.cases {
            let method = reqwest::Method::from_bytes(tc.method.as_bytes()).unwrap();
            let mut req = client.request(method, format!("{base_url}{}", tc.path));
            if let Some(hdrs) = &tc.headers {
                for (k, v) in hdrs {
                    req = req.header(k.as_str(), v.as_str());
                }
            }
            if let Some(body) = &tc.body {
                req = req
                    .header("content-type", "application/json")
                    .body(serde_json::to_string(body).unwrap());
            }
            let res = req.send().await.expect(&tc.name);
            assert_eq!(
                res.status().as_u16(),
                tc.expect_status,
                "case '{}' status mismatch",
                tc.name
            );
            if let Some(exp) = &tc.expect_json {
                let text = res.text().await.unwrap();
                if let Some(secret) = &exp.must_not_contain {
                    assert!(!text.contains(secret), "case '{}' leaked secret", tc.name);
                }
                let data: Value = serde_json::from_str(&text).expect(&tc.name);
                if exp.has_policy_hash == Some(true) {
                    assert_eq!(data["policyHash"].as_str(), Some(expected_hash.as_str()));
                }
                if let Some(flags) = &exp.required_flags {
                    for f in flags {
                        assert_eq!(data["flags"][f].as_bool(), Some(true), "flag {f}");
                    }
                }
                if exp.has_uptime_ms == Some(true) {
                    assert!(data["uptimeMs"].is_u64());
                }
                if let Some(counters) = &exp.has_counters {
                    for c in counters {
                        assert!(data["counters"][c].is_u64(), "counter {c}");
                    }
                }
                if exp.has_recent_events_array == Some(true) {
                    assert!(data["recentEvents"].is_array());
                }
                if exp.has_providers_map == Some(true) {
                    assert!(data["providers"].is_object());
                }
                if let Some(mask) = &exp.mask {
                    assert_eq!(data["mask"].as_str(), Some(mask.as_str()));
                }
            }
        }

        server_handle.abort();
        let _ = fs::remove_dir_all(&tmp);
    }
}
