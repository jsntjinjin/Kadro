use std::collections::HashSet;
use std::path::PathBuf;
use std::sync::Arc;

use chrono::Utc;
use serde_json::{json, Value};
use tauri::{AppHandle, Emitter};
use tokio::sync::Semaphore;
use tokio_util::sync::CancellationToken;
use uuid::Uuid;

use crate::db::{repo_providers, repo_series, Database};
use crate::error::{AppError, AppResult};
use crate::models::{
    GenerationParams, GenerationRequest, RecipeBlocks, ReferenceImageSlot, SeriesBatchRequest,
    SeriesPage, SeriesPageEvent, SeriesPlanRequest, SeriesPlanResult, SeriesProjectInput,
    SeriesWithPages,
};
use crate::services::http::{build_client, endpoint_url};
use crate::services::image_service;
use crate::services::prompt_service::{build_identity_guard, compose_recipe_context};
use crate::storage::secrets::SecretStore;
use crate::storage::vault::FileVault;

pub fn sync_recipe_social_size(blocks: &mut RecipeBlocks, size: Option<&str>) {
    let trimmed = size.map(str::trim).unwrap_or("");
    let normalized = match trimmed {
        "" | "auto" => {
            blocks.social_size_id = None;
            blocks.social_size_label = None;
            return;
        }
        "1024x1024" => "1:1",
        "1536x1024" => "3:2",
        "1024x1536" => "2:3",
        other => other,
    };

    let matched = match normalized {
        "1:1" => Some(("size-1-1", "1:1 方图")),
        "3:2" => Some(("size-3-2", "3:2 横版")),
        "2:3" => Some(("size-2-3", "2:3 竖版")),
        "3:4" => Some(("size-3-4", "3:4 竖版")),
        "4:3" => Some(("size-4-3", "4:3 横版")),
        "9:16" => Some(("size-9-16", "9:16 竖版海报")),
        "16:9" => Some(("size-16-9", "16:9 横幅")),
        "21:9" => Some(("size-21-9", "21:9 电影宽幅")),
        _ => None,
    };

    if let Some((id, label)) = matched {
        blocks.social_size_id = Some(id.to_string());
        blocks.social_size_label = Some(label.to_string());
    } else {
        blocks.social_size_id = None;
        blocks.social_size_label = Some(normalized.to_string());
    }
}

pub fn build_series_planner_messages(
    topic: &str,
    series_type: &str,
    target_count: i64,
    target_lang: &str,
    recipe_blocks: &RecipeBlocks,
    global_refs: &[ReferenceImageSlot],
) -> Vec<Value> {
    let type_desc = match series_type {
        "xiaohongshu" => "Xiaohongshu (小红书) visual carousel deck: eye-catching cover, structured tips/highlights, clean visual hierarchy with text breathing room",
        "knowledge_card" => "Knowledge cards (知识卡片): crisp infographic structure, distinct sections, balanced typography space, high clarity",
        "tutorial" => "Step-by-step visual guide (步骤教程): hook cover, sequential numbered steps with clear visual continuity, final summary",
        "comic" => "Sequential comic / storyboard panels (漫画分镜): consistent protagonist, cohesive setting, clear narrative progression across panels",
        "ecommerce" => "E-commerce product showcase set (电商套图): hero shot, feature callout angles, lifestyle scene, detail close-up, spec summary",
        _ => "Cohesive multi-image visual series",
    };

    let lang_rule = match target_lang {
        "zh" => "LANGUAGE REQUIREMENT: Write ALL generated values — `title`, `style_bible`, `copy_text`, `layout_hint`, `prompt`, and `negative_prompt` — in natural, vivid, descriptive Simplified Chinese (简体中文). Only keep `page_role` as the enum keyword.",
        "bilingual" => "Write `prompt` in precise English for image generators, while keeping `title` and `copy_text` in the user's preferred language (e.g. Chinese) so in-image display text stays crisp.",
        _ => "Write `prompt`, `style_bible`, and `layout_hint` in fluent English; keep `title` clear and concise.",
    };

    let system = format!(
        "You are an AI Visual Series Art Director. Given a short user topic, break it down into exactly {target_count} cohesive, sequentially ordered visual pages.\n\
         Series Format: {type_desc}.\n\
         {lang_rule}\n\
         CRITICAL: Define a strong `style_bible` that locks the shared art style, medium, color palette, lighting, and recurring subject/character appearance across EVERY page.\n\
         Return ONLY valid JSON matching this exact schema (no extra commentary):\n\
         {{\n\
           \"title\": \"Short overall series title\",\n\
           \"style_bible\": \"Shared art direction, medium, palette, lighting, and character visual anchors applied to every page\",\n\
           \"pages\": [\n\
             {{\n\
               \"page_role\": \"cover | step | compare | detail | summary | story\",\n\
               \"title\": \"Short page title\",\n\
               \"copy_text\": \"Exact short text to render inside the image, or empty string if no text overlay needed\",\n\
               \"layout_hint\": \"Composition and negative space guidance\",\n\
               \"prompt\": \"Detailed scene description for this specific page\",\n\
               \"negative_prompt\": \"Optional artifacts to avoid\"\n\
             }}\n\
           ]\n\
         }}"
    );

    let mut user_parts = vec![format!("Topic:\n{}", topic.trim())];
    let recipe_ctx = compose_recipe_context(recipe_blocks);
    if !recipe_ctx.is_empty() {
        user_parts.push(format!("Locked Visual Recipe Blocks:\n{recipe_ctx}"));
    }
    if !global_refs.is_empty() {
        user_parts.push(format!(
            "Global Reference Images Locked for All Pages:{}",
            build_identity_guard(global_refs)
        ));
    }

    vec![
        json!({ "role": "system", "content": system }),
        json!({ "role": "user", "content": user_parts.join("\n\n") }),
    ]
}

