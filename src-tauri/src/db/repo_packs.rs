use rusqlite::{params, OptionalExtension};

use crate::db::Database;
use crate::error::{AppError, AppResult};
use crate::models::{AssetPack, PackFacets, PackItem, PackQuery, PackSearchResult};

pub fn upsert_pack_and_items(
    db: &Database,
    pack: &AssetPack,
    items: &[PackItem],
) -> AppResult<()> {
    db.with_conn_mut(|conn| {
        let tx = conn.transaction()?;

        // If a pack with the same root_path already exists under a different id, remove old first
        let existing_id: Option<String> = tx
            .query_row(
                "SELECT id FROM asset_packs WHERE root_path = ?1",
                params![pack.root_path],
                |r| r.get(0),
            )
            .optional()?;

        let effective_pack_id = existing_id.unwrap_or_else(|| pack.id.clone());

        tx.execute(
            "INSERT INTO asset_packs (id, name, pack_type, root_path, description, enabled, item_count, last_scanned_at, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
             ON CONFLICT(id) DO UPDATE SET
               name = excluded.name,
               pack_type = excluded.pack_type,
               description = excluded.description,
               enabled = excluded.enabled,
               item_count = excluded.item_count,
               last_scanned_at = excluded.last_scanned_at",
            params![
                effective_pack_id,
                pack.name,
                pack.pack_type,
                pack.root_path,
                pack.description,
                i64::from(pack.enabled),
                items.len() as i64,
                pack.last_scanned_at,
                pack.created_at
            ],
        )?;

        tx.execute(
            "DELETE FROM pack_items WHERE pack_id = ?1",
            params![effective_pack_id],
        )?;

        {
            let mut stmt = tx.prepare(
                "INSERT INTO pack_items (
                    id, pack_id, external_id, title, kind, role,
                    category, subcategory, tags_json, tags_text,
                    image_rel_path, aux_images_json, prompt_snippet, meta_json, is_nsfw
                 ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15)",
            )?;

            for item in items {
                let tags_json = serde_json::to_string(&item.tags)?;
                let tags_text = item.tags.join(" ");
                let aux_json = serde_json::to_string(&item.aux_images)?;
                let item_id = if effective_pack_id != pack.id {
                    format!("{}:{}", effective_pack_id, item.external_id)
                } else {
                    item.id.clone()
                };
                stmt.execute(params![
                    item_id,
                    effective_pack_id,
                    item.external_id,
                    item.title,
                    item.kind,
                    item.role,
                    item.category,
                    item.subcategory,
                    tags_json,
                    tags_text,
                    item.image_rel_path,
                    aux_json,
                    item.prompt_snippet,
                    item.meta_json,
                    i64::from(item.is_nsfw)
                ])?;
            }
        }

        tx.commit()?;
        Ok(())
    })
}

pub fn list_packs(db: &Database) -> AppResult<Vec<AssetPack>> {
    db.with_conn(|conn| {
        let mut stmt = conn.prepare(
            "SELECT id, name, pack_type, root_path, description, enabled, item_count, last_scanned_at, created_at
             FROM asset_packs ORDER BY created_at DESC",
        )?;
        let rows = stmt.query_map([], map_pack_row)?;
        let mut list = Vec::new();
        for row in rows {
            list.push(row?);
        }
        Ok(list)
    })
}

pub fn get_pack_by_id(db: &Database, pack_id: &str) -> AppResult<AssetPack> {
    db.with_conn(|conn| {
        conn.query_row(
            "SELECT id, name, pack_type, root_path, description, enabled, item_count, last_scanned_at, created_at
             FROM asset_packs WHERE id = ?1",
            params![pack_id],
            map_pack_row,
        )
        .optional()?
        .ok_or_else(|| AppError::NotFound(format!("素材包不存在: {pack_id}")))
    })
}

pub fn get_pack_item_by_id(db: &Database, pack_id: &str, item_id: &str) -> AppResult<PackItem> {
    db.with_conn(|conn| {
        conn.query_row(
            "SELECT id, pack_id, external_id, title, kind, role, category, subcategory,
                    tags_json, image_rel_path, aux_images_json, prompt_snippet, meta_json, is_nsfw
             FROM pack_items WHERE pack_id = ?1 AND id = ?2",
            params![pack_id, item_id],
            map_pack_item_row,
        )
        .optional()?
        .ok_or_else(|| AppError::NotFound(format!("素材条目不存在: {item_id}")))
    })
}

