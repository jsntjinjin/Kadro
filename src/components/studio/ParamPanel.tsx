import { useState } from "react";
import { ChevronDown, ChevronRight, Sparkles, SlidersHorizontal } from "lucide-react";
import { useI18n } from "@/i18n";
import { localizeSocialSizeOption } from "@/i18n/domainHelpers";
import { normalizeAspectRatioSize, SOCIAL_SIZE_OPTIONS } from "@/lib/presets";
import { cn, parseExtraBodyJson } from "@/lib/utils";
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
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/Primitives";

function aspectPreviewBox(ratio: string): { width: number; height: number } {
  const [wRaw, hRaw] = ratio.split(":").map(Number);
  if (!wRaw || !hRaw) return { width: 16, height: 16 };
  const maxDim = 18;
  if (wRaw >= hRaw) {
    return { width: maxDim, height: Math.max(7, Math.round((maxDim * hRaw) / wRaw)) };
  }
  return { width: Math.max(7, Math.round((maxDim * wRaw) / hRaw)), height: maxDim };
}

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
  const normalizedSize = normalizeAspectRatioSize(size);

  const routeHint = selectedModel
    ? selectedModel.image_protocol === "chat_completions"
      ? t("studio.params.routeChat")
      : referenceImages.length > 0 && selectedModel.supports_edit
        ? t("studio.params.routeEdit", { transport: selectedModel.edit_transport })
        : t("studio.params.routeImages")
    : t("studio.params.routeNone");

  return (
    <div className="flex h-full flex-col">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] px-5 py-5">
        <h2 className="flex items-center gap-2 text-sm font-semibold">
          <SlidersHorizontal className="size-4 text-[var(--accent)]" />
          {t("studio.params.title")}
        </h2>
        <Badge>{routeHint}</Badge>
      </div>

      <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-5 xl:space-y-6 [&_label]:text-[var(--text-secondary)]">
        {/* Model Select */}
        <div>
          <div className="mb-1.5 flex items-center justify-between">
            <label className="text-[11px] font-medium text-[var(--text-muted)]">
              {t("studio.params.modelLabel")}
            </label>
            {imageModels.length === 0 && (
              <button
                type="button"
                onClick={() => setActiveTab("settings")}
                className="text-[11px] font-medium text-[var(--accent)] underline-offset-2 hover:underline cursor-pointer"
              >
                {t("studio.params.goSettings")}
              </button>
            )}
          </div>
          <Select
            value={effectiveImageModelId || "__none"}
            onValueChange={(v) => setImageModelId(v === "__none" ? "" : v)}
          >
            <SelectTrigger className="h-10" aria-label={t("studio.params.modelLabel")}>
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

        {/* Visual Aspect Ratio Grid */}
        <div>
          <div className="mb-1.5 flex items-center justify-between">
            <label className="text-[11px] font-medium text-[var(--text-muted)]">
              {t("studio.params.aspectRatio")}
            </label>
          </div>
          <div className="grid grid-cols-4 gap-1.5">
            {SOCIAL_SIZE_OPTIONS.map((rawOpt) => {
              const o = localizeSocialSizeOption(rawOpt, locale);
              const active = normalizedSize === o.sizeValue;
              const box = aspectPreviewBox(o.sizeValue);
              return (
                <Tooltip key={o.id}>
                  <TooltipTrigger asChild>
                    <button
                      type="button"
                      aria-pressed={active}
                      onClick={() => setSize(o.sizeValue)}
                      className={cn(
                        "flex flex-col items-center justify-center gap-2 rounded-lg border py-2.5 px-1 transition-colors cursor-pointer",
                        active
                          ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                          : "border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]",
                      )}
                    >
                      <div className="flex h-5 items-center justify-center">
                        <span
                          className={cn(
                            "block rounded-[2px] border-[1.5px] transition-colors",
                            active
                              ? "border-[var(--accent)] bg-[var(--accent)]/20"
                              : "border-current opacity-65",
                          )}
                          style={{ width: `${box.width}px`, height: `${box.height}px` }}
                        />
                      </div>
                      <span className="text-[11px] tabular-nums font-medium leading-none">
                        {o.sizeValue}
                      </span>
                    </button>
                  </TooltipTrigger>
                  <TooltipContent>
                    <div className="font-medium">{o.label}</div>
                    {o.desc && <div className="text-[var(--text-muted)]">{o.desc}</div>}
                  </TooltipContent>
                </Tooltip>
              );
            })}
          </div>
        </div>

        {/* Count Segmented Control */}
        <div>
          <label className="mb-1.5 block text-[11px] font-medium text-[var(--text-muted)]">
            {t("studio.params.count")}
          </label>
          <div className="segmented grid grid-cols-4">
            {[1, 2, 3, 4].map((count) => {
              const active = n === count;
              return (
                <button
                  key={count}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setN(count)}
                >
                  {t("studio.params.countItem", { n: count })}
                </button>
              );
            })}
          </div>
        </div>

        {/* Resolution Segmented Control */}
        <div>
          <label className="mb-1.5 block text-[11px] font-medium text-[var(--text-muted)]">
            {t("studio.params.resolution")}
          </label>
          <div className="segmented grid grid-cols-4">
            {["auto", "1K", "2K", "4K"].map((res) => {
              const active = resolution === res;
              return (
                <button
                  key={res}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setResolution(res)}
                >
                  {res === "auto" ? t("studio.params.auto") : res}
                </button>
              );
            })}
          </div>
        </div>

        {/* Quality & Background */}
        <div className="grid grid-cols-2 gap-2.5">
          <div>
            <label className="mb-1.5 block text-[11px] font-medium text-[var(--text-muted)]">
              {t("studio.params.quality")}
            </label>
            <Select value={quality} onValueChange={setQuality}>
              <SelectTrigger aria-label={t("studio.params.quality")}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="auto">{t("studio.params.auto")}</SelectItem>
                <SelectItem value="low">low</SelectItem>
                <SelectItem value="medium">medium</SelectItem>
                <SelectItem value="high">high</SelectItem>
                <SelectItem value="xhigh">xhigh</SelectItem>
                <SelectItem value="max">max</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div>
            <label className="mb-1.5 block text-[11px] font-medium text-[var(--text-muted)]">
              {t("studio.params.background")}
            </label>
            <Select value={background} onValueChange={setBackground}>
              <SelectTrigger aria-label={t("studio.params.background")}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="auto">{t("studio.params.auto")}</SelectItem>
                <SelectItem value="opaque">{t("studio.params.bgOpaque")}</SelectItem>
                <SelectItem value="transparent">{t("studio.params.bgTransparent")}</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>

        {/* Collapsible Extra Body JSON */}
        <div className="border-t border-[var(--border-subtle)] pt-2">
          <button
            type="button"
            aria-expanded={extraOpen}
            onClick={() => setExtraOpen((v) => !v)}
            className="flex w-full items-center justify-between py-2 text-xs text-[var(--text-secondary)] transition-colors hover:text-[var(--text-primary)] cursor-pointer"
          >
            <span className="inline-flex items-center gap-1.5 font-medium">
              {extraOpen ? (
                <ChevronDown className="h-3.5 w-3.5" />
              ) : (
                <ChevronRight className="h-3.5 w-3.5" />
              )}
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
                className="atelier-input font-mono text-[11px]"
              />
              {!extraCheck.valid && (
                <p className="mt-1 text-[11px] text-[var(--status-danger)]">{extraCheck.error}</p>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Hero Generate CTA */}
      <div className="border-t border-[var(--border-subtle)] p-5">
        <Button
          size="lg"
          variant="primary"
          className="h-12 w-full text-sm font-semibold"
          onClick={() => void submitGeneration()}
        >
          <Sparkles className="h-4 w-4" />
          {t("studio.params.generate")}
        </Button>
      </div>
    </div>
  );
}
