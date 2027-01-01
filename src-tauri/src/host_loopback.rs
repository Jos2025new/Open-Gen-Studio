// Minimal Rust loopback host for Android (and shared contract tests).
// Serves TP1 (/x/capabilities), TP2 (/x/diag), /x/store/keys, /x/store/proxy (streaming SSE), and /x/media.
use axum::{
    body::{Body, Bytes},
    extract::{Path, Query, Request, State},
    http::{HeaderMap, HeaderName, HeaderValue, Method, StatusCode},
    middleware::{self, Next},
    response::{IntoResponse, Response},
    routing::{get, post, put},
    Json, Router,
};
use futures_util::StreamExt;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    collections::{HashMap, VecDeque},
    fs,
    io::{ErrorKind, Write},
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
    hasher.finalize().iter().take(6).map(|b| format!("{b:02x}")).collect()
}

pub fn load_policy() -> HostPolicy {
    serde_json::from_str(POLICY_RAW).expect("invalid shared/host-policy.json")
}

fn now_epoch_secs() -> String {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs()
        .to_string()
}

fn read_rss_bytes() -> u64 {
    #[cfg(any(target_os = "linux", target_os = "android"))]
    {
        if let Ok(statm) = fs::read_to_string("/proc/self/statm") {
            if let Some(pages) = statm.split_whitespace().nth(1).and_then(|s| s.parse::<u64>().ok()) {
                return pages.saturating_mul(4096);
            }
        }
    }
    0
}

fn constant_time_eq(a: &[u8], b: &[u8]) -> bool {
    if a.len() != b.len() {
        return false;
    }
    let mut diff = 0u8;
    for (x, y) in a.iter().zip(b.iter()) {
        diff |= x ^ y;
    }
    diff == 0
}

fn last4_of(key: &str) -> String {
    if key.chars().count() < 12 {
        return String::new();
    }
    let tail: String = key.chars().rev().take(4).collect::<Vec<_>>().into_iter().rev().collect();
    tail
}

fn mask_of(key: &str) -> String {
    format!("{KEY_MARKER}****{}", last4_of(key))
}

fn is_valid_api_key(trimmed: &str) -> bool {
    trimmed.chars().count() >= 4
        && !trimmed.starts_with(KEY_MARKER)
        && trimmed.chars().all(|c| c.is_ascii() && !c.is_ascii_control())
}

fn providers_json(policy: &HostPolicy, map: &HashMap<String, String>) -> Value {
    let mut providers = serde_json::Map::new();
    for p in &policy.providers {
        if let Some(val) = map.get(p) {
            providers.insert(p.clone(), json!({ "set": true, "last4": last4_of(val), "where": "file" }));
        } else {
            providers.insert(p.clone(), json!({ "set": false }));
        }
    }
    Value::Object(providers)
}

fn media_host_allowed(policy: &HostPolicy, hostname: &str) -> bool {
    let h = hostname.to_ascii_lowercase();
    policy.media_exact_hosts.iter().any(|e| e.eq_ignore_ascii_case(&h))
        || policy.media_domains.iter().any(|d| h == *d || h.ends_with(&format!(".{d}")))
}

fn media_url_allowed(policy: &HostPolicy, url: &Url) -> bool {
    if url.scheme() != "https" || url.port().is_some() || !url.username().is_empty() || url.password().is_some() {
        return false;
    }
    url.host_str().map(|h| media_host_allowed(policy, h)).unwrap_or(false)
}

fn is_allowed_cors_origin(origin: &str) -> bool {
    let Ok(u) = Url::parse(origin) else { return false; };
    if !u.username().is_empty() || u.password().is_some() || u.query().is_some() || u.fragment().is_some() {
        return false;
    }
    if u.path() != "/" && !u.path().is_empty() {
        return false;
    }
    let Some(host) = u.host_str() else { return false; };
    if host == "tauri.localhost" && (u.scheme() == "http" || u.scheme() == "https") && u.port().is_none() {
        return true;
    }
    #[cfg(not(mobile))]
    {
        if u.scheme() == "http" && (host == "127.0.0.1" || host == "localhost") && u.port().is_some() {
            return true;
        }
    }
    false
}

fn should_drop_request_header(name: &str) -> bool {
    let n = name.to_ascii_lowercase();
    matches!(
        n.as_str(),
        "host" | "connection" | "content-length" | "transfer-encoding" | "authorization"
            | "x-api-key" | "proxy-authorization" | "cookie" | "origin" | "referer"
            | "accept-encoding" | "keep-alive" | "upgrade"
    ) || n.starts_with("x-ogs") || n.starts_with("sec-")
}

