use std::path::Path;

use chrono::Utc;
use serde::Deserialize;
use serde_json::Value;
use uuid::Uuid;
use walkdir::WalkDir;

use crate::error::{AppError, AppResult};
use crate::models::{AssetPack, PackItem};
use crate::storage::vault::FileVault;

#[derive(Debug, Deserialize)]
struct ManifestFile {
    pub id: Option<String>,
    pub name: Option<String>,
    pub description: Option<String>,
    pub items: Vec<ManifestItem>,
}

#[derive(Debug, Deserialize)]
struct ManifestItem {
    pub id: String,
    pub title: String,
    pub kind: Option<String>,
    pub role: Option<String>,
    pub category: Option<String>,
    pub subcategory: Option<String>,
    pub tags: Option<Vec<String>>,
    pub image_path: Option<String>,
    pub aux_images: Option<Vec<String>>,
    pub prompt_snippet: Option<String>,
    pub is_nsfw: Option<bool>,
}

pub fn detect_pack_type(root: &Path) -> &'static str {
    if root.join("imagestudio-pack.json").is_file()
        || (root.join("manifest.json").is_file() && has_manifest_items(&root.join("manifest.json")))
    {
        return "imagestudio";
    }
    if root.join("data").is_dir() && root.join("img").is_dir() {
        return "ai_pose_gallery";
    }
    if root.join("assets").join("styles.json").is_file()
        || root.join("assets").join("colors.json").is_file()
        || root.join("assets").join("layouts.json").is_file()
    {
        return "handraw_style";
    }
    "generic_folder"
}

fn has_manifest_items(path: &Path) -> bool {
    std::fs::read_to_string(path)
        .ok()
        .and_then(|s| serde_json::from_str::<Value>(&s).ok())
        .and_then(|v| v.get("items").and_then(|i| i.as_array()).map(|_| true))
        .unwrap_or(false)
}

pub fn scan_directory(root_path: &Path, existing_id: Option<&str>) -> AppResult<(AssetPack, Vec<PackItem>)> {
    if !root_path.is_dir() {
        return Err(AppError::Validation(format!(
            "目录不存在: {}",
            root_path.display()
        )));
    }
    let canon_root = root_path.canonicalize()?;
    let pack_type = detect_pack_type(&canon_root);
    let now = Utc::now().timestamp_millis();
    let folder_name = canon_root
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("Local Pack")
        .to_string();

    let (mut pack_name, mut description, mut pack_id, items) = match pack_type {
        "imagestudio" => scan_imagestudio_manifest(&canon_root, &folder_name)?,
        "ai_pose_gallery" => {
            let items = scan_ai_pose_gallery(&canon_root)?;
            (
                folder_name.clone(),
                "三合一参考图库（姿势 / 服装 / 人像）".to_string(),
                existing_id.map(ToString::to_string),
                items,
            )
        }
        "handraw_style" => {
            let items = scan_handraw_style(&canon_root)?;
            (
                folder_name.clone(),
                "手绘/平面视觉配方库（画风 / 配色 / 版式）".to_string(),
                existing_id.map(ToString::to_string),
                items,
            )
        }
        _ => {
            let items = scan_generic_folder(&canon_root)?;
            (
                folder_name.clone(),
                "本地图片参考目录".to_string(),
                existing_id.map(ToString::to_string),
                items,
            )
        }
    };

    if let Some(eid) = existing_id {
        pack_id = Some(eid.to_string());
    }
    let final_pack_id = pack_id.unwrap_or_else(|| Uuid::new_v4().to_string());
    if pack_name.trim().is_empty() {
        pack_name = folder_name;
    }
    if description.trim().is_empty() {
        description = format!("类型: {pack_type}");
    }

    let normalized_items: Vec<PackItem> = items
        .into_iter()
        .map(|mut item| {
            item.pack_id = final_pack_id.clone();
            item.id = format!("{final_pack_id}:{}", item.external_id);
            item
        })
        .collect();

    let pack = AssetPack {
        id: final_pack_id,
        name: pack_name,
        pack_type: pack_type.to_string(),
        root_path: canon_root.to_string_lossy().to_string(),
        description,
        enabled: true,
        item_count: normalized_items.len() as i64,
        last_scanned_at: Some(now),
        created_at: now,
    };

    Ok((pack, normalized_items))
}

