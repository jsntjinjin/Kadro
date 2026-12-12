use std::fs;
use std::path::Path;

use base64::engine::general_purpose::STANDARD;
use base64::Engine;
use serde_json::json;
use tempfile::TempDir;

use crate::db::{repo_generations, repo_packs, repo_providers, Database};
use crate::models::{
    AssetRecord, GalleryQuery, GenerationParams, GenerationRecord, ModelInput, PackItem, PackQuery,
    ProviderInput, RecipeBlocks, ReferenceImageSlot,
};
use crate::services::image_extractor::{
    extract_from_chat_completions, extract_from_images_api, merge_extra_body, ExtractedImageSource,
};
use crate::services::image_service::{build_standard_image_body, resolve_image_route};
use crate::services::pack_scanner::{detect_pack_type, scan_directory};
use crate::services::prompt_service::{build_identity_guard, parse_sse_delta};
use crate::storage::secrets::SecretStore;
use crate::storage::vault::FileVault;

fn tiny_png_bytes() -> Vec<u8> {
    let mut img = image::RgbaImage::new(2, 2);
    img.put_pixel(0, 0, image::Rgba([255, 255, 255, 255]));
    let mut buf = std::io::Cursor::new(Vec::new());
    image::DynamicImage::ImageRgba8(img)
        .write_to(&mut buf, image::ImageFormat::Png)
        .expect("encode png");
    buf.into_inner()
}

#[test]
fn test_extract_images_api_b64_and_url() {
    let png = tiny_png_bytes();
    let b64 = STANDARD.encode(&png);
    let payload = json!({
        "data": [
            { "b64_json": b64, "revised_prompt": "studio portrait" },
            { "url": "https://example.com/out.png" }
        ]
    });
    let extracted = extract_from_images_api(&payload).unwrap();
    assert_eq!(extracted.len(), 2);
    assert_eq!(extracted[0].revised_prompt.as_deref(), Some("studio portrait"));
    match &extracted[0].source {
        ExtractedImageSource::Bytes { data, .. } => assert_eq!(data, &png),
        _ => panic!("expected bytes"),
    }
    assert_eq!(
        extracted[1].source,
        ExtractedImageSource::Url("https://example.com/out.png".to_string())
    );
}

#[test]
fn test_extract_chat_completions_markdown_and_multimodal() {
    let png = tiny_png_bytes();
    let data_uri = format!("data:image/png;base64,{}", STANDARD.encode(&png));

    let md_resp = json!({
        "choices": [{
            "message": {
                "content": format!("Here is your image:\n![result]({data_uri})")
            }
        }]
    });
    let res1 = extract_from_chat_completions(&md_resp).unwrap();
    assert_eq!(res1.len(), 1);
    match &res1[0].source {
        ExtractedImageSource::Bytes { data, mime_type } => {
            assert_eq!(mime_type, "image/png");
            assert_eq!(data, &png);
        }
        _ => panic!("expected bytes"),
    }

    let parts_resp = json!({
        "choices": [{
            "message": {
                "content": [
                    { "type": "text", "text": "Done" },
                    { "type": "image_url", "image_url": { "url": "https://cdn.example.com/a.webp" } }
                ]
            }
        }]
    });
    let res2 = extract_from_chat_completions(&parts_resp).unwrap();
    assert_eq!(
        res2[0].source,
        ExtractedImageSource::Url("https://cdn.example.com/a.webp".to_string())
    );
}

#[test]
fn test_merge_extra_body_and_standard_params() {
    let params = GenerationParams {
        size: Some("16:9".to_string()),
        resolution: Some("2K".to_string()),
        quality: Some("high".to_string()),
        background: Some("opaque".to_string()),
        n: Some(1),
        extra_body: json!({
            "complexity": "high",
            "seed": 42,
            "quality": "xhigh"
        }),
    };
    let body = build_standard_image_body("gpt-image-2.6-sunburst", "sunset cat", &params, &[]);
    assert_eq!(body["model"], "gpt-image-2.6-sunburst");
    assert_eq!(body["resolution"], "2K");
    assert_eq!(body["complexity"], "high");
    assert_eq!(body["seed"], 42);
    assert_eq!(body["quality"], "xhigh");

    let merged = merge_extra_body(json!({"a": {"x": 1, "y": 2}}), &json!({"a": {"y": 9}}));
    assert_eq!(merged["a"]["x"], 1);
    assert_eq!(merged["a"]["y"], 9);
}

#[test]
fn test_identity_guard_and_sse_parser() {
    let refs = vec![
        ReferenceImageSlot {
            id: "1".into(),
            role: "subject".into(),
            source: "vault".into(),
            local_path: "a.png".into(),
            pack_id: None,
            pack_item_id: None,
            label: "女主正脸".into(),
        },
        ReferenceImageSlot {
            id: "2".into(),
            role: "pose".into(),
            source: "pack".into(),
            local_path: "b.png".into(),
            pack_id: Some("p1".into()),
            pack_item_id: Some("i1".into()),
            label: "街拍站姿".into(),
        },
        ReferenceImageSlot {
            id: "3".into(),
            role: "clothes".into(),
            source: "pack".into(),
            local_path: "c.png".into(),
            pack_id: Some("p1".into()),
            pack_item_id: Some("i2".into()),
            label: "风衣穿搭".into(),
        },
    ];
    let guard = build_identity_guard(&refs);
    assert!(guard.contains("Image 1 is the primary SUBJECT/IDENTITY"));
    assert!(guard.contains("Image 2 is a POSE/COMPOSITION"));
    assert!(guard.contains("Image 3 is an OUTFIT/COSTUME"));

    assert_eq!(
        parse_sse_delta("data: {\"choices\":[{\"delta\":{\"content\":\"hello\"}}]}"),
        Some("hello".to_string())
    );
    assert_eq!(parse_sse_delta("data: [DONE]"), None);
}

#[test]
fn test_pack_scanners_and_path_traversal_guard() {
    let dir = TempDir::new().unwrap();
    let root = dir.path();

    // 1. Standard kadro-pack.json
    let pack1 = root.join("pack_std");
    fs::create_dir_all(pack1.join("img")).unwrap();
    fs::write(pack1.join("img/pose1.png"), tiny_png_bytes()).unwrap();
    fs::write(
        pack1.join("kadro-pack.json"),
        json!({
            "id": "std-1",
            "name": "标准姿势包",
            "items": [
                {
                    "id": "p1",
                    "title": "回眸站姿",
                    "role": "pose",
                    "category": "站姿",
                    "tags": ["街拍", "自然光"],
                    "image_path": "img/pose1.png",
                    "prompt_snippet": "street pose"
                },
                {
                    "id": "evil",
                    "title": "越权测试",
                    "image_path": "../../etc/passwd"
                }
            ]
        })
        .to_string(),
    )
    .unwrap();
    assert_eq!(detect_pack_type(&pack1), "kadro");
    let (scanned_p1, items1) = scan_directory(&pack1, None).unwrap();
    assert_eq!(scanned_p1.name, "标准姿势包");
    assert_eq!(items1.len(), 1); // evil path skipped!

    // Explicit path traversal test on FileVault
    assert!(FileVault::resolve_safe_path(&pack1, "../outside.png").is_err());
    assert!(FileVault::resolve_safe_path(&pack1, "img/pose1.png").is_ok());

    // 2. ai-pose-gallery-zh style directory
    let pack2 = root.join("ai-pose-gallery-zh");
    fs::create_dir_all(pack2.join("data")).unwrap();
    fs::create_dir_all(pack2.join("img/poses")).unwrap();
    fs::write(pack2.join("img/poses/001.png"), tiny_png_bytes()).unwrap();
    fs::write(
        pack2.join("data/poses.json"),
        json!([{
            "id": "pose-001",
            "name_zh": "单手叉腰站姿",
            "category": "站姿",
            "image": "img/poses/001.png",
            "is_nsfw": false
        }])
        .to_string(),
    )
    .unwrap();
    assert_eq!(detect_pack_type(&pack2), "ai_pose_gallery");
    let (_, items2) = scan_directory(&pack2, None).unwrap();
    assert_eq!(items2.len(), 1);
    assert_eq!(items2[0].role, "pose");
    assert_eq!(items2[0].title, "单手叉腰站姿");

    // 3. handraw-style directory
    let pack3 = root.join("handraw");
    fs::create_dir_all(pack3.join("assets")).unwrap();
    fs::write(
        pack3.join("assets/styles.json"),
        json!([{"id": "s1", "name": "编辑部钢笔淡彩", "prompt": "editorial ink wash"}]).to_string(),
    )
    .unwrap();
    assert_eq!(detect_pack_type(&pack3), "handraw_style");
    let (_, items3) = scan_directory(&pack3, None).unwrap();
    assert_eq!(items3.len(), 1);
    assert_eq!(items3[0].kind, "style_block");

    // 4. generic folder
    let pack4 = root.join("my_refs");
    fs::create_dir_all(pack4.join("光影参考")).unwrap();
    fs::write(pack4.join("光影参考/窗边逆光.png"), tiny_png_bytes()).unwrap();
    assert_eq!(detect_pack_type(&pack4), "generic_folder");
    let (_, items4) = scan_directory(&pack4, None).unwrap();
    assert_eq!(items4.len(), 1);
    assert_eq!(items4[0].category, "光影参考");
    assert_eq!(items4[0].title, "窗边逆光");
}

