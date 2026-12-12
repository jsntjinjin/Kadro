use base64::engine::general_purpose::STANDARD;
use base64::Engine;
use futures_util::StreamExt;
use serde_json::json;
use tauri::{AppHandle, Emitter};
use tokio_util::sync::CancellationToken;

use crate::db::{repo_packs, repo_providers, Database};
use crate::error::{AppError, AppResult};
use crate::models::{
    ExtractedTemplateDraft, PromptPolishRequest, PromptRefineRequest, PromptStreamEvent,
    PromptTemplate, PromptTurn, RecipeBlocks, ReferenceImageSlot, TemplateVariable,
};
use crate::services::http::{build_client, endpoint_url};
use crate::storage::secrets::SecretStore;
use crate::storage::vault::FileVault;

pub fn compose_recipe_context(blocks: &RecipeBlocks) -> String {
    let mut parts = Vec::new();
    if let Some(ref p) = blocks.style_prompt.as_deref().filter(|s| !s.trim().is_empty()) {
        let label = blocks.style_label.as_deref().unwrap_or("Style");
        parts.push(format!("Visual Style ({label}): {p}"));
    }
    if let Some(ref p) = blocks.color_prompt.as_deref().filter(|s| !s.trim().is_empty()) {
        let label = blocks.color_label.as_deref().unwrap_or("Color");
        parts.push(format!("Color Palette ({label}): {p}"));
    }
    if let Some(ref p) = blocks.layout_prompt.as_deref().filter(|s| !s.trim().is_empty()) {
        let label = blocks.layout_label.as_deref().unwrap_or("Layout");
        parts.push(format!("Composition & Layout ({label}): {p}"));
    }
    if let Some(ref s) = blocks
        .social_size_label
        .as_deref()
        .filter(|s| !s.trim().is_empty())
    {
        parts.push(format!("Target Format / Aspect Ratio: {s}"));
    }
    parts.join("\n")
}

pub fn build_identity_guard(refs: &[ReferenceImageSlot]) -> String {
    if refs.is_empty() {
        return String::new();
    }
    let mut rules = Vec::new();
    for (idx, slot) in refs.iter().enumerate() {
        let num = idx + 1;
        let desc = match slot.role.as_str() {
            "subject" => format!(
                "Image {num} is the primary SUBJECT/IDENTITY reference ({}): strictly preserve its facial features, identity, fur/skin tone, and core material characteristics.",
                slot.label
            ),
            "pose" => format!(
                "Image {num} is a POSE/COMPOSITION reference ({}): adopt ONLY the body posture, gesture, and framing; do NOT copy the person's face or clothing from Image {num}.",
                slot.label
            ),
            "clothes" => format!(
                "Image {num} is an OUTFIT/COSTUME reference ({}): transfer ONLY the garment design, cut, fabric, and accessories; do NOT copy the wearer's face or pose from Image {num}.",
                slot.label
            ),
            "style" => format!(
                "Image {num} is an ART STYLE/PALETTE reference ({}): apply ONLY its artistic medium, brushwork, lighting, and color mood.",
                slot.label
            ),
            _ => format!(
                "Image {num} is a general visual reference ({}): use relevant visual cues harmoniously without overriding the primary subject.",
                slot.label
            ),
        };
        rules.push(desc);
    }

    format!(
        "\n\n[Identity & Reference Guard]\n{}",
        rules.join("\n")
    )
}

fn extract_content_text(val: &serde_json::Value) -> Option<String> {
    if let Some(s) = val.as_str() {
        return Some(s.to_string());
    }
    if let Some(arr) = val.as_array() {
        let joined: String = arr
            .iter()
            .filter_map(|item| {
                item.get("text")
                    .and_then(|t| t.as_str())
                    .or_else(|| item.get("content").and_then(|c| c.as_str()))
            })
            .collect();
        if !joined.is_empty() {
            return Some(joined);
        }
    }
    None
}

fn extract_choice_text(val: &serde_json::Value) -> Option<String> {
    let choice = val.get("choices")?.get(0)?;
    choice
        .get("delta")
        .and_then(|d| d.get("content"))
        .and_then(extract_content_text)
        .or_else(|| {
            choice
                .get("message")
                .and_then(|m| m.get("content"))
                .and_then(extract_content_text)
        })
        .or_else(|| choice.get("text").and_then(extract_content_text))
}

