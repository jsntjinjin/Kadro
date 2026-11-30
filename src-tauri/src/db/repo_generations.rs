use rusqlite::{params, OptionalExtension};

use crate::db::Database;
use crate::error::{AppError, AppResult};
use crate::models::{AssetRecord, GalleryItem, GalleryQuery, GenerationRecord};

pub fn insert_generation(db: &Database, rec: &GenerationRecord) -> AppResult<()> {
    db.with_conn(|conn| {
        conn.execute(
            "INSERT INTO generations (
                id, status, raw_prompt, refined_prompt, negative_prompt,
                recipe_blocks_json, identity_guard_enabled, prompt_turns_json,
                template_id, prompt_model_ref, image_provider_id, image_model_id,
                image_protocol, params_json, reference_images_json,
                error_message, duration_ms,
                series_id, series_title, series_page_index, series_page_title, series_page_id,
                source_generation_id, created_at
             ) VALUES (
                ?1, ?2, ?3, ?4, ?5,
                ?6, ?7, ?8,
                ?9, ?10, ?11, ?12,
                ?13, ?14, ?15,
                ?16, ?17,
                ?18, ?19, ?20, ?21, ?22,
                ?23, ?24
             )",
            params![
                rec.id,
                rec.status,
                rec.raw_prompt,
                rec.refined_prompt,
                rec.negative_prompt,
                rec.recipe_blocks_json,
                i64::from(rec.identity_guard_enabled),
                rec.prompt_turns_json,
                rec.template_id,
                rec.prompt_model_ref,
                rec.image_provider_id,
                rec.image_model_id,
                rec.image_protocol,
                rec.params_json,
                rec.reference_images_json,
                rec.error_message,
                rec.duration_ms,
                rec.series_id,
                rec.series_title,
                rec.series_page_index,
                rec.series_page_title,
                rec.series_page_id,
                rec.source_generation_id,
                rec.created_at
            ],
        )?;
        Ok(())
    })
}

pub fn update_generation_status(
    db: &Database,
    id: &str,
    status: &str,
    error_message: Option<&str>,
    duration_ms: Option<i64>,
) -> AppResult<()> {
    db.with_conn(|conn| {
        conn.execute(
            "UPDATE generations SET status = ?2, error_message = ?3, duration_ms = ?4 WHERE id = ?1",
            params![id, status, error_message, duration_ms],
        )?;
        Ok(())
    })
}

pub fn insert_asset(db: &Database, asset: &AssetRecord) -> AppResult<()> {
    db.with_conn(|conn| {
        conn.execute(
            "INSERT INTO assets (
                id, generation_id, asset_type, file_path, thumb_path,
                width, height, mime_type, file_size, is_favorite,
                tags_json, poster_doc_json, series_page_id, created_at
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14)",
            params![
                asset.id,
                asset.generation_id,
                asset.asset_type,
                asset.file_path,
                asset.thumb_path,
                asset.width,
                asset.height,
                asset.mime_type,
                asset.file_size,
                i64::from(asset.is_favorite),
                asset.tags_json,
                asset.poster_doc_json,
                asset.series_page_id,
                asset.created_at
            ],
        )?;
        Ok(())
    })
}

