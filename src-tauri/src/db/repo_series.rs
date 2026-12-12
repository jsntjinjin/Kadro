
use chrono::Utc;
use rusqlite::{params, Connection, OptionalExtension};
use uuid::Uuid;

use crate::db::Database;
use crate::error::{AppError, AppResult};
use crate::models::{
    SeriesDeleteSummary, SeriesPage, SeriesPageAsset, SeriesPageDeleteSummary, SeriesPageInput,
    SeriesProject, SeriesProjectInput, SeriesWithPages,
};

pub fn list_series(db: &Database) -> AppResult<Vec<SeriesProject>> {
    db.with_conn(|conn| {
        let mut stmt = conn.prepare(
            "SELECT id, title, topic, series_type, target_count, target_lang, style_bible,
                    recipe_blocks_json, global_refs_json, identity_guard_enabled,
                    prompt_model_id, image_model_id, params_json, concurrency, status,
                    created_at, updated_at,
                    (SELECT COUNT(*) FROM series_pages WHERE series_id = series_projects.id)
             FROM series_projects
             ORDER BY created_at DESC",
        )?;
        let rows = stmt.query_map([], map_series_project_row)?;
        let mut out = Vec::new();
        for row in rows {
            out.push(row?);
        }
        Ok(out)
    })
}

pub fn get_series_by_id(db: &Database, id: &str) -> AppResult<SeriesProject> {
    db.with_conn(|conn| {
        conn.query_row(
            "SELECT id, title, topic, series_type, target_count, target_lang, style_bible,
                    recipe_blocks_json, global_refs_json, identity_guard_enabled,
                    prompt_model_id, image_model_id, params_json, concurrency, status,
                    created_at, updated_at,
                    (SELECT COUNT(*) FROM series_pages WHERE series_id = series_projects.id)
             FROM series_projects WHERE id = ?1",
            params![id],
            map_series_project_row,
        )
        .optional()?
        .ok_or_else(|| AppError::NotFound(format!("套图项目不存在: {id}")))
    })
}

fn load_page_history_assets(
    conn: &Connection,
    page_id: &str,
    current_asset_id: Option<&str>,
) -> AppResult<Vec<SeriesPageAsset>> {
    let mut stmt = conn.prepare_cached(
        "SELECT id, generation_id, file_path, thumb_path, width, height, is_favorite, created_at
         FROM assets
         WHERE series_page_id = ?1 OR id = ?2
         ORDER BY created_at DESC, id DESC",
    )?;
    let rows = stmt.query_map(params![page_id, current_asset_id], |r| {
        Ok(SeriesPageAsset {
            asset_id: r.get(0)?,
            generation_id: r.get(1)?,
            file_path: r.get(2)?,
            thumb_path: r.get(3)?,
            width: r.get(4)?,
            height: r.get(5)?,
            is_favorite: r.get::<_, i64>(6)? != 0,
            created_at: r.get(7)?,
        })
    })?;

    Ok(rows.collect::<rusqlite::Result<_>>()?)
}

fn load_pages_for_series_conn(conn: &Connection, series_id: &str) -> AppResult<Vec<SeriesPage>> {
    let mut stmt = conn.prepare_cached(
        "SELECT id, series_id, page_index, page_role, title, copy_text, layout_hint,
                prompt, negative_prompt, page_refs_json, status, generation_id,
                asset_id, file_path, thumb_path, error_message, created_at, updated_at
         FROM series_pages
         WHERE series_id = ?1
         ORDER BY page_index ASC, created_at ASC",
    )?;
    let rows = stmt.query_map(params![series_id], map_series_page_row)?;
    let mut list = Vec::new();
    for row in rows {
        let mut page = row?;
        page.history_assets =
            load_page_history_assets(conn, &page.id, page.asset_id.as_deref())?;
        list.push(page);
    }
    Ok(list)
}

pub fn get_series_with_pages(db: &Database, id: &str) -> AppResult<SeriesWithPages> {
    let project = get_series_by_id(db, id)?;
    let pages = db.with_conn(|conn| load_pages_for_series_conn(conn, id))?;
    Ok(SeriesWithPages { project, pages })
}

