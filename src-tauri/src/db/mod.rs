pub mod repo_generations;
pub mod repo_inspirations;
pub mod repo_packs;
pub mod repo_providers;
pub mod repo_series;

use std::path::Path;
use std::sync::Mutex;

use chrono::Utc;
use rusqlite::{params, Connection, OptionalExtension};

use crate::error::AppResult;

pub struct Database {
    conn: Mutex<Connection>,
}

impl Database {
    fn open_connection(db_path: &Path) -> AppResult<Connection> {
        if let Some(parent) = db_path.parent() {
            std::fs::create_dir_all(parent)?;
        }
        let conn = Connection::open(db_path)?;
        conn.execute_batch(
            "PRAGMA journal_mode = WAL;
             PRAGMA foreign_keys = ON;
             PRAGMA synchronous = NORMAL;",
        )?;
        Ok(conn)
    }

    pub fn open(db_path: &Path) -> AppResult<Self> {
        let conn = Self::open_connection(db_path)?;
        let db = Self {
            conn: Mutex::new(conn),
        };
        db.init_schema()?;
        db.seed_defaults()?;
        Ok(db)
    }

    pub fn checkpoint_wal(&self) -> AppResult<()> {
        self.with_conn(|conn| {
            conn.execute_batch("PRAGMA wal_checkpoint(TRUNCATE);")?;
            Ok(())
        })
    }

    /// Marks any leftover `running` generations / series tasks from a previous
    /// unexpected process exit as `cancelled` so the UI never displays zombie jobs.
    pub fn recover_interrupted_jobs(&self) -> AppResult<usize> {
        let reason = "应用退出时任务已中断";
        self.with_conn(|conn| {
            let mut total = 0usize;
            total += conn.execute(
                "UPDATE generations
                 SET status = 'cancelled',
                     error_message = COALESCE(NULLIF(error_message, ''), ?1)
                 WHERE status = 'running'",
                params![reason],
            )?;
            total += conn.execute(
                "UPDATE series_pages
                 SET status = 'cancelled',
                     error_message = COALESCE(NULLIF(error_message, ''), ?1)
                 WHERE status = 'running'",
                params![reason],
            )?;
            total += conn.execute(
                "UPDATE series_projects
                 SET status = 'cancelled'
                 WHERE status = 'running'",
                [],
            )?;
            Ok(total)
        })
    }

    pub fn reopen(&self, db_path: &Path) -> AppResult<()> {
        let new_conn = Self::open_connection(db_path)?;
        {
            let mut guard = self.conn.lock().expect("database mutex poisoned");
            let _ = guard.execute_batch("PRAGMA wal_checkpoint(TRUNCATE);");
            *guard = new_conn;
        }
        self.init_schema()?;
        self.seed_defaults()?;
        Ok(())
    }

    #[cfg(test)]
    pub fn open_in_memory() -> AppResult<Self> {
        let conn = Connection::open_in_memory()?;
        conn.execute_batch("PRAGMA foreign_keys = ON;")?;
        let db = Self {
            conn: Mutex::new(conn),
        };
        db.init_schema()?;
        db.seed_defaults()?;
        Ok(db)
    }

    pub fn with_conn<F, T>(&self, f: F) -> AppResult<T>
    where
        F: FnOnce(&Connection) -> AppResult<T>,
    {
        let guard = self.conn.lock().expect("database mutex poisoned");
        f(&guard)
    }

    pub fn with_conn_mut<F, T>(&self, f: F) -> AppResult<T>
    where
        F: FnOnce(&mut Connection) -> AppResult<T>,
    {
        let mut guard = self.conn.lock().expect("database mutex poisoned");
        f(&mut guard)
    }

