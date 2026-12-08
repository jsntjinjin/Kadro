use std::path::PathBuf;

use base64::engine::general_purpose::STANDARD;
use base64::Engine;
use tauri::State;

use crate::db::repo_inspirations;
use crate::error::{AppError, AppResult};
use crate::models::{
    ArchivedRefImage, ExtractedTemplateDraft, InspirationQuery, InspirationTemplate,
    InspirationTemplateInput,
};
use crate::services::prompt_service;
use crate::AppState;

const MAX_INSPIRATION_IMAGE_BYTES: usize = 25 * 1024 * 1024;

#[tauri::command]
pub fn list_inspirations(
    state: State<'_, AppState>,
    query: InspirationQuery,
) -> AppResult<Vec<InspirationTemplate>> {
    repo_inspirations::list_inspirations(&state.db, &query)
}

#[tauri::command]
pub fn save_inspiration(
    state: State<'_, AppState>,
    input: InspirationTemplateInput,
) -> AppResult<InspirationTemplate> {
    repo_inspirations::save_inspiration(&state.db, input)
}

#[tauri::command]
pub fn delete_inspiration(state: State<'_, AppState>, id: String) -> AppResult<()> {
    repo_inspirations::delete_inspiration(&state.db, &id)
}

#[tauri::command]
pub fn toggle_inspiration_favorite(state: State<'_, AppState>, id: String) -> AppResult<bool> {
    repo_inspirations::toggle_inspiration_favorite(&state.db, &id)
}

#[tauri::command]
pub fn increment_inspiration_usage(state: State<'_, AppState>, id: String) -> AppResult<i64> {
    repo_inspirations::increment_inspiration_usage(&state.db, &id)
}

#[tauri::command]
pub fn import_inspiration_image_path(
    state: State<'_, AppState>,
    source_path: String,
) -> AppResult<ArchivedRefImage> {
    let src = PathBuf::from(&source_path);
    if !src.is_file() {
        return Err(AppError::NotFound(format!("文件不存在: {source_path}")));
    }
    state.vault.archive_reference_image_with_thumb(&src)
}

#[tauri::command]
pub fn import_inspiration_image_base64(
    state: State<'_, AppState>,
    base64_data: String,
    mime_type: Option<String>,
) -> AppResult<ArchivedRefImage> {
    let trimmed = base64_data.trim();
    let (inferred_mime, raw_b64) = if let Some(rest) = trimmed.strip_prefix("data:") {
        if let Some((meta, payload)) = rest.split_once(";base64,") {
            (Some(meta.to_string()), payload.trim())
        } else {
            (mime_type, trimmed)
        }
    } else {
        (mime_type, trimmed)
    };

    if raw_b64.is_empty() {
        return Err(AppError::Validation("图片数据为空".into()));
    }
    let bytes = STANDARD
        .decode(raw_b64)
        .map_err(|e| AppError::Validation(format!("解析图片 Base64 失败: {e}")))?;
    if bytes.is_empty() {
        return Err(AppError::Validation("图片内容为空".into()));
    }
    if bytes.len() > MAX_INSPIRATION_IMAGE_BYTES {
        return Err(AppError::Validation("参考图大小不能超过 25MB".into()));
    }

    state
        .vault
        .archive_reference_bytes(&bytes, inferred_mime.as_deref())
}

#[tauri::command]
pub async fn extract_inspiration_template(
    state: State<'_, AppState>,
    model_record_id: String,
    original_prompt: String,
) -> AppResult<ExtractedTemplateDraft> {
    let ui_locale = state
        .ui_locale
        .read()
        .map(|g| g.clone())
        .unwrap_or_else(|_| "zh-CN".to_string());
    prompt_service::extract_inspiration_template(
        &state.db,
        &state.secrets,
        &model_record_id,
        &original_prompt,
        &ui_locale,
    )
    .await
}
