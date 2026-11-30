use chrono::Utc;
use rusqlite::{params, OptionalExtension};
use uuid::Uuid;

use crate::db::Database;
use crate::error::{AppError, AppResult};
use crate::models::{
    AppSettings, ModelInput, ModelRecord, PromptTemplate, PromptTemplateInput, Provider,
    ProviderInput, RecipeBlockPreset, RecipeBlockPresetInput,
};
use crate::storage::secrets::{mask_secret, SecretStore};

pub fn list_providers(db: &Database, secrets: &SecretStore) -> AppResult<Vec<Provider>> {
    db.with_conn(|conn| {
        let mut stmt = conn.prepare(
            "SELECT id, name, preset_type, base_url, api_key_ref, extra_headers_json, enabled, created_at, updated_at
             FROM providers ORDER BY created_at ASC",
        )?;
        let rows = stmt.query_map([], |row| {
            let id: String = row.get(0)?;
            let api_key_ref: Option<String> = row.get(4)?;
            Ok((
                id,
                row.get::<_, String>(1)?,
                row.get::<_, String>(2)?,
                row.get::<_, String>(3)?,
                api_key_ref,
                row.get::<_, String>(5)?,
                row.get::<_, i64>(6)? != 0,
                row.get::<_, i64>(7)?,
                row.get::<_, i64>(8)?,
            ))
        })?;

        let mut list = Vec::new();
        for row in rows {
            let (id, name, preset_type, base_url, api_key_ref, extra_headers_json, enabled, created_at, updated_at) = row?;
            let secret = match api_key_ref.as_deref() {
                Some(k) if !k.is_empty() => secrets.get_secret(k).ok().flatten(),
                _ => None,
            };
            let has_api_key = secret.as_ref().is_some_and(|s| !s.is_empty());
            let api_key_masked = secret.as_deref().map(mask_secret);
            list.push(Provider {
                id,
                name,
                preset_type,
                base_url,
                has_api_key,
                api_key_masked,
                extra_headers_json,
                enabled,
                created_at,
                updated_at,
            });
        }
        Ok(list)
    })
}

pub fn get_provider_with_secret(
    db: &Database,
    secrets: &SecretStore,
    provider_id: &str,
) -> AppResult<(Provider, Option<String>)> {
    let row = db.with_conn(|conn| {
        conn.query_row(
            "SELECT id, name, preset_type, base_url, api_key_ref, extra_headers_json, enabled, created_at, updated_at
             FROM providers WHERE id = ?1",
            params![provider_id],
            |row| {
                Ok((
                    row.get::<_, String>(0)?,
                    row.get::<_, String>(1)?,
                    row.get::<_, String>(2)?,
                    row.get::<_, String>(3)?,
                    row.get::<_, Option<String>>(4)?,
                    row.get::<_, String>(5)?,
                    row.get::<_, i64>(6)? != 0,
                    row.get::<_, i64>(7)?,
                    row.get::<_, i64>(8)?,
                ))
            },
        )
        .optional()
        .map_err(AppError::from)
    })?;

    let (id, name, preset_type, base_url, api_key_ref, extra_headers_json, enabled, created_at, updated_at) =
        row.ok_or_else(|| AppError::NotFound(format!("渠道不存在: {provider_id}")))?;

    let secret = match api_key_ref.as_deref() {
        Some(k) if !k.is_empty() => secrets.get_secret(k)?,
        _ => None,
    };

    let has_api_key = secret.as_ref().is_some_and(|s| !s.is_empty());
    let api_key_masked = secret.as_deref().map(mask_secret);

    Ok((
        Provider {
            id,
            name,
            preset_type,
            base_url,
            has_api_key,
            api_key_masked,
            extra_headers_json,
            enabled,
            created_at,
            updated_at,
        },
        secret,
    ))
}

