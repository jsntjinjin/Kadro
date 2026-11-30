use tauri::{AppHandle, State};
use uuid::Uuid;

use crate::db::repo_series;
use crate::error::{AppError, AppResult};
use crate::models::{
    SeriesBatchRequest, SeriesDeleteSummary, SeriesPage, SeriesPageDeleteSummary, SeriesPageInput,
    SeriesPlanRequest, SeriesProject, SeriesProjectInput, SeriesWithPages,
};
use crate::services::series_service;
use crate::AppState;

#[tauri::command]
pub fn list_series(state: State<'_, AppState>) -> AppResult<Vec<SeriesProject>> {
    repo_series::list_series(&state.db)
}

#[tauri::command]
pub fn get_series_with_pages(
    state: State<'_, AppState>,
    series_id: String,
) -> AppResult<SeriesWithPages> {
    repo_series::get_series_with_pages(&state.db, &series_id)
}

#[tauri::command]
pub fn list_all_series_with_pages(state: State<'_, AppState>) -> AppResult<Vec<SeriesWithPages>> {
    repo_series::list_all_series_with_pages(&state.db)
}

#[tauri::command]
pub fn set_series_page_active_asset(
    state: State<'_, AppState>,
    page_id: String,
    asset_id: String,
) -> AppResult<SeriesPage> {
    repo_series::set_series_page_active_asset(&state.db, &page_id, &asset_id)
}

#[tauri::command]
pub fn save_series(
    state: State<'_, AppState>,
    input: SeriesProjectInput,
) -> AppResult<SeriesProject> {
    repo_series::save_series(&state.db, input)
}

#[tauri::command]
pub fn get_series_delete_summary(
    state: State<'_, AppState>,
    series_id: String,
) -> AppResult<SeriesDeleteSummary> {
    repo_series::get_series_delete_summary(&state.db, &series_id)
}

#[tauri::command]
pub fn delete_series(state: State<'_, AppState>, series_id: String) -> AppResult<usize> {
    let deleted_files = repo_series::delete_series(&state.db, &series_id)?;
    let count = deleted_files.len();
    for (file_path, thumb_path) in deleted_files {
        let _ = state.vault.delete_vault_rel(&file_path);
        let _ = state.vault.delete_vault_rel(&thumb_path);
    }
    Ok(count)
}

#[tauri::command]
pub async fn plan_series_with_ai(
    state: State<'_, AppState>,
    request: SeriesPlanRequest,
) -> AppResult<SeriesWithPages> {
    series_service::plan_series(&state.db, &state.secrets, request).await
}

#[tauri::command]
pub fn save_series_page(
    state: State<'_, AppState>,
    input: SeriesPageInput,
) -> AppResult<SeriesPage> {
    repo_series::save_series_page(&state.db, input)
}

#[tauri::command]
pub fn get_series_page_delete_summary(
    state: State<'_, AppState>,
    page_id: String,
) -> AppResult<SeriesPageDeleteSummary> {
    repo_series::get_series_page_delete_summary(&state.db, &page_id)
}

#[tauri::command]
pub fn delete_series_page(state: State<'_, AppState>, page_id: String) -> AppResult<usize> {
    let deleted_files = repo_series::delete_series_page(&state.db, &page_id)?;
    let count = deleted_files.len();
    for (file_path, thumb_path) in deleted_files {
        let _ = state.vault.delete_vault_rel(&file_path);
        let _ = state.vault.delete_vault_rel(&thumb_path);
    }
    Ok(count)
}

#[tauri::command]
pub fn reorder_series_pages(
    state: State<'_, AppState>,
    series_id: String,
    ordered_page_ids: Vec<String>,
) -> AppResult<Vec<SeriesPage>> {
    repo_series::reorder_series_pages(&state.db, &series_id, &ordered_page_ids)
}

#[tauri::command]
pub async fn start_series_batch_generation(
    app: AppHandle,
    state: State<'_, AppState>,
    request: SeriesBatchRequest,
) -> AppResult<String> {
    let data = repo_series::get_series_with_pages(&state.db, &request.series_id)?;
    let job_id = Uuid::new_v4().to_string();
    let jid = job_id.clone();
    let label = format!("套图生成: {}", data.project.title);
    let token = state
        .jobs
        .register(&app, &job_id, "series_batch", &label);

    let db = state.db.clone();
    let secrets = state.secrets.clone();
    let vault = state.vault.clone();
    let jobs = state.jobs.clone();
    let app_clone = app.clone();

    tauri::async_runtime::spawn(async move {
        match series_service::run_series_batch(
            app_clone.clone(),
            db,
            secrets,
            vault,
            request,
            token,
        )
        .await
        {
            Ok(_) => jobs.finish(&app_clone, &jid, "succeeded", None),
            Err(AppError::Cancelled) => jobs.finish(&app_clone, &jid, "cancelled", None),
            Err(err) => jobs.finish(&app_clone, &jid, "failed", Some(err.to_string())),
        }
    });

    Ok(job_id)
}

#[tauri::command]
pub fn cancel_series_batch(state: State<'_, AppState>, job_id: String) -> bool {
    state.jobs.cancel(&job_id)
}

#[tauri::command]
pub fn export_series_folder(
    state: State<'_, AppState>,
    series_id: String,
    target_dir: String,
) -> AppResult<usize> {
    series_service::export_series_folder(&state.db, &state.vault, &series_id, &target_dir)
}