pub fn list_gallery(db: &Database, query: &GalleryQuery) -> AppResult<Vec<GalleryItem>> {
    let limit = query.limit.unwrap_or(500) as i64;
    let offset = query.offset.unwrap_or(0) as i64;
    let search_pattern = query
        .search
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| format!("%{s}%"));

    db.with_conn(|conn| {
        let mut sql = String::from(
            "SELECT
                a.id, a.generation_id, a.asset_type, a.file_path, a.thumb_path,
                a.width, a.height, a.mime_type, a.file_size, a.is_favorite,
                a.tags_json, a.poster_doc_json, a.created_at, a.series_page_id,
                g.id, g.status, g.raw_prompt, g.refined_prompt, g.negative_prompt,
                g.recipe_blocks_json, g.identity_guard_enabled, g.prompt_turns_json,
                g.template_id, g.prompt_model_ref, g.image_provider_id, g.image_model_id,
                g.image_protocol, g.params_json, g.reference_images_json,
                g.error_message, g.duration_ms, g.created_at,
                g.series_id, g.series_title, g.series_page_index, g.series_page_title, g.series_page_id,
                COALESCE(g.series_id, sp.series_id),
                COALESCE(sproj_g.title, sproj.title, g.series_title),
                COALESCE(sp.page_index, g.series_page_index),
                COALESCE(sp.title, g.series_page_title),
                g.source_generation_id
             FROM assets a
             INNER JOIN generations g ON a.generation_id = g.id
             LEFT JOIN series_pages sp ON sp.id = COALESCE(a.series_page_id, g.series_page_id)
             LEFT JOIN series_projects sproj ON sproj.id = sp.series_id
             LEFT JOIN series_projects sproj_g ON sproj_g.id = g.series_id
             WHERE 1 = 1",
        );

        let mut bind_values: Vec<Box<dyn rusqlite::ToSql>> = Vec::new();
        if query.favorites_only {
            sql.push_str(" AND a.is_favorite = 1");
        }
        if let Some(ref pat) = search_pattern {
            sql.push_str(
                " AND (g.raw_prompt LIKE ?1 OR g.refined_prompt LIKE ?1 OR g.image_model_id LIKE ?1 OR sproj.title LIKE ?1 OR sproj_g.title LIKE ?1 OR g.series_title LIKE ?1 OR sp.title LIKE ?1 OR g.series_page_title LIKE ?1)",
            );
            bind_values.push(Box::new(pat.clone()));
            sql.push_str(" ORDER BY a.created_at DESC LIMIT ?2 OFFSET ?3");
            bind_values.push(Box::new(limit));
            bind_values.push(Box::new(offset));
        } else {
            sql.push_str(" ORDER BY a.created_at DESC LIMIT ?1 OFFSET ?2");
            bind_values.push(Box::new(limit));
            bind_values.push(Box::new(offset));
        }

        let mut stmt = conn.prepare(&sql)?;
        let params_refs: Vec<&dyn rusqlite::ToSql> =
            bind_values.iter().map(|b| b.as_ref()).collect();
        let rows = stmt.query_map(params_refs.as_slice(), map_gallery_row)?;
        let mut list = Vec::new();
        for row in rows {
            list.push(row?);
        }
        Ok(list)
    })
}

pub fn get_gallery_item_by_asset(db: &Database, asset_id: &str) -> AppResult<GalleryItem> {
    db.with_conn(|conn| {
        conn.query_row(
            "SELECT
                a.id, a.generation_id, a.asset_type, a.file_path, a.thumb_path,
                a.width, a.height, a.mime_type, a.file_size, a.is_favorite,
                a.tags_json, a.poster_doc_json, a.created_at, a.series_page_id,
                g.id, g.status, g.raw_prompt, g.refined_prompt, g.negative_prompt,
                g.recipe_blocks_json, g.identity_guard_enabled, g.prompt_turns_json,
                g.template_id, g.prompt_model_ref, g.image_provider_id, g.image_model_id,
                g.image_protocol, g.params_json, g.reference_images_json,
                g.error_message, g.duration_ms, g.created_at,
                g.series_id, g.series_title, g.series_page_index, g.series_page_title, g.series_page_id,
                COALESCE(g.series_id, sp.series_id),
                COALESCE(sproj_g.title, sproj.title, g.series_title),
                COALESCE(sp.page_index, g.series_page_index),
                COALESCE(sp.title, g.series_page_title),
                g.source_generation_id
             FROM assets a
             INNER JOIN generations g ON a.generation_id = g.id
             LEFT JOIN series_pages sp ON sp.id = COALESCE(a.series_page_id, g.series_page_id)
             LEFT JOIN series_projects sproj ON sproj.id = sp.series_id
             LEFT JOIN series_projects sproj_g ON sproj_g.id = g.series_id
             WHERE a.id = ?1",
            params![asset_id],
            map_gallery_row,
        )
        .optional()?
        .ok_or_else(|| AppError::NotFound(format!("作品资产不存在: {asset_id}")))
    })
}

