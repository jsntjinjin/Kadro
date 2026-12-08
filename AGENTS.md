# AGENTS.md

本项目为 **Kadro**（原名 ImageStudio）—— 基于 **Tauri v2（Rust + React 19 + TypeScript + Tailwind CSS v4 + Zustand）** 的跨平台（macOS / Windows）AI 图片创作工作台。

> **接手开发前**：请先阅读根目录的 [HANDOFF.md](./HANDOFF.md) 获取当前阶段状态、最新测试基线与待办事项；详细架构与素材包协议见 [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md) 与 [docs/EXTERNAL_PACK_SPEC.md](./docs/EXTERNAL_PACK_SPEC.md)。

---

## 1. 快速命令

```bash
# 安装前端依赖
pnpm install

# 启动本地开发（Vite 端口 1420 + Tauri 桌面窗口）
pnpm tauri dev

# 前端类型检查与单元测试（改动 src/ 后必跑）
pnpm typecheck && pnpm test

# 前端生产构建校验
pnpm build

# Rust 后端单元测试（改动 src-tauri/ 后必跑）
cargo test --manifest-path src-tauri/Cargo.toml

# 桌面端打包
pnpm tauri build
```

---

## 2. 项目目录地图

### 前端（`src/`，路径别名 `@/` -> `src/`）

| 路径 | 职责 |
| :--- | :--- |
| `src/App.tsx` | 顶层入口：初始化 bootstrap、订阅 Tauri 后台事件、按 `activeTab` 切换 6 个主视图 |
| `src/types/index.ts` | 全量前端 TypeScript 类型定义（必须与 `src-tauri/src/models.rs` 严格对齐） |
| `src/lib/tauri-api.ts` | 所有 Tauri `invoke` 命令封装、事件监听封装、跨平台 `studio://` URL 构造器 |
| `src/lib/presets.ts` | 渠道预设、比例/尺寸预设（纯宽高比，不含像素尺寸）、套图类型与角色标签 |
| `src/lib/gallery-grouping.ts` | 作品库分组/堆叠（套图堆叠、单图、未生成草稿、连续灯箱导航） |
| `src/lib/inspiration-template.ts` | 灵感模板 `{{变量}}` 解析、渲染与 JSON 规范化 |
| `src/lib/masonry.ts` | 响应式瀑布流列数与高度估算分布 |
| `src/stores/` | 6 个 Zustand Store：`studioStore`、`seriesStore`、`galleryStore`、`inspirationStore`、`packStore`、`settingsStore` |
| `src/components/studio/` | 创作台（配方积木栏、参考图槽位、Prompt 工作台、多轮微调抽屉、素材包快捷抽屉、参数面板） |
| `src/components/series/` | 套图规划与批量生成工作台（AI 拆解、Style Bible、单页卡片与多版本历史） |
| `src/components/gallery/` | 本地作品库画廊、检索/收藏、大图灯箱、配方复刻（Remix）与失败重试 |
| `src/components/inspirations/` | 灵感模板库（图片归档、AI 提取 `{{变量}}` 模板、套用至创作台） |
| `src/components/packs/` | 零拷贝外挂素材库浏览（`@tanstack/react-virtual` 虚拟滚动）与详情弹窗 |
| `src/components/settings/` | 渠道/模型/模板/配方积木配置、主题字号与自定义存储目录迁移 |
| `src/components/ui/` | Radix UI + Tailwind 封装基础组件（`Button`、`Dialog`、`MasonryGrid`、`Primitives`） |

### Rust 后端（`src-tauri/src/`）

| 路径 | 职责 |
| :--- | :--- |
| `lib.rs` | `AppState` 初始化、注册 `studio://` 自定义协议与全部 Tauri `invoke_handler` 命令 |
| `models.rs` / `error.rs` | 前后端共享 Serde 结构体与统一 `AppError` / `AppResult` |
| `commands/` | 按业务拆分的 IPC 命令层：`providers`、`prompt`、`images`、`gallery`、`inspirations`、`packs`、`series` |
| `db/mod.rs` | SQLite（WAL + 外键约束）初始化、渐进式列迁移（`ensure_column_exists`）、默认模板与配方积木种子 |
| `db/repo_*.rs` | 5 个仓储：`repo_providers`、`repo_generations`、`repo_series`、`repo_packs`（FTS5）、`repo_inspirations` |
| `services/image_service.rs` | 统一生图路由：`images/generations`、`images/edits`（`multipart` / `json_refs`）、`chat/completions` |
| `services/image_extractor.rs` | 响应图像提取（`b64_json` / `url` / Markdown 图片 / Data URI / 多模态块）与 `extra_body` 合并 |
| `services/prompt_service.rs` | Prompt 润色/微调 SSE 流式解析、Vision 看图反推、`identityGuard` 构建、灵感模板 AI 提取 |
| `services/series_service.rs` | 套图 AI 结构化规划、Style Bible 拼装、`Semaphore` 并发批量生图与编号文件夹导出 |
| `services/job_manager.rs` | 基于 `tokio` + `CancellationToken` 的后台任务调度（脱离前端视图切换生命周期） |
| `services/pack_scanner.rs` | 4 类外挂素材包识别扫描与 FTS5 索引构建 |
| `services/http.rs` | OpenAI 兼容 `reqwest` 客户端封装与 Base URL `/v1` 规范化 |
| `storage/vault.rs` | `<data_dir>/vault/{assets,thumbs,refs}` 与 `pack-thumbs` 管理、SHA-256 去重与 WebP 缩略图 |
| `storage/protocol.rs` | `studio://` 异步协议处理器（`/vault/...`、`/pack-image/...`、`/pack-thumb/...`） |
| `storage/secrets.rs` | 本地加密 API Key 存储（`.vault.key` + `.secrets.enc`，Unix `0600` 权限，避免开发版系统钥匙串弹窗） |
| `storage/location.rs` | 自定义数据目录解析、无损迁移、目标备份（`backups/pre-migrate-*`）与不可用自动回退 |

