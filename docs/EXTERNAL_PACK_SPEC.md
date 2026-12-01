# ImageStudio 外挂素材包标准规范 (`imagestudio-pack` v1)

> 本文档面向**素材包作者**与**自动化 AI Agent**，定义 ImageStudio 通用外挂素材包的目录组织、标准清单格式（`imagestudio-pack.json`）、工作台注入语义、安全边界与打包自检清单。

---

## 1. 设计原则

ImageStudio 采用 **「轻本体 + 零拷贝外挂素材包」** 机制：

- **零拷贝原图**：素材包以普通本地文件夹形式保存在磁盘任意位置，挂载时**不会复制原图**，卸载时**不会删除用户原图**。
- **本地索引与缩略图**：挂载时仅解析清单并写入 SQLite（含 FTS5 全文检索），浏览时按需在 `<data_dir>/pack-thumbs/<pack_id>/` 生成 `320×320` JPEG 缩略图缓存。
- **两种通用组织模式**：
  1. **标准素材包（推荐）**：在素材包根目录提供 `imagestudio-pack.json`，支持完整分类、标签、参考角色、多视角附图、提示词片段、视觉配方积木与 SFW 标记。
  2. **纯图片目录（零配置）**：无清单文件时直接递归扫描图片文件夹，适合快速挂载个人临时参考图集。

---

## 2. 推荐目录结构（标准素材包）

```text
my-creative-pack/
├── imagestudio-pack.json          # 必填：标准清单文件（放在根目录）
└── images/                        # 推荐：所有图片统一放在子目录中
    ├── subjects/
    │   └── hero-01.webp
    ├── poses/
    │   ├── pose-01.webp
    │   └── depth/
    │       └── pose-01.webp       # 可选：深度图等辅助参考图
    ├── clothes/
    │   ├── jacket-01_front.webp   # 可选：多视角命名约定（见第 4 节）
    │   ├── jacket-01_side.webp
    │   └── jacket-01_back.webp
    └── styles/
        └── editorial-ink.png      # 可选：视觉积木预览图
```

> **提示**：根目录放置 `imagestudio-pack.json` 时具有最高识别优先级，内部子目录名称可完全自由组织（不必受限于固定文件夹名）。也兼容根目录使用 `manifest.json`（需包含 `"items": [...]` 数组），但推荐统一命名为 `imagestudio-pack.json`。

---

## 3. 标准清单格式 (`imagestudio-pack.json`)

### 3.1 顶层结构

| 字段 | 类型 | 必填 | 说明 |
| :--- | :--- | :--- | :--- |
| `schema_version` | `number` | 建议 | 规范版本号，当前固定为 `1`（供文档与未来演进识别） |
| `id` | `string` | 建议 | 素材包稳定唯一标识（建议小写字母、数字、短横线，如 `"brand-visual-pack"`）；省略时首次挂载自动生成 UUID |
| `name` | `string` | 建议 | 素材包展示名称；省略或为空时默认使用文件夹名 |
| `version` | `string` | 建议 | 素材包内容版本号（如 `"1.0.0"`） |
| `description` | `string` | 否 | 素材包简介，展示在素材包列表中 |
| `items` | `PackItem[]` | **是** | 素材条目数组 |

### 3.2 条目字段 (`items[]`)

| 字段 | 类型 | 必填 | 默认值 | 参与搜索 | 说明 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `id` | `string` | **是** | — | 否 | 条目在**本包内唯一**的标识（**严禁重复**，见第 6 节） |
| `title` | `string` | **是** | — | **是** | 条目展示标题 |
| `kind` | `string` | 否 | `"reference_image"` | 否 | 条目类型，决定注入创作台的行为（见 3.3） |
| `role` | `string` | 否 | `"general"` | 否 | 参考图角色，决定参考槽位标签与主体守卫语义（见 3.4） |
| `category` | `string` | 否 | `""` | **是** | 一级分类，用于界面分类下拉筛选与排序 |
| `subcategory` | `string` | 否 | `""` | **是** | 二级细分标签（如视角、场景、子风格） |
| `tags` | `string[]` | 否 | `[]` | **是** | 检索关键词数组，在详情弹窗中支持点击按标签筛选 |
| `image_path` | `string` | 视类型而定 | `""` | 否 | 主图相对路径（POSIX `/` 分隔）；`reference_image` 必须提供，`*_block` 可省略 |
| `aux_images` | `string[]` | 否 | `[]` | 否 | 辅助图 / 多视角图相对路径数组，详情弹窗可切换预览并单独「用图」 |
| `prompt_snippet` | `string` | 否 | `""` | **是** | 提示词片段；对 `*_block` 为注入的配方 Prompt，对 `reference_image` 为可复制/自动填充的参考描述 |
| `is_nsfw` | `boolean` | 否 | `false` | 否 | 是否敏感内容；为 `true` 时在默认开启的 SFW 模式下隐藏 |