fn extract_error_message(val: &serde_json::Value) -> Option<String> {
    let err = val.get("error").filter(|e| !e.is_null())?;
    err.get("message")
        .and_then(|m| m.as_str())
        .map(ToString::to_string)
        .or_else(|| err.as_str().map(ToString::to_string))
        .or_else(|| Some(err.to_string()))
}

fn parse_sse_json(line: &str) -> Option<serde_json::Value> {
    let trimmed = line.trim();
    if trimmed.is_empty() || !trimmed.starts_with("data:") {
        return None;
    }
    let payload = trimmed.trim_start_matches("data:").trim();
    if payload == "[DONE]" {
        return None;
    }
    serde_json::from_str(payload).ok()
}

pub fn parse_sse_delta(line: &str) -> Option<String> {
    parse_sse_json(line).and_then(|val| extract_choice_text(&val))
}

pub fn extract_non_stream_chat_text(raw: &str) -> Result<Option<String>, String> {
    let Ok(val) = serde_json::from_str::<serde_json::Value>(raw.trim()) else {
        return Ok(None);
    };
    if let Some(err_msg) = extract_error_message(&val) {
        return Err(err_msg);
    }
    Ok(extract_choice_text(&val))
}

fn lang_instruction(lang: &str) -> &'static str {
    match lang {
        "zh" => "Output the refined prompt in natural, descriptive Chinese.",
        "bilingual" => "Output the refined prompt primarily in English for image generation precision, keeping any exact quoted display text (such as Chinese titles or signage) verbatim.",
        _ => "Output the refined prompt in fluent, precise English.",
    }
}

pub async fn run_refine_stream(
    app: AppHandle,
    db: &Database,
    secrets: &SecretStore,
    req: PromptRefineRequest,
    cancel: CancellationToken,
) -> AppResult<String> {
    let model = repo_providers::get_model_by_id(db, &req.model_record_id)?;
    let (provider, api_key) =
        repo_providers::get_provider_with_secret(db, secrets, &model.provider_id)?;

    let templates = repo_providers::list_templates(db)?;
    let tpl: Option<PromptTemplate> = req
        .template_id
        .as_deref()
        .and_then(|tid| templates.into_iter().find(|t| t.id == tid));

    let system_base = tpl
        .as_ref()
        .map(|t| t.system_prompt.clone())
        .unwrap_or_else(|| "You are an expert AI image prompt engineer. Output ONLY the refined prompt.".to_string());
    let target_lang = req
        .target_lang
        .as_deref()
        .map(str::to_string)
        .or_else(|| tpl.as_ref().map(|t| t.target_lang.clone()))
        .unwrap_or_else(|| {
            repo_providers::get_settings(db)
                .map(|s| s.default_prompt_lang)
                .unwrap_or_else(|_| "en".to_string())
        });

    let system_prompt = format!("{system_base}\n\n{}", lang_instruction(&target_lang));

    let mut user_sections = vec![format!("User Idea:\n{}", req.raw_prompt.trim())];
    let recipe_ctx = compose_recipe_context(&req.recipe_blocks);
    if !recipe_ctx.is_empty() {
        user_sections.push(format!("Selected Visual Recipe Blocks:\n{recipe_ctx}"));
    }
    if req.identity_guard_enabled && !req.reference_images.is_empty() {
        user_sections.push(format!(
            "Attached Reference Images (will be passed to the image generator):{}",
            build_identity_guard(&req.reference_images)
        ));
    }

    let messages = vec![
        json!({ "role": "system", "content": system_prompt }),
        json!({ "role": "user", "content": user_sections.join("\n\n") }),
    ];

    stream_chat_completion(
        &app,
        &provider,
        api_key.as_deref(),
        &model.model_id,
        messages,
        &req.stream_id,
        cancel,
    )
    .await
}

