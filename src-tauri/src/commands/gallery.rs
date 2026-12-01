use std::ffi::OsString;
use std::path::{Path, PathBuf};

use tauri::{AppHandle, State};
use tauri_plugin_clipboard_manager::ClipboardExt;

use crate::db::repo_generations;
use crate::error::{AppError, AppResult};
use crate::models::{GalleryItem, GalleryQuery, GenerationRecord, StorageLocationInfo};
use crate::storage::location;
use crate::AppState;

#[tauri::command]
pub fn list_gallery(state: State<'_, AppState>, query: GalleryQuery) -> AppResult<Vec<GalleryItem>> {
    repo_generations::list_gallery(&state.db, &query)
}

#[tauri::command]
pub fn list_ungenerated_generations(
    state: State<'_, AppState>,
    search: Option<String>,
    limit: Option<u32>,
) -> AppResult<Vec<GenerationRecord>> {
    repo_generations::list_ungenerated_generations(&state.db, search.as_deref(), limit.unwrap_or(200))
}

#[tauri::command]
pub fn delete_generation(state: State<'_, AppState>, generation_id: String) -> AppResult<()> {
    let files = repo_generations::delete_generation(&state.db, &generation_id)?;
    for (file_path, thumb_path) in files {
        let _ = state.vault.delete_vault_rel(&file_path);
        let _ = state.vault.delete_vault_rel(&thumb_path);
    }
    Ok(())
}

#[tauri::command]
pub fn get_generation_recipe(
    state: State<'_, AppState>,
    generation_id: String,
) -> AppResult<GenerationRecord> {
    repo_generations::get_generation_by_id(&state.db, &generation_id)
}

#[tauri::command]
pub fn toggle_asset_favorite(state: State<'_, AppState>, asset_id: String) -> AppResult<bool> {
    repo_generations::toggle_asset_favorite(&state.db, &asset_id)
}

#[tauri::command]
pub fn delete_asset(state: State<'_, AppState>, asset_id: String) -> AppResult<()> {
    let (file_path, thumb_path) = repo_generations::delete_asset(&state.db, &asset_id)?;
    let _ = state.vault.delete_vault_rel(&file_path);
    let _ = state.vault.delete_vault_rel(&thumb_path);
    Ok(())
}

#[tauri::command]
pub fn export_asset(
    state: State<'_, AppState>,
    asset_id: String,
    target_path: String,
) -> AppResult<()> {
    let item = repo_generations::get_gallery_item_by_asset(&state.db, &asset_id)?;
    let src = state.vault.resolve_vault_file(&item.asset.file_path)?;
    std::fs::copy(src, PathBuf::from(target_path))?;
    Ok(())
}

#[tauri::command]
pub fn reveal_asset_in_folder(state: State<'_, AppState>, asset_id: String) -> AppResult<()> {
    let item = repo_generations::get_gallery_item_by_asset(&state.db, &asset_id)?;
    let abs = state.vault.resolve_vault_file(&item.asset.file_path)?;

    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .arg("-R")
            .arg(&abs)
            .spawn()?;
    }
    #[cfg(target_os = "windows")]
    {
        std::process::Command::new("explorer")
            .arg(format!("/select,{}", abs.display()))
            .spawn()?;
    }
    #[cfg(target_os = "linux")]
    {
        if let Some(parent) = abs.parent() {
            std::process::Command::new("xdg-open").arg(parent).spawn()?;
        }
    }

    Ok(())
}

#[tauri::command]
pub fn copy_asset_to_clipboard(
    app: AppHandle,
    state: State<'_, AppState>,
    asset_id: String,
) -> AppResult<()> {
    let item = repo_generations::get_gallery_item_by_asset(&state.db, &asset_id)?;
    let abs = state.vault.resolve_vault_file(&item.asset.file_path)?;
    let bytes = std::fs::read(abs)?;
    let decoded = image::load_from_memory(&bytes)?;
    let rgba = decoded.to_rgba8();
    let (w, h) = rgba.dimensions();
    let tauri_img = tauri::image::Image::new_owned(rgba.into_raw(), w, h);
    app.clipboard()
        .write_image(&tauri_img)
        .map_err(|e| AppError::Protocol(format!("写入剪贴板失败: {e}")))?;
    Ok(())
}

#[tauri::command]
pub fn get_data_dir_path(state: State<'_, AppState>) -> String {
    state.vault.data_dir().to_string_lossy().to_string()
}

#[tauri::command]
pub fn get_storage_location(state: State<'_, AppState>) -> AppResult<StorageLocationInfo> {
    let info = state
        .storage_info
        .read()
        .expect("storage_info rwlock poisoned")
        .clone();
    Ok(info)
}

fn ensure_no_active_jobs(state: &AppState) -> AppResult<()> {
    if !state.jobs.list_active().is_empty() {
        return Err(AppError::Validation(
            "当前仍有运行中的生图或套图批处理任务，请等待完成或取消后再切换存储目录".into(),
        ));
    }
    Ok(())
}

fn switch_runtime_data_dir(state: &AppState, new_dir: &Path) -> AppResult<()> {
    let prev_dir = state.vault.data_dir();
    state.db.reopen(&new_dir.join(location::DB_FILENAME))?;
    if let Err(err) = state.vault.set_data_dir(new_dir.to_path_buf()) {
        let _ = state.db.reopen(&prev_dir.join(location::DB_FILENAME));
        return Err(err);
    }
    state.secrets.set_data_dir(new_dir.to_path_buf());
    Ok(())
}

