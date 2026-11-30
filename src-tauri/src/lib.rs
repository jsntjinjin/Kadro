pub mod commands;
pub mod db;
pub mod error;
pub mod models;
pub mod services;
pub mod storage;

#[cfg(test)]
mod tests;

use std::path::PathBuf;
use std::sync::{Arc, RwLock};

use tauri::Manager;

use db::Database;
use models::StorageLocationInfo;
use services::job_manager::JobManager;
use storage::location::resolve_startup_location;
use storage::protocol::handle_studio_protocol;
use storage::secrets::SecretStore;
use storage::vault::FileVault;

pub struct AppState {
    pub default_data_dir: PathBuf,
    pub storage_info: RwLock<StorageLocationInfo>,
    pub db: Arc<Database>,
    pub vault: Arc<FileVault>,
    pub secrets: Arc<SecretStore>,
    pub jobs: JobManager,
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .register_asynchronous_uri_scheme_protocol("studio", handle_studio_protocol)
        .setup(|app| {
            let default_data_dir = app
                .path()
                .app_data_dir()
                .expect("failed to resolve app_data_dir");
            std::fs::create_dir_all(&default_data_dir)?;

            let storage_info = resolve_startup_location(&default_data_dir)?;
            let active_dir = PathBuf::from(&storage_info.active_dir);
            std::fs::create_dir_all(&active_dir)?;

            let db = Arc::new(Database::open(&active_dir.join("imagestudio.db"))?);
            let vault = Arc::new(FileVault::new(active_dir.clone())?);
            let secrets = Arc::new(SecretStore::new(active_dir));
            let jobs = JobManager::new();

            app.manage(AppState {
                default_data_dir,
                storage_info: RwLock::new(storage_info),
                db,
                vault,
                secrets,
                jobs,
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            // Providers, Models, Settings, Templates
            commands::providers::list_providers,
            commands::providers::save_provider,
            commands::providers::delete_provider,
            commands::providers::test_provider_connection,
            commands::providers::fetch_provider_models,
            commands::providers::list_models,
            commands::providers::save_model,
            commands::providers::delete_model,
            commands::providers::get_settings,
            commands::providers::save_settings,
            commands::providers::list_templates,
            commands::providers::save_template,
            commands::providers::delete_template,
            commands::providers::list_recipe_blocks,
            commands::providers::save_recipe_block,
            commands::providers::delete_recipe_block,
            // Prompt studio
            commands::prompt::start_prompt_refine,
            commands::prompt::start_prompt_polish,
            commands::prompt::cancel_prompt_stream,
            commands::prompt::reverse_prompt_from_image,
            commands::prompt::preview_identity_guard,
            // Image generation & jobs
            commands::images::start_image_generation,
            commands::images::regenerate_from_generation,
            commands::images::cancel_generation_job,
            commands::images::list_active_jobs,
            commands::images::import_reference_image,
            // Gallery & Vault
            commands::gallery::list_gallery,
            commands::gallery::list_ungenerated_generations,
            commands::gallery::get_generation_recipe,
            commands::gallery::toggle_asset_favorite,
            commands::gallery::delete_asset,
            commands::gallery::delete_generation,
            commands::gallery::export_asset,
            commands::gallery::reveal_asset_in_folder,
            commands::gallery::copy_asset_to_clipboard,
            commands::gallery::get_data_dir_path,
            commands::gallery::get_storage_location,
            commands::gallery::set_custom_data_dir,
            commands::gallery::reset_data_dir_to_default,
            commands::gallery::open_data_dir,
            // Inspiration templates library
            commands::inspirations::list_inspirations,
            commands::inspirations::save_inspiration,
            commands::inspirations::delete_inspiration,
            commands::inspirations::toggle_inspiration_favorite,
            commands::inspirations::increment_inspiration_usage,
            commands::inspirations::import_inspiration_image_path,
            commands::inspirations::import_inspiration_image_base64,
            commands::inspirations::extract_inspiration_template,
            // External asset packs
            commands::packs::mount_asset_pack,
            commands::packs::rescan_asset_pack,
            commands::packs::unmount_asset_pack,
            commands::packs::list_asset_packs,
            commands::packs::search_pack_items,
            commands::packs::get_pack_facets,
            // Series planner & batch generation
            commands::series::list_series,
            commands::series::get_series_with_pages,
            commands::series::list_all_series_with_pages,
            commands::series::set_series_page_active_asset,
            commands::series::save_series,
            commands::series::get_series_delete_summary,
            commands::series::delete_series,
            commands::series::plan_series_with_ai,
            commands::series::save_series_page,
            commands::series::get_series_page_delete_summary,
            commands::series::delete_series_page,
            commands::series::reorder_series_pages,
            commands::series::start_series_batch_generation,
            commands::series::cancel_series_batch,
            commands::series::export_series_folder,
        ])
        .run(tauri::generate_context!())
        .expect("error while running ImageStudio");
}