pub fn list_all_series_with_pages(db: &Database) -> AppResult<Vec<SeriesWithPages>> {
    let projects = list_series(db)?;
    db.with_conn(|conn| {
        let mut out = Vec::new();
        for project in projects {
            let pages = load_pages_for_series_conn(conn, &project.id)?;
            if !pages.is_empty() {
                out.push(SeriesWithPages { project, pages });
            }
        }
        Ok(out)
    })
}

pub fn save_series(db: &Database, input: SeriesProjectInput) -> AppResult<SeriesProject> {
    let now = Utc::now().timestamp_millis();
    let is_new = input.id.as_deref().is_none_or(|s| s.trim().is_empty());
    let id = input
        .id
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| Uuid::new_v4().to_string());
    let title = if input.title.trim().is_empty() {
        "未命名套图".to_string()
    } else {
        input.title.trim().to_string()
    };
    let count = input.target_count.clamp(1, 24);
    let concurrency = input.concurrency.clamp(1, 4);

    db.with_conn(|conn| {
        if is_new {
            conn.execute(
                "INSERT INTO series_projects (
                    id, title, topic, series_type, target_count, target_lang, style_bible,
                    recipe_blocks_json, global_refs_json, identity_guard_enabled,
                    prompt_model_id, image_model_id, params_json, concurrency, status,
                    created_at, updated_at
                 ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, 'draft', ?15, ?16)",
                params![
                    id,
                    title,
                    input.topic,
                    input.series_type,
                    count,
                    input.target_lang,
                    input.style_bible,
                    input.recipe_blocks_json,
                    input.global_refs_json,
                    i64::from(input.identity_guard_enabled),
                    input.prompt_model_id,
                    input.image_model_id,
                    input.params_json,
                    concurrency,
                    now,
                    now
                ],
            )?;
        } else {
            conn.execute(
                "UPDATE series_projects SET
                    title = ?2, topic = ?3, series_type = ?4, target_count = ?5,
                    target_lang = ?6, style_bible = ?7, recipe_blocks_json = ?8,
                    global_refs_json = ?9, identity_guard_enabled = ?10,
                    prompt_model_id = ?11, image_model_id = ?12, params_json = ?13,
                    concurrency = ?14, updated_at = ?15
                 WHERE id = ?1",
                params![
                    id,
                    title,
                    input.topic,
                    input.series_type,
                    count,
                    input.target_lang,
                    input.style_bible,
                    input.recipe_blocks_json,
                    input.global_refs_json,
                    i64::from(input.identity_guard_enabled),
                    input.prompt_model_id,
                    input.image_model_id,
                    input.params_json,
                    concurrency,
                    now
                ],
            )?;
        }
        Ok(())
    })?;

    get_series_by_id(db, &id)
}

#[allow(clippy::too_many_arguments)]
pub fn update_series_plan_fields(
    db: &Database,
    series_id: &str,
    title: &str,
    topic: &str,
    series_type: &str,
    target_count: i64,
    target_lang: &str,
    style_bible: &str,
    prompt_model_id: &str,
) -> AppResult<()> {
    let now = Utc::now().timestamp_millis();
    db.with_conn(|conn| {
        conn.execute(
            "UPDATE series_projects SET
                title = ?2, topic = ?3, series_type = ?4, target_count = ?5,
                target_lang = ?6, style_bible = ?7, prompt_model_id = ?8,
                status = 'draft', updated_at = ?9
             WHERE id = ?1",
            params![
                series_id,
                title,
                topic,
                series_type,
                target_count,
                target_lang,
                style_bible,
                prompt_model_id,
                now
            ],
        )?;
        Ok(())
    })
}

pub fn update_series_status(db: &Database, series_id: &str, status: &str) -> AppResult<()> {
    let now = Utc::now().timestamp_millis();
    db.with_conn(|conn| {
        conn.execute(
            "UPDATE series_projects SET status = ?2, updated_at = ?3 WHERE id = ?1",
            params![series_id, status, now],
        )?;
        Ok(())
    })
}

