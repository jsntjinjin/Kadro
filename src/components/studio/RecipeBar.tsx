import { useMemo } from "react";
import { RotateCcw } from "lucide-react";
import {
  BUILTIN_COLOR_BLOCKS,
  BUILTIN_LAYOUT_BLOCKS,
  BUILTIN_STYLE_BLOCKS,
} from "@/lib/presets";
import { usePackStore } from "@/stores/packStore";
import { useSettingsStore } from "@/stores/settingsStore";
import { useStudioStore } from "@/stores/studioStore";
import { Button } from "@/components/ui/Button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/Primitives";

export function RecipeBar() {
  const { recipeBlocks, setRecipeBlocks, resetStudio } = useStudioStore();
  const { items: packItems } = usePackStore();
  const { recipeBlocks: presetBlocks, initialized } = useSettingsStore();

  const styleOptions = useMemo(() => {
    const base =
      initialized || presetBlocks.length > 0
        ? presetBlocks
            .filter((b) => b.block_type === "style")
            .map((b) => ({ id: b.id, label: b.label, prompt: b.prompt }))
        : BUILTIN_STYLE_BLOCKS;
    const ext = packItems
      .filter((i) => i.kind === "style_block")
      .map((i) => ({ id: i.id, label: `[外挂] ${i.title}`, prompt: i.prompt_snippet || i.title }));
    return [...base, ...ext];
  }, [presetBlocks, initialized, packItems]);

  const colorOptions = useMemo(() => {
    const base =
      initialized || presetBlocks.length > 0
        ? presetBlocks
            .filter((b) => b.block_type === "color")
            .map((b) => ({ id: b.id, label: b.label, prompt: b.prompt, swatch: b.swatch ?? undefined }))
        : BUILTIN_COLOR_BLOCKS;
    const ext = packItems
      .filter((i) => i.kind === "color_block")
      .map((i) => ({ id: i.id, label: `[外挂] ${i.title}`, prompt: i.prompt_snippet || i.title }));
    return [...base, ...ext];
  }, [presetBlocks, initialized, packItems]);

  const layoutOptions = useMemo(() => {
    const base =
      initialized || presetBlocks.length > 0
        ? presetBlocks
            .filter((b) => b.block_type === "layout")
            .map((b) => ({ id: b.id, label: b.label, prompt: b.prompt }))
        : BUILTIN_LAYOUT_BLOCKS;
    const ext = packItems
      .filter((i) => i.kind === "layout_block")
      .map((i) => ({ id: i.id, label: `[外挂] ${i.title}`, prompt: i.prompt_snippet || i.title }));
    return [...base, ...ext];
  }, [presetBlocks, initialized, packItems]);

  return (
    <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3">
      <div className="mb-2 flex items-center justify-between">
        <span className="text-xs font-medium text-[var(--text-secondary)]">
          视觉配方积木（自动融入 Prompt 完善与生图）
        </span>
        <Button size="sm" variant="ghost" onClick={resetStudio} title="恢复创作台所有输入和参数到初始状态">
          <RotateCcw className="h-3 w-3" />
          重置创作台
        </Button>
      </div>

      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
        <div>
          <label className="mb-1 block text-[11px] text-[var(--text-muted)]">画风</label>
          <Select
            value={recipeBlocks.style_id ?? "__none"}
            onValueChange={(val) => {
              if (val === "__none") {
                setRecipeBlocks({ style_id: null, style_label: null, style_prompt: null });
                return;
              }
              const found = styleOptions.find((o) => o.id === val);
              if (found) {
                setRecipeBlocks({
                  style_id: found.id,
                  style_label: found.label,
                  style_prompt: found.prompt,
                });
              }
            }}
          >
            <SelectTrigger>
              <SelectValue placeholder="不指定画风" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="__none">不指定画风</SelectItem>
              {styleOptions.map((o) => (
                <SelectItem key={o.id} value={o.id}>
                  {o.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div>
          <label className="mb-1 block text-[11px] text-[var(--text-muted)]">配色</label>
          <Select
            value={recipeBlocks.color_id ?? "__none"}
            onValueChange={(val) => {
              if (val === "__none") {
                setRecipeBlocks({ color_id: null, color_label: null, color_prompt: null });
                return;
              }
              const found = colorOptions.find((o) => o.id === val);
              if (found) {
                setRecipeBlocks({
                  color_id: found.id,
                  color_label: found.label,
                  color_prompt: found.prompt,
                });
              }
            }}
          >
            <SelectTrigger>
              <SelectValue placeholder="不指定配色" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="__none">不指定配色</SelectItem>
              {colorOptions.map((o) => (
                <SelectItem key={o.id} value={o.id}>
                  {o.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div>
          <label className="mb-1 block text-[11px] text-[var(--text-muted)]">构图版式</label>
          <Select
            value={recipeBlocks.layout_id ?? "__none"}
            onValueChange={(val) => {
              if (val === "__none") {
                setRecipeBlocks({ layout_id: null, layout_label: null, layout_prompt: null });
                return;
              }
              const found = layoutOptions.find((o) => o.id === val);
              if (found) {
                setRecipeBlocks({
                  layout_id: found.id,
                  layout_label: found.label,
                  layout_prompt: found.prompt,
                });
              }
            }}
          >
            <SelectTrigger>
              <SelectValue placeholder="自由构图" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="__none">自由构图</SelectItem>
              {layoutOptions.map((o) => (
                <SelectItem key={o.id} value={o.id}>
                  {o.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>
    </div>
  );
}
