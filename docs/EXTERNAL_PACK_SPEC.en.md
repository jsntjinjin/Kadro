# Kadro External Asset Pack Specification (`kadro-pack` v1)

> Written for **asset pack authors** and **automation AI agents**, this specification defines the folder layout, manifest schema (`kadro-pack.json`), studio injection semantics, security boundaries, and validation checklist for Kadro external asset packs.

---

## 1. Design Principles

Kadro uses a **"Lightweight App + Zero-Copy External Asset Pack"** architecture:

- **Zero-Copy Originals**: Asset packs live as ordinary folders anywhere on disk. Mounting **never copies** your original files, and unmounting **never deletes** them.
- **Local Index & Thumbnails**: Mounting parses the manifest into SQLite (with FTS5 full-text search) and generates on-demand `320×320` JPEG thumbnail caches inside `<data_dir>/pack-thumbs/<pack_id>/`.
- **Two Supported Modes**:
  1. **Standard Asset Pack (Recommended)**: Provide `kadro-pack.json` at the pack root for categories, tags, reference roles, multi-view auxiliary images, prompt snippets, visual recipe blocks, and SFW flags.
  2. **Plain Image Folder (Zero Config)**: Folders without a manifest are recursively scanned for images — ideal for mounting personal reference folders quickly.

---

## 2. Recommended Directory Structure (Standard Pack)

```text
my-creative-pack/
├── kadro-pack.json                # Required: standard manifest at root
└── images/                        # Recommended: organize all images in subfolders
    ├── subjects/
    │   └── hero-01.webp
    ├── poses/
    │   ├── pose-01.webp
    │   └── depth/
    │       └── pose-01.webp       # Optional: depth map or aux reference
    ├── clothes/
    │   ├── jacket-01_front.webp   # Optional: multi-view naming (see Section 4)
    │   ├── jacket-01_side.webp
    │   └── jacket-01_back.webp
    └── styles/
        └── editorial-ink.png      # Optional: preview image for visual block
```

> **Tip**: `kadro-pack.json` at the root has the highest detection priority, and internal subfolder names are completely flexible. A `manifest.json` containing `"items": [...]` is also supported, though `kadro-pack.json` is recommended.

---

## 3. Manifest Schema (`kadro-pack.json`)

### 3.1 Top-Level Fields

| Field | Type | Required | Description |
| :--- | :--- | :--- | :--- |
| `schema_version` | `number` | Recommended | Spec version, currently `1` |
| `id` | `string` | Recommended | Stable unique pack ID (lowercase letters, digits, hyphens, e.g. `"brand-visual-pack"`); auto-generated UUID if omitted |
| `name` | `string` | Recommended | Display name; defaults to the folder name if omitted |
| `version` | `string` | Recommended | Content version string (e.g. `"1.0.0"`) |
| `description` | `string` | No | Short summary displayed in the Asset Packs sidebar |
| `items` | `PackItem[]` | **Yes** | Array of pack items |

### 3.2 Item Fields (`items[]`)

| Field | Type | Required | Default | Indexed | Description |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `id` | `string` | **Yes** | — | No | Unique item ID within **this pack** (**duplicates prohibited**, see Section 6) |
| `title` | `string` | **Yes** | — | **Yes** | Display title of the item |
| `kind` | `string` | No | `"reference_image"` | No | Item kind controlling Studio injection behavior (see 3.3) |
| `role` | `string` | No | `"general"` | No | Reference role controlling slot badge & `identityGuard` semantics (see 3.4) |
| `category` | `string` | No | `""` | **Yes** | Primary category used for dropdown filtering and default sorting |
| `subcategory` | `string` | No | `""` | **Yes** | Secondary label (e.g. angle, scene, sub-style) |
| `tags` | `string[]` | No | `[]` | **Yes** | Search keywords; clickable inside the item detail modal |
| `image_path` | `string` | Conditional | `""` | No | Relative POSIX path (`/`) to primary image; required for `reference_image`, optional for `*_block` |
| `aux_images` | `string[]` | No | `[]` | No | Relative POSIX paths for auxiliary / multi-view images, inspectable & usable individually in detail view |
| `prompt_snippet` | `string` | No | `""` | **Yes** | Prompt fragment: injected recipe text for `*_block`, or copyable/autofill snippet for `reference_image` |
| `is_nsfw` | `boolean` | No | `false` | No | Marks sensitive content; hidden when SFW mode is enabled |

### 3.3 `kind` Values & Injection Behavior

| `kind` | Use Case | Behavior on "Use / Apply" |
| :--- | :--- | :--- |
| `reference_image` | Portraits, poses, outfits, scenes, products, compositions | Adds to Studio / Series reference image slots tagged with `role`; if Studio "Raw Idea" is empty and `prompt_snippet` exists, fills it automatically |
| `style_block` | Art style / medium finish | Applies to Studio **Style** recipe block (`prompt_snippet`, or `title` if empty) |
| `color_block` | Color palette | Applies to Studio **Color** recipe block (`prompt_snippet`, or `title` if empty) |
| `layout_block` | Composition / layout framing | Applies to Studio **Layout** recipe block (`prompt_snippet`, or `title` if empty) |

