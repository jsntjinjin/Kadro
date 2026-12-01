use chrono::Utc;
use rusqlite::{params, OptionalExtension};
use uuid::Uuid;

use crate::db::Database;
use crate::error::{AppError, AppResult};
use crate::models::{InspirationQuery, InspirationTemplate, InspirationTemplateInput};

fn map_inspiration_row(row: &rusqlite::Row<'_>) -> rusqlite::Result<InspirationTemplate> {
    Ok(InspirationTemplate {
        id: row.get(0)?,
        title: row.get(1)?,
        image_path: row.get(2)?,
        thumb_path: row.get(3)?,
        sample_images_json: row.get(4)?,
        reference_images_json: row.get(5)?,
        original_prompt: row.get(6)?,
        template_prompt: row.get(7)?,
        variables_json: row.get(8)?,
        negative_prompt: row.get(9)?,
        category: row.get(10)?,
        tags_json: row.get(11)?,
        default_ref_role: row.get(12)?,
        aspect_ratio: row.get(13)?,
        source_url: row.get(14)?,
        source_author: row.get(15)?,
        notes: row.get(16)?,
        is_favorite: row.get::<_, i64>(17)? != 0,
        usage_count: row.get(18)?,
        created_at: row.get(19)?,
        updated_at: row.get(20)?,
    })
}

fn extract_first_sample_image(sample_images_json: &str) -> Option<(String, String)> {
    let val: serde_json::Value = serde_json::from_str(sample_images_json).ok()?;
    let arr = val.as_array()?;
    for item in arr {
        let obj = item.as_object()?;
        let image_path = obj
            .get("image_path")
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())?;
        let thumb_path = obj
            .get("thumb_path")
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or(image_path);
        return Some((image_path.to_string(), thumb_path.to_string()));
    }
    None
}

fn normalize_ref_role(role: &str) -> String {
    match role.trim() {
        "subject" | "pose" | "clothes" | "style" | "general" => role.trim().to_string(),
        _ => "style".to_string(),
    }
}

fn derive_default_title(input: &InspirationTemplateInput) -> String {
    let trimmed = input.title.trim();
    if !trimmed.is_empty() {
        return trimmed.to_string();
    }
    let prompt_src = if !input.original_prompt.trim().is_empty() {
        input.original_prompt.trim()
    } else {
        input.template_prompt.trim()
    };
    if !prompt_src.is_empty() {
        let mut s: String = prompt_src.chars().take(24).collect();
        if prompt_src.chars().count() > 24 {
            s.push_str("...");
        }
        return s;
    }
    "未命名灵感模板".to_string()
}

pub fn list_inspirations(
    db: &Database,
    query: &InspirationQuery,
) -> AppResult<Vec<InspirationTemplate>> {
    db.with_conn(|conn| {
        let mut conditions = Vec::new();
        let mut args: Vec<Box<dyn rusqlite::ToSql>> = Vec::new();

        if query.favorites_only {
            conditions.push("is_favorite = 1".to_string());
        }
        if let Some(cat) = query.category.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
            args.push(Box::new(cat.to_string()));
            conditions.push(format!("category = ?{}", args.len()));
        }
        if let Some(s) = query.search.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
            let pattern = format!("%{}%", s.to_lowercase());
            args.push(Box::new(pattern));
            let idx = args.len();
            conditions.push(format!(
                "(LOWER(title) LIKE ?{idx} OR LOWER(original_prompt) LIKE ?{idx} OR LOWER(template_prompt) LIKE ?{idx} OR LOWER(category) LIKE ?{idx} OR LOWER(tags_json) LIKE ?{idx} OR LOWER(source_author) LIKE ?{idx} OR LOWER(notes) LIKE ?{idx})"
            ));
        }

        let where_clause = if conditions.is_empty() {
            String::new()
        } else {
            format!("WHERE {}", conditions.join(" AND "))
        };
        let limit = i64::from(query.limit.unwrap_or(300).clamp(1, 1000));
        args.push(Box::new(limit));
        let limit_idx = args.len();

        let sql = format!(
            "SELECT id, title, image_path, thumb_path, sample_images_json, reference_images_json, original_prompt, template_prompt,
                    variables_json, negative_prompt, category, tags_json, default_ref_role,
                    aspect_ratio, source_url, source_author, notes, is_favorite, usage_count,
                    created_at, updated_at
             FROM inspiration_templates
             {where_clause}
             ORDER BY is_favorite DESC, updated_at DESC
             LIMIT ?{limit_idx}"
        );

        let mut stmt = conn.prepare(&sql)?;
        let param_refs: Vec<&dyn rusqlite::ToSql> = args.iter().map(|b| b.as_ref()).collect();
        let rows = stmt.query_map(param_refs.as_slice(), map_inspiration_row)?;
        let mut items = Vec::new();
        for row in rows {
            items.push(row?);
        }
        Ok(items)
    })
}