    fn init_schema(&self) -> AppResult<()> {
        self.with_conn(|conn| {
            conn.execute_batch(
                "
                CREATE TABLE IF NOT EXISTS providers (
                  id TEXT PRIMARY KEY,
                  name TEXT NOT NULL,
                  preset_type TEXT NOT NULL,
                  base_url TEXT NOT NULL,
                  api_key_ref TEXT,
                  extra_headers_json TEXT DEFAULT '{}',
                  enabled INTEGER DEFAULT 1,
                  created_at INTEGER NOT NULL,
                  updated_at INTEGER NOT NULL
                );

                CREATE TABLE IF NOT EXISTS models (
                  id TEXT PRIMARY KEY,
                  provider_id TEXT NOT NULL REFERENCES providers(id) ON DELETE CASCADE,
                  model_id TEXT NOT NULL,
                  display_name TEXT NOT NULL,
                  role TEXT NOT NULL,
                  supports_vision INTEGER DEFAULT 0,
                  supports_edit INTEGER DEFAULT 0,
                  image_protocol TEXT DEFAULT 'images_api',
                  edit_transport TEXT DEFAULT 'multipart',
                  param_schema_json TEXT DEFAULT '{}',
                  created_at INTEGER NOT NULL
                );

                CREATE TABLE IF NOT EXISTS app_settings (
                  key TEXT PRIMARY KEY,
                  value_json TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS prompt_templates (
                  id TEXT PRIMARY KEY,
                  name TEXT NOT NULL,
                  description TEXT DEFAULT '',
                  system_prompt TEXT NOT NULL,
                  target_lang TEXT DEFAULT 'en',
                  is_builtin INTEGER DEFAULT 0,
                  sort_order INTEGER DEFAULT 0,
                  created_at INTEGER NOT NULL
                );

                CREATE TABLE IF NOT EXISTS generations (
                  id TEXT PRIMARY KEY,
                  status TEXT NOT NULL,
                  raw_prompt TEXT NOT NULL,
                  refined_prompt TEXT NOT NULL,
                  negative_prompt TEXT DEFAULT '',
                  recipe_blocks_json TEXT DEFAULT '{}',
                  identity_guard_enabled INTEGER DEFAULT 1,
                  prompt_turns_json TEXT DEFAULT '[]',
                  template_id TEXT,
                  prompt_model_ref TEXT,
                  image_provider_id TEXT,
                  image_model_id TEXT NOT NULL,
                  image_protocol TEXT NOT NULL,
                  params_json TEXT NOT NULL,
                  reference_images_json TEXT DEFAULT '[]',
                  error_message TEXT,
                  duration_ms INTEGER,
                  series_id TEXT,
                  series_title TEXT,
                  series_page_index INTEGER,
                  series_page_title TEXT,
                  series_page_id TEXT,
                  source_generation_id TEXT,
                  created_at INTEGER NOT NULL
                );

                CREATE TABLE IF NOT EXISTS assets (
                  id TEXT PRIMARY KEY,
                  generation_id TEXT NOT NULL REFERENCES generations(id) ON DELETE CASCADE,
                  asset_type TEXT DEFAULT 'image',
                  file_path TEXT NOT NULL,
                  thumb_path TEXT NOT NULL,
                  width INTEGER,
                  height INTEGER,
                  mime_type TEXT NOT NULL,
                  file_size INTEGER,
                  is_favorite INTEGER DEFAULT 0,
                  tags_json TEXT DEFAULT '[]',
                  poster_doc_json TEXT,
                  series_page_id TEXT,
                  created_at INTEGER NOT NULL
                );

                CREATE INDEX IF NOT EXISTS idx_assets_created ON assets(created_at DESC);
                CREATE INDEX IF NOT EXISTS idx_assets_fav ON assets(is_favorite);

                CREATE TABLE IF NOT EXISTS asset_packs (
                  id TEXT PRIMARY KEY,
                  name TEXT NOT NULL,
                  pack_type TEXT NOT NULL,
                  root_path TEXT NOT NULL UNIQUE,
                  description TEXT DEFAULT '',
                  enabled INTEGER DEFAULT 1,
                  item_count INTEGER DEFAULT 0,
                  last_scanned_at INTEGER,
                  created_at INTEGER NOT NULL
                );

                CREATE TABLE IF NOT EXISTS pack_items (
                  id TEXT PRIMARY KEY,
                  pack_id TEXT NOT NULL REFERENCES asset_packs(id) ON DELETE CASCADE,
                  external_id TEXT NOT NULL,
                  title TEXT NOT NULL,
                  kind TEXT NOT NULL,
                  role TEXT NOT NULL,
                  category TEXT DEFAULT '',
                  subcategory TEXT DEFAULT '',
                  tags_json TEXT DEFAULT '[]',
                  tags_text TEXT DEFAULT '',
                  image_rel_path TEXT DEFAULT '',
                  aux_images_json TEXT DEFAULT '[]',
                  prompt_snippet TEXT DEFAULT '',
                  meta_json TEXT DEFAULT '{}',
                  is_nsfw INTEGER DEFAULT 0
                );

                CREATE INDEX IF NOT EXISTS idx_pack_items_pack ON pack_items(pack_id);
                CREATE INDEX IF NOT EXISTS idx_pack_items_cat ON pack_items(category);
                CREATE INDEX IF NOT EXISTS idx_pack_items_role ON pack_items(role);

                CREATE VIRTUAL TABLE IF NOT EXISTS pack_items_fts USING fts5(
                  title,
                  category,
                  subcategory,
                  tags_text,
                  prompt_snippet,
                  content='pack_items',
                  content_rowid='rowid'
                );

                CREATE TRIGGER IF NOT EXISTS pack_items_ai AFTER INSERT ON pack_items BEGIN
                  INSERT INTO pack_items_fts(rowid, title, category, subcategory, tags_text, prompt_snippet)
                  VALUES (new.rowid, new.title, new.category, new.subcategory, new.tags_text, new.prompt_snippet);
                END;

                CREATE TRIGGER IF NOT EXISTS pack_items_ad AFTER DELETE ON pack_items BEGIN
                  INSERT INTO pack_items_fts(pack_items_fts, rowid, title, category, subcategory, tags_text, prompt_snippet)
                  VALUES ('delete', old.rowid, old.title, old.category, old.subcategory, old.tags_text, old.prompt_snippet);
                END;

                CREATE TRIGGER IF NOT EXISTS pack_items_au AFTER UPDATE ON pack_items BEGIN
                  INSERT INTO pack_items_fts(pack_items_fts, rowid, title, category, subcategory, tags_text, prompt_snippet)
                  VALUES ('delete', old.rowid, old.title, old.category, old.subcategory, old.tags_text, old.prompt_snippet);
                  INSERT INTO pack_items_fts(rowid, title, category, subcategory, tags_text, prompt_snippet)
                  VALUES (new.rowid, new.title, new.category, new.subcategory, new.tags_text, new.prompt_snippet);
                END;

                CREATE TABLE IF NOT EXISTS series_projects (
                  id TEXT PRIMARY KEY,
                  title TEXT NOT NULL,
                  topic TEXT NOT NULL,
                  series_type TEXT NOT NULL,
                  target_count INTEGER DEFAULT 6,
                  target_lang TEXT DEFAULT 'bilingual',
                  style_bible TEXT DEFAULT '',
                  recipe_blocks_json TEXT DEFAULT '{}',
                  global_refs_json TEXT DEFAULT '[]',
                  identity_guard_enabled INTEGER DEFAULT 1,
                  prompt_model_id TEXT,
                  image_model_id TEXT,
                  params_json TEXT DEFAULT '{}',
                  concurrency INTEGER DEFAULT 2,
                  status TEXT DEFAULT 'draft',
                  created_at INTEGER NOT NULL,
                  updated_at INTEGER NOT NULL
                );

                CREATE TABLE IF NOT EXISTS series_pages (
                  id TEXT PRIMARY KEY,
                  series_id TEXT NOT NULL REFERENCES series_projects(id) ON DELETE CASCADE,
                  page_index INTEGER NOT NULL,
                  page_role TEXT NOT NULL,
                  title TEXT NOT NULL,
                  copy_text TEXT DEFAULT '',
                  layout_hint TEXT DEFAULT '',
                  prompt TEXT NOT NULL,
                  negative_prompt TEXT DEFAULT '',
                  page_refs_json TEXT DEFAULT '[]',
                  status TEXT DEFAULT 'pending',
                  generation_id TEXT,
                  asset_id TEXT,
                  file_path TEXT,
                  thumb_path TEXT,
                  error_message TEXT,
                  created_at INTEGER NOT NULL,
                  updated_at INTEGER NOT NULL
                );

                CREATE INDEX IF NOT EXISTS idx_series_pages_series ON series_pages(series_id, page_index);

                CREATE TABLE IF NOT EXISTS recipe_block_presets (
                  id TEXT PRIMARY KEY,
                  block_type TEXT NOT NULL,
                  label TEXT NOT NULL,
                  prompt TEXT NOT NULL,
                  swatch TEXT,
                  is_builtin INTEGER DEFAULT 0,
                  sort_order INTEGER DEFAULT 0,
                  created_at INTEGER NOT NULL
                );

                CREATE INDEX IF NOT EXISTS idx_recipe_blocks_type ON recipe_block_presets(block_type, sort_order);

                CREATE TABLE IF NOT EXISTS inspiration_templates (
                  id TEXT PRIMARY KEY,
                  title TEXT NOT NULL,
                  image_path TEXT DEFAULT '',
                  thumb_path TEXT DEFAULT '',
                  sample_images_json TEXT DEFAULT '[]',
                  reference_images_json TEXT DEFAULT '[]',
                  original_prompt TEXT DEFAULT '',
                  template_prompt TEXT DEFAULT '',
                  variables_json TEXT DEFAULT '[]',
                  negative_prompt TEXT DEFAULT '',
                  category TEXT DEFAULT '通用',
                  tags_json TEXT DEFAULT '[]',
                  default_ref_role TEXT DEFAULT 'style',
                  aspect_ratio TEXT DEFAULT 'auto',
                  source_url TEXT DEFAULT '',
                  source_author TEXT DEFAULT '',
                  notes TEXT DEFAULT '',
                  is_favorite INTEGER DEFAULT 0,
                  usage_count INTEGER DEFAULT 0,
                  created_at INTEGER NOT NULL,
                  updated_at INTEGER NOT NULL
                );

                CREATE INDEX IF NOT EXISTS idx_inspiration_created ON inspiration_templates(updated_at DESC);
                CREATE INDEX IF NOT EXISTS idx_inspiration_fav ON inspiration_templates(is_favorite);
                CREATE INDEX IF NOT EXISTS idx_inspiration_cat ON inspiration_templates(category);
                ",
            )?;

            ensure_column_exists(conn, "generations", "series_id", "TEXT")?;
            ensure_column_exists(conn, "generations", "series_title", "TEXT")?;
            ensure_column_exists(conn, "generations", "series_page_index", "INTEGER")?;
            ensure_column_exists(conn, "generations", "series_page_title", "TEXT")?;
            ensure_column_exists(conn, "generations", "series_page_id", "TEXT")?;
            ensure_column_exists(conn, "generations", "source_generation_id", "TEXT")?;
            ensure_column_exists(conn, "assets", "series_page_id", "TEXT")?;
            ensure_column_exists(conn, "inspiration_templates", "sample_images_json", "TEXT DEFAULT '[]'")?;
            ensure_column_exists(conn, "inspiration_templates", "reference_images_json", "TEXT DEFAULT '[]'")?;
            conn.execute(
                "CREATE INDEX IF NOT EXISTS idx_generations_series ON generations(series_id)",
                [],
            )?;
            conn.execute(
                "CREATE INDEX IF NOT EXISTS idx_generations_source ON generations(source_generation_id)",
                [],
            )?;
            conn.execute(
                "CREATE INDEX IF NOT EXISTS idx_assets_series_page ON assets(series_page_id)",
                [],
            )?;
            conn.execute_batch(
                "CREATE INDEX IF NOT EXISTS idx_assets_generation ON assets(generation_id);
                 CREATE INDEX IF NOT EXISTS idx_pages_generation ON series_pages(generation_id);
                 CREATE INDEX IF NOT EXISTS idx_pages_asset ON series_pages(asset_id);
                 CREATE INDEX IF NOT EXISTS idx_drafts_recent ON generations(created_at DESC, id DESC)
                   WHERE series_id IS NULL AND series_page_id IS NULL AND status != 'succeeded';
                 UPDATE generations
                 SET series_id = (
                       SELECT sp.series_id FROM series_pages sp
                       WHERE sp.generation_id = generations.id
                       LIMIT 1
                     ),
                     series_title = (
                       SELECT sproj.title FROM series_pages sp
                       INNER JOIN series_projects sproj ON sproj.id = sp.series_id
                       WHERE sp.generation_id = generations.id
                       LIMIT 1
                     ),
                     series_page_index = (
                       SELECT sp.page_index FROM series_pages sp
                       WHERE sp.generation_id = generations.id
                       LIMIT 1
                     ),
                     series_page_title = (
                       SELECT sp.title FROM series_pages sp
                       WHERE sp.generation_id = generations.id
                       LIMIT 1
                     ),
                     series_page_id = (
                       SELECT sp.id FROM series_pages sp
                       WHERE sp.generation_id = generations.id
                       LIMIT 1
                     )
                 WHERE series_id IS NULL
                   AND EXISTS (
                     SELECT 1 FROM series_pages sp WHERE sp.generation_id = generations.id
                   );
                 UPDATE generations
                 SET series_page_id = (
                       SELECT sp.id FROM series_pages sp
                       WHERE sp.generation_id = generations.id
                       LIMIT 1
                     )
                 WHERE series_page_id IS NULL
                   AND EXISTS (
                     SELECT 1 FROM series_pages sp WHERE sp.generation_id = generations.id
                   );
                 UPDATE assets
                 SET series_page_id = COALESCE(
                       (SELECT sp.id FROM series_pages sp WHERE sp.asset_id = assets.id LIMIT 1),
                       (SELECT g.series_page_id FROM generations g WHERE g.id = assets.generation_id LIMIT 1)
                     )
                 WHERE series_page_id IS NULL;",
            )?;
            Ok(())
        })
    }

    fn seed_defaults(&self) -> AppResult<()> {
        let now = Utc::now().timestamp_millis();
        let builtins = [
            (
                "tpl-general",
                "通用视觉增强",
                "自动补全主体细节、材质纹理、光影氛围与构图层次，适合各类日常创作。",
                "You are an expert AI image prompt engineer. Expand the user's brief idea into a rich, vivid, coherent image generation prompt. Clarify the main subject, materials, lighting, camera angle, depth, color palette, and mood while faithfully preserving the user's original intent and any provided visual recipe blocks. Output ONLY the final refined prompt text without explanations, bullet lists, or markdown code fences.",
                "en",
                1_i64,
            ),
            (
                "tpl-poster",
                "商业海报设计",
                "强调版面留白、主视觉聚焦、标题排版空间与高级印刷/平面设计质感。",
                "You are a senior graphic and commercial poster director. Transform the user's idea into a structured poster generation prompt. Specify visual hierarchy, clean negative space reserved for typography/headlines, focal subject placement, cohesive color blocking, lighting, and tactile print or editorial texture. If quoted text is provided by the user, preserve the exact text string explicitly. Output ONLY the final prompt.",
                "bilingual",
                2_i64,
            ),
            (
                "tpl-photo",
                "电影级写实摄影",
                "补充焦段、光圈景深、胶片颗粒、真实皮肤与环境光照等摄影级参数描述。",
                "You are a cinematographer and editorial photographer. Rewrite the user's idea as a photorealistic camera prompt. Include natural pose/expression, authentic textures, directional lighting, lens focal length (e.g., 35mm or 85mm), shallow depth of field, subtle film grain, and realistic color grading. Avoid buzzwords like '8k masterpiece'. Output ONLY the final prompt.",
                "en",
                3_i64,
            ),
            (
                "tpl-illustration",
                "精品手绘插画",
                "突出笔触媒介、线稿节奏、水彩/版画肌理与富有叙事感的画面构图。",
                "You are an illustration art director. Craft a detailed artistic illustration prompt from the user's concept. Highlight the drawing medium (ink linework, gouache, risograph, watercolor, cel-shading, etc.), brushwork rhythm, expressive composition, palette harmony, and paper grain texture. Output ONLY the final prompt.",
                "en",
                4_i64,
            ),
            (
                "tpl-product",
                "电商产品静物",
                "聚焦棚拍布光、材质高光反射、前景背景层次与商业产品质感。",
                "You are a commercial product photographer. Convert the user's request into a studio product photography prompt. Describe product geometry and surface finish, studio softbox/rim lighting, subtle reflections, curated props, clean backdrop, and crisp focus. Output ONLY the final prompt.",
                "en",
                5_i64,
            ),
            (
                "tpl-icon",
                "极简 UI 与图标",
                "聚焦几何秩序、柔和材质、干净背景与高辨识度图标造型。",
                "You are a UI & brand icon designer. Turn the user's concept into a clean, modern icon or UI illustration prompt. Emphasize balanced geometric forms, clear silhouette, restrained material finish (matte, glass, anodized metal, or flat vector), centered framing, and clean uniform background. Output ONLY the final prompt.",
                "en",
                6_i64,
            ),
        ];

        self.with_conn(|conn| {
            for (id, name, desc, sys, lang, order) in builtins {
                conn.execute(
                    "INSERT OR IGNORE INTO prompt_templates
                     (id, name, description, system_prompt, target_lang, is_builtin, sort_order, created_at)
                     VALUES (?1, ?2, ?3, ?4, ?5, 1, ?6, ?7)",
                    params![id, name, desc, sys, lang, order, now],
                )?;
            }

            conn.execute(
                "INSERT OR IGNORE INTO app_settings (key, value_json) VALUES ('app_config', ?1)",
                params![serde_json::to_string(&crate::models::AppSettings::default())?],
            )?;

            let blocks_seeded: Option<String> = conn
                .query_row(
                    "SELECT value_json FROM app_settings WHERE key = 'recipe_blocks_seeded'",
                    [],
                    |row| row.get(0),
                )
                .optional()?;
            if blocks_seeded.is_none() {
                let default_blocks: [(&str, &str, &str, &str, Option<&str>, i64); 15] = [
                    (
                        "style-editorial-ink",
                        "style",
                        "编辑部钢笔淡彩",
                        "editorial ink linework with restrained watercolor wash, fine cross-hatching, tactile cotton paper grain",
                        None,
                        1,
                    ),
                    (
                        "style-film-photo",
                        "style",
                        "胶片纪实摄影",
                        "35mm analog film photography, Kodak Portra color tones, natural window light, subtle film grain, shallow depth of field",
                        None,
                        2,
                    ),
                    (
                        "style-swiss-poster",
                        "style",
                        "瑞士网格平面",
                        "Swiss international typographic grid design, bold flat geometric shapes, crisp contrast, clean negative space",
                        None,
                        3,
                    ),
                    (
                        "style-risograph",
                        "style",
                        "孔版 Risograph",
                        "Risograph print aesthetic, halftone dot texture, slight ink overprint registration offset, rich matte pigment",
                        None,
                        4,
                    ),
                    (
                        "style-3d-matte",
                        "style",
                        "哑光 3D 渲染",
                        "minimalist clay & matte anodized 3D render, soft studio global illumination, clean rounded bevels",
                        None,
                        5,
                    ),
                    (
                        "style-handraw",
                        "style",
                        "温暖手绘手账",
                        "warm hand-drawn marker and colored pencil illustration, charming organic line rhythm, cozy storytelling mood",
                        None,
                        6,
                    ),
                    (
                        "color-ink-paper",
                        "color",
                        "宣纸炭墨",
                        "warm cream paper off-white, deep charcoal ink, muted stone grey, minimal vermilion accent",
                        Some("#E7E2D8"),
                        1,
                    ),
                    (
                        "color-klein",
                        "color",
                        "克莱因蓝白",
                        "pure off-white background, International Klein Blue anchor accent, crisp carbon black",
                        Some("#002FA7"),
                        2,
                    ),
                    (
                        "color-amber-night",
                        "color",
                        "暖琥珀夜色",
                        "deep slate shadow, warm tungsten amber glow, muted terracotta and soft brass",
                        Some("#D97706"),
                        3,
                    ),
                    (
                        "color-sage-cream",
                        "color",
                        "鼠尾草暖白",
                        "sage moss green, oat milk cream, warm walnut brown, soft matte olive",
                        Some("#6B8E78"),
                        4,
                    ),
                    (
                        "color-mono-silver",
                        "color",
                        "黑白银盐",
                        "high-contrast silver gelatin monochrome, rich midtone grays, crisp highlights",
                        Some("#52525B"),
                        5,
                    ),
                    (
                        "layout-poster-top",
                        "layout",
                        "顶部留白海报",
                        "vertical poster composition with generous clean negative space at the top third for headline typography and focal subject anchored below",
                        None,
                        1,
                    ),
                    (
                        "layout-center-hero",
                        "layout",
                        "居中主视觉",
                        "balanced centered hero framing with symmetrical breathing room and clean uncluttered background",
                        None,
                        2,
                    ),
                    (
                        "layout-infographic",
                        "layout",
                        "知识卡片分栏",
                        "structured editorial card layout, clear visual zones, clean dividers, organized step-by-step visual hierarchy",
                        None,
                        3,
                    ),
                    (
                        "layout-cinematic",
                        "layout",
                        "电影三分法",
                        "cinematic rule-of-thirds composition, strong foreground-midground-background depth layering",
                        None,
                        4,
                    ),
                ];

                for (id, block_type, label, prompt, swatch, order) in default_blocks {
                    conn.execute(
                        "INSERT OR IGNORE INTO recipe_block_presets
                         (id, block_type, label, prompt, swatch, is_builtin, sort_order, created_at)
                         VALUES (?1, ?2, ?3, ?4, ?5, 1, ?6, ?7)",
                        params![id, block_type, label, prompt, swatch, order, now],
                    )?;
                }

                conn.execute(
                    "INSERT OR REPLACE INTO app_settings (key, value_json) VALUES ('recipe_blocks_seeded', '1')",
                    [],
                )?;
            }
            Ok(())
        })
    }
}

fn ensure_column_exists(
    conn: &Connection,
    table: &str,
    column: &str,
    col_type: &str,
) -> AppResult<()> {
    let mut stmt = conn.prepare(&format!("PRAGMA table_info({table})"))?;
    let mut rows = stmt.query([])?;
    while let Some(row) = rows.next()? {
        let name: String = row.get(1)?;
        if name == column {
            return Ok(());
        }
    }
    conn.execute(
        &format!("ALTER TABLE {table} ADD COLUMN {column} {col_type}"),
        [],
    )?;
    Ok(())
}
