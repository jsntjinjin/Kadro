pub mod commands;
pub mod db;
pub mod error;
pub mod models;
pub mod services;
pub mod storage;

#[cfg(test)]
mod tests;

use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, RwLock};
use std::time::{Duration, Instant};

use tauri::{AppHandle, Emitter, Manager, RunEvent, WindowEvent};

use db::Database;
use models::{QuitConfirmPromptEvent, StorageLocationInfo};
use services::job_manager::JobManager;
use storage::location::resolve_startup_location;
use storage::protocol::handle_studio_protocol;
use storage::secrets::SecretStore;
use storage::vault::FileVault;

pub const QUIT_CONFIRM_WINDOW_MS: u64 = 2000;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum QuitDecision {
    PromptConfirmation,
    ConfirmExit,
}

#[derive(Debug)]
pub struct QuitGuard {
    window: Duration,
    last_attempt: Option<Instant>,
}

impl QuitGuard {
    pub fn new(window: Duration) -> Self {
        Self {
            window,
            last_attempt: None,
        }
    }

    pub fn register_attempt(&mut self) -> QuitDecision {
        self.register_attempt_at(Instant::now())
    }

    pub fn register_attempt_at(&mut self, now: Instant) -> QuitDecision {
        if let Some(prev) = self.last_attempt {
            if now.saturating_duration_since(prev) <= self.window {
                self.last_attempt = None;
                return QuitDecision::ConfirmExit;
            }
        }
        self.last_attempt = Some(now);
        QuitDecision::PromptConfirmation
    }
}

pub struct AppState {
    pub default_data_dir: PathBuf,
    pub storage_info: RwLock<StorageLocationInfo>,
    pub db: Arc<Database>,
    pub vault: Arc<FileVault>,
    pub secrets: Arc<SecretStore>,
    pub jobs: JobManager,
    pub exiting: AtomicBool,
    pub quit_guard: Mutex<QuitGuard>,
}

fn show_main_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

fn graceful_exit(app: &AppHandle) {
    if let Some(state) = app.try_state::<AppState>() {
        state.exiting.store(true, Ordering::SeqCst);
        state.jobs.cancel_all();
        let _ = state.db.checkpoint_wal();
    }
    app.exit(0);
}

#[cfg(target_os = "macos")]
fn handle_macos_quit_attempt(app: &AppHandle) {
    let Some(state) = app.try_state::<AppState>() else {
        app.exit(0);
        return;
    };
    let decision = {
        let mut guard = state.quit_guard.lock().expect("quit_guard mutex poisoned");
        guard.register_attempt()
    };
    match decision {
        QuitDecision::ConfirmExit => graceful_exit(app),
        QuitDecision::PromptConfirmation => {
            show_main_window(app);
            let active_jobs = state.jobs.list_active().len();
            let _ = app.emit(
                "quit-confirm-prompt",
                QuitConfirmPromptEvent {
                    timeout_ms: QUIT_CONFIRM_WINDOW_MS,
                    active_jobs,
                },
            );
        }
    }
}

#[tauri::command]
fn confirm_quit_app(app: AppHandle) {
    graceful_exit(&app);
}

