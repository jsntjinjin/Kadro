import { GitBranch, History, MessageSquarePlus, Sparkles, Square, X } from "lucide-react";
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
    <div className="atelier-panel flex flex-col gap-3.5 rounded-2xl p-4">
      {/* Header Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-[var(--border-subtle)] pb-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="w-44">
            <Select
              value={effectivePromptModelId || "__none"}
              onValueChange={(v) => setPromptModelId(v === "__none" ? "" : v)}
            >
              <SelectTrigger>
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

          <div className="w-44">
            <Select value={templateId} onValueChange={setTemplateId}>
              <SelectTrigger>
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

          <div className="w-32">
            <Select value={targetLang} onValueChange={(v) => setTargetLang(v as TargetLang)}>
              <SelectTrigger>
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
            variant="secondary"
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
            <Button size="md" variant="primary" onClick={() => void startRefine()}>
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
      <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between px-0.5">
            <span className="text-xs font-semibold text-[var(--text-primary)]">
              {t("studio.workbench.rawLabel")}
            </span>
            <span className="text-[11px] text-[var(--text-muted)]">
              {t("studio.workbench.rawHint")}
            </span>
          </div>
          <textarea
            value={rawPrompt}
            onChange={(e) => setRawPrompt(e.target.value)}
            rows={9}
            placeholder={t("studio.workbench.rawPlaceholder")}
            className="atelier-input min-h-[196px] w-full resize-y rounded-xl p-3 text-xs leading-relaxed placeholder:text-[var(--text-muted)]"
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between px-0.5">
            <span className="text-xs font-semibold text-[var(--text-primary)]">
              {t("studio.workbench.refinedLabel")}
            </span>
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
            value={refinedPrompt}
            onChange={(e) => setRefinedPrompt(e.target.value)}
            rows={9}
            placeholder={t("studio.workbench.refinedPlaceholder")}
            className={cn(
              "atelier-input min-h-[196px] w-full resize-y rounded-xl p-3 font-mono text-xs leading-relaxed placeholder:text-[var(--text-muted)]",
              isStreaming && "animate-[stream-border-pulse_1.8s_ease-in-out_infinite]",
            )}
          />
        </div>
      </div>

      {/* Negative Prompt */}
      <div className="flex items-center gap-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/70 px-3 py-1.5 focus-within:border-[var(--accent-border)] focus-within:ring-2 focus-within:ring-[var(--accent-soft)]">
        <span className="shrink-0 text-[11px] font-medium text-[var(--text-muted)]">
          {t("studio.workbench.negativeLabel")}
        </span>
        <input
          type="text"
          value={negativePrompt}
          onChange={(e) => setNegativePrompt(e.target.value)}
          placeholder={t("studio.workbench.negativePlaceholder")}
          className="h-7 flex-1 bg-transparent text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
        />
      </div>
    </div>
  );
}