#[test]
fn test_scan_ai_pose_gallery_zh_full_schema() {
    let dir = TempDir::new().unwrap();
    let pack = dir.path().join("ai-pose-gallery-zh");
    fs::create_dir_all(pack.join("data/i18n/en")).unwrap();
    fs::create_dir_all(pack.join("data/shisei")).unwrap();
    fs::create_dir_all(pack.join("img/depth")).unwrap();
    fs::create_dir_all(pack.join("img/portrait")).unwrap();
    fs::create_dir_all(pack.join("img/costume")).unwrap();
    fs::create_dir_all(pack.join("img/costumes/shisei")).unwrap();
    fs::create_dir_all(pack.join("thumbs/costumes/shisei")).unwrap();

    // Local images
    fs::write(pack.join("img/full_sexy_P001_front.png"), tiny_png_bytes()).unwrap();
    fs::write(pack.join("img/depth/full_sexy_P001_front.webp"), tiny_png_bytes()).unwrap();
    fs::write(pack.join("img/pair_P002_side.png"), tiny_png_bytes()).unwrap();
    fs::write(pack.join("img/portrait/face_01.webp"), tiny_png_bytes()).unwrap();
    fs::write(pack.join("img/costume/SPR-0001.webp"), tiny_png_bytes()).unwrap();
    for v in ["front", "diag", "side", "back"] {
        fs::write(
            pack.join(format!("img/costumes/shisei/costume_C001_{v}.webp")),
            tiny_png_bytes(),
        )
        .unwrap();
        fs::write(
            pack.join(format!("thumbs/costumes/shisei/costume_C001_{v}.webp")),
            tiny_png_bytes(),
        )
        .unwrap();
    }

    // i18n pose snippet
    fs::write(
        pack.join("data/i18n/en/poses.json"),
        json!({
            "full_sexy_P001": "S-curve stance, hips pushed to the side"
        })
        .to_string(),
    )
    .unwrap();

    // 1. pose-zh.json
    fs::write(
        pack.join("data/pose-zh.json"),
        json!([
            {
                "id": "full_sexy_P001_front",
                "体系": "全身单人・性感系",
                "姿势编号": "P001",
                "分类": "站姿",
                "姿势名称": "S形站姿・胯部侧顶",
                "角度": "正面",
                "缩略图": "thumbs/full_sexy_P001_front.jpg",
                "原图": "img/full_sexy_P001_front.png",
                "检索": "full_sexy_P001_front"
            },
            {
                "id": "pair_P002_side",
                "体系": "双人缠绵",
                "姿势编号": "P002",
                "分类": "立位",
                "姿势名称": "拥抱站姿",
                "角度": "侧面",
                "原图": "img/pair_P002_side.png"
            }
        ])
        .to_string(),
    )
    .unwrap();

    // 2. portrait-zh.json
    fs::write(
        pack.join("data/portrait-zh.json"),
        json!([
            {
                "id": "face_01",
                "分区": "正脸参考",
                "发长": "短发",
                "发型名称": "标准基础款",
                "标题": "短发・标准款",
                "宽": 1122,
                "高": 1402,
                "精选": true,
                "热门": true,
                "缩略图": "thumbs/portrait/face_01.webp",
                "原图": "img/portrait/face_01.webp"
            }
        ])
        .to_string(),
    )
    .unwrap();

    // 3. costume-zh.json
    fs::write(
        pack.join("data/costume-zh.json"),
        json!([
            {
                "id": "SPR-0001",
                "分类": "春季穿搭",
                "服装名称": "象牙白荷叶边针织衫",
                "标签": ["象牙白", "针织"],
                "关键词": "ivory frill knit",
                "缩略图": "thumbs/costume/SPR-0001.webp",
                "原图": "img/costume/SPR-0001.webp"
            }
        ])
        .to_string(),
    )
    .unwrap();

    // 4. costume-shisei-zh.json (4 views)
    fs::write(
        pack.join("data/costume-shisei-zh.json"),
        json!([
            {
                "id": "shisei-C001",
                "source": "shisei",
                "一级分类": "现实",
                "分类": "中国历代",
                "服装名称": "商 · 上衣下裳·蔽膝（黄褐）",
                "标签": ["商", "男装"],
                "关键词": "Shang dynasty ensemble",
                "原图": "img/costumes/shisei/costume_C001_front.webp",
                "views": [
                    {"id": "front", "label": "正面", "原图": "img/costumes/shisei/costume_C001_front.webp"},
                    {"id": "diag", "label": "斜侧", "原图": "img/costumes/shisei/costume_C001_diag.webp"},
                    {"id": "side", "label": "侧面", "原图": "img/costumes/shisei/costume_C001_side.webp"},
                    {"id": "back", "label": "背面", "原图": "img/costumes/shisei/costume_C001_back.webp"}
                ],
                "来源": "Shisei"
            }
        ])
        .to_string(),
    )
    .unwrap();

    // Decoy files that should NOT be indexed
    fs::write(
        pack.join("data/shisei/images-manifest.json"),
        json!([{"path": "thumbs/costumes/shisei/costume_C001_front.webp"}]).to_string(),
    )
    .unwrap();
    fs::write(
        pack.join("data/pose.json"),
        json!([{"id": "dup_ja", "原寸": "img/full_sexy_P001_front.png"}]).to_string(),
    )
    .unwrap();
    fs::write(
        pack.join("data/costume-anime-zh.json"),
        json!([{"id": "remote-1", "原图": "https://example.com/1.webp"}]).to_string(),
    )
    .unwrap();

    assert_eq!(detect_pack_type(&pack), "ai_pose_gallery");
    let (scanned_pack, items) = scan_directory(&pack, None).unwrap();
    assert_eq!(items.len(), 8);

    let pose_item = items
        .iter()
        .find(|i| i.external_id == "pose:full_sexy_P001_front")
        .unwrap();
    assert_eq!(pose_item.role, "pose");
    assert_eq!(pose_item.category, "站姿");
    assert_eq!(pose_item.subcategory, "正面");
    assert_eq!(pose_item.title, "S形站姿・胯部侧顶 · 正面");
    assert_eq!(pose_item.aux_images, vec!["img/depth/full_sexy_P001_front.webp"]);
    assert_eq!(pose_item.prompt_snippet, "S-curve stance, hips pushed to the side");
    assert!(!pose_item.is_nsfw);

    let pair_pose = items
        .iter()
        .find(|i| i.external_id == "pose:pair_P002_side")
        .unwrap();
    assert_eq!(pair_pose.role, "pose");
    assert!(pair_pose.is_nsfw);

    let portrait_item = items
        .iter()
        .find(|i| i.external_id == "portrait:face_01")
        .unwrap();
    assert_eq!(portrait_item.role, "subject");
    assert_eq!(portrait_item.category, "正脸参考");
    assert_eq!(portrait_item.subcategory, "短发");
    assert!(portrait_item.tags.contains(&"精选".to_string()));
    assert!(portrait_item.tags.contains(&"热门".to_string()));

    let costume_item = items
        .iter()
        .find(|i| i.external_id == "costume:SPR-0001")
        .unwrap();
    assert_eq!(costume_item.role, "clothes");
    assert_eq!(costume_item.prompt_snippet, "ivory frill knit");

    let shisei_items: Vec<&PackItem> = items
        .iter()
        .filter(|i| i.external_id.starts_with("shisei-C001-"))
        .collect();
    assert_eq!(shisei_items.len(), 4);
    let shisei_side = shisei_items
        .iter()
        .find(|i| i.external_id == "shisei-C001-side")
        .unwrap();
    assert_eq!(shisei_side.role, "clothes");
    assert_eq!(shisei_side.category, "中国历代");
    assert_eq!(shisei_side.subcategory, "侧面");
    assert_eq!(shisei_side.title, "商 · 上衣下裳·蔽膝（黄褐） · 侧面");
    assert_eq!(shisei_side.aux_images.len(), 3);

    // Verify persistence & facets/SFW filtering in SQLite
    let db = Database::open_in_memory().unwrap();
    repo_packs::upsert_pack_and_items(&db, &scanned_pack, &items).unwrap();
    let sfw_res = repo_packs::search_pack_items(
        &db,
        &PackQuery {
            pack_id: Some(scanned_pack.id.clone()),
            search: None,
            category: None,
            role: None,
            kind: None,
            sfw_only: true,
            limit: Some(50),
            offset: Some(0),
        },
    )
    .unwrap();
    assert_eq!(sfw_res.total, 7);

    let facets = repo_packs::get_pack_facets(&db, Some(&scanned_pack.id), false).unwrap();
    assert_eq!(facets.roles, vec!["clothes", "pose", "subject"]);
}

#[test]
fn test_sqlite_fts5_packs_and_generation_remix_crud() {
    let dir = TempDir::new().unwrap();
    let db = Database::open_in_memory().unwrap();
    let secrets = SecretStore::new(dir.path().to_path_buf());
    let vault = FileVault::new(dir.path().to_path_buf()).unwrap();

    // Templates seeded
    let templates = repo_providers::list_templates(&db).unwrap();
    assert_eq!(templates.len(), 6);

    // Provider + Model CRUD
    let provider = repo_providers::save_provider(
        &db,
        &secrets,
        ProviderInput {
            id: None,
            name: "OpenAI Local".into(),
            preset_type: "custom".into(),
            base_url: "http://127.0.0.1:8080/v1".into(),
            api_key: Some("sk-test-1234567890".into()),
            extra_headers_json: "{}".into(),
            enabled: true,
        },
    )
    .unwrap();
    assert!(provider.has_api_key);

    let model = repo_providers::save_model(
        &db,
        ModelInput {
            id: None,
            provider_id: provider.id.clone(),
            model_id: "gpt-image-2.6-sunburst".into(),
            display_name: "GPT Image 2.6 Sunburst".into(),
            role: "image_gen".into(),
            supports_vision: false,
            supports_edit: true,
            image_protocol: "images_api".into(),
            edit_transport: "multipart".into(),
            param_schema_json: "{}".into(),
        },
    )
    .unwrap();
    assert_eq!(resolve_image_route(&model, true), ("images_edits", "images_edits"));
    assert_eq!(resolve_image_route(&model, false), ("images_api", "images_api"));

    // Save asset & generation recipe
    let saved = vault.save_generated_image(&tiny_png_bytes(), Some("image/png")).unwrap();
    assert!(Path::new(&vault.vault_root()).join(&saved.file_path).exists());

    let gen = GenerationRecord {
        id: "gen-1".into(),
        status: "succeeded".into(),
        raw_prompt: "雨夜拉面摊".into(),
        refined_prompt: "Warm glowing cyberpunk ramen stall in rain".into(),
        negative_prompt: "".into(),
        recipe_blocks_json: serde_json::to_string(&RecipeBlocks::default()).unwrap(),
        identity_guard_enabled: true,
        prompt_turns_json: "[]".into(),
        template_id: Some("tpl-general".into()),
        prompt_model_ref: None,
        image_provider_id: Some(provider.id.clone()),
        image_model_id: model.model_id.clone(),
        image_protocol: "images_api".into(),
        params_json: "{}".into(),
        reference_images_json: "[]".into(),
        error_message: None,
        duration_ms: Some(1200),
        series_id: None,
        series_title: None,
        series_page_index: None,
        series_page_title: None,
        series_page_id: None,
        source_generation_id: None,
        created_at: 1000,
    };
    repo_generations::insert_generation(&db, &gen).unwrap();
    repo_generations::insert_asset(
        &db,
        &AssetRecord {
            id: "asset-1".into(),
            generation_id: "gen-1".into(),
            asset_type: "image".into(),
            file_path: saved.file_path,
            thumb_path: saved.thumb_path,
            width: saved.width,
            height: saved.height,
            mime_type: saved.mime_type,
            file_size: Some(saved.file_size),
            is_favorite: false,
            tags_json: "[]".into(),
            poster_doc_json: None,
            series_page_id: None,
            created_at: 1000,
        },
    )
    .unwrap();

    let gallery = repo_generations::list_gallery(
        &db,
        &GalleryQuery {
            search: Some("拉面摊".into()),
            favorites_only: false,
            limit: None,
            offset: None,
        },
    )
    .unwrap();
    assert_eq!(gallery.len(), 1);
    assert!(repo_generations::toggle_asset_favorite(&db, "asset-1").unwrap());

    // Pack FTS5 + SFW filtering
    let pack_dir = dir.path().join("fts_pack");
    fs::create_dir_all(pack_dir.join("img")).unwrap();
    fs::write(pack_dir.join("img/a.png"), tiny_png_bytes()).unwrap();
    fs::write(pack_dir.join("img/b.png"), tiny_png_bytes()).unwrap();
    fs::write(
        pack_dir.join("kadro-pack.json"),
        json!({
            "id": "p-fts",
            "name": "测试检索包",
            "items": [
                { "id": "1", "title": "汉服广袖站姿", "role": "pose", "category": "古风", "image_path": "img/a.png", "is_nsfw": false },
                { "id": "2", "title": "隐藏敏感示例", "role": "pose", "category": "古风", "image_path": "img/b.png", "is_nsfw": true }
            ]
        })
        .to_string(),
    )
    .unwrap();
    let (pack, items) = scan_directory(&pack_dir, None).unwrap();
    repo_packs::upsert_pack_and_items(&db, &pack, &items).unwrap();

    let res = repo_packs::search_pack_items(
        &db,
        &PackQuery {
            pack_id: Some(pack.id),
            search: Some("汉服".into()),
            category: None,
            role: None,
            kind: None,
            sfw_only: true,
            limit: Some(20),
            offset: Some(0),
        },
    )
    .unwrap();
    assert_eq!(res.total, 1);
    assert_eq!(res.items[0].title, "汉服广袖站姿");
}

#[test]
fn test_series_plan_json_parsing() {
    use crate::services::series_service::parse_series_plan_json;

    let raw = r#"Here is your plan:
```json
{
  "title": "雨天街拍姿势指南",
  "style_bible": "Warm editorial 35mm film photography, amber streetlamp glow, consistent female model wearing beige trench coat.",
  "pages": [
    {
      "page_role": "cover",
      "title": "雨夜街拍封面",
      "copy_text": "雨天街拍 6 个氛围感姿势",
      "layout_hint": "Top negative space for bold title",
      "prompt": "Young woman holding a clear umbrella on a rain-slicked neon street",
      "negative_prompt": "blurry face, extra limbs"
    },
    {
      "page_role": "step",
      "title": "回眸撑伞",
      "copy_text": "01 回眸看镜头",
      "layout_hint": "Rule of thirds",
      "prompt": "Looking back over shoulder under transparent umbrella"
    }
  ]
}
```
Hope this helps!"#;

    let parsed = parse_series_plan_json(raw).unwrap();
    assert_eq!(parsed.title, "雨天街拍姿势指南");
    assert_eq!(parsed.pages.len(), 2);
    assert_eq!(parsed.pages[0].page_role, "cover");
    assert_eq!(parsed.pages[1].negative_prompt, "");
}

#[test]
fn test_series_page_prompt_and_ref_merging() {
    use crate::models::SeriesPage;
    use crate::services::prompt_service::build_identity_guard;
    use crate::services::series_service::{compose_series_page_prompt, merge_series_references};

    let global_refs = vec![ReferenceImageSlot {
        id: "g1".into(),
        role: "subject".into(),
        source: "vault".into(),
        local_path: "refs/hero.png".into(),
        pack_id: None,
        pack_item_id: None,
        label: "主角正脸".into(),
    }];
    let page_refs = vec![
        ReferenceImageSlot {
            id: "g1-dup".into(),
            role: "subject".into(),
            source: "vault".into(),
            local_path: "refs/hero.png".into(),
            pack_id: None,
            pack_item_id: None,
            label: "重复主角".into(),
        },
        ReferenceImageSlot {
            id: "p1".into(),
            role: "pose".into(),
            source: "pack".into(),
            local_path: "img/pose-01.png".into(),
            pack_id: Some("pack1".into()),
            pack_item_id: Some("item1".into()),
            label: "叉腰站姿".into(),
        },
    ];

    let merged = merge_series_references(&global_refs, &page_refs);
    assert_eq!(merged.len(), 2);
    assert_eq!(merged[0].role, "subject");
    assert_eq!(merged[1].role, "pose");

    let guard = build_identity_guard(&merged);
    assert!(guard.contains("Image 1 is the primary SUBJECT/IDENTITY"));
    assert!(guard.contains("Image 2 is a POSE/COMPOSITION"));

    let page = SeriesPage {
        id: "pg-1".into(),
        series_id: "s-1".into(),
        page_index: 0,
        page_role: "cover".into(),
        title: "封面".into(),
        copy_text: "AI 绘画效率翻倍".into(),
        layout_hint: "Top third clean space".into(),
        prompt: "Minimalist studio desk scene".into(),
        negative_prompt: "".into(),
        page_refs_json: "[]".into(),
        status: "pending".into(),
        generation_id: None,
        asset_id: None,
        file_path: None,
        thumb_path: None,
        error_message: None,
        history_assets: Vec::new(),
        created_at: 0,
        updated_at: 0,
    };
    let composed = compose_series_page_prompt("Editorial ink style", &page, &RecipeBlocks::default(), "en");
    assert!(composed.contains("[Global Style Bible]"));
    assert!(composed.contains("Editorial ink style"));
    assert!(composed.contains("AI 绘画效率翻倍"));
    assert!(composed.contains("Minimalist studio desk scene"));

    let composed_zh = compose_series_page_prompt("暖色手绘水彩风格", &page, &RecipeBlocks::default(), "zh");
    assert!(composed_zh.contains("[全局画风圣经]"));
    assert!(composed_zh.contains("[画面内文字]"));
    assert!(composed_zh.contains("暖色手绘水彩风格"));
}