pub fn get_series_delete_summary(
    db: &Database,
    series_id: &str,
) -> AppResult<SeriesDeleteSummary> {
    let project = get_series_by_id(db, series_id)?;
    db.with_conn(|conn| {
        let page_count: i64 = conn.query_row(
            "SELECT COUNT(*) FROM series_pages WHERE series_id = ?1",
            params![series_id],
            |row| row.get(0),
        )?;

        let mut stmt = conn.prepare(
            "SELECT DISTINCT a.id, a.thumb_path, a.created_at
             FROM assets a
             LEFT JOIN generations g ON a.generation_id = g.id
             WHERE a.series_page_id IN (SELECT id FROM series_pages WHERE series_id = ?1)
                OR a.id IN (SELECT asset_id FROM series_pages WHERE series_id = ?1 AND asset_id IS NOT NULL)
                OR g.series_id = ?1
                OR g.series_page_id IN (SELECT id FROM series_pages WHERE series_id = ?1)
             ORDER BY a.created_at DESC",
        )?;
        let rows = stmt.query_map(params![series_id], |row| {
            Ok((
                row.get::<_, String>(0)?,
                row.get::<_, String>(1)?,
                row.get::<_, i64>(2)?,
            ))
        })?;
        let mut assets = Vec::new();
        for row in rows {
            assets.push(row?);
        }

        let asset_count = assets.len();
        let sample_thumbs = assets
            .into_iter()
            .filter(|(_, tp, _)| !tp.is_empty())
            .take(4)
            .map(|(_, tp, _)| tp)
            .collect();

        Ok(SeriesDeleteSummary {
            series_id: project.id,
            title: project.title,
            page_count: page_count.max(0) as usize,
            asset_count,
            sample_thumbs,
        })
    })
}

pub fn delete_series(db: &Database, id: &str) -> AppResult<Vec<(String, String)>> {
    db.with_conn_mut(|conn| {
        let tx = conn.transaction()?;

        let mut asset_rows = Vec::new();
        {
            let mut stmt = tx.prepare(
                "SELECT DISTINCT a.id, a.file_path, a.thumb_path
                 FROM assets a
                 LEFT JOIN generations g ON a.generation_id = g.id
                 WHERE a.series_page_id IN (SELECT id FROM series_pages WHERE series_id = ?1)
                    OR a.id IN (SELECT asset_id FROM series_pages WHERE series_id = ?1 AND asset_id IS NOT NULL)
                    OR g.series_id = ?1
                    OR g.series_page_id IN (SELECT id FROM series_pages WHERE series_id = ?1)",
            )?;
            let rows = stmt.query_map(params![id], |row| {
                Ok((
                    row.get::<_, String>(0)?,
                    row.get::<_, String>(1)?,
                    row.get::<_, String>(2)?,
                ))
            })?;
            for row in rows {
                asset_rows.push(row?);
            }
        }

        let mut gen_ids = Vec::new();
        {
            let mut stmt = tx.prepare(
                "SELECT DISTINCT id FROM generations
                 WHERE series_id = ?1
                    OR series_page_id IN (SELECT id FROM series_pages WHERE series_id = ?1)
                    OR id IN (SELECT generation_id FROM series_pages WHERE series_id = ?1 AND generation_id IS NOT NULL)",
            )?;
            let rows = stmt.query_map(params![id], |row| row.get::<_, String>(0))?;
            for row in rows {
                gen_ids.push(row?);
            }
        }

        let mut deleted_files = Vec::with_capacity(asset_rows.len());
        for (asset_id, file_path, thumb_path) in asset_rows {
            tx.execute("DELETE FROM assets WHERE id = ?1", params![asset_id])?;
            deleted_files.push((file_path, thumb_path));
        }

        for gen_id in gen_ids {
            tx.execute("DELETE FROM generations WHERE id = ?1", params![gen_id])?;
        }

        tx.execute("DELETE FROM series_projects WHERE id = ?1", params![id])?;
        tx.commit()?;
        Ok(deleted_files)
    })
}

