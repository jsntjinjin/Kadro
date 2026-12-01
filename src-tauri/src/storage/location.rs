use std::fs::OpenOptions;
use std::path::{Path, PathBuf};

use chrono::Utc;
use serde::{Deserialize, Serialize};
use uuid::Uuid;
use walkdir::WalkDir;

use crate::error::{AppError, AppResult};
use crate::models::StorageLocationInfo;

pub const STORAGE_CONFIG_FILENAME: &str = "storage-location.json";
pub const DB_FILENAME: &str = "kadro.db";

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
struct StorageLocationConfig {
    pub custom_dir: Option<String>,
}

pub fn load_configured_custom_dir(default_dir: &Path) -> Option<PathBuf> {
    let cfg_path = default_dir.join(STORAGE_CONFIG_FILENAME);
    let raw = std::fs::read_to_string(cfg_path).ok()?;
    let cfg: StorageLocationConfig = serde_json::from_str(&raw).ok()?;
    let trimmed = cfg.custom_dir?.trim().to_string();
    if trimmed.is_empty() {
        None
    } else {
        Some(PathBuf::from(trimmed))
    }
}

pub fn save_configured_custom_dir(default_dir: &Path, custom_dir: Option<&Path>) -> AppResult<()> {
    std::fs::create_dir_all(default_dir)?;
    let cfg_path = default_dir.join(STORAGE_CONFIG_FILENAME);
    match custom_dir {
        Some(dir) => {
            let cfg = StorageLocationConfig {
                custom_dir: Some(dir.to_string_lossy().to_string()),
            };
            let json = serde_json::to_string_pretty(&cfg)?;
            let tmp_path =
                default_dir.join(format!("{STORAGE_CONFIG_FILENAME}.{}.tmp", Uuid::new_v4()));
            std::fs::write(&tmp_path, json)?;
            std::fs::rename(&tmp_path, &cfg_path)?;
        }
        None => {
            if cfg_path.exists() {
                std::fs::remove_file(&cfg_path)?;
            }
        }
    }
    Ok(())
}

/// Checks whether an existing directory exists and can be written to without
/// auto-creating missing custom mount paths.
pub fn probe_dir_writable(dir: &Path) -> Result<(), String> {
    if !dir.exists() {
        return Err("目录不存在".to_string());
    }
    if !dir.is_dir() {
        return Err("目标路径不是文件夹".to_string());
    }
    let probe = dir.join(format!(".kadro-probe-{}", Uuid::new_v4()));
    match OpenOptions::new().write(true).create_new(true).open(&probe) {
        Ok(file) => {
            drop(file);
            let _ = std::fs::remove_file(&probe);
            Ok(())
        }
        Err(e) => Err(format!("目录不可写: {e}")),
    }
}

/// Resolves the startup data directory. If a configured custom directory is
/// missing or unwritable, preserves `storage-location.json` and falls back to
/// `default_dir` with `fallback_to_default = true`.
pub fn resolve_startup_location(default_dir: &Path) -> AppResult<StorageLocationInfo> {
    std::fs::create_dir_all(default_dir)?;
    let default_str = default_dir.to_string_lossy().to_string();

    let Some(custom_dir) = load_configured_custom_dir(default_dir) else {
        return Ok(StorageLocationInfo {
            active_dir: default_str.clone(),
            default_dir: default_str,
            configured_custom_dir: None,
            is_custom: false,
            fallback_to_default: false,
            fallback_reason: None,
        });
    };

    let custom_str = custom_dir.to_string_lossy().to_string();
    match probe_dir_writable(&custom_dir) {
        Ok(()) => Ok(StorageLocationInfo {
            active_dir: custom_str.clone(),
            default_dir: default_str,
            configured_custom_dir: Some(custom_str),
            is_custom: true,
            fallback_to_default: false,
            fallback_reason: None,
        }),
        Err(reason) => Ok(StorageLocationInfo {
            active_dir: default_str.clone(),
            default_dir: default_str,
            configured_custom_dir: Some(custom_str),
            is_custom: false,
            fallback_to_default: true,
            fallback_reason: Some(format!(
                "自定义存储目录不可用（{reason}），已自动回退到默认目录"
            )),
        }),
    }
}