#[test]
fn test_series_sqlite_crud_and_reorder() {
    use crate::db::repo_series;
    use crate::models::{SeriesPageInput, SeriesProjectInput};

    let db = Database::open_in_memory().unwrap();
    let project = repo_series::save_series(
        &db,
        SeriesProjectInput {
            id: None,
            title: "知识卡片测试".into(),
            topic: "Rust 所有权机制入门".into(),
            series_type: "knowledge_card".into(),
            target_count: 4,
            target_lang: "bilingual".into(),
            style_bible: "Swiss grid monochrome".into(),
            recipe_blocks_json: "{}".into(),
            global_refs_json: "[]".into(),
            identity_guard_enabled: true,
            prompt_model_id: None,
            image_model_id: None,
            params_json: "{}".into(),
            concurrency: 2,
        },
    )
    .unwrap();
    assert_eq!(project.title, "知识卡片测试");
    assert_eq!(project.page_count, 0);

    let p1 = repo_series::save_series_page(
        &db,
        SeriesPageInput {
            id: None,
            series_id: project.id.clone(),
            page_index: 0,
            page_role: "cover".into(),
            title: "第1页".into(),
            copy_text: "封面".into(),
            layout_hint: "".into(),
            prompt: "Cover visual".into(),
            negative_prompt: "".into(),
            page_refs_json: "[]".into(),
        },
    )
    .unwrap();
    let p2 = repo_series::save_series_page(
        &db,
        SeriesPageInput {
            id: None,
            series_id: project.id.clone(),
            page_index: 1,
            page_role: "step".into(),
            title: "第2页".into(),
            copy_text: "步骤1".into(),
            layout_hint: "".into(),
            prompt: "Step 1 visual".into(),
            negative_prompt: "".into(),
            page_refs_json: "[]".into(),
        },
    )
    .unwrap();

    let reordered =
        repo_series::reorder_series_pages(&db, &project.id, &[p2.id.clone(), p1.id.clone()])
            .unwrap();
    assert_eq!(reordered[0].id, p2.id);
    assert_eq!(reordered[0].page_index, 0);
    let summary = repo_series::list_series(&db).unwrap().remove(0);
    assert_eq!(summary.page_count, 2);
    assert_eq!(summary.target_count, 4);
    let mut edit = SeriesPageInput {
        id: Some(p1.id.clone()),
        series_id: "other".into(),
        page_index: 0,
        page_role: p1.page_role.clone(),
        title: "edited".into(),
        copy_text: p1.copy_text.clone(),
        layout_hint: p1.layout_hint.clone(),
        prompt: p1.prompt.clone(),
        negative_prompt: p1.negative_prompt.clone(),
        page_refs_json: p1.page_refs_json.clone(),
    };
    assert!(repo_series::save_series_page(&db, edit.clone()).is_err());
    edit.series_id = project.id.clone();
    let edited = repo_series::save_series_page(&db, edit).unwrap();
    assert_eq!(edited.page_index, 1);
    assert_eq!(edited.title, "edited");
    for ids in [vec![p1.id.clone()], vec![p1.id.clone(), p1.id.clone()], vec![p1.id.clone(), "missing".into()]] {
        assert!(repo_series::reorder_series_pages(&db, &project.id, &ids).is_err());
        assert_eq!(repo_series::get_series_page_by_id(&db, &p1.id).unwrap().page_index, 1);
    }

    repo_series::update_series_page_state(
        &db,
        &p2.id,
        "succeeded",
        Some("gen-x"),
        Some("asset-x"),
        Some("assets/a.png"),
        Some("thumbs/a.webp"),
        None,
    )
    .unwrap();

    let loaded = repo_series::get_series_with_pages(&db, &project.id).unwrap();
    assert_eq!(loaded.pages[0].status, "succeeded");
    assert_eq!(loaded.pages[0].asset_id.as_deref(), Some("asset-x"));

    repo_series::delete_series(&db, &project.id).unwrap();
    assert!(repo_series::list_series(&db).unwrap().is_empty());
}

#[test]
fn test_list_series_orders_by_created_at_desc() {
    use crate::db::repo_series;
    use crate::models::SeriesProjectInput;

    let db = Database::open_in_memory().unwrap();
    let older = repo_series::save_series(
        &db,
        SeriesProjectInput {
            id: None,
            title: "较早创建的套图".into(),
            topic: "old".into(),
            series_type: "xiaohongshu".into(),
            target_count: 3,
            target_lang: "zh".into(),
            style_bible: "".into(),
            recipe_blocks_json: "{}".into(),
            global_refs_json: "[]".into(),
            identity_guard_enabled: true,
            prompt_model_id: None,
            image_model_id: None,
            params_json: "{}".into(),
            concurrency: 2,
        },
    )
    .unwrap();
    let newer = repo_series::save_series(
        &db,
        SeriesProjectInput {
            id: None,
            title: "较晚创建的套图".into(),
            topic: "new".into(),
            series_type: "xiaohongshu".into(),
            target_count: 3,
            target_lang: "zh".into(),
            style_bible: "".into(),
            recipe_blocks_json: "{}".into(),
            global_refs_json: "[]".into(),
            identity_guard_enabled: true,
            prompt_model_id: None,
            image_model_id: None,
            params_json: "{}".into(),
            concurrency: 2,
        },
    )
    .unwrap();

    // Even if `older` has a much newer updated_at, list_series stays ordered by created_at DESC.
    db.with_conn(|conn| {
        conn.execute(
            "UPDATE series_projects SET created_at = 100, updated_at = 9999 WHERE id = ?1",
            rusqlite::params![older.id],
        )?;
        conn.execute(
            "UPDATE series_projects SET created_at = 500, updated_at = 500 WHERE id = ?1",
            rusqlite::params![newer.id],
        )?;
        Ok(())
    })
    .unwrap();

    let list = repo_series::list_series(&db).unwrap();
    let ids: Vec<String> = list.into_iter().map(|p| p.id).collect();
    assert_eq!(ids, vec![newer.id, older.id]);
}

#[test]
fn test_gallery_links_series_metadata() {
    use crate::db::repo_series;
    use crate::models::{SeriesPageInput, SeriesProjectInput};

    let dir = TempDir::new().unwrap();
    let db = Database::open_in_memory().unwrap();
    let vault = FileVault::new(dir.path().to_path_buf()).unwrap();
    let saved = vault.save_generated_image(&tiny_png_bytes(), Some("image/png")).unwrap();

    let project = repo_series::save_series(
        &db,
        SeriesProjectInput {
            id: None,
            title: "街拍套图合集".into(),
            topic: "雨天街拍".into(),
            series_type: "xiaohongshu".into(),
            target_count: 6,
            target_lang: "bilingual".into(),
            style_bible: "".into(),
            recipe_blocks_json: "{}".into(),
            global_refs_json: "[]".into(),
            identity_guard_enabled: true,
            prompt_model_id: None,
            image_model_id: None,
            params_json: "{}".into(),
            concurrency: 2,
        },
    )
    .unwrap();

    let gen = GenerationRecord {
        id: "gen-series-1".into(),
        status: "succeeded".into(),
        raw_prompt: "雨天撑伞封面".into(),
        refined_prompt: "Rainy street editorial cover".into(),
        negative_prompt: "".into(),
        recipe_blocks_json: "{}".into(),
        identity_guard_enabled: true,
        prompt_turns_json: "[]".into(),
        template_id: None,
        prompt_model_ref: None,
        image_provider_id: None,
        image_model_id: "gpt-image-2".into(),
        image_protocol: "images_api".into(),
        params_json: "{}".into(),
        reference_images_json: "[]".into(),
        error_message: None,
        duration_ms: Some(800),
        series_id: Some(project.id.clone()),
        series_title: Some(project.title.clone()),
        series_page_index: Some(0),
        series_page_title: Some("封面页".into()),
        series_page_id: None,
        source_generation_id: None,
        created_at: 2000,
    };
    repo_generations::insert_generation(&db, &gen).unwrap();
    repo_generations::insert_asset(
        &db,
        &AssetRecord {
            id: "asset-series-1".into(),
            generation_id: "gen-series-1".into(),
            asset_type: "image".into(),
            file_path: saved.file_path,
            thumb_path: saved.thumb_path,
            width: saved.width,
            height: saved.height,
            mime_type: saved.mime_type,
            file_size: Some(saved.file_size),
            is_favorite: false,
            tags_json: "[]".into(),
            poster_doc_json: None,
            series_page_id: None,
            created_at: 2000,
        },
    )
    .unwrap();

    let page = repo_series::save_series_page(
        &db,
        SeriesPageInput {
            id: None,
            series_id: project.id.clone(),
            page_index: 0,
            page_role: "cover".into(),
            title: "封面页".into(),
            copy_text: "".into(),
            layout_hint: "".into(),
            prompt: "Cover".into(),
            negative_prompt: "".into(),
            page_refs_json: "[]".into(),
        },
    )
    .unwrap();

    repo_series::update_series_page_state(
        &db,
        &page.id,
        "succeeded",
        Some("gen-series-1"),
        Some("asset-series-1"),
        None,
        None,
        None,
    )
    .unwrap();

    // Simulate clicking "AI 规划套图" again (replaces series_pages rows)
    repo_series::replace_series_pages(&db, &project.id, &[]).unwrap();

    let list = repo_generations::list_gallery(
        &db,
        &GalleryQuery {
            search: Some("街拍套图合集".into()),
            favorites_only: false,
            limit: None,
            offset: None,
        },
    )
    .unwrap();

    assert_eq!(list.len(), 1);
    assert_eq!(list[0].series_id.as_deref(), Some(project.id.as_str()));
    assert_eq!(list[0].series_title.as_deref(), Some("街拍套图合集"));
    assert_eq!(list[0].series_page_index, Some(0));
    assert_eq!(list[0].series_page_title.as_deref(), Some("封面页"));
}

