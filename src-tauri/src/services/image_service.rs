use std::time::Instant;

use base64::engine::general_purpose::STANDARD;
use base64::Engine;
use chrono::Utc;
use reqwest::multipart::{Form, Part};
use serde_json::{json, Map, Value};
use tokio_util::sync::CancellationToken;
use uuid::Uuid;

use crate::db::{repo_generations, repo_providers, Database};
use crate::error::{AppError, AppResult};
use crate::models::{
    AssetRecord, GalleryItem, GenerationParams, GenerationRecord, GenerationRequest, ModelRecord,
    PromptTurn, Provider, RecipeBlocks, ReferenceImageSlot,
};
use crate::services::http::{build_client, endpoint_url};
use crate::services::image_extractor::{
    extra_body_to_form_entries, extract_from_chat_completions, extract_from_images_api,
    merge_extra_body, ExtractedImage, ExtractedImageSource,
};
use crate::services::prompt_service::{build_identity_guard, compose_recipe_context, resolve_slot_file_path};
use crate::storage::secrets::SecretStore;
use crate::storage::vault::FileVault;

pub fn compose_final_image_prompt(req: &GenerationRequest) -> String {
    let base = if req.refined_prompt.trim().is_empty() {
        req.raw_prompt.trim().to_string()
    } else {
        req.refined_prompt.trim().to_string()
    };

    let mut sections = vec![base];

    // If user didn't refine via LLM yet (refined_prompt is empty), append recipe blocks automatically
    if req.refined_prompt.trim().is_empty() {
        let recipe_ctx = compose_recipe_context(&req.recipe_blocks);
        if !recipe_ctx.is_empty() {
            sections.push(recipe_ctx);
        }
    }

    if !req.negative_prompt.trim().is_empty() {
        sections.push(format!("Avoid / Negative: {}", req.negative_prompt.trim()));
    }

    if req.identity_guard_enabled && !req.reference_images.is_empty() {
        let guard = build_identity_guard(&req.reference_images);
        if !guard.trim().is_empty() {
            sections.push(guard.trim().to_string());
        }
    }

    sections.join("\n\n")
}

pub fn resolve_image_route(model: &ModelRecord, has_refs: bool) -> (&'static str, &'static str) {
    if model.image_protocol == "chat_completions" {
        return ("chat_completions", "chat_completions");
    }
    if has_refs && model.supports_edit {
        return ("images_edits", "images_edits");
    }
    ("images_api", "images_api")
}

pub async fn execute_generation(
    db: &Database,
    secrets: &SecretStore,
    vault: &FileVault,
    generation_id: &str,
    req: GenerationRequest,
    cancel: CancellationToken,
) -> AppResult<Vec<GalleryItem>> {
    execute_generation_inner(db, secrets, vault, generation_id, req, cancel, false).await
}

