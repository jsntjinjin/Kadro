import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { t, useI18n } from "@/i18n";
import { formatAppError } from "@/i18n/errorTranslator";
import { api } from "@/lib/tauri-api";
import { useGalleryStore } from "@/stores/galleryStore";
import { useSettingsStore } from "@/stores/settingsStore";
import { useStudioStore } from "@/stores/studioStore";
import { AppShell } from "@/components/layout/AppShell";
import { useSeriesStore } from "@/stores/seriesStore";

const views = {
  studio: lazy(() => import("@/components/studio/StudioView").then(({ StudioView }) => ({ default: StudioView }))),
  gallery: lazy(() => import("@/components/gallery/GalleryView").then(({ GalleryView }) => ({ default: GalleryView }))),
  inspirations: lazy(() => import("@/components/inspirations/InspirationsView").then(({ InspirationsView }) => ({ default: InspirationsView }))),
  packs: lazy(() => import("@/components/packs/PacksView").then(({ PacksView }) => ({ default: PacksView }))),
  series: lazy(() => import("@/components/series/SeriesView").then(({ SeriesView }) => ({ default: SeriesView }))),
  settings: lazy(() => import("@/components/settings/SettingsView").then(({ SettingsView }) => ({ default: SettingsView }))),
};

interface QuitPromptState {
  seq: number;
  timeoutMs: number;
  activeJobs: number;
}

export function App() {
  const View = views[useSettingsStore((state) => state.activeTab)];
  const initialized = useSettingsStore((state) => state.initialized);
  const { bootstrap, pushToast } = useSettingsStore.getState();
  const { syncDefaultModels, handleStreamEvent, refreshJobs } = useStudioStore.getState();
  const { loadGallery } = useGalleryStore.getState();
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
    const listeners: Array<() => void> = [];
    const register = (unsubscribe: () => void) => {
      if (disposed) unsubscribe();
      else listeners.push(unsubscribe);
    };

    void api
      .onPromptStream((ev) => {
        handleStreamEvent(ev.stream_id, ev.full_text, ev.done, ev.error);
      })
      .then(register);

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
      .then(register);

    void api
      .onSeriesPageUpdated((ev) => {
        useSeriesStore.getState().handlePageEvent(ev);
        if (ev.status === "succeeded") {
          void loadGallery();
        }
      })
      .then(register);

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
      .then(register);

    return () => {
      disposed = true;
      listeners.forEach((unsubscribe) => unsubscribe());
      if (quitTimerRef.current !== null) {
        window.clearTimeout(quitTimerRef.current);
        quitTimerRef.current = null;
      }
    };
  }, [handleStreamEvent, refreshJobs, loadGallery, pushToast]);

  return (
    <>
      <AppShell>
        <Suspense fallback={<div role="status" className="m-auto text-sm text-[var(--text-muted)]">{translate("common.loading")}</div>}>
          <View />
        </Suspense>
      </AppShell>

      {quitPrompt && (
        <div
          role="status"
          aria-live="assertive"
          className="fixed left-1/2 top-5 z-[200] -translate-x-1/2 overflow-hidden rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[var(--shadow-elevated)]"
        >
          <div className="flex items-center gap-3 px-4 py-2.5 text-xs">
            <kbd className="rounded-md border border-[var(--accent-border)] bg-[var(--accent-soft)] px-2 py-0.5 font-sans text-[11px] font-semibold tracking-wide text-[var(--accent)]">
              ⌘Q
            </kbd>
            <div className="space-y-0.5">
              <div className="font-medium">{translate("quit.pressAgain")}</div>
              {quitPrompt.activeJobs > 0 && (
                <div className="text-[11px] text-[var(--status-warning)]">
                  {translate("quit.activeJobsWarning", { count: quitPrompt.activeJobs })}
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={() => void api.confirmQuitApp()}
              className="ml-1 shrink-0 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-1.5 text-xs font-medium transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
            >
              {translate("quit.quitNow")}
            </button>
          </div>
          <div className="h-0.5 w-full bg-[var(--border-subtle)]">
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
    </>
  );
}

export default App;