fn scan_imagestudio_manifest(
    root: &Path,
    default_name: &str,
) -> AppResult<(String, String, Option<String>, Vec<PackItem>)> {
    let manifest_path = if root.join("imagestudio-pack.json").is_file() {
        root.join("imagestudio-pack.json")
    } else {
        root.join("manifest.json")
    };
    let text = std::fs::read_to_string(&manifest_path)?;
    let manifest: ManifestFile = serde_json::from_str(&text)
        .map_err(|e| AppError::Validation(format!("解析素材包清单失败: {e}")))?;

    let mut items = Vec::with_capacity(manifest.items.len());
    for entry in manifest.items {
        let rel = entry.image_path.unwrap_or_default();
        if !rel.is_empty() && FileVault::resolve_safe_path(root, &rel).is_err() {
            continue;
        }
        let aux: Vec<String> = entry
            .aux_images
            .unwrap_or_default()
            .into_iter()
            .filter(|p| FileVault::resolve_safe_path(root, p).is_ok())
            .collect();

        items.push(PackItem {
            id: String::new(),
            pack_id: String::new(),
            external_id: entry.id,
            title: entry.title,
            kind: entry.kind.unwrap_or_else(|| "reference_image".to_string()),
            role: entry.role.unwrap_or_else(|| "general".to_string()),
            category: entry.category.unwrap_or_default(),
            subcategory: entry.subcategory.unwrap_or_default(),
            tags: entry.tags.unwrap_or_default(),
            image_rel_path: rel,
            aux_images: aux,
            prompt_snippet: entry.prompt_snippet.unwrap_or_default(),
            meta_json: "{}".to_string(),
            is_nsfw: entry.is_nsfw.unwrap_or(false),
        });
    }

    Ok((
        manifest.name.unwrap_or_else(|| default_name.to_string()),
        manifest.description.unwrap_or_default(),
        manifest.id,
        items,
    ))
}