pub fn get_inspiration_by_id(db: &Database, id: &str) -> AppResult<InspirationTemplate> {
    db.with_conn(|conn| {
        conn.query_row(
            "SELECT id, title, image_path, thumb_path, sample_images_json, reference_images_json, original_prompt, template_prompt,
                    variables_json, negative_prompt, category, tags_json, default_ref_role,
                    aspect_ratio, source_url, source_author, notes, is_favorite, usage_count,
                    created_at, updated_at
             FROM inspiration_templates WHERE id = ?1",
            params![id],
            map_inspiration_row,
        )
        .optional()?
        .ok_or_else(|| AppError::NotFound(format!("灵感模板不存在: {id}")))
    })
}

pub fn save_inspiration(
    db: &Database,
    input: InspirationTemplateInput,
) -> AppResult<InspirationTemplate> {
    let raw_sample_json = if input.sample_images_json.trim().is_empty() {
        "[]".to_string()
    } else {
        input.sample_images_json.clone()
    };
    let first_sample = extract_first_sample_image(&raw_sample_json);
    let (resolved_image_path, resolved_thumb_path, sample_images_json) =
        if let Some((first_img, first_thumb)) = first_sample {
            (first_img, first_thumb, raw_sample_json)
        } else if !input.image_path.trim().is_empty() {
            let img = input.image_path.trim().to_string();
            let thumb = if input.thumb_path.trim().is_empty() {
                img.clone()
            } else {
                input.thumb_path.trim().to_string()
            };
            let synthesized = serde_json::json!([{
                "id": "cover",
                "image_path": img,
                "thumb_path": thumb
            }])
            .to_string();
            (img, thumb, synthesized)
        } else {
            (String::new(), String::new(), "[]".to_string())
        };

    if input.title.trim().is_empty()
        && resolved_image_path.is_empty()
        && input.original_prompt.trim().is_empty()
        && input.template_prompt.trim().is_empty()
    {
        return Err(AppError::Validation(
            "请至少填写标题、上传示例图或输入 Prompt 内容".into(),
        ));
    }

    let now = Utc::now().timestamp_millis();
    let existing = input
        .id
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .and_then(|eid| get_inspiration_by_id(db, eid).ok());

    let id = existing
        .as_ref()
        .map(|e| e.id.clone())
        .or_else(|| input.id.clone().filter(|s| !s.trim().is_empty()))
        .unwrap_or_else(|| Uuid::new_v4().to_string());

    let title = derive_default_title(&input);
    let category = if input.category.trim().is_empty() {
        "通用".to_string()
    } else {
        input.category.trim().to_string()
    };
    let reference_images_json = if input.reference_images_json.trim().is_empty() {
        "[]".to_string()
    } else {
        input.reference_images_json.clone()
    };
    let variables_json = if input.variables_json.trim().is_empty() {
        "[]".to_string()
    } else {
        input.variables_json.clone()
    };
    let tags_json = if input.tags_json.trim().is_empty() {
        "[]".to_string()
    } else {
        input.tags_json.clone()
    };
    let default_ref_role = normalize_ref_role(&input.default_ref_role);
    let aspect_ratio = if input.aspect_ratio.trim().is_empty() {
        "auto".to_string()
    } else {
        input.aspect_ratio.trim().to_string()
    };
    let is_favorite = input
        .is_favorite
        .unwrap_or_else(|| existing.as_ref().is_some_and(|e| e.is_favorite));
    let usage_count = existing.as_ref().map_or(0, |e| e.usage_count);
    let created_at = existing.as_ref().map_or(now, |e| e.created_at);

    db.with_conn(|conn| {
        conn.execute(
            "INSERT INTO inspiration_templates (
                id, title, image_path, thumb_path, sample_images_json, reference_images_json, original_prompt, template_prompt,
                variables_json, negative_prompt, category, tags_json, default_ref_role,
                aspect_ratio, source_url, source_author, notes, is_favorite, usage_count,
                created_at, updated_at
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?20, ?21)
             ON CONFLICT(id) DO UPDATE SET
                title = excluded.title,
                image_path = excluded.image_path,
                thumb_path = excluded.thumb_path,
                sample_images_json = excluded.sample_images_json,
                reference_images_json = excluded.reference_images_json,
                original_prompt = excluded.original_prompt,
                template_prompt = excluded.template_prompt,
                variables_json = excluded.variables_json,
                negative_prompt = excluded.negative_prompt,
                category = excluded.category,
                tags_json = excluded.tags_json,
                default_ref_role = excluded.default_ref_role,
                aspect_ratio = excluded.aspect_ratio,
                source_url = excluded.source_url,
                source_author = excluded.source_author,
                notes = excluded.notes,
                is_favorite = excluded.is_favorite,
                updated_at = excluded.updated_at",
            params![
                id,
                title,
                resolved_image_path,
                resolved_thumb_path,
                sample_images_json,
                reference_images_json,
                input.original_prompt,
                input.template_prompt,
                variables_json,
                input.negative_prompt,
                category,
                tags_json,
                default_ref_role,
                aspect_ratio,
                input.source_url.trim(),
                input.source_author.trim(),
                input.notes,
                i64::from(is_favorite),
                usage_count,
                created_at,
                now
            ],
        )?;
        Ok(())
    })?;

    get_inspiration_by_id(db, &id)
}