pub fn build_polish_messages(
    system_prompt: &str,
    current_prompt: &str,
    history: &[PromptTurn],
    instruction: &str,
) -> Vec<serde_json::Value> {
    let cur = current_prompt.trim();
    let instr = instruction.trim();

    let mut normalized: Vec<(String, String)> = Vec::new();
    for turn in history {
        let content = turn.content.trim();
        if content.is_empty() {
            continue;
        }
        let role = if turn.role == "assistant" {
            "assistant"
        } else {
            "user"
        };
        if let Some((last_role, last_content)) = normalized.last_mut() {
            if last_role == role {
                last_content.push_str("\n\n");
                last_content.push_str(content);
                continue;
            }
        }
        normalized.push((role.to_string(), content.to_string()));
    }

    let mut messages = vec![json!({ "role": "system", "content": system_prompt })];

    if normalized.is_empty() {
        messages.push(json!({
            "role": "user",
            "content": format!("Current prompt:\n{cur}\n\nRevision instruction:\n{instr}"),
        }));
        return messages;
    }

    if normalized
        .first()
        .is_some_and(|(role, _)| role == "assistant")
    {
        normalized.insert(0, ("user".to_string(), format!("Current prompt:\n{cur}")));
    }

    let matches_last_assistant = normalized
        .last()
        .is_some_and(|(role, content)| role == "assistant" && content.trim() == cur);

    let next_user_content = if matches_last_assistant {
        instr.to_string()
    } else {
        format!("Current prompt (updated):\n{cur}\n\nRevision instruction:\n{instr}")
    };

    if let Some((last_role, last_content)) = normalized.last_mut() {
        if last_role == "user" {
            last_content.push_str("\n\n");
            last_content.push_str(&next_user_content);
        } else {
            normalized.push(("user".to_string(), next_user_content));
        }
    }

    for (role, content) in normalized {
        messages.push(json!({ "role": role, "content": content }));
    }

    messages
}

pub async fn run_polish_stream(
    app: AppHandle,
    db: &Database,
    secrets: &SecretStore,
    req: PromptPolishRequest,
    cancel: CancellationToken,
) -> AppResult<String> {
    let model = repo_providers::get_model_by_id(db, &req.model_record_id)?;
    let (provider, api_key) =
        repo_providers::get_provider_with_secret(db, secrets, &model.provider_id)?;

    let target_lang = req.target_lang.clone().unwrap_or_else(|| {
        repo_providers::get_settings(db)
            .map(|s| s.default_prompt_lang)
            .unwrap_or_else(|_| "en".to_string())
    });
    let system_prompt = format!(
        "You are an interactive AI image prompt co-pilot. Revise the current image generation prompt according to the user's feedback while keeping untouched details intact. {}\nOutput ONLY the complete revised prompt without explanations.",
        lang_instruction(&target_lang)
    );

    let messages = build_polish_messages(
        &system_prompt,
        &req.current_prompt,
        &req.history,
        &req.instruction,
    );

    stream_chat_completion(
        &app,
        &provider,
        api_key.as_deref(),
        &model.model_id,
        messages,
        &req.stream_id,
        cancel,
    )
    .await
}