fn scan_ai_pose_gallery(root: &Path) -> AppResult<Vec<PackItem>> {
    let data_dir = root.join("data");
    if has_ai_pose_gallery_zh_indexes(&data_dir) {
        return scan_ai_pose_gallery_zh(root, &data_dir);
    }

    let mut items = Vec::new();
    let mut seen_paths = std::collections::HashSet::new();
    let mut seen_ids = std::collections::HashSet::new();

    for entry in WalkDir::new(&data_dir).into_iter().filter_map(Result::ok) {
        if !entry.file_type().is_file() {
            continue;
        }
        if entry.path().extension().and_then(|e| e.to_str()) != Some("json") {
            continue;
        }
        if is_ignored_gallery_json(entry.path()) {
            continue;
        }
        let file_stem = entry
            .path()
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or("")
            .to_lowercase();
        let Ok(content) = std::fs::read_to_string(entry.path()) else {
            continue;
        };
        let Ok(val) = serde_json::from_str::<Value>(&content) else {
            continue;
        };

        let records: Vec<&Value> = if let Some(arr) = val.as_array() {
            arr.iter().collect()
        } else if let Some(arr) = val.get("items").and_then(|v| v.as_array()) {
            arr.iter().collect()
        } else if let Some(arr) = val.get("data").and_then(|v| v.as_array()) {
            arr.iter().collect()
        } else {
            Vec::new()
        };

        for (idx, rec) in records.iter().enumerate() {
            let Some(obj) = rec.as_object() else {
                continue;
            };
            let Some(rel) = resolve_local_gallery_image(
                root,
                obj,
                &[
                    "image",
                    "image_path",
                    "img",
                    "line_img",
                    "原图",
                    "预览图",
                    "缩略图",
                    "path",
                    "src",
                    "file",
                    "url",
                ],
            ) else {
                continue;
            };
            if !seen_paths.insert(rel.clone()) {
                continue;
            }

            let title = extract_first_string(
                obj,
                &[
                    "title",
                    "标题",
                    "name_zh",
                    "姿势名称",
                    "服装名称",
                    "发型名称",
                    "name",
                    "pose_name",
                    "label",
                    "id",
                ],
            )
            .unwrap_or_else(|| format!("{file_stem}-{idx}"));

            let mut external_id = extract_first_string(obj, &["id", "code", "slug"])
                .unwrap_or_else(|| format!("{file_stem}-{idx}"));
            if !seen_ids.insert(external_id.clone()) {
                external_id = format!("{file_stem}-{idx}");
                if !seen_ids.insert(external_id.clone()) {
                    continue;
                }
            }

            let category = extract_first_string(obj, &["category", "分类", "分区", "group", "type", "cat"])
                .unwrap_or_else(|| infer_gallery_category(&file_stem));
            let subcategory = extract_first_string(obj, &["subcategory", "sub_category", "angle", "角度", "发长"])
                .unwrap_or_default();
            let role = infer_pose_gallery_role(&file_stem, &category, obj);
            let prompt_snippet = extract_first_string(
                obj,
                &["prompt", "prompt_snippet", "关键词", "desc", "description"],
            )
            .unwrap_or_default();
            let is_nsfw = extract_bool(obj, &["is_nsfw", "nsfw", "r18", "敏感"]);

            let mut tags = Vec::new();
            for key in ["tags", "标签"] {
                if let Some(arr) = obj.get(key).and_then(|v| v.as_array()) {
                    for t in arr {
                        if let Some(s) = t.as_str() {
                            push_unique_tag(&mut tags, s);
                        }
                    }
                }
            }
            push_unique_tag(&mut tags, &subcategory);

            let mut aux = Vec::new();
            if let Some(depth) = resolve_local_gallery_image(root, obj, &["depth_img", "depth", "aux"]) {
                aux.push(depth);
            }

            items.push(PackItem {
                id: String::new(),
                pack_id: String::new(),
                external_id,
                title,
                kind: "reference_image".to_string(),
                role,
                category,
                subcategory,
                tags,
                image_rel_path: rel,
                aux_images: aux,
                prompt_snippet,
                meta_json: serde_json::to_string(rec).unwrap_or_else(|_| "{}".to_string()),
                is_nsfw,
            });
        }
    }

    // Also include any unindexed images under img/ as fallback so nothing is missed
    let img_dir = root.join("img");
    if img_dir.is_dir() && items.is_empty() {
        return scan_generic_folder(root);
    }

    Ok(items)
}

fn has_ai_pose_gallery_zh_indexes(data_dir: &Path) -> bool {
    [
        "pose-zh.json",
        "portrait-zh.json",
        "costume-zh.json",
        "costume-shisei-zh.json",
    ]
    .iter()
    .any(|name| data_dir.join(name).is_file())
}

fn is_ignored_gallery_json(path: &Path) -> bool {
    let normalized = path.to_string_lossy().replace('\\', "/").to_lowercase();
    if normalized.contains("/i18n/") {
        return true;
    }
    let stem = path
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("")
        .to_lowercase();
    matches!(
        stem.as_str(),
        "images-manifest"
            | "source"
            | "meta"
            | "meta-zh"
            | "costume-meta"
            | "costume-meta-zh"
            | "portrait-meta-zh"
            | "portrait-ranking"
    )
}

