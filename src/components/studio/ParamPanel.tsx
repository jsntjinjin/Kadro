import { useState } from "react";
import { ChevronDown, ChevronRight, Sparkles } from "lucide-react";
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
      ? "Chat 生图模式"
      : referenceImages.length > 0 && selectedModel.supports_edit
        ? `参考图编辑 (${selectedModel.edit_transport})`
        : "标准 Images API"
    : "未选择模型";

  return (
    <div className="flex flex-col gap-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold text-[var(--text-primary)]">生图参数</span>
        <Badge>{routeHint}</Badge>
      </div>

      <div>
        <div className="mb-1 flex items-center justify-between">
          <label className="text-[11px] text-[var(--text-muted)]">生图模型</label>
          {imageModels.length === 0 && (
            <button
              type="button"
              onClick={() => setActiveTab("settings")}
              className="text-[11px] underline text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              去配置渠道
            </button>
          )}
        </div>
        <Select
          value={effectiveImageModelId || "__none"}
          onValueChange={(v) => setImageModelId(v === "__none" ? "" : v)}
        >
          <SelectTrigger>
            <SelectValue placeholder="选择生图模型" />
          </SelectTrigger>
          <SelectContent>
            {imageModels.length === 0 && (
              <SelectItem value="__none">暂无生图模型</SelectItem>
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
          <label className="mb-1 block text-[11px] text-[var(--text-muted)]">画面比例</label>
          <Select value={normalizeAspectRatioSize(size)} onValueChange={setSize}>
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {SOCIAL_SIZE_OPTIONS.map((o) => (
                <SelectItem key={o.id} value={o.sizeValue}>
                  {o.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div>
          <label className="mb-1 block text-[11px] text-[var(--text-muted)]">张数 (n)</label>
          <Select value={String(n)} onValueChange={(v) => setN(Number(v))}>
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="1">1 张</SelectItem>
              <SelectItem value="2">2 张</SelectItem>
              <SelectItem value="3">3 张</SelectItem>
              <SelectItem value="4">4 张</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <div>
          <label className="mb-1 block text-[11px] text-[var(--text-muted)]">分辨率</label>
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
          <label className="mb-1 block text-[11px] text-[var(--text-muted)]">画质 (quality)</label>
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
        <label className="mb-1 block text-[11px] text-[var(--text-muted)]">背景模式</label>
        <Select value={background} onValueChange={setBackground}>
          <SelectTrigger>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="auto">auto</SelectItem>
            <SelectItem value="opaque">opaque (不透明)</SelectItem>
            <SelectItem value="transparent">transparent (透明底)</SelectItem>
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
            自定义扩展参数 (extra_body)
          </span>
          {!extraCheck.valid && <Badge variant="danger">JSON 语法错误</Badge>}
        </button>

        {extraOpen && (
          <div className="border-t border-[var(--border-subtle)] p-2.5">
            <textarea
              value={extraBodyText}
              onChange={(e) => setExtraBodyText(e.target.value)}
              rows={4}
              placeholder='例如：{"complexity": "high", "seed": 42}'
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
        生成图片
      </Button>
    </div>
  );
}
