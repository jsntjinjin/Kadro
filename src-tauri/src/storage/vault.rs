use std::io::Cursor;
use std::path::{Path, PathBuf};
use std::sync::{Arc, RwLock};

use chrono::Utc;
use image::codecs::jpeg::JpegEncoder;
use image::imageops::FilterType;
use image::ImageFormat;
use sha2::{Digest, Sha256};
use uuid::Uuid;

use crate::error::{AppError, AppResult};
use crate::models::ArchivedRefImage;

pub struct SavedAssetFiles {
    pub file_path: String,
    pub thumb_path: String,
    pub width: Option<u32>,
    pub height: Option<u32>,
    pub mime_type: String,
    pub file_size: i64,
}

#[derive(Clone)]
pub struct FileVault {
    data_dir: Arc<RwLock<PathBuf>>,
}

fn ensure_vault_subdirs(data_dir: &Path) -> AppResult<()> {
    std::fs::create_dir_all(data_dir.join("vault").join("assets"))?;
    std::fs::create_dir_all(data_dir.join("vault").join("thumbs"))?;
    std::fs::create_dir_all(data_dir.join("vault").join("refs"))?;
    std::fs::create_dir_all(data_dir.join("pack-thumbs"))?;
    Ok(())
}

impl FileVault {
    pub fn new(data_dir: PathBuf) -> AppResult<Self> {
        ensure_vault_subdirs(&data_dir)?;
        Ok(Self {
            data_dir: Arc::new(RwLock::new(data_dir)),
        })
    }

    pub fn set_data_dir(&self, data_dir: PathBuf) -> AppResult<()> {
        ensure_vault_subdirs(&data_dir)?;
        let mut guard = self.data_dir.write().expect("vault dir rwlock poisoned");
        *guard = data_dir;
        Ok(())
    }

    pub fn data_dir(&self) -> PathBuf {
        self.data_dir
            .read()
            .expect("vault dir rwlock poisoned")
            .clone()
    }

    pub fn vault_root(&self) -> PathBuf {
        self.data_dir().join("vault")
    }

    pub fn pack_thumbs_root(&self) -> PathBuf {
        self.data_dir().join("pack-thumbs")
    }

    pub fn resolve_safe_path(root: &Path, rel_path: &str) -> AppResult<PathBuf> {
        let cleaned = rel_path.trim().trim_start_matches('/');
        if cleaned.is_empty() {
            return Err(AppError::Forbidden("空路径".into()));
        }
        let candidate = root.join(cleaned);
        let canon_root = root
            .canonicalize()
            .map_err(|_| AppError::NotFound("根目录不存在".into()))?;
        let canon_target = candidate
            .canonicalize()
            .map_err(|_| AppError::NotFound(format!("文件不存在: {cleaned}")))?;

        if !canon_target.starts_with(&canon_root) {
            return Err(AppError::Forbidden(format!("非法越权路径: {cleaned}")));
        }
        Ok(canon_target)
    }

    pub fn resolve_vault_file(&self, rel_path: &str) -> AppResult<PathBuf> {
        Self::resolve_safe_path(&self.vault_root(), rel_path)
    }

    pub fn save_generated_image(&self, bytes: &[u8], mime_hint: Option<&str>) -> AppResult<SavedAssetFiles> {
        let now = Utc::now();
        let month_dir = now.format("%Y-%m").to_string();
        let id = Uuid::new_v4().to_string();

        let guessed_format = image::guess_format(bytes).ok();
        let (ext, mime_type) = match guessed_format {
            Some(ImageFormat::Png) => ("png", "image/png"),
            Some(ImageFormat::Jpeg) => ("jpg", "image/jpeg"),
            Some(ImageFormat::WebP) => ("webp", "image/webp"),
            Some(ImageFormat::Gif) => ("gif", "image/gif"),
            _ => match mime_hint.unwrap_or("image/png") {
                "image/jpeg" | "image/jpg" => ("jpg", "image/jpeg"),
                "image/webp" => ("webp", "image/webp"),
                "image/gif" => ("gif", "image/gif"),
                _ => ("png", "image/png"),
            },
        };

        let assets_dir = self.vault_root().join("assets").join(&month_dir);
        let thumbs_dir = self.vault_root().join("thumbs").join(&month_dir);
        std::fs::create_dir_all(&assets_dir)?;
        std::fs::create_dir_all(&thumbs_dir)?;

        let rel_file = format!("assets/{month_dir}/{id}.{ext}");
        let abs_file = self.vault_root().join(&rel_file);
        write_atomic(&abs_file, bytes)?;

        let mut width = None;
        let mut height = None;
        let rel_thumb = format!("thumbs/{month_dir}/{id}.webp");
        let abs_thumb = self.vault_root().join(&rel_thumb);

        if let Ok(img) = image::load_from_memory(bytes) {
            width = Some(img.width());
            height = Some(img.height());
            let thumb = img.thumbnail(480, 480);
            let mut buf = Cursor::new(Vec::new());
            if thumb.write_to(&mut buf, ImageFormat::WebP).is_ok() {
                let _ = write_atomic(&abs_thumb, buf.get_ref());
            } else {
                let _ = write_atomic(&abs_thumb, bytes);
            }
        } else {
            let _ = write_atomic(&abs_thumb, bytes);
        }

        Ok(SavedAssetFiles {
            file_path: rel_file,
            thumb_path: rel_thumb,
            width,
            height,
            mime_type: mime_type.to_string(),
            file_size: bytes.len() as i64,
        })
    }