fn should_drop_response_header(name: &str) -> bool {
    let n = name.to_ascii_lowercase();
    matches!(
        n.as_str(),
        "set-cookie" | "set-cookie2" | "content-encoding" | "content-length"
            | "transfer-encoding" | "connection" | "keep-alive" | "www-authenticate"
            | "strict-transport-security"
    ) || n.starts_with("access-control-")
}

fn has_write_header(headers: &HeaderMap) -> bool {
    headers.get("x-ogs").and_then(|v| v.to_str().ok()) == Some("1")
}

impl LoopbackState {
    pub fn new(data_dir: PathBuf, session_token: Option<String>, boot: Instant) -> Self {
        let client = reqwest::Client::builder()
            .redirect(reqwest::redirect::Policy::none())
            .connect_timeout(Duration::from_secs(15))
            .build()
            .expect("failed to build reqwest client");
        let policy = Arc::new(load_policy());
        let policy_hash = policy_hash_hex();
        Self {
            policy,
            policy_hash,
            data_dir,
            session_token,
            started_at: Instant::now(),
            host_ready_ms: boot.elapsed().as_millis() as u64,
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
                    ts: now_epoch_secs(),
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

    fn read_keys_map(&self) -> Result<HashMap<String, String>, String> {
        match fs::read_to_string(self.keys_path()) {
            Ok(raw) => serde_json::from_str::<HashMap<String, String>>(&raw)
                .map_err(|e| format!("corrupt keys.json: {e}")),
            Err(e) if e.kind() == ErrorKind::NotFound => Ok(HashMap::new()),
            Err(e) => Err(format!("read keys.json failed: {e}")),
        }
    }

    fn write_keys_map(&self, map: &HashMap<String, String>) -> Result<(), String> {
        fs::create_dir_all(&self.data_dir).map_err(|e| e.to_string())?;
        let path = self.keys_path();
        let nonce = SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_nanos();
        let tmp = self.data_dir.join(format!("keys.{nonce}.tmp"));
        let content = serde_json::to_string_pretty(map).map_err(|e| e.to_string())?;
        let mut opts = fs::OpenOptions::new();
        opts.write(true).create_new(true);
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            opts.mode(0o600);
        }
        let mut f = opts.open(&tmp).map_err(|e| e.to_string())?;
        if let Err(e) = f.write_all(content.as_bytes()).and_then(|_| f.sync_all()) {
            let _ = fs::remove_file(&tmp);
            return Err(e.to_string());
        }
        drop(f);
        fs::rename(&tmp, &path).map_err(|e| {
            let _ = fs::remove_file(&tmp);
            e.to_string()
        })
    }

    fn check_token(&self, headers: &HeaderMap) -> bool {
        match &self.session_token {
            None => true,
            Some(expected) => headers
                .get("x-ogs-token")
                .and_then(|v| v.to_str().ok())
                .map(|v| constant_time_eq(v.as_bytes(), expected.as_bytes()))
                .unwrap_or(false),
        }
    }
}

fn apply_cors_headers(mut res: Response, req_headers: &HeaderMap) -> Response {
    if let Some(origin) = req_headers.get("origin").and_then(|v| v.to_str().ok()) {
        if is_allowed_cors_origin(origin) {
            if let Ok(val) = HeaderValue::from_str(origin) {
                let h = res.headers_mut();
                h.insert("access-control-allow-origin", val);
                h.insert("vary", HeaderValue::from_static("Origin"));
                h.insert(
                    "access-control-allow-headers",
                    HeaderValue::from_static(
                        "content-type,x-ogs,x-ogs-automated,x-ogs-token,x-ogs-target,x-ogs-method,x-ogs-auth,accept",
                    ),
                );
                h.insert(
                    "access-control-allow-methods",
                    HeaderValue::from_static("GET,HEAD,POST,PUT,DELETE,PATCH,OPTIONS"),
                );
            }
        }
    }
    res.headers_mut().insert("cache-control", HeaderValue::from_static("no-store"));
    res
}

async fn cors_and_auth_middleware(
    State(state): State<LoopbackState>,
    req: Request,
    next: Next,
) -> Response {
    let req_headers = req.headers().clone();
    if req.method() == Method::OPTIONS {
        return apply_cors_headers(StatusCode::NO_CONTENT.into_response(), &req_headers);
    }
    if !state.check_token(&req_headers) {
        return apply_cors_headers((StatusCode::FORBIDDEN, "forbidden").into_response(), &req_headers);
    }
    let res = next.run(req).await;
    apply_cors_headers(res, &req_headers)
}

async fn handle_options() -> StatusCode {
    StatusCode::NO_CONTENT
}

async fn handle_capabilities(State(state): State<LoopbackState>) -> impl IntoResponse {
    (
        StatusCode::OK,
        Json(json!({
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
        })),
    )
}

async fn handle_diag(State(state): State<LoopbackState>) -> impl IntoResponse {
    let (proxy_ok, proxy_err, media_ok, media_err, recent) = match state.diag.lock() {
        Ok(d) => (d.proxy_ok, d.proxy_err, d.media_ok, d.media_err, d.recent_events.iter().cloned().collect::<Vec<_>>()),
        Err(_) => (0, 0, 0, 0, Vec::new()),
    };
    (
        StatusCode::OK,
        Json(json!({
            "host": "rust",
            "uptimeMs": state.started_at.elapsed().as_millis() as u64,
            "rssBytes": read_rss_bytes(),
            "policyHash": state.policy_hash,
            "counters": {
                "proxyOk": proxy_ok,
                "proxyErr": proxy_err,
                "mediaOk": media_ok,
                "mediaErr": media_err
            },
            "recentEvents": recent
        })),
    )
}

async fn handle_keys_get(State(state): State<LoopbackState>) -> Response {
    let _g = state.keys_lock.lock();
    let map = match state.read_keys_map() {
        Ok(m) => m,
        Err(e) => return (StatusCode::INTERNAL_SERVER_ERROR, e).into_response(),
    };
    (
        StatusCode::OK,
        Json(json!({
            "providers": providers_json(&state.policy, &map),
            "migrated": [],
            "failed": []
        })),
    )
        .into_response()
}

#[derive(Deserialize)]
struct KeyPutBody {
    key: String,
}

async fn handle_key_put(
    State(state): State<LoopbackState>,
    Path(provider): Path<String>,
    req_headers: HeaderMap,
    raw_body: Bytes,
) -> Response {
    if !has_write_header(&req_headers) {
        return (StatusCode::FORBIDDEN, "writes only from the app").into_response();
    }
    if !state.policy.providers.iter().any(|p| p == &provider) {
        return (StatusCode::NOT_FOUND, "unknown provider").into_response();
    }
    let payload: KeyPutBody = match serde_json::from_slice(&raw_body) {
        Ok(p) => p,
        Err(_) => return (StatusCode::BAD_REQUEST, "not a key").into_response(),
    };
    let trimmed = payload.key.trim();
    if !is_valid_api_key(trimmed) {
        return (StatusCode::BAD_REQUEST, "not a key").into_response();
    }
    let _g = state.keys_lock.lock();
    let mut map = match state.read_keys_map() {
        Ok(m) => m,
        Err(e) => return (StatusCode::INTERNAL_SERVER_ERROR, e).into_response(),
    };
    map.insert(provider, trimmed.to_string());
    if let Err(e) = state.write_keys_map(&map) {
        return (StatusCode::INTERNAL_SERVER_ERROR, format!("write failed: {e}")).into_response();
    }
    (
        StatusCode::OK,
        Json(json!({
            "mask": mask_of(trimmed),
            "where": "file",
            "providers": providers_json(&state.policy, &map)
        })),
    )
        .into_response()
}

async fn handle_key_delete(
    State(state): State<LoopbackState>,
    Path(provider): Path<String>,
    req_headers: HeaderMap,
) -> Response {
    if !has_write_header(&req_headers) {
        return (StatusCode::FORBIDDEN, "writes only from the app").into_response();
    }
    if !state.policy.providers.iter().any(|p| p == &provider) {
        return (StatusCode::NOT_FOUND, "unknown provider").into_response();
    }
    let _g = state.keys_lock.lock();
    let mut map = match state.read_keys_map() {
        Ok(m) => m,
        Err(e) => return (StatusCode::INTERNAL_SERVER_ERROR, e).into_response(),
    };
    map.remove(&provider);
    if let Err(e) = state.write_keys_map(&map) {
        return (StatusCode::INTERNAL_SERVER_ERROR, format!("write failed: {e}")).into_response();
    }
    StatusCode::NO_CONTENT.into_response()
}

async fn handle_proxy(
    State(state): State<LoopbackState>,
    req_headers: HeaderMap,
    body: Body,
) -> Response {
    let started = Instant::now();
    if !has_write_header(&req_headers) {
        return (StatusCode::FORBIDDEN, Json(json!({ "error": "writes only from the app" }))).into_response();
    }
    let target_raw = req_headers.get("x-ogs-target").and_then(|v| v.to_str().ok()).unwrap_or("");
    let Ok(target) = Url::parse(target_raw) else {
        return (StatusCode::BAD_REQUEST, Json(json!({ "error": "bad target" }))).into_response();
    };
    let host = target.host_str().unwrap_or("").to_ascii_lowercase();
    let provider = match state.policy.keyed_hosts.get(&host) {
        Some(p) if target.scheme() == "https" && target.port().is_none() && target.username().is_empty() && target.password().is_none() => p.clone(),
        _ => {
            state.record("proxy", "error", "host_not_allowed", Some(403), Some(started.elapsed().as_millis() as u64));
            return (StatusCode::FORBIDDEN, Json(json!({ "error": format!("host not allowed: {host}") }))).into_response();
        }
    };
    let method_str = req_headers.get("x-ogs-method").and_then(|v| v.to_str().ok()).unwrap_or("GET").to_ascii_uppercase();
    let method = match method_str.as_str() {
        "GET" => reqwest::Method::GET,
        "POST" => reqwest::Method::POST,
        "PUT" => reqwest::Method::PUT,
        "DELETE" => reqwest::Method::DELETE,
        "PATCH" => reqwest::Method::PATCH,
        _ => return (StatusCode::BAD_REQUEST, Json(json!({ "error": "bad method" }))).into_response(),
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
            match state.read_keys_map() {
                Ok(m) => m.get(&provider).cloned(),
                Err(e) => {
                    state.record("proxy", "error", "keys_read_error", Some(500), Some(started.elapsed().as_millis() as u64));
                    return (StatusCode::INTERNAL_SERVER_ERROR, Json(json!({ "error": e }))).into_response();
                }
            }
        };
        let Some(k) = key else {
            state.record("proxy", "error", &format!("{provider}:missing_key"), Some(401), Some(started.elapsed().as_millis() as u64));
            return (StatusCode::UNAUTHORIZED, Json(json!({ "error": format!("No {provider} key is stored. Add it in Settings.") }))).into_response();
        };
        if provider == "fal" {
            req_builder = req_builder.header("authorization", format!("Key {k}"));
        } else if provider == "nanogpt" {
            req_builder = req_builder.header("authorization", format!("Bearer {k}")).header("x-api-key", k);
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
            let code = if err.is_timeout() { "timeout" } else if err.is_connect() { "connect_error" } else { "network_error" };
            state.record("proxy", "error", &format!("{provider}:{code}"), Some(502), Some(started.elapsed().as_millis() as u64));
            return (StatusCode::BAD_GATEWAY, Json(json!({ "error": format!("Could not reach {host} ({code})"), "cause": code }))).into_response();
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
            if let (Ok(hn), Ok(hv)) = (HeaderName::from_bytes(k.as_str().as_bytes()), HeaderValue::from_bytes(v.as_bytes())) {
                out_headers.append(hn, hv);
            }
        }
    }
    let mut resp = Response::new(Body::from_stream(upstream.bytes_stream()));
    *resp.status_mut() = status;
    *resp.headers_mut() = out_headers;
    resp
}