fn scan_ai_pose_gallery_zh(root: &Path, data_dir: &Path) -> AppResult<Vec<PackItem>> {
    use std::collections::{HashMap, HashSet};

    let mut items = Vec::new();
    let mut seen_ids = HashSet::new();
    let pose_en_map = load_pose_en_map(data_dir);

    // 1. 姿势库 (data/pose-zh.json)
    for (idx, val) in load_json_array(&data_dir.join("pose-zh.json"))
        .into_iter()
        .enumerate()
    {
        let Some(obj) = val.as_object() else {
            continue;
        };
        let Some(rel) =
            resolve_local_gallery_image(root, obj, &["原图", "预览图", "缩略图", "image", "img"])
        else {
            continue;
        };
        let raw_id = extract_first_string(obj, &["id"]).unwrap_or_else(|| format!("pose-{idx}"));
        let external_id = format!("pose:{raw_id}");
        if !seen_ids.insert(external_id.clone()) {
            continue;
        }

        let system = extract_first_string(obj, &["体系"]).unwrap_or_default();
        let pose_code = extract_first_string(obj, &["姿势编号"]).unwrap_or_default();
        let cat = extract_first_string(obj, &["分类"]).unwrap_or_else(|| "姿势".to_string());
        let pose_name = extract_first_string(obj, &["姿势名称", "title", "name"])
            .unwrap_or_else(|| raw_id.clone());
        let angle = extract_first_string(obj, &["角度", "angle"]).unwrap_or_default();

        let title = if !angle.is_empty() && !pose_name.contains(&angle) {
            format!("{pose_name} · {angle}")
        } else {
            pose_name
        };

        let mut tags = Vec::new();
        push_unique_tag(&mut tags, &system);
        push_unique_tag(&mut tags, &pose_code);
        push_unique_tag(&mut tags, &cat);
        push_unique_tag(&mut tags, &angle);

        let base_id = raw_id
            .rsplit_once('_')
            .map(|(prefix, _)| prefix)
            .unwrap_or(&raw_id);
        let prompt_snippet = pose_en_map.get(base_id).cloned().unwrap_or_default();

        let mut aux_images = Vec::new();
        let depth_rel = format!("img/depth/{raw_id}.webp");
        if FileVault::resolve_safe_path(root, &depth_rel).is_ok() {
            aux_images.push(depth_rel);
        }

        let is_nsfw = extract_bool(obj, &["is_nsfw", "nsfw", "r18", "敏感"])
            || system.contains("双人缠绵");

        items.push(PackItem {
            id: String::new(),
            pack_id: String::new(),
            external_id,
            title,
            kind: "reference_image".to_string(),
            role: "pose".to_string(),
            category: cat,
            subcategory: angle,
            tags,
            image_rel_path: rel,
            aux_images,
            prompt_snippet,
            meta_json: compact_gallery_meta_json(obj, &[]),
            is_nsfw,
        });
    }

    // 2. 人像库 (data/portrait-zh.json)
    for (idx, val) in load_json_array(&data_dir.join("portrait-zh.json"))
        .into_iter()
        .enumerate()
    {
        let Some(obj) = val.as_object() else {
            continue;
        };
        let Some(rel) =
            resolve_local_gallery_image(root, obj, &["原图", "缩略图", "预览图", "image", "img"])
        else {
            continue;
        };
        let raw_id =
            extract_first_string(obj, &["id"]).unwrap_or_else(|| format!("portrait-{idx}"));
        let external_id = format!("portrait:{raw_id}");
        if !seen_ids.insert(external_id.clone()) {
            continue;
        }

        let section = extract_first_string(obj, &["分区"]).unwrap_or_else(|| "人像".to_string());
        let hair_len = extract_first_string(obj, &["发长"]).unwrap_or_default();
        let hair_style = extract_first_string(obj, &["发型名称"]).unwrap_or_default();
        let title = extract_first_string(obj, &["标题", "发型名称", "title", "name"])
            .unwrap_or_else(|| raw_id.clone());

        let mut tags = Vec::new();
        push_unique_tag(&mut tags, &section);
        push_unique_tag(&mut tags, &hair_len);
        push_unique_tag(&mut tags, &hair_style);
        if extract_bool(obj, &["精选"]) {
            push_unique_tag(&mut tags, "精选");
        }
        if extract_bool(obj, &["热门"]) {
            push_unique_tag(&mut tags, "热门");
        }

        let prompt_snippet =
            extract_first_string(obj, &["关键词", "prompt", "desc"]).unwrap_or_default();
        let is_nsfw = extract_bool(obj, &["is_nsfw", "nsfw", "r18", "敏感"]);

        items.push(PackItem {
            id: String::new(),
            pack_id: String::new(),
            external_id,
            title,
            kind: "reference_image".to_string(),
            role: "subject".to_string(),
            category: section,
            subcategory: hair_len,
            tags,
            image_rel_path: rel,
            aux_images: Vec::new(),
            prompt_snippet,
            meta_json: compact_gallery_meta_json(obj, &[]),
            is_nsfw,
        });
    }

    // 3. 现实穿搭服装库 (data/costume-zh.json)
    for (idx, val) in load_json_array(&data_dir.join("costume-zh.json"))
        .into_iter()
        .enumerate()
    {
        let Some(obj) = val.as_object() else {
            continue;
        };
        let Some(rel) =
            resolve_local_gallery_image(root, obj, &["原图", "预览图", "缩略图", "image", "img"])
        else {
            continue;
        };
        let raw_id =
            extract_first_string(obj, &["id"]).unwrap_or_else(|| format!("costume-{idx}"));
        let external_id = format!("costume:{raw_id}");
        if !seen_ids.insert(external_id.clone()) {
            continue;
        }

        let cat = extract_first_string(obj, &["分类"]).unwrap_or_else(|| "服装".to_string());
        let title = extract_first_string(obj, &["服装名称", "title", "name"])
            .unwrap_or_else(|| raw_id.clone());

        let mut tags = Vec::new();
        for key in ["标签", "tags"] {
            if let Some(arr) = obj.get(key).and_then(|v| v.as_array()) {
                for t in arr {
                    if let Some(s) = t.as_str() {
                        push_unique_tag(&mut tags, s);
                    }
                }
            }
        }
        push_unique_tag(&mut tags, &cat);

        let prompt_snippet =
            extract_first_string(obj, &["关键词", "prompt", "desc"]).unwrap_or_default();
        let is_nsfw = extract_bool(obj, &["is_nsfw", "nsfw", "r18", "敏感"]);

        items.push(PackItem {
            id: String::new(),
            pack_id: String::new(),
            external_id,
            title,
            kind: "reference_image".to_string(),
            role: "clothes".to_string(),
            category: cat,
            subcategory: String::new(),
            tags,
            image_rel_path: rel,
            aux_images: Vec::new(),
            prompt_snippet,
            meta_json: compact_gallery_meta_json(obj, &[]),
            is_nsfw,
        });
    }

    // 4. 中国历代服饰库（按 4 视角展开为独立条目）(data/costume-shisei-zh.json)
    for (idx, val) in load_json_array(&data_dir.join("costume-shisei-zh.json"))
        .into_iter()
        .enumerate()
    {
        let Some(obj) = val.as_object() else {
            continue;
        };
        let raw_id = extract_first_string(obj, &["id"]).unwrap_or_else(|| format!("shisei-{idx}"));
        let name = extract_first_string(obj, &["服装名称", "title", "name"])
            .unwrap_or_else(|| raw_id.clone());
        let cat = extract_first_string(obj, &["分类"]).unwrap_or_else(|| "中国历代".to_string());
        let top_cat = extract_first_string(obj, &["一级分类"]).unwrap_or_default();
        let prompt_snippet =
            extract_first_string(obj, &["关键词", "prompt", "desc"]).unwrap_or_default();
        let is_nsfw = extract_bool(obj, &["is_nsfw", "nsfw", "r18", "敏感"]);

        let mut base_tags = Vec::new();
        for key in ["标签", "tags"] {
            if let Some(arr) = obj.get(key).and_then(|v| v.as_array()) {
                for t in arr {
                    if let Some(s) = t.as_str() {
                        push_unique_tag(&mut base_tags, s);
                    }
                }
            }
        }
        push_unique_tag(&mut base_tags, &top_cat);
        push_unique_tag(&mut base_tags, &cat);

        let valid_views: Vec<(String, String, String)> = obj
            .get("views")
            .and_then(|v| v.as_array())
            .map(|arr| {
                arr.iter()
                    .enumerate()
                    .filter_map(|(v_idx, v)| {
                        let v_obj = v.as_object()?;
                        let rel = resolve_local_gallery_image(
                            root,
                            v_obj,
                            &["原图", "预览图", "缩略图", "image", "img"],
                        )?;
                        let view_id = extract_first_string(v_obj, &["id"])
                            .unwrap_or_else(|| format!("v{v_idx}"));
                        let view_label =
                            extract_first_string(v_obj, &["label", "name"]).unwrap_or_default();
                        Some((view_id, view_label, rel))
                    })
                    .collect()
            })
            .unwrap_or_default();

        if !valid_views.is_empty() {
            let all_view_paths: Vec<String> =
                valid_views.iter().map(|(_, _, p)| p.clone()).collect();
            for (view_id, view_label, rel) in valid_views {
                let external_id = format!("{raw_id}-{view_id}");
                if !seen_ids.insert(external_id.clone()) {
                    continue;
                }
                let title = if !view_label.is_empty() && !name.contains(&view_label) {
                    format!("{name} · {view_label}")
                } else {
                    name.clone()
                };
                let mut tags = base_tags.clone();
                push_unique_tag(&mut tags, &view_label);
                let aux_images: Vec<String> = all_view_paths
                    .iter()
                    .filter(|p| *p != &rel)
                    .cloned()
                    .collect();

                items.push(PackItem {
                    id: String::new(),
                    pack_id: String::new(),
                    external_id,
                    title,
                    kind: "reference_image".to_string(),
                    role: "clothes".to_string(),
                    category: cat.clone(),
                    subcategory: view_label.clone(),
                    tags,
                    image_rel_path: rel,
                    aux_images,
                    prompt_snippet: prompt_snippet.clone(),
                    meta_json: compact_gallery_meta_json(obj, &[("视角", &view_label)]),
                    is_nsfw,
                });
            }
        } else if let Some(rel) =
            resolve_local_gallery_image(root, obj, &["原图", "预览图", "缩略图", "image", "img"])
        {
            let external_id = format!("shisei:{raw_id}");
            if seen_ids.insert(external_id.clone()) {
                items.push(PackItem {
                    id: String::new(),
                    pack_id: String::new(),
                    external_id,
                    title: name,
                    kind: "reference_image".to_string(),
                    role: "clothes".to_string(),
                    category: cat,
                    subcategory: String::new(),
                    tags: base_tags,
                    image_rel_path: rel,
                    aux_images: Vec::new(),
                    prompt_snippet,
                    meta_json: compact_gallery_meta_json(obj, &[]),
                    is_nsfw,
                });
            }
        }
    }

    // Drop unused HashMap warning if map is empty, ensure clean usage
    let _: &HashMap<String, String> = &pose_en_map;
    Ok(items)
}

