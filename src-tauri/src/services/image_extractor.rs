use base64::engine::general_purpose::STANDARD;
use base64::Engine;
use regex::Regex;
use serde_json::{Map, Value};

use crate::error::{AppError, AppResult};

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ExtractedImageSource {
    Bytes {
        data: Vec<u8>,
        mime_type: String,
    },
    Url(String),
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ExtractedImage {
    pub source: ExtractedImageSource,
    pub revised_prompt: Option<String>,
}

pub fn merge_extra_body(base: Value, extra: &Value) -> Value {
    match (base, extra) {
        (Value::Object(mut base_map), Value::Object(extra_map)) => {
            for (k, v) in extra_map {
                match (base_map.get_mut(k), v) {
                    (Some(existing), Value::Object(_)) if existing.is_object() => {
                        let taken = std::mem::replace(existing, Value::Null);
                        *existing = merge_extra_body(taken, v);
                    }
                    _ => {
                        base_map.insert(k.clone(), v.clone());
                    }
                }
            }
            Value::Object(base_map)
        }
        (base_val, Value::Null) => base_val,
        (base_val, Value::Object(extra_map)) if extra_map.is_empty() => base_val,
        (_, extra_val) => extra_val.clone(),
    }
}

pub fn decode_data_uri(uri: &str) -> AppResult<(Vec<u8>, String)> {
    let trimmed = uri.trim();
    let rest = trimmed
        .strip_prefix("data:")
        .ok_or_else(|| AppError::Protocol("无效 Data URI".into()))?;
    let (header, payload) = rest
        .split_once(',')
        .ok_or_else(|| AppError::Protocol("Data URI 缺少逗号分隔符".into()))?;
    let mime = header
        .split(';')
        .next()
        .filter(|s| !s.is_empty())
        .unwrap_or("image/png")
        .to_string();
    let bytes = STANDARD
        .decode(payload.trim())
        .map_err(|e| AppError::Protocol(format!("Base64 解码失败: {e}")))?;
    Ok((bytes, mime))
}

pub fn extract_from_images_api(json: &Value) -> AppResult<Vec<ExtractedImage>> {
    let arr = json
        .get("data")
        .and_then(|v| v.as_array())
        .ok_or_else(|| AppError::Protocol("Images API 响应缺少 data 数组".into()))?;

    let mut out = Vec::new();
    for item in arr {
        let revised = item
            .get("revised_prompt")
            .and_then(|v| v.as_str())
            .map(ToString::to_string);

        if let Some(b64) = item.get("b64_json").and_then(|v| v.as_str()) {
            if b64.starts_with("data:") {
                let (data, mime_type) = decode_data_uri(b64)?;
                out.push(ExtractedImage {
                    source: ExtractedImageSource::Bytes { data, mime_type },
                    revised_prompt: revised,
                });
            } else {
                let data = STANDARD
                    .decode(b64.trim())
                    .map_err(|e| AppError::Protocol(format!("b64_json 解码失败: {e}")))?;
                out.push(ExtractedImage {
                    source: ExtractedImageSource::Bytes {
                        data,
                        mime_type: "image/png".to_string(),
                    },
                    revised_prompt: revised,
                });
            }
        } else if let Some(url) = item.get("url").and_then(|v| v.as_str()) {
            if url.starts_with("data:") {
                let (data, mime_type) = decode_data_uri(url)?;
                out.push(ExtractedImage {
                    source: ExtractedImageSource::Bytes { data, mime_type },
                    revised_prompt: revised,
                });
            } else {
                out.push(ExtractedImage {
                    source: ExtractedImageSource::Url(url.to_string()),
                    revised_prompt: revised,
                });
            }
        }
    }

    if out.is_empty() {
        return Err(AppError::Protocol("Images API 返回空图片列表".into()));
    }
    Ok(out)
}

pub fn extract_from_chat_completions(json: &Value) -> AppResult<Vec<ExtractedImage>> {
    let mut out = Vec::new();

    if let Some(choices) = json.get("choices").and_then(|v| v.as_array()) {
        for choice in choices {
            let Some(message) = choice.get("message") else {
                continue;
            };
            // Some gateways attach message.images array directly
            if let Some(images) = message.get("images").and_then(|v| v.as_array()) {
                for img in images {
                    collect_image_value(img, &mut out)?;
                }
            }
            if let Some(content) = message.get("content") {
                match content {
                    Value::String(text) => collect_from_text(text, &mut out)?,
                    Value::Array(parts) => {
                        for part in parts {
                            collect_image_value(part, &mut out)?;
                        }
                    }
                    _ => {}
                }
            }
        }
    }

    if out.is_empty() {
        return Err(AppError::Protocol(
            "Chat 响应中未找到图片 URL 或 Base64 数据".into(),
        ));
    }
    Ok(out)
}

fn collect_image_value(part: &Value, out: &mut Vec<ExtractedImage>) -> AppResult<()> {
    if let Some(url) = part
        .get("image_url")
        .and_then(|v| v.get("url"))
        .and_then(|v| v.as_str())
        .or_else(|| part.get("url").and_then(|v| v.as_str()))
    {
        push_url_or_data(url, out)?;
        return Ok(());
    }
    if let Some(b64) = part.get("b64_json").and_then(|v| v.as_str()) {
        let data = STANDARD
            .decode(b64.trim())
            .map_err(|e| AppError::Protocol(format!("b64_json 解码失败: {e}")))?;
        out.push(ExtractedImage {
            source: ExtractedImageSource::Bytes {
                data,
                mime_type: "image/png".to_string(),
            },
            revised_prompt: None,
        });
        return Ok(());
    }
    if let Some(text) = part.get("text").and_then(|v| v.as_str()) {
        collect_from_text(text, out)?;
    }
    Ok(())
}

fn collect_from_text(text: &str, out: &mut Vec<ExtractedImage>) -> AppResult<()> {
    let md_re = Regex::new(r"!\[[^\]]*\]\(([^)\s]+)\)").expect("valid regex");
    for cap in md_re.captures_iter(text) {
        if let Some(m) = cap.get(1) {
            push_url_or_data(m.as_str(), out)?;
        }
    }

    if out.is_empty() {
        let data_re =
            Regex::new(r"(data:image/[a-zA-Z0-9.+-]+;base64,[A-Za-z0-9+/=]+)").expect("valid regex");
        for cap in data_re.captures_iter(text) {
            if let Some(m) = cap.get(1) {
                push_url_or_data(m.as_str(), out)?;
            }
        }
    }

    if out.is_empty() {
        let url_re = Regex::new(r"https?://[^\s)\]>]+").expect("valid regex");
        for m in url_re.find_iter(text) {
            let candidate = m.as_str().trim_end_matches(['.', ',', ';']);
            push_url_or_data(candidate, out)?;
        }
    }

    Ok(())
}

fn push_url_or_data(raw: &str, out: &mut Vec<ExtractedImage>) -> AppResult<()> {
    let trimmed = raw.trim();
    if trimmed.starts_with("data:") {
        let (data, mime_type) = decode_data_uri(trimmed)?;
        out.push(ExtractedImage {
            source: ExtractedImageSource::Bytes { data, mime_type },
            revised_prompt: None,
        });
    } else if trimmed.starts_with("http://") || trimmed.starts_with("https://") {
        out.push(ExtractedImage {
            source: ExtractedImageSource::Url(trimmed.to_string()),
            revised_prompt: None,
        });
    }
    Ok(())
}

pub fn extra_body_to_form_entries(extra: &Value) -> Vec<(String, String)> {
    let mut entries = Vec::new();
    if let Some(map) = extra.as_object() {
        flatten_form_map(map, &mut entries);
    }
    entries
}

fn flatten_form_map(map: &Map<String, Value>, entries: &mut Vec<(String, String)>) {
    for (k, v) in map {
        match v {
            Value::Null => {}
            Value::String(s) => entries.push((k.clone(), s.clone())),
            Value::Number(n) => entries.push((k.clone(), n.to_string())),
            Value::Bool(b) => entries.push((k.clone(), b.to_string())),
            other => entries.push((k.clone(), other.to_string())),
        }
    }
}
