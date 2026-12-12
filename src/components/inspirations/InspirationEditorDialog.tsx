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
  Star,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { useI18n } from "@/i18n";
import {
  canonicalizeInspirationCategory,
  getReferenceRoleLabel,
  localizeDefaultRefLabel,
  localizeInspirationCategory,
  localizeSocialSizeOption,
} from "@/i18n/domainHelpers";
import { formatAppError } from "@/i18n/errorTranslator";
import {
  extractTemplateVariables,
  parseInspirationRefsJson,
  parseInspirationSamplesJson,
  parseTagsJson,
  parseVariablesJson,
} from "@/lib/inspiration-template";
import { REFERENCE_ROLE_LABELS, SOCIAL_SIZE_OPTIONS } from "@/lib/presets";
import { api, vaultAssetUrl } from "@/lib/tauri-api";
import { useInspirationStore } from "@/stores/inspirationStore";
import { useSettingsStore } from "@/stores/settingsStore";
import type {
  InspirationRefItem,
  InspirationSampleImage,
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

function readFileAsDataUrl(file: File, fallbackError: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () => reject(reader.error ?? new Error(fallbackError));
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
  const { locale, t } = useI18n();
  const { models, settings, pushToast } = useSettingsStore();
  const { saveInspiration, saving } = useInspirationStore();

  const [title, setTitle] = useState("");
  const [sampleImages, setSampleImages] = useState<InspirationSampleImage[]>([]);
  const [activeSampleIndex, setActiveSampleIndex] = useState(0);
  const [refImages, setRefImages] = useState<InspirationRefItem[]>([]);
  const [originalPrompt, setOriginalPrompt] = useState("");
  const [templatePrompt, setTemplatePrompt] = useState("");
  const [variables, setVariables] = useState<TemplateVariable[]>([]);
  const [negativePrompt, setNegativePrompt] = useState("");
  const [category, setCategory] = useState(() => localizeInspirationCategory("通用", locale));
  const [tagsText, setTagsText] = useState("");
  const [aspectRatio, setAspectRatio] = useState("auto");
  const [sourceAuthor, setSourceAuthor] = useState("");
  const [sourceUrl, setSourceUrl] = useState("");
  const [notes, setNotes] = useState("");

  const [uploadingExample, setUploadingExample] = useState(false);
  const [uploadingRef, setUploadingRef] = useState(false);
  const [reversingImage, setReversingImage] = useState(false);
  const [extractingTpl, setExtractingTpl] = useState(false);
  const aiBusy = reversingImage || extractingTpl;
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

  const activeSample = sampleImages[activeSampleIndex] ?? sampleImages[0] ?? null;
  const safeActiveIndex =
    sampleImages.length > 0 ? Math.min(activeSampleIndex, sampleImages.length - 1) : 0;

  useEffect(() => {
    if (!open) return;
    setPasteZone("example");
    setActiveSampleIndex(0);
    if (editing) {
      setTitle(editing.title);
      setSampleImages(
        parseInspirationSamplesJson(
          editing.sample_images_json,
          editing.image_path,
          editing.thumb_path,
        ),
      );
      setRefImages(parseInspirationRefsJson(editing.reference_images_json, t("common.referenceImage")));
      setOriginalPrompt(editing.original_prompt);
      setTemplatePrompt(editing.template_prompt);
      setVariables(parseVariablesJson(editing.variables_json));
      setNegativePrompt(editing.negative_prompt);
      setCategory(localizeInspirationCategory(editing.category || "通用", locale));
      setTagsText(parseTagsJson(editing.tags_json).join(", "));
      setAspectRatio(editing.aspect_ratio || "auto");
      setSourceAuthor(editing.source_author);
      setSourceUrl(editing.source_url);
      setNotes(editing.notes);
    } else {
      setTitle("");
      setSampleImages([]);
      setRefImages([]);
      setOriginalPrompt("");
      setTemplatePrompt("");
      setVariables([]);
      setNegativePrompt("");
      setCategory(localizeInspirationCategory("通用", locale));
      setTagsText("");
      setAspectRatio("auto");
      setSourceAuthor("");
      setSourceUrl("");
      setNotes("");
    }
  }, [open, editing]);

  const appendSampleImages = (incoming: InspirationSampleImage[]) => {
    if (incoming.length === 0) return;
    let firstAddedIdx = -1;
    setSampleImages((prev) => {
      const next = [...prev];
      for (const item of incoming) {
        const existingIdx = next.findIndex((s) => s.image_path === item.image_path);
        if (existingIdx >= 0) {
          if (firstAddedIdx < 0) firstAddedIdx = existingIdx;
          continue;
        }
        if (firstAddedIdx < 0) firstAddedIdx = next.length;
        next.push(item);
      }
      return next;
    });
    if (firstAddedIdx >= 0) {
      setActiveSampleIndex(firstAddedIdx);
    }
  };

  const importExampleFiles = async (files: File[]) => {
    const imageFiles = files.filter(
      (f) => f.type.startsWith("image/") || /\.(png|jpe?g|webp|gif)$/i.test(f.name),
    );
    if (imageFiles.length === 0) return;
    setUploadingExample(true);
    try {
      const added: InspirationSampleImage[] = [];
      for (const file of imageFiles) {
        const dataUrl = await readFileAsDataUrl(file, t("inspirations.editor.readImageFailed"));
        const archived = await api.importInspirationImageBase64(dataUrl, file.type || null);
        added.push({
          id: crypto.randomUUID(),
          image_path: archived.image_path,
          thumb_path: archived.thumb_path,
        });
      }
      appendSampleImages(added);
      pushToast(
        "success",
        added.length > 1
          ? t("inspirations.editor.samplesAdded", { count: added.length })
          : t("inspirations.editor.sampleAdded"),
      );
    } catch (err) {
      pushToast("error", t("inspirations.editor.importSampleFailed", { error: formatAppError(err, locale) }));
    } finally {
      setUploadingExample(false);
    }
  };

  const importRefFile = async (file: File) => {
    setUploadingRef(true);
    try {
      const dataUrl = await readFileAsDataUrl(file, t("inspirations.editor.readImageFailed"));
      const archived = await api.importInspirationImageBase64(dataUrl, file.type || null);
      const label = file.name.replace(/\.[^.]+$/, "") || t("common.referenceImage");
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
      pushToast("success", t("inspirations.editor.refAdded"));
    } catch (err) {
      pushToast("error", t("inspirations.editor.importRefFailed", { error: formatAppError(err, locale) }));
    } finally {
      setUploadingRef(false);
    }
  };

  useEffect(() => {
    if (!open) return;
    const handlePaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      const files: File[] = [];
      for (const item of Array.from(items)) {
        if (item.type.startsWith("image/")) {
          const file = item.getAsFile();
          if (file) files.push(file);
        }
      }
      if (files.length === 0) return;
      e.preventDefault();
      if (pasteZoneRef.current === "refs") {
        for (const file of files) {
          void importRefFile(file);
        }
      } else {
        void importExampleFiles(files);
      }
    };
    window.addEventListener("paste", handlePaste);
    return () => window.removeEventListener("paste", handlePaste);
  }, [open]);

  const handlePickExampleFiles = async () => {
    const selected = await openFileDialog({
      multiple: true,
      title: t("inspirations.editor.pickSampleTitle"),
      filters: [{ name: "Images", extensions: ["png", "jpg", "jpeg", "webp", "gif"] }],
    });
    const paths = Array.isArray(selected)
      ? selected
      : typeof selected === "string" && selected
        ? [selected]
        : [];
    if (paths.length === 0) return;
    setUploadingExample(true);
    try {
      const added: InspirationSampleImage[] = [];
      for (const p of paths) {
        const archived = await api.importInspirationImagePath(p);
        added.push({
          id: crypto.randomUUID(),
          image_path: archived.image_path,
          thumb_path: archived.thumb_path,
        });
      }
      appendSampleImages(added);
      pushToast(
        "success",
        added.length > 1
          ? t("inspirations.editor.samplesAdded", { count: added.length })
          : t("inspirations.editor.sampleImported"),
      );
    } catch (err) {
      pushToast("error", t("inspirations.editor.importSampleFailed", { error: formatAppError(err, locale) }));
    } finally {
      setUploadingExample(false);
    }
  };

  const handleRemoveSampleAt = (index: number) => {
    setSampleImages((prev) => {
      const next = prev.filter((_, i) => i !== index);
      setActiveSampleIndex((curr) => {
        if (next.length === 0) return 0;
        if (curr >= next.length) return next.length - 1;
        if (index < curr) return curr - 1;
        return curr;
      });
      return next;
    });
  };

  const handleSetSampleAsCover = (index: number) => {
    if (index <= 0) return;
    setSampleImages((prev) => {
      if (index >= prev.length) return prev;
      const target = prev[index];
      return [target, ...prev.filter((_, i) => i !== index)];
    });
    setActiveSampleIndex(0);
    pushToast("success", t("inspirations.editor.sampleSetCover"));
  };

  const handlePickRefFiles = async () => {
    const selected = await openFileDialog({
      multiple: true,
      title: t("inspirations.editor.pickRefTitle"),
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
        const fileName = p.split(/[\\/]/).pop() || t("common.referenceImage");
        added.push({
          id: crypto.randomUUID(),
          image_path: archived.image_path,
          thumb_path: archived.thumb_path,
          role: "style",
          label: fileName.replace(/\.[^.]+$/, "") || t("common.referenceImage"),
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
      pushToast("success", t("inspirations.editor.refsAdded", { count: added.length }));
    } catch (err) {
      pushToast("error", t("inspirations.editor.importRefFailed", { error: formatAppError(err, locale) }));
    } finally {
      setUploadingRef(false);
    }
  };

  const handleReuseExampleAsRef = () => {
    if (!activeSample) return;
    if (refImages.some((r) => r.image_path === activeSample.image_path)) {
      pushToast("info", t("inspirations.editor.sampleAlreadyInRefs"));
      return;
    }
    setRefImages((prev) => [
      ...prev,
      {
        id: crypto.randomUUID(),
        image_path: activeSample.image_path,
        thumb_path: activeSample.thumb_path || activeSample.image_path,
        role: "style",
        label:
          sampleImages.length > 1
            ? `${title.trim() || t("inspirations.fallback.exampleRef")} #${safeActiveIndex + 1}`
            : title.trim() || t("inspirations.fallback.exampleRef"),
      },
    ]);
    pushToast("success", t("inspirations.editor.sampleAddedToRefs"));
  };

  const handleReversePrompt = async () => {
    if (!activeSample) {
      pushToast("error", t("inspirations.editor.uploadSampleFirst"));
      return;
    }
    if (!preferredVisionModelId) {
      pushToast("error", t("inspirations.editor.noVisionModel"));
      return;
    }
    setReversingImage(true);
    try {
      const slot: ReferenceImageSlot = {
        id: "inspiration-reverse-tmp",
        role: "style",
        source: "vault",
        local_path: activeSample.image_path,
        pack_id: null,
        pack_item_id: null,
        label: title || t("inspirations.editor.samplePreviewAlt"),
      };
      const reversed = await api.reversePromptFromImage(
        preferredVisionModelId,
        slot,
        settings.default_prompt_lang || "en",
      );
      setOriginalPrompt(reversed);
      pushToast("success", t("inspirations.editor.reverseSuccess"));
    } catch (err) {
      pushToast("error", t("inspirations.editor.reverseFailed", { error: formatAppError(err, locale) }));
    } finally {
      setReversingImage(false);
    }
  };

  const handleAiExtractVariables = async () => {
    const srcPrompt = originalPrompt.trim() || templatePrompt.trim();
    if (!srcPrompt) {
      pushToast("error", t("inspirations.editor.inputPromptFirst"));
      return;
    }
    if (!preferredPromptModelId) {
      pushToast("error", t("inspirations.editor.noPromptModel"));
      return;
    }
    setExtractingTpl(true);
    try {
      const draft = await api.extractInspirationTemplate(preferredPromptModelId, srcPrompt);
      setTemplatePrompt(draft.template_prompt);
      const extracted = extractTemplateVariables(draft.template_prompt, draft.variables);
      setVariables(extracted);
      if (draft.title) setTitle((current) => current.trim() ? current : draft.title);
      if (draft.category) {
        setCategory((current) => !current.trim() || canonicalizeInspirationCategory(current) === "通用"
          ? localizeInspirationCategory(draft.category, locale) : current);
      }
      if (draft.tags.length) setTagsText((current) => current.trim() ? current : draft.tags.join(", "));
      pushToast("success", t("inspirations.editor.extractSuccess", { count: extracted.length }));
    } catch (err) {
      pushToast("error", t("inspirations.editor.extractFailed", { error: formatAppError(err, locale) }));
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
      .map((tag) => tag.trim())
      .filter(Boolean);
    try {
      const coverSample = sampleImages[0];
      await saveInspiration({
        id: editing?.id ?? null,
        title,
        image_path: coverSample?.image_path ?? "",
        thumb_path: coverSample?.thumb_path ?? "",
        sample_images_json: JSON.stringify(sampleImages),
        reference_images_json: JSON.stringify(refImages),
        original_prompt: originalPrompt,
        template_prompt: templatePrompt,
        variables_json: JSON.stringify(variables),
        negative_prompt: negativePrompt,
        category: canonicalizeInspirationCategory(category),
        tags_json: JSON.stringify(tags),
        default_ref_role: refImages[0]?.role ?? "style",
        aspect_ratio: aspectRatio,
        source_url: sourceUrl,
        source_author: sourceAuthor,
        notes,
        is_favorite: editing?.is_favorite ?? false,
      });
      pushToast(
        "success",
        editing ? t("inspirations.editor.updated") : t("inspirations.editor.saved"),
      );
      onOpenChange(false);
    } catch (err) {
      pushToast("error", t("inspirations.editor.saveFailed", { error: formatAppError(err, locale) }));
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-4xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {editing ? t("inspirations.editor.editTitle") : t("inspirations.editor.createTitle")}
          </DialogTitle>
          <DialogDescription>
            {t("inspirations.editor.desc")}
          </DialogDescription>
        </DialogHeader>

        <div className="grid grid-cols-1 gap-5 text-xs md:grid-cols-12">
          {/* Left Column: Example Preview Image, Optional Reference Images & Metadata */}
          <div className="space-y-3 md:col-span-5">
            {/* Example Preview Images */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-medium text-[var(--text-secondary)]">
                  {t("inspirations.editor.sampleSection", {
                    countPart:
                      sampleImages.length > 0
                        ? t("inspirations.editor.sampleCountPart", { count: sampleImages.length })
                        : "",
                  })}
                </span>
                <span className="text-[10px] text-[var(--text-muted)]">
                  {t("inspirations.editor.multiSampleHint")}
                </span>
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
                  const files = Array.from(e.dataTransfer?.files ?? []);
                  if (files.length > 0) void importExampleFiles(files);
                }}
                className={`relative overflow-hidden rounded-lg border border-dashed p-3 transition-colors ${
                  exampleDragOver
                    ? "border-[var(--cta-bg)] bg-[var(--bg-elevated)]"
                    : pasteZone === "example"
                      ? "border-[var(--cta-bg)]/60 bg-[var(--bg-canvas)]"
                      : "border-[var(--border-strong)] bg-[var(--bg-canvas)]"
                }`}
              >
                {activeSample ? (
                  <div className="space-y-2">
                    <div className="relative aspect-[4/3] w-full overflow-hidden rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
                      <img
                        src={vaultAssetUrl(activeSample.thumb_path || activeSample.image_path)}
                        alt={title || t("inspirations.editor.samplePreviewAlt")}
                        className="h-full w-full object-contain"
                      />
                      {sampleImages.length > 1 && (
                        <>
                          {safeActiveIndex === 0 && (
                            <span className="absolute left-2 top-2 rounded bg-black/70 px-1.5 py-0.5 text-[10px] text-white">
                              {t("inspirations.editor.coverBadge")}
                            </span>
                          )}
                          <span className="absolute bottom-2 right-2 rounded bg-black/70 px-1.5 py-0.5 text-[10px] tabular-nums text-white">
                            {safeActiveIndex + 1} / {sampleImages.length}
                          </span>
                        </>
                      )}
                    </div>

                    {sampleImages.length > 1 && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        {sampleImages.map((sample, idx) => {
                          const isSelected = idx === safeActiveIndex;
                          return (
                            <div
                              key={sample.id}
                              className={`group relative h-12 w-12 overflow-hidden rounded-md border transition-colors ${
                                isSelected
                                  ? "border-[var(--cta-bg)] ring-1 ring-[var(--cta-bg)]"
                                  : "border-[var(--border-subtle)] hover:border-[var(--border-strong)]"
                              }`}
                            >
                              <button
                                type="button"
                                onClick={() => setActiveSampleIndex(idx)}
                                className="h-full w-full cursor-pointer"
                                title={
                                  idx === 0
                                    ? t("inspirations.editor.coverSampleTitle")
                                    : t("inspirations.card.viewSampleN", { index: idx + 1 })
                                }
                              >
                                <img
                                  src={vaultAssetUrl(sample.thumb_path || sample.image_path)}
                                  alt={t("inspirations.editor.sampleAltN", { index: idx + 1 })}
                                  className="h-full w-full object-cover"
                                />
                              </button>
                              {idx === 0 && (
                                <span className="pointer-events-none absolute bottom-0 left-0 right-0 bg-black/70 text-center text-[9px] leading-tight text-white">
                                  {t("inspirations.editor.coverBadge")}
                                </span>
                              )}
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleRemoveSampleAt(idx);
                                }}
                                title={t("inspirations.editor.removeSampleTitle")}
                                className="absolute right-0.5 top-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-black/75 text-white opacity-0 transition-opacity hover:bg-[var(--status-danger)] group-hover:opacity-100 cursor-pointer"
                              >
                                <X className="h-2.5 w-2.5" />
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    <div className="flex flex-wrap items-center gap-1.5">
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={uploadingExample}
                        onClick={() => void handlePickExampleFiles()}
                      >
                        {uploadingExample ? (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        ) : (
                          <Plus className="h-3 w-3" />
                        )}
                        {t("inspirations.editor.addSampleBtn")}
                      </Button>
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={saving || aiBusy || !preferredVisionModelId}
                        onClick={() => void handleReversePrompt()}
                        title={
                          preferredVisionModelId
                            ? t("inspirations.editor.aiReverseTitle")
                            : t("inspirations.editor.aiReverseNoVisionTitle")
                        }
                      >
                        {reversingImage ? (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        ) : (
                          <Eye className="h-3 w-3" />
                        )}
                        {t("inspirations.editor.aiReverseBtn")}
                      </Button>
                      {safeActiveIndex > 0 && (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => handleSetSampleAsCover(safeActiveIndex)}
                          title={t("inspirations.editor.setCoverTitle")}
                        >
                          <Star className="h-3 w-3" />
                          {t("inspirations.editor.setCoverBtn")}
                        </Button>
                      )}
                      <Button
                        size="sm"
                        variant="ghost"
                        className="ml-auto text-[var(--status-danger)]"
                        onClick={() => handleRemoveSampleAt(safeActiveIndex)}
                        title={t("inspirations.editor.removeCurrentSampleTitle")}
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
                      {t("inspirations.editor.dropSampleTitle")}
                    </div>
                    <div className="flex items-center gap-1 text-[10px] text-[var(--text-muted)]">
                      <ClipboardPaste className="h-3 w-3" />
                      <span>{t("inspirations.editor.pasteSampleHint")}</span>
                    </div>
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={uploadingExample}
                      onClick={() => void handlePickExampleFiles()}
                      className="mt-1"
                    >
                      <Upload className="h-3 w-3" />
                      {t("inspirations.editor.chooseSampleBtn")}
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
                    {t("inspirations.editor.templateRefsTitle", { count: refImages.length })}
                  </span>
                  <div className="text-[10px] text-[var(--text-muted)]">
                    {t("inspirations.editor.templateRefsHint")}
                  </div>
                </div>
                <div className="flex items-center gap-1">
                  {activeSample && (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={handleReuseExampleAsRef}
                      title={t("inspirations.editor.reuseCurrentSampleTitle")}
                    >
                      <CopyPlus className="h-3 w-3" />
                      {t("inspirations.editor.reuseCurrentSampleBtn")}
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
                    {t("inspirations.editor.addRefBtn")}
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
                        alt={localizeDefaultRefLabel(refItem.label, locale)}
                        className="h-9 w-9 shrink-0 rounded border border-[var(--border-subtle)] object-cover"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-[11px] text-[var(--text-primary)]">
                          {localizeDefaultRefLabel(refItem.label, locale)}
                        </div>
                      </div>
                      <div className="w-28 shrink-0">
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
                            {Object.keys(REFERENCE_ROLE_LABELS).map((role) => (
                              <SelectItem key={role} value={role}>
                                {getReferenceRoleLabel(role, locale)}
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
                        title={t("inspirations.editor.removeRefTitle")}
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
                {t("inspirations.editor.titleLabel")}
              </label>
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={t("inspirations.editor.titlePlaceholder")}
                className="h-8 w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5"
              />
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="mb-1 block text-[11px] text-[var(--text-secondary)]">
                  {t("inspirations.editor.categoryLabel")}
                </label>
                <input
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  placeholder={t("inspirations.editor.categoryPlaceholder")}
                  className="h-8 w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5"
                />
                <div className="mt-1 flex flex-wrap gap-1">
                  {CATEGORY_SUGGESTIONS.map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setCategory(localizeInspirationCategory(cat, locale))}
                      className={`rounded px-1.5 py-0.5 text-[10px] cursor-pointer transition-colors ${
                        canonicalizeInspirationCategory(category) === cat
                          ? "bg-[var(--cta-bg)] text-[var(--cta-text)]"
                          : "bg-[var(--bg-elevated)] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                      }`}
                    >
                      {localizeInspirationCategory(cat, locale)}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="mb-1 block text-[11px] text-[var(--text-secondary)]">
                  {t("inspirations.editor.aspectRatioLabel")}
                </label>
                <Select value={aspectRatio} onValueChange={setAspectRatio}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="auto">{t("inspirations.editor.aspectRatioAuto")}</SelectItem>
                    {SOCIAL_SIZE_OPTIONS.map((opt) => (
                      <SelectItem key={opt.id} value={opt.sizeValue}>
                        {localizeSocialSizeOption(opt, locale).label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div>
              <label className="mb-1 block text-[11px] text-[var(--text-secondary)]">
                {t("inspirations.editor.tagsLabel")}
              </label>
              <input
                value={tagsText}
                onChange={(e) => setTagsText(e.target.value)}
                placeholder={t("inspirations.editor.tagsPlaceholder")}
                className="h-8 w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5"
              />
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="mb-1 block text-[11px] text-[var(--text-secondary)]">
                  {t("inspirations.editor.authorLabel")}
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
                  {t("inspirations.editor.sourceUrlLabel")}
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
                  {t("inspirations.editor.originalPromptLabel")}
                </label>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={saving || aiBusy || (!originalPrompt.trim() && !templatePrompt.trim())}
                  onClick={() => void handleAiExtractVariables()}
                >
                  {extractingTpl ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : (
                    <Sparkles className="h-3 w-3" />
                  )}
                  {t("inspirations.editor.aiExtractBtn")}
                </Button>
              </div>
              <textarea
                rows={6}
                value={originalPrompt}
                readOnly={aiBusy}
                onChange={(e) => setOriginalPrompt(e.target.value)}
                placeholder={t("inspirations.editor.originalPromptPlaceholder")}
                className="min-h-[132px] w-full resize-y rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-2.5 font-mono text-[11px] leading-relaxed"
              />
            </div>

            <div>
              <div className="mb-1 flex items-center justify-between">
                <label className="text-[11px] font-medium text-[var(--text-secondary)]">
                  {t("inspirations.editor.templatePromptLabel")}
                </label>
                {originalPrompt.trim() && !templatePrompt.trim() && (
                  <button
                    type="button"
                    onClick={() => handleTemplatePromptChange(originalPrompt)}
                    className="text-[11px] text-[var(--text-secondary)] underline hover:text-[var(--text-primary)] cursor-pointer"
                  >
                    {t("inspirations.editor.copyOriginalBtn")}
                  </button>
                )}
              </div>
              <textarea
                rows={7}
                value={templatePrompt}
                readOnly={extractingTpl}
                onChange={(e) => handleTemplatePromptChange(e.target.value)}
                placeholder={t("inspirations.editor.templatePromptPlaceholder")}
                className="min-h-[156px] w-full resize-y rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-2.5 font-mono text-[11px] leading-relaxed"
              />
            </div>

            {variables.length > 0 && (
              <div className="space-y-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-medium text-[var(--text-primary)]">
                    {t("inspirations.editor.detectedVars", { count: variables.length })}
                  </span>
                  <span className="text-[10px] text-[var(--text-muted)]">
                    {t("inspirations.editor.applyVarsHint")}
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
                        placeholder={t("inspirations.editor.varLabelPlaceholder")}
                        className="col-span-4 h-7 rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 text-[11px]"
                      />
                      <input
                        value={v.default_value}
                        onChange={(e) => updateVarField(v.key, "default_value", e.target.value)}
                        placeholder={t("inspirations.editor.varDefaultPlaceholder")}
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
                  {t("inspirations.editor.negativePromptLabel")}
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
                  {t("inspirations.editor.notesLabel")}
                </label>
                <input
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder={t("inspirations.editor.notesPlaceholder")}
                  className="h-8 w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5"
                />
              </div>
            </div>
          </div>
        </div>

        <div className="flex justify-end gap-2 border-t border-[var(--border-subtle)] pt-3">
          <Button variant="secondary" disabled={saving} onClick={() => onOpenChange(false)}>
            {t("common.cancel")}
          </Button>
          <Button
            variant="primary"
            disabled={saving || aiBusy || uploadingExample || uploadingRef}
            onClick={() => void handleSave()}
          >
            {saving ? t("inspirations.editor.saving") : t("inspirations.editor.saveBtn")}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
