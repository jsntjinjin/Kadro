use std::path::PathBuf;

use tauri::{AppHandle, State};
use uuid::Uuid;

use crate::db::repo_generations;
use crate::error::{AppError, AppResult};
use crate::models::{ActiveJobInfo, GenerationRequest, ReferenceImageSlot};
use crate::services::image_service;
use crate::AppState;

#[tauri::command]
pub async fn start_image_generation(
    app: AppHandle,
    state: State<'_, AppState>,
    request: GenerationRequest,
) -> AppResult<String> {
    if request.raw_prompt.trim().is_empty() && request.refined_prompt.trim().is_empty() {
        return Err(AppError::Validation("提示词不能为空".into()));
    }

    let job_id = Uuid::new_v4().to_string();
    let jid = job_id.clone();
    let label_src = if request.raw_prompt.trim().is_empty() {
        &request.refined_prompt
    } else {
        &request.raw_prompt
    };
    let label: String = label_src.chars().take(24).collect();
    let token = state
        .jobs
        .register(&app, &job_id, "image_generation", &format!("生成: {label}"));

    let db = state.db.clone();
    let secrets = state.secrets.clone();
    let vault = state.vault.clone();
    let jobs = state.jobs.clone();
    let app_clone = app.clone();

    tauri::async_runtime::spawn(async move {
        match image_service::execute_generation(&db, &secrets, &vault, &jid, request, token).await
        {
            Ok(_) => jobs.finish(&app_clone, &jid, "succeeded", None),
            Err(AppError::Cancelled) => jobs.finish(&app_clone, &jid, "cancelled", None),
            Err(err) => jobs.finish(&app_clone, &jid, "failed", Some(err.to_string())),
        }
    });

    Ok(job_id)
}

#[tauri::command]
pub async fn regenerate_from_generation(
    app: AppHandle,
    state: State<'_, AppState>,
    generation_id: String,
) -> AppResult<String> {
    let gen = repo_generations::get_generation_by_id(&state.db, &generation_id)?;
    let label_src = if gen.raw_prompt.trim().is_empty() {
        &gen.refined_prompt
    } else {
        &gen.raw_prompt
    };
    let label: String = label_src.chars().take(24).collect();
    let token = state
        .jobs
        .register(&app, &generation_id, "image_generation", &format!("重新生成: {label}"));

    let db = state.db.clone();
    let secrets = state.secrets.clone();
    let vault = state.vault.clone();
    let jobs = state.jobs.clone();
    let jid = generation_id.clone();
    let app_clone = app.clone();

    tauri::async_runtime::spawn(async move {
        match image_service::regenerate_existing_generation(&db, &secrets, &vault, &jid, token)
            .await
        {
            Ok(_) => jobs.finish(&app_clone, &jid, "succeeded", None),
            Err(AppError::Cancelled) => jobs.finish(&app_clone, &jid, "cancelled", None),
            Err(err) => jobs.finish(&app_clone, &jid, "failed", Some(err.to_string())),
        }
    });

    Ok(generation_id)
}

#[tauri::command]
pub fn cancel_generation_job(state: State<'_, AppState>, job_id: String) -> bool {
    state.jobs.cancel(&job_id)
}

#[tauri::command]
pub fn list_active_jobs(state: State<'_, AppState>) -> Vec<ActiveJobInfo> {
    state.jobs.list_active()
}

#[tauri::command]
pub fn import_reference_image(
    state: State<'_, AppState>,
    source_path: String,
    role: Option<String>,
) -> AppResult<ReferenceImageSlot> {
    let src = PathBuf::from(&source_path);
    if !src.is_file() {
        return Err(AppError::NotFound(format!("文件不存在: {source_path}")));
    }
    let archived = state.vault.archive_reference_image(&src)?;
    let label = src
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("参考图")
        .to_string();

    Ok(ReferenceImageSlot {
        id: Uuid::new_v4().to_string(),
        role: role.unwrap_or_else(|| "general".to_string()),
        source: "vault".to_string(),
        local_path: archived,
        pack_id: None,
        pack_item_id: None,
        label,
    })
}