const STATE_BACKUP_FILES: [&str; 5] = [
    "kadro.db",
    "kadro.db-wal",
    "kadro.db-shm",
    ".vault.key",
    ".secrets.enc",
];

/// Moves any existing SQLite DB, WAL/SHM sidecar files, and encrypted secrets
/// from `dst_dir` into `dst_dir/backups/pre-migrate-<ts>-<id>` before
/// copying new state in. Prevents stale WAL replay and preserves old state.
pub fn backup_existing_target_state(dst_dir: &Path) -> AppResult<Option<PathBuf>> {
    let existing: Vec<PathBuf> = STATE_BACKUP_FILES
        .iter()
        .map(|name| dst_dir.join(name))
        .filter(|path| path.is_file())
        .collect();
    if existing.is_empty() {
        return Ok(None);
    }

    let stamp = Utc::now().format("%Y%m%d-%H%M%S");
    let short_id = &Uuid::new_v4().simple().to_string()[..6];
    let backup_dir = dst_dir
        .join("backups")
        .join(format!("pre-migrate-{stamp}-{short_id}"));
    std::fs::create_dir_all(&backup_dir)?;

    for src_file in existing {
        if let Some(name) = src_file.file_name() {
            let dst_file = backup_dir.join(name);
            if std::fs::rename(&src_file, &dst_file).is_err() {
                std::fs::copy(&src_file, &dst_file)?;
                std::fs::remove_file(&src_file)?;
            }
        }
    }

    Ok(Some(backup_dir))
}

pub fn ensure_same_or_nested_rejected(src_dir: &Path, dst_dir: &Path) -> AppResult<()> {
    let src_canon = src_dir
        .canonicalize()
        .unwrap_or_else(|_| src_dir.to_path_buf());
    let dst_canon = dst_dir
        .canonicalize()
        .unwrap_or_else(|_| dst_dir.to_path_buf());
    if src_canon == dst_canon {
        return Err(AppError::Validation("目标目录与当前存储目录相同".into()));
    }
    if dst_canon.starts_with(&src_canon) || src_canon.starts_with(&dst_canon) {
        return Err(AppError::Validation(
            "目标目录不能与当前存储目录存在嵌套包含关系".into(),
        ));
    }
    Ok(())
}

/// Non-destructively copies `kadro.db`, `.vault.key`, `.secrets.enc`,
/// `vault/`, and `pack-thumbs/` from `src_dir` to `dst_dir`.
pub fn copy_data_dir_contents(src_dir: &Path, dst_dir: &Path) -> AppResult<()> {
    std::fs::create_dir_all(dst_dir)?;
    ensure_same_or_nested_rejected(src_dir, dst_dir)?;
    backup_existing_target_state(dst_dir)?;

    for file_name in [DB_FILENAME, ".vault.key", ".secrets.enc"] {
        let src_file = src_dir.join(file_name);
        if src_file.is_file() {
            let dst_file = dst_dir.join(file_name);
            std::fs::copy(&src_file, &dst_file)?;
            #[cfg(unix)]
            if file_name != DB_FILENAME {
                use std::os::unix::fs::PermissionsExt;
                let _ = std::fs::set_permissions(&dst_file, std::fs::Permissions::from_mode(0o600));
            }
        }
    }

    for folder_name in ["vault", "pack-thumbs"] {
        let src_sub = src_dir.join(folder_name);
        if !src_sub.is_dir() {
            continue;
        }
        let dst_sub = dst_dir.join(folder_name);
        std::fs::create_dir_all(&dst_sub)?;
        for entry in WalkDir::new(&src_sub).into_iter().filter_map(Result::ok) {
            let rel = match entry.path().strip_prefix(&src_sub) {
                Ok(r) if !r.as_os_str().is_empty() => r,
                _ => continue,
            };
            let target = dst_sub.join(rel);
            if entry.file_type().is_dir() {
                std::fs::create_dir_all(&target)?;
            } else if entry.file_type().is_file() {
                if let Some(parent) = target.parent() {
                    std::fs::create_dir_all(parent)?;
                }
                std::fs::copy(entry.path(), &target)?;
            }
        }
    }

    Ok(())
}
