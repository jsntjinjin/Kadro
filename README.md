# Kadro

跨平台（Windows / macOS）轻量级 AI 图片创作工作台，基于 **Tauri v2（Rust + React 19 + TypeScript）** 构建，聚焦「**OpenAI 兼容协议生图 + Prompt 协议级完善 + 灵感模板库 + 外挂参考素材包 + 本地配方复刻**」。

## 核心特性

- **统一 OpenAI 兼容协议引擎**
  - 原生支持 `POST /v1/images/generations`（文生图）、`POST /v1/images/edits`（参考图编辑，支持 `multipart/form-data` 与 JSON `reference_images` 双传输模式）以及 `POST /v1/chat/completions`（兼容返回 Markdown 图片链接、Base64 Data URI 或多模态图块的代理端点）。
  - 支持任意自定义 JSON `extra_body` 透传（如 `resolution`、`quality`、`background`、`complexity`、`aspect_ratio`、`seed` 等）。
  - 内置快捷渠道预设：OpenAI、OneAPI/NewAPI、OpenRouter、硅基流动（SiliconFlow）及自定义 OpenAI 兼容渠道，支持连通性测试与 `/v1/models` 一键拉取。
- **Prompt 完善工作室**
  - 将「Prompt 完善模型（Chat LLM）」与「生图模型」解耦绑定。
  - **视觉配方积木**：内置画风、配色、版式与常见社媒尺寸（小红书 3:4、公众号封面、9:16 竖版海报、1:1、16:9、21:9）积木，点击即拼装，告别死记硬背。
  - **流式一键完善 + 多轮对话微调**：内置 6 套可编辑润色模板，支持流式输出、版本历史回退与侧边多轮对话微调。
  - **看图反推（Vision）与 `identityGuard` 主体守卫**：拖入参考图可标记角色（主体/人物、姿势、服装、风格、通用），一键反推 Prompt，并在生图时自动追加角色锁定指令。
- **零拷贝外挂素材包引擎**
  - 主程序不打包海量图片，保持轻量化；支持挂载任意本地文件夹作为外挂素材库。
  - 标准格式采用 `kadro-pack.json`（完整规范见 [docs/EXTERNAL_PACK_SPEC.md](./docs/EXTERNAL_PACK_SPEC.md)），并兼容 `manifest.json` 及任意普通图片文件夹。
  - Rust 侧建立 SQLite FTS5 全文索引并按需生成 WebP 缩略图缓存，前端通过虚拟滚动流畅浏览万级素材，一键注入参考图槽位或画风积木。
  - 默认开启 **SFW 安全过滤模式**。
- **套图规划与批量生成（Series Planner）**
  - 输入一句话主题与类型（小红书图文 / 知识卡片 / 步骤教程 / 漫画分镜 / 电商套图），AI 自动拆解为结构化多页方案并生成全局 **Style Bible（画风圣经）** 锁定风格与主角特征。
  - 支持全局参考图 + 单页专属参考图（可直接从外挂素材包挑姿势/服装），利用 `tokio::sync::Semaphore` 控制 1~4 路并发后台批量出图，并支持一键批量导出编号成品文件夹。
- **本地作品库与配方复刻**
  - 所有生图自动下载/解码落盘（不依赖容易过期的远端临时 URL），SQLite 记录完整创作配方。
  - 支持关键词检索、收藏筛选、大图灯箱、**一键复刻配方**回工作台、设为参考图继续编辑、导出原图与文件管理器定位。
- **本地加密密钥存储**
  - API Key 使用应用数据目录下独立随机主密钥（`0600` 权限）加密保存，本地调试与运行无系统钥匙串弹窗干扰。

## 文档索引

- 架构设计与数据模型：[docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md)
- 外挂素材包规范：[docs/EXTERNAL_PACK_SPEC.md](./docs/EXTERNAL_PACK_SPEC.md)

## 本地开发与构建

### 环境要求

- **Node.js** `>= 20` & **pnpm** `>= 9`
- **Rust** `>= 1.77` & Cargo
- **macOS**：Xcode Command Line Tools
- **Windows**：Microsoft Visual Studio C++ Build Tools & WebView2（Win10/11 通常已预装）

### 常用命令

```bash
# 安装前端依赖
pnpm install

# 启动开发环境（Vite + Tauri 桌面窗口）
pnpm tauri dev

# 运行前端类型检查与单元测试
pnpm typecheck && pnpm test

# 运行 Rust 后端单元测试
cargo test --manifest-path src-tauri/Cargo.toml

# 构建生产安装包（macOS .dmg/.app 或 Windows .exe/.msi）
pnpm tauri build
```

## 快速上手

1. **配置渠道与模型**：打开「设置」→「渠道配置」，选择 **OpenAI**、**OneAPI** 或 **自定义 OpenAI 兼容服务**，填写 Base URL 与 API Key，点击「测试连接」并「拉取模型」，分别绑定默认 **Prompt 模型**与**生图模型**。
2. **挂载外挂素材包（可选）**：打开「外挂素材库」→「挂载本地目录」，选择你的本地参考图文件夹（或克隆好的 `ai-pose-gallery-zh` 目录），等待秒级索引完成即可在创作台右侧抽屉随时调用。
3. **创作与复刻**：在「创作台」输入想法、点选视觉积木、点击「AI 完善 Prompt」，需要调整时展开「多轮微调」，确认后点击「生成图片」。成品会自动存入「作品库」，随时可点击「一键复刻配方」。
4. **套图规划与批量出图**：切换到「套图」页面，新建项目并输入一句话主题（如「雨天街拍姿势指南，6 张」），点击「AI 规划套图」，按需微调每页文案、Prompt 与参考图后，点击「批量生成未完成页」即可并发出图并批量导出。
