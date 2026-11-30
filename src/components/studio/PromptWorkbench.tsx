import { GitBranch, History, MessageSquarePlus, Sparkles, Square, X } from "lucide-react";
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
                <SelectValue placeholder="选择 Prompt 模型" />
              </SelectTrigger>
              <SelectContent>
                {promptModels.length === 0 && (
                  <SelectItem value="__none">请先在设置添加文本模型</SelectItem>
                )}
                {promptModels.map((m) => (
                  <SelectItem key={m.id} value={m.id}>
                    {m.display_name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="w-40">
            <Select value={templateId} onValueChange={setTemplateId}>
              <SelectTrigger>
                <SelectValue placeholder="润色模板" />
              </SelectTrigger>
              <SelectContent>
                {templates.map((t) => (
                  <SelectItem key={t.id} value={t.id}>
                    {t.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="w-28">
            <Select value={targetLang} onValueChange={(v) => setTargetLang(v as TargetLang)}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="en">输出英文</SelectItem>
                <SelectItem value="bilingual">中英混合</SelectItem>
                <SelectItem value="zh">输出中文</SelectItem>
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
                    历史版本 ({revisions.length})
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
            多轮微调
          </Button>

          {isStreaming ? (
            <Button size="md" variant="danger" onClick={() => void cancelStream()}>
              <Square className="h-3 w-3 fill-current" />
              停止输出
            </Button>
          ) : (
            <Button size="md" variant="primary" onClick={() => void startRefine()}>
              <Sparkles className="h-3.5 w-3.5" />
              AI 完善 Prompt
            </Button>
          )}
        </div>
      </div>

      {sourceGenerationId && (
        <div className="flex items-center justify-between gap-2 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1.5 text-[11px] text-[var(--text-secondary)]">
          <div className="flex min-w-0 items-center gap-1.5">
            <GitBranch className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
            <span className="truncate">
              复刻自：{sourceGenerationLabel || sourceGenerationId.slice(0, 8)}
            </span>
            <span className="hidden shrink-0 text-[var(--text-muted)] sm:inline">
              （已作为干净新起点，不携带旧对话）
            </span>
          </div>
          <button
            type="button"
            onClick={clearSourceGeneration}
            title="解除复刻来源关联"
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
              原始想法 / 简短描述
            </span>
            <span className="text-[11px] text-[var(--text-muted)]">
              支持中文口语输入，可选配合上方积木
            </span>
          </div>
          <textarea
            value={rawPrompt}
            onChange={(e) => setRawPrompt(e.target.value)}
            rows={9}
            placeholder="例如：雨夜街角拉面摊，暖黄灯笼光影，老板正在煮面，胶片摄影质感..."
            className="min-h-[192px] w-full resize-y rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-2.5 text-xs leading-relaxed text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--border-strong)] focus:outline-none"
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[var(--text-secondary)]">
              完善后生图 Prompt（最终发给图像模型）
            </span>
            {isStreaming ? (
              <Badge variant="warning">流式生成中...</Badge>
            ) : (
              <span className="text-[11px] text-[var(--text-muted)]">
                可直接手动微调
              </span>
            )}
          </div>
          <textarea
            value={refinedPrompt}
            onChange={(e) => setRefinedPrompt(e.target.value)}
            rows={9}
            placeholder="点击「AI 完善 Prompt」自动扩写，或直接在此填写精确生图提示词（留空则直接使用原始想法 + 积木）"
            className="min-h-[192px] w-full resize-y rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-2.5 font-mono text-xs leading-relaxed text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--border-strong)] focus:outline-none"
          />
        </div>
      </div>

      {/* Negative Prompt */}
      <div className="flex items-center gap-2">
        <span className="shrink-0 text-[11px] text-[var(--text-muted)]">负向约束 (可选):</span>
        <input
          type="text"
          value={negativePrompt}
          onChange={(e) => setNegativePrompt(e.target.value)}
          placeholder="例如：水印、多余手指、画面模糊、过度饱和..."
          className="h-7 flex-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--border-strong)] focus:outline-none"
        />
      </div>
    </div>
  );
}
