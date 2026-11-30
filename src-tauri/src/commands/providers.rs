use tauri::State;

use crate::db::repo_providers;
use crate::error::AppResult;
use crate::models::{
    AppSettings, ModelInput, ModelRecord, PromptTemplate, PromptTemplateInput, Provider,
    ProviderInput, RecipeBlockPreset, RecipeBlockPresetInput, RemoteModelInfo,
};
use crate::services::http;
use crate::AppState;

#[tauri::command]
pub fn list_providers(state: State<'_, AppState>) -> AppResult<Vec<Provider>> {
    repo_providers::list_providers(&state.db, &state.secrets)
}

#[tauri::command]
pub fn save_provider(state: State<'_, AppState>, input: ProviderInput) -> AppResult<Provider> {
    repo_providers::save_provider(&state.db, &state.secrets, input)
}

#[tauri::command]
pub fn delete_provider(state: State<'_, AppState>, id: String) -> AppResult<()> {
    repo_providers::delete_provider(&state.db, &state.secrets, &id)
}

#[tauri::command]
pub async fn test_provider_connection(
    state: State<'_, AppState>,
    provider_id: String,
) -> AppResult<usize> {
    let (provider, key) =
        repo_providers::get_provider_with_secret(&state.db, &state.secrets, &provider_id)?;
    http::test_connection(&provider, key.as_deref()).await
}

#[tauri::command]
pub async fn fetch_provider_models(
    state: State<'_, AppState>,
    provider_id: String,
) -> AppResult<Vec<RemoteModelInfo>> {
    let (provider, key) =
        repo_providers::get_provider_with_secret(&state.db, &state.secrets, &provider_id)?;
    http::fetch_models(&provider, key.as_deref()).await
}

#[tauri::command]
pub fn list_models(
    state: State<'_, AppState>,
    provider_id: Option<String>,
) -> AppResult<Vec<ModelRecord>> {
    repo_providers::list_models(&state.db, provider_id.as_deref())
}

#[tauri::command]
pub fn save_model(state: State<'_, AppState>, input: ModelInput) -> AppResult<ModelRecord> {
    repo_providers::save_model(&state.db, input)
}

#[tauri::command]
pub fn delete_model(state: State<'_, AppState>, id: String) -> AppResult<()> {
    repo_providers::delete_model(&state.db, &id)
}

#[tauri::command]
pub fn get_settings(state: State<'_, AppState>) -> AppResult<AppSettings> {
    repo_providers::get_settings(&state.db)
}

#[tauri::command]
pub fn save_settings(state: State<'_, AppState>, settings: AppSettings) -> AppResult<AppSettings> {
    repo_providers::save_settings(&state.db, &settings)
}

#[tauri::command]
pub fn list_templates(state: State<'_, AppState>) -> AppResult<Vec<PromptTemplate>> {
    repo_providers::list_templates(&state.db)
}

#[tauri::command]
pub fn save_template(
    state: State<'_, AppState>,
    input: PromptTemplateInput,
) -> AppResult<PromptTemplate> {
    repo_providers::save_template(&state.db, input)
}

#[tauri::command]
pub fn delete_template(state: State<'_, AppState>, id: String) -> AppResult<()> {
    repo_providers::delete_template(&state.db, &id)
}

#[tauri::command]
pub fn list_recipe_blocks(state: State<'_, AppState>) -> AppResult<Vec<RecipeBlockPreset>> {
    repo_providers::list_recipe_blocks(&state.db)
}

#[tauri::command]
pub fn save_recipe_block(
    state: State<'_, AppState>,
    input: RecipeBlockPresetInput,
) -> AppResult<RecipeBlockPreset> {
    repo_providers::save_recipe_block(&state.db, input)
}

#[tauri::command]
pub fn delete_recipe_block(state: State<'_, AppState>, id: String) -> AppResult<()> {
    repo_providers::delete_recipe_block(&state.db, &id)
}
