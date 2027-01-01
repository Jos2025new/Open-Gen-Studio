use open_gen_studio_lib::host_loopback::{policy_hash_hex, spawn_loopback};
use serde::Deserialize;
use serde_json::Value;
use std::{
    collections::HashMap,
    fs,
    time::{SystemTime, UNIX_EPOCH},
};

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

fn temp_dir(prefix: &str) -> std::path::PathBuf {
    let dir = std::env::temp_dir().join(format!(
        "{prefix}-{}",
        SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_nanos()
    ));
    fs::create_dir_all(&dir).unwrap();
    dir
}

#[tokio::test]
async fn shared_loopback_contract_passes_in_rust() {
    let raw = include_str!("../../tests/contract/loopback.json");
    let contract: ContractFile = serde_json::from_str(raw).expect("valid loopback.json");
    let tmp = temp_dir("ogs-rust-loopback-contract");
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
        assert_eq!(res.status().as_u16(), tc.expect_status, "case '{}' status mismatch", tc.name);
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

#[tokio::test]
async fn android_security_hardening_preflight_keys_and_corrupt_store() {
    let tmp = temp_dir("ogs-rust-loopback-sec");
    let token = "secret-session-token-0123456789abcdef".to_string();
    let (base_url, server_handle) = spawn_loopback(tmp.clone(), Some(token.clone())).await.unwrap();
    let client = reqwest::Client::builder().no_proxy().build().unwrap();

    // 1. CORS preflight OPTIONS /x/media must succeed WITHOUT X-OGS-Token for tauri.localhost
    let preflight = client
        .request(reqwest::Method::OPTIONS, format!("{base_url}/x/media?url=https%3A%2F%2Fvolces.com%2Fa.png"))
        .header("origin", "http://tauri.localhost")
        .send()
        .await
        .unwrap();
    assert_eq!(preflight.status().as_u16(), 204);
    assert_eq!(
        preflight.headers().get("access-control-allow-origin").and_then(|v| v.to_str().ok()),
        Some("http://tauri.localhost")
    );
    assert_eq!(
        preflight.headers().get("vary").and_then(|v| v.to_str().ok()),
        Some("Origin")
    );

    // 2. Missing token on GET /x/capabilities returns 403
    let unauth = client.get(format!("{base_url}/x/capabilities")).send().await.unwrap();
    assert_eq!(unauth.status().as_u16(), 403);

    // 3. Reject control chars / CRLF in API key
    let bad_key = client
        .put(format!("{base_url}/x/store/keys/openrouter"))
        .header("x-ogs-token", &token)
        .header("x-ogs", "1")
        .header("content-type", "application/json")
        .body(r#"{"key":"sk-bad\r\nX-Evil: 1"}"#)
        .send()
        .await
        .unwrap();
    assert_eq!(bad_key.status().as_u16(), 400);

    // 4. Short key (< 12 chars) does not leak characters in mask/last4
    let short_key = client
        .put(format!("{base_url}/x/store/keys/openrouter"))
        .header("x-ogs-token", &token)
        .header("x-ogs", "1")
        .header("content-type", "application/json")
        .body(r#"{"key":"abcd1234"}"#)
        .send()
        .await
        .unwrap();
    assert_eq!(short_key.status().as_u16(), 200);
    let short_json: Value = serde_json::from_str(&short_key.text().await.unwrap()).unwrap();
    assert_eq!(short_json["mask"].as_str(), Some("ogs:****"));

    // 5. Corrupt keys.json returns 500 and is NOT silently overwritten
    fs::write(tmp.join("keys.json"), "{corrupt-json").unwrap();
    let corrupt_put = client
        .put(format!("{base_url}/x/store/keys/fal"))
        .header("x-ogs-token", &token)
        .header("x-ogs", "1")
        .header("content-type", "application/json")
        .body(r#"{"key":"fal-valid-key-123456"}"#)
        .send()
        .await
        .unwrap();
    assert_eq!(corrupt_put.status().as_u16(), 500);
    assert_eq!(fs::read_to_string(tmp.join("keys.json")).unwrap(), "{corrupt-json");

    server_handle.abort();
    let _ = fs::remove_dir_all(&tmp);
}