pub async fn regenerate_existing_generation(
    db: &Database,
    secrets: &SecretStore,
    vault: &FileVault,
    generation_id: &str,
    cancel: CancellationToken,
) -> AppResult<Vec<GalleryItem>> {
    let gen = repo_generations::get_generation_by_id(db, generation_id)?;
    let models = repo_providers::list_models(db, None)?;
    let settings = repo_providers::get_settings(db)?;

    let image_models: Vec<ModelRecord> = models
        .into_iter()
        .filter(|m| m.role == "image_gen")
        .collect();

    let resolved_model = image_models
        .iter()
        .find(|m| {
            gen.image_provider_id.as_deref() == Some(m.provider_id.as_str())
                && m.model_id == gen.image_model_id
        })
        .or_else(|| image_models.iter().find(|m| m.model_id == gen.image_model_id))
        .or_else(|| {
            settings
                .default_image_model_id
                .as_deref()
                .and_then(|id| image_models.iter().find(|m| m.id == id))
        })
        .or_else(|| image_models.first())
        .ok_or_else(|| {
            AppError::Validation("未找到可用的生图模型，请先在「设置」中配置生图模型".into())
        })?;

    let recipe_blocks: RecipeBlocks =
        serde_json::from_str(&gen.recipe_blocks_json).unwrap_or_default();
    let prompt_turns: Vec<PromptTurn> =
        serde_json::from_str(&gen.prompt_turns_json).unwrap_or_default();
    let params: GenerationParams = serde_json::from_str(&gen.params_json).unwrap_or_default();
    let reference_images: Vec<ReferenceImageSlot> =
        serde_json::from_str(&gen.reference_images_json).unwrap_or_default();

    let req = GenerationRequest {
        raw_prompt: gen.raw_prompt,
        refined_prompt: gen.refined_prompt,
        negative_prompt: gen.negative_prompt,
        recipe_blocks,
        identity_guard_enabled: gen.identity_guard_enabled,
        prompt_turns,
        template_id: gen.template_id,
        prompt_model_ref: gen.prompt_model_ref,
        image_model_id: resolved_model.id.clone(),
        params,
        reference_images,
        series_id: gen.series_id,
        series_title: gen.series_title,
        series_page_index: gen.series_page_index,
        series_page_title: gen.series_page_title,
        series_page_id: gen.series_page_id,
        source_generation_id: gen.source_generation_id,
    };

    execute_generation_inner(db, secrets, vault, generation_id, req, cancel, true).await
}

