# ImageStudio 外挂素材包规范 (`EXTERNAL_PACK_SPEC`)

ImageStudio 采用 **「轻本体 + 零拷贝外挂素材包」** 设计：海量姿势图、服装图、人像参考与画风模板不打入安装包，而是保留在用户本地磁盘目录，挂载后由 Rust 扫描建索引并按需生成缩略图。

---

## 1. 支持的 4 种自动识别格式

在「外挂素材库」点击 **挂载本地目录** 时，扫描器按以下优先级自动识别目录类型：

1. **`imagestudio`（标准扩展包）**：根目录存在 `imagestudio-pack.json`（或含 `items` 字段的 `manifest.json`）。
2. **`ai_pose_gallery`**：存在 `data/`（内含 `.json` 索引）和 `img/` 目录，直接兼容 `anhao/ai-pose-gallery-zh` 等三合一姿势/服装/人像图库。
3. **`handraw_style`**：存在 `assets/styles.json`、`assets/colors.json` 或 `assets/layouts.json`，自动将画风/配色/版式导入为工作台视觉积木与参考条目。
4. **`generic_folder`（通用图片目录）**：未匹配以上清单的任意文件夹，递归扫描 `.png` / `.jpg` / `.jpeg` / `.webp`，自动将直接父目录名作为 `category`，文件名作为 `title`。

---

## 2. 标准清单格式 (`imagestudio-pack.json`)

```json
{
  "schema_version": 1,
  "id": "my-studio-pose-pack",
  "name": "人像与街拍姿势参考库",
  "version": "1.0.0",
  "description": "常用站姿、坐姿与复古穿搭参考包",
  "items": [
    {
      "id": "pose-street-001",
      "title": "街拍回眸站姿",
      "kind": "reference_image",
      "role": "pose",
      "category": "站姿",
      "subcategory": "街拍",
      "tags": ["回眸", "全身", "自然光"],
      "image_path": "img/poses/street-001.webp",
      "aux_images": ["img/depth/street-001-depth.webp"],
      "prompt_snippet": "natural candid street photography pose, subject looking back over shoulder",
      "is_nsfw": false
    },
    {
      "id": "style-editorial-ink",
      "title": "编辑部暖调手绘",
      "kind": "style_block",
      "role": "style",
      "category": "手绘插画",
      "tags": ["墨线", "水彩", "杂志感"],
      "image_path": "img/styles/editorial-ink.png",
      "prompt_snippet": "editorial ink linework with warm muted watercolor wash, textured paper grain",
      "is_nsfw": false
    }
  ]
}
```

### 字段说明

| 字段 | 必填 | 可选值 / 说明 |
| :--- | :--- | :--- |
| `id` | 是 | 条目在包内的唯一标识 |
| `title` | 是 | 展示标题（参与全文检索） |
| `kind` | 否 | `reference_image`（默认）\| `style_block` \| `color_block` \| `layout_block` |
| `role` | 否 | `subject` \| `pose` \| `clothes` \| `style` \| `general`（默认 `general`） |
| `category` / `subcategory` | 否 | 一级/二级分类名称 |
| `tags` | 否 | 字符串数组，参与 FTS5 检索 |
| `image_path` | 否 | 相对素材包根目录的图片路径（禁止 `..` 越权路径） |
| `aux_images` | 否 | 辅助图相对路径列表（如深度图、线稿图） |
| `prompt_snippet` | 否 | 注入工作台时自动附加或推荐的提示词片段 |
| `is_nsfw` | 否 | 默认 `false`；为 `true` 时在默认 SFW 模式下隐藏 |

---

## 3. 缩略图与安全策略

- **零拷贝原图**：挂载不会复制素材包原图，仅将索引存入 SQLite，并在 `<data_dir>/pack-thumbs/<pack_id>/` 中按需缓存 320px 宽的 WebP 缩略图。
- **路径安全**：所有相对路径在读取前都会经过 `canonicalize()` 校验并确保严格位于已挂载 `root_path` 之下，任何越权路径将被忽略或拒绝。
- **更新索引**：当本地素材文件夹新增或删除文件后，点击素材包卡片上的「重新扫描」即可增量刷新索引。
