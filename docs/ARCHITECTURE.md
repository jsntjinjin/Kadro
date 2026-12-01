# Kadro 架构设计文档

本文档描述 **Kadro**（原名 ImageStudio，Phase 1 MVP 及 Phase 2/3 演进预留）的整体技术架构、核心模块职责、数据模型与安全边界。

---

## 1. 总体架构

```mermaid
flowchart TB
    subgraph Frontend["前端渲染层 (React 19 + TS + Tailwind v4 + Radix UI + Zustand)"]
        Studio["创作工作台<br/>视觉积木 / Prompt流式完善 / 多轮微调<br/>多角色参考图槽位 / 参数与 extra_body"]
        Series["套图规划工作台<br/>AI拆解 / Style Bible / 并发批量出图 & 导出"]
        PackDrawer["外挂素材包抽屉 & 素材库<br/>@tanstack/react-virtual 万级图库虚拟滚动"]
        Gallery["本地作品库<br/>画廊检索 / 收藏 / 配方详情 / 一键复刻"]
        Settings["设置中心<br/>Provider管理 / 模型绑定 / 模板 / 挂载管理"]
    end

    subgraph Bridge["Tauri v2 IPC & Custom Protocol"]
        Commands["invoke() 强类型命令"]
        Events["Tauri Events (prompt-stream / job-updated / series-page-updated)"]
        Proto["自定义协议 studio:// (vault & packs)"]
    end

    subgraph Backend["Rust 后端 (src-tauri / Tokio)"]
        JobMgr["独立后台 Job 管理器"]
        PromptSvc["Prompt 优化与 Vision 反推服务"]
        SeriesSvc["套图规划与 Semaphore 并发批量引擎"]
        ImageSvc["统一生图调度器"]
        PackEngine["外挂素材包扫描与 FTS5 索引引擎"]
        Vault["FileVault 原图与 WebP 缩略图缓存"]
        DB["SQLite + FTS5 (rusqlite bundled)"]
        Secrets["本地加密密钥存储 (.vault.key + .secrets.enc)"]
    end

    Studio & Series & PackDrawer & Gallery & Settings --> Commands
    Events -.实时推送.-> Studio & Series & PackDrawer & Gallery
    Proto -.本地图片流.-> Studio & Series & PackDrawer & Gallery
    Commands --> JobMgr & PackEngine & DB
    JobMgr --> PromptSvc & ImageSvc & SeriesSvc
    SeriesSvc --> ImageSvc
    ImageSvc --> Vault
    PromptSvc & ImageSvc & SeriesSvc --> Secrets
    PackEngine --> DB & Vault
    Proto --> Vault & PackEngine
```

---

## 2. Rust 后端模块说明 (`src-tauri/src/`)

| 模块 | 职责说明 |
| :--- | :--- |
| `models.rs` / `error.rs` | 全量前后端共享 Serde 数据结构与统一可序列化错误类型 `AppError`。 |
| `db/mod.rs` | SQLite 初始化（WAL 模式 + 外键约束）、表结构迁移、默认设置与 6 套内置 Prompt 润色模板初始化。 |
| `db/repo_providers.rs` | 渠道（Provider）、模型（Model）、全局设置与提示词模板 CRUD。 |
| `db/repo_generations.rs` | 生成任务与资产配方读写、按 `series_page_id` 关联套图页、关键词与收藏筛选、一键复刻完整上下文查询；删除资产时同步维护 `series_pages` 的版本回退。 |
| `db/repo_packs.rs` | 外挂素材包注册、事务批量写入条目、SQLite FTS5 全文检索与类目聚合。 |
| `db/repo_series.rs` | 套图项目 (`series_projects`) 与分镜页面 (`series_pages`) CRUD、全量套图及历史版本 (`history_assets`) 查询、切换当前采用版本 (`set_series_page_active_asset`)、重排与状态更新。 |
| `storage/secrets.rs` | 基于独立随机 32 字节 `.vault.key` + SHA-256 密钥流加密存储 API Key（Unix `0600` 权限，避免未签名开发版弹出系统钥匙串授权窗口）。 |
| `storage/vault.rs` | 管理 `<data_dir>/vault/{assets,thumbs,refs}` 与 `<data_dir>/pack-thumbs`：原图原子落盘、参考图 SHA-256 去重归档、WebP 缩略图生成与路径穿越防御。 |
| `storage/protocol.rs` | 实现 `studio://` 自定义协议，安全映射 `/vault/...`、`/pack-image/...`、`/pack-thumb/...` 并附带准确的 `Content-Type` 与 `Cache-Control`。 |
| `services/http.rs` | 封装 `reqwest` OpenAI 兼容客户端，兼容带 `/v1` 与不带 `/v1` 的 Base URL 规范化及自定义 Header 注入。 |
| `services/prompt_service.rs` | 构建视觉积木上下文与多角色 `identityGuard` 约束；处理 `/chat/completions` SSE 流式增量解析与 Vision 看图反推。 |
| `services/image_extractor.rs` | 统一提取 `/images/generations` 的 `b64_json`/`url` 以及 `/chat/completions` 中的 Markdown 图片、Data URI 与多模态数组块；深度合并 `extra_body`。 |
| `services/image_service.rs` | 按模型协议与参考图情况自动路由至 `generations`、`edits`（multipart 或 JSON refs）或 `chat_completions`，并下载落盘远端图片。 |
| `services/job_manager.rs` | 基于 `tokio` + `CancellationToken` 的后台任务调度器，脱离页面切换生命周期运行。 |
| `services/pack_scanner.rs` | 自动识别并扫描 4 类外挂素材包，生成结构化索引与 FTS5 检索记录。 |
| `services/series_service.rs` | 套图 AI 规划（结构化 JSON 提取）、全局 `style_bible` 与多图合并、`tokio::sync::Semaphore` 并发批量生图（`series-page-updated` 实时推送）与编号导出。 |