pub fn replace_series_pages(
    db: &Database,
    series_id: &str,
    pages: &[SeriesPage],
) -> AppResult<Vec<SeriesPage>> {
    db.with_conn_mut(|conn| {
        let tx = conn.transaction()?;
        tx.execute(
            "DELETE FROM series_pages WHERE series_id = ?1",
            params![series_id],
        )?;
        {
            let mut stmt = tx.prepare(
                "INSERT INTO series_pages (
                    id, series_id, page_index, page_role, title, copy_text, layout_hint,
                    prompt, negative_prompt, page_refs_json, status, generation_id,
                    asset_id, file_path, thumb_path, error_message, created_at, updated_at
                 ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18)",
            )?;
            for p in pages {
                stmt.execute(params![
                    p.id,
                    series_id,
                    p.page_index,
                    p.page_role,
                    p.title,
                    p.copy_text,
                    p.layout_hint,
                    p.prompt,
                    p.negative_prompt,
                    p.page_refs_json,
                    p.status,
                    p.generation_id,
                    p.asset_id,
                    p.file_path,
                    p.thumb_path,
                    p.error_message,
                    p.created_at,
                    p.updated_at
                ])?;
            }
        }
        tx.commit()?;
        Ok(())
    })?;
    Ok(get_series_with_pages(db, series_id)?.pages)
}

pub fn save_series_page(db: &Database, input: SeriesPageInput) -> AppResult<SeriesPage> {
    let now = Utc::now().timestamp_millis();
    let is_new = input.id.as_deref().is_none_or(|s| s.trim().is_empty());
    let id = input
        .id
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| Uuid::new_v4().to_string());

    db.with_conn(|conn| {
        if is_new {
            conn.execute(
                "INSERT INTO series_pages (
                    id, series_id, page_index, page_role, title, copy_text, layout_hint,
                    prompt, negative_prompt, page_refs_json, status, created_at, updated_at
                 ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, 'pending', ?11, ?12)",
                params![
                    id,
                    input.series_id,
                    input.page_index,
                    input.page_role,
                    input.title,
                    input.copy_text,
                    input.layout_hint,
                    input.prompt,
                    input.negative_prompt,
                    input.page_refs_json,
                    now,
                    now
                ],
            )?;
        } else {
            let changed = conn.execute(
                "UPDATE series_pages SET
                    page_role = ?3, title = ?4, copy_text = ?5,
                    layout_hint = ?6, prompt = ?7, negative_prompt = ?8,
                    page_refs_json = ?9, updated_at = ?10
                 WHERE id = ?1 AND series_id = ?2",
                params![
                    id,
                    input.series_id,
                    input.page_role,
                    input.title,
                    input.copy_text,
                    input.layout_hint,
                    input.prompt,
                    input.negative_prompt,
                    input.page_refs_json,
                    now
                ],
            )?;
            if changed == 0 {
                return Err(AppError::NotFound(format!("页面不存在: {id}")));
            }
        }
        Ok(())
    })?;

    get_series_page_by_id(db, &id)
}

pub fn get_series_page_by_id(db: &Database, page_id: &str) -> AppResult<SeriesPage> {
    db.with_conn(|conn| {
        let mut page = conn
            .query_row(
                "SELECT id, series_id, page_index, page_role, title, copy_text, layout_hint,
                        prompt, negative_prompt, page_refs_json, status, generation_id,
                        asset_id, file_path, thumb_path, error_message, created_at, updated_at
                 FROM series_pages WHERE id = ?1",
                params![page_id],
                map_series_page_row,
            )
            .optional()?
            .ok_or_else(|| AppError::NotFound(format!("页面不存在: {page_id}")))?;
        page.history_assets =
            load_page_history_assets(conn, &page.id, page.asset_id.as_deref())?;
        Ok(page)
    })
}

pub fn set_series_page_active_asset(
    db: &Database,
    page_id: &str,
    asset_id: &str,
) -> AppResult<SeriesPage> {
    let now = Utc::now().timestamp_millis();
    db.with_conn(|conn| {
        let found: Option<(String, String, String)> = conn
            .query_row(
                "SELECT a.generation_id, a.file_path, a.thumb_path FROM assets a
                 JOIN series_pages sp ON sp.id = ?2
                 WHERE a.id = ?1 AND (a.series_page_id = sp.id
                    OR (a.series_page_id IS NULL AND a.id = sp.asset_id))",
                params![asset_id, page_id],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
            )
            .optional()?;
        let (gen_id, file_path, thumb_path) =
            found.ok_or_else(|| AppError::NotFound(format!("目标图片资产不存在: {asset_id}")))?;

        conn.execute(
            "UPDATE series_pages
             SET asset_id = ?2, generation_id = ?3, file_path = ?4, thumb_path = ?5,
                 status = 'succeeded', error_message = NULL, updated_at = ?6
             WHERE id = ?1",
            params![page_id, asset_id, gen_id, file_path, thumb_path, now],
        )?;
        Ok(())
    })?;
    get_series_page_by_id(db, page_id)
}