pub fn parse_series_plan_json(raw: &str) -> AppResult<SeriesPlanResult> {
    let trimmed = raw.trim();
    if let Ok(parsed) = serde_json::from_str::<SeriesPlanResult>(trimmed) {
        return validate_plan_result(parsed);
    }

    // Extract JSON from ```json ... ``` or outermost { ... }
    let stripped = if let Some(start) = trimmed.find("```json") {
        let after = &trimmed[start + 7..];
        after.split("```").next().unwrap_or(after).trim()
    } else if let Some(start) = trimmed.find("```") {
        let after = &trimmed[start + 3..];
        after.split("```").next().unwrap_or(after).trim()
    } else {
        trimmed
    };

    if let Ok(parsed) = serde_json::from_str::<SeriesPlanResult>(stripped) {
        return validate_plan_result(parsed);
    }

    if let (Some(first_brace), Some(last_brace)) = (stripped.find('{'), stripped.rfind('}')) {
        if first_brace < last_brace {
            let candidate = &stripped[first_brace..=last_brace];
            if let Ok(parsed) = serde_json::from_str::<SeriesPlanResult>(candidate) {
                return validate_plan_result(parsed);
            }
        }
    }

    Err(AppError::Protocol(
        "AI 规划返回内容不是有效 JSON 格式，请重试或更换文本模型".into(),
    ))
}

fn validate_plan_result(mut plan: SeriesPlanResult) -> AppResult<SeriesPlanResult> {
    if plan.pages.is_empty() {
        return Err(AppError::Protocol("AI 规划返回了空页面列表".into()));
    }
    if plan.title.trim().is_empty() {
        plan.title = "AI 规划套图".to_string();
    }
    for (idx, p) in plan.pages.iter_mut().enumerate() {
        if p.title.trim().is_empty() {
            p.title = format!("第 {} 页", idx + 1);
        }
        if p.page_role.trim().is_empty() {
            p.page_role = if idx == 0 { "cover" } else { "step" }.to_string();
        }
    }
    Ok(plan)
}

pub fn compose_series_page_prompt(
    style_bible: &str,
    page: &SeriesPage,
    recipe_blocks: &RecipeBlocks,
    target_lang: &str,
) -> String {
    let is_zh = target_lang == "zh";
    let mut parts = Vec::new();
    if !style_bible.trim().is_empty() {
        let header = if is_zh { "[全局画风圣经]" } else { "[Global Style Bible]" };
        parts.push(format!("{header}\n{}", style_bible.trim()));
    }
    let recipe_ctx = compose_recipe_context(recipe_blocks);
    if !recipe_ctx.is_empty() {
        let header = if is_zh { "[视觉配方]" } else { "[Visual Recipe]" };
        parts.push(format!("{header}\n{recipe_ctx}"));
    }
    let scene = if page.prompt.trim().is_empty() {
        page.title.trim()
    } else {
        page.prompt.trim()
    };
    let scene_header = if is_zh { "[本页场景]" } else { "[Page Scene]" };
    parts.push(format!("{scene_header}\n{scene}"));

    if !page.layout_hint.trim().is_empty() {
        let layout_header = if is_zh { "[构图版式]" } else { "[Layout]" };
        parts.push(format!("{layout_header}\n{}", page.layout_hint.trim()));
    }
    if !page.copy_text.trim().is_empty() {
        if is_zh {
            parts.push(format!(
                "[画面内文字]\n请在画面中清晰、准确、工整地渲染以下文字：\"{}\"",
                page.copy_text.trim()
            ));
        } else {
            parts.push(format!(
                "[In-Image Copy]\nRender the exact text clearly and legibly in clean typography: \"{}\"",
                page.copy_text.trim()
            ));
        }
    }

    parts.join("\n\n")
}

