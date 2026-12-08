import { useState } from "react";
import { ChevronDown, ChevronRight, Sparkles } from "lucide-react";
import { useI18n } from "@/i18n";
import { localizeSocialSizeOption } from "@/i18n/domainHelpers";
import { normalizeAspectRatioSize, SOCIAL_SIZE_OPTIONS } from "@/lib/presets";
import { parseExtraBodyJson } from "@/lib/utils";
import { useSettingsStore } from "@/stores/settingsStore";
import { useStudioStore } from "@/stores/studioStore";
import { Button } from "@/components/ui/Button";
import {
  Badge,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/Primitives";

export function ParamPanel() {
  const { locale, t } = useI18n();
  const { models, settings, setActiveTab } = useSettingsStore();
  const imageModels = models.filter((m) => m.role === "image_gen");

  const {
    imageModelId,
    size,
    resolution,
    quality,
    background,
    n,
    extraBodyText,
    referenceImages,
    setImageModelId,
    setSize,
    setResolution,
    setQuality,
    setBackground,
    setN,
    setExtraBodyText,
    submitGeneration,
  } = useStudioStore();

  const [extraOpen, setExtraOpen] = useState(false);
  const effectiveImageModelId = imageModels.some((m) => m.id === imageModelId)
    ? imageModelId
    : imageModels.find((m) => m.id === settings.default_image_model_id)?.id ||
      imageModels[0]?.id ||
      "";
  const selectedModel = imageModels.find((m) => m.id === effectiveImageModelId);
  const extraCheck = parseExtraBodyJson(extraBodyText);

  const routeHint = selectedModel
    ? selectedModel.image_protocol === "chat_completions"
      ? t("studio.params.routeChat")
      : referenceImages.length > 0 && selectedModel.supports_edit
        ? t("studio.params.routeEdit", { transport: selectedModel.edit_transport })
        : t("studio.params.routeImages")
    : t("studio.params.routeNone");

  return (
    <div className="flex flex-col gap-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-[var(--text-primary)]">
          {t("studio.params.title")}
        </span>
        <Badge>{routeHint}</Badge>
      </div>

      <div>
        <div className="mb-1 flex items-center justify-between">
          <label className="text-[11px] text-[var(--text-muted)]">
            {t("studio.params.modelLabel")}
          </label>
          {imageModels.length === 0 && (
            <button
              type="button"
              onClick={() => setActiveTab("settings")}
              className="text-[11px] underline text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              {t("studio.params.goSettings")}
            </button>
          )}
        </div>
        <Select
          value={effectiveImageModelId || "__none"}
          onValueChange={(v) => setImageModelId(v === "__none" ? "" : v)}
        >
          <SelectTrigger>
            <SelectValue placeholder={t("studio.params.selectModel")} />
          </SelectTrigger>
          <SelectContent>
            {imageModels.length === 0 && (
              <SelectItem value="__none">{t("studio.params.noModels")}</SelectItem>
            )}
            {imageModels.map((m) => (
              <SelectItem key={m.id} value={m.id}>
                {m.display_name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="grid grid-cols-2 gap-2.5">
        <div>
          <label className="mb-1 block text-[11px] text-[var(--text-muted)]">
            {t("studio.params.aspectRatio")}
          </label>
          <Select value={normalizeAspectRatioSize(size)} onValueChange={setSize}>
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {SOCIAL_SIZE_OPTIONS.map((rawOpt) => {
                const o = localizeSocialSizeOption(rawOpt, locale);
                return (
                  <SelectItem key={o.id} value={o.sizeValue}>
                    {o.label}
                  </SelectItem>
                );
              })}
            </SelectContent>
          </Select>
        </div>

        <div>
          <label className="mb-1 block text-[11px] text-[var(--text-muted)]">
            {t("studio.params.count")}
          </label>
          <Select value={String(n)} onValueChange={(v) => setN(Number(v))}>
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="1">{t("studio.params.countItem", { n: 1 })}</SelectItem>
              <SelectItem value="2">{t("studio.params.countItem", { n: 2 })}</SelectItem>
              <SelectItem value="3">{t("studio.params.countItem", { n: 3 })}</SelectItem>
              <SelectItem value="4">{t("studio.params.countItem", { n: 4 })}</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <div>
          <label className="mb-1 block text-[11px] text-[var(--text-muted)]">
            {t("studio.params.resolution")}
          </label>
          <Select value={resolution} onValueChange={setResolution}>
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="auto">auto</SelectItem>
              <SelectItem value="1K">1K</SelectItem>
              <SelectItem value="2K">2K</SelectItem>
              <SelectItem value="4K">4K</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <div>
          <label className="mb-1 block text-[11px] text-[var(--text-muted)]">
            {t("studio.params.quality")}
          </label>
          <Select value={quality} onValueChange={setQuality}>
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="auto">auto</SelectItem>
              <SelectItem value="low">low</SelectItem>
              <SelectItem value="medium">medium</SelectItem>
              <SelectItem value="high">high</SelectItem>
              <SelectItem value="xhigh">xhigh</SelectItem>
              <SelectItem value="max">max</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      <div>
        <label className="mb-1 block text-[11px] text-[var(--text-muted)]">
          {t("studio.params.background")}
        </label>
        <Select value={background} onValueChange={setBackground}>
          <SelectTrigger>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="auto">auto</SelectItem>
            <SelectItem value="opaque">{t("studio.params.bgOpaque")}</SelectItem>
            <SelectItem value="transparent">{t("studio.params.bgTransparent")}</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {/* Collapsible Extra Body JSON */}
      <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)]">
        <button
          type="button"
          onClick={() => setExtraOpen((v) => !v)}
          className="flex w-full items-center justify-between px-2.5 py-2 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
        >
          <span className="inline-flex items-center gap-1">
            {extraOpen ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
            {t("studio.params.extraBody")}
          </span>
          {!extraCheck.valid && <Badge variant="danger">{t("common.jsonSyntaxError")}</Badge>}
        </button>

        {extraOpen && (
          <div className="border-t border-[var(--border-subtle)] p-2.5">
            <textarea
              value={extraBodyText}
              onChange={(e) => setExtraBodyText(e.target.value)}
              rows={4}
              placeholder={t("studio.params.extraPlaceholder")}
              className="w-full rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-2 font-mono text-[11px] text-[var(--text-primary)] focus:border-[var(--border-strong)] focus:outline-none"
            />
            {!extraCheck.valid && (
              <p className="mt-1 text-[11px] text-[var(--status-danger)]">{extraCheck.error}</p>
            )}
          </div>
        )}
      </div>

      <Button
        size="lg"
        variant="primary"
        className="w-full font-semibold"
        onClick={() => void submitGeneration()}
      >
        <Sparkles className="h-4 w-4" />
        {t("studio.params.generate")}
      </Button>
    </div>
  );
}
