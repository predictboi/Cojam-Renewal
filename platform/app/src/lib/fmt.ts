// One formatter for every screen (port of App.fmt in platform/design/assets/components.js).
import { weekStart, weekEnd } from '../../../shared/src/time.ts';
import { currentLang, t } from '../i18n';

export function esc(s: unknown): string {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}
let krwPerCt = 195;
const TZ = 'Asia/Seoul';
export function setKrwPerCt(v: number) { if (v > 0) krwPerCt = v; }

const numberLocale = () => currentLang() === 'vi' ? 'vi-VN' : 'en-US';
// Round CT for display only. Editable fields and transaction payloads keep their precision.
const ctAmount = (n: number) => Number(n).toLocaleString(numberLocale(), { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const F = {
  int: (n: number) => Math.round(n).toLocaleString(numberLocale()),
  pts: (n: number) => F.int(n) + 'P',
  dec: (n: number, d?: number) => Number(n).toLocaleString(numberLocale(), { maximumFractionDigits: d === undefined ? 4 : d }),
  ctAmount,
  ct: (n: number) => ctAmount(n) + ' CT',
  // A manually entered transfer must still disclose all digits before signing.
  ctReview: (n: number) => Number(n).toLocaleString(numberLocale(), { minimumFractionDigits: 2, maximumFractionDigits: 4 }),
  kaia: (n: number) => F.dec(n, 4) + ' KAIA',
  prize: ctAmount,
  krw: (ct: number) => t('common.krw', { krw: F.int(ct * krwPerCt) }),
  /* Every date and clock time is Korean time (the daily set runs 09:00 to 09:00 KST), one rule on every screen: English
     writes the clock as 21:40 with "KST" after it, Korean writes 오후 9시 40분 (Korean time is the reader's own). */
  date: (d: Date | number, withTime?: boolean) => {
    const day = new Intl.DateTimeFormat(currentLang(), { month: 'short', day: 'numeric', timeZone: TZ }).format(d);
    return withTime ? day + (currentLang() === 'ko' ? ' ' : ', ') + F.time(d) : day;
  },
  // Vault snapshots are grouped by UTC day, personal earnings by Korean day.
  chartDate: (at: number, zone: 'UTC' | 'KST', monthly = false) => {
    const iso = new Date(at + (zone === 'KST' ? 9 * 3600000 : 0)).toISOString();
    const year = iso.slice(0,4), month = iso.slice(5,7), day = iso.slice(8,10);
    if (currentLang() === 'vi') return monthly ? month+'/'+year : day+'/'+month;
    return monthly ? year+'/'+month : month+'/'+day;
  },
  // Label the seven prediction days, ending with Sunday's opening date (not Monday's cutoff).
  rankingWeek: (weekId: number): string =>
    F.date(weekStart(weekId) * 1000) + ' – ' + F.date((weekEnd(weekId) - 86400) * 1000),
  dateLong: (d: Date | number) => new Intl.DateTimeFormat(currentLang(), { year: 'numeric', month: 'short', day: 'numeric', timeZone: TZ }).format(d),
  // Use the same calendar day as the rest of the app, even at a year boundary.
  stakeDate: (d: number, compact = false): string => {
    const year = new Intl.DateTimeFormat('en', { year: 'numeric', timeZone: TZ });
    const short = compact && year.format(d) === year.format(Date.now());
    if (currentLang() !== 'vi') return short ? F.date(d) : F.dateLong(d);
    if (short) return F.chartDate(d, 'KST');
    return new Intl.DateTimeFormat('vi-VN', {
      day: '2-digit', month: '2-digit', year: 'numeric', timeZone: TZ,
    }).format(d);
  },
  weekday: (d: Date | number) => new Intl.DateTimeFormat(currentLang(), { weekday: 'short', month: 'short', day: 'numeric', timeZone: TZ }).format(d),
  /** the day of the week and the clock: "Sat 07:00 KST", "토 오전 7시" */
  dayTime: (d: Date | number) => new Intl.DateTimeFormat(currentLang(), { weekday: 'short', timeZone: TZ }).format(d) + ' ' + F.time(d),
  time: (d: Date | number) => {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: TZ }).formatToParts(d).map((x) => [x.type, x.value]));
    const h = +p.hour % 24, m = +p.minute;
    if (currentLang() === 'ko') return (h < 12 ? '오전 ' : '오후 ') + ((h % 12) || 12) + '시' + (m ? ' ' + m + '분' : '');
    const hm = (h < 10 ? '0' : '') + h + ':' + p.minute;
    return ['en','vi'].includes(currentLang()) ? hm + ' KST' : hm;
  },
  hms: (s: number) => {
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60;
    return [h, m, x].map((v) => (v < 10 ? '0' : '') + v);
  },
  short: (a: string) => a.slice(0, 6) + '…' + a.slice(-4),
  /** a full address is two equal lines of five groups of four (the first group carries 0x) */
  groups: (a: string) => {
    const g = a.replace(/^0x/, '').match(/.{1,4}/g)!.map((x, i) => '<i>' + (i === 0 ? '0x' : '') + x + '</i>');
    return '<span>' + g.slice(0, 5).join('') + '</span><span>' + g.slice(5).join('') + '</span>';
  },
};

/** forgiving amount parser (App.parseAmount) */
export function parseAmount(s: string): { empty?: true; bad?: true; value?: number; decimals?: number } {
  s = String(s).replace(/[\uFF10-\uFF19\uFF0E\uFF0C]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xFEE0)).trim().replace(/\s*(ct|p|kaia)$/i, '');
  if (currentLang() === 'vi') {
    if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(s)) s = s.replace(/\./g, '');
    else if (s.includes('.')) return { bad:true };
    s = s.replace(',', '.');
  } else s = s.replace(/,/g, '');
  if (s === '') return { empty: true };
  if (!/^\d*\.?\d+$|^\d+\.$/.test(s)) return { bad: true };
  const dec = (s.split('.')[1] || '').length;
  return { value: parseFloat(s), decimals: dec };
}

export const reduceMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
