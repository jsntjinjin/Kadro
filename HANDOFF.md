# HANDOFF.md

> 本文档记录 **Kadro**（原名 ImageStudio）当前迭代的真实状态与交接快照；项目长期规范与目录地图请见 [AGENTS.md](./AGENTS.md)。
> 最后更新：2026-12-03

---

## 1. 当前版本与测试基线

- **项目名称 / 标识**：`Kadro`（`package.json`: `kadro`，`Cargo.toml`: `kadro` / `kadro_lib`，`tauri.conf.json`: `identifier = com.kadro.app`）
- **项目版本**：`0.2.0`（`package.json` / `src-tauri/Cargo.toml` / `src-tauri/tauri.conf.json`）
- **版本控制状态**：已接入 GitHub 仓库（`https://github.com/jsntjinjin/Kadro.git`，`main` 分支）。
- **验证状态（2026-12-03 实测全部通过）**：
  - `pnpm typecheck`：0 errors
  - `pnpm test`：1 test file，**35 / 35 passed**（`src/lib/__tests__/utils.test.ts`）
  - `pnpm build`：通过
  - `cargo test --manifest-path src-tauri/Cargo.toml`：**38 / 38 passed**

---

## 2. 已实现核心功能清单

1. **渠道与模型配置（`settings`）**
   - OpenAI / OneAPI / OpenRouter / SiliconFlow / 自定义 OpenAI 兼容渠道预设；连通性测试、`/v1/models` 拉取、Prompt 模型与生图模型解耦绑定。
   - API Key 本地加密存储（`.vault.key` + `.secrets.enc`，Unix `0600` 权限）。
   - 主题切换（暗/亮）、UI 字号档位（`compact` / `standard` / `comfortable`）、默认 Prompt 语言、**中/英双语界面切换**（`ui_language`: `system` / `zh-CN` / `en`，含左侧边栏快捷切换与设置页选择器，并与生图 Prompt 输出语言 `default_prompt_lang` 独立解耦；支持原生 macOS 菜单与桌面托盘菜单实时切换、后端错误与任务标签本地化、以及英文版外挂素材包规范 `docs/EXTERNAL_PACK_SPEC.en.md`）、默认并发数、SFW 过滤开关。
   - **自定义数据目录迁移**：支持切换自定义目录、回退默认目录、无损复制 `kadro.db` / 密钥 / `vault/` / `pack-thumbs/`、自动备份目标旧库（`backups/pre-migrate-*`），以及目录失效时保留配置并自动回退默认目录。
2. **创作台（`studio`）**
   - 流式 Prompt 润色（6 套内置可编辑模板）+ 侧边多轮对话微调 + 版本快照回退。
   - 视觉配方积木（画风 / 配色 / 版式持久化在 `recipe_block_presets` 表，可增删改）+ 纯宽高比社媒尺寸预设同步。
   - 多角色参考图槽位（`subject` / `pose` / `clothes` / `style` / `general`）、Vision 看图反推与 `identityGuard` 主体守卫。
   - 统一生图路由：`images/generations`、`images/edits`（`multipart` / `json_refs`）、`chat/completions`（Markdown / Data URI / 多模态块提取）及自定义 `extra_body` 深度合并。
3. **套图规划与批量生图（`series`）**
   - 5 种套图类型（小红书 / 知识卡片 / 教程 / 漫画 / 电商），AI 结构化拆解多页方案并生成全局 **Style Bible**。
   - 全局参考图 + 单页参考图（支持从外挂素材包挑选）、`Semaphore` 并发批量生图、单页历史版本（`history_assets`）切换与级联删除摘要、一键编号文件夹导出。
   - 再次对已有分镜执行「AI 规划套图」时自动新建 `series_projects` 保留历史规划。
4. **本地作品库（`gallery`）**
   - 原图与 WebP 缩略图本地落盘；支持搜索、收藏、近 3 天筛选、套图堆叠/展开、连续灯箱浏览。
   - 支持**一键复刻（Remix）**回创作台并追踪 `source_generation_id`（删除中间代记录时自动将子记录重挂至祖先）。
   - 支持未生成/失败草稿记录展示与一键重新生成，删除单张资产时保留其未生成配方记录。
5. **灵感模板库（`inspirations`）**
   - 收藏示例图与 Prompt，支持本地路径或 Base64 粘贴归档（上限 25MB）、**多张示例图**（`sample_images_json`，支持多选/拖拽/连贴、设为封面、卡片内翻页与套用时多选复用）、多参考图列表、收藏与使用次数统计。
   - 支持 `{{变量}}` 参数化模板、AI 自动提取标题/分类/标签/变量，以及一键套用（替换或追加）到创作台。
6. **零拷贝外挂素材库（`packs`）**
   - 支持挂载本地目录，标准格式以 `kadro-pack.json` 为主（完整通用规范见 [docs/EXTERNAL_PACK_SPEC.md](./docs/EXTERNAL_PACK_SPEC.md)，左侧边栏底部内置「素材包制作规范」查看与一键复制弹窗），同时兼容 `manifest.json` 及普通图片目录。
   - SQLite FTS5 全文搜索、按需并发生成 320px JPEG 缩略图缓存、SFW 过滤、虚拟滚动与创作台右侧快捷抽屉。

---

## 3. 文档同步与维护注意事项

- **历史文档滞后**：`README.md` 与 `docs/ARCHITECTURE.md` 尚未补充后期新增的「灵感模板库（`inspirations`）」「配方积木持久化（`recipe_block_presets`）」「自定义存储目录迁移（`storage/location.rs`）」与「复刻谱系（`source_generation_id`）」。接手时请以代码与 [AGENTS.md](./AGENTS.md) 为准。
- **代码分析参考**：`.archify/` 目录下存有 2026-11-28 生成的架构图与静态分析报告（Rust 0 errors / 2 warnings；TS 0 errors / 18 warnings，主要为少量大函数嵌套深度提示，如 `services/pack_scanner.rs` 的 `scan_ai_pose_gallery`）。
- **沙箱 / 环境提示**：部分受限环境运行 `pnpm` 时可能打印读取 `~/.npmrc` 的 `EPERM` 警告，不影响 `typecheck` / `test` / `build` 执行结果。

---

## 4. 后续规划参考（来自 `docs/ARCHITECTURE.md`）

- **Phase 2 剩余方向**：多模型并行出图对比、标准 `SKILL.md` 插件运行时。
- **Phase 3 远期方向**：基于前端画布与 `assets.poster_doc_json` 的多图层海报编辑器、局部涂抹重绘（Inpainting Mask）、Rust 侧 `tiny-skia` / `resvg` + `fontdb` 高清 PNG/PDF 导出。
- **当前待办（由用户补充）**：
  - [ ] _(暂无未完成中断任务，等待下一项需求指令)_