    pub fn archive_reference_image(&self, source_path: &Path) -> AppResult<String> {
        Ok(self.archive_reference_image_with_thumb(source_path)?.image_path)
    }

    pub fn archive_reference_image_with_thumb(
        &self,
        source_path: &Path,
    ) -> AppResult<ArchivedRefImage> {
        let bytes = std::fs::read(source_path)?;
        let ext = source_path
            .extension()
            .and_then(|e| e.to_str())
            .map(|s| s.to_lowercase());
        self.archive_reference_bytes(&bytes, ext.as_deref())
    }

    pub fn archive_reference_bytes(
        &self,
        bytes: &[u8],
        ext_or_mime: Option<&str>,
    ) -> AppResult<ArchivedRefImage> {
        if bytes.is_empty() {
            return Err(AppError::Validation("图片内容为空".into()));
        }
        let mut hasher = Sha256::new();
        hasher.update(bytes);
        let hash = hex::encode(hasher.finalize());

        let guessed = image::guess_format(bytes).ok();
        let ext = match guessed {
            Some(ImageFormat::Png) => "png".to_string(),
            Some(ImageFormat::Jpeg) => "jpg".to_string(),
            Some(ImageFormat::WebP) => "webp".to_string(),
            Some(ImageFormat::Gif) => "gif".to_string(),
            _ => match ext_or_mime.unwrap_or("png").to_ascii_lowercase().as_str() {
                "jpg" | "jpeg" | "image/jpeg" | "image/jpg" => "jpg".to_string(),
                "webp" | "image/webp" => "webp".to_string(),
                "gif" | "image/gif" => "gif".to_string(),
                _ => "png".to_string(),
            },
        };

        let rel = format!("refs/{hash}.{ext}");
        let abs = self.vault_root().join(&rel);
        if !abs.exists() {
            if let Some(parent) = abs.parent() {
                std::fs::create_dir_all(parent)?;
            }
            write_atomic(&abs, bytes)?;
        }

        let rel_thumb = format!("thumbs/refs/{hash}.webp");
        let abs_thumb = self.vault_root().join(&rel_thumb);
        if !abs_thumb.exists() {
            if let Some(parent) = abs_thumb.parent() {
                std::fs::create_dir_all(parent)?;
            }
            if let Ok(img) = image::load_from_memory(bytes) {
                let thumb = img.thumbnail(480, 480);
                let mut buf = Cursor::new(Vec::new());
                if thumb.write_to(&mut buf, ImageFormat::WebP).is_ok() {
                    let _ = write_atomic(&abs_thumb, buf.get_ref());
                } else {
                    let _ = write_atomic(&abs_thumb, bytes);
                }
            } else {
                let _ = write_atomic(&abs_thumb, bytes);
            }
        }

        Ok(ArchivedRefImage {
            image_path: rel,
            thumb_path: rel_thumb,
        })
    }

    fn pack_thumb_cache_path(&self, pack_id: &str, rel_path: &str) -> PathBuf {
        let mut hasher = Sha256::new();
        hasher.update(rel_path.as_bytes());
        let hash = hex::encode(hasher.finalize());
        self.pack_thumbs_root()
            .join(pack_id)
            .join(format!("{hash}.jpg"))
    }

    pub fn find_cached_pack_thumb(&self, pack_id: &str, rel_path: &str) -> Option<PathBuf> {
        let thumb_path = self.pack_thumb_cache_path(pack_id, rel_path);
        if thumb_path.is_file() {
            Some(thumb_path)
        } else {
            None
        }
    }

    pub fn get_or_create_pack_thumb(
        &self,
        pack_id: &str,
        pack_root: &Path,
        rel_path: &str,
    ) -> AppResult<PathBuf> {
        if let Some(cached) = self.find_cached_pack_thumb(pack_id, rel_path) {
            return Ok(cached);
        }

        let original = Self::resolve_safe_path(pack_root, rel_path)?;
        let thumb_path = self.pack_thumb_cache_path(pack_id, rel_path);
        if let Some(parent) = thumb_path.parent() {
            std::fs::create_dir_all(parent)?;
        }

        let bytes = std::fs::read(&original)?;
        match image::load_from_memory(&bytes) {
            Ok(img) => {
                let resized = img.resize(320, 320, FilterType::Triangle);
                let rgb = resized.to_rgb8();
                let mut buf = Cursor::new(Vec::new());
                let mut encoder = JpegEncoder::new_with_quality(&mut buf, 82);
                encoder.encode_image(&rgb)?;
                write_atomic(&thumb_path, buf.get_ref())?;
                Ok(thumb_path)
            }
            Err(_) => Ok(original),
        }
    }

    pub fn delete_vault_rel(&self, rel_path: &str) -> AppResult<()> {
        if let Ok(abs) = self.resolve_vault_file(rel_path) {
            let _ = std::fs::remove_file(abs);
        }
        Ok(())
    }
}

fn write_atomic(target: &Path, bytes: &[u8]) -> AppResult<()> {
    let tmp = target.with_extension(format!("{}.tmp", Uuid::new_v4().simple()));
    std::fs::write(&tmp, bytes)?;
    if let Err(err) = std::fs::rename(&tmp, target) {
        let _ = std::fs::remove_file(&tmp);
        if target.is_file() {
            return Ok(());
        }
        return Err(err.into());
    }
    Ok(())
}