pub fn delete_inspiration(db: &Database, id: &str) -> AppResult<()> {
    db.with_conn(|conn| {
        conn.execute("DELETE FROM inspiration_templates WHERE id = ?1", params![id])?;
        Ok(())
    })
}

pub fn toggle_inspiration_favorite(db: &Database, id: &str) -> AppResult<bool> {
    db.with_conn(|conn| {
        let curr: Option<i64> = conn
            .query_row(
                "SELECT is_favorite FROM inspiration_templates WHERE id = ?1",
                params![id],
                |row| row.get(0),
            )
            .optional()?;
        let Some(curr_val) = curr else {
            return Err(AppError::NotFound(format!("灵感模板不存在: {id}")));
        };
        let next = if curr_val != 0 { 0 } else { 1 };
        conn.execute(
            "UPDATE inspiration_templates SET is_favorite = ?2 WHERE id = ?1",
            params![id, next],
        )?;
        Ok(next != 0)
    })
}

pub fn increment_inspiration_usage(db: &Database, id: &str) -> AppResult<i64> {
    db.with_conn(|conn| {
        conn.execute(
            "UPDATE inspiration_templates SET usage_count = usage_count + 1 WHERE id = ?1",
            params![id],
        )?;
        let count: i64 = conn
            .query_row(
                "SELECT usage_count FROM inspiration_templates WHERE id = ?1",
                params![id],
                |row| row.get(0),
            )
            .optional()?
            .ok_or_else(|| AppError::NotFound(format!("灵感模板不存在: {id}")))?;
        Ok(count)
    })
}
