import { useEffect, useMemo, useRef, useState } from "react";
import { open as openFileDialog } from "@tauri-apps/plugin-dialog";
import {
  ClipboardPaste,
  CopyPlus,
  Eye,
  ImagePlus,
  Loader2,
  Plus,
  Sparkles,
  Trash2,
  Upload,
} from "lucide-react";
import {
  extractTemplateVariables,
  parseInspirationRefsJson,
  parseTagsJson,
  parseVariablesJson,
} from "@/lib/inspiration-template";
import { REFERENCE_ROLE_LABELS, SOCIAL_SIZE_OPTIONS } from "@/lib/presets";
import { api, vaultAssetUrl } from "@/lib/tauri-api";
import { useInspirationStore } from "@/stores/inspirationStore";
import { useSettingsStore } from "@/stores/settingsStore";
import type {
  InspirationRefItem,
  InspirationTemplate,
  ReferenceImageSlot,
  ReferenceRole,
  TemplateVariable,
} from "@/types";
import { Button } from "@/components/ui/Button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/Dialog";
import {
  Badge,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/Primitives";

const CATEGORY_SUGGESTIONS = ["人像", "海报", "产品", "插画", "摄影", "UI设计", "通用"];

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () => reject(reader.error ?? new Error("读取图片失败"));
    reader.readAsDataURL(file);
  });
}