#[test]
fn test_series_page_history_assets_and_plan_creates_new_series() {
    use crate::db::repo_series;
    use crate::models::{
        SeriesPageInput, SeriesPlanPageDraft, SeriesPlanRequest, SeriesPlanResult,
        SeriesProjectInput,
    };
    use crate::services::series_service::persist_planned_series;

    let dir = TempDir::new().unwrap();
    let db = Database::open_in_memory().unwrap();
    let vault = FileVault::new(dir.path().to_path_buf()).unwrap();

    // 1. Create an initial empty series and plan into it
    let project = repo_series::save_series(
        &db,
        SeriesProjectInput {
            id: None,
            title: "新套图".into(),
            topic: "主题A".into(),
            series_type: "xiaohongshu".into(),
            target_count: 3,
            target_lang: "zh".into(),
            style_bible: "".into(),
            recipe_blocks_json: "{}".into(),
            global_refs_json: "[]".into(),
            identity_guard_enabled: true,
            prompt_model_id: Some("pm-1".into()),
            image_model_id: Some("im-1".into()),
            params_json: "{}".into(),
            concurrency: 2,
        },
    )
    .unwrap();

    let empty_loaded = repo_series::get_series_with_pages(&db, &project.id).unwrap();
    let plan1 = SeriesPlanResult {
        title: "套图A".into(),
        style_bible: "风格A".into(),
        pages: vec![
            SeriesPlanPageDraft {
                page_role: "cover".into(),
                title: "A封面".into(),
                copy_text: "".into(),
                layout_hint: "".into(),
                prompt: "Scene A1".into(),
                negative_prompt: "".into(),
            },
            SeriesPlanPageDraft {
                page_role: "step".into(),
                title: "A第二页".into(),
                copy_text: "".into(),
                layout_hint: "".into(),
                prompt: "Scene A2".into(),
                negative_prompt: "".into(),
            },
        ],
    };
    let req1 = SeriesPlanRequest {
        series_id: project.id.clone(),
        topic: "主题A".into(),
        series_type: "xiaohongshu".into(),
        target_count: 2,
        target_lang: "zh".into(),
        prompt_model_id: "pm-1".into(),
        recipe_blocks: RecipeBlocks::default(),
        global_refs: Vec::new(),
    };
    let s1 = persist_planned_series(&db, &empty_loaded, &req1, plan1).unwrap();
    assert_eq!(s1.project.id, project.id);
    assert_eq!(s1.pages.len(), 2);

    // 2. Plan again when s1 already has pages -> must create a NEW series, leaving s1 untouched
    let plan2 = SeriesPlanResult {
        title: "套图B".into(),
        style_bible: "风格B".into(),
        pages: vec![SeriesPlanPageDraft {
            page_role: "cover".into(),
            title: "B封面".into(),
            copy_text: "".into(),
            layout_hint: "".into(),
            prompt: "Scene B1".into(),
            negative_prompt: "".into(),
        }],
    };
    let s2 = persist_planned_series(&db, &s1, &req1, plan2).unwrap();
    assert_ne!(s2.project.id, s1.project.id);
    assert_eq!(s2.project.title, "套图B");
    assert_eq!(repo_series::get_series_with_pages(&db, &s1.project.id).unwrap().pages.len(), 2);

    // list_all_series_with_pages includes ungenerated draft series too
    let all_with_pages = repo_series::list_all_series_with_pages(&db).unwrap();
    assert_eq!(all_with_pages.len(), 2);

    // 3. Test multiple historical assets on a single page + switching active + delete fallback
    let target_page = &s1.pages[0];
    let saved1 = vault.save_generated_image(&tiny_png_bytes(), Some("image/png")).unwrap();
    let saved2 = vault.save_generated_image(&tiny_png_bytes(), Some("image/png")).unwrap();

    for (idx, (gid, aid, saved, ts)) in [
        ("g-hist-1", "a-hist-1", saved1, 1000_i64),
        ("g-hist-2", "a-hist-2", saved2, 2000_i64),
    ]
    .into_iter()
    .enumerate()
    {
        repo_generations::insert_generation(
            &db,
            &GenerationRecord {
                id: gid.into(),
                status: "succeeded".into(),
                raw_prompt: format!("take {idx}"),
                refined_prompt: "".into(),
                negative_prompt: "".into(),
                recipe_blocks_json: "{}".into(),
                identity_guard_enabled: true,
                prompt_turns_json: "[]".into(),
                template_id: None,
                prompt_model_ref: None,
                image_provider_id: None,
                image_model_id: "gpt-image-2".into(),
                image_protocol: "images_api".into(),
                params_json: "{}".into(),
                reference_images_json: "[]".into(),
                error_message: None,
                duration_ms: Some(100),
                series_id: Some(s1.project.id.clone()),
                series_title: Some(s1.project.title.clone()),
                series_page_index: Some(0),
                series_page_title: Some(target_page.title.clone()),
                series_page_id: Some(target_page.id.clone()),
                source_generation_id: None,
                created_at: ts,
            },
        )
        .unwrap();
        repo_generations::insert_asset(
            &db,
            &AssetRecord {
                id: aid.into(),
                generation_id: gid.into(),
                asset_type: "image".into(),
                file_path: saved.file_path.clone(),
                thumb_path: saved.thumb_path.clone(),
                width: saved.width,
                height: saved.height,
                mime_type: saved.mime_type,
                file_size: Some(saved.file_size),
                is_favorite: false,
                tags_json: "[]".into(),
                poster_doc_json: None,
                series_page_id: Some(target_page.id.clone()),
                created_at: ts,
            },
        )
        .unwrap();
        repo_series::update_series_page_state(
            &db,
            &target_page.id,
            "succeeded",
            Some(gid),
            Some(aid),
            Some(&saved.file_path),
            Some(&saved.thumb_path),
            None,
        )
        .unwrap();
    }

    let page_loaded = repo_series::get_series_page_by_id(&db, &target_page.id).unwrap();
    assert_eq!(page_loaded.asset_id.as_deref(), Some("a-hist-2"));
    assert_eq!(page_loaded.history_assets.len(), 2);
    for other in [&s1.pages[1], &s2.pages[0]] {
        assert!(repo_series::set_series_page_active_asset(&db, &other.id, "a-hist-1").is_err());
        assert!(repo_series::get_series_page_by_id(&db, &other.id).unwrap().asset_id.is_none());
    }

    // Switch active take back to v1
    let switched = repo_series::set_series_page_active_asset(&db, &target_page.id, "a-hist-1").unwrap();
    assert_eq!(switched.asset_id.as_deref(), Some("a-hist-1"));
    let export_dir = TempDir::new().unwrap();
    let export = || crate::services::series_service::export_series_folder(
        &db, &vault, &s1.project.id, export_dir.path().to_str().unwrap(),
    ).unwrap();
    assert_eq!(export(), 1);
    let original = std::fs::read_dir(export_dir.path()).unwrap().next().unwrap().unwrap().path();
    std::fs::write(&original, b"prior export").unwrap();
    assert_eq!(export(), 1);
    assert_eq!(std::fs::read(&original).unwrap(), b"prior export");
    assert_eq!(std::fs::read_dir(export_dir.path()).unwrap().count(), 2);

    // Delete active take -> series_pages should automatically fall back to a-hist-2
    repo_generations::delete_asset(&db, "a-hist-1").unwrap();
    let after_del1 = repo_series::get_series_page_by_id(&db, &target_page.id).unwrap();
    assert_eq!(after_del1.asset_id.as_deref(), Some("a-hist-2"));
    assert_eq!(after_del1.history_assets.len(), 1);

    // Delete last take -> series_pages resets to pending
    repo_generations::delete_asset(&db, "a-hist-2").unwrap();
    let after_del2 = repo_series::get_series_page_by_id(&db, &target_page.id).unwrap();
    assert_eq!(after_del2.status, "pending");
    assert_eq!(after_del2.asset_id, None);
    assert!(after_del2.history_assets.is_empty());

    // Keep unused import happy
    let _ = SeriesPageInput {
        id: None,
        series_id: s1.project.id,
        page_index: 0,
        page_role: "cover".into(),
        title: "t".into(),
        copy_text: "".into(),
        layout_hint: "".into(),
        prompt: "p".into(),
        negative_prompt: "".into(),
        page_refs_json: "[]".into(),
    };
}

#[test]
fn test_delete_series_cascades_pages_assets_and_files() {
    use crate::db::repo_series;
    use crate::models::{GalleryQuery, SeriesPageInput, SeriesProjectInput};

    let dir = TempDir::new().unwrap();
    let db = Database::open_in_memory().unwrap();
    let vault = FileVault::new(dir.path().to_path_buf()).unwrap();

    let project = repo_series::save_series(
        &db,
        SeriesProjectInput {
            id: None,
            title: "待删除套图".into(),
            topic: "测试整套删除".into(),
            series_type: "xiaohongshu".into(),
            target_count: 2,
            target_lang: "zh".into(),
            style_bible: "".into(),
            recipe_blocks_json: "{}".into(),
            global_refs_json: "[]".into(),
            identity_guard_enabled: true,
            prompt_model_id: None,
            image_model_id: None,
            params_json: "{}".into(),
            concurrency: 2,
        },
    )
    .unwrap();

    let p1 = repo_series::save_series_page(
        &db,
        SeriesPageInput {
            id: None,
            series_id: project.id.clone(),
            page_index: 0,
            page_role: "cover".into(),
            title: "封面页".into(),
            copy_text: "".into(),
            layout_hint: "".into(),
            prompt: "cover".into(),
            negative_prompt: "".into(),
            page_refs_json: "[]".into(),
        },
    )
    .unwrap();

    let p2 = repo_series::save_series_page(
        &db,
        SeriesPageInput {
            id: None,
            series_id: project.id.clone(),
            page_index: 1,
            page_role: "step".into(),
            title: "步骤页".into(),
            copy_text: "".into(),
            layout_hint: "".into(),
            prompt: "step".into(),
            negative_prompt: "".into(),
            page_refs_json: "[]".into(),
        },
    )
    .unwrap();

    let mut series_saved_files = Vec::new();
    for (idx, (gid, aid, page_id, p_index, p_title)) in [
        ("g-del-1", "a-del-1", p1.id.clone(), 0i64, "封面页"),
        ("g-del-2", "a-del-2", p1.id.clone(), 0i64, "封面页"),
        ("g-del-3", "a-del-3", p2.id.clone(), 1i64, "步骤页"),
    ]
    .into_iter()
    .enumerate()
    {
        let saved = vault.save_generated_image(&tiny_png_bytes(), Some("image/png")).unwrap();
        let gen = GenerationRecord {
            id: gid.into(),
            status: "succeeded".into(),
            raw_prompt: format!("prompt-{idx}"),
            refined_prompt: "".into(),
            negative_prompt: "".into(),
            recipe_blocks_json: "{}".into(),
            identity_guard_enabled: true,
            prompt_turns_json: "[]".into(),
            template_id: None,
            prompt_model_ref: None,
            image_provider_id: None,
            image_model_id: "gpt-image-2".into(),
            image_protocol: "images_api".into(),
            params_json: "{}".into(),
            reference_images_json: "[]".into(),
            error_message: None,
            duration_ms: Some(100),
            series_id: Some(project.id.clone()),
            series_title: Some(project.title.clone()),
            series_page_index: Some(p_index),
            series_page_title: Some(p_title.into()),
            series_page_id: Some(page_id.clone()),
            source_generation_id: None,
            created_at: 2_000 + idx as i64,
        };
        repo_generations::insert_generation(&db, &gen).unwrap();
        repo_generations::insert_asset(
            &db,
            &AssetRecord {
                id: aid.into(),
                generation_id: gid.into(),
                asset_type: "image".into(),
                file_path: saved.file_path.clone(),
                thumb_path: saved.thumb_path.clone(),
                width: Some(1),
                height: Some(1),
                mime_type: "image/png".into(),
                file_size: Some(saved.file_size),
                is_favorite: false,
                tags_json: "[]".into(),
                poster_doc_json: None,
                series_page_id: Some(page_id.clone()),
                created_at: 2_000 + idx as i64,
            },
        )
        .unwrap();
        repo_series::update_series_page_state(
            &db,
            &page_id,
            "succeeded",
            Some(gid),
            Some(aid),
            Some(&saved.file_path),
            Some(&saved.thumb_path),
            None,
        )
        .unwrap();
        series_saved_files.push(saved);
    }

    // Also add 1 unrelated standalone asset
    let standalone_saved = vault
        .save_generated_image(&tiny_png_bytes(), Some("image/png"))
        .unwrap();
    repo_generations::insert_generation(
        &db,
        &GenerationRecord {
            id: "g-keep-1".into(),
            status: "succeeded".into(),
            raw_prompt: "standalone keep".into(),
            refined_prompt: "".into(),
            negative_prompt: "".into(),
            recipe_blocks_json: "{}".into(),
            identity_guard_enabled: true,
            prompt_turns_json: "[]".into(),
            template_id: None,
            prompt_model_ref: None,
            image_provider_id: None,
            image_model_id: "gpt-image-2".into(),
            image_protocol: "images_api".into(),
            params_json: "{}".into(),
            reference_images_json: "[]".into(),
            error_message: None,
            duration_ms: Some(100),
            series_id: None,
            series_title: None,
            series_page_index: None,
            series_page_title: None,
            series_page_id: None,
            source_generation_id: None,
            created_at: 5_000,
        },
    )
    .unwrap();
    repo_generations::insert_asset(
        &db,
        &AssetRecord {
            id: "a-keep-1".into(),
            generation_id: "g-keep-1".into(),
            asset_type: "image".into(),
            file_path: standalone_saved.file_path.clone(),
            thumb_path: standalone_saved.thumb_path.clone(),
            width: Some(1),
            height: Some(1),
            mime_type: "image/png".into(),
            file_size: Some(standalone_saved.file_size),
            is_favorite: false,
            tags_json: "[]".into(),
            poster_doc_json: None,
            series_page_id: None,
            created_at: 5_000,
        },
    )
    .unwrap();

    let summary = repo_series::get_series_delete_summary(&db, &project.id).unwrap();
    assert_eq!(summary.series_id, project.id);
    assert_eq!(summary.page_count, 2);
    assert_eq!(summary.asset_count, 3);
    assert_eq!(summary.sample_thumbs.len(), 3);

    let deleted_files = repo_series::delete_series(&db, &project.id).unwrap();
    assert_eq!(deleted_files.len(), 3);
    for (fp, tp) in &deleted_files {
        vault.delete_vault_rel(fp).unwrap();
        vault.delete_vault_rel(tp).unwrap();
        assert!(vault.resolve_vault_file(fp).is_err());
        assert!(vault.resolve_vault_file(tp).is_err());
    }

    assert!(repo_series::get_series_by_id(&db, &project.id).is_err());
    assert!(repo_series::list_all_series_with_pages(&db).unwrap().is_empty());

    let gallery = repo_generations::list_gallery(
        &db,
        &GalleryQuery {
            search: None,
            favorites_only: false,
            limit: Some(50),
            offset: Some(0),
        },
    )
    .unwrap();
    assert_eq!(gallery.len(), 1);
    assert_eq!(gallery[0].asset.id, "a-keep-1");
    assert!(vault
        .resolve_vault_file(&standalone_saved.file_path)
        .unwrap()
        .exists());
    assert!(vault
        .resolve_vault_file(&standalone_saved.thumb_path)
        .unwrap()
        .exists());
}