async fn execute_generation_inner(
    db: &Database,
    secrets: &SecretStore,
    vault: &FileVault,
    generation_id: &str,
    req: GenerationRequest,
    cancel: CancellationToken,
    reuse_existing: bool,
) -> AppResult<Vec<GalleryItem>> {
    let start = Instant::now();
    let model = repo_providers::get_model_by_id(db, &req.image_model_id)?;
    let (provider, api_key) =
        repo_providers::get_provider_with_secret(db, secrets, &model.provider_id)?;

    let now = Utc::now().timestamp_millis();

    // Archive local uploaded reference images into vault/refs so Remix works forever
    let mut archived_refs = Vec::with_capacity(req.reference_images.len());
    for slot in &req.reference_images {
        let mut cloned = slot.clone();
        if cloned.source == "local_upload" {
            let src_path = std::path::Path::new(&cloned.local_path);
            if src_path.exists() {
                if let Ok(archived) = vault.archive_reference_image(src_path) {
                    cloned.local_path = archived;
                    cloned.source = "vault".to_string();
                }
            }
        }
        archived_refs.push(cloned);
    }

    let (route_kind, stored_protocol) = resolve_image_route(&model, !archived_refs.is_empty());

    let gen_record = GenerationRecord {
        id: generation_id.to_string(),
        status: "running".to_string(),
        raw_prompt: req.raw_prompt.clone(),
        refined_prompt: req.refined_prompt.clone(),
        negative_prompt: req.negative_prompt.clone(),
        recipe_blocks_json: serde_json::to_string(&req.recipe_blocks)?,
        identity_guard_enabled: req.identity_guard_enabled,
        prompt_turns_json: serde_json::to_string(&req.prompt_turns)?,
        template_id: req.template_id.clone(),
        prompt_model_ref: req.prompt_model_ref.clone(),
        image_provider_id: Some(provider.id.clone()),
        image_model_id: model.model_id.clone(),
        image_protocol: stored_protocol.to_string(),
        params_json: serde_json::to_string(&req.params)?,
        reference_images_json: serde_json::to_string(&archived_refs)?,
        error_message: None,
        duration_ms: None,
        series_id: req.series_id.clone(),
        series_title: req.series_title.clone(),
        series_page_index: req.series_page_index,
        series_page_title: req.series_page_title.clone(),
        series_page_id: req.series_page_id.clone(),
        source_generation_id: req.source_generation_id.clone(),
        created_at: now,
    };
    if reuse_existing {
        repo_generations::reset_generation_for_rerun(
            db,
            generation_id,
            &provider.id,
            &model.model_id,
            stored_protocol,
            &gen_record.reference_images_json,
        )?;
    } else {
        repo_generations::insert_generation(db, &gen_record)?;
    }

    let final_prompt = compose_final_image_prompt(&req);
    let client = build_client(&provider, api_key.as_deref(), 240)?;

    let result: AppResult<Vec<ExtractedImage>> = tokio::select! {
        _ = cancel.cancelled() => Err(AppError::Cancelled),
        res = dispatch_image_request(
            &client,
            db,
            vault,
            &provider,
            &model,
            route_kind,
            &final_prompt,
            &req.params,
            &archived_refs,
        ) => res,
    };

    let extracted = match result {
        Ok(list) => list,
        Err(err) => {
            let status = if matches!(err, AppError::Cancelled) {
                "cancelled"
            } else {
                "failed"
            };
            let _ = repo_generations::update_generation_status(
                db,
                generation_id,
                status,
                Some(&err.to_string()),
                Some(start.elapsed().as_millis() as i64),
            );
            return Err(err);
        }
    };

    let mut created_items = Vec::new();
    for item in extracted {
        if cancel.is_cancelled() {
            let _ = repo_generations::update_generation_status(
                db,
                generation_id,
                "cancelled",
                Some("任务已取消"),
                Some(start.elapsed().as_millis() as i64),
            );
            return Err(AppError::Cancelled);
        }

        let (bytes, mime_hint) = match item.source {
            ExtractedImageSource::Bytes { data, mime_type } => (data, Some(mime_type)),
            ExtractedImageSource::Url(url) => {
                let dl = client.get(&url).send().await?;
                if !dl.status().is_success() {
                    return Err(AppError::Provider {
                        status: dl.status().as_u16(),
                        message: format!("下载生成图片失败: {url}"),
                    });
                }
                let ct = dl
                    .headers()
                    .get(reqwest::header::CONTENT_TYPE)
                    .and_then(|v| v.to_str().ok())
                    .map(ToString::to_string);
                let b = dl.bytes().await?.to_vec();
                (b, ct)
            }
        };

        let saved = vault.save_generated_image(&bytes, mime_hint.as_deref())?;
        let asset = AssetRecord {
            id: Uuid::new_v4().to_string(),
            generation_id: generation_id.to_string(),
            asset_type: "image".to_string(),
            file_path: saved.file_path,
            thumb_path: saved.thumb_path,
            width: saved.width,
            height: saved.height,
            mime_type: saved.mime_type,
            file_size: Some(saved.file_size),
            is_favorite: false,
            tags_json: "[]".to_string(),
            poster_doc_json: None,
            series_page_id: gen_record.series_page_id.clone(),
            created_at: Utc::now().timestamp_millis(),
        };
        repo_generations::insert_asset(db, &asset)?;
        created_items.push(GalleryItem {
            asset,
            generation: gen_record.clone(),
            series_id: gen_record.series_id.clone(),
            series_title: gen_record.series_title.clone(),
            series_page_index: gen_record.series_page_index,
            series_page_title: gen_record.series_page_title.clone(),
        });
    }

    let elapsed = start.elapsed().as_millis() as i64;
    repo_generations::update_generation_status(db, generation_id, "succeeded", None, Some(elapsed))?;

    Ok(created_items)
}

#[allow(clippy::too_many_arguments)]
async fn dispatch_image_request(
    client: &reqwest::Client,
    db: &Database,
    vault: &FileVault,
    provider: &Provider,
    model: &ModelRecord,
    route_kind: &str,
    prompt: &str,
    params: &GenerationParams,
    refs: &[ReferenceImageSlot],
) -> AppResult<Vec<ExtractedImage>> {
    match route_kind {
        "chat_completions" => {
            call_chat_image(client, db, vault, provider, model, prompt, params, refs).await
        }
        "images_edits" if model.edit_transport == "multipart" => {
            call_images_edits_multipart(client, db, vault, provider, model, prompt, params, refs)
                .await
        }
        "images_edits" => {
            call_images_json(
                client,
                db,
                vault,
                provider,
                model,
                prompt,
                params,
                refs,
                "images/edits",
            )
            .await
        }
        _ => {
            call_images_json(
                client,
                db,
                vault,
                provider,
                model,
                prompt,
                params,
                refs,
                "images/generations",
            )
            .await
        }
    }
}

