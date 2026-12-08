import { useMemo } from "react";
import { RotateCcw } from "lucide-react";
import { useI18n } from "@/i18n";
import { localizeRecipeBlockLabel } from "@/i18n/domainHelpers";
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
  const { locale, t } = useI18n();
  const { recipeBlocks, setRecipeBlocks, resetStudio } = useStudioStore();
  const { items: packItems } = usePackStore();
  const { recipeBlocks: presetBlocks, initialized } = useSettingsStore();

  const styleOptions = useMemo(() => {
    const base =
      initialized || presetBlocks.length > 0
        ? presetBlocks
            .filter((b) => b.block_type === "style")
            .map((b) => ({
              id: b.id,
              label: b.label,
              displayLabel: localizeRecipeBlockLabel(b.id, b.label, locale),
              prompt: b.prompt,
            }))
        : BUILTIN_STYLE_BLOCKS.map((b) => ({
            ...b,
            displayLabel: localizeRecipeBlockLabel(b.id, b.label, locale),
          }));
    const ext = packItems
      .filter((i) => i.kind === "style_block")
      .map((i) => {
        const displayLabel = t("studio.recipe.extPrefix", { title: i.title });
        return {
          id: i.id,
          label: displayLabel,
          displayLabel,
          prompt: i.prompt_snippet || i.title,
        };
      });
    return [...base, ...ext];
  }, [presetBlocks, initialized, packItems, locale, t]);

  const colorOptions = useMemo(() => {
    const base =
      initialized || presetBlocks.length > 0
        ? presetBlocks
            .filter((b) => b.block_type === "color")
            .map((b) => ({
              id: b.id,
              label: b.label,
              displayLabel: localizeRecipeBlockLabel(b.id, b.label, locale),
              prompt: b.prompt,
              swatch: b.swatch ?? undefined,
            }))
        : BUILTIN_COLOR_BLOCKS.map((b) => ({
            ...b,
            displayLabel: localizeRecipeBlockLabel(b.id, b.label, locale),
          }));
    const ext = packItems
      .filter((i) => i.kind === "color_block")
      .map((i) => {
        const displayLabel = t("studio.recipe.extPrefix", { title: i.title });
        return {
          id: i.id,
          label: displayLabel,
          displayLabel,
          prompt: i.prompt_snippet || i.title,
        };
      });
    return [...base, ...ext];
  }, [presetBlocks, initialized, packItems, locale, t]);

  const layoutOptions = useMemo(() => {
    const base =
      initialized || presetBlocks.length > 0
        ? presetBlocks
            .filter((b) => b.block_type === "layout")
            .map((b) => ({
              id: b.id,
              label: b.label,
              displayLabel: localizeRecipeBlockLabel(b.id, b.label, locale),
              prompt: b.prompt,
            }))
        : BUILTIN_LAYOUT_BLOCKS.map((b) => ({
            ...b,
            displayLabel: localizeRecipeBlockLabel(b.id, b.label, locale),
          }));
    const ext = packItems
      .filter((i) => i.kind === "layout_block")
      .map((i) => {
        const displayLabel = t("studio.recipe.extPrefix", { title: i.title });
        return {
          id: i.id,
          label: displayLabel,
          displayLabel,
          prompt: i.prompt_snippet || i.title,
        };
      });
    return [...base, ...ext];
  }, [presetBlocks, initialized, packItems, locale, t]);

  return (
    <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3">
      <div className="mb-2 flex items-center justify-between">
        <span className="text-xs font-medium text-[var(--text-secondary)]">
          {t("studio.recipe.title")}
        </span>
        <Button
          size="sm"
          variant="ghost"
          onClick={resetStudio}
          title={t("studio.recipe.resetTitle")}
        >
          <RotateCcw className="h-3 w-3" />
          {t("studio.recipe.reset")}
        </Button>
      </div>

      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
        <div>
          <label className="mb-1 block text-[11px] text-[var(--text-muted)]">
            {t("studio.recipe.style")}
          </label>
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
              <SelectValue placeholder={t("studio.recipe.styleNone")} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="__none">{t("studio.recipe.styleNone")}</SelectItem>
              {styleOptions.map((o) => (
                <SelectItem key={o.id} value={o.id}>
                  {o.displayLabel}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div>
          <label className="mb-1 block text-[11px] text-[var(--text-muted)]">
            {t("studio.recipe.color")}
          </label>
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
              <SelectValue placeholder={t("studio.recipe.colorNone")} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="__none">{t("studio.recipe.colorNone")}</SelectItem>
              {colorOptions.map((o) => (
                <SelectItem key={o.id} value={o.id}>
                  {o.displayLabel}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div>
          <label className="mb-1 block text-[11px] text-[var(--text-muted)]">
            {t("studio.recipe.layout")}
          </label>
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
              <SelectValue placeholder={t("studio.recipe.layoutNone")} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="__none">{t("studio.recipe.layoutNone")}</SelectItem>
              {layoutOptions.map((o) => (
                <SelectItem key={o.id} value={o.id}>
                  {o.displayLabel}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>
    </div>
  );
}