pub fn save_provider(
    db: &Database,
    secrets: &SecretStore,
    input: ProviderInput,
) -> AppResult<Provider> {
    if input.name.trim().is_empty() || input.base_url.trim().is_empty() {
        return Err(AppError::Validation("渠道名称和 Base URL 不能为空".into()));
    }

    let now = Utc::now().timestamp_millis();
    let is_new = input.id.as_deref().is_none_or(|s| s.trim().is_empty());
    let id = input
        .id
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| Uuid::new_v4().to_string());
    let key_ref = format!("provider:{id}");

    if let Some(ref key_val) = input.api_key {
        let trimmed = key_val.trim();
        if trimmed.is_empty() {
            secrets.delete_secret(&key_ref)?;
        } else {
            secrets.set_secret(&key_ref, trimmed)?;
        }
    }

    let extra_headers = if input.extra_headers_json.trim().is_empty() {
        "{}".to_string()
    } else {
        let _: serde_json::Value = serde_json::from_str(&input.extra_headers_json)
            .map_err(|e| AppError::Validation(format!("自定义 Headers JSON 格式有误: {e}")))?;
        input.extra_headers_json.clone()
    };

    db.with_conn(|conn| {
        if is_new {
            conn.execute(
                "INSERT INTO providers (id, name, preset_type, base_url, api_key_ref, extra_headers_json, enabled, created_at, updated_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
                params![
                    id,
                    input.name.trim(),
                    input.preset_type.trim(),
                    input.base_url.trim(),
                    key_ref,
                    extra_headers,
                    i64::from(input.enabled),
                    now,
                    now
                ],
            )?;
        } else {
            conn.execute(
                "UPDATE providers
                 SET name = ?2, preset_type = ?3, base_url = ?4, api_key_ref = ?5, extra_headers_json = ?6, enabled = ?7, updated_at = ?8
                 WHERE id = ?1",
                params![
                    id,
                    input.name.trim(),
                    input.preset_type.trim(),
                    input.base_url.trim(),
                    key_ref,
                    extra_headers,
                    i64::from(input.enabled),
                    now
                ],
            )?;
        }
        Ok(())
    })?;

    Ok(get_provider_with_secret(db, secrets, &id)?.0)
}

pub fn delete_provider(db: &Database, secrets: &SecretStore, id: &str) -> AppResult<()> {
    let key_ref = format!("provider:{id}");
    let _ = secrets.delete_secret(&key_ref);
    db.with_conn(|conn| {
        conn.execute("DELETE FROM providers WHERE id = ?1", params![id])?;
        Ok(())
    })
}

pub fn list_models(db: &Database, provider_id: Option<&str>) -> AppResult<Vec<ModelRecord>> {
    db.with_conn(|conn| {
        let mut items = Vec::new();
        if let Some(pid) = provider_id {
            let mut stmt = conn.prepare(
                "SELECT id, provider_id, model_id, display_name, role, supports_vision, supports_edit, image_protocol, edit_transport, param_schema_json, created_at
                 FROM models WHERE provider_id = ?1 ORDER BY created_at ASC",
            )?;
            let rows = stmt.query_map(params![pid], map_model_row)?;
            for row in rows {
                items.push(row?);
            }
        } else {
            let mut stmt = conn.prepare(
                "SELECT id, provider_id, model_id, display_name, role, supports_vision, supports_edit, image_protocol, edit_transport, param_schema_json, created_at
                 FROM models ORDER BY created_at ASC",
            )?;
            let rows = stmt.query_map([], map_model_row)?;
            for row in rows {
                items.push(row?);
            }
        }
        Ok(items)
    })
}

pub fn get_model_by_id(db: &Database, id: &str) -> AppResult<ModelRecord> {
    db.with_conn(|conn| {
        conn.query_row(
            "SELECT id, provider_id, model_id, display_name, role, supports_vision, supports_edit, image_protocol, edit_transport, param_schema_json, created_at
             FROM models WHERE id = ?1",
            params![id],
            map_model_row,
        )
        .optional()?
        .ok_or_else(|| AppError::NotFound(format!("模型不存在: {id}")))
    })
}

fn map_model_row(row: &rusqlite::Row<'_>) -> rusqlite::Result<ModelRecord> {
    Ok(ModelRecord {
        id: row.get(0)?,
        provider_id: row.get(1)?,
        model_id: row.get(2)?,
        display_name: row.get(3)?,
        role: row.get(4)?,
        supports_vision: row.get::<_, i64>(5)? != 0,
        supports_edit: row.get::<_, i64>(6)? != 0,
        image_protocol: row.get(7)?,
        edit_transport: row.get(8)?,
        param_schema_json: row.get(9)?,
        created_at: row.get(10)?,
    })
}

