use std::path::Path;

use tauri::State;

use crate::db::repo_packs;
use crate::error::AppResult;
use crate::models::{AssetPack, PackFacets, PackQuery, PackSearchResult};
use crate::services::pack_scanner;
use crate::AppState;

#[tauri::command]
pub fn mount_asset_pack(state: State<'_, AppState>, folder_path: String) -> AppResult<AssetPack> {
    let (pack, items) = pack_scanner::scan_directory(Path::new(&folder_path), None)?;
    repo_packs::upsert_pack_and_items(&state.db, &pack, &items)?;
    repo_packs::get_pack_by_id(&state.db, &pack.id).or(Ok(pack))
}

#[tauri::command]
pub fn rescan_asset_pack(state: State<'_, AppState>, pack_id: String) -> AppResult<AssetPack> {
    let existing = repo_packs::get_pack_by_id(&state.db, &pack_id)?;
    let (pack, items) =
        pack_scanner::scan_directory(Path::new(&existing.root_path), Some(&existing.id))?;
    repo_packs::upsert_pack_and_items(&state.db, &pack, &items)?;
    repo_packs::get_pack_by_id(&state.db, &existing.id)
}

#[tauri::command]
pub fn unmount_asset_pack(state: State<'_, AppState>, pack_id: String) -> AppResult<()> {
    repo_packs::unmount_pack(&state.db, &pack_id)?;
    let thumb_dir = state.vault.pack_thumbs_root().join(&pack_id);
    if thumb_dir.exists() {
        let _ = std::fs::remove_dir_all(thumb_dir);
    }
    Ok(())
}

#[tauri::command]
pub fn list_asset_packs(state: State<'_, AppState>) -> AppResult<Vec<AssetPack>> {
    repo_packs::list_packs(&state.db)
}

#[tauri::command]
pub fn search_pack_items(
    state: State<'_, AppState>,
    query: PackQuery,
) -> AppResult<PackSearchResult> {
    repo_packs::search_pack_items(&state.db, &query)
}

#[tauri::command]
pub fn get_pack_facets(
    state: State<'_, AppState>,
    pack_id: Option<String>,
    sfw_only: bool,
) -> AppResult<PackFacets> {
    repo_packs::get_pack_facets(&state.db, pack_id.as_deref(), sfw_only)
}