#[test]
fn test_delete_series_page_cascades_assets_and_keeps_other_pages() {
    use crate::db::repo_series;
    use crate::models::{GalleryQuery, SeriesPageInput, SeriesProjectInput};

    let dir = TempDir::new().unwrap();
    let db = Database::open_in_memory().unwrap();
    let vault = FileVault::new(dir.path().to_path_buf()).unwrap();

    let project = repo_series::save_series(
        &db,
        SeriesProjectInput {
            id: None,
            title: "单页删除测试套图".into(),
            topic: "测试".into(),
            series_type: "xiaohongshu".into(),
            target_count: 2,
            target_lang: "zh".into(),
            style_bible: "".into(),
            recipe_blocks_json: "{}".into(),
            global_refs_json: "[]".into(),
            identity_guard_enabled: true,
            prompt_model_id: None,
            image_model_id: None,
            params_json: "{}".into(),
            concurrency: 2,
        },
    )
    .unwrap();

    let p1 = repo_series::save_series_page(
        &db,
        SeriesPageInput {
            id: None,
            series_id: project.id.clone(),
            page_index: 0,
            page_role: "cover".into(),
            title: "待删页面".into(),
            copy_text: "".into(),
            layout_hint: "".into(),
            prompt: "p1".into(),
            negative_prompt: "".into(),
            page_refs_json: "[]".into(),
        },
    )
    .unwrap();

    let p2 = repo_series::save_series_page(
        &db,
        SeriesPageInput {
            id: None,
            series_id: project.id.clone(),
            page_index: 1,
            page_role: "step".into(),
            title: "保留页面".into(),
            copy_text: "".into(),
            layout_hint: "".into(),
            prompt: "p2".into(),
            negative_prompt: "".into(),
            page_refs_json: "[]".into(),
        },
    )
    .unwrap();

    let mut p1_files = Vec::new();
    let mut p2_saved = None;
    for (idx, (gid, aid, page_id, p_index, p_title)) in [
        ("gp-1", "ap-1", p1.id.clone(), 0i64, "待删页面"),
        ("gp-2", "ap-2", p1.id.clone(), 0i64, "待删页面"),
        ("gp-3", "ap-3", p2.id.clone(), 1i64, "保留页面"),
    ]
    .into_iter()
    .enumerate()
    {
        let saved = vault
            .save_generated_image(&tiny_png_bytes(), Some("image/png"))
            .unwrap();
        repo_generations::insert_generation(
            &db,
            &GenerationRecord {
                id: gid.into(),
                status: "succeeded".into(),
                raw_prompt: format!("page-prompt-{idx}"),
                refined_prompt: "".into(),
                negative_prompt: "".into(),
                recipe_blocks_json: "{}".into(),
                identity_guard_enabled: true,
                prompt_turns_json: "[]".into(),
                template_id: None,
                prompt_model_ref: None,
                image_provider_id: None,
                image_model_id: "gpt-image-2".into(),
                image_protocol: "images_api".into(),
                params_json: "{}".into(),
                reference_images_json: "[]".into(),
                error_message: None,
                duration_ms: Some(50),
                series_id: Some(project.id.clone()),
                series_title: Some(project.title.clone()),
                series_page_index: Some(p_index),
                series_page_title: Some(p_title.into()),
                series_page_id: Some(page_id.clone()),
                source_generation_id: None,
                created_at: 3_000 + idx as i64,
            },
        )
        .unwrap();
        repo_generations::insert_asset(
            &db,
            &AssetRecord {
                id: aid.into(),
                generation_id: gid.into(),
                asset_type: "image".into(),
                file_path: saved.file_path.clone(),
                thumb_path: saved.thumb_path.clone(),
                width: Some(1),
                height: Some(1),
                mime_type: "image/png".into(),
                file_size: Some(saved.file_size),
                is_favorite: false,
                tags_json: "[]".into(),
                poster_doc_json: None,
                series_page_id: Some(page_id.clone()),
                created_at: 3_000 + idx as i64,
            },
        )
        .unwrap();
        repo_series::update_series_page_state(
            &db,
            &page_id,
            "succeeded",
            Some(gid),
            Some(aid),
            Some(&saved.file_path),
            Some(&saved.thumb_path),
            None,
        )
        .unwrap();
        if page_id == p1.id {
            p1_files.push(saved);
        } else {
            p2_saved = Some(saved);
        }
    }

    let summary = repo_series::get_series_page_delete_summary(&db, &p1.id).unwrap();
    assert_eq!(summary.page_id, p1.id);
    assert_eq!(summary.asset_count, 2);
    assert_eq!(summary.sample_thumbs.len(), 2);

    let deleted_files = repo_series::delete_series_page(&db, &p1.id).unwrap();
    assert!(repo_series::delete_series_page(&db, &p1.id).is_err());
    assert_eq!(repo_series::get_series_page_by_id(&db, &p2.id).unwrap().page_index, 0);
    assert_eq!(deleted_files.len(), 2);
    for (fp, tp) in &deleted_files {
        vault.delete_vault_rel(fp).unwrap();
        vault.delete_vault_rel(tp).unwrap();
        assert!(vault.resolve_vault_file(fp).is_err());
        assert!(vault.resolve_vault_file(tp).is_err());
    }

    assert!(repo_series::get_series_page_by_id(&db, &p1.id).is_err());
    let loaded = repo_series::get_series_with_pages(&db, &project.id).unwrap();
    assert_eq!(loaded.pages.len(), 1);
    assert_eq!(loaded.pages[0].id, p2.id);
    assert_eq!(loaded.project.page_count, 1);

    let gallery = repo_generations::list_gallery(
        &db,
        &GalleryQuery {
            search: None,
            favorites_only: false,
            limit: Some(50),
            offset: Some(0),
        },
    )
    .unwrap();
    assert_eq!(gallery.len(), 1);
    assert_eq!(gallery[0].asset.id, "ap-3");
    let p2_files = p2_saved.unwrap();
    assert!(vault.resolve_vault_file(&p2_files.file_path).unwrap().exists());
    assert!(vault.resolve_vault_file(&p2_files.thumb_path).unwrap().exists());
}

#[test]
fn test_delete_standalone_asset_keeps_ungenerated_generation_recipe() {
    use crate::db::repo_series;
    use crate::models::{GalleryQuery, SeriesPageInput, SeriesProjectInput};

    let dir = TempDir::new().unwrap();
    let db = Database::open_in_memory().unwrap();
    let vault = FileVault::new(dir.path().to_path_buf()).unwrap();

    // 1. Standalone generation + asset
    let saved = vault
        .save_generated_image(&tiny_png_bytes(), Some("image/png"))
        .unwrap();
    repo_generations::insert_generation(
        &db,
        &GenerationRecord {
            id: "g-solo-draft".into(),
            status: "succeeded".into(),
            raw_prompt: "sunset portrait".into(),
            refined_prompt: "warm sunset editorial portrait".into(),
            negative_prompt: "".into(),
            recipe_blocks_json: "{}".into(),
            identity_guard_enabled: true,
            prompt_turns_json: "[]".into(),
            template_id: None,
            prompt_model_ref: None,
            image_provider_id: Some("prov-1".into()),
            image_model_id: "gpt-image-2".into(),
            image_protocol: "images_api".into(),
            params_json: "{}".into(),
            reference_images_json: "[]".into(),
            error_message: None,
            duration_ms: Some(120),
            series_id: None,
            series_title: None,
            series_page_index: None,
            series_page_title: None,
            series_page_id: None,
            source_generation_id: None,
            created_at: 1_000,
        },
    )
    .unwrap();
    repo_generations::insert_asset(
        &db,
        &AssetRecord {
            id: "a-solo-draft".into(),
            generation_id: "g-solo-draft".into(),
            asset_type: "image".into(),
            file_path: saved.file_path.clone(),
            thumb_path: saved.thumb_path.clone(),
            width: Some(1),
            height: Some(1),
            mime_type: "image/png".into(),
            file_size: Some(saved.file_size),
            is_favorite: false,
            tags_json: "[]".into(),
            poster_doc_json: None,
            series_page_id: None,
            created_at: 1_000,
        },
    )
    .unwrap();

    // 2. Also insert an ungenerated series-linked generation (must NOT appear in standalone drafts)
    let proj = repo_series::save_series(
        &db,
        SeriesProjectInput {
            id: None,
            title: "套图".into(),
            topic: "topic".into(),
            series_type: "xiaohongshu".into(),
            target_count: 1,
            target_lang: "zh".into(),
            style_bible: "".into(),
            recipe_blocks_json: "{}".into(),
            global_refs_json: "[]".into(),
            identity_guard_enabled: true,
            prompt_model_id: None,
            image_model_id: None,
            params_json: "{}".into(),
            concurrency: 2,
        },
    )
    .unwrap();
    let pg = repo_series::save_series_page(
        &db,
        SeriesPageInput {
            id: None,
            series_id: proj.id.clone(),
            page_index: 0,
            page_role: "cover".into(),
            title: "封面".into(),
            copy_text: "".into(),
            layout_hint: "".into(),
            prompt: "cover".into(),
            negative_prompt: "".into(),
            page_refs_json: "[]".into(),
        },
    )
    .unwrap();
    repo_generations::insert_generation(
        &db,
        &GenerationRecord {
            id: "g-series-orphan".into(),
            status: "failed".into(),
            raw_prompt: "series cover".into(),
            refined_prompt: "".into(),
            negative_prompt: "".into(),
            recipe_blocks_json: "{}".into(),
            identity_guard_enabled: true,
            prompt_turns_json: "[]".into(),
            template_id: None,
            prompt_model_ref: None,
            image_provider_id: None,
            image_model_id: "gpt-image-2".into(),
            image_protocol: "images_api".into(),
            params_json: "{}".into(),
            reference_images_json: "[]".into(),
            error_message: Some("err".into()),
            duration_ms: None,
            series_id: Some(proj.id),
            series_title: Some(proj.title),
            series_page_index: Some(0),
            series_page_title: Some("封面".into()),
            series_page_id: Some(pg.id),
            source_generation_id: None,
            created_at: 1_500,
        },
    )
    .unwrap();

    // While asset exists, list_ungenerated_generations is empty
    assert!(repo_generations::list_ungenerated_generations(&db, None, 50)
        .unwrap()
        .is_empty());

    // 3. Deleting the sole asset of a standalone generation removes both asset and orphaned generation (does NOT turn into 待生成)
    let (fp, tp) = repo_generations::delete_asset(&db, "a-solo-draft").unwrap();
    vault.delete_vault_rel(&fp).unwrap();
    vault.delete_vault_rel(&tp).unwrap();
    assert!(repo_generations::get_generation_by_id(&db, "g-solo-draft").is_err());
    assert!(repo_generations::list_ungenerated_generations(&db, None, 50)
        .unwrap()
        .is_empty());

    // 4. Multi-asset standalone batch: deleting 1 of 2 preserves generation; deleting the 2nd removes it
    let batch_saved1 = vault
        .save_generated_image(&tiny_png_bytes(), Some("image/png"))
        .unwrap();
    let batch_saved2 = vault
        .save_generated_image(&tiny_png_bytes(), Some("image/png"))
        .unwrap();
    repo_generations::insert_generation(
        &db,
        &GenerationRecord {
            id: "g-solo-batch".into(),
            status: "succeeded".into(),
            raw_prompt: "two cats".into(),
            refined_prompt: "".into(),
            negative_prompt: "".into(),
            recipe_blocks_json: "{}".into(),
            identity_guard_enabled: true,
            prompt_turns_json: "[]".into(),
            template_id: None,
            prompt_model_ref: None,
            image_provider_id: None,
            image_model_id: "gpt-image-2".into(),
            image_protocol: "images_api".into(),
            params_json: "{}".into(),
            reference_images_json: "[]".into(),
            error_message: None,
            duration_ms: Some(100),
            series_id: None,
            series_title: None,
            series_page_index: None,
            series_page_title: None,
            series_page_id: None,
            source_generation_id: None,
            created_at: 1_800,
        },
    )
    .unwrap();
    for (aid, s) in [("a-batch-1", &batch_saved1), ("a-batch-2", &batch_saved2)] {
        repo_generations::insert_asset(
            &db,
            &AssetRecord {
                id: aid.into(),
                generation_id: "g-solo-batch".into(),
                asset_type: "image".into(),
                file_path: s.file_path.clone(),
                thumb_path: s.thumb_path.clone(),
                width: Some(1),
                height: Some(1),
                mime_type: "image/png".into(),
                file_size: Some(s.file_size),
                is_favorite: false,
                tags_json: "[]".into(),
                poster_doc_json: None,
                series_page_id: None,
                created_at: 1_800,
            },
        )
        .unwrap();
    }
    for (offset, expected) in [(0, "a-batch-2"), (1, "a-batch-1")] {
        let page = repo_generations::list_gallery(&db, &GalleryQuery {
            search: None, favorites_only: false, limit: Some(1), offset: Some(offset),
        }).unwrap();
        assert_eq!(page[0].asset.id, expected);
    }
    let (fp1, tp1) = repo_generations::delete_asset(&db, "a-batch-1").unwrap();
    vault.delete_vault_rel(&fp1).unwrap();
    vault.delete_vault_rel(&tp1).unwrap();
    assert!(repo_generations::get_generation_by_id(&db, "g-solo-batch").is_ok());

    let (fp2, tp2) = repo_generations::delete_asset(&db, "a-batch-2").unwrap();
    vault.delete_vault_rel(&fp2).unwrap();
    vault.delete_vault_rel(&tp2).unwrap();
    assert!(repo_generations::get_generation_by_id(&db, "g-solo-batch").is_err());

    // 5. Legacy orphaned `succeeded` generation (0 assets) is excluded, while `failed` standalone generation still appears in ungenerated list, disappears on rerun, and can be deleted cleanly
    repo_generations::insert_generation(
        &db,
        &GenerationRecord {
            id: "g-solo-legacy-orphan".into(),
            status: "succeeded".into(),
            raw_prompt: "sunset legacy orphan".into(),
            refined_prompt: "".into(),
            negative_prompt: "".into(),
            recipe_blocks_json: "{}".into(),
            identity_guard_enabled: true,
            prompt_turns_json: "[]".into(),
            template_id: None,
            prompt_model_ref: None,
            image_provider_id: None,
            image_model_id: "gpt-image-2".into(),
            image_protocol: "images_api".into(),
            params_json: "{}".into(),
            reference_images_json: "[]".into(),
            error_message: None,
            duration_ms: Some(100),
            series_id: None,
            series_title: None,
            series_page_index: None,
            series_page_title: None,
            series_page_id: None,
            source_generation_id: None,
            created_at: 1_850,
        },
    )
    .unwrap();
    repo_generations::insert_generation(
        &db,
        &GenerationRecord {
            id: "g-solo-failed".into(),
            status: "failed".into(),
            raw_prompt: "sunset harbor".into(),
            refined_prompt: "".into(),
            negative_prompt: "".into(),
            recipe_blocks_json: "{}".into(),
            identity_guard_enabled: true,
            prompt_turns_json: "[]".into(),
            template_id: None,
            prompt_model_ref: None,
            image_provider_id: None,
            image_model_id: "gpt-image-2".into(),
            image_protocol: "images_api".into(),
            params_json: "{}".into(),
            reference_images_json: "[]".into(),
            error_message: Some("timeout".into()),
            duration_ms: None,
            series_id: None,
            series_title: None,
            series_page_index: None,
            series_page_title: None,
            series_page_id: None,
            source_generation_id: None,
            created_at: 1_900,
        },
    )
    .unwrap();
    assert!(repo_generations::list_ungenerated_generations(&db, Some("sun%et"), 50).unwrap().is_empty());
    let drafts = repo_generations::list_ungenerated_generations(&db, Some("sunset"), 50).unwrap();
    assert_eq!(drafts.len(), 1);
    assert_eq!(drafts[0].id, "g-solo-failed");

    repo_generations::reset_generation_for_rerun(
        &db,
        "g-solo-failed",
        "prov-1",
        "gpt-image-2",
        "images_api",
        "[]",
    )
    .unwrap();
    let saved2 = vault
        .save_generated_image(&tiny_png_bytes(), Some("image/png"))
        .unwrap();
    repo_generations::insert_asset(
        &db,
        &AssetRecord {
            id: "a-solo-failed-2".into(),
            generation_id: "g-solo-failed".into(),
            asset_type: "image".into(),
            file_path: saved2.file_path,
            thumb_path: saved2.thumb_path,
            width: Some(1),
            height: Some(1),
            mime_type: "image/png".into(),
            file_size: Some(saved2.file_size),
            is_favorite: false,
            tags_json: "[]".into(),
            poster_doc_json: None,
            series_page_id: None,
            created_at: 2_000,
        },
    )
    .unwrap();
    assert!(repo_generations::list_ungenerated_generations(&db, None, 50)
        .unwrap()
        .is_empty());

    let files = repo_generations::delete_generation(&db, "g-solo-failed").unwrap();
    assert_eq!(files.len(), 1);
    assert!(repo_generations::get_generation_by_id(&db, "g-solo-failed").is_err());
    assert!(repo_generations::list_gallery(
        &db,
        &GalleryQuery {
            search: None,
            favorites_only: false,
            limit: Some(50),
            offset: Some(0),
        }
    )
    .unwrap()
    .is_empty());
}

