import { zhCommon } from "./common";
import { zhStudio } from "./studio";
import { zhSeries } from "./series";
import { zhGallery } from "./gallery";
import { zhInspirations } from "./inspirations";
import { zhPacks } from "./packs";
import { zhSettings } from "./settings";

export const zhCN = {
  ...zhCommon,
  ...zhStudio,
  ...zhSeries,
  ...zhGallery,
  ...zhInspirations,
  ...zhPacks,
  ...zhSettings,
} as const;

export type TranslationKey = keyof typeof zhCN;
export type TranslationMessages = Record<TranslationKey, string>;