---

## 3. 必须遵守的架构约定与红线

1. **前后端契约三端同步**
   - 新增或修改 Tauri 命令时，必须同步更新：
     1. `src-tauri/src/commands/*.rs` 与 `src-tauri/src/lib.rs`（`generate_handler!`）
     2. `src-tauri/src/models.rs`（Serde 字段）
     3. `src/types/index.ts` 与 `src/lib/tauri-api.ts`（注意 Tauri v2 默认把 Rust 的 `snake_case` 参数名在 JS 端映射为 `camelCase`，而结构体内部字段保持 `snake_case`）
2. **Tauri 实时事件名不可随意更改**
   - 现有全局事件由 `src/App.tsx` 统一监听：`prompt-stream`、`job-updated`、`series-page-updated`。所有长耗时操作必须在 Rust `tokio` 后台运行并通过 `JobManager` 注册取消令牌。
3. **跨平台 `studio://` 协议与 CSP**
   - 前端**禁止**硬编码 `studio://localhost/...` 或直接拼接本地文件路径显示图片；一律使用 `src/lib/tauri-api.ts` 中的 `buildStudioUrl` / `vaultAssetUrl` / `packThumbUrl` / `packImageUrl` / `referenceSlot*Url`（macOS/Linux 用 `studio://localhost/...`，Windows WebView2 用 `http://studio.localhost/...`）。
   - CSP 定义在 `src-tauri/tauri.conf.json`，如新增资源协议需同步检查 `app.security.csp`。
4. **文件访问安全边界**
   - `storage/protocol.rs` 和 `storage/vault.rs` 访问本地文件前必须通过 `canonicalize()` 校验路径位于授权根目录内，严禁绕过 `FileVault::resolve_safe_path` / `resolve_vault_file`。
   - API Key 严禁明文写入 SQLite 或日志，必须经 `SecretStore` 读写。
5. **SQLite 兼容性与渐进式迁移**
   - 现有用户本地库可能处于旧 schema，新增表用 `CREATE TABLE IF NOT EXISTS`，给已有表加列必须通过 `db/mod.rs` 中的 `ensure_column_exists` 兼容旧库，并注意 `storage/location.rs` 切换数据目录后会调用 `Database::reopen`。
6. **数据与参考图不可丢失**
   - 生成图片必须下载/解码落盘至 `vault/`，不依赖远端临时 URL。
   - 本地上传的参考图在生图前需归档至 `vault/refs/`（SHA-256 去重），确保作品库「一键复刻（Remix）」长期有效。
7. **比例预设与状态重置约束**
   - 创作台尺寸预设使用纯宽高比字符串（如 `"3:4"`、`"16:9"`），并通过 `normalizeAspectRatioSize` / `syncRecipeSocialSize` 保持 `size` 与 `recipeBlocks.social_size_*` 同步。
   - `studioStore` 的 `applyInspirationToStudio`（`replace` 模式）、`resetStudio`、`remixFromGeneration` 均有明确的状态清理语义和对应单测，改动前先看 `src/lib/__tests__/utils.test.ts`。

---

## 4. 测试与交付要求

- **改前端代码**：必须运行 `pnpm typecheck && pnpm test`，新增纯函数或 Store 逻辑时在 `src/lib/__tests__/utils.test.ts` 补充测试。
- **改 Rust 代码**：必须运行 `cargo test --manifest-path src-tauri/Cargo.toml`，新增协议解析、仓储查询、目录迁移等逻辑时在 `src-tauri/src/tests.rs` 补充测试。
- **UI 文案与多语言（i18n）**：面向用户的界面文案、错误提示、原生菜单/托盘及 AI 模板提取同时支持 **简体中文（`zh-CN`）与英文（`en`）**；所有前端界面文案统一收口至 `src/i18n/`（`src/i18n/locales/en/*.ts` 以 `zh-CN` 字典键为强类型约束，确保双语键严格对齐；内置模板/积木展示通过 `src/i18n/domainHelpers.ts` 映射，后台错误通过 `src/i18n/errorTranslator.ts` 转换；Prompt 润色系统指令本身保留英文以保证模型效果）。
- **交接同步**：完成阶段性大功能、架构调整或未收尾工作后，请更新 [HANDOFF.md](./HANDOFF.md)。
