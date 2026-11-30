use std::path::Path;
use std::sync::{Arc, OnceLock};

use tauri::http::{header, Request, Response, StatusCode};
use tauri::Manager;
use tokio::sync::Semaphore;

use crate::db::repo_packs;
use crate::storage::vault::FileVault;
use crate::AppState;

static THUMB_SEM: OnceLock<Arc<Semaphore>> = OnceLock::new();

fn thumb_semaphore() -> Arc<Semaphore> {
    THUMB_SEM
        .get_or_init(|| Arc::new(Semaphore::new(4)))
        .clone()
}

pub fn handle_studio_protocol(
    ctx: tauri::UriSchemeContext<'_, tauri::Wry>,
    request: Request<Vec<u8>>,
    responder: tauri::UriSchemeResponder,
) {
    let app = ctx.app_handle();
    let state = app.state::<AppState>();
    let db = state.db.clone();
    let vault = state.vault.clone();
    let raw_path = request.uri().path().to_string();

    tauri::async_runtime::spawn(async move {
        let decoded_path = percent_decode(&raw_path);
        let trimmed = decoded_path.trim_start_matches('/').to_string();

        let result: Result<(Vec<u8>, String), (StatusCode, String)> =
            if let Some(rel) = trimmed.strip_prefix("vault/") {
                let rel = rel.to_string();
                let vault = vault.clone();
                tokio::task::spawn_blocking(move || {
                    let path = vault
                        .resolve_vault_file(&rel)
                        .map_err(|e| (StatusCode::FORBIDDEN, e.to_string()))?;
                    read_file_with_mime(&path)
                })
                .await
                .unwrap_or_else(|e| Err((StatusCode::INTERNAL_SERVER_ERROR, e.to_string())))
            } else if let Some(rest) = trimmed.strip_prefix("pack-image/") {
                if let Some((pack_id, rel)) = rest.split_once('/') {
                    let pack_id = pack_id.to_string();
                    let rel = rel.to_string();
                    let db = db.clone();
                    tokio::task::spawn_blocking(move || {
                        let pack = repo_packs::get_pack_by_id(&db, &pack_id)
                            .map_err(|e| (StatusCode::NOT_FOUND, e.to_string()))?;
                        let path = FileVault::resolve_safe_path(Path::new(&pack.root_path), &rel)
                            .map_err(|e| (StatusCode::FORBIDDEN, e.to_string()))?;
                        read_file_with_mime(&path)
                    })
                    .await
                    .unwrap_or_else(|e| Err((StatusCode::INTERNAL_SERVER_ERROR, e.to_string())))
                } else {
                    Err((StatusCode::BAD_REQUEST, "无效路径".to_string()))
                }
            } else if let Some(rest) = trimmed.strip_prefix("pack-thumb/") {
                if let Some((pack_id, item_id)) = rest.split_once('/') {
                    let pack_id = pack_id.to_string();
                    let item_id = item_id.to_string();
                    let db_lookup = db.clone();
                    let vault_lookup = vault.clone();
                    let pack_id_lookup = pack_id.clone();
                    let item_id_lookup = item_id.clone();

                    let lookup = tokio::task::spawn_blocking(move || {
                        let (root_path, image_rel_path) = repo_packs::get_pack_item_image_location(
                            &db_lookup,
                            &pack_id_lookup,
                            &item_id_lookup,
                        )
                        .map_err(|e| (StatusCode::NOT_FOUND, e.to_string()))?;
                        if image_rel_path.is_empty() {
                            return Err((StatusCode::NOT_FOUND, "该条目无图片".to_string()));
                        }
                        if let Some(cached) =
                            vault_lookup.find_cached_pack_thumb(&pack_id_lookup, &image_rel_path)
                        {
                            if let Ok(hit) = read_file_with_mime(&cached) {
                                return Ok((None, Some(hit)));
                            }
                        }
                        Ok((Some((root_path, image_rel_path)), None))
                    })
                    .await
                    .unwrap_or_else(|e| Err((StatusCode::INTERNAL_SERVER_ERROR, e.to_string())));

                    match lookup {
                        Ok((_, Some(hit))) => Ok(hit),
                        Ok((Some((root_path, image_rel_path)), None)) => {
                            let permit = thumb_semaphore().acquire_owned().await;
                            let vault_gen = vault.clone();
                            let pack_id_gen = pack_id;
                            let res = tokio::task::spawn_blocking(move || {
                                let _permit = permit;
                                let path = vault_gen
                                    .get_or_create_pack_thumb(
                                        &pack_id_gen,
                                        Path::new(&root_path),
                                        &image_rel_path,
                                    )
                                    .map_err(|e| (StatusCode::NOT_FOUND, e.to_string()))?;
                                read_file_with_mime(&path)
                            })
                            .await
                            .unwrap_or_else(|e| {
                                Err((StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))
                            });
                            res
                        }
                        Ok((None, None)) => Err((StatusCode::NOT_FOUND, "未找到缩略图".to_string())),
                        Err(err) => Err(err),
                    }
                } else {
                    Err((StatusCode::BAD_REQUEST, "无效路径".to_string()))
                }
            } else {
                Err((StatusCode::NOT_FOUND, "未知协议路由".to_string()))
            };

        let response = match result {
            Ok((bytes, mime)) => Response::builder()
                .status(StatusCode::OK)
                .header(header::CONTENT_TYPE, mime)
                .header(header::CACHE_CONTROL, "public, max-age=31536000, immutable")
                .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
                .body(bytes)
                .unwrap_or_else(|_| Response::new(Vec::new())),
            Err((status, msg)) => Response::builder()
                .status(status)
                .header(header::CONTENT_TYPE, "text/plain; charset=utf-8")
                .body(msg.into_bytes())
                .unwrap_or_else(|_| Response::new(Vec::new())),
        };

        responder.respond(response);
    });
}

fn read_file_with_mime(file_path: &Path) -> Result<(Vec<u8>, String), (StatusCode, String)> {
    let bytes = std::fs::read(file_path)
        .map_err(|_| (StatusCode::NOT_FOUND, "Not Found".to_string()))?;
    let mime = mime_guess::from_path(file_path)
        .first_or_octet_stream()
        .to_string();
    Ok((bytes, mime))
}

fn percent_decode(input: &str) -> String {
    url::Url::parse(&format!("http://localhost{input}"))
        .map(|u| u.path().to_string())
        .ok()
        .and_then(|p| decode_utf8_percent(&p))
        .unwrap_or_else(|| input.to_string())
}

fn decode_utf8_percent(s: &str) -> Option<String> {
    let bytes = s.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            let hex_str = std::str::from_utf8(&bytes[i + 1..i + 3]).ok()?;
            if let Ok(val) = u8::from_str_radix(hex_str, 16) {
                out.push(val);
                i += 3;
                continue;
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8(out).ok()
}