pub fn merge_series_references(
    global_refs: &[ReferenceImageSlot],
    page_refs: &[ReferenceImageSlot],
) -> Vec<ReferenceImageSlot> {
    let mut merged = Vec::with_capacity(global_refs.len() + page_refs.len());
    let mut seen = HashSet::new();

    for slot in global_refs.iter().chain(page_refs.iter()) {
        let key = format!("{}:{}:{}", slot.source, slot.local_path, slot.role);
        if seen.insert(key) {
            merged.push(slot.clone());
        }
    }
    merged
}

pub async fn plan_series(
    db: &Database,
    secrets: &SecretStore,
    req: SeriesPlanRequest,
) -> AppResult<SeriesWithPages> {
    if req.topic.trim().is_empty() {
        return Err(AppError::Validation("请输入套图主题".into()));
    }
    let existing = repo_series::get_series_with_pages(db, &req.series_id)?;
    let model = repo_providers::get_model_by_id(db, &req.prompt_model_id)?;
    let (provider, api_key) =
        repo_providers::get_provider_with_secret(db, secrets, &model.provider_id)?;

    let count = req.target_count.clamp(2, 12);
    let messages = build_series_planner_messages(
        &req.topic,
        &req.series_type,
        count,
        &req.target_lang,
        &req.recipe_blocks,
        &req.global_refs,
    );

    let client = build_client(&provider, api_key.as_deref(), 120)?;
    let url = endpoint_url(&provider.base_url, "chat/completions");
    let body = json!({
        "model": model.model_id,
        "messages": messages,
        "stream": false,
        "temperature": 0.7
    });

    let resp = client.post(&url).json(&body).send().await?;
    let status = resp.status();
    if !status.is_success() {
        let msg = resp.text().await.unwrap_or_default();
        return Err(AppError::Provider {
            status: status.as_u16(),
            message: msg,
        });
    }

    let val: Value = resp.json().await?;
    let content = val
        .get("choices")
        .and_then(|c| c.get(0))
        .and_then(|c0| c0.get("message"))
        .and_then(|m| m.get("content"))
        .and_then(|s| s.as_str())
        .ok_or_else(|| AppError::Protocol("规划模型未返回有效内容".into()))?;

    let plan = parse_series_plan_json(content)?;
    persist_planned_series(db, &existing, &req, plan)
}

pub fn persist_planned_series(
    db: &Database,
    existing: &SeriesWithPages,
    req: &SeriesPlanRequest,
    plan: SeriesPlanResult,
) -> AppResult<SeriesWithPages> {
    let count = req.target_count.clamp(2, 12);
    let target_series_id = if existing.pages.is_empty() {
        repo_series::update_series_plan_fields(
            db,
            &req.series_id,
            &plan.title,
            req.topic.trim(),
            &req.series_type,
            count,
            &req.target_lang,
            &plan.style_bible,
            &req.prompt_model_id,
        )?;
        req.series_id.clone()
    } else {
        // Never overwrite an existing series that already has pages: create a new series project inheriting settings
        let created = repo_series::save_series(
            db,
            SeriesProjectInput {
                id: None,
                title: plan.title.clone(),
                topic: req.topic.trim().to_string(),
                series_type: req.series_type.clone(),
                target_count: count,
                target_lang: req.target_lang.clone(),
                style_bible: plan.style_bible.clone(),
                recipe_blocks_json: serde_json::to_string(&req.recipe_blocks)?,
                global_refs_json: serde_json::to_string(&req.global_refs)?,
                identity_guard_enabled: existing.project.identity_guard_enabled,
                prompt_model_id: Some(req.prompt_model_id.clone()),
                image_model_id: existing.project.image_model_id.clone(),
                params_json: existing.project.params_json.clone(),
                concurrency: existing.project.concurrency,
            },
        )?;
        created.id
    };

    let now = Utc::now().timestamp_millis();
    let pages: Vec<SeriesPage> = plan
        .pages
        .into_iter()
        .enumerate()
        .map(|(idx, d)| SeriesPage {
            id: Uuid::new_v4().to_string(),
            series_id: target_series_id.clone(),
            page_index: idx as i64,
            page_role: d.page_role,
            title: d.title,
            copy_text: d.copy_text,
            layout_hint: d.layout_hint,
            prompt: d.prompt,
            negative_prompt: d.negative_prompt,
            page_refs_json: "[]".to_string(),
            status: "pending".to_string(),
            generation_id: None,
            asset_id: None,
            file_path: None,
            thumb_path: None,
            error_message: None,
            history_assets: Vec::new(),
            created_at: now,
            updated_at: now,
        })
        .collect();

    repo_series::replace_series_pages(db, &target_series_id, &pages)?;
    repo_series::get_series_with_pages(db, &target_series_id)
}