#[cfg(target_os = "macos")]
fn setup_macos_menu(app: &tauri::App) -> tauri::Result<()> {
    use tauri::menu::{MenuBuilder, MenuItemBuilder, PredefinedMenuItem, SubmenuBuilder};

    let quit_item = MenuItemBuilder::with_id("app-quit", "退出 ImageStudio")
        .accelerator("CmdOrCtrl+Q")
        .build(app)?;

    let app_submenu = SubmenuBuilder::new(app, "ImageStudio")
        .item(&PredefinedMenuItem::about(app, Some("关于 ImageStudio"), None)?)
        .separator()
        .item(&PredefinedMenuItem::services(app, Some("服务"))?)
        .separator()
        .item(&PredefinedMenuItem::hide(app, Some("隐藏 ImageStudio"))?)
        .item(&PredefinedMenuItem::hide_others(app, Some("隐藏其他"))?)
        .item(&PredefinedMenuItem::show_all(app, Some("全部显示"))?)
        .separator()
        .item(&quit_item)
        .build()?;

    let file_submenu = SubmenuBuilder::new(app, "文件")
        .item(&PredefinedMenuItem::close_window(app, Some("关闭窗口"))?)
        .build()?;

    let edit_submenu = SubmenuBuilder::new(app, "编辑")
        .item(&PredefinedMenuItem::undo(app, Some("撤销"))?)
        .item(&PredefinedMenuItem::redo(app, Some("重做"))?)
        .separator()
        .item(&PredefinedMenuItem::cut(app, Some("剪切"))?)
        .item(&PredefinedMenuItem::copy(app, Some("拷贝"))?)
        .item(&PredefinedMenuItem::paste(app, Some("粘贴"))?)
        .item(&PredefinedMenuItem::select_all(app, Some("全选"))?)
        .build()?;

    let view_submenu = SubmenuBuilder::new(app, "视图")
        .item(&PredefinedMenuItem::fullscreen(app, Some("进入全屏幕"))?)
        .build()?;

    let window_submenu = SubmenuBuilder::new(app, "窗口")
        .item(&PredefinedMenuItem::minimize(app, Some("最小化"))?)
        .item(&PredefinedMenuItem::maximize(app, Some("缩放"))?)
        .separator()
        .item(&PredefinedMenuItem::close_window(app, Some("关闭窗口"))?)
        .build()?;

    let menu = MenuBuilder::new(app)
        .items(&[
            &app_submenu,
            &file_submenu,
            &edit_submenu,
            &view_submenu,
            &window_submenu,
        ])
        .build()?;

    app.set_menu(menu)?;
    Ok(())
}

#[cfg(not(target_os = "macos"))]
fn setup_desktop_tray(app: &tauri::App) -> tauri::Result<()> {
    use tauri::menu::{MenuBuilder, MenuItemBuilder};
    use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};

    let show_item = MenuItemBuilder::with_id("tray-show", "打开 ImageStudio").build(app)?;
    let quit_item = MenuItemBuilder::with_id("tray-quit", "退出 ImageStudio").build(app)?;
    let tray_menu = MenuBuilder::new(app)
        .item(&show_item)
        .separator()
        .item(&quit_item)
        .build()?;

    let mut builder = TrayIconBuilder::with_id("main-tray")
        .tooltip("ImageStudio")
        .menu(&tray_menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id().as_ref() {
            "tray-show" => show_main_window(app),
            "tray-quit" => graceful_exit(app),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| match event {
            TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            }
            | TrayIconEvent::DoubleClick {
                button: MouseButton::Left,
                ..
            } => {
                show_main_window(tray.app_handle());
            }
            _ => {}
        });

    if let Some(icon) = app.default_window_icon() {
        builder = builder.icon(icon.clone());
    }

    builder.build(app)?;
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app = tauri::Builder::default()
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
            let _ = db.recover_interrupted_jobs();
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
                exiting: AtomicBool::new(false),
                quit_guard: Mutex::new(QuitGuard::new(Duration::from_millis(
                    QUIT_CONFIRM_WINDOW_MS,
                ))),
            });

            #[cfg(target_os = "macos")]
            setup_macos_menu(app)?;

            #[cfg(not(target_os = "macos"))]
            setup_desktop_tray(app)?;

            Ok(())
        })
        .on_menu_event(|app, event| {
            #[cfg(target_os = "macos")]
            if event.id().as_ref() == "app-quit" {
                handle_macos_quit_attempt(app);
            }
            #[cfg(not(target_os = "macos"))]
            let _ = (app, event);
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                let is_exiting = window
                    .app_handle()
                    .try_state::<AppState>()
                    .is_some_and(|s| s.exiting.load(Ordering::SeqCst));
                if !is_exiting {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            // App lifecycle
            confirm_quit_app,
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
        .build(tauri::generate_context!())
        .expect("error while building ImageStudio");

    app.run(|app_handle, event| match event {
        #[cfg(target_os = "macos")]
        RunEvent::Reopen { .. } => {
            show_main_window(app_handle);
        }
        RunEvent::ExitRequested { api, code, .. } => {
            let is_exiting = app_handle
                .try_state::<AppState>()
                .is_some_and(|s| s.exiting.load(Ordering::SeqCst));
            if code.is_none() && !is_exiting {
                api.prevent_exit();
            }
        }
        RunEvent::Exit => {
            if let Some(state) = app_handle.try_state::<AppState>() {
                state.jobs.cancel_all();
                let _ = state.db.checkpoint_wal();
            }
        }
        _ => {}
    });
}