pub fn get_generation_by_id(db: &Database, generation_id: &str) -> AppResult<GenerationRecord> {
    db.with_conn(|conn| {
        conn.query_row(
            "SELECT
                id, status, raw_prompt, refined_prompt, negative_prompt,
                recipe_blocks_json, identity_guard_enabled, prompt_turns_json,
                template_id, prompt_model_ref, image_provider_id, image_model_id,
                image_protocol, params_json, reference_images_json,
                error_message, duration_ms,
                series_id, series_title, series_page_index, series_page_title, series_page_id,
                created_at, source_generation_id
             FROM generations WHERE id = ?1",
            params![generation_id],
            |row| {
                Ok(GenerationRecord {
                    id: row.get(0)?,
                    status: row.get(1)?,
                    raw_prompt: row.get(2)?,
                    refined_prompt: row.get(3)?,
                    negative_prompt: row.get(4)?,
                    recipe_blocks_json: row.get(5)?,
                    identity_guard_enabled: row.get::<_, i64>(6)? != 0,
                    prompt_turns_json: row.get(7)?,
                    template_id: row.get(8)?,
                    prompt_model_ref: row.get(9)?,
                    image_provider_id: row.get(10)?,
                    image_model_id: row.get(11)?,
                    image_protocol: row.get(12)?,
                    params_json: row.get(13)?,
                    reference_images_json: row.get(14)?,
                    error_message: row.get(15)?,
                    duration_ms: row.get(16)?,
                    series_id: row.get(17)?,
                    series_title: row.get(18)?,
                    series_page_index: row.get(19)?,
                    series_page_title: row.get(20)?,
                    series_page_id: row.get(21)?,
                    created_at: row.get(22)?,
                    source_generation_id: row.get(23)?,
                })
            },
        )
        .optional()?
        .ok_or_else(|| AppError::NotFound(format!("生成记录不存在: {generation_id}")))
    })
}

pub fn toggle_asset_favorite(db: &Database, asset_id: &str) -> AppResult<bool> {
    db.with_conn(|conn| {
        conn.execute(
            "UPDATE assets SET is_favorite = CASE WHEN is_favorite = 1 THEN 0 ELSE 1 END WHERE id = ?1",
            params![asset_id],
        )?;
        let fav: Option<i64> = conn
            .query_row(
                "SELECT is_favorite FROM assets WHERE id = ?1",
                params![asset_id],
                |row| row.get(0),
            )
            .optional()?;
        Ok(fav.unwrap_or(0) != 0)
    })
}

pub fn list_ungenerated_generations(
    db: &Database,
    search: Option<&str>,
    limit: u32,
) -> AppResult<Vec<GenerationRecord>> {
    let limit_i64 = limit as i64;
    let search_pattern = search
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| format!("%{s}%"));

    db.with_conn(|conn| {
        let mut sql = String::from(
            "SELECT
                g.id, g.status, g.raw_prompt, g.refined_prompt, g.negative_prompt,
                g.recipe_blocks_json, g.identity_guard_enabled, g.prompt_turns_json,
                g.template_id, g.prompt_model_ref, g.image_provider_id, g.image_model_id,
                g.image_protocol, g.params_json, g.reference_images_json,
                g.error_message, g.duration_ms,
                g.series_id, g.series_title, g.series_page_index, g.series_page_title, g.series_page_id,
                g.created_at, g.source_generation_id
             FROM generations g
             WHERE g.series_id IS NULL
               AND g.series_page_id IS NULL
               AND g.status != 'succeeded'
               AND NOT EXISTS (SELECT 1 FROM assets a WHERE a.generation_id = g.id)",
        );

        let mut bind_values: Vec<Box<dyn rusqlite::ToSql>> = Vec::new();
        if let Some(ref pat) = search_pattern {
            sql.push_str(
                " AND (g.raw_prompt LIKE ?1 OR g.refined_prompt LIKE ?1 OR g.image_model_id LIKE ?1)",
            );
            bind_values.push(Box::new(pat.clone()));
            sql.push_str(" ORDER BY g.created_at DESC LIMIT ?2");
            bind_values.push(Box::new(limit_i64));
        } else {
            sql.push_str(" ORDER BY g.created_at DESC LIMIT ?1");
            bind_values.push(Box::new(limit_i64));
        }

        let mut stmt = conn.prepare(&sql)?;
        let params_refs: Vec<&dyn rusqlite::ToSql> =
            bind_values.iter().map(|b| b.as_ref()).collect();
        let rows = stmt.query_map(params_refs.as_slice(), |row| {
            Ok(GenerationRecord {
                id: row.get(0)?,
                status: row.get(1)?,
                raw_prompt: row.get(2)?,
                refined_prompt: row.get(3)?,
                negative_prompt: row.get(4)?,
                recipe_blocks_json: row.get(5)?,
                identity_guard_enabled: row.get::<_, i64>(6)? != 0,
                prompt_turns_json: row.get(7)?,
                template_id: row.get(8)?,
                prompt_model_ref: row.get(9)?,
                image_provider_id: row.get(10)?,
                image_model_id: row.get(11)?,
                image_protocol: row.get(12)?,
                params_json: row.get(13)?,
                reference_images_json: row.get(14)?,
                error_message: row.get(15)?,
                duration_ms: row.get(16)?,
                series_id: row.get(17)?,
                series_title: row.get(18)?,
                series_page_index: row.get(19)?,
                series_page_title: row.get(20)?,
                series_page_id: row.get(21)?,
                created_at: row.get(22)?,
                source_generation_id: row.get(23)?,
            })
        })?;
        let mut list = Vec::new();
        for row in rows {
            list.push(row?);
        }
        Ok(list)
    })
}

