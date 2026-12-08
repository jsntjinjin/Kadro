import { useEffect, useMemo, useState } from "react";
import { Check, Eraser, Send } from "lucide-react";
import { useI18n } from "@/i18n";
import {
  getReferenceRoleLabel,
  localizeDefaultRefLabel,
  localizeInspirationCategory,
} from "@/i18n/domainHelpers";
import {
  parseInspirationRefsJson,
  parseInspirationSamplesJson,
  parseVariablesJson,
  renderTemplatePrompt,
} from "@/lib/inspiration-template";
import { REFERENCE_ROLE_LABELS } from "@/lib/presets";
import { vaultAssetUrl } from "@/lib/tauri-api";
import { useInspirationStore } from "@/stores/inspirationStore";
import { useSettingsStore } from "@/stores/settingsStore";
import { useStudioStore } from "@/stores/studioStore";
import type { InspirationTemplate, ReferenceRole } from "@/types";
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
  Switch,
} from "@/components/ui/Primitives";

export function InspirationApplyDialog({
  item,
  onClose,
}: {
  item: InspirationTemplate | null;
  onClose: () => void;
}) {
  const { locale, t } = useI18n();
  const { setActiveTab, pushToast } = useSettingsStore();
  const { applyInspirationToStudio } = useStudioStore();
  const studioRefCount = useStudioStore((s) => s.referenceImages.length);
  const { markUsed } = useInspirationStore();

  const variables = useMemo(
    () => (item ? parseVariablesJson(item.variables_json) : []),
    [item],
  );
  const templateRefs = useMemo(
    () => (item ? parseInspirationRefsJson(item.reference_images_json, t("common.referenceImage")) : []),
    [item, t],
  );
  const sampleImages = useMemo(
    () =>
      item
        ? parseInspirationSamplesJson(item.sample_images_json, item.image_path, item.thumb_path)
        : [],
    [item],
  );
  const rawTemplateText = useMemo(() => {
    if (!item) return "";
    return item.template_prompt.trim() || item.original_prompt.trim();
  }, [item]);

  const reusableSamples = useMemo(() => {
    const refPathSet = new Set(templateRefs.map((r) => r.image_path));
    return sampleImages.filter((s) => !refPathSet.has(s.image_path));
  }, [sampleImages, templateRefs]);

  const [values, setValues] = useState<Record<string, string>>({});
  const [promptTarget, setPromptTarget] = useState<"raw" | "refined">("raw");
  const [promptMode, setPromptMode] = useState<"replace" | "append">("replace");
  const [refMode, setRefMode] = useState<"replace" | "append">("replace");
  const [includeTemplateRefs, setIncludeTemplateRefs] = useState(true);
  const [reuseExampleAsRef, setReuseExampleAsRef] = useState(false);
  const [selectedSamplePaths, setSelectedSamplePaths] = useState<string[]>([]);
  const [activeSampleIndex, setActiveSampleIndex] = useState(0);
  const [exampleRefRole, setExampleRefRole] = useState<ReferenceRole>("style");
  const [syncAspectRatio, setSyncAspectRatio] = useState(true);

  useEffect(() => {
    if (!item) return;
    const init: Record<string, string> = {};
    for (const v of parseVariablesJson(item.variables_json)) {
      init[v.key] = v.default_value;
    }
    const refs = parseInspirationRefsJson(item.reference_images_json, t("common.referenceImage"));
    const samples = parseInspirationSamplesJson(
      item.sample_images_json,
      item.image_path,
      item.thumb_path,
    );
    const refPathSet = new Set(refs.map((r) => r.image_path));
    const reusable = samples.filter((s) => !refPathSet.has(s.image_path));
    setValues(init);
    setPromptTarget("raw");
    setPromptMode("replace");
    setRefMode("replace");
    setIncludeTemplateRefs(refs.length > 0);
    setReuseExampleAsRef(false);
    setSelectedSamplePaths(reusable[0] ? [reusable[0].image_path] : []);
    setActiveSampleIndex(0);
    setExampleRefRole(item.default_ref_role || "style");
    setSyncAspectRatio(Boolean(item.aspect_ratio && item.aspect_ratio !== "auto"));
  }, [item]);

  const activeSample = sampleImages[activeSampleIndex] ?? sampleImages[0] ?? null;

  const renderedPrompt = useMemo(() => {
    if (!rawTemplateText) return "";
    return renderTemplatePrompt(rawTemplateText, values, variables);
  }, [rawTemplateText, values, variables]);

  const handleApply = async () => {
    if (!item) return;
    const selectedRefs: Array<{ imagePath: string; label: string; role: ReferenceRole }> = [];
    if (includeTemplateRefs && templateRefs.length > 0) {
      for (const r of templateRefs) {
        selectedRefs.push({
          imagePath: r.image_path,
          label: localizeDefaultRefLabel(r.label, locale) || item.title || t("inspirations.fallback.templateRef"),
          role: r.role,
        });
      }
    }
    if (reuseExampleAsRef && reusableSamples.length > 0) {
      const chosen = reusableSamples.filter((s) => selectedSamplePaths.includes(s.image_path));
      const toAdd = chosen.length > 0 ? chosen : [reusableSamples[0]];
      toAdd.forEach((sample, idx) => {
        selectedRefs.push({
          imagePath: sample.image_path,
          label:
            toAdd.length > 1
              ? `${item.title || t("inspirations.fallback.exampleRef")} #${idx + 1}`
              : item.title || t("inspirations.fallback.exampleRef"),
          role: exampleRefRole,
        });
      });
    }

    applyInspirationToStudio({
      prompt: renderedPrompt || null,
      promptTarget,
      promptMode,
      negativePrompt: item.negative_prompt || null,
      refImages: selectedRefs,
      refMode,
      aspectRatio:
        syncAspectRatio && item.aspect_ratio && item.aspect_ratio !== "auto"
          ? item.aspect_ratio
          : null,
    });
    void markUsed(item.id);
    setActiveTab("studio");
    onClose();
    pushToast("success", t("inspirations.toast.appliedToStudio", { title: item.title }));
  };

  return (
    <Dialog open={Boolean(item)} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t("inspirations.apply.title")}</DialogTitle>
          <DialogDescription>
            {item?.title}
            {item?.source_author ? ` · ${item.source_author}` : ""}
          </DialogDescription>
        </DialogHeader>

        {item && (
          <div className="space-y-4 text-xs">
            <div className="flex flex-col gap-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 sm:flex-row">
              {activeSample && (
                <div className="shrink-0 space-y-1.5">
                  <div className="relative h-28 w-28 overflow-hidden rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)]">
                    <img
                      src={vaultAssetUrl(activeSample.thumb_path || activeSample.image_path)}
                      alt={item.title}
                      className="h-full w-full object-cover"
                    />
                    {sampleImages.length > 1 && (
                      <span className="absolute bottom-1 right-1 rounded bg-black/70 px-1 py-0.5 text-[9px] tabular-nums text-white">
                        {Math.min(activeSampleIndex, sampleImages.length - 1) + 1}/{sampleImages.length}
                      </span>
                    )}
                  </div>
                  {sampleImages.length > 1 ? (
                    <div className="flex w-28 flex-wrap gap-1">
                      {sampleImages.map((s, idx) => (
                        <button
                          key={s.id}
                          type="button"
                          onClick={() => setActiveSampleIndex(idx)}
                          className={`h-6 w-6 overflow-hidden rounded border transition-colors cursor-pointer ${
                            idx === activeSampleIndex
                              ? "border-[var(--cta-bg)] ring-1 ring-[var(--cta-bg)]"
                              : "border-[var(--border-subtle)] opacity-75 hover:opacity-100"
                          }`}
                          title={t("inspirations.card.viewSampleN", { index: idx + 1 })}
                        >
                          <img
                            src={vaultAssetUrl(s.thumb_path || s.image_path)}
                            alt={t("inspirations.editor.sampleAltN", { index: idx + 1 })}
                            className="h-full w-full object-cover"
                          />
                        </button>
                      ))}
                    </div>
                  ) : (
                    <div className="text-center text-[10px] text-[var(--text-muted)]">
                      {t("inspirations.apply.samplePreviewCaption")}
                    </div>
                  )}
                </div>
              )}
              <div className="min-w-0 flex-1 space-y-1.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <Badge>{localizeInspirationCategory(item.category || "通用", locale)}</Badge>
                  {item.aspect_ratio && item.aspect_ratio !== "auto" && (
                    <Badge>{item.aspect_ratio}</Badge>
                  )}
                  {sampleImages.length > 1 && (
                    <Badge>
                      {t("inspirations.apply.samplesCountBadge", { count: sampleImages.length })}
                    </Badge>
                  )}
                  {variables.length > 0 && (
                    <Badge>
                      {t("inspirations.apply.varsCountBadge", { count: variables.length })}
                    </Badge>
                  )}
                  {templateRefs.length > 0 && (
                    <Badge>
                      {t("inspirations.apply.refsCountBadge", { count: templateRefs.length })}
                    </Badge>
                  )}
                </div>
                {item.notes && (
                  <p className="text-[11px] text-[var(--text-secondary)]">{item.notes}</p>
                )}
                <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-2 font-mono text-[11px] leading-relaxed text-[var(--text-secondary)]">
                  {renderedPrompt || t("inspirations.apply.noPromptFallback")}
                </div>
              </div>
            </div>

            {variables.length > 0 && (
              <div className="space-y-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3">
                <div className="flex items-center justify-between">
                  <span className="font-medium text-[var(--text-primary)]">
                    {t("inspirations.apply.replaceVarsTitle")}
                  </span>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      const cleared: Record<string, string> = {};
                      for (const v of variables) cleared[v.key] = "";
                      setValues(cleared);
                    }}
                  >
                    <Eraser className="h-3 w-3" />
                    {t("inspirations.apply.resetPlaceholders")}
                  </Button>
                </div>
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {variables.map((v) => (
                    <div key={v.key}>
                      <label className="mb-1 flex items-center justify-between text-[11px] text-[var(--text-secondary)]">
                        <span>{v.label}</span>
                        <span className="font-mono text-[10px] text-[var(--text-muted)]">
                          {`{{${v.key}}}`}
                        </span>
                      </label>
                      <input
                        value={values[v.key] ?? ""}
                        onChange={(e) =>
                          setValues((prev) => ({ ...prev, [v.key]: e.target.value }))
                        }
                        placeholder={
                          v.default_value ||
                          t("inspirations.apply.inputVarPlaceholder", { label: v.label })
                        }
                        className="h-8 w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 text-xs"
                      />
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 gap-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-[11px] text-[var(--text-muted)]">
                  {t("inspirations.apply.promptTargetLabel")}
                </label>
                <Select
                  value={promptTarget}
                  onValueChange={(v) => setPromptTarget(v as "raw" | "refined")}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="raw">{t("inspirations.apply.promptTargetRaw")}</SelectItem>
                    <SelectItem value="refined">
                      {t("inspirations.apply.promptTargetRefined")}
                    </SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div>
                <label className="mb-1 block text-[11px] text-[var(--text-muted)]">
                  {t("inspirations.apply.writeModeLabel")}
                </label>
                <Select
                  value={promptMode}
                  onValueChange={(v) => {
                    const next = v as "replace" | "append";
                    setPromptMode(next);
                    setRefMode(next);
                  }}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="replace">{t("inspirations.apply.writeModeReplace")}</SelectItem>
                    <SelectItem value="append">{t("inspirations.apply.writeModeAppend")}</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              {studioRefCount > 0 && (
                <div className="flex items-center justify-between gap-2 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-2.5 sm:col-span-2">
                  <div>
                    <div className="font-medium">
                      {t("inspirations.apply.clearRefsTitle", { count: studioRefCount })}
                    </div>
                    <div className="text-[10px] text-[var(--text-muted)]">
                      {t("inspirations.apply.clearRefsDesc")}
                    </div>
                  </div>
                  <Switch
                    checked={refMode === "replace"}
                    onCheckedChange={(checked) => setRefMode(checked ? "replace" : "append")}
                  />
                </div>
              )}

              {templateRefs.length > 0 && (
                <div className="space-y-2 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-2.5 sm:col-span-2">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <div className="font-medium">
                        {t("inspirations.apply.includeTemplateRefsTitle", {
                          count: templateRefs.length,
                        })}
                      </div>
                      <div className="text-[10px] text-[var(--text-muted)]">
                        {t("inspirations.apply.includeTemplateRefsDesc")}
                      </div>
                    </div>
                    <Switch
                      checked={includeTemplateRefs}
                      onCheckedChange={setIncludeTemplateRefs}
                    />
                  </div>
                  {includeTemplateRefs && (
                    <div className="flex flex-wrap gap-2 pt-1">
                      {templateRefs.map((refItem) => (
                        <div
                          key={refItem.id}
                          className="flex items-center gap-1.5 rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-1.5 py-1"
                        >
                          <img
                            src={vaultAssetUrl(refItem.thumb_path || refItem.image_path)}
                            alt={localizeDefaultRefLabel(refItem.label, locale)}
                            className="h-6 w-6 rounded object-cover"
                          />
                          <span className="max-w-24 truncate text-[10px] text-[var(--text-secondary)]">
                            {localizeDefaultRefLabel(refItem.label, locale)}
                          </span>
                          <Badge>{getReferenceRoleLabel(refItem.role, locale)}</Badge>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {reusableSamples.length > 0 && (
                <div className="space-y-2 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-2.5 sm:col-span-2">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <div className="font-medium">
                        {t("inspirations.apply.reuseSamplesTitle")}
                        {reusableSamples.length > 1
                          ? t("inspirations.apply.reuseSamplesMulti", {
                              count: reusableSamples.length,
                            })
                          : ""}
                      </div>
                      <div className="text-[10px] text-[var(--text-muted)]">
                        {t("inspirations.apply.reuseSamplesDesc")}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      {reuseExampleAsRef && (
                        <div className="w-32">
                          <Select
                            value={exampleRefRole}
                            onValueChange={(v) => setExampleRefRole(v as ReferenceRole)}
                          >
                            <SelectTrigger className="h-7 text-[11px]">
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
                      )}
                      <Switch checked={reuseExampleAsRef} onCheckedChange={setReuseExampleAsRef} />
                    </div>
                  </div>
                  {reuseExampleAsRef && reusableSamples.length > 1 && (
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      {reusableSamples.map((sample, idx) => {
                        const checked = selectedSamplePaths.includes(sample.image_path);
                        return (
                          <button
                            key={sample.id}
                            type="button"
                            onClick={() =>
                              setSelectedSamplePaths((prev) =>
                                prev.includes(sample.image_path)
                                  ? prev.length > 1
                                    ? prev.filter((p) => p !== sample.image_path)
                                    : prev
                                  : [...prev, sample.image_path],
                              )
                            }
                            className={`relative h-12 w-12 overflow-hidden rounded-md border transition-all cursor-pointer ${
                              checked
                                ? "border-[var(--cta-bg)] ring-1 ring-[var(--cta-bg)]"
                                : "border-[var(--border-subtle)] opacity-60 hover:opacity-100"
                            }`}
                            title={
                              checked
                                ? t("inspirations.apply.uncheckSample", { index: idx + 1 })
                                : t("inspirations.apply.checkSample", { index: idx + 1 })
                            }
                          >
                            <img
                              src={vaultAssetUrl(sample.thumb_path || sample.image_path)}
                              alt={t("inspirations.editor.sampleAltN", { index: idx + 1 })}
                              className="h-full w-full object-cover"
                            />
                            {checked && (
                              <span className="absolute right-0.5 top-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-[var(--cta-bg)] text-[var(--cta-text)]">
                                <Check className="h-2.5 w-2.5" />
                              </span>
                            )}
                          </button>
                        );
                      })}
                      <button
                        type="button"
                        onClick={() => {
                          const allSelected = reusableSamples.every((s) =>
                            selectedSamplePaths.includes(s.image_path),
                          );
                          setSelectedSamplePaths(
                            allSelected
                              ? [reusableSamples[0].image_path]
                              : reusableSamples.map((s) => s.image_path),
                          );
                        }}
                        className="ml-auto text-[11px] text-[var(--text-secondary)] underline hover:text-[var(--text-primary)] cursor-pointer"
                      >
                        {reusableSamples.every((s) => selectedSamplePaths.includes(s.image_path))
                          ? t("inspirations.apply.selectFirstOnly")
                          : t("inspirations.apply.selectAllSamples")}
                      </button>
                    </div>
                  )}
                </div>
              )}

              {item.aspect_ratio && item.aspect_ratio !== "auto" && (
                <div className="flex items-center justify-between gap-2 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-2.5 sm:col-span-2">
                  <div>
                    <div className="font-medium">
                      {t("inspirations.apply.syncAspectRatioTitle", {
                        ratio: item.aspect_ratio,
                      })}
                    </div>
                    <div className="text-[10px] text-[var(--text-muted)]">
                      {t("inspirations.apply.syncAspectRatioDesc")}
                    </div>
                  </div>
                  <Switch checked={syncAspectRatio} onCheckedChange={setSyncAspectRatio} />
                </div>
              )}
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <Button variant="secondary" onClick={onClose}>
                {t("common.cancel")}
              </Button>
              <Button variant="primary" onClick={() => void handleApply()}>
                <Send className="h-3.5 w-3.5" />
                {t("inspirations.apply.sendToStudio")}
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