fn load_json_array(path: &Path) -> Vec<Value> {
    if !path.is_file() {
        return Vec::new();
    }
    std::fs::read_to_string(path)
        .ok()
        .and_then(|s| serde_json::from_str::<Value>(&s).ok())
        .and_then(|v| v.as_array().cloned())
        .unwrap_or_default()
}

fn load_pose_en_map(data_dir: &Path) -> std::collections::HashMap<String, String> {
    let path = data_dir.join("i18n").join("en").join("poses.json");
    let Ok(content) = std::fs::read_to_string(path) else {
        return std::collections::HashMap::new();
    };
    serde_json::from_str::<std::collections::HashMap<String, String>>(&content).unwrap_or_default()
}

fn resolve_local_gallery_image(
    root: &Path,
    obj: &serde_json::Map<String, Value>,
    keys: &[&str],
) -> Option<String> {
    for k in keys {
        let Some(raw) = obj.get(*k).and_then(|v| v.as_str()) else {
            continue;
        };
        let trimmed = raw.trim();
        if trimmed.is_empty()
            || trimmed.starts_with("http://")
            || trimmed.starts_with("https://")
            || trimmed.starts_with("data:")
        {
            continue;
        }
        let norm = normalize_gallery_rel_path(root, trimmed);
        if !norm.is_empty() && FileVault::resolve_safe_path(root, &norm).is_ok() {
            return Some(norm);
        }
    }
    None
}

