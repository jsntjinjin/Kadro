import { GitBranch, History, MessageSquarePlus, Sparkles, Square, X } from "lucide-react";
import { useI18n } from "@/i18n";
import { localizeTemplate } from "@/i18n/domainHelpers";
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
    <div className="flex flex-col gap-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3.5">
      {/* Header Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2">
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
        <div className="flex items-center justify-between gap-2 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1.5 text-[11px] text-[var(--text-secondary)]">
          <div className="flex min-w-0 items-center gap-1.5">
            <GitBranch className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
            <span className="truncate">
              {t("studio.workbench.remixedFrom", {
                source: sourceGenerationLabel || sourceGenerationId.slice(0, 8),
              })}
            </span>
            <span className="hidden shrink-0 text-[var(--text-muted)] sm:inline">
              {t("studio.workbench.remixedHint")}
            </span>
          </div>
          <button
            type="button"
            onClick={clearSourceGeneration}
            title={t("studio.workbench.clearSourceTitle")}
            className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            <X className="h-3 w-3" />
          </button>
        </div>
      )}

      {/* Two-Column Prompt Comparison */}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[var(--text-secondary)]">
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
            className="min-h-[192px] w-full resize-y rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-2.5 text-xs leading-relaxed text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--border-strong)] focus:outline-none"
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[var(--text-secondary)]">
              {t("studio.workbench.refinedLabel")}
            </span>
            {isStreaming ? (
              <Badge variant="warning">{t("studio.workbench.streamingBadge")}</Badge>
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
            className="min-h-[192px] w-full resize-y rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-2.5 font-mono text-xs leading-relaxed text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--border-strong)] focus:outline-none"
          />
        </div>
      </div>

      {/* Negative Prompt */}
      <div className="flex items-center gap-2">
        <span className="shrink-0 text-[11px] text-[var(--text-muted)]">
          {t("studio.workbench.negativeLabel")}
        </span>
        <input
          type="text"
          value={negativePrompt}
          onChange={(e) => setNegativePrompt(e.target.value)}
          placeholder={t("studio.workbench.negativePlaceholder")}
          className="h-7 flex-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--border-strong)] focus:outline-none"
        />
      </div>
    </div>
  );
}