pub async fn run_series_batch(
    app: AppHandle,
    db: Arc<Database>,
    secrets: Arc<SecretStore>,
    vault: Arc<FileVault>,
    req: SeriesBatchRequest,
    cancel: CancellationToken,
) -> AppResult<()> {
    let data = repo_series::get_series_with_pages(&db, &req.series_id)?;
    let project = data.project;
    let image_model_id = project
        .image_model_id
        .clone()
        .filter(|s| !s.trim().is_empty())
        .ok_or_else(|| AppError::Validation("请先为该套图选择生图模型".into()))?;

    let mut recipe_blocks: RecipeBlocks =
        serde_json::from_str(&project.recipe_blocks_json).unwrap_or_default();
    let global_refs: Vec<ReferenceImageSlot> =
        serde_json::from_str(&project.global_refs_json).unwrap_or_default();
    let mut base_params: GenerationParams =
        serde_json::from_str(&project.params_json).unwrap_or_default();
    sync_recipe_social_size(&mut recipe_blocks, base_params.size.as_deref());
    base_params.n = Some(1); // Series generates 1 coherent output per page

    let target_pages: Vec<SeriesPage> = data
        .pages
        .into_iter()
        .filter(|p| {
            if let Some(ref ids) = req.page_ids {
                ids.contains(&p.id)
            } else if req.force_all {
                true
            } else {
                p.status != "succeeded"
            }
        })
        .collect();

    if target_pages.is_empty() {
        return Err(AppError::Validation("没有待生成的页面".into()));
    }

    repo_series::update_series_status(&db, &project.id, "running")?;

    let sem = Arc::new(Semaphore::new(project.concurrency.clamp(1, 4) as usize));
    let target_ids: Vec<_> = target_pages.iter().map(|page| page.id.clone()).collect();
    let mut handles = Vec::with_capacity(target_pages.len());

    for page in target_pages {
        let permit = sem.clone().acquire_owned().await.map_err(|_| AppError::Cancelled)?;
        if cancel.is_cancelled() {
            drop(permit);
            break;
        }

        let app_c = app.clone();
        let db_c = db.clone();
        let secrets_c = secrets.clone();
        let vault_c = vault.clone();
        let cancel_c = cancel.clone();

        let series_id = project.id.clone();
        let series_title = project.title.clone();
        let style_bible = project.style_bible.clone();
        let target_lang = project.target_lang.clone();
        let identity_guard_enabled = project.identity_guard_enabled;
        let prompt_model_ref = project.prompt_model_id.clone();
        let img_model_id = image_model_id.clone();
        let recipe_c = recipe_blocks.clone();
        let global_refs_c = global_refs.clone();
        let params_c = base_params.clone();

        let handle = tokio::spawn(async move {
            let _permit = permit;
            let page_id = page.id.clone();

            let _ = repo_series::update_series_page_state(
                &db_c,
                &page_id,
                "running",
                None,
                None,
                None,
                None,
                None,
            );
            emit_page_event(&app_c, &series_id, &page_id, "running", None, None, None, None, None);

            if cancel_c.is_cancelled() {
                let _ = repo_series::update_series_page_state(
                    &db_c,
                    &page_id,
                    "cancelled",
                    None,
                    None,
                    None,
                    None,
                    Some("任务已取消"),
                );
                emit_page_event(
                    &app_c,
                    &series_id,
                    &page_id,
                    "cancelled",
                    None,
                    None,
                    None,
                    None,
                    Some("任务已取消".to_string()),
                );
                return;
            }

            let page_refs: Vec<ReferenceImageSlot> =
                serde_json::from_str(&page.page_refs_json).unwrap_or_default();
            let merged_refs = merge_series_references(&global_refs_c, &page_refs);
            let final_refined =
                compose_series_page_prompt(&style_bible, &page, &recipe_c, &target_lang);

            let gen_id = Uuid::new_v4().to_string();
            let gen_req = GenerationRequest {
                raw_prompt: format!("[{}] {}", page.title, page.prompt),
                refined_prompt: final_refined,
                negative_prompt: page.negative_prompt.clone(),
                recipe_blocks: recipe_c,
                identity_guard_enabled,
                prompt_turns: Vec::new(),
                template_id: None,
                prompt_model_ref,
                image_model_id: img_model_id,
                params: params_c,
                reference_images: merged_refs,
                series_id: Some(series_id.clone()),
                series_title: Some(series_title),
                series_page_index: Some(page.page_index),
                series_page_title: Some(page.title.clone()),
                series_page_id: Some(page_id.clone()),
                source_generation_id: None,
            };

            match image_service::execute_generation(
                &db_c,
                &secrets_c,
                &vault_c,
                &gen_id,
                gen_req,
                cancel_c,
            )
            .await
            {
                Ok(items) => {
                    if let Some(first) = items.first() {
                        let _ = repo_series::update_series_page_state(
                            &db_c,
                            &page_id,
                            "succeeded",
                            Some(&gen_id),
                            Some(&first.asset.id),
                            Some(&first.asset.file_path),
                            Some(&first.asset.thumb_path),
                            None,
                        );
                        emit_page_event(
                            &app_c,
                            &series_id,
                            &page_id,
                            "succeeded",
                            Some(gen_id),
                            Some(first.asset.id.clone()),
                            Some(first.asset.file_path.clone()),
                            Some(first.asset.thumb_path.clone()),
                            None,
                        );
                    }
                }
                Err(AppError::Cancelled) => {
                    let _ = repo_series::update_series_page_state(
                        &db_c,
                        &page_id,
                        "cancelled",
                        None,
                        None,
                        None,
                        None,
                        Some("任务已取消"),
                    );
                    emit_page_event(
                        &app_c,
                        &series_id,
                        &page_id,
                        "cancelled",
                        None,
                        None,
                        None,
                        None,
                        Some("任务已取消".to_string()),
                    );
                }
                Err(err) => {
                    let msg = err.to_string();
                    let _ = repo_series::update_series_page_state(
                        &db_c,
                        &page_id,
                        "failed",
                        None,
                        None,
                        None,
                        None,
                        Some(&msg),
                    );
                    emit_page_event(
                        &app_c,
                        &series_id,
                        &page_id,
                        "failed",
                        None,
                        None,
                        None,
                        None,
                        Some(msg),
                    );
                }
            }
        });
        handles.push(handle);
    }

    let mut worker_failed = false;
    for handle in handles {
        worker_failed |= handle.await.is_err();
    }

    let refreshed = repo_series::get_series_with_pages(&db, &project.id)?;
    let all_done = !refreshed.pages.is_empty()
        && refreshed.pages.iter().all(|p| p.status == "succeeded");
    let cancelled = cancel.is_cancelled();
    let final_status = if cancelled {
        "cancelled"
    } else if all_done {
        "completed"
    } else {
        "partial"
    };
    repo_series::update_series_status(&db, &project.id, final_status)?;

    if cancelled {
        return Err(AppError::Cancelled);
    }
    if worker_failed || target_ids.iter().any(|id| !refreshed.pages.iter().any(|page| {
        page.id == *id && page.status == "succeeded" && page.asset_id.is_some()
    })) {
        return Err(AppError::Validation("部分页面生成失败，请查看分镜详情".into()));
    }
    Ok(())
}