### 3.4 `role` Values & Meaning

| `role` | UI Label | Use Case |
| :--- | :--- | :--- |
| `subject` | Subject | Character identity, IP mascot, hero product (paired with `identityGuard` consistency lock) |
| `pose` | Pose | Body posture, gesture, camera angle reference |
| `clothes` | Outfit | Wardrobe, garment cut, accessory & fabric reference |
| `style` | Style | Art direction, lighting palette, brushwork & texture |
| `general` | General | Backgrounds, props, mood, or uncategorized references |

---

## 4. `aux_images` Naming Convention (Optional)

When an item includes multiple related images (e.g. multi-angle views, depth maps, line art), list them in `aux_images`. The detail dialog provides a switcher and lets you inject the currently viewed image into Studio. Matching filenames receive semantic labels automatically:

| Path Rule (Case-Insensitive) | Automatic Label |
| :--- | :--- |
| Contains `/depth/` or starts with `depth/` | `Depth Map` |
| Ends with `_front.<ext>` | `Front` |
| Ends with `_diag.<ext>` | `Three-Quarter` |
| Ends with `_side.<ext>` | `Side` |
| Ends with `_back.<ext>` | `Back` |
| Any other filename | `Aux 1`, `Aux 2` … |

---

## 5. Complete Example (`kadro-pack.json`)

The example below covers all 4 `kind` values (`reference_image`, `style_block`, `color_block`, `layout_block`) and can be used directly as a starter template:

```json
{
  "schema_version": 1,
  "id": "studio-starter-pack",
  "name": "Creative Starter References & Style Pack",
  "version": "1.0.0",
  "description": "Multi-view subjects, poses, outfits, plus reusable style/color/layout visual recipe blocks",
  "items": [
    {
      "id": "subject-brand-mascot-01",
      "title": "Brand IP Mascot Key Portrait",
      "kind": "reference_image",
      "role": "subject",
      "category": "Characters",
      "subcategory": "Half-Body Front",
      "tags": ["character", "IP", "key-visual", "portrait"],
      "image_path": "images/subjects/hero-01.webp",
      "prompt_snippet": "consistent character portrait, clean studio soft lighting, natural expression",
      "is_nsfw": false
    },
    {
      "id": "pose-street-turn-01",
      "title": "Street Over-Shoulder Lookback",
      "kind": "reference_image",
      "role": "pose",
      "category": "Pose Reference",
      "subcategory": "Full Body",
      "tags": ["lookback", "standing", "street", "candid"],
      "image_path": "images/poses/pose-01.webp",
      "aux_images": ["images/poses/depth/pose-01.webp"],
      "prompt_snippet": "candid street pose, standing full body, looking back over shoulder",
      "is_nsfw": false
    },
    {
      "id": "clothes-trench-coat-01",
      "title": "Khaki Minimalist Trench Coat",
      "kind": "reference_image",
      "role": "clothes",
      "category": "Outfits",
      "subcategory": "Front",
      "tags": ["trench-coat", "commute", "minimalist", "outfit"],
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
      "title": "Editorial Ink & Wash",
      "kind": "style_block",
      "role": "style",
      "category": "Style Blocks",
      "subcategory": "Hand-Drawn",
      "tags": ["ink", "watercolor", "magazine", "editorial"],
      "image_path": "images/styles/editorial-ink.png",
      "prompt_snippet": "editorial ink linework with restrained watercolor wash, fine cross-hatching, tactile cotton paper grain",
      "is_nsfw": false
    },
    {
      "id": "color-warm-paper-ink",
      "title": "Warm Paper & Charcoal Ink",
      "kind": "color_block",
      "role": "style",
      "category": "Color Blocks",
      "tags": ["warm-white", "charcoal", "vermilion-accent"],
      "prompt_snippet": "warm cream paper off-white, deep charcoal ink, muted stone grey, minimal vermilion accent",
      "is_nsfw": false
    },
    {
      "id": "layout-poster-top-space",
      "title": "Top Negative Space Poster",
      "kind": "layout_block",
      "role": "general",
      "category": "Layout Blocks",
      "tags": ["poster", "negative-space", "headline"],
      "prompt_snippet": "vertical poster composition with generous clean negative space at the top third for headline typography and focal subject anchored below",
      "is_nsfw": false
    }
  ]
}
```

---

## 6. Hard Constraints & Best Practices

Follow these rules strictly when generating or curating `kadro-pack.json` to avoid mount failures or skipped items:

1. **Item `id` MUST be unique within the pack**
   - Kadro stores `<pack_id>:<item.id>` as the SQLite primary key; **any duplicate `id` fails the entire mount transaction**.
   - Use `<category-prefix>-<name-or-index>` (e.g. `pose-001`, `style-ink`) and keep existing IDs stable across updates.
2. **Paths MUST exist inside the pack root**
   - Always use **POSIX relative paths** (`/`) with no leading `/` or `~`.
   - `..` traversal, absolute paths, external symlinks, and `http(s)://` / `data:` URLs are rejected.
   - If a non-empty `image_path` is missing or invalid, the scanner **skips the entire item**; invalid entries in `aux_images` are filtered out.
   - Text-only recipe blocks (`style_block` / `color_block` / `layout_block`) without a preview may omit `image_path` or set it to `""`.
3. **Supported Image Formats**
   - `.webp`, `.png`, `.jpg` / `.jpeg` recommended (`.gif` also supported).
   - Keeping long edge around `1024–2048px` balances reference clarity and initial thumbnail decoding speed.
4. **JSON Encoding**
   - Must be valid **UTF-8 (without BOM)** JSON — no comments or trailing commas.
5. **Categories & Searchability (FTS5)**
   - `category` populates the filter dropdown and default sort (`category ASC, title ASC`). Aim for **3–12 clear categories** per pack rather than one unique category per image.
   - Keep `tags` to 3–8 concise keywords and `prompt_snippet` clean and generation-ready.
6. **SFW / NSFW Tagging**
   - Set `"is_nsfw": true` on explicit, nude, or adult-oriented assets; omit or set `false` otherwise.
7. **Incremental Updates & Rescan**
   - After editing images or `kadro-pack.json`, click **Rescan** on the pack card in Kadro to refresh the index while preserving the pack ID.

---

## 7. Plain Image Folder Mode (Zero-Config Alternative)

If you want to mount a raw image folder without writing JSON:

- Mount the folder directly in **Asset Packs** (automatically selected when no `kadro-pack.json` exists at root).
- Scanning behavior:
  - Recursively indexes `.png`, `.jpg`, `.jpeg`, `.webp`, `.gif` (ignoring hidden files/folders starting with `.`).
  - Immediate parent directory becomes `category` (root-level images fall into `Uncategorized`).
  - Filename without extension becomes `title`.
  - Defaults: `kind = "reference_image"`, `role = "general"`, `is_nsfw = false`.

> **When to upgrade**: Create `kadro-pack.json` whenever you need explicit `role` tags (`subject`/`pose`/`clothes`/`style`), multi-view `aux_images`, rich `tags`, `prompt_snippet`, NSFW filtering, or visual recipe blocks.

---

## 8. Validation Script (Run Before Delivery / Mounting)

Run this Python check at the pack root after creating `kadro-pack.json`:

```python
import json, sys
from pathlib import Path

VALID_KINDS = {"reference_image", "style_block", "color_block", "layout_block"}
VALID_ROLES = {"subject", "pose", "clothes", "style", "general"}

root = Path(sys.argv[1] if len(sys.argv) > 1 else ".").resolve()
manifest_path = root / "kadro-pack.json"
data = json.loads(manifest_path.read_text(encoding="utf-8"))

errors = []
items = data.get("items")
if not isinstance(items, list) or not items:
    errors.append("Missing non-empty top-level items array")
    items = []

seen_ids = set()
for idx, item in enumerate(items):
    prefix = f"items[{idx}]"
    item_id = str(item.get("id", "")).strip()
    title = str(item.get("title", "")).strip()
    if not item_id:
        errors.append(f"{prefix}: missing id")
    elif item_id in seen_ids:
        errors.append(f"{prefix}: duplicate id ({item_id})")
    seen_ids.add(item_id)

    if not title:
        errors.append(f"{prefix} ({item_id}): missing title")

    kind = item.get("kind", "reference_image")
    if kind not in VALID_KINDS:
        errors.append(f"{prefix} ({item_id}): invalid kind={kind!r}")

    role = item.get("role", "general")
    if role not in VALID_ROLES:
        errors.append(f"{prefix} ({item_id}): invalid role={role!r}")

    img = (item.get("image_path") or "").strip()
    if kind == "reference_image" and not img:
        errors.append(f"{prefix} ({item_id}): reference_image requires image_path")
    for rel in ([img] if img else []) + list(item.get("aux_images") or []):
        if "\\" in rel or rel.startswith("/") or "://" in rel or rel.startswith("data:"):
            errors.append(f"{prefix} ({item_id}): invalid path format {rel!r}")
            continue
        target = (root / rel).resolve()
        if not target.is_file() or not target.is_relative_to(root):
            errors.append(f"{prefix} ({item_id}): file missing or escapes root {rel!r}")

if errors:
    print("Validation failed:\n- " + "\n- ".join(errors))
    sys.exit(1)
print(f"Validation passed: {len(items)} items")
```