async fn stream_chat_completion(
    app: &AppHandle,
    provider: &crate::models::Provider,
    api_key: Option<&str>,
    model_id: &str,
    messages: Vec<serde_json::Value>,
    stream_id: &str,
    cancel: CancellationToken,
) -> AppResult<String> {
    let client = build_client(provider, api_key, 120)?;
    let url = endpoint_url(&provider.base_url, "chat/completions");
    let body = json!({
        "model": model_id,
        "messages": messages,
        "stream": true,
        "temperature": 0.7
    });

    let resp = tokio::select! {
        _ = cancel.cancelled() => return Err(AppError::Cancelled),
        r = client.post(&url).json(&body).send() => r?,
    };

    let status = resp.status();
    if !status.is_success() {
        let err_body = resp.text().await.unwrap_or_default();
        return Err(AppError::Provider {
            status: status.as_u16(),
            message: err_body,
        });
    }

    const MAX_RAW_FALLBACK_BYTES: usize = 256 * 1024;
    let mut stream = resp.bytes_stream();
    let mut line_buf: Vec<u8> = Vec::new();
    let mut raw_body: Vec<u8> = Vec::new();
    let mut full_text = String::new();

    loop {
        let next_chunk = tokio::select! {
            _ = cancel.cancelled() => {
                let _ = app.emit("prompt-stream", PromptStreamEvent {
                    stream_id: stream_id.to_string(),
                    chunk: String::new(),
                    full_text: full_text.clone(),
                    done: true,
                    error: Some("已取消".to_string()),
                });
                return Err(AppError::Cancelled);
            }
            item = stream.next() => item,
        };

        let Some(chunk_res) = next_chunk else {
            break;
        };
        let bytes = chunk_res?;
        if raw_body.len() < MAX_RAW_FALLBACK_BYTES {
            let take = (MAX_RAW_FALLBACK_BYTES - raw_body.len()).min(bytes.len());
            raw_body.extend_from_slice(&bytes[..take]);
        }
        line_buf.extend_from_slice(&bytes);

        while let Some(pos) = line_buf.iter().position(|&b| b == b'\n') {
            let line_bytes: Vec<u8> = line_buf.drain(..=pos).collect();
            let line = String::from_utf8_lossy(&line_bytes);
            if let Some(val) = parse_sse_json(&line) {
                if val.get("choices").is_none() {
                    if let Some(err_msg) = extract_error_message(&val) {
                        return Err(AppError::Provider {
                            status: 200,
                            message: err_msg,
                        });
                    }
                }
                if let Some(delta) = extract_choice_text(&val) {
                    if !delta.is_empty() {
                        full_text.push_str(&delta);
                        let _ = app.emit(
                            "prompt-stream",
                            PromptStreamEvent {
                                stream_id: stream_id.to_string(),
                                chunk: delta,
                                full_text: full_text.clone(),
                                done: false,
                                error: None,
                            },
                        );
                    }
                }
            }
        }
    }

    if !line_buf.is_empty() {
        let tail = String::from_utf8_lossy(&line_buf);
        if let Some(val) = parse_sse_json(&tail) {
            if val.get("choices").is_none() {
                if let Some(err_msg) = extract_error_message(&val) {
                    return Err(AppError::Provider {
                        status: 200,
                        message: err_msg,
                    });
                }
            }
            if let Some(delta) = extract_choice_text(&val) {
                full_text.push_str(&delta);
            }
        }
    }

    if full_text.trim().is_empty() && !raw_body.is_empty() {
        let raw_str = String::from_utf8_lossy(&raw_body);
        match extract_non_stream_chat_text(&raw_str) {
            Ok(Some(text)) if !text.trim().is_empty() => {
                full_text = text;
            }
            Ok(_) => {}
            Err(err_msg) => {
                return Err(AppError::Provider {
                    status: 200,
                    message: err_msg,
                });
            }
        }
    }

    if full_text.trim().is_empty() {
        return Err(AppError::Protocol(
            "模型返回内容为空，请重试或更换文本模型".into(),
        ));
    }

    let _ = app.emit(
        "prompt-stream",
        PromptStreamEvent {
            stream_id: stream_id.to_string(),
            chunk: String::new(),
            full_text: full_text.clone(),
            done: true,
            error: None,
        },
    );

    Ok(full_text.trim().to_string())
}

pub async fn reverse_prompt_from_image(
    db: &Database,
    secrets: &SecretStore,
    vault: &FileVault,
    model_record_id: &str,
    slot: &ReferenceImageSlot,
    target_lang: &str,
) -> AppResult<String> {
    let model = repo_providers::get_model_by_id(db, model_record_id)?;
    let (provider, api_key) =
        repo_providers::get_provider_with_secret(db, secrets, &model.provider_id)?;

    let abs_path = resolve_slot_file_path(db, vault, slot)?;
    let bytes = std::fs::read(&abs_path)?;
    let mime = mime_guess::from_path(&abs_path)
        .first_or_octet_stream()
        .to_string();
    let data_uri = format!("data:{mime};base64,{}", STANDARD.encode(bytes));

    let client = build_client(&provider, api_key.as_deref(), 90)?;
    let url = endpoint_url(&provider.base_url, "chat/completions");
    let body = json!({
        "model": model.model_id,
        "messages": [
            {
                "role": "system",
                "content": format!(
                    "You are an AI art reverse-engineering specialist. Describe this image as a concise, high-precision image generation prompt covering subject, pose, clothing, composition, lighting, color palette, and artistic medium. {}",
                    lang_instruction(target_lang)
                )
            },
            {
                "role": "user",
                "content": [
                    { "type": "text", "text": "Reverse-engineer an image generation prompt from this reference image. Output ONLY the prompt." },
                    { "type": "image_url", "image_url": { "url": data_uri } }
                ]
            }
        ],
        "temperature": 0.4
    });

    let resp = client.post(&url).json(&body).send().await?;
    let status = resp.status();
    if !status.is_success() {
        let msg = resp.text().await.unwrap_or_default();
        return Err(AppError::Provider {
            status: status.as_u16(),
            message: msg,
        });
    }
    let val: serde_json::Value = resp.json().await?;
    let text = val
        .get("choices")
        .and_then(|c| c.get(0))
        .and_then(|c0| c0.get("message"))
        .and_then(|m| m.get("content"))
        .and_then(|c| c.as_str())
        .ok_or_else(|| AppError::Protocol("Vision 模型未返回有效文本内容".into()))?;
    Ok(text.trim().to_string())
}