pub fn unmount_pack(db: &Database, pack_id: &str) -> AppResult<()> {
    db.with_conn(|conn| {
        conn.execute("DELETE FROM asset_packs WHERE id = ?1", params![pack_id])?;
        Ok(())
    })
}

fn sanitize_fts_query(raw: &str) -> Option<String> {
    let tokens: Vec<String> = raw
        .split_whitespace()
        .map(|t| t.replace('"', ""))
        .filter(|t| !t.is_empty())
        .map(|t| format!("\"{t}\"*"))
        .collect();
    if tokens.is_empty() {
        None
    } else {
        Some(tokens.join(" AND "))
    }
}

pub fn search_pack_items(db: &Database, query: &PackQuery) -> AppResult<PackSearchResult> {
    let limit = query.limit.unwrap_or(120) as i64;
    let offset = query.offset.unwrap_or(0) as i64;

    db.with_conn(|conn| {
        let mut conditions = vec!["ap.enabled = 1".to_string()];
        let mut params_vec: Vec<Box<dyn rusqlite::ToSql>> = Vec::new();

        if let Some(ref pid) = query.pack_id {
            if !pid.trim().is_empty() {
                params_vec.push(Box::new(pid.clone()));
                conditions.push(format!("p.pack_id = ?{}", params_vec.len()));
            }
        }
        if let Some(ref cat) = query.category {
            if !cat.trim().is_empty() {
                params_vec.push(Box::new(cat.clone()));
                conditions.push(format!("p.category = ?{}", params_vec.len()));
            }
        }
        if let Some(ref role) = query.role {
            if !role.trim().is_empty() {
                params_vec.push(Box::new(role.clone()));
                conditions.push(format!("p.role = ?{}", params_vec.len()));
            }
        }
        if let Some(ref kind) = query.kind {
            if !kind.trim().is_empty() {
                params_vec.push(Box::new(kind.clone()));
                conditions.push(format!("p.kind = ?{}", params_vec.len()));
            }
        }
        if query.sfw_only {
            conditions.push("p.is_nsfw = 0".to_string());
        }

        let mut join_fts = String::new();
        if let Some(ref raw_search) = query.search {
            let trimmed = raw_search.trim();
            if !trimmed.is_empty() {
                if let Some(fts) = sanitize_fts_query(trimmed) {
                    params_vec.push(Box::new(fts));
                    let fts_idx = params_vec.len();
                    params_vec.push(Box::new(format!("%{trimmed}%")));
                    let like_idx = params_vec.len();
                    join_fts = String::from(
                        "LEFT JOIN pack_items_fts fts ON fts.rowid = p.rowid",
                    );
                    conditions.push(format!(
                        "(p.rowid IN (SELECT rowid FROM pack_items_fts WHERE pack_items_fts MATCH ?{fts_idx})
                          OR p.title LIKE ?{like_idx}
                          OR p.category LIKE ?{like_idx}
                          OR p.tags_text LIKE ?{like_idx}
                          OR p.prompt_snippet LIKE ?{like_idx})"
                    ));
                }
            }
        }

        let where_clause = conditions.join(" AND ");
        let count_sql = format!(
            "SELECT COUNT(*) FROM pack_items p
             INNER JOIN asset_packs ap ON p.pack_id = ap.id
             {join_fts}
             WHERE {where_clause}"
        );
        let refs: Vec<&dyn rusqlite::ToSql> = params_vec.iter().map(|b| b.as_ref()).collect();
        let total: i64 = conn.query_row(&count_sql, refs.as_slice(), |r| r.get(0))?;

        let limit_idx = params_vec.len() + 1;
        let offset_idx = params_vec.len() + 2;
        params_vec.push(Box::new(limit));
        params_vec.push(Box::new(offset));

        let data_sql = format!(
            "SELECT p.id, p.pack_id, p.external_id, p.title, p.kind, p.role,
                    p.category, p.subcategory, p.tags_json, p.image_rel_path,
                    p.aux_images_json, p.prompt_snippet, p.meta_json, p.is_nsfw
             FROM pack_items p
             INNER JOIN asset_packs ap ON p.pack_id = ap.id
             WHERE {where_clause}
             ORDER BY p.category ASC, p.title ASC
             LIMIT ?{limit_idx} OFFSET ?{offset_idx}"
        );
        let data_refs: Vec<&dyn rusqlite::ToSql> = params_vec.iter().map(|b| b.as_ref()).collect();
        let mut stmt = conn.prepare(&data_sql)?;
        let rows = stmt.query_map(data_refs.as_slice(), map_pack_item_row)?;
        let mut items = Vec::new();
        for row in rows {
            items.push(row?);
        }

        Ok(PackSearchResult { items, total })
    })
}