### 3.3 `kind` 枚举与创作台注入行为

| `kind` 值 | 适用场景 | 点击「用图 / 应用」后的行为 |
| :--- | :--- | :--- |
| `reference_image` | 人像、姿势、服装、场景、产品、构图等参考图 | 加入创作台/套图参考图槽位（按 `role` 自动标记角色）；若创作台「原始想法」为空且条目有 `prompt_snippet`，自动填入原始想法 |
| `style_block` | 画风 / 媒介质感配方 | 应用到创作台「画风积木」（使用 `prompt_snippet`，若为空则回退为 `title`） |
| `color_block` | 配色方案配方 | 应用到创作台「配色积木」（使用 `prompt_snippet`，若为空则回退为 `title`） |
| `layout_block` | 构图 / 版式配方 | 应用到创作台「版式积木」（使用 `prompt_snippet`，若为空则回退为 `title`） |

### 3.4 `role` 枚举与角色含义

| `role` 值 | 界面显示 | 适用场景 |
| :--- | :--- | :--- |
| `subject` | 人像 | 人物长相、IP 角色、核心产品主体（配合 `identityGuard` 锁定主体一致性） |
| `pose` | 姿势 | 人物动作、肢体姿态、机位角度参考 |
| `clothes` | 服装 | 穿搭、服饰款式、配饰材质参考 |
| `style` | 画风 | 画面风格、光影色调、笔触纹理参考 |
| `general` | 通用 | 场景、道具、氛围或未细分参考图 |

---

## 4. `aux_images` 附图命名约定（可选）

当同一条目有多张关联图（例如多视角图、深度图、线稿图）时，放入 `aux_images` 数组，详情弹窗会自动提供切换预览并支持将当前附图单独注入创作台。若路径符合以下约定，界面会自动展示语义化标签：

| 路径规则（大小写不敏感） | 界面自动标签 |
| :--- | :--- |
| 路径包含 `/depth/` 或以 `depth/` 开头 | `深度图` |
| 文件名以 `_front.<ext>` 结尾 | `正面` |
| 文件名以 `_diag.<ext>` 结尾 | `斜侧` |
| 文件名以 `_side.<ext>` 结尾 | `侧面` |
| 文件名以 `_back.<ext>` 结尾 | `背面` |
| 其他命名 | `附图 1`、`附图 2` … |

---

## 5. 完整示例 (`imagestudio-pack.json`)

以下示例涵盖了全部 4 种 `kind`（参考图、画风积木、配色积木、版式积木），可直接作为模板修改：