fn extract_legacy_vault_rel(raw: &str) -> Option<String> {
    let normalized = raw.replace('\\', "/");
    if let Some(idx) = normalized.rfind("/vault/") {
        let rel = normalized[idx + "/vault/".len()..].trim_start_matches('/');
        if !rel.is_empty() {
            return Some(rel.to_string());
        }
    }
    None
}

pub fn resolve_slot_file_path(
    db: &Database,
    vault: &FileVault,
    slot: &ReferenceImageSlot,
) -> AppResult<std::path::PathBuf> {
    match slot.source.as_str() {
        "pack" => {
            let pack_id = slot
                .pack_id
                .as_deref()
                .ok_or_else(|| AppError::Validation("外挂素材缺少 pack_id".into()))?;
            let pack = repo_packs::get_pack_by_id(db, pack_id)?;
            FileVault::resolve_safe_path(std::path::Path::new(&pack.root_path), &slot.local_path)
        }
        "vault" => {
            if let Some(rel) = extract_legacy_vault_rel(&slot.local_path) {
                if let Ok(resolved) = vault.resolve_vault_file(&rel) {
                    return Ok(resolved);
                }
            }
            let p = std::path::Path::new(&slot.local_path);
            if p.is_absolute() {
                Ok(p.to_path_buf())
            } else {
                vault.resolve_vault_file(&slot.local_path)
            }
        }
        _ => Ok(std::path::PathBuf::from(&slot.local_path)),
    }
}

#[derive(Debug, serde::Deserialize)]
struct RawExtractedVar {
    #[serde(default)]
    key: String,
    #[serde(default)]
    label: String,
    #[serde(default)]
    default_value: String,
}

#[derive(Debug, serde::Deserialize)]
struct RawExtractedTemplate {
    #[serde(default)]
    title: String,
    #[serde(default)]
    category: String,
    #[serde(default)]
    tags: Vec<String>,
    #[serde(default)]
    template_prompt: String,
    #[serde(default)]
    variables: Vec<RawExtractedVar>,
}

pub fn build_inspiration_extract_system_prompt(ui_locale: &str) -> &'static str {
    if ui_locale.eq_ignore_ascii_case("en") {
        "You convert an image generation prompt into a reusable parameterized prompt template.\n\
Keep the artistic style, lighting, color palette, composition, camera lens, medium, texture, and quality descriptors intact.\n\
Identify 2 to 5 interchangeable concrete elements (such as subject/character, pose, outfit, scene/background, prop, or quoted text) and replace each with a concise {{variable_key}} placeholder (snake_case identifier, e.g. {{subject}}, {{outfit}}, {{scene}}).\n\
Reuse the same placeholder for repeated mentions. Describe dependent details such as reflections relative to the variable, never hard-code its original color or identity.\n\
Respond ONLY with strict JSON in this exact schema (no markdown explanation):\n\
{\"title\":\"short English title (<=28 chars)\",\"category\":\"one of Portrait|Poster|Product|Illustration|Photography|UI Design|General\",\"tags\":[\"tag1\",\"tag2\"],\"template_prompt\":\"...{{key}}...\",\"variables\":[{\"key\":\"key\",\"label\":\"English UI label\",\"default_value\":\"original value from prompt\"}]}"
    } else {
        "You convert an image generation prompt into a reusable parameterized prompt template.\n\
Keep the artistic style, lighting, color palette, composition, camera lens, medium, texture, and quality descriptors intact.\n\
Identify 2 to 5 interchangeable concrete elements (such as subject/character, pose, outfit, scene/background, prop, or quoted text) and replace each with a concise {{variable_key}} placeholder (Chinese or snake_case identifier, e.g. {{subject}}, {{outfit}}, {{scene}}).\n\
Reuse the same placeholder for repeated mentions. Describe dependent details such as reflections relative to the variable, never hard-code its original color or identity.\n\
Respond ONLY with strict JSON in this exact schema (no markdown explanation):\n\
{\"title\":\"short Chinese title (<=12 chars)\",\"category\":\"one of 人像|海报|产品|插画|摄影|UI设计|通用\",\"tags\":[\"tag1\",\"tag2\"],\"template_prompt\":\"...{{key}}...\",\"variables\":[{\"key\":\"key\",\"label\":\"Chinese UI label\",\"default_value\":\"original value from prompt\"}]}"
    }
}

