import { useCallback, useSyncExternalStore } from "react";
import type { ResolvedLocale, UiLanguage } from "@/types";
import { en } from "./locales/en";
import { zhCN, type TranslationKey } from "./locales/zh-CN";

export type { TranslationKey } from "./locales/zh-CN";

const STORAGE_KEY = "kadro:ui_language";

const MESSAGES: Record<ResolvedLocale, Record<TranslationKey, string>> = {
  "zh-CN": zhCN,
  en,
};

function normalizeUiLanguage(raw: unknown): UiLanguage {
  if (raw === "zh-CN" || raw === "en" || raw === "system") {
    return raw;
  }
  return "system";
}

export function resolveLocale(uiLanguage: UiLanguage): ResolvedLocale {
  if (uiLanguage === "zh-CN" || uiLanguage === "en") {
    return uiLanguage;
  }
  if (typeof navigator !== "undefined") {
    const lang = (navigator.language || navigator.languages?.[0] || "").trim();
    if (/^zh/i.test(lang)) {
      return "zh-CN";
    }
    if (lang) {
      return "en";
    }
  }
  return "zh-CN";
}

function readInitialUiLanguage(): UiLanguage {
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      return normalizeUiLanguage(window.localStorage.getItem(STORAGE_KEY));
    }
  } catch {
    // Ignore storage read failures in restricted contexts
  }
  return "system";
}

let currentUiLanguage: UiLanguage = readInitialUiLanguage();
let currentLocale: ResolvedLocale = resolveLocale(currentUiLanguage);

if (typeof document !== "undefined" && document.documentElement) {
  document.documentElement.lang = currentLocale;
}

const listeners = new Set<() => void>();

export function getUiLanguage(): UiLanguage {
  return currentUiLanguage;
}

export function getLocale(): ResolvedLocale {
  return currentLocale;
}

export function subscribeLocale(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function setUiLanguage(lang: UiLanguage): ResolvedLocale {
  const normalized = normalizeUiLanguage(lang);
  const nextLocale = resolveLocale(normalized);
  const changed = normalized !== currentUiLanguage || nextLocale !== currentLocale;
  currentUiLanguage = normalized;
  currentLocale = nextLocale;

  try {
    if (typeof window !== "undefined" && window.localStorage) {
      window.localStorage.setItem(STORAGE_KEY, normalized);
    }
  } catch {
    // Ignore storage write failures
  }

  if (typeof document !== "undefined" && document.documentElement) {
    document.documentElement.lang = nextLocale;
  }

  if (changed) {
    for (const listener of listeners) {
      listener();
    }
  }

  return nextLocale;
}

export type TranslationParams = Record<string, string | number | boolean | null | undefined>;

export function tForLocale(
  locale: ResolvedLocale,
  key: TranslationKey,
  params?: TranslationParams,
): string {
  const template = MESSAGES[locale][key] ?? MESSAGES["zh-CN"][key] ?? String(key);
  if (!params) return template;
  return template.replace(/\{\{(\w+)\}\}/g, (_full, token: string) => {
    const val = params[token];
    return val === null || val === undefined ? "" : String(val);
  });
}

export function t(key: TranslationKey, params?: TranslationParams): string {
  return tForLocale(currentLocale, key, params);
}

export function useI18n() {
  const locale = useSyncExternalStore(subscribeLocale, getLocale, getLocale);
  const uiLanguage = useSyncExternalStore(subscribeLocale, getUiLanguage, getUiLanguage);

  const translate = useCallback(
    (key: TranslationKey, params?: TranslationParams) => tForLocale(locale, key, params),
    [locale],
  );

  return {
    locale,
    uiLanguage,
    t: translate,
  };
}