fn push_unique_tag(tags: &mut Vec<String>, raw: &str) {
    let t = raw.trim();
    if !t.is_empty() && !tags.iter().any(|existing| existing == t) {
        tags.push(t.to_string());
    }
}

fn extract_bool(obj: &serde_json::Map<String, Value>, keys: &[&str]) -> bool {
    for k in keys {
        if let Some(val) = obj.get(*k) {
            if let Some(b) = val.as_bool() {
                return b;
            }
            if let Some(n) = val.as_i64() {
                return n != 0;
            }
            if let Some(s) = val.as_str() {
                return matches!(s.trim().to_lowercase().as_str(), "true" | "1" | "yes");
            }
        }
    }
    false
}

fn compact_gallery_meta_json(
    obj: &serde_json::Map<String, Value>,
    extras: &[(&str, &str)],
) -> String {
    let mut cleaned = serde_json::Map::new();
    for (k, v) in obj {
        if matches!(k.as_str(), "检索" | "views") {
            continue;
        }
        cleaned.insert(k.clone(), v.clone());
    }
    for (k, v) in extras {
        if !v.trim().is_empty() {
            cleaned.insert((*k).to_string(), Value::String(v.trim().to_string()));
        }
    }
    serde_json::to_string(&Value::Object(cleaned)).unwrap_or_else(|_| "{}".to_string())
}