---

## 3. SQLite 核心表结构

- `providers`：API 渠道与预设类型（Key 仅存引用键，实际密钥加密存于本地 `.secrets.enc`）。
- `models`：模型注册表，区分 `prompt_llm` 与 `image_gen`，并记录 `supports_vision`、`supports_edit`、`image_protocol`、`edit_transport`。
- `prompt_templates`：内置与自定义 Prompt 完善系统指令模板。
- `generations`：记录单次创作完整配方（`raw_prompt`、`refined_prompt`、`negative_prompt`、`recipe_blocks_json`、`identity_guard_enabled`、`prompt_turns_json`、`params_json`、`reference_images_json`），以及可选外键 `series_page_id` 关联所属套图分镜页。
- `assets`：生成产物记录，通过 `series_page_id`（`ON DELETE SET NULL`）与 `series_pages` 建立 0..N 历史出图归属关系，并预留 `asset_type`（`image` | `html_deck` | `poster_doc`）与 `poster_doc_json` 供后续扩展。
- `asset_packs` / `pack_items` / `pack_items_fts`：外挂素材包元数据与 FTS5 虚拟检索表。
- `series_projects` / `series_pages`：套图规划项目（全局画风圣经、全局参考图、并发参数）与逐页分镜状态；每次基于已有分镜再次「AI 规划套图」时自动新建 `series_projects` 保留历史规划，未生成图片的套图与页面也会完整呈现在套图工作台与作品库中。

---

## 4. 安全与跨平台设计要点

1. **跨平台自定义协议 URL**：Tauri v2 在 macOS/Linux 上使用 `studio://localhost/...`，在 Windows WebView2 中使用 `http://studio.localhost/...`。前端统一通过 `buildStudioUrl()` 根据运行平台生成。
2. **路径穿越防护**：所有通过 `studio://` 访问外部素材包或内部资产的请求，必须先经 `canonicalize()` 并校验是否位于对应授权根目录之内，否则直接返回 `403 Forbidden`。
3. **非阻塞异步 Job**：所有流式 Prompt 润色与图片生成均在 Rust `tokio` 异步任务中运行，用户切换工作台、作品库或设置页不会中断任务。

---

## 5. 后续演进路线（Phase 2 / Phase 3）

- **Phase 2**：套图规划与批量生成（已实现）、多模型并行出图对比、标准 `SKILL.md` 插件运行时（支持 `guizang-ppt-skill` 等技能，按需调用本机 Node/Bun）。
- **Phase 3**：基于前端画布（Konva/LeaferJS）与 `assets.poster_doc_json` 的多图层海报编辑器 + 局部涂抹重绘（Inpainting Mask）+ Rust 侧 `tiny-skia` / `resvg` + `fontdb` 跨端 100% 一致高清 PNG/PDF 导出。
