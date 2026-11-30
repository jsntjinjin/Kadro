import { useEffect } from "react";
import { api } from "@/lib/tauri-api";
import { useGalleryStore } from "@/stores/galleryStore";
import { useSettingsStore } from "@/stores/settingsStore";
import { useStudioStore } from "@/stores/studioStore";
import { GalleryView } from "@/components/gallery/GalleryView";
import { InspirationsView } from "@/components/inspirations/InspirationsView";
import { AppShell } from "@/components/layout/AppShell";
import { PacksView } from "@/components/packs/PacksView";
import { SeriesView } from "@/components/series/SeriesView";
import { SettingsView } from "@/components/settings/SettingsView";
import { StudioView } from "@/components/studio/StudioView";
import { TooltipProvider } from "@/components/ui/Primitives";
import { useSeriesStore } from "@/stores/seriesStore";

export function App() {
  const { activeTab, initialized, bootstrap, pushToast } = useSettingsStore();
  const { syncDefaultModels, handleStreamEvent, refreshJobs } = useStudioStore();
  const { loadGallery } = useGalleryStore();

  useEffect(() => {
    if (initialized) return;
    void (async () => {
      await bootstrap();
      syncDefaultModels();
      await refreshJobs();
      const info = useSettingsStore.getState().storageInfo;
      if (info?.fallback_to_default) {
        pushToast(
          "error",
          info.fallback_reason || "自定义存储目录不可用，已自动回退到默认数据目录",
        );
      }
    })();
  }, [initialized]);

  useEffect(() => {
    let disposed = false;
    let unlistenStream: (() => void) | undefined;
    let unlistenJob: (() => void) | undefined;
    let unlistenSeriesPage: (() => void) | undefined;

    void api
      .onPromptStream((ev) => {
        handleStreamEvent(ev.stream_id, ev.full_text, ev.done, ev.error);
      })
      .then((fn) => {
        if (disposed) {
          fn();
        } else {
          unlistenStream = fn;
        }
      });

    void api
      .onJobUpdated((ev) => {
        void refreshJobs();
        if (ev.kind === "image_generation") {
          if (ev.status === "succeeded") {
            pushToast("success", "图片生成完成，已保存至本地作品库");
            void loadGallery();
          } else if (ev.status === "failed") {
            pushToast("error", `生图失败: ${ev.error || "未知错误"}`);
            void loadGallery();
          } else if (ev.status === "cancelled") {
            pushToast("info", "生图任务已取消");
            void loadGallery();
          }
        } else if (ev.kind === "series_batch") {
          if (ev.status !== "running") {
            useSeriesStore.getState().setBatchJobFinished(ev.job_id);
            if (ev.status === "succeeded") {
              pushToast("success", "套图批量生成已完成");
              void loadGallery();
            } else if (ev.status === "failed") {
              pushToast("error", `套图批量生成异常: ${ev.error || "未知错误"}`);
            } else if (ev.status === "cancelled") {
              pushToast("info", "套图批量生成已取消");
            }
          }
        }
      })
      .then((fn) => {
        if (disposed) {
          fn();
        } else {
          unlistenJob = fn;
        }
      });

    void api
      .onSeriesPageUpdated((ev) => {
        useSeriesStore.getState().handlePageEvent(ev);
        if (ev.status === "succeeded") {
          void loadGallery();
        }
      })
      .then((fn) => {
        if (disposed) {
          fn();
        } else {
          unlistenSeriesPage = fn;
        }
      });

    return () => {
      disposed = true;
      unlistenStream?.();
      unlistenJob?.();
      unlistenSeriesPage?.();
    };
  }, [handleStreamEvent, refreshJobs, loadGallery, pushToast]);

  return (
    <TooltipProvider delayDuration={250}>
      <AppShell>
        {activeTab === "studio" && <StudioView />}
        {activeTab === "series" && <SeriesView />}
        {activeTab === "gallery" && <GalleryView />}
        {activeTab === "inspirations" && <InspirationsView />}
        {activeTab === "packs" && <PacksView />}
        {activeTab === "settings" && <SettingsView />}
      </AppShell>
    </TooltipProvider>
  );
}

export default App;