pub fn build_standard_image_body(
    model_id: &str,
    prompt: &str,
    params: &GenerationParams,
    ref_data_uris: &[String],
) -> Value {
    let mut map = Map::new();
    map.insert("model".into(), Value::String(model_id.to_string()));
    map.insert("prompt".into(), Value::String(prompt.to_string()));
    if let Some(n) = params.n {
        map.insert("n".into(), json!(n));
    }
    if let Some(ref size) = params.size.as_deref().filter(|s| !s.trim().is_empty() && *s != "auto")
    {
        map.insert("size".into(), Value::String(size.to_string()));
    }
    if let Some(ref res) = params
        .resolution
        .as_deref()
        .filter(|s| !s.trim().is_empty() && *s != "auto")
    {
        map.insert("resolution".into(), Value::String(res.to_string()));
    }
    if let Some(ref q) = params
        .quality
        .as_deref()
        .filter(|s| !s.trim().is_empty() && *s != "auto")
    {
        map.insert("quality".into(), Value::String(q.to_string()));
    }
    if let Some(ref bg) = params
        .background
        .as_deref()
        .filter(|s| !s.trim().is_empty() && *s != "auto")
    {
        map.insert("background".into(), Value::String(bg.to_string()));
    }
    if !ref_data_uris.is_empty() {
        map.insert("reference_images".into(), json!(ref_data_uris));
    }

    merge_extra_body(Value::Object(map), &params.extra_body)
}

#[allow(clippy::too_many_arguments)]
async fn call_images_json(
    client: &reqwest::Client,
    db: &Database,
    vault: &FileVault,
    provider: &Provider,
    model: &ModelRecord,
    prompt: &str,
    params: &GenerationParams,
    refs: &[ReferenceImageSlot],
    endpoint: &str,
) -> AppResult<Vec<ExtractedImage>> {
    let mut data_uris = Vec::new();
    if endpoint == "images/edits" || model.edit_transport == "json_refs" {
        for slot in refs {
            data_uris.push(read_slot_as_data_uri(db, vault, slot)?);
        }
    }

    let body = build_standard_image_body(&model.model_id, prompt, params, &data_uris);
    let url = endpoint_url(&provider.base_url, endpoint);
    let resp = client.post(&url).json(&body).send().await?;
    let status = resp.status();
    if !status.is_success() {
        let msg = resp.text().await.unwrap_or_default();
        return Err(AppError::Provider {
            status: status.as_u16(),
            message: msg,
        });
    }
    let val: Value = resp.json().await?;
    extract_from_images_api(&val)
}