pub fn reset_generation_for_rerun(
    db: &Database,
    generation_id: &str,
    provider_id: &str,
    model_id: &str,
    protocol: &str,
    refs_json: &str,
) -> AppResult<()> {
    let now = chrono::Utc::now().timestamp_millis();
    db.with_conn(|conn| {
        conn.execute(
            "UPDATE generations
             SET status = 'running',
                 error_message = NULL,
                 duration_ms = NULL,
                 image_provider_id = ?2,
                 image_model_id = ?3,
                 image_protocol = ?4,
                 reference_images_json = ?5,
                 created_at = ?6
             WHERE id = ?1",
            params![generation_id, provider_id, model_id, protocol, refs_json, now],
        )?;
        Ok(())
    })
}

pub fn delete_generation(db: &Database, generation_id: &str) -> AppResult<Vec<(String, String)>> {
    db.with_conn_mut(|conn| {
        let tx = conn.transaction()?;
        let parent_source_id: Option<String> = tx
            .query_row(
                "SELECT source_generation_id FROM generations WHERE id = ?1",
                params![generation_id],
                |r| r.get(0),
            )
            .optional()?
            .flatten()
            .filter(|s: &String| !s.trim().is_empty() && s != generation_id);

        let mut files = Vec::new();
        {
            let mut stmt =
                tx.prepare("SELECT file_path, thumb_path FROM assets WHERE generation_id = ?1")?;
            let rows = stmt.query_map(params![generation_id], |r| {
                Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?))
            })?;
            for r in rows {
                files.push(r?);
            }
        }
        if let Some(ref ancestor_id) = parent_source_id {
            tx.execute(
                "UPDATE generations SET source_generation_id = ?1 WHERE source_generation_id = ?2",
                params![ancestor_id, generation_id],
            )?;
        }
        let changed = tx.execute("DELETE FROM generations WHERE id = ?1", params![generation_id])?;
        if changed == 0 {
            return Err(AppError::NotFound(format!("生成配方不存在: {generation_id}")));
        }
        tx.commit()?;
        Ok(files)
    })
}