pub fn parse_extracted_template_json(raw: &str) -> AppResult<ExtractedTemplateDraft> {
    parse_extracted_template_json_for_locale(raw, false)
}

pub fn parse_extracted_template_json_for_locale(
    raw: &str,
    is_en: bool,
) -> AppResult<ExtractedTemplateDraft> {
    let trimmed = raw
        .trim()
        .trim_start_matches("```json")
        .trim_start_matches("```")
        .trim_end_matches("```")
        .trim();
    let json_slice = if let (Some(start), Some(end)) = (trimmed.find('{'), trimmed.rfind('}')) {
        &trimmed[start..=end]
    } else {
        trimmed
    };

    let parsed: RawExtractedTemplate = serde_json::from_str(json_slice)
        .map_err(|e| AppError::Protocol(format!("解析模板提取 JSON 失败: {e}")))?;

    let template_prompt = parsed.template_prompt.trim().to_string();
    if template_prompt.is_empty() {
        return Err(AppError::Protocol("AI 返回的 template_prompt 为空".into()));
    }

    let variables = parsed
        .variables
        .into_iter()
        .filter_map(|v| {
            let key = v.key.trim().to_string();
            if key.is_empty() {
                return None;
            }
            let label = if v.label.trim().is_empty() {
                key.clone()
            } else {
                v.label.trim().to_string()
            };
            Some(TemplateVariable {
                key,
                label,
                default_value: v.default_value.trim().to_string(),
            })
        })
        .collect();

    let tags = parsed
        .tags
        .into_iter()
        .map(|t| t.trim().to_string())
        .filter(|t| !t.is_empty())
        .collect();

    let title = if parsed.title.trim().is_empty() {
        if is_en {
            "AI Extracted Template".to_string()
        } else {
            "AI 提炼模板".to_string()
        }
    } else {
        parsed.title.trim().to_string()
    };
    let category = if parsed.category.trim().is_empty() {
        if is_en {
            "General".to_string()
        } else {
            "通用".to_string()
        }
    } else {
        parsed.category.trim().to_string()
    };

    Ok(ExtractedTemplateDraft {
        title,
        category,
        tags,
        template_prompt,
        variables,
    })
}

