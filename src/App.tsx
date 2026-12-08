import { useEffect, useRef, useState } from "react";
import { t, useI18n } from "@/i18n";
import { formatAppError } from "@/i18n/errorTranslator";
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

interface QuitPromptState {
  seq: number;
  timeoutMs: number;
  activeJobs: number;
}

export function App() {
  const { activeTab, initialized, bootstrap, pushToast } = useSettingsStore();
  const { syncDefaultModels, handleStreamEvent, refreshJobs } = useStudioStore();
  const { loadGallery } = useGalleryStore();
  const { t: translate } = useI18n();
  const [quitPrompt, setQuitPrompt] = useState<QuitPromptState | null>(null);
  const quitTimerRef = useRef<number | null>(null);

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
          info.fallback_reason
            ? formatAppError(info.fallback_reason)
            : t("toast.storageFallbackDefault"),
        );
      }
    })();
  }, [initialized]);

  useEffect(() => {
    let disposed = false;
    let unlistenStream: (() => void) | undefined;
    let unlistenJob: (() => void) | undefined;
    let unlistenSeriesPage: (() => void) | undefined;
    let unlistenQuitPrompt: (() => void) | undefined;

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
            pushToast("success", t("toast.imageGenSucceeded"));
            void loadGallery();
          } else if (ev.status === "failed") {
            pushToast(
              "error",
              t("toast.imageGenFailed", {
                error: ev.error ? formatAppError(ev.error) : t("toast.unknownError"),
              }),
            );
            void loadGallery();
          } else if (ev.status === "cancelled") {
            pushToast("info", t("toast.imageGenCancelled"));
            void loadGallery();
          }
        } else if (ev.kind === "series_batch") {
          if (ev.status !== "running") {
            useSeriesStore.getState().setBatchJobFinished(ev.job_id);
            if (ev.status === "succeeded") {
              pushToast("success", t("toast.seriesBatchSucceeded"));
              void loadGallery();
            } else if (ev.status === "failed") {
              pushToast(
                "error",
                t("toast.seriesBatchFailed", {
                  error: ev.error ? formatAppError(ev.error) : t("toast.unknownError"),
                }),
              );
            } else if (ev.status === "cancelled") {
              pushToast("info", t("toast.seriesBatchCancelled"));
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

    void api
      .onQuitConfirmPrompt((ev) => {
        const timeoutMs = ev.timeout_ms > 0 ? ev.timeout_ms : 2000;
        if (quitTimerRef.current !== null) {
          window.clearTimeout(quitTimerRef.current);
        }
        setQuitPrompt((prev) => ({
          seq: (prev?.seq ?? 0) + 1,
          timeoutMs,
          activeJobs: ev.active_jobs ?? 0,
        }));
        quitTimerRef.current = window.setTimeout(() => {
          setQuitPrompt(null);
          quitTimerRef.current = null;
        }, timeoutMs);
      })
      .then((fn) => {
        if (disposed) {
          fn();
        } else {
          unlistenQuitPrompt = fn;
        }
      });

    return () => {
      disposed = true;
      unlistenStream?.();
      unlistenJob?.();
      unlistenSeriesPage?.();
      unlistenQuitPrompt?.();
      if (quitTimerRef.current !== null) {
        window.clearTimeout(quitTimerRef.current);
        quitTimerRef.current = null;
      }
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

      {quitPrompt && (
        <div
          role="status"
          aria-live="assertive"
          className="fixed left-1/2 top-5 z-[200] -translate-x-1/2 overflow-hidden rounded-2xl border border-white/15 bg-[#191714]/92 text-[#f5f1eb] shadow-[0_20px_50px_-12px_rgba(0,0,0,0.8)] backdrop-blur-xl"
        >
          <div className="flex items-center gap-3 px-4 py-2.5 text-xs">
            <kbd className="rounded-md border border-[var(--accent-border)] bg-[var(--accent-soft)] px-2 py-0.5 font-sans text-[11px] font-semibold tracking-wide text-[var(--accent)]">
              ⌘Q
            </kbd>
            <div className="space-y-0.5">
              <div className="font-medium">{translate("quit.pressAgain")}</div>
              {quitPrompt.activeJobs > 0 && (
                <div className="text-[11px] text-amber-300">
                  {translate("quit.activeJobsWarning", { count: quitPrompt.activeJobs })}
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={() => void api.confirmQuitApp()}
              className="ml-1 rounded-lg border border-white/15 bg-white/10 px-2.5 py-1 text-[11px] font-medium text-white/90 transition-colors hover:bg-white/20 cursor-pointer"
            >
              {translate("quit.quitNow")}
            </button>
          </div>
          <div className="h-0.5 w-full bg-white/10">
            <div
              key={quitPrompt.seq}
              className="h-full origin-left bg-[var(--accent)]"
              style={{
                animation: `quit-countdown ${quitPrompt.timeoutMs}ms linear forwards`,
              }}
            />
          </div>
        </div>
      )}
    </TooltipProvider>
  );
}

export default App;