pub fn save_model(db: &Database, input: ModelInput) -> AppResult<ModelRecord> {
    if input.model_id.trim().is_empty() {
        return Err(AppError::Validation("模型 ID 不能为空".into()));
    }
    let now = Utc::now().timestamp_millis();
    let is_new = input.id.as_deref().is_none_or(|s| s.trim().is_empty());
    let id = input
        .id
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| Uuid::new_v4().to_string());
    let display_name = if input.display_name.trim().is_empty() {
        input.model_id.trim().to_string()
    } else {
        input.display_name.trim().to_string()
    };
    let schema = if input.param_schema_json.trim().is_empty() {
        "{}".to_string()
    } else {
        input.param_schema_json.clone()
    };

    db.with_conn(|conn| {
        if is_new {
            conn.execute(
                "INSERT INTO models (id, provider_id, model_id, display_name, role, supports_vision, supports_edit, image_protocol, edit_transport, param_schema_json, created_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)",
                params![
                    id,
                    input.provider_id,
                    input.model_id.trim(),
                    display_name,
                    input.role,
                    i64::from(input.supports_vision),
                    i64::from(input.supports_edit),
                    input.image_protocol,
                    input.edit_transport,
                    schema,
                    now
                ],
            )?;
        } else {
            conn.execute(
                "UPDATE models
                 SET provider_id = ?2, model_id = ?3, display_name = ?4, role = ?5,
                     supports_vision = ?6, supports_edit = ?7, image_protocol = ?8,
                     edit_transport = ?9, param_schema_json = ?10
                 WHERE id = ?1",
                params![
                    id,
                    input.provider_id,
                    input.model_id.trim(),
                    display_name,
                    input.role,
                    i64::from(input.supports_vision),
                    i64::from(input.supports_edit),
                    input.image_protocol,
                    input.edit_transport,
                    schema
                ],
            )?;
        }
        Ok(())
    })?;

    get_model_by_id(db, &id)
}

pub fn delete_model(db: &Database, id: &str) -> AppResult<()> {
    db.with_conn(|conn| {
        conn.execute("DELETE FROM models WHERE id = ?1", params![id])?;
        Ok(())
    })
}

fn normalize_settings(mut settings: AppSettings) -> AppSettings {
    if !matches!(
        settings.default_prompt_lang.as_str(),
        "en" | "zh" | "bilingual"
    ) {
        settings.default_prompt_lang = "en".to_string();
    }
    settings.default_concurrency = settings.default_concurrency.clamp(1, 4);
    if !matches!(
        settings.ui_font_size.as_str(),
        "compact" | "standard" | "comfortable"
    ) {
        settings.ui_font_size = "standard".to_string();
    }
    settings
}

pub fn get_settings(db: &Database) -> AppResult<AppSettings> {
    db.with_conn(|conn| {
        let val: Option<String> = conn
            .query_row(
                "SELECT value_json FROM app_settings WHERE key = 'app_config'",
                [],
                |row| row.get(0),
            )
            .optional()?;
        match val {
            Some(json) => Ok(normalize_settings(serde_json::from_str(&json)?)),
            None => Ok(AppSettings::default()),
        }
    })
}

pub fn save_settings(db: &Database, settings: &AppSettings) -> AppResult<AppSettings> {
    let normalized = normalize_settings(settings.clone());
    let json = serde_json::to_string(&normalized)?;
    db.with_conn(|conn| {
        conn.execute(
            "INSERT INTO app_settings (key, value_json) VALUES ('app_config', ?1)
             ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json",
            params![json],
        )?;
        Ok(())
    })?;
    Ok(normalized)
}

pub fn list_templates(db: &Database) -> AppResult<Vec<PromptTemplate>> {
    db.with_conn(|conn| {
        let mut stmt = conn.prepare(
            "SELECT id, name, description, system_prompt, target_lang, is_builtin, sort_order, created_at
             FROM prompt_templates ORDER BY sort_order ASC, created_at ASC",
        )?;
        let rows = stmt.query_map([], |row| {
            Ok(PromptTemplate {
                id: row.get(0)?,
                name: row.get(1)?,
                description: row.get(2)?,
                system_prompt: row.get(3)?,
                target_lang: row.get(4)?,
                is_builtin: row.get::<_, i64>(5)? != 0,
                sort_order: row.get(6)?,
                created_at: row.get(7)?,
            })
        })?;
        let mut items = Vec::new();
        for row in rows {
            items.push(row?);
        }
        Ok(items)
    })
}

