export const ALL_LANGS = ['en', 'ko', 'ja', 'vi'] as const;
export type Lang = typeof ALL_LANGS[number];
export const ENABLED_LANGS: Lang[] = [...ALL_LANGS];
export const LANG_NAMES: Record<Lang, string> = { en: 'English', ko: '한국어', ja: '日本語', vi: 'Tiếng Việt' };
export const LANG_CODES: Record<Lang, string> = { en: 'EN', ko: 'KR', ja: 'JP', vi: 'VN' };
export const ENABLED_LANG_NAMES = LANG_NAMES;
export function isEnabledLang(l: unknown): l is Lang {
  return typeof l === 'string' && Object.hasOwn(LANG_NAMES, l);
}
export function resolveLang(query: string | null, saved: string | null): Lang {
  const requested = (query || saved || 'en').toLowerCase();
  const lang = ({ kr: 'ko', jp: 'ja', vn: 'vi' } as Record<string, string>)[requested] || requested;
  return isEnabledLang(lang) ? lang : 'en';
}