#[test]
fn test_pack_thumb_cache_hits_jpeg_on_second_call() {
    let pack_dir = TempDir::new().unwrap();
    let data_dir = TempDir::new().unwrap();
    let img_dir = pack_dir.path().join("img");
    std::fs::create_dir_all(&img_dir).unwrap();
    let rel_path = "img/pose_01.png";
    std::fs::write(pack_dir.path().join(rel_path), tiny_png_bytes()).unwrap();

    let vault = FileVault::new(data_dir.path().to_path_buf()).unwrap();
    assert!(vault.find_cached_pack_thumb("pack-1", rel_path).is_none());

    let generated = vault
        .get_or_create_pack_thumb("pack-1", pack_dir.path(), rel_path)
        .unwrap();
    assert_eq!(generated.extension().and_then(|s| s.to_str()), Some("jpg"));
    assert!(generated.is_file());

    let cached = vault.find_cached_pack_thumb("pack-1", rel_path);
    assert_eq!(cached.as_deref(), Some(generated.as_path()));
}

#[test]
fn test_recipe_block_presets_seed_and_crud() {
    use crate::models::RecipeBlockPresetInput;

    let dir = TempDir::new().unwrap();
    let db_path = dir.path().join("blocks.db");
    let db = Database::open(&db_path).unwrap();
    let initial = repo_providers::list_recipe_blocks(&db).unwrap();
    assert_eq!(initial.len(), 15);
    assert_eq!(initial.iter().filter(|b| b.block_type == "style").count(), 6);
    assert_eq!(initial.iter().filter(|b| b.block_type == "color").count(), 5);
    assert_eq!(initial.iter().filter(|b| b.block_type == "layout").count(), 4);

    let created = repo_providers::save_recipe_block(
        &db,
        RecipeBlockPresetInput {
            id: None,
            block_type: "style".into(),
            label: "赛博霓虹木刻".into(),
            prompt: "cyberpunk neon woodcut print aesthetic".into(),
            swatch: None,
            sort_order: 99,
        },
    )
    .unwrap();
    assert!(!created.is_builtin);
    assert_eq!(created.label, "赛博霓虹木刻");

    let updated = repo_providers::save_recipe_block(
        &db,
        RecipeBlockPresetInput {
            id: Some(created.id.clone()),
            block_type: "color".into(),
            label: "赛博霓虹配色".into(),
            prompt: "electric cyan and deep obsidian shadow".into(),
            swatch: Some("#06B6D4".into()),
            sort_order: 88,
        },
    )
    .unwrap();
    assert_eq!(updated.block_type, "color");
    assert_eq!(updated.swatch.as_deref(), Some("#06B6D4"));

    repo_providers::delete_recipe_block(&db, &created.id).unwrap();
    // Built-in presets cannot be deleted
    repo_providers::delete_recipe_block(&db, "style-editorial-ink").unwrap();
    drop(db);

    let db_reopened = Database::open(&db_path).unwrap();
    let after_del = repo_providers::list_recipe_blocks(&db_reopened).unwrap();
    assert_eq!(after_del.len(), 15);
    assert!(after_del.iter().any(|b| b.id == "style-editorial-ink"));
    assert!(!after_del.iter().any(|b| b.id == created.id));
}

#[test]
fn test_storage_location_custom_and_fallback_to_default() {
    use crate::storage::location::{
        load_configured_custom_dir, resolve_startup_location, save_configured_custom_dir,
        STORAGE_CONFIG_FILENAME,
    };

    let default_dir = TempDir::new().unwrap();
    let custom_parent = TempDir::new().unwrap();
    let custom_dir = custom_parent.path().join("custom-vault");
    std::fs::create_dir_all(&custom_dir).unwrap();

    // 1. Default startup with no config file
    let info_default = resolve_startup_location(default_dir.path()).unwrap();
    assert!(!info_default.is_custom);
    assert!(!info_default.fallback_to_default);
    assert_eq!(
        info_default.active_dir,
        default_dir.path().to_string_lossy().to_string()
    );

    // 2. Configure valid custom dir -> resolves to custom_dir
    save_configured_custom_dir(default_dir.path(), Some(&custom_dir)).unwrap();
    let info_custom = resolve_startup_location(default_dir.path()).unwrap();
    assert!(info_custom.is_custom);
    assert!(!info_custom.fallback_to_default);
    assert!(info_custom.fallback_reason.is_none());
    assert_eq!(
        info_custom.active_dir,
        custom_dir.to_string_lossy().to_string()
    );

    // 3. Remove custom dir -> automatically falls back to default_dir AND does not recreate missing dir or wipe config
    std::fs::remove_dir_all(&custom_dir).unwrap();
    let info_fallback = resolve_startup_location(default_dir.path()).unwrap();
    assert!(!info_fallback.is_custom);
    assert!(info_fallback.fallback_to_default);
    assert!(info_fallback.fallback_reason.is_some());
    assert_eq!(
        info_fallback.active_dir,
        default_dir.path().to_string_lossy().to_string()
    );
    assert_eq!(
        info_fallback.configured_custom_dir.as_deref(),
        Some(custom_dir.to_string_lossy().as_ref())
    );
    assert!(!custom_dir.exists());
    assert!(default_dir.path().join(STORAGE_CONFIG_FILENAME).is_file());
    assert_eq!(
        load_configured_custom_dir(default_dir.path()).as_deref(),
        Some(custom_dir.as_path())
    );

    // 4. Reconnect the custom folder -> next resolve picks it up automatically again
    std::fs::create_dir_all(&custom_dir).unwrap();
    let info_recovered = resolve_startup_location(default_dir.path()).unwrap();
    assert!(info_recovered.is_custom);
    assert!(!info_recovered.fallback_to_default);
    assert_eq!(
        info_recovered.active_dir,
        custom_dir.to_string_lossy().to_string()
    );

    // 5. Clear custom configuration -> resets back to default without fallback
    save_configured_custom_dir(default_dir.path(), None).unwrap();
    let info_reset = resolve_startup_location(default_dir.path()).unwrap();
    assert!(!info_reset.is_custom);
    assert!(!info_reset.fallback_to_default);
    assert!(info_reset.configured_custom_dir.is_none());
}

#[test]
fn test_storage_migration_and_portable_ref_resolution() {
    use crate::models::{ProviderInput, ReferenceImageSlot};
    use crate::services::prompt_service::resolve_slot_file_path;
    use crate::storage::location::copy_data_dir_contents;

    let src_dir = TempDir::new().unwrap();
    let dst_dir = TempDir::new().unwrap();
    let sample_ref = src_dir.path().join("sample_input.png");
    std::fs::write(&sample_ref, tiny_png_bytes()).unwrap();

    // Seed data in src_dir: DB, secrets, generated asset, and archived ref image
    let db = Database::open(&src_dir.path().join("kadro.db")).unwrap();
    let vault = FileVault::new(src_dir.path().to_path_buf()).unwrap();
    let secrets = SecretStore::new(src_dir.path().to_path_buf());

    let provider = repo_providers::save_provider(
        &db,
        &secrets,
        ProviderInput {
            id: None,
            name: "迁移测试渠道".into(),
            preset_type: "openai".into(),
            base_url: "https://api.example.com/v1".into(),
            api_key: Some("sk-migrate-secret-123456".into()),
            extra_headers_json: "{}".into(),
            enabled: true,
        },
    )
    .unwrap();

    let saved_asset = vault
        .save_generated_image(&tiny_png_bytes(), Some("image/png"))
        .unwrap();
    let archived_rel = vault.archive_reference_image(&sample_ref).unwrap();
    assert!(
        archived_rel.starts_with("refs/"),
        "archived reference path should be vault-relative, got {archived_rel}"
    );

    // Non-destructive copy to dst_dir
    db.checkpoint_wal().unwrap();
    copy_data_dir_contents(src_dir.path(), dst_dir.path()).unwrap();

    // Verify source still exists (non-destructive)
    assert!(src_dir.path().join("kadro.db").is_file());
    assert!(vault.resolve_vault_file(&archived_rel).is_ok());

    // Live hot-switch db, vault, secrets to dst_dir
    db.reopen(&dst_dir.path().join("kadro.db")).unwrap();
    vault.set_data_dir(dst_dir.path().to_path_buf()).unwrap();
    secrets.set_data_dir(dst_dir.path().to_path_buf());

    // Remove src_dir completely to prove dst_dir is self-contained
    let old_abs_legacy_path = src_dir
        .path()
        .join("vault")
        .join(&archived_rel)
        .to_string_lossy()
        .to_string();
    drop(src_dir);

    // DB and secrets read from migrated dst_dir
    let loaded_provider = repo_providers::list_providers(&db, &secrets)
        .unwrap()
        .into_iter()
        .find(|p| p.id == provider.id)
        .unwrap();
    assert_eq!(loaded_provider.name, "迁移测试渠道");
    assert!(loaded_provider.has_api_key);
    assert_eq!(
        loaded_provider.api_key_masked.as_deref(),
        Some(crate::storage::secrets::mask_secret("sk-migrate-secret-123456").as_str())
    );

    // Generated asset resolves under dst_dir vault
    let resolved_asset = vault.resolve_vault_file(&saved_asset.file_path).unwrap();
    assert!(resolved_asset.starts_with(dst_dir.path().canonicalize().unwrap()));
    assert!(resolved_asset.is_file());

    // Relative reference slot resolves under dst_dir vault
    let rel_slot = ReferenceImageSlot {
        id: "slot-rel".into(),
        role: "subject".into(),
        source: "vault".into(),
        local_path: archived_rel.clone(),
        pack_id: None,
        pack_item_id: None,
        label: "sample".into(),
    };
    let resolved_rel = resolve_slot_file_path(&db, &vault, &rel_slot).unwrap();
    assert!(resolved_rel.starts_with(dst_dir.path().canonicalize().unwrap()));
    assert!(resolved_rel.is_file());

    // Legacy absolute `/vault/refs/...` slot from old directory also resolves to migrated dst_dir vault
    let legacy_slot = ReferenceImageSlot {
        id: "slot-legacy".into(),
        role: "subject".into(),
        source: "vault".into(),
        local_path: old_abs_legacy_path,
        pack_id: None,
        pack_item_id: None,
        label: "sample".into(),
    };
    let resolved_legacy = resolve_slot_file_path(&db, &vault, &legacy_slot).unwrap();
    assert_eq!(resolved_legacy, resolved_rel);
}