pub fn get_series_page_delete_summary(
    db: &Database,
    page_id: &str,
) -> AppResult<SeriesPageDeleteSummary> {
    let page = get_series_page_by_id(db, page_id)?;
    db.with_conn(|conn| {
        let mut stmt = conn.prepare(
            "SELECT DISTINCT a.id, a.thumb_path, a.created_at
             FROM assets a
             LEFT JOIN generations g ON a.generation_id = g.id
             WHERE a.series_page_id = ?1
                OR a.id IN (SELECT asset_id FROM series_pages WHERE id = ?1 AND asset_id IS NOT NULL)
                OR g.series_page_id = ?1
             ORDER BY a.created_at DESC",
        )?;
        let rows = stmt.query_map(params![page_id], |row| {
            Ok((
                row.get::<_, String>(0)?,
                row.get::<_, String>(1)?,
                row.get::<_, i64>(2)?,
            ))
        })?;
        let mut assets = Vec::new();
        for row in rows {
            assets.push(row?);
        }

        let asset_count = assets.len();
        let sample_thumbs = assets
            .into_iter()
            .filter(|(_, tp, _)| !tp.is_empty())
            .take(4)
            .map(|(_, tp, _)| tp)
            .collect();

        Ok(SeriesPageDeleteSummary {
            page_id: page.id,
            series_id: page.series_id,
            page_index: page.page_index,
            title: page.title,
            asset_count,
            sample_thumbs,
        })
    })
}

pub fn delete_series_page(db: &Database, page_id: &str) -> AppResult<Vec<(String, String)>> {
    db.with_conn_mut(|conn| {
        let tx = conn.transaction()?;
        let series_id: String = tx.query_row(
            "SELECT series_id FROM series_pages WHERE id = ?1", [page_id], |row| row.get(0),
        ).optional()?.ok_or_else(|| AppError::NotFound(format!("页面不存在: {page_id}")))?;

        let mut asset_rows = Vec::new();
        {
            let mut stmt = tx.prepare(
                "SELECT DISTINCT a.id, a.file_path, a.thumb_path
                 FROM assets a
                 LEFT JOIN generations g ON a.generation_id = g.id
                 WHERE a.series_page_id = ?1
                    OR a.id IN (SELECT asset_id FROM series_pages WHERE id = ?1 AND asset_id IS NOT NULL)
                    OR g.series_page_id = ?1",
            )?;
            let rows = stmt.query_map(params![page_id], |row| {
                Ok((
                    row.get::<_, String>(0)?,
                    row.get::<_, String>(1)?,
                    row.get::<_, String>(2)?,
                ))
            })?;
            for row in rows {
                asset_rows.push(row?);
            }
        }

        let mut gen_ids = Vec::new();
        {
            let mut stmt = tx.prepare(
                "SELECT DISTINCT id FROM generations
                 WHERE series_page_id = ?1
                    OR id IN (SELECT generation_id FROM series_pages WHERE id = ?1 AND generation_id IS NOT NULL)",
            )?;
            let rows = stmt.query_map(params![page_id], |row| row.get::<_, String>(0))?;
            for row in rows {
                gen_ids.push(row?);
            }
        }

        let mut deleted_files = Vec::with_capacity(asset_rows.len());
        for (asset_id, file_path, thumb_path) in asset_rows {
            tx.execute("DELETE FROM assets WHERE id = ?1", params![asset_id])?;
            deleted_files.push((file_path, thumb_path));
        }

        for gen_id in gen_ids {
            tx.execute("DELETE FROM generations WHERE id = ?1", params![gen_id])?;
        }

        tx.execute("DELETE FROM series_pages WHERE id = ?1", params![page_id])?;
        tx.execute(
            "WITH ordered AS (
                SELECT id, row_number() OVER (ORDER BY page_index, created_at, id) - 1 AS pos
                FROM series_pages WHERE series_id = ?1
             ) UPDATE series_pages SET page_index = ordered.pos, updated_at = ?2
               FROM ordered WHERE series_pages.id = ordered.id AND page_index != ordered.pos",
            params![series_id, Utc::now().timestamp_millis()],
        )?;
        tx.commit()?;
        Ok(deleted_files)
    })
}