fn scan_handraw_style(root: &Path) -> AppResult<Vec<PackItem>> {
    let assets_dir = root.join("assets");
    let mut items = Vec::new();

    for (filename, kind, role, cat_label) in [
        ("styles.json", "style_block", "style", "画风"),
        ("colors.json", "color_block", "style", "配色"),
        ("layouts.json", "layout_block", "general", "版式"),
    ] {
        let path = assets_dir.join(filename);
        if !path.is_file() {
            continue;
        }
        let Ok(content) = std::fs::read_to_string(&path) else {
            continue;
        };
        let Ok(val) = serde_json::from_str::<Value>(&content) else {
            continue;
        };
        let arr: Vec<&Value> = if let Some(a) = val.as_array() {
            a.iter().collect()
        } else if let Some(a) = val.get("items").and_then(|v| v.as_array()) {
            a.iter().collect()
        } else {
            Vec::new()
        };

        for (idx, rec) in arr.iter().enumerate() {
            let Some(obj) = rec.as_object() else {
                continue;
            };
            let title = extract_first_string(obj, &["name", "title", "label", "id"])
                .unwrap_or_else(|| format!("{cat_label}-{idx}"));
            let ext_id = extract_first_string(obj, &["id", "code"])
                .unwrap_or_else(|| format!("{kind}-{idx}"));
            let prompt_snippet =
                extract_first_string(obj, &["prompt", "prompt_en", "description", "desc"])
                    .unwrap_or_default();
            let image_rel_path = extract_first_string(obj, &["thumb", "image", "preview", "cover"])
                .filter(|p| !p.starts_with("data:") && FileVault::resolve_safe_path(root, p).is_ok())
                .unwrap_or_default();

            items.push(PackItem {
                id: String::new(),
                pack_id: String::new(),
                external_id: ext_id,
                title,
                kind: kind.to_string(),
                role: role.to_string(),
                category: cat_label.to_string(),
                subcategory: extract_first_string(obj, &["category", "group"]).unwrap_or_default(),
                tags: Vec::new(),
                image_rel_path,
                aux_images: Vec::new(),
                prompt_snippet,
                meta_json: serde_json::to_string(rec).unwrap_or_else(|_| "{}".to_string()),
                is_nsfw: false,
            });
        }
    }

    Ok(items)
}