#[allow(clippy::too_many_arguments)]
async fn call_images_edits_multipart(
    client: &reqwest::Client,
    db: &Database,
    vault: &FileVault,
    provider: &Provider,
    model: &ModelRecord,
    prompt: &str,
    params: &GenerationParams,
    refs: &[ReferenceImageSlot],
) -> AppResult<Vec<ExtractedImage>> {
    let mut form = Form::new()
        .text("model", model.model_id.clone())
        .text("prompt", prompt.to_string());

    if let Some(n) = params.n {
        form = form.text("n", n.to_string());
    }
    if let Some(ref size) = params.size.as_deref().filter(|s| !s.trim().is_empty() && *s != "auto")
    {
        form = form.text("size", size.to_string());
    }
    if let Some(ref res) = params
        .resolution
        .as_deref()
        .filter(|s| !s.trim().is_empty() && *s != "auto")
    {
        form = form.text("resolution", res.to_string());
    }
    if let Some(ref q) = params
        .quality
        .as_deref()
        .filter(|s| !s.trim().is_empty() && *s != "auto")
    {
        form = form.text("quality", q.to_string());
    }
    if let Some(ref bg) = params
        .background
        .as_deref()
        .filter(|s| !s.trim().is_empty() && *s != "auto")
    {
        form = form.text("background", bg.to_string());
    }

    for (k, v) in extra_body_to_form_entries(&params.extra_body) {
        form = form.text(k, v);
    }

    let field_name = if refs.len() > 1 { "image[]" } else { "image" };
    for (idx, slot) in refs.iter().enumerate() {
        let abs = resolve_slot_file_path(db, vault, slot)?;
        let bytes = std::fs::read(&abs)?;
        let mime = mime_guess::from_path(&abs)
            .first_or_octet_stream()
            .to_string();
        let filename = abs
            .file_name()
            .and_then(|n| n.to_str())
            .map(ToString::to_string)
            .unwrap_or_else(|| format!("ref-{idx}.png"));
        let part = Part::bytes(bytes)
            .file_name(filename)
            .mime_str(&mime)
            .map_err(|e| AppError::Protocol(format!("构造参考图表单失败: {e}")))?;
        form = form.part(field_name, part);
    }

    let url = endpoint_url(&provider.base_url, "images/edits");
    let resp = client.post(&url).multipart(form).send().await?;
    let status = resp.status();
    if !status.is_success() {
        let msg = resp.text().await.unwrap_or_default();
        return Err(AppError::Provider {
            status: status.as_u16(),
            message: msg,
        });
    }
    let val: Value = resp.json().await?;
    extract_from_images_api(&val)
}

#[allow(clippy::too_many_arguments)]
async fn call_chat_image(
    client: &reqwest::Client,
    db: &Database,
    vault: &FileVault,
    provider: &Provider,
    model: &ModelRecord,
    prompt: &str,
    params: &GenerationParams,
    refs: &[ReferenceImageSlot],
) -> AppResult<Vec<ExtractedImage>> {
    let content = if refs.is_empty() {
        Value::String(prompt.to_string())
    } else {
        let mut parts = vec![json!({ "type": "text", "text": prompt })];
        for slot in refs {
            let uri = read_slot_as_data_uri(db, vault, slot)?;
            parts.push(json!({
                "type": "image_url",
                "image_url": { "url": uri }
            }));
        }
        Value::Array(parts)
    };

    let mut base = json!({
        "model": model.model_id,
        "messages": [
            { "role": "user", "content": content }
        ],
        "stream": false
    });

    if let Some(ref size) = params.size.as_deref().filter(|s| !s.trim().is_empty() && *s != "auto")
    {
        if let Some(obj) = base.as_object_mut() {
            obj.insert("size".into(), Value::String(size.to_string()));
        }
    }
    let body = merge_extra_body(base, &params.extra_body);
    let url = endpoint_url(&provider.base_url, "chat/completions");
    let resp = client.post(&url).json(&body).send().await?;
    let status = resp.status();
    if !status.is_success() {
        let msg = resp.text().await.unwrap_or_default();
        return Err(AppError::Provider {
            status: status.as_u16(),
            message: msg,
        });
    }
    let val: Value = resp.json().await?;
    extract_from_chat_completions(&val)
}

fn read_slot_as_data_uri(
    db: &Database,
    vault: &FileVault,
    slot: &ReferenceImageSlot,
) -> AppResult<String> {
    let abs = resolve_slot_file_path(db, vault, slot)?;
    let bytes = std::fs::read(&abs)?;
    let mime = mime_guess::from_path(&abs)
        .first_or_octet_stream()
        .to_string();
    Ok(format!("data:{mime};base64,{}", STANDARD.encode(bytes)))
}