#[test]
fn test_app_settings_defaults_backward_compat_and_clamping() {
    let db = Database::open_in_memory().unwrap();

    // 1. Legacy app_config JSON without default_prompt_lang / default_concurrency
    let legacy_json = serde_json::json!({
        "default_prompt_model_id": null,
        "default_image_model_id": null,
        "theme": "dark",
        "sfw_only": true,
        "identity_guard_default": true
    })
    .to_string();
    db.with_conn(|conn| {
        conn.execute(
            "INSERT INTO app_settings (key, value_json) VALUES ('app_config', ?1)
             ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json",
            rusqlite::params![legacy_json],
        )?;
        Ok(())
    })
    .unwrap();

    let loaded_legacy = repo_providers::get_settings(&db).unwrap();
    assert_eq!(loaded_legacy.default_prompt_lang, "en");
    assert_eq!(loaded_legacy.default_concurrency, 2);
    assert_eq!(loaded_legacy.ui_font_size, "standard");

    // 2. Persist explicit valid values
    let mut updated = loaded_legacy;
    updated.default_prompt_lang = "zh".into();
    updated.default_concurrency = 4;
    updated.ui_font_size = "comfortable".into();
    let saved = repo_providers::save_settings(&db, &updated).unwrap();
    assert_eq!(saved.default_prompt_lang, "zh");
    assert_eq!(saved.default_concurrency, 4);
    assert_eq!(saved.ui_font_size, "comfortable");

    let reloaded = repo_providers::get_settings(&db).unwrap();
    assert_eq!(reloaded.default_prompt_lang, "zh");
    assert_eq!(reloaded.default_concurrency, 4);
    assert_eq!(reloaded.ui_font_size, "comfortable");

    // 3. Invalid prompt lang, ui_font_size & out-of-range concurrency are normalized/clamped
    let mut invalid_high = reloaded.clone();
    invalid_high.default_prompt_lang = "jp".into();
    invalid_high.default_concurrency = 99;
    invalid_high.ui_font_size = "huge".into();
    let saved_high = repo_providers::save_settings(&db, &invalid_high).unwrap();
    assert_eq!(saved_high.default_prompt_lang, "en");
    assert_eq!(saved_high.default_concurrency, 4);
    assert_eq!(saved_high.ui_font_size, "standard");

    let mut invalid_low = reloaded;
    invalid_low.default_prompt_lang = "bilingual".into();
    invalid_low.default_concurrency = 0;
    invalid_low.ui_font_size = "compact".into();
    let saved_low = repo_providers::save_settings(&db, &invalid_low).unwrap();
    assert_eq!(saved_low.default_prompt_lang, "bilingual");
    assert_eq!(saved_low.default_concurrency, 1);
    assert_eq!(saved_low.ui_font_size, "compact");
}

#[test]
fn test_macos_open_data_dir_handles_dot_app_bundle_name() {
    use std::ffi::OsString;
    use crate::commands::gallery::build_macos_open_args;

    let root = TempDir::new().unwrap();

    // 1. `.app` data dir with `vault/` subdir -> `open -R <dir>/vault`
    let app_dir_with_vault = root.path().join("case1/com.kadro.app");
    let vault_dir = app_dir_with_vault.join("vault");
    std::fs::create_dir_all(&vault_dir).unwrap();
    assert_eq!(
        build_macos_open_args(&app_dir_with_vault),
        vec![OsString::from("-R"), vault_dir.into_os_string()]
    );

    // 2. `.app` data dir with only `kadro.db` -> `open -R <dir>/kadro.db`
    let app_dir_with_db = root.path().join("case2/com.kadro.app");
    std::fs::create_dir_all(&app_dir_with_db).unwrap();
    let db_file = app_dir_with_db.join("kadro.db");
    std::fs::write(&db_file, b"").unwrap();
    assert_eq!(
        build_macos_open_args(&app_dir_with_db),
        vec![OsString::from("-R"), db_file.into_os_string()]
    );

    // 3. Normal custom folder -> opens directory directly without `-R`
    let normal_dir = root.path().join("custom-data");
    std::fs::create_dir_all(&normal_dir).unwrap();
    assert_eq!(
        build_macos_open_args(&normal_dir),
        vec![normal_dir.into_os_string()]
    );
}

#[test]
fn test_storage_migrate_back_to_default_backs_up_existing_db() {
    use crate::models::ProviderInput;
    use crate::storage::location::copy_data_dir_contents;

    let default_dir = TempDir::new().unwrap();
    let custom_dir = TempDir::new().unwrap();

    // 1. Seed default_dir with Provider A
    let db = Database::open(&default_dir.path().join("kadro.db")).unwrap();
    let vault = FileVault::new(default_dir.path().to_path_buf()).unwrap();
    let secrets = SecretStore::new(default_dir.path().to_path_buf());

    repo_providers::save_provider(
        &db,
        &secrets,
        ProviderInput {
            id: None,
            name: "默认目录渠道A".into(),
            preset_type: "openai".into(),
            base_url: "https://api-a.example.com/v1".into(),
            api_key: Some("sk-default-key".into()),
            extra_headers_json: "{}".into(),
            enabled: true,
        },
    )
    .unwrap();

    // 2. Non-destructive migration to custom_dir (default_dir/kadro.db remains)
    db.checkpoint_wal().unwrap();
    copy_data_dir_contents(default_dir.path(), custom_dir.path()).unwrap();
    assert!(default_dir.path().join("kadro.db").is_file());

    db.reopen(&custom_dir.path().join("kadro.db")).unwrap();
    vault.set_data_dir(custom_dir.path().to_path_buf()).unwrap();
    secrets.set_data_dir(custom_dir.path().to_path_buf());

    // Add Provider B while running on custom_dir
    repo_providers::save_provider(
        &db,
        &secrets,
        ProviderInput {
            id: None,
            name: "自定义目录渠道B".into(),
            preset_type: "openai".into(),
            base_url: "https://api-b.example.com/v1".into(),
            api_key: Some("sk-custom-key".into()),
            extra_headers_json: "{}".into(),
            enabled: true,
        },
    )
    .unwrap();

    // 3. Migrate back from custom_dir to default_dir (which already has old kadro.db)
    db.checkpoint_wal().unwrap();
    copy_data_dir_contents(custom_dir.path(), default_dir.path()).unwrap();
    db.reopen(&default_dir.path().join("kadro.db")).unwrap();
    vault.set_data_dir(default_dir.path().to_path_buf()).unwrap();
    secrets.set_data_dir(default_dir.path().to_path_buf());

    // Verify backup folder created with old kadro.db
    let backups_dir = default_dir.path().join("backups");
    assert!(backups_dir.is_dir());
    let backup_entries: Vec<_> = std::fs::read_dir(&backups_dir)
        .unwrap()
        .filter_map(Result::ok)
        .collect();
    assert_eq!(backup_entries.len(), 1);
    let backup_sub = backup_entries[0].path();
    assert!(backup_sub
        .file_name()
        .and_then(|n| n.to_str())
        .is_some_and(|n| n.starts_with("pre-migrate-")));
    assert!(backup_sub.join("kadro.db").is_file());

    // Verify reopened default_dir DB contains both A and B and secret for B works
    let providers = repo_providers::list_providers(&db, &secrets).unwrap();
    assert!(providers.iter().any(|p| p.name == "默认目录渠道A"));
    let pb = providers
        .iter()
        .find(|p| p.name == "自定义目录渠道B")
        .unwrap();
    assert!(pb.has_api_key);
    assert_eq!(
        pb.api_key_masked.as_deref(),
        Some(crate::storage::secrets::mask_secret("sk-custom-key").as_str())
    );
}

#[test]
fn test_inspiration_templates_crud_search_and_archive_bytes() {
    use crate::db::repo_inspirations;
    use crate::models::{InspirationQuery, InspirationTemplateInput};

    let dir = TempDir::new().unwrap();
    let db = Database::open_in_memory().unwrap();
    let vault = FileVault::new(dir.path().to_path_buf()).unwrap();

    // Archive raw PNG bytes + generate WebP thumbnail
    let archived = vault
        .archive_reference_bytes(&tiny_png_bytes(), Some("image/png"))
        .unwrap();
    assert!(archived.image_path.starts_with("refs/"));
    assert!(archived.thumb_path.starts_with("thumbs/refs/"));
    assert!(vault.resolve_vault_file(&archived.image_path).unwrap().is_file());
    assert!(vault.resolve_vault_file(&archived.thumb_path).unwrap().is_file());

    // Save two inspiration templates (first with multiple sample images, second text-only)
    let samples_json = format!(
        r#"[{{"id":"s1","image_path":"{}","thumb_path":"{}"}},{{"id":"s2","image_path":"refs/demo-sample-2.png","thumb_path":"thumbs/refs/demo-sample-2.webp"}}]"#,
        archived.image_path, archived.thumb_path
    );
    let refs_json = format!(
        r#"[{{"id":"r1","image_path":"{}","thumb_path":"{}","role":"pose","label":"姿势参考"}}]"#,
        archived.image_path, archived.thumb_path
    );
    let saved1 = repo_inspirations::save_inspiration(
        &db,
        InspirationTemplateInput {
            id: None,
            title: "暗调胶片港风".into(),
            image_path: "".into(),
            thumb_path: "".into(),
            sample_images_json: samples_json.clone(),
            reference_images_json: refs_json.clone(),
            original_prompt: "35mm Kodak Portra portrait of a woman under neon rain".into(),
            template_prompt: "35mm Kodak Portra portrait of {{subject}} under {{lighting}}".into(),
            variables_json: r#"[{"key":"subject","label":"主体","default_value":"a woman"}]"#.into(),
            negative_prompt: "lowres, blurry".into(),
            category: "人像".into(),
            tags_json: r#"["胶片","夜景"]"#.into(),
            default_ref_role: "style".into(),
            aspect_ratio: "3:4".into(),
            source_url: "https://example.com/demo/1".into(),
            source_author: "@film_creator".into(),
            notes: "适合夜景人像".into(),
            is_favorite: Some(false),
        },
    )
    .unwrap();
    assert_eq!(saved1.sample_images_json, samples_json);
    assert_eq!(saved1.image_path, archived.image_path);
    assert_eq!(saved1.thumb_path, archived.thumb_path);
    assert_eq!(saved1.reference_images_json, refs_json);

    let saved2 = repo_inspirations::save_inspiration(
        &db,
        InspirationTemplateInput {
            id: None,
            title: "极简茶饮海报".into(),
            image_path: "".into(),
            thumb_path: "".into(),
            sample_images_json: "[]".into(),
            reference_images_json: "[]".into(),
            original_prompt: "Swiss grid tea packaging poster".into(),
            template_prompt: "Swiss grid {{product}} packaging poster".into(),
            variables_json: "[]".into(),
            negative_prompt: "".into(),
            category: "海报".into(),
            tags_json: r#"["平面","排版"]"#.into(),
            default_ref_role: "general".into(),
            aspect_ratio: "1:1".into(),
            source_url: "".into(),
            source_author: "@poster_lab".into(),
            notes: "".into(),
            is_favorite: Some(false),
        },
    )
    .unwrap();

    // Search by tag/author
    let by_tag = repo_inspirations::list_inspirations(
        &db,
        &InspirationQuery {
            search: Some("胶片".into()),
            category: None,
            favorites_only: false,
            limit: None,
        },
    )
    .unwrap();
    assert_eq!(by_tag.len(), 1);
    assert_eq!(by_tag[0].id, saved1.id);

    // Filter by category
    let by_cat = repo_inspirations::list_inspirations(
        &db,
        &InspirationQuery {
            search: None,
            category: Some("海报".into()),
            favorites_only: false,
            limit: None,
        },
    )
    .unwrap();
    assert_eq!(by_cat.len(), 1);
    assert_eq!(by_cat[0].id, saved2.id);

    // Toggle favorite and verify favorites_only filter
    assert!(repo_inspirations::toggle_inspiration_favorite(&db, &saved2.id).unwrap());
    let favs = repo_inspirations::list_inspirations(
        &db,
        &InspirationQuery {
            search: None,
            category: None,
            favorites_only: true,
            limit: None,
        },
    )
    .unwrap();
    assert_eq!(favs.len(), 1);
    assert_eq!(favs[0].id, saved2.id);

    // Increment usage
    assert_eq!(
        repo_inspirations::increment_inspiration_usage(&db, &saved1.id).unwrap(),
        1
    );
    assert_eq!(
        repo_inspirations::increment_inspiration_usage(&db, &saved1.id).unwrap(),
        2
    );

    // Delete
    repo_inspirations::delete_inspiration(&db, &saved1.id).unwrap();
    let remaining = repo_inspirations::list_inspirations(&db, &InspirationQuery::default()).unwrap();
    assert_eq!(remaining.len(), 1);
    assert_eq!(remaining[0].id, saved2.id);
}

