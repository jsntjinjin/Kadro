import { CircleMinus, GitBranch, History, MessageSquarePlus, PenLine, Sparkles, Square, WandSparkles, X } from "lucide-react";
import { useI18n } from "@/i18n";
import { localizeTemplate } from "@/i18n/domainHelpers";
import { cn } from "@/lib/utils";
import { useSettingsStore } from "@/stores/settingsStore";
import { useStudioStore } from "@/stores/studioStore";
import type { TargetLang } from "@/types";
import { Button } from "@/components/ui/Button";
import {
  Badge,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/Primitives";

export function PromptWorkbench() {
  const { locale, t } = useI18n();
  const { models, settings, templates } = useSettingsStore();
  const promptModels = models.filter((m) => m.role === "prompt_llm");

  const {
    rawPrompt,
    refinedPrompt,
    negativePrompt,
    templateId,
    targetLang,
    promptModelId,
    revisions,
    activeStreamId,
    sourceGenerationId,
    sourceGenerationLabel,
    setRawPrompt,
    setRefinedPrompt,
    setNegativePrompt,
    setTemplateId,
    setTargetLang,
    setPromptModelId,
    startRefine,
    cancelStream,
    restoreRevision,
    setPolishDrawerOpen,
    clearSourceGeneration,
  } = useStudioStore();

  const isStreaming = Boolean(activeStreamId);
  const effectivePromptModelId = promptModels.some((m) => m.id === promptModelId)
    ? promptModelId
    : promptModels.find((m) => m.id === settings.default_prompt_model_id)?.id ||
      promptModels[0]?.id ||
      "";

  return (
    <section className="flex flex-col gap-3 border-t border-[var(--border-subtle)] pt-5">
      {/* Header Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="grid max-w-[510px] min-w-[355px] flex-1 grid-cols-[1.2fr_1fr_0.8fr] gap-2">
          <div className="min-w-0">
            <Select
              value={effectivePromptModelId || "__none"}
              onValueChange={(v) => setPromptModelId(v === "__none" ? "" : v)}
            >
              <SelectTrigger aria-label={t("studio.workbench.selectPromptModel")}>
                <SelectValue placeholder={t("studio.workbench.selectPromptModel")} />
              </SelectTrigger>
              <SelectContent>
                {promptModels.length === 0 && (
                  <SelectItem value="__none">{t("studio.workbench.addPromptModelFirst")}</SelectItem>
                )}
                {promptModels.map((m) => (
                  <SelectItem key={m.id} value={m.id}>
                    {m.display_name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="min-w-0">
            <Select value={templates.some((tpl) => tpl.id === templateId) ? templateId : ""} onValueChange={setTemplateId}>
              <SelectTrigger aria-label={t("studio.workbench.templatePlaceholder")}>
                <SelectValue placeholder={t("studio.workbench.templatePlaceholder")} />
              </SelectTrigger>
              <SelectContent>
                {templates.map((rawTpl) => {
                  const tpl = localizeTemplate(rawTpl, locale);
                  return (
                    <SelectItem key={tpl.id} value={tpl.id}>
                      {tpl.name}
                    </SelectItem>
                  );
                })}
              </SelectContent>
            </Select>
          </div>

          <div className="min-w-0">
            <Select value={targetLang} onValueChange={(v) => setTargetLang(v as TargetLang)}>
              <SelectTrigger aria-label={t("studio.workbench.language")}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="en">{t("settings.defaults.promptLangEn")}</SelectItem>
                <SelectItem value="bilingual">{t("settings.defaults.promptLangBilingual")}</SelectItem>
                <SelectItem value="zh">{t("settings.defaults.promptLangZh")}</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {revisions.length > 0 && (
            <div className="w-36">
              <Select
                value=""
                onValueChange={(revId) => {
                  const found = revisions.find((r) => r.id === revId);
                  if (found) restoreRevision(found);
                }}
              >
                <SelectTrigger>
                  <span className="inline-flex items-center gap-1 text-[var(--text-secondary)]">
                    <History className="h-3 w-3" />
                    {t("studio.workbench.revisions", { count: revisions.length })}
                  </span>
                </SelectTrigger>
                <SelectContent>
                  {revisions.map((r) => (
                    <SelectItem key={r.id} value={r.id}>
                      {r.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          <Button
            size="md"
            variant="ghost"
            onClick={() => setPolishDrawerOpen(true)}
          >
            <MessageSquarePlus className="h-3.5 w-3.5" />
            {t("studio.workbench.multiTurnPolish")}
          </Button>

          {isStreaming ? (
            <Button size="md" variant="danger" onClick={() => void cancelStream()}>
              <Square className="h-3 w-3 fill-current" />
              {t("studio.workbench.stopStream")}
            </Button>
          ) : (
            <Button size="md" variant="accent" onClick={() => void startRefine()}>
              <Sparkles className="h-3.5 w-3.5" />
              {t("studio.workbench.aiRefine")}
            </Button>
          )}
        </div>
      </div>

      {sourceGenerationId && (
        <div className="flex items-center justify-between gap-2 rounded-xl border border-[var(--accent-border)] bg-[var(--accent-soft)] px-3 py-2 text-[11px] text-[var(--text-primary)]">
          <div className="flex min-w-0 items-center gap-2">
            <GitBranch className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
            <span className="truncate font-medium">
              {t("studio.workbench.remixedFrom", {
                source: sourceGenerationLabel || sourceGenerationId.slice(0, 8),
              })}
            </span>
            <span className="hidden shrink-0 text-[var(--text-secondary)] sm:inline">
              {t("studio.workbench.remixedHint")}
            </span>
          </div>
          <button
            type="button"
            onClick={clearSourceGeneration}
            title={t("studio.workbench.clearSourceTitle")}
            className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md text-[var(--text-secondary)] transition-colors hover:bg-black/10 hover:text-[var(--text-primary)] cursor-pointer"
          >
            <X className="h-3 w-3" />
          </button>
        </div>
      )}

      {/* Two-Column Prompt Comparison */}
      <div className="grid grid-cols-2 gap-3">
        <div className="studio-editor">
          <div className="flex flex-wrap items-center justify-between gap-1">
            <label htmlFor="studio-idea" className="flex items-center gap-2 text-sm font-semibold">
              <PenLine className="size-4 text-[var(--accent)]" />
              {t("studio.workbench.rawLabel")}
            </label>
            <span className="text-[11px] text-[var(--text-muted)]">
              {t("studio.workbench.rawHint")}
            </span>
          </div>
          <textarea
            id="studio-idea"
            value={rawPrompt}
            onChange={(e) => setRawPrompt(e.target.value)}
            rows={5}
            placeholder={t("studio.workbench.rawPlaceholder")}
            className="min-h-24 flex-auto resize-y text-sm leading-relaxed"
          />
        </div>

        <div className={cn("studio-editor", isStreaming && "animate-[stream-border-pulse_1.8s_ease-in-out_infinite]")}>
          <div className="flex flex-wrap items-center justify-between gap-1">
            <label htmlFor="studio-prompt" className="flex items-center gap-2 text-sm font-semibold">
              <WandSparkles className="size-4 text-[var(--accent)]" />
              {t("studio.workbench.refinedLabel")}
            </label>
            {isStreaming ? (
              <Badge variant="accent" className="animate-pulse">
                {t("studio.workbench.streamingBadge")}
              </Badge>
            ) : (
              <span className="text-[11px] text-[var(--text-muted)]">
                {t("studio.workbench.refinedHint")}
              </span>
            )}
          </div>
          <textarea
            id="studio-prompt"
            value={refinedPrompt}
            onChange={(e) => setRefinedPrompt(e.target.value)}
            rows={5}
            placeholder={t("studio.workbench.refinedPlaceholder")}
            className="min-h-24 flex-auto resize-y text-sm leading-relaxed"
          />
        </div>
      </div>

      {/* Negative Prompt */}
      <label className="studio-editor flex-row items-center gap-2.5 py-1.5">
        <CircleMinus className="size-4 text-[var(--text-muted)]" />
        <span className="shrink-0 border-r border-[var(--border-strong)] pr-3 text-xs font-medium text-[var(--text-secondary)]">
          {t("studio.workbench.negativeLabel")}
        </span>
        <input
          type="text"
          value={negativePrompt}
          onChange={(e) => setNegativePrompt(e.target.value)}
          placeholder={t("studio.workbench.negativePlaceholder")}
          className="h-7 flex-1"
        />
      </label>
    </section>
  );
}
