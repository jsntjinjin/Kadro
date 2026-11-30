use std::collections::HashMap;
use std::time::Duration;

use reqwest::header::{HeaderMap, HeaderName, HeaderValue, AUTHORIZATION};
use reqwest::Client;

use crate::error::{AppError, AppResult};
use crate::models::{Provider, RemoteModelInfo};

pub fn normalize_base_url(raw: &str) -> String {
    let trimmed = raw.trim().trim_end_matches('/');
    if trimmed.ends_with("/v1") {
        trimmed.to_string()
    } else {
        format!("{trimmed}/v1")
    }
}

pub fn endpoint_url(base_url: &str, path: &str) -> String {
    let base = normalize_base_url(base_url);
    let clean_path = path.trim_start_matches('/');
    format!("{base}/{clean_path}")
}

pub fn build_client(provider: &Provider, api_key: Option<&str>, timeout_secs: u64) -> AppResult<Client> {
    let mut headers = HeaderMap::new();
    if let Some(key) = api_key.map(str::trim).filter(|k| !k.is_empty()) {
        let val = HeaderValue::from_str(&format!("Bearer {key}"))
            .map_err(|e| AppError::Validation(format!("API Key 包含非法字符: {e}")))?;
        headers.insert(AUTHORIZATION, val);
    }

    if let Ok(map) = serde_json::from_str::<HashMap<String, String>>(&provider.extra_headers_json) {
        for (k, v) in map {
            if let (Ok(name), Ok(val)) = (
                HeaderName::from_bytes(k.trim().as_bytes()),
                HeaderValue::from_str(v.trim()),
            ) {
                headers.insert(name, val);
            }
        }
    }

    Ok(Client::builder()
        .default_headers(headers)
        .timeout(Duration::from_secs(timeout_secs))
        .build()?)
}

pub async fn fetch_models(provider: &Provider, api_key: Option<&str>) -> AppResult<Vec<RemoteModelInfo>> {
    let client = build_client(provider, api_key, 20)?;
    let url = endpoint_url(&provider.base_url, "models");
    let resp = client.get(&url).send().await?;
    let status = resp.status();
    if !status.is_success() {
        let body = resp.text().await.unwrap_or_default();
        return Err(AppError::Provider {
            status: status.as_u16(),
            message: body,
        });
    }
    let val: serde_json::Value = resp.json().await?;
    let mut models = Vec::new();
    if let Some(arr) = val.get("data").and_then(|v| v.as_array()) {
        for item in arr {
            if let Some(id) = item.get("id").and_then(|v| v.as_str()) {
                let owned_by = item
                    .get("owned_by")
                    .and_then(|v| v.as_str())
                    .map(ToString::to_string);
                models.push(RemoteModelInfo {
                    id: id.to_string(),
                    owned_by,
                });
            }
        }
    }
    models.sort_by(|a, b| a.id.cmp(&b.id));
    Ok(models)
}

pub async fn test_connection(provider: &Provider, api_key: Option<&str>) -> AppResult<usize> {
    let list = fetch_models(provider, api_key).await?;
    Ok(list.len())
}