pub fn reorder_series_pages(
    db: &Database,
    series_id: &str,
    ordered_page_ids: &[String],
) -> AppResult<Vec<SeriesPage>> {
    let now = Utc::now().timestamp_millis();
    db.with_conn_mut(|conn| {
        let tx = conn.transaction()?;
        let count: usize = tx.query_row(
            "SELECT COUNT(*) FROM series_pages WHERE series_id = ?1", [series_id], |row| row.get(0),
        )?;
        let invalid_order = || AppError::Validation("套图页面列表已变化，请刷新后重试".into());
        let mut seen = std::collections::HashSet::new();
        if count != ordered_page_ids.len() {
            return Err(invalid_order());
        }
        for (idx, page_id) in ordered_page_ids.iter().enumerate() {
            if !seen.insert(page_id) || tx.execute(
                "UPDATE series_pages SET page_index = ?1, updated_at = ?2 WHERE id = ?3 AND series_id = ?4",
                params![idx as i64, now, page_id, series_id],
            )? != 1 {
                return Err(invalid_order());
            }
        }
        tx.commit()?;
        Ok(())
    })?;
    Ok(get_series_with_pages(db, series_id)?.pages)
}

#[allow(clippy::too_many_arguments)]
pub fn update_series_page_state(
    db: &Database,
    page_id: &str,
    status: &str,
    generation_id: Option<&str>,
    asset_id: Option<&str>,
    file_path: Option<&str>,
    thumb_path: Option<&str>,
    error_message: Option<&str>,
) -> AppResult<()> {
    let now = Utc::now().timestamp_millis();
    db.with_conn(|conn| {
        conn.execute(
            "UPDATE series_pages SET
                status = ?2,
                generation_id = COALESCE(?3, generation_id),
                asset_id = COALESCE(?4, asset_id),
                file_path = COALESCE(?5, file_path),
                thumb_path = COALESCE(?6, thumb_path),
                error_message = ?7,
                updated_at = ?8
             WHERE id = ?1",
            params![
                page_id,
                status,
                generation_id,
                asset_id,
                file_path,
                thumb_path,
                error_message,
                now
            ],
        )?;
        Ok(())
    })
}

fn map_series_project_row(row: &rusqlite::Row<'_>) -> rusqlite::Result<SeriesProject> {
    Ok(SeriesProject {
        id: row.get(0)?,
        title: row.get(1)?,
        topic: row.get(2)?,
        series_type: row.get(3)?,
        target_count: row.get(4)?,
        target_lang: row.get(5)?,
        style_bible: row.get(6)?,
        recipe_blocks_json: row.get(7)?,
        global_refs_json: row.get(8)?,
        identity_guard_enabled: row.get::<_, i64>(9)? != 0,
        prompt_model_id: row.get(10)?,
        image_model_id: row.get(11)?,
        params_json: row.get(12)?,
        concurrency: row.get(13)?,
        status: row.get(14)?,
        created_at: row.get(15)?,
        updated_at: row.get(16)?,
        page_count: row.get(17)?,
    })
}

fn map_series_page_row(row: &rusqlite::Row<'_>) -> rusqlite::Result<SeriesPage> {
    Ok(SeriesPage {
        id: row.get(0)?,
        series_id: row.get(1)?,
        page_index: row.get(2)?,
        page_role: row.get(3)?,
        title: row.get(4)?,
        copy_text: row.get(5)?,
        layout_hint: row.get(6)?,
        prompt: row.get(7)?,
        negative_prompt: row.get(8)?,
        page_refs_json: row.get(9)?,
        status: row.get(10)?,
        generation_id: row.get(11)?,
        asset_id: row.get(12)?,
        file_path: row.get(13)?,
        thumb_path: row.get(14)?,
        error_message: row.get(15)?,
        history_assets: Vec::new(),
        created_at: row.get(16)?,
        updated_at: row.get(17)?,
    })
}