pub fn get_pack_facets(db: &Database, pack_id: Option<&str>, sfw_only: bool) -> AppResult<PackFacets> {
    db.with_conn(|conn| {
        let mut filter = String::from("ap.enabled = 1");
        let mut bind: Vec<Box<dyn rusqlite::ToSql>> = Vec::new();
        if let Some(pid) = pack_id.filter(|s| !s.trim().is_empty()) {
            bind.push(Box::new(pid.to_string()));
            filter.push_str(&format!(" AND p.pack_id = ?{}", bind.len()));
        }
        if sfw_only {
            filter.push_str(" AND p.is_nsfw = 0");
        }
        let refs: Vec<&dyn rusqlite::ToSql> = bind.iter().map(|b| b.as_ref()).collect();

        let categories = collect_distinct(
            conn,
            &format!("SELECT DISTINCT p.category FROM pack_items p INNER JOIN asset_packs ap ON p.pack_id = ap.id WHERE {filter} AND p.category != '' ORDER BY p.category ASC"),
            refs.as_slice(),
        )?;
        let roles = collect_distinct(
            conn,
            &format!("SELECT DISTINCT p.role FROM pack_items p INNER JOIN asset_packs ap ON p.pack_id = ap.id WHERE {filter} AND p.role != '' ORDER BY p.role ASC"),
            refs.as_slice(),
        )?;
        let kinds = collect_distinct(
            conn,
            &format!("SELECT DISTINCT p.kind FROM pack_items p INNER JOIN asset_packs ap ON p.pack_id = ap.id WHERE {filter} AND p.kind != '' ORDER BY p.kind ASC"),
            refs.as_slice(),
        )?;

        Ok(PackFacets {
            categories,
            roles,
            kinds,
        })
    })
}

pub fn get_pack_item_image_location(
    db: &Database,
    pack_id: &str,
    item_id: &str,
) -> AppResult<(String, String)> {
    db.with_conn(|conn| {
        conn.query_row(
            "SELECT p.root_path, i.image_rel_path
             FROM pack_items i
             INNER JOIN asset_packs p ON p.id = i.pack_id
             WHERE i.pack_id = ?1 AND i.id = ?2",
            params![pack_id, item_id],
            |row| Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?)),
        )
        .optional()?
        .ok_or_else(|| AppError::NotFound(format!("素材条目不存在: {item_id}")))
    })
}

fn collect_distinct(
    conn: &rusqlite::Connection,
    sql: &str,
    params: &[&dyn rusqlite::ToSql],
) -> AppResult<Vec<String>> {
    let mut stmt = conn.prepare(sql)?;
    let rows = stmt.query_map(params, |r| r.get::<_, String>(0))?;
    let mut out = Vec::new();
    for r in rows {
        out.push(r?);
    }
    Ok(out)
}

fn map_pack_row(row: &rusqlite::Row<'_>) -> rusqlite::Result<AssetPack> {
    Ok(AssetPack {
        id: row.get(0)?,
        name: row.get(1)?,
        pack_type: row.get(2)?,
        root_path: row.get(3)?,
        description: row.get(4)?,
        enabled: row.get::<_, i64>(5)? != 0,
        item_count: row.get(6)?,
        last_scanned_at: row.get(7)?,
        created_at: row.get(8)?,
    })
}

fn map_pack_item_row(row: &rusqlite::Row<'_>) -> rusqlite::Result<PackItem> {
    let tags_json: String = row.get(8)?;
    let aux_json: String = row.get(10)?;
    let tags: Vec<String> = serde_json::from_str(&tags_json).unwrap_or_default();
    let aux_images: Vec<String> = serde_json::from_str(&aux_json).unwrap_or_default();
    Ok(PackItem {
        id: row.get(0)?,
        pack_id: row.get(1)?,
        external_id: row.get(2)?,
        title: row.get(3)?,
        kind: row.get(4)?,
        role: row.get(5)?,
        category: row.get(6)?,
        subcategory: row.get(7)?,
        tags,
        image_rel_path: row.get(9)?,
        aux_images,
        prompt_snippet: row.get(11)?,
        meta_json: row.get(12)?,
        is_nsfw: row.get::<_, i64>(13)? != 0,
    })
}
