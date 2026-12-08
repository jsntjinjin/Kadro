import type { TranslationMessages } from "../zh-CN";
import { enCommon } from "./common";
import { enStudio } from "./studio";
import { enSeries } from "./series";
import { enGallery } from "./gallery";
import { enInspirations } from "./inspirations";
import { enPacks } from "./packs";
import { enSettings } from "./settings";

export const en: TranslationMessages = {
  ...enCommon,
  ...enStudio,
  ...enSeries,
  ...enGallery,
  ...enInspirations,
  ...enPacks,
  ...enSettings,
};
