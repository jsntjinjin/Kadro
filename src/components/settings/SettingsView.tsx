import { useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import {
  AlertTriangle,
  CheckCircle2,
  FolderInput,
  FolderOpen,
  Plus,
  RefreshCw,
  RotateCcw,
  Trash2,
  Zap,
} from "lucide-react";
import { PROVIDER_PRESETS } from "@/lib/presets";
import { api } from "@/lib/tauri-api";
import { useGalleryStore } from "@/stores/galleryStore";
import { useInspirationStore } from "@/stores/inspirationStore";
import { usePackStore } from "@/stores/packStore";
import { useSeriesStore } from "@/stores/seriesStore";
import { useSettingsStore } from "@/stores/settingsStore";
import { useStudioStore } from "@/stores/studioStore";
import type {
  EditTransport,
  ImageProtocol,
  ModelInput,
  ModelRole,
  PromptTemplateInput,
  Provider,
  RecipeBlockPreset,
  RecipeBlockPresetInput,
  RecipeBlockType,
  RemoteModelInfo,
  TargetLang,
  UiFontSize,
} from "@/types";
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
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@/components/ui/Primitives";

export function SettingsView() {
  const {
    providers,
    models,
    templates,
    recipeBlocks,
    settings,
    dataDirPath,
    storageInfo,
    switchingStorage,
    saveProvider,
    deleteProvider,
    saveModel,
    deleteModel,
    updateSettings,
    saveTemplate,
    deleteTemplate,
    saveRecipeBlock,
    deleteRecipeBlock,
    setCustomStorageDir,
    resetStorageDirToDefault,
    pushToast,
  } = useSettingsStore();
  const { syncDefaultModels } = useStudioStore();

  // Provider form dialog state
  const [providerDialog, setProviderDialog] = useState(false);
  const [pId, setPId] = useState<string | null>(null);
  const [pName, setPName] = useState("");
  const [pPreset, setPPreset] = useState("openai");
  const [pUrl, setPUrl] = useState("https://api.openai.com/v1");
  const [pKey, setPKey] = useState("");
  const [pHeaders, setPHeaders] = useState("{}");

  // Fetch models modal state
  const [fetchModalProvider, setFetchModalProvider] = useState<Provider | null>(null);
  const [remoteModels, setRemoteModels] = useState<RemoteModelInfo[]>([]);
  const [fetchingRemote, setFetchingRemote] = useState(false);

  // Manual add model modal state
  const [modelDialog, setModelDialog] = useState(false);
  const [mProviderId, setMProviderId] = useState("");
  const [mModelId, setMModelId] = useState("");
  const [mDisplayName, setMDisplayName] = useState("");
  const [mRole, setMRole] = useState<ModelRole>("image_gen");
  const [mVision, setMVision] = useState(false);
  const [mEdit, setMEdit] = useState(true);
  const [mProtocol, setMProtocol] = useState<ImageProtocol>("images_api");
  const [mEditTransport, setMEditTransport] = useState<EditTransport>("multipart");

  // Template dialog state
  const [tplDialog, setTplDialog] = useState(false);
  const [tId, setTId] = useState<string | null>(null);
  const [tName, setTName] = useState("");
  const [tDesc, setTDesc] = useState("");
  const [tPrompt, setTPrompt] = useState("");
  const [tLang, setTLang] = useState<TargetLang>("en");

  // Recipe blocks tab & dialog state
  const [blockFilter, setBlockFilter] = useState<"all" | RecipeBlockType>("all");
  const [blockDialog, setBlockDialog] = useState(false);
  const [bId, setBId] = useState<string | null>(null);
  const [bType, setBType] = useState<RecipeBlockType>("style");
  const [bLabel, setBLabel] = useState("");
  const [bPrompt, setBPrompt] = useState("");
  const [bSwatch, setBSwatch] = useState("#6B8E78");
  const [bOrder, setBOrder] = useState(50);

  // Secondary confirmation state for deleting custom presets/templates
  const [pendingDelete, setPendingDelete] = useState<{
    kind: "recipe_block" | "template";
    id: string;
    title: string;
    subtitle: string;
  } | null>(null);
  const [deletingPreset, setDeletingPreset] = useState(false);

  // Storage directory switch / reset confirmation dialog state
  const [storageDialog, setStorageDialog] = useState<{
    mode: "custom" | "reset";
    targetDir: string | null;
    migrate: boolean;
  } | null>(null);

  const openNewProvider = (presetId = "openai") => {
    const preset = PROVIDER_PRESETS.find((p) => p.id === presetId) ?? PROVIDER_PRESETS[0];
    setPId(null);
    setPName(preset.name);
    setPPreset(preset.preset_type);
    setPUrl(preset.base_url);
    setPKey("");
    setPHeaders("{}");
    setProviderDialog(true);
  };

  const openEditProvider = (p: Provider) => {
    setPId(p.id);
    setPName(p.name);
    setPPreset(p.preset_type);
    setPUrl(p.base_url);
    setPKey("");
    setPHeaders(p.extra_headers_json || "{}");
    setProviderDialog(true);
  };

  const handleSaveProvider = async () => {
    try {
      const saved = await saveProvider({
        id: pId,
        name: pName,
        preset_type: pPreset,
        base_url: pUrl,
        api_key: pId && !pKey ? null : pKey,
        extra_headers_json: pHeaders,
        enabled: true,
      });

      // If creating new provider from preset with suggested models, seed them automatically
      if (!pId) {
        const preset = PROVIDER_PRESETS.find((pr) => pr.preset_type === pPreset);
        if (preset && preset.suggestedModels.length > 0) {
          for (const sm of preset.suggestedModels) {
            await saveModel({ ...sm, provider_id: saved.id });
          }
          syncDefaultModels();
        }
      }
      setProviderDialog(false);
      pushToast("success", `渠道「${saved.name}」已保存`);
    } catch (err) {
      pushToast("error", `保存渠道失败: ${String(err)}`);
    }
  };

  const handleTestProvider = async (providerId: string) => {
    try {
      const count = await api.testProviderConnection(providerId);
      pushToast("success", `连接成功！接口返回 ${count} 个可用模型`);
    } catch (err) {
      pushToast("error", `连接失败: ${String(err)}`);
    }
  };

  const handleOpenFetchModels = async (provider: Provider) => {
    setFetchModalProvider(provider);
    setFetchingRemote(true);
    setRemoteModels([]);
    try {
      const list = await api.fetchProviderModels(provider.id);
      setRemoteModels(list);
    } catch (err) {
      pushToast("error", `拉取模型列表失败: ${String(err)}`);
    } finally {
      setFetchingRemote(false);
    }
  };

  const handleQuickImportModel = async (providerId: string, modelId: string, role: ModelRole) => {
    const isImage = role === "image_gen";
    const input: ModelInput = {
      provider_id: providerId,
      model_id: modelId,
      display_name: modelId,
      role,
      supports_vision: !isImage,
      supports_edit: isImage,
      image_protocol: "images_api",
      edit_transport: "multipart",
      param_schema_json: "{}",
    };
    await saveModel(input);
    syncDefaultModels();
    pushToast("success", `已导入模型 ${modelId}`);
  };

  const handleSaveManualModel = async () => {
    try {
      await saveModel({
        provider_id: mProviderId,
        model_id: mModelId,
        display_name: mDisplayName || mModelId,
        role: mRole,
        supports_vision: mVision,
        supports_edit: mEdit,
        image_protocol: mProtocol,
        edit_transport: mEditTransport,
        param_schema_json: "{}",
      });
      syncDefaultModels();
      setModelDialog(false);
      pushToast("success", "模型已添加");
    } catch (err) {
      pushToast("error", `保存模型失败: ${String(err)}`);
    }
  };

  const handleSaveTemplate = async () => {
    try {
      const input: PromptTemplateInput = {
        id: tId,
        name: tName,
        description: tDesc,
        system_prompt: tPrompt,
        target_lang: tLang,
        sort_order: 99,
      };
      await saveTemplate(input);
      setTplDialog(false);
      pushToast("success", "模板已保存");
    } catch (err) {
      pushToast("error", `保存模板失败: ${String(err)}`);
    }
  };

  const openNewBlock = (typeOverride?: RecipeBlockType) => {
    const nextType: RecipeBlockType = typeOverride ?? (blockFilter === "all" ? "style" : blockFilter);
    setBId(null);
    setBType(nextType);
    setBLabel("");
    setBPrompt("");
    setBSwatch("#6B8E78");
    setBOrder(99);
    setBlockDialog(true);
  };

  const openEditBlock = (block: RecipeBlockPreset) => {
    setBId(block.id);
    setBType(
      block.block_type === "color" || block.block_type === "layout" ? block.block_type : "style",
    );
    setBLabel(block.label);
    setBPrompt(block.prompt);
    setBSwatch(block.swatch || "#6B8E78");
    setBOrder(block.sort_order);
    setBlockDialog(true);
  };

  const handleSaveRecipeBlock = async () => {
    try {
      const input: RecipeBlockPresetInput = {
        id: bId,
        block_type: bType,
        label: bLabel,
        prompt: bPrompt,
        swatch: bType === "color" ? bSwatch : null,
        sort_order: bOrder,
      };
      await saveRecipeBlock(input);
      setBlockDialog(false);
      pushToast("success", "视觉积木已保存");
    } catch (err) {
      pushToast("error", `保存视觉积木失败: ${String(err)}`);
    }
  };

  const handleConfirmDeletePreset = async () => {
    if (!pendingDelete) return;
    setDeletingPreset(true);
    try {
      if (pendingDelete.kind === "recipe_block") {
        await deleteRecipeBlock(pendingDelete.id);
      } else {
        await deleteTemplate(pendingDelete.id);
      }
      pushToast("info", `已删除「${pendingDelete.title}」`);
      setPendingDelete(null);
    } catch (err) {
      pushToast("error", `删除失败: ${String(err)}`);
    } finally {
      setDeletingPreset(false);
    }
  };

  const handlePickCustomStorageDir = async () => {
    const selected = await open({
      directory: true,
      multiple: false,
      title: "选择自定义数据存储目录",
    });
    if (typeof selected === "string" && selected) {
      setStorageDialog({ mode: "custom", targetDir: selected, migrate: true });
    }
  };

  const handleOpenResetStorageDialog = () => {
    setStorageDialog({
      mode: "reset",
      targetDir: storageInfo?.default_dir ?? null,
      migrate: Boolean(storageInfo?.is_custom),
    });
  };

  const handleOpenActiveDataDir = async () => {
    try {
      await api.openDataDir();
    } catch (err) {
      pushToast("error", `打开目录失败: ${String(err)}`);
    }
  };

  const handleConfirmStorageSwitch = async () => {
    if (!storageDialog) return;
    try {
      const nextInfo =
        storageDialog.mode === "custom" && storageDialog.targetDir
          ? await setCustomStorageDir(storageDialog.targetDir, storageDialog.migrate)
          : await resetStorageDirToDefault(storageDialog.migrate);

      syncDefaultModels();
      useStudioStore
        .getState()
        .setTargetLang(useSettingsStore.getState().settings.default_prompt_lang || "en");
      await Promise.all([
        useGalleryStore.getState().loadGallery(),
        useSeriesStore.getState().loadSeriesList(),
        usePackStore.getState().loadPacksAndSearch(),
        useInspirationStore.getState().loadInspirations(),
      ]);

      setStorageDialog(null);
      pushToast(
        "success",
        storageDialog.mode === "custom"
          ? `已切换数据目录至：${nextInfo.active_dir}`
          : "已恢复使用系统默认数据目录",
      );
    } catch (err) {
      pushToast("error", `切换存储目录失败: ${String(err)}`);
    }
  };

  const filteredBlocks =
    blockFilter === "all"
      ? recipeBlocks
      : recipeBlocks.filter((b) => b.block_type === blockFilter);

  const BLOCK_TYPE_LABELS: Record<RecipeBlockType, string> = {
    style: "画风",
    color: "配色",
    layout: "构图版式",
  };

  const promptModels = models.filter((m) => m.role === "prompt_llm");
  const imageModels = models.filter((m) => m.role === "image_gen");

  return (
    <div className="h-full overflow-hidden">
      <Tabs defaultValue="providers" orientation="vertical" className="flex h-full overflow-hidden">
        {/* Left Vertical Navigation Column */}
        <aside className="flex w-56 shrink-0 flex-col border-r border-[var(--border-subtle)] bg-[var(--bg-surface)]">
          <div className="border-b border-[var(--border-subtle)] px-4 py-3.5">
            <h1 className="text-sm font-semibold">工作台设置</h1>
            <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">渠道、模型与创作配方</p>
          </div>

          <TabsList className="flex h-auto flex-col items-stretch gap-1 rounded-none border-0 bg-transparent p-2.5">
            {[
              { value: "providers", label: "API 渠道与模型" },
              { value: "defaults", label: "默认绑定与存储" },
              { value: "templates", label: "Prompt 润色模板" },
              { value: "recipe_blocks", label: "画风 / 配色 / 版式" },
            ].map((tab) => (
              <TabsTrigger
                key={tab.value}
                value={tab.value}
                className="flex w-full items-center justify-between rounded-lg border border-transparent px-3 py-2 text-left text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] data-[state=active]:border-[var(--border-strong)] data-[state=active]:bg-[var(--bg-elevated)] data-[state=active]:text-[var(--text-primary)] data-[state=active]:shadow-none"
              >
                {tab.label}
              </TabsTrigger>
            ))}
          </TabsList>
        </aside>

        {/* Right Scrollable Settings Content */}
        <div className="min-w-0 flex-1 overflow-y-auto overflow-x-hidden p-6">
          <div className="mx-auto max-w-4xl">
            {/* Tab 1: Providers & Models */}
            <TabsContent value="providers" className="space-y-4 outline-none">
              <div>
                <h2 className="text-sm font-semibold">API 渠道与模型</h2>
                <p className="mt-1 text-xs text-[var(--text-secondary)]">
                  配置 OpenAI 或任意 OpenAI 兼容网关（OpenAI / OneAPI / OpenRouter / 硅基流动 / 本地自定义网关等），并将「Prompt 完善模型」与「生图模型」解耦绑定。
                </p>
              </div>
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
              <div>
                <div className="text-xs font-medium">快速添加预设渠道</div>
                <div className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                  一键预填 Base URL 与常用模型模板
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                {PROVIDER_PRESETS.map((preset) => (
                  <Button
                    key={preset.id}
                    size="sm"
                    variant={preset.id === "openai" ? "primary" : "secondary"}
                    onClick={() => openNewProvider(preset.id)}
                  >
                    <Plus className="h-3 w-3" />
                    {preset.name}
                  </Button>
                ))}
              </div>
            </div>

            {providers.length === 0 ? (
              <div className="rounded-lg border border-dashed border-[var(--border-subtle)] p-10 text-center text-xs text-[var(--text-muted)]">
                暂无 API 渠道，请点击上方按钮添加 OpenAI 或任意 OpenAI 兼容网关接口。
              </div>
            ) : (
              <div className="space-y-3">
                {providers.map((p) => {
                  const pModels = models.filter((m) => m.provider_id === p.id);
                  return (
                    <div
                      key={p.id}
                      className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="text-sm font-semibold">{p.name}</span>
                            <Badge>{p.preset_type}</Badge>
                            {p.has_api_key && (
                              <Badge variant="success">Key: {p.api_key_masked}</Badge>
                            )}
                          </div>
                          <div className="mt-1 font-mono text-[11px] text-[var(--text-muted)]">
                            {p.base_url}
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <Button size="sm" onClick={() => void handleTestProvider(p.id)}>
                            <Zap className="h-3.5 w-3.5" />
                            测试连接
                          </Button>
                          <Button size="sm" onClick={() => void handleOpenFetchModels(p)}>
                            <RefreshCw className="h-3.5 w-3.5" />
                            拉取模型
                          </Button>
                          <Button
                            size="sm"
                            onClick={() => {
                              setMProviderId(p.id);
                              setMModelId("");
                              setMDisplayName("");
                              setMRole("image_gen");
                              setMProtocol("images_api");
                              setMEditTransport("multipart");
                              setModelDialog(true);
                            }}
                          >
                            <Plus className="h-3.5 w-3.5" />
                            手动添模型
                          </Button>
                          <Button size="sm" variant="ghost" onClick={() => openEditProvider(p)}>
                            编辑
                          </Button>
                          <Button
                            size="sm"
                            variant="danger"
                            onClick={() => void deleteProvider(p.id)}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </div>

                      {/* Models under this provider */}
                      {pModels.length > 0 && (
                        <div className="mt-3 grid grid-cols-1 gap-2 border-t border-[var(--border-subtle)] pt-3 md:grid-cols-2">
                          {pModels.map((m) => (
                            <div
                              key={m.id}
                              className="flex items-center justify-between rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-xs"
                            >
                              <div className="min-w-0">
                                <div className="truncate font-medium">{m.display_name}</div>
                                <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[10px] text-[var(--text-muted)]">
                                  <span>{m.role === "prompt_llm" ? "Prompt 文本" : "生图模型"}</span>
                                  {m.role === "image_gen" && <span>· {m.image_protocol}</span>}
                                  {m.supports_vision && <span>· Vision</span>}
                                  {m.supports_edit && <span>· 改图({m.edit_transport})</span>}
                                </div>
                              </div>
                              <Button
                                size="icon"
                                variant="ghost"
                                className="h-7 w-7 text-[var(--status-danger)]"
                                onClick={() => void deleteModel(m.id)}
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </Button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </TabsContent>

          {/* Tab 2: Default Bindings & Storage */}
          <TabsContent value="defaults" className="space-y-4">
            <div className="grid grid-cols-1 gap-4 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 md:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-xs font-medium">默认 Prompt 完善模型</label>
                <Select
                  value={settings.default_prompt_model_id ?? "__none"}
                  onValueChange={(v) =>
                    void updateSettings({ default_prompt_model_id: v === "__none" ? null : v })
                  }
                >
                  <SelectTrigger>
                    <SelectValue placeholder="未绑定" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__none">未绑定</SelectItem>
                    {promptModels.map((m) => (
                      <SelectItem key={m.id} value={m.id}>
                        {m.display_name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium">默认生图模型</label>
                <Select
                  value={settings.default_image_model_id ?? "__none"}
                  onValueChange={(v) =>
                    void updateSettings({ default_image_model_id: v === "__none" ? null : v })
                  }
                >
                  <SelectTrigger>
                    <SelectValue placeholder="未绑定" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__none">未绑定</SelectItem>
                    {imageModels.map((m) => (
                      <SelectItem key={m.id} value={m.id}>
                        {m.display_name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium">默认 Prompt 语言</label>
                <Select
                  value={settings.default_prompt_lang || "en"}
                  onValueChange={(v) => {
                    const lang = v as TargetLang;
                    void updateSettings({ default_prompt_lang: lang });
                    useStudioStore.getState().setTargetLang(lang);
                  }}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="zh">输出中文</SelectItem>
                    <SelectItem value="bilingual">中英混合</SelectItem>
                    <SelectItem value="en">输出英文</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium">默认并发数（套图批处理）</label>
                <Select
                  value={String(settings.default_concurrency || 2)}
                  onValueChange={(v) => void updateSettings({ default_concurrency: Number(v) })}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="1">1 路串行</SelectItem>
                    <SelectItem value="2">2 路并发</SelectItem>
                    <SelectItem value="3">3 路并发</SelectItem>
                    <SelectItem value="4">4 路并发</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium">界面字号</label>
                <Select
                  value={settings.ui_font_size || "standard"}
                  onValueChange={(v) => void updateSettings({ ui_font_size: v as UiFontSize })}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="compact">紧凑（正文 12px）</SelectItem>
                    <SelectItem value="standard">标准（正文 13px · 推荐）</SelectItem>
                    <SelectItem value="comfortable">舒适大字（正文 14px）</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium">主题外观</label>
                <Select
                  value={settings.theme || "dark"}
                  onValueChange={(v) =>
                    void updateSettings({ theme: v as "dark" | "light" })
                  }
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="dark">深色模式</SelectItem>
                    <SelectItem value="light">浅色模式</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="flex items-center justify-between rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3">
                <div>
                  <div className="text-xs font-medium">默认开启主体守卫 (identityGuard)</div>
                  <div className="text-[11px] text-[var(--text-muted)]">
                    多参考图时自动注入角色防串扰约束
                  </div>
                </div>
                <Switch
                  checked={settings.identity_guard_default}
                  onCheckedChange={(v) => void updateSettings({ identity_guard_default: v })}
                />
              </div>

              <div className="flex items-center justify-between rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3">
                <div>
                  <div className="text-xs font-medium">外挂素材包 SFW 安全过滤</div>
                  <div className="text-[11px] text-[var(--text-muted)]">
                    默认隐藏标记为 NSFW 的参考图条目
                  </div>
                </div>
                <Switch
                  checked={settings.sfw_only}
                  onCheckedChange={(v) => void updateSettings({ sfw_only: v })}
                />
              </div>
            </div>

            <div className="space-y-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2 font-medium">
                    <span>本地数据目录（SQLite + 成品原图 + 参考图 + 缓存 + 密钥）</span>
                    {storageInfo?.fallback_to_default ? (
                      <Badge variant="warning">已回退到默认目录</Badge>
                    ) : storageInfo?.is_custom ? (
                      <Badge variant="success">自定义目录</Badge>
                    ) : (
                      <Badge>系统默认</Badge>
                    )}
                  </div>
                  <div className="mt-1 text-[11px] text-[var(--text-muted)]">
                    支持将全部本地数据迁移到外接盘或同步目录；若启动时自定义目录丢失或不可写，将自动回退到系统默认目录。
                  </div>
                </div>
              </div>

              {storageInfo?.fallback_to_default && (
                <div className="flex items-start gap-2 rounded-md border border-[var(--status-warning)]/40 bg-[var(--status-warning)]/10 p-3 text-[11px] text-[var(--text-primary)]">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--status-warning)]" />
                  <div className="space-y-1">
                    <div className="font-medium">
                      {storageInfo.fallback_reason ||
                        "自定义存储目录不可用，已自动回退到默认目录"}
                    </div>
                    {storageInfo.configured_custom_dir && (
                      <div className="font-mono text-[10px] text-[var(--text-secondary)]">
                        原配置路径：{storageInfo.configured_custom_dir}
                      </div>
                    )}
                    <div className="text-[var(--text-muted)]">
                      保留原配置不变：重新连接原磁盘并重启可恢复；也可点击「恢复默认目录」解除自定义绑定。
                    </div>
                  </div>
                </div>
              )}

              <div>
                <div className="mb-1 text-[11px] text-[var(--text-muted)]">当前生效目录</div>
                <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 font-mono text-[11px] text-[var(--text-secondary)]">
                  {storageInfo?.active_dir || dataDirPath || "-"}
                </div>
              </div>

              {storageInfo && storageInfo.active_dir !== storageInfo.default_dir && (
                <div>
                  <div className="mb-1 text-[11px] text-[var(--text-muted)]">系统默认回退目录</div>
                  <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 font-mono text-[11px] text-[var(--text-muted)]">
                    {storageInfo.default_dir}
                  </div>
                </div>
              )}

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={switchingStorage}
                  onClick={() => void handleOpenActiveDataDir()}
                >
                  <FolderOpen className="mr-1 h-3.5 w-3.5" />
                  打开目录
                </Button>
                <Button
                  size="sm"
                  variant="primary"
                  disabled={switchingStorage}
                  onClick={() => void handlePickCustomStorageDir()}
                >
                  <FolderInput className="mr-1 h-3.5 w-3.5" />
                  更改存储目录...
                </Button>
                {(storageInfo?.is_custom || storageInfo?.fallback_to_default) && (
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={switchingStorage}
                    onClick={handleOpenResetStorageDialog}
                  >
                    <RotateCcw className="mr-1 h-3.5 w-3.5" />
                    恢复默认目录
                  </Button>
                )}
              </div>
            </div>
          </TabsContent>

          {/* Tab 3: Prompt Templates */}
          <TabsContent value="templates" className="space-y-3">
            <div className="flex justify-end">
              <Button
                size="sm"
                variant="primary"
                onClick={() => {
                  setTId(null);
                  setTName("");
                  setTDesc("");
                  setTPrompt("");
                  setTLang(settings.default_prompt_lang || "en");
                  setTplDialog(true);
                }}
              >
                <Plus className="h-3.5 w-3.5" />
                新建润色模板
              </Button>
            </div>

            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {templates.map((t) => (
                <div
                  key={t.id}
                  className="flex flex-col justify-between rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold">{t.name}</span>
                      <div className="flex items-center gap-1.5">
                        <Badge>{t.target_lang}</Badge>
                        {t.is_builtin && <Badge>内置</Badge>}
                      </div>
                    </div>
                    <p className="mt-1 text-[11px] text-[var(--text-secondary)]">{t.description}</p>
                    <p className="mt-2 line-clamp-3 rounded bg-[var(--bg-elevated)] p-2 font-mono text-[10px] text-[var(--text-muted)]">
                      {t.system_prompt}
                    </p>
                  </div>

                  <div className="mt-3 flex justify-end gap-2">
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        setTId(t.id);
                        setTName(t.name);
                        setTDesc(t.description);
                        setTPrompt(t.system_prompt);
                        setTLang(t.target_lang);
                        setTplDialog(true);
                      }}
                    >
                      编辑
                    </Button>
                    {!t.is_builtin && (
                      <Button
                        size="sm"
                        variant="danger"
                        onClick={() =>
                          setPendingDelete({
                            kind: "template",
                            id: t.id,
                            title: t.name,
                            subtitle: t.description || "自定义 Prompt 润色模板",
                          })
                        }
                      >
                        删除
                      </Button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </TabsContent>

          {/* Tab 4: Visual Recipe Blocks (Style / Color / Layout) */}
          <TabsContent value="recipe_blocks" className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-0.5 text-xs">
                {(
                  [
                    { id: "all", label: `全部 (${recipeBlocks.length})` },
                    {
                      id: "style",
                      label: `画风 (${recipeBlocks.filter((b) => b.block_type === "style").length})`,
                    },
                    {
                      id: "color",
                      label: `配色 (${recipeBlocks.filter((b) => b.block_type === "color").length})`,
                    },
                    {
                      id: "layout",
                      label: `构图版式 (${recipeBlocks.filter((b) => b.block_type === "layout").length})`,
                    },
                  ] as Array<{ id: "all" | RecipeBlockType; label: string }>
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setBlockFilter(tab.id)}
                    className={`rounded px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                      blockFilter === tab.id
                        ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs"
                        : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <Button size="sm" variant="primary" onClick={() => openNewBlock()}>
                <Plus className="h-3.5 w-3.5" />
                新建视觉积木
              </Button>
            </div>

            {filteredBlocks.length === 0 ? (
              <div className="rounded-lg border border-dashed border-[var(--border-subtle)] p-10 text-center text-xs text-[var(--text-muted)]">
                当前分类暂无视觉积木，点击右上角「新建视觉积木」添加自定义选项。
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {filteredBlocks.map((b) => (
                  <div
                    key={b.id}
                    className="flex flex-col justify-between rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-2">
                          {b.block_type === "color" && b.swatch && (
                            <span
                              className="h-4 w-4 shrink-0 rounded border border-[var(--border-strong)]"
                              style={{ backgroundColor: b.swatch }}
                              title={b.swatch}
                            />
                          )}
                          <span className="truncate text-xs font-semibold">{b.label}</span>
                        </div>
                        <div className="flex shrink-0 items-center gap-1.5">
                          <Badge>
                            {BLOCK_TYPE_LABELS[b.block_type as RecipeBlockType] || b.block_type}
                          </Badge>
                          {b.is_builtin && <Badge>内置</Badge>}
                        </div>
                      </div>
                      <p className="mt-2 line-clamp-3 rounded bg-[var(--bg-elevated)] p-2 font-mono text-[10px] text-[var(--text-muted)]">
                        {b.prompt}
                      </p>
                    </div>

                    <div className="mt-3 flex justify-end gap-2">
                      <Button size="sm" variant="ghost" onClick={() => openEditBlock(b)}>
                        编辑
                      </Button>
                      {!b.is_builtin && (
                        <Button
                          size="sm"
                          variant="danger"
                          onClick={() =>
                            setPendingDelete({
                              kind: "recipe_block",
                              id: b.id,
                              title: b.label,
                              subtitle: `${BLOCK_TYPE_LABELS[b.block_type as RecipeBlockType] || b.block_type} · ${b.prompt}`,
                            })
                          }
                        >
                          删除
                        </Button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </TabsContent>
          </div>
        </div>
      </Tabs>

      {/* Provider Dialog */}
      <Dialog open={providerDialog} onOpenChange={setProviderDialog}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{pId ? "编辑 API 渠道" : "添加 API 渠道"}</DialogTitle>
            <DialogDescription>
              API Key 将使用系统密钥链安全存储，不以明文存入数据库。
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 text-xs">
            <div>
              <label className="mb-1 block text-[var(--text-secondary)]">渠道名称</label>
              <input
                value={pName}
                onChange={(e) => setPName(e.target.value)}
                className="h-8 w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5"
              />
            </div>
            <div>
              <label className="mb-1 block text-[var(--text-secondary)]">Base URL</label>
              <input
                value={pUrl}
                onChange={(e) => setPUrl(e.target.value)}
                placeholder="http://127.0.0.1:8080/v1"
                className="h-8 w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 font-mono"
              />
            </div>
            <div>
              <label className="mb-1 block text-[var(--text-secondary)]">
                API Key {pId && "（留空保持原有密钥不变）"}
              </label>
              <input
                type="password"
                value={pKey}
                onChange={(e) => setPKey(e.target.value)}
                placeholder="sk-..."
                className="h-8 w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 font-mono"
              />
            </div>
            <div>
              <label className="mb-1 block text-[var(--text-secondary)]">额外请求头 (JSON)</label>
              <input
                value={pHeaders}
                onChange={(e) => setPHeaders(e.target.value)}
                className="h-8 w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 font-mono"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="ghost" onClick={() => setProviderDialog(false)}>
                取消
              </Button>
              <Button variant="primary" onClick={() => void handleSaveProvider()}>
                保存渠道
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Fetch Models Modal */}
      <Dialog
        open={Boolean(fetchModalProvider)}
        onOpenChange={(o) => {
          if (!o) setFetchModalProvider(null);
        }}
      >
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>从 {fetchModalProvider?.name} 导入模型</DialogTitle>
            <DialogDescription>
              点击右侧按钮将模型导入为「Prompt 完善模型」或「生图模型」。
            </DialogDescription>
          </DialogHeader>
          {fetchingRemote ? (
            <div className="py-10 text-center text-xs text-[var(--text-muted)]">正在拉取 /v1/models ...</div>
          ) : remoteModels.length === 0 ? (
            <div className="py-10 text-center text-xs text-[var(--text-muted)]">
              未获取到模型列表，可使用「手动添模型」直接录入。
            </div>
          ) : (
            <div className="max-h-96 space-y-1.5 overflow-y-auto pr-1">
              {remoteModels.map((rm) => {
                const exists = models.some(
                  (m) => m.provider_id === fetchModalProvider?.id && m.model_id === rm.id,
                );
                return (
                  <div
                    key={rm.id}
                    className="flex items-center justify-between gap-2 rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-xs"
                  >
                    <span className="truncate font-mono">{rm.id}</span>
                    {exists ? (
                      <Badge variant="success">
                        <CheckCircle2 className="h-3 w-3" />
                        已导入
                      </Badge>
                    ) : (
                      <div className="flex shrink-0 gap-1.5">
                        <Button
                          size="sm"
                          onClick={() =>
                            fetchModalProvider &&
                            void handleQuickImportModel(fetchModalProvider.id, rm.id, "prompt_llm")
                          }
                        >
                          设为文本模型
                        </Button>
                        <Button
                          size="sm"
                          variant="primary"
                          onClick={() =>
                            fetchModalProvider &&
                            void handleQuickImportModel(fetchModalProvider.id, rm.id, "image_gen")
                          }
                        >
                          设为生图模型
                        </Button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Manual Model Dialog */}
      <Dialog open={modelDialog} onOpenChange={setModelDialog}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>手动添加模型</DialogTitle>
            <DialogDescription>可精确指定协议模式与参考图传输方式。</DialogDescription>
          </DialogHeader>
          <div className="space-y-3 text-xs">
            <div>
              <label className="mb-1 block text-[var(--text-secondary)]">模型 ID (请求字段)</label>
              <input
                value={mModelId}
                onChange={(e) => setMModelId(e.target.value)}
                placeholder="如 gpt-image-2.6-sunburst 或 gpt-4o"
                className="h-8 w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 font-mono"
              />
            </div>
            <div>
              <label className="mb-1 block text-[var(--text-secondary)]">显示名称</label>
              <input
                value={mDisplayName}
                onChange={(e) => setMDisplayName(e.target.value)}
                placeholder="可选，默认同模型 ID"
                className="h-8 w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-[var(--text-secondary)]">模型用途</label>
                <Select value={mRole} onValueChange={(v) => setMRole(v as ModelRole)}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="image_gen">生图模型</SelectItem>
                    <SelectItem value="prompt_llm">Prompt 完善模型</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              {mRole === "image_gen" && (
                <div>
                  <label className="mb-1 block text-[var(--text-secondary)]">生图协议</label>
                  <Select
                    value={mProtocol}
                    onValueChange={(v) => setMProtocol(v as ImageProtocol)}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="images_api">标准 Images API</SelectItem>
                      <SelectItem value="chat_completions">Chat 生图模式</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              )}
            </div>

            {mRole === "prompt_llm" ? (
              <div className="flex items-center justify-between rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-2.5">
                <span>支持 Vision 看图反推 Prompt</span>
                <Switch checked={mVision} onCheckedChange={setMVision} />
              </div>
            ) : (
              <div className="space-y-2.5">
                <div className="flex items-center justify-between rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-2.5">
                  <span>支持参考图编辑 / 图生图</span>
                  <Switch checked={mEdit} onCheckedChange={setMEdit} />
                </div>
                {mEdit && (
                  <div>
                    <label className="mb-1 block text-[var(--text-secondary)]">参考图传输模式</label>
                    <Select
                      value={mEditTransport}
                      onValueChange={(v) => setMEditTransport(v as EditTransport)}
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="multipart">标准 Multipart (/images/edits)</SelectItem>
                        <SelectItem value="json_refs">JSON reference_images (兼容网关扩展)</SelectItem>
                        <SelectItem value="chat_multimodal">Chat 多模态消息</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                )}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <Button variant="ghost" onClick={() => setModelDialog(false)}>
                取消
              </Button>
              <Button variant="primary" onClick={() => void handleSaveManualModel()}>
                添加模型
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Template Dialog */}
      <Dialog open={tplDialog} onOpenChange={setTplDialog}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{tId ? "编辑润色模板" : "新建润色模板"}</DialogTitle>
          </DialogHeader>
          <div className="space-y-3 text-xs">
            <div>
              <label className="mb-1 block text-[var(--text-secondary)]">模板名称</label>
              <input
                value={tName}
                onChange={(e) => setTName(e.target.value)}
                className="h-8 w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5"
              />
            </div>
            <div>
              <label className="mb-1 block text-[var(--text-secondary)]">简介</label>
              <input
                value={tDesc}
                onChange={(e) => setTDesc(e.target.value)}
                className="h-8 w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5"
              />
            </div>
            <div>
              <label className="mb-1 block text-[var(--text-secondary)]">默认输出语言</label>
              <Select value={tLang} onValueChange={(v) => setTLang(v as TargetLang)}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="en">英文</SelectItem>
                  <SelectItem value="bilingual">中英混合</SelectItem>
                  <SelectItem value="zh">中文</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div>
              <label className="mb-1 block text-[var(--text-secondary)]">System Prompt 指令</label>
              <textarea
                rows={6}
                value={tPrompt}
                onChange={(e) => setTPrompt(e.target.value)}
                className="w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-2.5 font-mono text-[11px]"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="ghost" onClick={() => setTplDialog(false)}>
                取消
              </Button>
              <Button variant="primary" onClick={() => void handleSaveTemplate()}>
                保存模板
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Recipe Block Preset Dialog */}
      <Dialog open={blockDialog} onOpenChange={setBlockDialog}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{bId ? "编辑视觉积木" : "新建视觉积木"}</DialogTitle>
            <DialogDescription>
              保存后会同步显示在「创作台」与「套图」的对应下拉选项中。
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 text-xs">
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="mb-1 block text-[var(--text-secondary)]">积木分类</label>
                <Select value={bType} onValueChange={(v) => setBType(v as RecipeBlockType)}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="style">画风</SelectItem>
                    <SelectItem value="color">配色</SelectItem>
                    <SelectItem value="layout">构图版式</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div>
                <label className="mb-1 block text-[var(--text-secondary)]">显示名称</label>
                <input
                  value={bLabel}
                  onChange={(e) => setBLabel(e.target.value)}
                  placeholder="例如：胶片纪实摄影"
                  className="h-8 w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5"
                />
              </div>
            </div>

            {bType === "color" && (
              <div>
                <label className="mb-1 block text-[var(--text-secondary)]">代表色标（可选）</label>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    value={/^#[0-9a-fA-F]{6}$/.test(bSwatch) ? bSwatch : "#6B8E78"}
                    onChange={(e) => setBSwatch(e.target.value)}
                    className="h-8 w-10 cursor-pointer rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-0.5"
                  />
                  <input
                    value={bSwatch}
                    onChange={(e) => setBSwatch(e.target.value)}
                    placeholder="#6B8E78"
                    className="h-8 flex-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 font-mono"
                  />
                </div>
              </div>
            )}

            <div>
              <label className="mb-1 block text-[var(--text-secondary)]">
                视觉描述词（融入 Prompt 润色与生图）
              </label>
              <textarea
                rows={4}
                value={bPrompt}
                onChange={(e) => setBPrompt(e.target.value)}
                placeholder="例如：35mm analog film photography, Kodak Portra color tones, natural window light..."
                className="w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-2.5 font-mono text-[11px]"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button variant="ghost" onClick={() => setBlockDialog(false)}>
                取消
              </Button>
              <Button variant="primary" onClick={() => void handleSaveRecipeBlock()}>
                保存积木
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Secondary Confirmation Dialog for Deleting Custom Preset / Template */}
      <Dialog
        open={Boolean(pendingDelete)}
        onOpenChange={(open) => {
          if (!open && !deletingPreset) setPendingDelete(null);
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>
              {pendingDelete?.kind === "template" ? "确认删除润色模板" : "确认删除视觉积木"}
            </DialogTitle>
            <DialogDescription>
              删除后将从可选列表中移除，此操作无法撤销。
            </DialogDescription>
          </DialogHeader>

          {pendingDelete && (
            <div className="space-y-4">
              <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3 text-xs">
                <div className="font-medium text-[var(--text-primary)]">{pendingDelete.title}</div>
                <div className="mt-1 line-clamp-2 text-[11px] text-[var(--text-muted)]">
                  {pendingDelete.subtitle}
                </div>
              </div>

              <div className="flex justify-end gap-2">
                <Button
                  variant="secondary"
                  disabled={deletingPreset}
                  onClick={() => setPendingDelete(null)}
                >
                  取消
                </Button>
                <Button
                  variant="danger"
                  disabled={deletingPreset}
                  onClick={() => void handleConfirmDeletePreset()}
                >
                  {deletingPreset ? "删除中..." : "确认删除"}
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Storage Directory Switch / Reset Confirmation Dialog */}
      <Dialog
        open={Boolean(storageDialog)}
        onOpenChange={(open) => {
          if (!open && !switchingStorage) setStorageDialog(null);
        }}
      >
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>
              {storageDialog?.mode === "custom" ? "切换自定义存储目录" : "恢复默认数据目录"}
            </DialogTitle>
            <DialogDescription>
              {storageDialog?.mode === "custom"
                ? "切换后立即生效，无需重启应用。可选择保留源目录副本进行非破坏性迁移。"
                : storageInfo?.fallback_to_default
                  ? "当前已回退在默认目录运行，确认后将移除失效的自定义目录配置。"
                  : "切回系统默认目录后立即生效，原自定义目录中的文件不会被删除。"}
            </DialogDescription>
          </DialogHeader>

          {storageDialog && (
            <div className="space-y-4 text-xs">
              <div className="space-y-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3">
                <div className="text-[11px] text-[var(--text-muted)]">目标目录</div>
                <div className="break-all font-mono text-[11px] text-[var(--text-primary)]">
                  {storageDialog.targetDir || "-"}
                </div>
              </div>

              {(storageDialog.mode === "custom" || storageInfo?.is_custom) && (
                <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3">
                  <input
                    type="checkbox"
                    checked={storageDialog.migrate}
                    onChange={(e) =>
                      setStorageDialog((prev) =>
                        prev ? { ...prev, migrate: e.target.checked } : prev,
                      )
                    }
                    className="mt-0.5 h-3.5 w-3.5 accent-[var(--cta-bg)]"
                  />
                  <div className="space-y-0.5">
                    <div className="font-medium text-[var(--text-primary)]">
                      复制迁移当前数据（非破坏性，保留原目录副本）
                    </div>
                    <div className="text-[11px] text-[var(--text-muted)]">
                      若目标目录已有旧数据，将先自动备份到目标目录的 backups/ 文件夹后再迁移；若希望直接加载目标目录原有数据，请取消勾选。
                    </div>
                  </div>
                </label>
              )}

              <div className="flex justify-end gap-2">
                <Button
                  variant="secondary"
                  disabled={switchingStorage}
                  onClick={() => setStorageDialog(null)}
                >
                  取消
                </Button>
                <Button
                  variant="primary"
                  disabled={switchingStorage}
                  onClick={() => void handleConfirmStorageSwitch()}
                >
                  {switchingStorage ? "正在迁移并切换..." : "确认切换"}
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