fn scan_generic_folder(root: &Path) -> AppResult<Vec<PackItem>> {
    let mut items = Vec::new();
    for (idx, entry) in WalkDir::new(root)
        .into_iter()
        .filter_map(Result::ok)
        .enumerate()
    {
        if !entry.file_type().is_file() {
            continue;
        }
        let ext = entry
            .path()
            .extension()
            .and_then(|e| e.to_str())
            .map(str::to_lowercase)
            .unwrap_or_default();
        if !matches!(ext.as_str(), "png" | "jpg" | "jpeg" | "webp" | "gif") {
            continue;
        }
        let Ok(rel_path) = entry.path().strip_prefix(root) else {
            continue;
        };
        let rel_str = rel_path.to_string_lossy().replace('\\', "/");
        if rel_str.starts_with('.') {
            continue;
        }
        let category = rel_path
            .parent()
            .and_then(|p| p.file_name())
            .and_then(|n| n.to_str())
            .unwrap_or("未分类")
            .to_string();
        let title = entry
            .path()
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or("image")
            .to_string();

        items.push(PackItem {
            id: String::new(),
            pack_id: String::new(),
            external_id: format!("file-{idx}"),
            title,
            kind: "reference_image".to_string(),
            role: "general".to_string(),
            category,
            subcategory: String::new(),
            tags: Vec::new(),
            image_rel_path: rel_str,
            aux_images: Vec::new(),
            prompt_snippet: String::new(),
            meta_json: "{}".to_string(),
            is_nsfw: false,
        });
    }
    Ok(items)
}

fn extract_first_string(
    obj: &serde_json::Map<String, Value>,
    keys: &[&str],
) -> Option<String> {
    for k in keys {
        if let Some(val) = obj.get(*k) {
            if let Some(s) = val.as_str() {
                let t = s.trim();
                if !t.is_empty() {
                    return Some(t.to_string());
                }
            } else if let Some(n) = val.as_i64() {
                return Some(n.to_string());
            }
        }
    }
    None
}

fn normalize_gallery_rel_path(root: &Path, raw: &str) -> String {
    let cleaned = raw.trim().trim_start_matches("./").trim_start_matches('/');
    if root.join(cleaned).is_file() {
        return cleaned.to_string();
    }
    let with_img = format!("img/{cleaned}");
    if root.join(&with_img).is_file() {
        return with_img;
    }
    cleaned.to_string()
}

fn infer_gallery_category(file_stem: &str) -> String {
    if file_stem.contains("pose") {
        "姿势".to_string()
    } else if file_stem.contains("costume") || file_stem.contains("gear") || file_stem.contains("shisei") {
        "服装".to_string()
    } else if file_stem.contains("portrait") || file_stem.contains("face") {
        "人像".to_string()
    } else {
        "参考图".to_string()
    }
}

fn infer_pose_gallery_role(
    file_stem: &str,
    category: &str,
    obj: &serde_json::Map<String, Value>,
) -> String {
    if let Some(r) = extract_first_string(obj, &["role"]) {
        return r;
    }
    let combined = format!("{file_stem} {category}").to_lowercase();
    if combined.contains("pose") || combined.contains("姿势") || combined.contains("动作") {
        "pose".to_string()
    } else if combined.contains("costume")
        || combined.contains("clothes")
        || combined.contains("gear")
        || combined.contains("shisei")
        || combined.contains("服装")
        || combined.contains("穿搭")
    {
        "clothes".to_string()
    } else if combined.contains("portrait") || combined.contains("人像") || combined.contains("face") {
        "subject".to_string()
    } else {
        "general".to_string()
    }
}