#[derive(Deserialize)]
struct MediaQuery {
    url: Option<String>,
}

async fn handle_media(
    State(state): State<LoopbackState>,
    method: Method,
    Query(query): Query<MediaQuery>,
) -> Response {
    let started = Instant::now();
    if method != Method::GET && method != Method::HEAD {
        return (StatusCode::METHOD_NOT_ALLOWED, "method not allowed").into_response();
    }
    let raw = query.url.unwrap_or_default();
    let Ok(mut url) = Url::parse(&raw) else {
        return (StatusCode::BAD_REQUEST, "bad url").into_response();
    };
    if !media_url_allowed(&state.policy, &url) {
        state.record("media", "error", "host_not_allowed", Some(403), Some(started.elapsed().as_millis() as u64));
        return (StatusCode::FORBIDDEN, "host not allowed").into_response();
    }

    let req_method = if method == Method::HEAD { reqwest::Method::HEAD } else { reqwest::Method::GET };
    let mut upstream_opt = None;
    for hop in 0..=MAX_MEDIA_HOPS {
        let res = match state.client.request(req_method.clone(), url.as_str()).send().await {
            Ok(r) => r,
            Err(_) => {
                state.record("media", "error", "upstream_failed", Some(502), Some(started.elapsed().as_millis() as u64));
                return (StatusCode::BAD_GATEWAY, "upstream failed").into_response();
            }
        };
        if !(300..400).contains(&res.status().as_u16()) {
            upstream_opt = Some(res);
            break;
        }
        let Some(loc) = res.headers().get("location").and_then(|v| v.to_str().ok()) else {
            upstream_opt = Some(res);
            break;
        };
        if hop == MAX_MEDIA_HOPS {
            state.record("media", "error", "too_many_redirects", Some(508), Some(started.elapsed().as_millis() as u64));
            return (StatusCode::LOOP_DETECTED, "too many redirects").into_response();
        }
        match url.join(loc) {
            Ok(next) if media_url_allowed(&state.policy, &next) => url = next,
            other => {
                let refused = other.ok().and_then(|u| u.host_str().map(str::to_string)).unwrap_or_else(|| url.host_str().unwrap_or("unknown").to_string());
                state.record("media", "error", "redirect_refused", Some(403), Some(started.elapsed().as_millis() as u64));
                return (StatusCode::FORBIDDEN, format!("host not allowed: {refused}")).into_response();
            }
        }
    }

    let Some(upstream) = upstream_opt else {
        return (StatusCode::BAD_GATEWAY, "upstream failed").into_response();
    };
    if !upstream.status().is_success() {
        let code = StatusCode::from_u16(upstream.status().as_u16()).unwrap_or(StatusCode::BAD_GATEWAY);
        state.record("media", "error", "upstream_failed", Some(code.as_u16()), Some(started.elapsed().as_millis() as u64));
        return (code, "upstream failed").into_response();
    }
    if let Some(len) = upstream.content_length() {
        if len as usize > MAX_MEDIA_BYTES {
            state.record("media", "error", "media_too_large", Some(413), Some(started.elapsed().as_millis() as u64));
            return (StatusCode::PAYLOAD_TOO_LARGE, "media too large").into_response();
        }
    }

    let ct = upstream.headers().get("content-type").and_then(|v| v.to_str().ok()).unwrap_or("application/octet-stream");
    let safe_ct = if ct.starts_with("image/") || ct.starts_with("video/") || ct.starts_with("audio/") || ct.starts_with("model/") || ct.starts_with("application/octet-stream") || ct.starts_with("application/zip") {
        ct.to_string()
    } else {
        "application/octet-stream".to_string()
    };

    state.record("media", "ok", "relay", Some(200), Some(started.elapsed().as_millis() as u64));
    let body = if method == Method::HEAD {
        Body::empty()
    } else {
        let mut seen: usize = 0;
        let bounded = upstream.bytes_stream().map(move |chunk| match chunk {
            Ok(b) => {
                seen = seen.saturating_add(b.len());
                if seen > MAX_MEDIA_BYTES {
                    Err(std::io::Error::new(ErrorKind::InvalidData, "media too large"))
                } else {
                    Ok(b)
                }
            }
            Err(e) => Err(std::io::Error::other(e)),
        });
        Body::from_stream(bounded)
    };
    let mut resp = Response::new(body);
    *resp.status_mut() = StatusCode::OK;
    if let Ok(hv) = HeaderValue::from_str(&safe_ct) {
        resp.headers_mut().insert("content-type", hv);
    }
    resp.headers_mut().insert("x-content-type-options", HeaderValue::from_static("nosniff"));
    resp.headers_mut().insert("content-security-policy", HeaderValue::from_static("sandbox"));
    resp
}

pub fn build_router(state: LoopbackState) -> Router {
    Router::new()
        .route("/x/capabilities", get(handle_capabilities).options(handle_options))
        .route("/x/diag", get(handle_diag).options(handle_options))
        .route("/x/store/keys", get(handle_keys_get).options(handle_options))
        .route("/x/store/keys/{provider}", put(handle_key_put).delete(handle_key_delete).options(handle_options))
        .route("/x/store/proxy", post(handle_proxy).options(handle_options))
        .route("/x/media", get(handle_media).head(handle_media).options(handle_options))
        .layer(middleware::from_fn_with_state(state.clone(), cors_and_auth_middleware))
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
    let state = LoopbackState::new(data_dir, session_token, boot);
    let app = build_router(state);
    let handle = tokio::spawn(async move {
        let _ = axum::serve(listener, app).await;
    });
    Ok((format!("http://127.0.0.1:{}", addr.port()), handle))
}
