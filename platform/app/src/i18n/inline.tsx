import type { Lang } from './langs';

// Keep the existing inline copy in the same order across screens.
// All four arguments are required so a missed translation fails the build.
export const inlineText = (lang: Lang) =>
  (ko: string, en: string, ja: string, vi: string): string => ({ ko, en, ja, vi })[lang];