pub async fn extract_inspiration_template(
    db: &Database,
    secrets: &SecretStore,
    model_record_id: &str,
    original_prompt: &str,
    ui_locale: &str,
) -> AppResult<ExtractedTemplateDraft> {
    if original_prompt.trim().is_empty() {
        return Err(AppError::Validation("请先输入或反推原始 Prompt".into()));
    }

    let model = repo_providers::get_model_by_id(db, model_record_id)?;
    let (provider, api_key) =
        repo_providers::get_provider_with_secret(db, secrets, &model.provider_id)?;

    let client = build_client(&provider, api_key.as_deref(), 90)?;
    let url = endpoint_url(&provider.base_url, "chat/completions");

    let is_en = ui_locale.eq_ignore_ascii_case("en");
    let system_prompt = build_inspiration_extract_system_prompt(ui_locale);

    let body = json!({
        "model": model.model_id,
        "messages": [
            { "role": "system", "content": system_prompt },
            { "role": "user", "content": format!("Original prompt:\n{}", original_prompt.trim()) }
        ],
        "temperature": 0.3
    });

    let resp = client.post(&url).json(&body).send().await?;
    let status = resp.status();
    if !status.is_success() {
        let msg = resp.text().await.unwrap_or_default();
        return Err(AppError::Provider {
            status: status.as_u16(),
            message: msg,
        });
    }

    let val: serde_json::Value = resp.json().await?;
    let text = val
        .get("choices")
        .and_then(|c| c.get(0))
        .and_then(|c0| c0.get("message"))
        .and_then(|m| m.get("content"))
        .and_then(|s| s.as_str())
        .ok_or_else(|| AppError::Protocol("模型未返回有效文本内容".into()))?;

    parse_extracted_template_json_for_locale(text, is_en)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parse_sse_delta_supports_string_array_and_message_variants() {
        let standard = r#"data: {"choices":[{"delta":{"content":"hello "}}]}"#;
        assert_eq!(parse_sse_delta(standard).as_deref(), Some("hello "));

        let parts = r#"data: {"choices":[{"delta":{"content":[{"type":"text","text":"sunlit "},{"type":"text","text":"cafe"}]}}]}"#;
        assert_eq!(parse_sse_delta(parts).as_deref(), Some("sunlit cafe"));

        let message_line = r#"data: {"choices":[{"message":{"content":"full fallback"}}]}"#;
        assert_eq!(
            parse_sse_delta(message_line).as_deref(),
            Some("full fallback")
        );

        assert_eq!(parse_sse_delta("data: [DONE]"), None);
    }

    #[test]
    fn extract_non_stream_chat_text_handles_json_response_and_errors() {
        let ok_json = r#"{"choices":[{"message":{"content":"refined cinematic scene"}}]}"#;
        assert_eq!(
            extract_non_stream_chat_text(ok_json).unwrap().as_deref(),
            Some("refined cinematic scene")
        );

        let err_json = r#"{"error":{"message":"Upstream quota exceeded"}}"#;
        let err = extract_non_stream_chat_text(err_json).unwrap_err();
        assert!(err.contains("Upstream quota exceeded"));
    }

    #[test]
    fn build_polish_messages_strictly_alternates_roles_across_all_history_shapes() {
        // 1. Empty history -> system + single user message
        let empty = build_polish_messages("sys", "base prompt", &[], "make it warmer");
        assert_eq!(empty.len(), 2);
        assert_eq!(empty[0]["role"], "system");
        assert_eq!(empty[1]["role"], "user");
        let body = empty[1]["content"].as_str().unwrap();
        assert!(body.contains("base prompt"));
        assert!(body.contains("make it warmer"));

        // 2. Clean alternating history matching current_prompt -> direct instruction
        let history = vec![
            PromptTurn {
                role: "user".into(),
                content: "sunset beach".into(),
                created_at: 1,
            },
            PromptTurn {
                role: "assistant".into(),
                content: "golden sunset on a quiet beach".into(),
                created_at: 2,
            },
        ];
        let matched = build_polish_messages(
            "sys",
            "golden sunset on a quiet beach",
            &history,
            "add waves",
        );
        let roles: Vec<&str> = matched
            .iter()
            .map(|m| m["role"].as_str().unwrap())
            .collect();
        assert_eq!(roles, vec!["system", "user", "assistant", "user"]);
        assert_eq!(matched[3]["content"], "add waves");

        // 3. Manually edited current_prompt includes updated prompt in trailing user message
        let edited = build_polish_messages(
            "sys",
            "golden sunset on a rocky beach",
            &history,
            "add waves",
        );
        let edited_roles: Vec<&str> = edited
            .iter()
            .map(|m| m["role"].as_str().unwrap())
            .collect();
        assert_eq!(edited_roles, vec!["system", "user", "assistant", "user"]);
        let last_body = edited[3]["content"].as_str().unwrap();
        assert!(last_body.contains("golden sunset on a rocky beach"));
        assert!(last_body.contains("add waves"));

        // 4. Legacy history with consecutive user turns never produces consecutive roles
        let noisy = vec![
            PromptTurn {
                role: "user".into(),
                content: "first".into(),
                created_at: 1,
            },
            PromptTurn {
                role: "user".into(),
                content: "second".into(),
                created_at: 2,
            },
        ];
        let cleaned = build_polish_messages("sys", "cur", &noisy, "third");
        for pair in cleaned.windows(2) {
            assert_ne!(pair[0]["role"], pair[1]["role"]);
        }
    }
}