pub fn delete_asset(db: &Database, asset_id: &str) -> AppResult<(String, String)> {
    let now = chrono::Utc::now().timestamp_millis();
    db.with_conn_mut(|conn| {
        let tx = conn.transaction()?;
        let row: Option<(
            String,
            String,
            String,
            Option<String>,
            Option<String>,
            Option<String>,
        )> = tx
            .query_row(
                "SELECT a.file_path, a.thumb_path, a.generation_id, a.series_page_id,
                        g.series_id, g.series_page_id
                 FROM assets a
                 LEFT JOIN generations g ON a.generation_id = g.id
                 WHERE a.id = ?1",
                params![asset_id],
                |row| {
                    Ok((
                        row.get(0)?,
                        row.get(1)?,
                        row.get(2)?,
                        row.get(3)?,
                        row.get(4)?,
                        row.get(5)?,
                    ))
                },
            )
            .optional()?;
        let (file_path, thumb_path, generation_id, a_page_id, g_series_id, g_page_id) =
            row.ok_or_else(|| AppError::NotFound(format!("作品不存在: {asset_id}")))?;

        let mut page_ids = Vec::new();
        {
            let mut stmt =
                tx.prepare("SELECT id FROM series_pages WHERE asset_id = ?1")?;
            let rows = stmt.query_map(params![asset_id], |r| r.get::<_, String>(0))?;
            for r in rows {
                page_ids.push(r?);
            }
        }

        tx.execute("DELETE FROM assets WHERE id = ?1", params![asset_id])?;

        for pid in page_ids {
            let fallback: Option<(String, String, String, String)> = tx
                .query_row(
                    "SELECT id, generation_id, file_path, thumb_path
                     FROM assets
                     WHERE series_page_id = ?1
                     ORDER BY created_at DESC
                     LIMIT 1",
                    params![pid],
                    |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
                )
                .optional()?;
            match fallback {
                Some((aid, gid, fp, tp)) => {
                    tx.execute(
                        "UPDATE series_pages
                         SET asset_id = ?2, generation_id = ?3, file_path = ?4, thumb_path = ?5,
                             status = 'succeeded', error_message = NULL, updated_at = ?6
                         WHERE id = ?1",
                        params![pid, aid, gid, fp, tp, now],
                    )?;
                }
                None => {
                    tx.execute(
                        "UPDATE series_pages
                         SET asset_id = NULL, generation_id = NULL, file_path = NULL, thumb_path = NULL,
                             status = 'pending', error_message = NULL, updated_at = ?2
                         WHERE id = ?1",
                        params![pid, now],
                    )?;
                }
            }
        }

        if a_page_id.as_deref().unwrap_or("").is_empty()
            && g_series_id.as_deref().unwrap_or("").is_empty()
            && g_page_id.as_deref().unwrap_or("").is_empty()
        {
            let remaining: i64 = tx.query_row(
                "SELECT COUNT(*) FROM assets WHERE generation_id = ?1",
                params![generation_id],
                |r| r.get(0),
            )?;
            if remaining == 0 {
                tx.execute(
                    "DELETE FROM generations WHERE id = ?1",
                    params![generation_id],
                )?;
            }
        }

        tx.commit()?;
        Ok((file_path, thumb_path))
    })
}

fn map_gallery_row(row: &rusqlite::Row<'_>) -> rusqlite::Result<GalleryItem> {
    let asset = AssetRecord {
        id: row.get(0)?,
        generation_id: row.get(1)?,
        asset_type: row.get(2)?,
        file_path: row.get(3)?,
        thumb_path: row.get(4)?,
        width: row.get(5)?,
        height: row.get(6)?,
        mime_type: row.get(7)?,
        file_size: row.get(8)?,
        is_favorite: row.get::<_, i64>(9)? != 0,
        tags_json: row.get(10)?,
        poster_doc_json: row.get(11)?,
        created_at: row.get(12)?,
        series_page_id: row.get(13)?,
    };
    let generation = GenerationRecord {
        id: row.get(14)?,
        status: row.get(15)?,
        raw_prompt: row.get(16)?,
        refined_prompt: row.get(17)?,
        negative_prompt: row.get(18)?,
        recipe_blocks_json: row.get(19)?,
        identity_guard_enabled: row.get::<_, i64>(20)? != 0,
        prompt_turns_json: row.get(21)?,
        template_id: row.get(22)?,
        prompt_model_ref: row.get(23)?,
        image_provider_id: row.get(24)?,
        image_model_id: row.get(25)?,
        image_protocol: row.get(26)?,
        params_json: row.get(27)?,
        reference_images_json: row.get(28)?,
        error_message: row.get(29)?,
        duration_ms: row.get(30)?,
        created_at: row.get(31)?,
        series_id: row.get(32)?,
        series_title: row.get(33)?,
        series_page_index: row.get(34)?,
        series_page_title: row.get(35)?,
        series_page_id: row.get(36)?,
        source_generation_id: row.get(41)?,
    };
    Ok(GalleryItem {
        asset,
        generation,
        series_id: row.get(37)?,
        series_title: row.get(38)?,
        series_page_index: row.get(39)?,
        series_page_title: row.get(40)?,
    })
}
