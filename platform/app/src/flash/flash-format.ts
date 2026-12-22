import type { Lang } from '../i18n/langs';

import { localeOf } from './flash-copy';
import { priceDigits } from './flash-math';

const cache = new Map<string, Intl.NumberFormat>();
function nf(lang: Lang, options: Intl.NumberFormatOptions) {
  const key = `${lang}${JSON.stringify(options)}`;
  let f = cache.get(key);
  if (!f) {
    f = new Intl.NumberFormat(localeOf(lang), options);
    cache.set(key, f);
  }
  return f;
}

export const fmtInt = (lang: Lang, n: number) => nf(lang, { maximumFractionDigits: 0 }).format(n);

/** Whole FP with a real minus sign, e.g. "+50" / "−25". */
export function fmtSigned(lang: Lang, n: number) {
  const body = fmtInt(lang, Math.abs(n));
  return n > 0 ? `+${body}` : n < 0 ? `−${body}` : body;
}

export function fmtPrice(lang: Lang, price: number | null | undefined, digits?: number) {
  if (price === null || price === undefined || !Number.isFinite(price)) {
    return '—';
  }
  const d = digits ?? priceDigits(price);
  return `$${nf(lang, { minimumFractionDigits: d, maximumFractionDigits: d }).format(price)}`;
}

/** Signed absolute price change, e.g. "+$78.20". */
export function fmtPriceDelta(lang: Lang, delta: number, reference: number) {
  const body = fmtPrice(lang, Math.abs(delta), priceDigits(reference));
  return delta > 0 ? `+${body}` : delta < 0 ? `−${body}` : body;
}

/** Signed percent from a fraction, e.g. 0.0012 → "+0.12%". */
export function fmtPct(lang: Lang, fraction: number, digits = 2) {
  const body = nf(lang, { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(Math.abs(fraction * 100));
  const sign = fraction > 0 ? '+' : fraction < 0 ? '−' : '';
  return `${sign}${body}%`;
}

export const fmtRate = (lang: Lang, fraction: number) => `${nf(lang, { maximumFractionDigits: 1 }).format(fraction * 100)}%`;

export function fmtWhen(lang: Lang, iso: string, now = Date.now()) {
  const date = new Date(iso);
  const sameDay = new Date(now).toDateString() === date.toDateString();
  return new Intl.DateTimeFormat(localeOf(lang), sameDay
    ? { hour: '2-digit', minute: '2-digit' }
    : { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }).format(date);
}

export const shortWallet = (wallet: string) => (wallet.length > 12 ? `${wallet.slice(0, 6)}…${wallet.slice(-4)}` : wallet);