```json
{
  "schema_version": 1,
  "id": "studio-starter-pack",
  "name": "创作通用参考与风格包",
  "version": "1.0.0",
  "description": "包含主体、姿势、服装多视角参考图，以及常用画风/配色/版式视觉积木",
  "items": [
    {
      "id": "subject-brand-mascot-01",
      "title": "品牌 IP 主角定妆照",
      "kind": "reference_image",
      "role": "subject",
      "category": "角色主体",
      "subcategory": "半身正面",
      "tags": ["角色", "IP", "主视觉", "portrait"],
      "image_path": "images/subjects/hero-01.webp",
      "prompt_snippet": "consistent character portrait, clean studio soft lighting, natural expression",
      "is_nsfw": false
    },
    {
      "id": "pose-street-turn-01",
      "title": "街拍回眸站姿",
      "kind": "reference_image",
      "role": "pose",
      "category": "姿势参考",
      "subcategory": "全身",
      "tags": ["回眸", "站姿", "街拍", "candid"],
      "image_path": "images/poses/pose-01.webp",
      "aux_images": ["images/poses/depth/pose-01.webp"],
      "prompt_snippet": "candid street pose, standing full body, looking back over shoulder",
      "is_nsfw": false
    },
    {
      "id": "clothes-trench-coat-01",
      "title": "卡其色风衣穿搭",
      "kind": "reference_image",
      "role": "clothes",
      "category": "服装穿搭",
      "subcategory": "正面",
      "tags": ["风衣", "通勤", "极简", "outfit"],
      "image_path": "images/clothes/jacket-01_front.webp",
      "aux_images": [
        "images/clothes/jacket-01_side.webp",
        "images/clothes/jacket-01_back.webp"
      ],
      "prompt_snippet": "minimalist khaki trench coat, tailored silhouette, matte cotton twill texture",
      "is_nsfw": false
    },
    {
      "id": "style-editorial-ink",
      "title": "编辑部钢笔淡彩",
      "kind": "style_block",
      "role": "style",
      "category": "画风积木",
      "subcategory": "手绘",
      "tags": ["钢笔", "水彩", "杂志插画", "editorial"],
      "image_path": "images/styles/editorial-ink.png",
      "prompt_snippet": "editorial ink linework with restrained watercolor wash, fine cross-hatching, tactile cotton paper grain",
      "is_nsfw": false
    },
    {
      "id": "color-warm-paper-ink",
      "title": "宣纸炭墨",
      "kind": "color_block",
      "role": "style",
      "category": "配色积木",
      "tags": ["暖白", "炭墨", "朱红点缀"],
      "prompt_snippet": "warm cream paper off-white, deep charcoal ink, muted stone grey, minimal vermilion accent",
      "is_nsfw": false
    },
    {
      "id": "layout-poster-top-space",
      "title": "顶部留白海报版式",
      "kind": "layout_block",
      "role": "general",
      "category": "版式积木",
      "tags": ["海报", "留白", "标题区"],
      "prompt_snippet": "vertical poster composition with generous clean negative space at the top third for headline typography and focal subject anchored below",
      "is_nsfw": false
    }
  ]
}
```

---

## 6. 给人类与 AI Agent 的硬性约束与最佳实践

生成或整理 `imagestudio-pack.json` 时，**必须**满足以下规则，否则会导致挂载失败或条目丢失：

1. **条目 `id` 必须包内唯一**
   - 后端会将 `<pack_id>:<item.id>` 作为 SQLite 主键写入；**任意两条重复的 `id` 会导致整个素材包挂载事务失败**。
   - 建议采用 `<分类前缀>-<名称或序号>`（如 `pose-001`、`style-ink`），且后续增删素材时保持既有 `id` 稳定，便于历史引用和复刻。
2. **图片路径必须真实存在且在根目录内**
   - `image_path` 与 `aux_images` 一律使用**相对素材包根目录的 POSIX 路径**（始终用 `/` 分隔，不带前导 `/` 或 `~`）。
   - 严禁使用 `..` 越出根目录、绝对路径、符号链接指向外部目录，以及 `http(s)://` / `data:` URL。
   - **重要行为**：若某条目的 `image_path` 非空但对应文件不存在（或越权），扫描器会**跳过整条记录**；`aux_images` 中不存在的路径会被自动过滤。
   - 纯文字视觉积木（`style_block` / `color_block` / `layout_block`）若无预览图，可省略 `image_path` 或设为 `""`。
3. **支持的图片格式**
   - 推荐使用 `.webp`、`.png`、`.jpg` / `.jpeg`（亦支持 `.gif`）。
   - 建议单张原图控制在合理分辨率（如长边 `1024–2048px`）以兼顾参考清晰度与缩略图首次解码速度。
4. **JSON 编码要求**
   - 必须为合法 **UTF-8（无 BOM）** JSON，不得包含注释或尾逗号。