#[test]
fn test_parse_extracted_template_json() {
    use crate::services::prompt_service::parse_extracted_template_json;

    let raw = r#"```json
{
  "title": "复古杂志人像",
  "category": "人像",
  "tags": ["胶片", "杂志封面"],
  "template_prompt": "Editorial 35mm film photo of {{subject}} wearing {{outfit}}, soft tungsten key light",
  "variables": [
    { "key": "subject", "label": "人物主体", "default_value": "a young woman" },
    { "key": "outfit", "label": "服装穿搭", "default_value": "vintage blazer" }
  ]
}
```"#;

    let parsed = parse_extracted_template_json(raw).unwrap();
    assert_eq!(parsed.title, "复古杂志人像");
    assert_eq!(parsed.category, "人像");
    assert_eq!(parsed.tags, vec!["胶片", "杂志封面"]);
    assert_eq!(parsed.variables.len(), 2);
    assert_eq!(parsed.variables[0].key, "subject");
    assert_eq!(parsed.variables[1].default_value, "vintage blazer");
}

#[test]
fn test_generation_source_lineage_and_independent_deletion() {
    let db = Database::open_in_memory().unwrap();

    let parent_gen = GenerationRecord {
        id: "gen-parent".into(),
        status: "succeeded".into(),
        raw_prompt: "parent prompt".into(),
        refined_prompt: "parent refined".into(),
        negative_prompt: String::new(),
        recipe_blocks_json: "{}".into(),
        identity_guard_enabled: true,
        prompt_turns_json: "[]".into(),
        template_id: None,
        prompt_model_ref: None,
        image_provider_id: None,
        image_model_id: "gpt-image-1".into(),
        image_protocol: "images_api".into(),
        params_json: "{}".into(),
        reference_images_json: "[]".into(),
        error_message: None,
        duration_ms: Some(100),
        series_id: None,
        series_title: None,
        series_page_index: None,
        series_page_title: None,
        series_page_id: None,
        source_generation_id: None,
        created_at: 1_000,
    };
    repo_generations::insert_generation(&db, &parent_gen).unwrap();
    repo_generations::insert_asset(
        &db,
        &AssetRecord {
            id: "asset-parent".into(),
            generation_id: "gen-parent".into(),
            asset_type: "image".into(),
            file_path: "assets/parent.png".into(),
            thumb_path: "thumbs/parent.webp".into(),
            width: Some(1024),
            height: Some(1024),
            mime_type: "image/png".into(),
            file_size: Some(10),
            is_favorite: false,
            tags_json: "[]".into(),
            poster_doc_json: None,
            series_page_id: None,
            created_at: 1_000,
        },
    )
    .unwrap();

    let child_gen = GenerationRecord {
        id: "gen-child".into(),
        status: "succeeded".into(),
        raw_prompt: "child prompt".into(),
        refined_prompt: "child refined".into(),
        negative_prompt: String::new(),
        recipe_blocks_json: "{}".into(),
        identity_guard_enabled: true,
        prompt_turns_json: r#"[{"role":"user","content":"tweak","created_at":2}]"#.into(),
        template_id: None,
        prompt_model_ref: None,
        image_provider_id: None,
        image_model_id: "gpt-image-1".into(),
        image_protocol: "images_api".into(),
        params_json: "{}".into(),
        reference_images_json: "[]".into(),
        error_message: None,
        duration_ms: Some(120),
        series_id: None,
        series_title: None,
        series_page_index: None,
        series_page_title: None,
        series_page_id: None,
        source_generation_id: Some("gen-parent".into()),
        created_at: 2_000,
    };
    repo_generations::insert_generation(&db, &child_gen).unwrap();
    repo_generations::insert_asset(
        &db,
        &AssetRecord {
            id: "asset-child".into(),
            generation_id: "gen-child".into(),
            asset_type: "image".into(),
            file_path: "assets/child.png".into(),
            thumb_path: "thumbs/child.webp".into(),
            width: Some(1024),
            height: Some(1024),
            mime_type: "image/png".into(),
            file_size: Some(10),
            is_favorite: false,
            tags_json: "[]".into(),
            poster_doc_json: None,
            series_page_id: None,
            created_at: 2_000,
        },
    )
    .unwrap();

    let loaded_child = repo_generations::get_generation_by_id(&db, "gen-child").unwrap();
    assert_eq!(
        loaded_child.source_generation_id.as_deref(),
        Some("gen-parent")
    );

    let items = repo_generations::list_gallery(
        &db,
        &GalleryQuery {
            search: None,
            favorites_only: false,
            limit: Some(10),
            offset: Some(0),
        },
    )
    .unwrap();
    assert_eq!(items.len(), 2);
    let gallery_child = items.iter().find(|i| i.asset.id == "asset-child").unwrap();
    assert_eq!(
        gallery_child.generation.source_generation_id.as_deref(),
        Some("gen-parent")
    );

    // Deleting parent asset/generation must preserve child generation and its source_generation_id
    repo_generations::delete_asset(&db, "asset-parent").unwrap();
    let remaining = repo_generations::list_gallery(
        &db,
        &GalleryQuery {
            search: None,
            favorites_only: false,
            limit: Some(10),
            offset: Some(0),
        },
    )
    .unwrap();
    assert_eq!(remaining.len(), 1);
    assert_eq!(remaining[0].asset.id, "asset-child");
    assert_eq!(
        remaining[0].generation.source_generation_id.as_deref(),
        Some("gen-parent")
    );
}

#[test]
fn test_delete_intermediate_generation_reparents_children_to_ancestor() {
    let db = Database::open_in_memory().unwrap();

    let make_gen = |id: &str, source_id: Option<&str>, ts: i64| GenerationRecord {
        id: id.into(),
        status: "succeeded".into(),
        raw_prompt: format!("prompt {id}"),
        refined_prompt: format!("refined {id}"),
        negative_prompt: String::new(),
        recipe_blocks_json: "{}".into(),
        identity_guard_enabled: true,
        prompt_turns_json: "[]".into(),
        template_id: None,
        prompt_model_ref: None,
        image_provider_id: None,
        image_model_id: "gpt-image-1".into(),
        image_protocol: "images_api".into(),
        params_json: "{}".into(),
        reference_images_json: "[]".into(),
        error_message: None,
        duration_ms: Some(100),
        series_id: None,
        series_title: None,
        series_page_index: None,
        series_page_title: None,
        series_page_id: None,
        source_generation_id: source_id.map(ToString::to_string),
        created_at: ts,
    };

    repo_generations::insert_generation(&db, &make_gen("gen-a", None, 1_000)).unwrap();
    repo_generations::insert_generation(&db, &make_gen("gen-b", Some("gen-a"), 2_000)).unwrap();
    repo_generations::insert_generation(&db, &make_gen("gen-c", Some("gen-b"), 3_000)).unwrap();

    repo_generations::insert_generation(&db, &make_gen("gen-d", Some("gen-c"), 4_000)).unwrap();
    db.with_conn(|conn| {
        conn.execute("INSERT INTO assets (id, generation_id, file_path, thumb_path, mime_type, created_at)
                      VALUES ('img', 'gen-d', 'img', 'thumb', 'image/png', 3000)", [])?;
        Ok(())
    }).unwrap();

    // Deleting intermediate node B bridges C -> A
    repo_generations::delete_generation(&db, "gen-b").unwrap();
    assert!(repo_generations::get_generation_by_id(&db, "gen-b").is_err());
    let loaded_c = repo_generations::get_generation_by_id(&db, "gen-c").unwrap();
    assert_eq!(loaded_c.source_generation_id.as_deref(), Some("gen-a"));
    repo_generations::insert_generation(&db, &make_gen("gen-e", Some("gen-d"), 5_000)).unwrap();
    repo_generations::delete_asset(&db, "img").unwrap();
    let child = repo_generations::get_generation_by_id(&db, "gen-e").unwrap();
    assert_eq!(child.source_generation_id.as_deref(), Some("gen-c"));

    // Deleting root node A preserves C's soft-linked reference to deleted root gen-a
    repo_generations::delete_generation(&db, "gen-a").unwrap();
    let loaded_c_after_root = repo_generations::get_generation_by_id(&db, "gen-c").unwrap();
    assert_eq!(
        loaded_c_after_root.source_generation_id.as_deref(),
        Some("gen-a")
    );
}

#[test]
fn test_quit_guard_requires_double_press_within_window() {
    use std::time::{Duration, Instant};

    use crate::{QuitDecision, QuitGuard};

    let mut guard = QuitGuard::new(Duration::from_millis(2000));
    let t0 = Instant::now();

    // First Cmd+Q prompts confirmation
    assert_eq!(guard.register_attempt_at(t0), QuitDecision::PromptConfirmation);

    // Second Cmd+Q after window expired prompts again instead of exiting
    let t_expired = t0 + Duration::from_millis(2500);
    assert_eq!(
        guard.register_attempt_at(t_expired),
        QuitDecision::PromptConfirmation
    );

    // Second Cmd+Q within window confirms exit and resets state
    let t_confirm = t_expired + Duration::from_millis(800);
    assert_eq!(
        guard.register_attempt_at(t_confirm),
        QuitDecision::ConfirmExit
    );

    // Next attempt starts a fresh cycle
    assert_eq!(
        guard.register_attempt_at(t_confirm + Duration::from_millis(100)),
        QuitDecision::PromptConfirmation
    );
}

#[test]
fn test_recover_interrupted_jobs_clears_stale_running_records() {
    use crate::db::repo_generations;
    use crate::models::GenerationRecord;

    let db = Database::open_in_memory().unwrap();
    let running_gen = GenerationRecord {
        id: "gen-stale-running".into(),
        status: "running".into(),
        raw_prompt: "a glowing lighthouse".into(),
        refined_prompt: "a glowing lighthouse".into(),
        negative_prompt: "".into(),
        recipe_blocks_json: "{}".into(),
        identity_guard_enabled: true,
        prompt_turns_json: "[]".into(),
        template_id: None,
        prompt_model_ref: None,
        image_provider_id: None,
        image_model_id: "gpt-image-1".into(),
        image_protocol: "images_api".into(),
        params_json: "{}".into(),
        reference_images_json: "[]".into(),
        error_message: None,
        duration_ms: None,
        series_id: None,
        series_title: None,
        series_page_index: None,
        series_page_title: None,
        series_page_id: None,
        source_generation_id: None,
        created_at: 1000,
    };
    repo_generations::insert_generation(&db, &running_gen).unwrap();

    let recovered = db.recover_interrupted_jobs().unwrap();
    assert_eq!(recovered, 1);

    let reloaded = repo_generations::get_generation_by_id(&db, "gen-stale-running").unwrap();
    assert_eq!(reloaded.status, "cancelled");
    assert!(reloaded.error_message.unwrap_or_default().contains("中断"));
}

#[test]
fn test_kadro_pack_json_scan() {
    let dir = TempDir::new().unwrap();
    let pack_dir = dir.path().join("my-kadro-pack");
    std::fs::create_dir_all(pack_dir.join("images")).unwrap();
    std::fs::write(pack_dir.join("images/a.png"), tiny_png_bytes()).unwrap();
    std::fs::write(
        pack_dir.join("kadro-pack.json"),
        json!({
            "schema_version": 1,
            "id": "kadro-demo",
            "name": "Kadro 标准包",
            "items": [
                {
                    "id": "item-1",
                    "title": "测试参考图",
                    "kind": "reference_image",
                    "role": "subject",
                    "category": "角色",
                    "image_path": "images/a.png"
                }
            ]
        })
        .to_string(),
    )
    .unwrap();

    assert_eq!(detect_pack_type(&pack_dir), "kadro");
    let (pack, items) = scan_directory(&pack_dir, None).unwrap();
    assert_eq!(pack.id, "kadro-demo");
    assert_eq!(pack.pack_type, "kadro");
    assert_eq!(items.len(), 1);
    assert_eq!(items[0].title, "测试参考图");
}

#[test]
fn test_app_settings_ui_language_defaults_and_persists() {
    use crate::db::repo_providers;
    use crate::models::AppSettings;

    // Legacy JSON without `ui_language` deserializes cleanly with `"system"` default
    let legacy_json = r#"{
        "default_prompt_model_id": null,
        "default_image_model_id": null,
        "theme": "dark",
        "sfw_only": true,
        "identity_guard_default": true,
        "default_prompt_lang": "en",
        "default_concurrency": 2,
        "ui_font_size": "standard"
    }"#;
    let parsed: AppSettings = serde_json::from_str(legacy_json).unwrap();
    assert_eq!(parsed.ui_language, "system");

    let db = Database::open_in_memory().unwrap();
    let initial = repo_providers::get_settings(&db).unwrap();
    assert_eq!(initial.ui_language, "system");

    let mut updated = initial.clone();
    updated.ui_language = "en".into();
    repo_providers::save_settings(&db, &updated).unwrap();
    let reloaded = repo_providers::get_settings(&db).unwrap();
    assert_eq!(reloaded.ui_language, "en");
}

#[test]
fn test_resolve_startup_locale_and_normalize() {
    use crate::{normalize_locale, resolve_startup_locale_with_env};

    assert_eq!(normalize_locale("en"), "en");
    assert_eq!(normalize_locale("en-US"), "en");
    assert_eq!(normalize_locale("zh-CN"), "zh-CN");
    assert_eq!(normalize_locale("other"), "zh-CN");

    assert_eq!(resolve_startup_locale_with_env("en", Some("zh_CN.UTF-8")), "en");
    assert_eq!(resolve_startup_locale_with_env("zh-CN", Some("en_US.UTF-8")), "zh-CN");
    assert_eq!(resolve_startup_locale_with_env("system", Some("zh_CN.UTF-8")), "zh-CN");
    assert_eq!(resolve_startup_locale_with_env("system", Some("en_US.UTF-8")), "en");
    assert_eq!(resolve_startup_locale_with_env("system", Some("C.UTF-8")), "zh-CN");
    assert_eq!(resolve_startup_locale_with_env("system", None), "zh-CN");
}

#[test]
fn test_extract_inspiration_template_respects_locale() {
    use crate::services::prompt_service::{
        build_inspiration_extract_system_prompt, parse_extracted_template_json_for_locale,
    };

    let en_prompt = build_inspiration_extract_system_prompt("en");
    assert!(en_prompt.contains("Portrait|Poster|Product|Illustration|Photography|UI Design|General"));
    assert!(en_prompt.contains("English UI label"));

    let zh_prompt = build_inspiration_extract_system_prompt("zh-CN");
    assert!(zh_prompt.contains("人像|海报|产品|插画|摄影|UI设计|通用"));
    assert!(zh_prompt.contains("Chinese UI label"));
    for prompt in [zh_prompt, en_prompt] {
        assert!(prompt.contains("Reuse the same placeholder"));
        assert!(prompt.contains("reflections relative to the variable"));
    }

    let minimal_json = r#"{"template_prompt":"A {{subject}} in daylight"}"#;
    let en_draft = parse_extracted_template_json_for_locale(minimal_json, true).unwrap();
    assert_eq!(en_draft.title, "AI Extracted Template");
    assert_eq!(en_draft.category, "General");

    let zh_draft = parse_extracted_template_json_for_locale(minimal_json, false).unwrap();
    assert_eq!(zh_draft.title, "AI 提炼模板");
    assert_eq!(zh_draft.category, "通用");
}