#[allow(clippy::too_many_arguments)]
fn emit_page_event(
    app: &AppHandle,
    series_id: &str,
    page_id: &str,
    status: &str,
    generation_id: Option<String>,
    asset_id: Option<String>,
    file_path: Option<String>,
    thumb_path: Option<String>,
    error_message: Option<String>,
) {
    let _ = app.emit(
        "series-page-updated",
        SeriesPageEvent {
            series_id: series_id.to_string(),
            page_id: page_id.to_string(),
            status: status.to_string(),
            generation_id,
            asset_id,
            file_path,
            thumb_path,
            error_message,
        },
    );
}

pub fn export_series_folder(
    db: &Database,
    vault: &FileVault,
    series_id: &str,
    target_dir: &str,
) -> AppResult<usize> {
    let data = repo_series::get_series_with_pages(db, series_id)?;
    let out_dir = PathBuf::from(target_dir);
    std::fs::create_dir_all(&out_dir)?;

    let mut count = 0;
    for (idx, page) in data.pages.iter().enumerate() {
        let Some(ref rel) = page.file_path else {
            continue;
        };
        if page.status != "succeeded" {
            continue;
        }
        let src = vault.resolve_vault_file(rel)?;
        let ext = src
            .extension()
            .and_then(|e| e.to_str())
            .unwrap_or("png");
        let safe_title: String = page
            .title
            .chars()
            .take(60)
            .map(|c| {
                if c.is_alphanumeric() || ('\u{4e00}'..='\u{9fff}').contains(&c) || c == '-' || c == '_' {
                    c
                } else {
                    '_'
                }
            })
            .collect();
        let stem = format!("{:02}-{}", idx + 1, safe_title.trim_matches('_'));
        let mut source = std::fs::File::open(&src)?;
        let mut path = out_dir.join(format!("{stem}.{ext}"));
        let mut version = 1;
        let mut output = loop {
            match std::fs::File::create_new(&path) {
                Ok(file) => break file,
                Err(err) if err.kind() == std::io::ErrorKind::AlreadyExists => {
                    version += 1;
                    path = out_dir.join(format!("{stem} ({version}).{ext}"));
                }
                Err(err) => return Err(err.into()),
            }
        };
        if let Err(err) = std::io::copy(&mut source, &mut output) {
            drop(output);
            let _ = std::fs::remove_file(path);
            return Err(err.into());
        }
        count += 1;
    }

    if count == 0 {
        return Err(AppError::Validation("当前套图尚无已完成的图片可导出".into()));
    }
    Ok(count)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample_page() -> SeriesPage {
        SeriesPage {
            id: "page-1".into(),
            series_id: "series-1".into(),
            page_index: 0,
            page_role: "cover".into(),
            title: "Cover".into(),
            copy_text: String::new(),
            layout_hint: String::new(),
            prompt: "A sunny cafe table".into(),
            negative_prompt: String::new(),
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
        }
    }

    #[test]
    fn sync_recipe_social_size_tracks_ratio_and_clears_auto() {
        let mut blocks = RecipeBlocks {
            style_id: Some("style-film-photo".into()),
            style_label: Some("胶片纪实摄影".into()),
            style_prompt: Some("35mm analog film".into()),
            social_size_id: Some("size-3-4".into()),
            social_size_label: Some("3:4 竖版".into()),
            ..Default::default()
        };

        sync_recipe_social_size(&mut blocks, Some("16:9"));
        assert_eq!(blocks.social_size_id.as_deref(), Some("size-16-9"));
        assert_eq!(blocks.social_size_label.as_deref(), Some("16:9 横幅"));
        assert_eq!(blocks.style_id.as_deref(), Some("style-film-photo"));

        sync_recipe_social_size(&mut blocks, Some("1024x1024"));
        assert_eq!(blocks.social_size_id.as_deref(), Some("size-1-1"));
        assert_eq!(blocks.social_size_label.as_deref(), Some("1:1 方图"));

        sync_recipe_social_size(&mut blocks, Some("auto"));
        assert_eq!(blocks.social_size_id, None);
        assert_eq!(blocks.social_size_label, None);

        sync_recipe_social_size(&mut blocks, None);
        assert_eq!(blocks.social_size_id, None);
        assert_eq!(blocks.social_size_label, None);
    }

    #[test]
    fn compose_series_page_prompt_reflects_synced_aspect_ratio() {
        let page = sample_page();
        let mut blocks = RecipeBlocks::default();
        sync_recipe_social_size(&mut blocks, Some("16:9"));
        let wide_prompt = compose_series_page_prompt("", &page, &blocks, "en");
        assert!(wide_prompt.contains("Target Format / Aspect Ratio: 16:9 横幅"));
        assert!(!wide_prompt.contains("3:4 竖版"));

        sync_recipe_social_size(&mut blocks, Some("auto"));
        let auto_prompt = compose_series_page_prompt("", &page, &blocks, "en");
        assert!(!auto_prompt.contains("Target Format / Aspect Ratio"));
    }
}