fn same_canonical_dir(a: &Path, b: &Path) -> bool {
    match (a.canonicalize(), b.canonicalize()) {
        (Ok(ca), Ok(cb)) => ca == cb,
        _ => a == b,
    }
}

#[tauri::command]
pub fn set_custom_data_dir(
    state: State<'_, AppState>,
    target_dir: String,
    migrate_existing: bool,
) -> AppResult<StorageLocationInfo> {
    ensure_no_active_jobs(&state)?;
    let trimmed = target_dir.trim();
    if trimmed.is_empty() {
        return Err(AppError::Validation("目标存储目录不能为空".into()));
    }
    let target = PathBuf::from(trimmed);
    location::probe_dir_writable(&target).map_err(AppError::Validation)?;

    let current_dir = state.vault.data_dir();
    location::ensure_same_or_nested_rejected(&current_dir, &target)?;

    if migrate_existing {
        state.db.checkpoint_wal()?;
        location::copy_data_dir_contents(&current_dir, &target)?;
    }

    let is_default = same_canonical_dir(&target, &state.default_data_dir);
    if is_default {
        location::save_configured_custom_dir(&state.default_data_dir, None)?;
    } else {
        location::save_configured_custom_dir(&state.default_data_dir, Some(&target))?;
    }

    switch_runtime_data_dir(&state, &target)?;

    let active_str = target.to_string_lossy().to_string();
    let default_str = state.default_data_dir.to_string_lossy().to_string();
    let next_info = StorageLocationInfo {
        active_dir: active_str.clone(),
        default_dir: default_str,
        configured_custom_dir: if is_default { None } else { Some(active_str) },
        is_custom: !is_default,
        fallback_to_default: false,
        fallback_reason: None,
    };

    let mut info_guard = state
        .storage_info
        .write()
        .expect("storage_info rwlock poisoned");
    *info_guard = next_info.clone();
    Ok(next_info)
}

#[tauri::command]
pub fn reset_data_dir_to_default(
    state: State<'_, AppState>,
    migrate_back: bool,
) -> AppResult<StorageLocationInfo> {
    ensure_no_active_jobs(&state)?;
    let default_dir = state.default_data_dir.clone();
    std::fs::create_dir_all(&default_dir)?;
    let current_dir = state.vault.data_dir();

    if !same_canonical_dir(&current_dir, &default_dir) {
        if migrate_back {
            state.db.checkpoint_wal()?;
            location::copy_data_dir_contents(&current_dir, &default_dir)?;
        }
        location::save_configured_custom_dir(&default_dir, None)?;
        switch_runtime_data_dir(&state, &default_dir)?;
    } else {
        // Already running in fallback mode on default_dir: clear broken custom pointer.
        location::save_configured_custom_dir(&default_dir, None)?;
    }

    let default_str = default_dir.to_string_lossy().to_string();
    let next_info = StorageLocationInfo {
        active_dir: default_str.clone(),
        default_dir: default_str,
        configured_custom_dir: None,
        is_custom: false,
        fallback_to_default: false,
        fallback_reason: None,
    };

    let mut info_guard = state
        .storage_info
        .write()
        .expect("storage_info rwlock poisoned");
    *info_guard = next_info.clone();
    Ok(next_info)
}

pub(crate) fn is_macos_package_dir(dir: &Path) -> bool {
    matches!(
        dir.extension()
            .and_then(|e| e.to_str())
            .map(|s| s.to_ascii_lowercase())
            .as_deref(),
        Some("app" | "bundle" | "framework" | "pkg" | "plugin" | "kext" | "xcodeproj")
    )
}

pub(crate) fn build_macos_open_args(dir: &Path) -> Vec<OsString> {
    if !is_macos_package_dir(dir) {
        return vec![dir.as_os_str().to_os_string()];
    }

    for candidate_name in ["vault", location::DB_FILENAME] {
        let candidate = dir.join(candidate_name);
        if candidate.exists() {
            return vec![OsString::from("-R"), candidate.into_os_string()];
        }
    }

    if let Ok(mut entries) = std::fs::read_dir(dir) {
        if let Some(Ok(first)) = entries.next() {
            return vec![OsString::from("-R"), first.path().into_os_string()];
        }
    }

    vec![OsString::from("-R"), dir.as_os_str().to_os_string()]
}

#[tauri::command]
pub fn open_data_dir(state: State<'_, AppState>) -> AppResult<()> {
    let dir = state.vault.data_dir();
    if !dir.exists() {
        return Err(AppError::NotFound("当前数据目录不存在".into()));
    }

    #[cfg(target_os = "macos")]
    {
        let args = build_macos_open_args(&dir);
        let output = std::process::Command::new("/usr/bin/open")
            .args(&args)
            .output()?;
        if !output.status.success() {
            let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
            let detail = if stderr.is_empty() {
                format!("exit code {:?}", output.status.code())
            } else {
                stderr
            };
            return Err(AppError::Protocol(format!("打开目录失败: {detail}")));
        }
    }
    #[cfg(target_os = "windows")]
    {
        std::process::Command::new("explorer").arg(&dir).spawn()?;
    }
    #[cfg(target_os = "linux")]
    {
        std::process::Command::new("xdg-open").arg(&dir).spawn()?;
    }

    Ok(())
}