export function InspirationEditorDialog({
  open,
  editing,
  onOpenChange,
}: {
  open: boolean;
  editing: InspirationTemplate | null;
  onOpenChange: (open: boolean) => void;
}) {
  const { models, settings, pushToast } = useSettingsStore();
  const { saveInspiration, saving } = useInspirationStore();

  const [title, setTitle] = useState("");
  const [imagePath, setImagePath] = useState("");
  const [thumbPath, setThumbPath] = useState("");
  const [refImages, setRefImages] = useState<InspirationRefItem[]>([]);
  const [originalPrompt, setOriginalPrompt] = useState("");
  const [templatePrompt, setTemplatePrompt] = useState("");
  const [variables, setVariables] = useState<TemplateVariable[]>([]);
  const [negativePrompt, setNegativePrompt] = useState("");
  const [category, setCategory] = useState("通用");
  const [tagsText, setTagsText] = useState("");
  const [aspectRatio, setAspectRatio] = useState("auto");
  const [sourceAuthor, setSourceAuthor] = useState("");
  const [sourceUrl, setSourceUrl] = useState("");
  const [notes, setNotes] = useState("");

  const [uploadingExample, setUploadingExample] = useState(false);
  const [uploadingRef, setUploadingRef] = useState(false);
  const [reversingImage, setReversingImage] = useState(false);
  const [extractingTpl, setExtractingTpl] = useState(false);
  const [exampleDragOver, setExampleDragOver] = useState(false);
  const [refDragOver, setRefDragOver] = useState(false);
  const [pasteZone, setPasteZone] = useState<"example" | "refs">("example");

  const pasteZoneRef = useRef<"example" | "refs">("example");
  pasteZoneRef.current = pasteZone;

  const promptModels = useMemo(() => models.filter((m) => m.role === "prompt_llm"), [models]);
  const visionModels = useMemo(() => promptModels.filter((m) => m.supports_vision), [promptModels]);

  const preferredPromptModelId = useMemo(() => {
    if (
      settings.default_prompt_model_id &&
      promptModels.some((m) => m.id === settings.default_prompt_model_id)
    ) {
      return settings.default_prompt_model_id;
    }
    return promptModels[0]?.id ?? "";
  }, [promptModels, settings.default_prompt_model_id]);

  const preferredVisionModelId = useMemo(() => {
    if (
      settings.default_prompt_model_id &&
      visionModels.some((m) => m.id === settings.default_prompt_model_id)
    ) {
      return settings.default_prompt_model_id;
    }
    return visionModels[0]?.id ?? "";
  }, [visionModels, settings.default_prompt_model_id]);

  useEffect(() => {
    if (!open) return;
    setPasteZone("example");
    if (editing) {
      setTitle(editing.title);
      setImagePath(editing.image_path);
      setThumbPath(editing.thumb_path);
      setRefImages(parseInspirationRefsJson(editing.reference_images_json));
      setOriginalPrompt(editing.original_prompt);
      setTemplatePrompt(editing.template_prompt);
      setVariables(parseVariablesJson(editing.variables_json));
      setNegativePrompt(editing.negative_prompt);
      setCategory(editing.category || "通用");
      setTagsText(parseTagsJson(editing.tags_json).join(", "));
      setAspectRatio(editing.aspect_ratio || "auto");
      setSourceAuthor(editing.source_author);
      setSourceUrl(editing.source_url);
      setNotes(editing.notes);
    } else {
      setTitle("");
      setImagePath("");
      setThumbPath("");
      setRefImages([]);
      setOriginalPrompt("");
      setTemplatePrompt("");
      setVariables([]);
      setNegativePrompt("");
      setCategory("通用");
      setTagsText("");
      setAspectRatio("auto");
      setSourceAuthor("");
      setSourceUrl("");
      setNotes("");
    }
  }, [open, editing]);

  const importExampleFile = async (file: File) => {
    setUploadingExample(true);
    try {
      const dataUrl = await readFileAsDataUrl(file);
      const archived = await api.importInspirationImageBase64(dataUrl, file.type || null);
      setImagePath(archived.image_path);
      setThumbPath(archived.thumb_path);
      pushToast("success", "模板示例图已保存");
    } catch (err) {
      pushToast("error", `导入示例图失败: ${String(err)}`);
    } finally {
      setUploadingExample(false);
    }
  };

  const importRefFile = async (file: File) => {
    setUploadingRef(true);
    try {
      const dataUrl = await readFileAsDataUrl(file);
      const archived = await api.importInspirationImageBase64(dataUrl, file.type || null);
      const label = file.name.replace(/\.[^.]+$/, "") || "参考图";
      setRefImages((prev) => {
        if (prev.some((r) => r.image_path === archived.image_path)) return prev;
        return [
          ...prev,
          {
            id: crypto.randomUUID(),
            image_path: archived.image_path,
            thumb_path: archived.thumb_path,
            role: "style",
            label,
          },
        ];
      });
      pushToast("success", "参考图已添加到模板");
    } catch (err) {
      pushToast("error", `导入参考图失败: ${String(err)}`);
    } finally {
      setUploadingRef(false);
    }
  };

  useEffect(() => {
    if (!open) return;
    const handlePaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of Array.from(items)) {
        if (item.type.startsWith("image/")) {
          const file = item.getAsFile();
          if (file) {
            e.preventDefault();
            if (pasteZoneRef.current === "refs") {
              void importRefFile(file);
            } else {
              void importExampleFile(file);
            }
          }
          break;
        }
      }
    };
    window.addEventListener("paste", handlePaste);
    return () => window.removeEventListener("paste", handlePaste);
  }, [open]);

  const handlePickExampleFile = async () => {
    const selected = await openFileDialog({
      multiple: false,
      title: "选择模板示例图",
      filters: [{ name: "Images", extensions: ["png", "jpg", "jpeg", "webp", "gif"] }],
    });
    if (typeof selected !== "string" || !selected) return;
    setUploadingExample(true);
    try {
      const archived = await api.importInspirationImagePath(selected);
      setImagePath(archived.image_path);
      setThumbPath(archived.thumb_path);
      pushToast("success", "模板示例图已导入");
    } catch (err) {
      pushToast("error", `导入示例图失败: ${String(err)}`);
    } finally {
      setUploadingExample(false);
    }
  };

  const handlePickRefFiles = async () => {
    const selected = await openFileDialog({
      multiple: true,
      title: "选择模板参考图",
      filters: [{ name: "Images", extensions: ["png", "jpg", "jpeg", "webp", "gif"] }],
    });
    const paths = Array.isArray(selected)
      ? selected
      : typeof selected === "string" && selected
        ? [selected]
        : [];
    if (paths.length === 0) return;
    setUploadingRef(true);
    try {
      const added: InspirationRefItem[] = [];
      for (const p of paths) {
        const archived = await api.importInspirationImagePath(p);
        const fileName = p.split(/[\\/]/).pop() || "参考图";
        added.push({
          id: crypto.randomUUID(),
          image_path: archived.image_path,
          thumb_path: archived.thumb_path,
          role: "style",
          label: fileName.replace(/\.[^.]+$/, "") || "参考图",
        });
      }
      setRefImages((prev) => {
        const next = [...prev];
        for (const item of added) {
          if (!next.some((r) => r.image_path === item.image_path)) {
            next.push(item);
          }
        }
        return next;
      });
      pushToast("success", `已添加 ${added.length} 张参考图`);
    } catch (err) {
      pushToast("error", `导入参考图失败: ${String(err)}`);
    } finally {
      setUploadingRef(false);
    }
  };

  const handleReuseExampleAsRef = () => {
    if (!imagePath) return;
    if (refImages.some((r) => r.image_path === imagePath)) {
      pushToast("info", "该示例图已在参考图列表中");
      return;
    }
    setRefImages((prev) => [
      ...prev,
      {
        id: crypto.randomUUID(),
        image_path: imagePath,
        thumb_path: thumbPath || imagePath,
        role: "style",
        label: title.trim() || "示例图参考",
      },
    ]);
    pushToast("success", "已将示例图添加到参考图列表");
  };

  const handleReversePrompt = async () => {
    if (!imagePath) {
      pushToast("error", "请先上传模板示例图");
      return;
    }
    if (!preferredVisionModelId) {
      pushToast("error", "请先在设置中配置支持 Vision（看图）的 Prompt 模型");
      return;
    }
    setReversingImage(true);
    try {
      const slot: ReferenceImageSlot = {
        id: "inspiration-reverse-tmp",
        role: "style",
        source: "vault",
        local_path: imagePath,
        pack_id: null,
        pack_item_id: null,
        label: title || "模板示例图",
      };
      const reversed = await api.reversePromptFromImage(
        preferredVisionModelId,
        slot,
        settings.default_prompt_lang || "en",
      );
      setOriginalPrompt(reversed);
      pushToast("success", "已从示例图反推出 Prompt");
    } catch (err) {
      pushToast("error", `AI 以图反推失败: ${String(err)}`);
    } finally {
      setReversingImage(false);
    }
  };

  const handleAiExtractVariables = async () => {
    const srcPrompt = originalPrompt.trim() || templatePrompt.trim();
    if (!srcPrompt) {
      pushToast("error", "请先输入原始 Prompt 或使用 AI 以图反推");
      return;
    }
    if (!preferredPromptModelId) {
      pushToast("error", "请先在设置中配置 Prompt 完善模型");
      return;
    }
    setExtractingTpl(true);
    try {
      const draft = await api.extractInspirationTemplate(preferredPromptModelId, srcPrompt);
      setTemplatePrompt(draft.template_prompt);
      setVariables(extractTemplateVariables(draft.template_prompt, draft.variables));
      if (!title.trim() && draft.title) setTitle(draft.title);
      if ((!category.trim() || category === "通用") && draft.category) {
        setCategory(draft.category);
      }
      if (!tagsText.trim() && draft.tags.length > 0) {
        setTagsText(draft.tags.join(", "));
      }
      pushToast("success", `已抽离 ${draft.variables.length} 个可替换变量`);
    } catch (err) {
      pushToast("error", `AI 抽离模板失败: ${String(err)}`);
    } finally {
      setExtractingTpl(false);
    }
  };

  const handleTemplatePromptChange = (next: string) => {
    setTemplatePrompt(next);
    setVariables((prev) => extractTemplateVariables(next, prev));
  };

  const updateVarField = (key: string, field: "label" | "default_value", val: string) => {
    setVariables((prev) => prev.map((v) => (v.key === key ? { ...v, [field]: val } : v)));
  };

  const handleSave = async () => {
    const tags = tagsText
      .split(/[,，\s]+/)
      .map((t) => t.trim())
      .filter(Boolean);
    try {
      await saveInspiration({
        id: editing?.id ?? null,
        title,
        image_path: imagePath,
        thumb_path: thumbPath,
        reference_images_json: JSON.stringify(refImages),
        original_prompt: originalPrompt,
        template_prompt: templatePrompt,
        variables_json: JSON.stringify(variables),
        negative_prompt: negativePrompt,
        category,
        tags_json: JSON.stringify(tags),
        default_ref_role: refImages[0]?.role ?? "style",
        aspect_ratio: aspectRatio,
        source_url: sourceUrl,
        source_author: sourceAuthor,
        notes,
        is_favorite: editing?.is_favorite ?? false,
      });
      pushToast("success", editing ? "灵感模板已更新" : "已保存到灵感模板库");
      onOpenChange(false);
    } catch (err) {
      pushToast("error", `保存失败: ${String(err)}`);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-4xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{editing ? "编辑灵感模板" : "新建灵感模板"}</DialogTitle>
          <DialogDescription>
            保存示例效果图与 Prompt，支持抽离 {"{{变量}}"} 形成可复用模板，并可按需附加参考图。
          </DialogDescription>
        </DialogHeader>

        <div className="grid grid-cols-1 gap-5 text-xs md:grid-cols-12">
          {/* Left Column: Example Preview Image, Optional Reference Images & Metadata */}
          <div className="space-y-3 md:col-span-5">
            {/* Example Preview Image */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-medium text-[var(--text-secondary)]">
                  模板示例图（效果预览）
                </span>
                <span className="text-[10px] text-[var(--text-muted)]">仅作预览，不自动作参考图</span>
              </div>
              <div
                onClick={() => setPasteZone("example")}
                onDragOver={(e) => {
                  e.preventDefault();
                  setExampleDragOver(true);
                }}
                onDragLeave={() => setExampleDragOver(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setExampleDragOver(false);
                  setPasteZone("example");
                  const file = e.dataTransfer?.files?.[0];
                  if (file) void importExampleFile(file);
                }}
                className={`relative overflow-hidden rounded-lg border border-dashed p-3 transition-colors ${
                  exampleDragOver
                    ? "border-[var(--cta-bg)] bg-[var(--bg-elevated)]"
                    : pasteZone === "example"
                      ? "border-[var(--cta-bg)]/60 bg-[var(--bg-canvas)]"
                      : "border-[var(--border-strong)] bg-[var(--bg-canvas)]"
                }`}
              >
                {imagePath ? (
                  <div className="space-y-2">
                    <div className="aspect-[4/3] w-full overflow-hidden rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
                      <img
                        src={vaultAssetUrl(thumbPath || imagePath)}
                        alt={title || "示例图预览"}
                        className="h-full w-full object-contain"
                      />
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={uploadingExample}
                        onClick={() => void handlePickExampleFile()}
                      >
                        <Upload className="h-3 w-3" />
                        更换示例图
                      </Button>
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={reversingImage || !preferredVisionModelId}
                        onClick={() => void handleReversePrompt()}
                        title={
                          preferredVisionModelId
                            ? "用 Vision 模型反推 Prompt"
                            : "需先配置 Vision 模型"
                        }
                      >
                        {reversingImage ? (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        ) : (
                          <Eye className="h-3 w-3" />
                        )}
                        AI 以图反推
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        className="ml-auto text-[var(--status-danger)]"
                        onClick={() => {
                          setImagePath("");
                          setThumbPath("");
                        }}
                      >
                        <Trash2 className="h-3 w-3" />
                      </Button>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-col items-center justify-center gap-1.5 py-6 text-center">
                    {uploadingExample ? (
                      <Loader2 className="h-6 w-6 animate-spin text-[var(--text-muted)]" />
                    ) : (
                      <ImagePlus className="h-6 w-6 text-[var(--text-muted)]" />
                    )}
                    <div className="font-medium text-[var(--text-primary)]">
                      粘贴、拖拽或选择示例效果图
                    </div>
                    <div className="flex items-center gap-1 text-[10px] text-[var(--text-muted)]">
                      <ClipboardPaste className="h-3 w-3" />
                      <span>选中此区域后 Cmd+V 粘贴设为示例图</span>
                    </div>
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={uploadingExample}
                      onClick={() => void handlePickExampleFile()}
                      className="mt-1"
                    >
                      <Upload className="h-3 w-3" />
                      选择示例图...
                    </Button>
                  </div>
                )}
              </div>
            </div>

            {/* Optional Template Reference Images */}
            <div
              onClick={() => setPasteZone("refs")}
              onDragOver={(e) => {
                e.preventDefault();
                setRefDragOver(true);
              }}
              onDragLeave={() => setRefDragOver(false)}
              onDrop={(e) => {
                e.preventDefault();
                setRefDragOver(false);
                setPasteZone("refs");
                const files = Array.from(e.dataTransfer?.files ?? []);
                for (const file of files) {
                  void importRefFile(file);
                }
              }}
              className={`space-y-2 rounded-lg border p-3 transition-colors ${
                refDragOver
                  ? "border-[var(--cta-bg)] bg-[var(--bg-elevated)]"
                  : pasteZone === "refs"
                    ? "border-[var(--cta-bg)]/60 bg-[var(--bg-surface)]"
                    : "border-[var(--border-subtle)] bg-[var(--bg-surface)]"
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <div>
                  <span className="text-[11px] font-medium text-[var(--text-secondary)]">
                    模板参考图（可选 · {refImages.length} 张）
                  </span>
                  <div className="text-[10px] text-[var(--text-muted)]">
                    套用模板时带入的参考图，点击此区域可 Cmd+V 粘贴或拖拽上传
                  </div>
                </div>
                <div className="flex items-center gap-1">
                  {imagePath && (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={handleReuseExampleAsRef}
                      title="把上方示例图加入参考图列表"
                    >
                      <CopyPlus className="h-3 w-3" />
                      复用示例图
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={uploadingRef}
                    onClick={() => void handlePickRefFiles()}
                  >
                    {uploadingRef ? (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    ) : (
                      <Plus className="h-3 w-3" />
                    )}
                    添加参考图
                  </Button>
                </div>
              </div>

              {refImages.length > 0 && (
                <div className="space-y-1.5">
                  {refImages.map((refItem) => (
                    <div
                      key={refItem.id}
                      className="flex items-center gap-2 rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-1.5"
                    >
                      <img
                        src={vaultAssetUrl(refItem.thumb_path || refItem.image_path)}
                        alt={refItem.label}
                        className="h-9 w-9 shrink-0 rounded border border-[var(--border-subtle)] object-cover"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-[11px] text-[var(--text-primary)]">
                          {refItem.label}
                        </div>
                      </div>
                      <div className="w-24 shrink-0">
                        <Select
                          value={refItem.role}
                          onValueChange={(val) =>
                            setRefImages((prev) =>
                              prev.map((r) =>
                                r.id === refItem.id ? { ...r, role: val as ReferenceRole } : r,
                              ),
                            )
                          }
                        >
                          <SelectTrigger className="h-7 text-[10px]">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {Object.entries(REFERENCE_ROLE_LABELS).map(([role, label]) => (
                              <SelectItem key={role} value={role}>
                                {label}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setRefImages((prev) => prev.filter((r) => r.id !== refItem.id))
                        }
                        title="移除此参考图"
                        className="p-1 text-[var(--text-muted)] hover:text-[var(--status-danger)] cursor-pointer"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div>
              <label className="mb-1 block text-[11px] text-[var(--text-secondary)]">
                标题（留空则自动根据 Prompt 生成）
              </label>
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="例如：暗调胶片质感港风人像"
                className="h-8 w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5"
              />
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="mb-1 block text-[11px] text-[var(--text-secondary)]">分类</label>
                <input
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  placeholder="人像 / 海报 / 产品..."
                  className="h-8 w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5"
                />
                <div className="mt-1 flex flex-wrap gap-1">
                  {CATEGORY_SUGGESTIONS.map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setCategory(cat)}
                      className={`rounded px-1.5 py-0.5 text-[10px] cursor-pointer transition-colors ${
                        category === cat
                          ? "bg-[var(--cta-bg)] text-[var(--cta-text)]"
                          : "bg-[var(--bg-elevated)] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                      }`}
                    >
                      {cat}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="mb-1 block text-[11px] text-[var(--text-secondary)]">
                  推荐画幅比例
                </label>
                <Select value={aspectRatio} onValueChange={setAspectRatio}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="auto">不指定推荐比例</SelectItem>
                    {SOCIAL_SIZE_OPTIONS.map((opt) => (
                      <SelectItem key={opt.id} value={opt.sizeValue}>
                        {opt.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div>
              <label className="mb-1 block text-[11px] text-[var(--text-secondary)]">
                标签（逗号或空格分隔）
              </label>
              <input
                value={tagsText}
                onChange={(e) => setTagsText(e.target.value)}
                placeholder="例如：胶片, 电影光, 夜景"
                className="h-8 w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5"
              />
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="mb-1 block text-[11px] text-[var(--text-secondary)]">
                  原作者（可选）
                </label>
                <input
                  value={sourceAuthor}
                  onChange={(e) => setSourceAuthor(e.target.value)}
                  placeholder="@creator"
                  className="h-8 w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-[var(--text-secondary)]">
                  来源链接（可选）
                </label>
                <input
                  value={sourceUrl}
                  onChange={(e) => setSourceUrl(e.target.value)}
                  placeholder="https://..."
                  className="h-8 w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5"
                />
              </div>
            </div>
          </div>

          {/* Right Column: Original Prompt & Parameterized Template */}
          <div className="space-y-3 md:col-span-7">
            <div>
              <div className="mb-1 flex items-center justify-between gap-2">
                <label className="text-[11px] font-medium text-[var(--text-secondary)]">
                  原始 Prompt
                </label>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={extractingTpl || (!originalPrompt.trim() && !templatePrompt.trim())}
                  onClick={() => void handleAiExtractVariables()}
                >
                  {extractingTpl ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : (
                    <Sparkles className="h-3 w-3" />
                  )}
                  AI 抽离模板变量
                </Button>
              </div>
              <textarea
                rows={6}
                value={originalPrompt}
                onChange={(e) => setOriginalPrompt(e.target.value)}
                placeholder="粘贴或输入完整的英文或中文 Prompt..."
                className="min-h-[132px] w-full resize-y rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-2.5 font-mono text-[11px] leading-relaxed"
              />
            </div>

            <div>
              <div className="mb-1 flex items-center justify-between">
                <label className="text-[11px] font-medium text-[var(--text-secondary)]">
                  可复用模板 Prompt（支持 {"{{变量名}}"} 占位符）
                </label>
                {originalPrompt.trim() && !templatePrompt.trim() && (
                  <button
                    type="button"
                    onClick={() => handleTemplatePromptChange(originalPrompt)}
                    className="text-[11px] text-[var(--text-secondary)] underline hover:text-[var(--text-primary)] cursor-pointer"
                  >
                    直接复制原文开始编辑
                  </button>
                )}
              </div>
              <textarea
                rows={7}
                value={templatePrompt}
                onChange={(e) => handleTemplatePromptChange(e.target.value)}
                placeholder="例如：A cinematic 35mm portrait of {{subject}} wearing {{outfit}} in {{scene}}, moody neon rim light..."
                className="min-h-[156px] w-full resize-y rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-2.5 font-mono text-[11px] leading-relaxed"
              />
            </div>

            {variables.length > 0 && (
              <div className="space-y-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-medium text-[var(--text-primary)]">
                    识别到的模板变量（{variables.length}）
                  </span>
                  <span className="text-[10px] text-[var(--text-muted)]">
                    套用模板时可快速填写替换
                  </span>
                </div>
                <div className="space-y-2">
                  {variables.map((v) => (
                    <div
                      key={v.key}
                      className="grid grid-cols-12 items-center gap-2 rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-2"
                    >
                      <div className="col-span-3 truncate">
                        <Badge className="max-w-full truncate font-mono">{`{{${v.key}}}`}</Badge>
                      </div>
                      <input
                        value={v.label}
                        onChange={(e) => updateVarField(v.key, "label", e.target.value)}
                        placeholder="显示名称（如 主体）"
                        className="col-span-4 h-7 rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 text-[11px]"
                      />
                      <input
                        value={v.default_value}
                        onChange={(e) => updateVarField(v.key, "default_value", e.target.value)}
                        placeholder="默认值（可选）"
                        className="col-span-5 h-7 rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 text-[11px]"
                      />
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-[11px] text-[var(--text-secondary)]">
                  负向提示词 Negative Prompt（可选）
                </label>
                <input
                  value={negativePrompt}
                  onChange={(e) => setNegativePrompt(e.target.value)}
                  placeholder="watermark, lowres..."
                  className="h-8 w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 font-mono text-[11px]"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-[var(--text-secondary)]">
                  使用备注（可选）
                </label>
                <input
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="如：适合搭配某个生图模型或注意要点"
                  className="h-8 w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5"
                />
              </div>
            </div>
          </div>
        </div>

        <div className="flex justify-end gap-2 border-t border-[var(--border-subtle)] pt-3">
          <Button variant="secondary" disabled={saving} onClick={() => onOpenChange(false)}>
            取消
          </Button>
          <Button
            variant="primary"
            disabled={saving || uploadingExample || uploadingRef}
            onClick={() => void handleSave()}
          >
            {saving ? "保存中..." : "保存到灵感库"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