5. **分类与检索设计建议（提升 FTS5 搜索体验）**
   - `category` 会作为下拉筛选项并决定默认排序（按 `category ASC, title ASC`），建议一个包内控制在 **3–12 个清晰的一级分类**，不要把每张图设成不同分类。
   - `tags` 建议放入 3–8 个中英文核心词（如风格、主体、场景、构图、光线），避免大段重复句。
   - `prompt_snippet` 建议写**可直接用于生图的干净短语**（英文或中英关键词），避免包含「这是一张……的图片」等废话。
6. **SFW / NSFW 标记**
   - 含裸露、成人向或不宜公开展示的参考图**必须**标注 `"is_nsfw": true`；常规内容设为 `false` 或省略。
7. **增量更新与重新扫描**
   - 更新目录中的图片或修改 `imagestudio-pack.json` 后，在 ImageStudio「外挂素材库」点击对应素材包卡片的 **「重新扫描」** 即可刷新索引（同一目录路径会复用原素材包 ID）。

---

## 7. 纯图片目录模式（零配置备选）

如果只是临时挂载一个本地图片文件夹而不想写 JSON：

- 直接在「外挂素材库」挂载该目录即可（目录根下不存在 `imagestudio-pack.json` 时自动走此模式）。
- 扫描规则：
  - 递归扫描 `.png`、`.jpg`、`.jpeg`、`.webp`、`.gif`（忽略根目录以 `.` 开头的隐藏文件/目录）。
  - 直接父目录名自动作为 `category`（根目录下的图片归入 `未分类`）。
  - 去掉扩展名的文件名自动作为 `title`。
  - 所有条目默认 `kind = "reference_image"`、`role = "general"`、`is_nsfw = false`。

> **何时升级为标准素材包**：只要你需要指定 `role`（人像/姿势/服装/画风）、多视角 `aux_images`、中英文 `tags`、`prompt_snippet`、NSFW 过滤或视觉积木（`style_block` / `color_block` / `layout_block`），就应该在根目录生成 `imagestudio-pack.json`。

---

## 8. 一键自检脚本（交付 / 挂载前推荐运行）

素材包作者或 AI Agent 生成 `imagestudio-pack.json` 后，可在素材包根目录执行以下 Python 脚本校验合规性：

```python
import json, sys
from pathlib import Path

VALID_KINDS = {"reference_image", "style_block", "color_block", "layout_block"}
VALID_ROLES = {"subject", "pose", "clothes", "style", "general"}

root = Path(sys.argv[1] if len(sys.argv) > 1 else ".").resolve()
manifest_path = root / "imagestudio-pack.json"
data = json.loads(manifest_path.read_text(encoding="utf-8"))

errors = []
items = data.get("items")
if not isinstance(items, list) or not items:
    errors.append("顶层缺少非空 items 数组")
    items = []

seen_ids = set()
for idx, item in enumerate(items):
    prefix = f"items[{idx}]"
    item_id = str(item.get("id", "")).strip()
    title = str(item.get("title", "")).strip()
    if not item_id:
        errors.append(f"{prefix}: 缺少 id")
    elif item_id in seen_ids:
        errors.append(f"{prefix}: id 重复 ({item_id})")
    seen_ids.add(item_id)

    if not title:
        errors.append(f"{prefix} ({item_id}): 缺少 title")

    kind = item.get("kind", "reference_image")
    if kind not in VALID_KINDS:
        errors.append(f"{prefix} ({item_id}): 非法 kind={kind!r}")

    role = item.get("role", "general")
    if role not in VALID_ROLES:
        errors.append(f"{prefix} ({item_id}): 非法 role={role!r}")

    img = (item.get("image_path") or "").strip()
    if kind == "reference_image" and not img:
        errors.append(f"{prefix} ({item_id}): reference_image 缺少 image_path")
    for rel in ([img] if img else []) + list(item.get("aux_images") or []):
        if "\\" in rel or rel.startswith("/") or "://" in rel or rel.startswith("data:"):
            errors.append(f"{prefix} ({item_id}): 非法路径格式 {rel!r}")
            continue
        target = (root / rel).resolve()
        if not target.is_file() or not target.is_relative_to(root):
            errors.append(f"{prefix} ({item_id}): 文件不存在或越出根目录 {rel!r}")

if errors:
    print("校验失败:\n- " + "\n- ".join(errors))
    sys.exit(1)
print(f"校验通过: 共 {len(items)} 条素材")
```
