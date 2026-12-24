import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { ENABLED_LANGS, ENABLED_LANG_NAMES, resolveLang } from '../src/i18n/langs';
import en from '../src/i18n/en.json';
import ko from '../src/i18n/ko.json';
import ja from '../src/i18n/ja.json';
import vi from '../src/i18n/vi.json';

describe('Daily languages', () => {
  it('can regenerate all app translations without reverting reward rules or losing QR and Flash labels', () => {
    execFileSync(process.execPath, ['scripts/gen-i18n.mjs', '--check']);
  });

  it('starts in English and honors explicit selections before stored preferences', () => {
    expect(ENABLED_LANGS).toEqual(['en', 'ko', 'ja', 'vi']);
    expect(Object.keys(ENABLED_LANG_NAMES)).toEqual(ENABLED_LANGS);
    expect(resolveLang(null, null)).toBe('en');
    expect(resolveLang('vi', 'ko')).toBe('vi');
    expect(resolveLang(null, 'ja')).toBe('ja');
    expect(resolveLang(null, 'vi')).toBe('vi');
    expect(resolveLang('KR', null)).toBe('ko');
    expect(resolveLang('JP', null)).toBe('ja');
    expect(resolveLang('VN', null)).toBe('vi');
    expect(resolveLang('xx', null)).toBe('en');
  });
  for (const [locale, strings] of Object.entries({ko, ja, vi})) {
    it(locale + ' includes all English keys and substitutions', () => {
      expect(Object.keys(strings).sort()).toEqual(Object.keys(en).sort());
      const vars = (v:string) => (v.match(/\{\w+\}/g) || []).sort();
      for (const [key, value] of Object.entries(en)) {
        const translated = (strings as Record<string,string>)[key];
        expect(vars(translated), key).toEqual(vars(value));
      }
    });
  }
});

it.each([ko, en])('distinguishes review from confirmation and keeps shared address errors asset-neutral', (copy) => {
  expect(copy['x.review']).not.toEqual(copy['tx.review.h']);
  expect(copy['x.e.zero'] + copy['x.e.contract']).not.toMatch(/\bCT\b/);
  expect(copy['h.final']).toContain('{hitPoints}');
  expect(copy['h.final']).toContain('3');
});
