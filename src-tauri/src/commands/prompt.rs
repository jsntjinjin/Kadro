use tauri::{AppHandle, Emitter, State};

use crate::error::{AppError, AppResult};
use crate::models::{
    PromptPolishRequest, PromptRefineRequest, PromptStreamEvent, ReferenceImageSlot,
};
use crate::services::prompt_service;
use crate::AppState;

#[tauri::command]
pub async fn start_prompt_refine(
    app: AppHandle,
    state: State<'_, AppState>,
    request: PromptRefineRequest,
) -> AppResult<String> {
    let stream_id = request.stream_id.clone();
    let sid = stream_id.clone();
    let token = state
        .jobs
        .register(&app, &stream_id, "prompt_stream", "完善 Prompt 中");

    let db = state.db.clone();
    let secrets = state.secrets.clone();
    let jobs = state.jobs.clone();
    let app_clone = app.clone();

    tauri::async_runtime::spawn(async move {
        match prompt_service::run_refine_stream(app_clone.clone(), &db, &secrets, request, token)
            .await
        {
            Ok(_) => jobs.finish(&app_clone, &sid, "succeeded", None),
            Err(AppError::Cancelled) => jobs.finish(&app_clone, &sid, "cancelled", None),
            Err(err) => {
                let msg = err.to_string();
                let _ = app_clone.emit(
                    "prompt-stream",
                    PromptStreamEvent {
                        stream_id: sid.clone(),
                        chunk: String::new(),
                        full_text: String::new(),
                        done: true,
                        error: Some(msg.clone()),
                    },
                );
                jobs.finish(&app_clone, &sid, "failed", Some(msg));
            }
        }
    });

    Ok(stream_id)
}

#[tauri::command]
pub async fn start_prompt_polish(
    app: AppHandle,
    state: State<'_, AppState>,
    request: PromptPolishRequest,
) -> AppResult<String> {
    let stream_id = request.stream_id.clone();
    let sid = stream_id.clone();
    let token = state
        .jobs
        .register(&app, &stream_id, "prompt_stream", "微调 Prompt 中");

    let db = state.db.clone();
    let secrets = state.secrets.clone();
    let jobs = state.jobs.clone();
    let app_clone = app.clone();

    tauri::async_runtime::spawn(async move {
        match prompt_service::run_polish_stream(app_clone.clone(), &db, &secrets, request, token)
            .await
        {
            Ok(_) => jobs.finish(&app_clone, &sid, "succeeded", None),
            Err(AppError::Cancelled) => jobs.finish(&app_clone, &sid, "cancelled", None),
            Err(err) => {
                let msg = err.to_string();
                let _ = app_clone.emit(
                    "prompt-stream",
                    PromptStreamEvent {
                        stream_id: sid.clone(),
                        chunk: String::new(),
                        full_text: String::new(),
                        done: true,
                        error: Some(msg.clone()),
                    },
                );
                jobs.finish(&app_clone, &sid, "failed", Some(msg));
            }
        }
    });

    Ok(stream_id)
}

#[tauri::command]
pub fn cancel_prompt_stream(state: State<'_, AppState>, stream_id: String) -> bool {
    state.jobs.cancel(&stream_id)
}

#[tauri::command]
pub async fn reverse_prompt_from_image(
    state: State<'_, AppState>,
    model_record_id: String,
    slot: ReferenceImageSlot,
    target_lang: Option<String>,
) -> AppResult<String> {
    let resolved_lang = target_lang.unwrap_or_else(|| {
        crate::db::repo_providers::get_settings(&state.db)
            .map(|s| s.default_prompt_lang)
            .unwrap_or_else(|_| "en".to_string())
    });
    prompt_service::reverse_prompt_from_image(
        &state.db,
        &state.secrets,
        &state.vault,
        &model_record_id,
        &slot,
        &resolved_lang,
    )
    .await
}

#[tauri::command]
pub fn preview_identity_guard(refs: Vec<ReferenceImageSlot>) -> String {
    prompt_service::build_identity_guard(&refs)
}