pub fn save_template(db: &Database, input: PromptTemplateInput) -> AppResult<PromptTemplate> {
    if input.name.trim().is_empty() || input.system_prompt.trim().is_empty() {
        return Err(AppError::Validation("模板名称和提示词指令不能为空".into()));
    }
    let now = Utc::now().timestamp_millis();
    let is_new = input.id.as_deref().is_none_or(|s| s.trim().is_empty());
    let id = input
        .id
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| Uuid::new_v4().to_string());

    db.with_conn(|conn| {
        if is_new {
            conn.execute(
                "INSERT INTO prompt_templates (id, name, description, system_prompt, target_lang, is_builtin, sort_order, created_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, 0, ?6, ?7)",
                params![
                    id,
                    input.name.trim(),
                    input.description.trim(),
                    input.system_prompt.trim(),
                    input.target_lang,
                    input.sort_order,
                    now
                ],
            )?;
        } else {
            conn.execute(
                "UPDATE prompt_templates
                 SET name = ?2, description = ?3, system_prompt = ?4, target_lang = ?5, sort_order = ?6
                 WHERE id = ?1",
                params![
                    id,
                    input.name.trim(),
                    input.description.trim(),
                    input.system_prompt.trim(),
                    input.target_lang,
                    input.sort_order
                ],
            )?;
        }
        Ok(())
    })?;

    list_templates(db)?
        .into_iter()
        .find(|t| t.id == id)
        .ok_or_else(|| AppError::NotFound("模板保存后读取失败".into()))
}

pub fn delete_template(db: &Database, id: &str) -> AppResult<()> {
    db.with_conn(|conn| {
        conn.execute(
            "DELETE FROM prompt_templates WHERE id = ?1 AND is_builtin = 0",
            params![id],
        )?;
        Ok(())
    })
}

pub fn list_recipe_blocks(db: &Database) -> AppResult<Vec<RecipeBlockPreset>> {
    db.with_conn(|conn| {
        let mut stmt = conn.prepare(
            "SELECT id, block_type, label, prompt, swatch, is_builtin, sort_order, created_at
             FROM recipe_block_presets
             ORDER BY block_type ASC, sort_order ASC, created_at ASC",
        )?;
        let rows = stmt.query_map([], |row| {
            Ok(RecipeBlockPreset {
                id: row.get(0)?,
                block_type: row.get(1)?,
                label: row.get(2)?,
                prompt: row.get(3)?,
                swatch: row.get(4)?,
                is_builtin: row.get::<_, i64>(5)? != 0,
                sort_order: row.get(6)?,
                created_at: row.get(7)?,
            })
        })?;
        let mut items = Vec::new();
        for row in rows {
            items.push(row?);
        }
        Ok(items)
    })
}

pub fn save_recipe_block(
    db: &Database,
    input: RecipeBlockPresetInput,
) -> AppResult<RecipeBlockPreset> {
    let block_type = input.block_type.trim();
    if !matches!(block_type, "style" | "color" | "layout") {
        return Err(AppError::Validation("积木类型必须是 style、color 或 layout".into()));
    }
    if input.label.trim().is_empty() || input.prompt.trim().is_empty() {
        return Err(AppError::Validation("积木名称与视觉描述不能为空".into()));
    }

    let now = Utc::now().timestamp_millis();
    let is_new = input.id.as_deref().is_none_or(|s| s.trim().is_empty());
    let id = input
        .id
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| format!("{block_type}-{}", Uuid::new_v4().simple()));
    let swatch = input
        .swatch
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());

    db.with_conn(|conn| {
        if is_new {
            conn.execute(
                "INSERT INTO recipe_block_presets
                 (id, block_type, label, prompt, swatch, is_builtin, sort_order, created_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, 0, ?6, ?7)",
                params![
                    id,
                    block_type,
                    input.label.trim(),
                    input.prompt.trim(),
                    swatch,
                    input.sort_order,
                    now
                ],
            )?;
        } else {
            conn.execute(
                "UPDATE recipe_block_presets
                 SET block_type = ?2, label = ?3, prompt = ?4, swatch = ?5, sort_order = ?6
                 WHERE id = ?1",
                params![
                    id,
                    block_type,
                    input.label.trim(),
                    input.prompt.trim(),
                    swatch,
                    input.sort_order
                ],
            )?;
        }
        Ok(())
    })?;

    list_recipe_blocks(db)?
        .into_iter()
        .find(|b| b.id == id)
        .ok_or_else(|| AppError::NotFound("视觉积木保存后读取失败".into()))
}

pub fn delete_recipe_block(db: &Database, id: &str) -> AppResult<()> {
    db.with_conn(|conn| {
        conn.execute(
            "DELETE FROM recipe_block_presets WHERE id = ?1 AND is_builtin = 0",
            params![id],
        )?;
        Ok(())
    })
}
