import type { FlashPricePoint } from './flash-types';

// Pure motion maths for the Flash Market chart and the rolling price: spring easing, the
// monotone curve, the y-range fit, axis ticks and the digit diff of the ticker.

/**
 * One exact step of a critically damped spring towards `target`. It never overshoots, and the
 * result does not depend on the frame rate.
 */
export function springStep(x: number, v: number, target: number, dt: number, omega: number) {
  if (!(dt > 0) || !(omega > 0)) {
    return { x, v };
  }
  const d = x - target;
  const c = v + omega * d;
  const e = Math.exp(-omega * dt);
  return { x: target + (d + c * dt) * e, v: (v - c * omega * dt) * e };
}

export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/**
 * Visible price range for values between `lo` and `hi`. The span is never smaller than
 * `minFraction` of the price, so a quiet market reads as a calm line instead of noise blown up
 * to full height, while small moves stay visible. `pad` adds head room on both sides.
 */
export function fitRange(lo: number, hi: number, minFraction = 0.0004, pad = 0.2) {
  if (!Number.isFinite(lo) || !Number.isFinite(hi)) {
    return { lo: 0, hi: 1 };
  }
  const mid = (lo + hi) / 2;
  const span = Math.max(hi - lo, Math.abs(mid) * minFraction, 1e-9);
  const half = span / 2 + span * pad;
  return { lo: mid - half, hi: mid + half };
}

/** Round axis values inside [lo, hi]: about `count` ticks on a 1 / 2 / 2.5 / 5 step. */
export function niceTicks(lo: number, hi: number, count = 4) {
  const span = hi - lo;
  if (!(span > 0) || count < 1) {
    return { step: 0, ticks: [] as number[] };
  }
  const raw = span / count;
  const pow = 10 ** Math.floor(Math.log10(raw));
  // Largest round step that still leaves at least three ticks in view.
  for (const unit of [10, 5, 2.5, 2, 1, 0.5, 0.25, 0.2, 0.1]) {
    const step = unit * pow;
    if (step > raw * 1.6) {
      continue;
    }
    const ticks: number[] = [];
    for (let k = Math.ceil(lo / step - 1e-9); k * step <= hi + step * 1e-9; k++) {
      ticks.push(Number((k * step).toPrecision(12)));
    }
    if (ticks.length >= 3) {
      return { step, ticks };
    }
  }
  return { step: 0, ticks: [] as number[] };
}

/** Decimals needed to tell ticks of `step` apart, at least `base`. */
export function tickDigits(step: number, base: number) {
  if (!(step > 0)) {
    return base;
  }
  const value = Number(step.toPrecision(3));
  let digits = 0;
  while (digits < 8 && Math.abs(value * 10 ** digits - Math.round(value * 10 ** digits)) > 1e-9) {
    digits++;
  }
  return Math.max(base, digits);
}

export type Segment = { c1x: number; c1y: number; c2x: number; c2y: number; x: number; y: number };

/**
 * Bezier segments of a monotone cubic through the points (Fritsch–Carlson, as in d3's
 * curveMonotoneX). The curve is smooth and never overshoots a point, so the line cannot show a
 * price that was not there.
 */
export function monotoneSegments(xs: readonly number[], ys: readonly number[]): Segment[] {
  const n = Math.min(xs.length, ys.length);
  if (n < 2) {
    return [];
  }
  const slope: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    const h = xs[i + 1]! - xs[i]!;
    slope.push(h > 0 ? (ys[i + 1]! - ys[i]!) / h : 0);
  }
  const m: number[] = [slope[0]!];
  for (let i = 1; i < n - 1; i++) {
    const a = slope[i - 1]!;
    const b = slope[i]!;
    if (a * b <= 0) {
      m.push(0);
    } else {
      const h0 = xs[i]! - xs[i - 1]!;
      const h1 = xs[i + 1]! - xs[i]!;
      // Weighted harmonic mean keeps the curve monotone on uneven spacing.
      m.push((3 * (h0 + h1)) / ((2 * h1 + h0) / a + (h1 + 2 * h0) / b));
    }
  }
  m.push(slope[n - 2]!);
  const out: Segment[] = [];
  for (let i = 0; i < n - 1; i++) {
    const h = (xs[i + 1]! - xs[i]!) / 3;
    out.push({
      c1x: xs[i]! + h,
      c1y: ys[i]! + m[i]! * h,
      c2x: xs[i + 1]! - h,
      c2y: ys[i + 1]! - m[i + 1]! * h,
      x: xs[i + 1]!,
      y: ys[i + 1]!,
    });
  }
  return out;
}

export const CHART_WINDOW_MS = 60_000;

/** Clip the shared snapshot's lookback margin at the same instant for all cards. */
export function chartMinute(history: readonly FlashPricePoint[], end: number) {
  const start = end - CHART_WINDOW_MS;
  const first = history.findIndex(point => point.t >= start);
  if (first < 0 || history[first]!.t > end) return [];
  const visible = history.slice(first).filter(point => point.t <= end);
  const before = history[first - 1];
  const after = visible[0]!;
  // Clip the line between adjacent ticks, never stretch a cold start or bridge a closure.
  if (before && after.t > start && after.t - before.t <= 5000) {
    visible.unshift({ t: start, p: lerp(before.p, after.p, (start - before.t) / (after.t - before.t)) });
  }
  return visible;
}

/** Merge delayed history without replacing the animated prices already shown. */
export function fillHistory(trail: FlashPricePoint[], history: readonly FlashPricePoint[], now: number) {
  if (!trail.length) return history.filter(p => p.t <= now);
  const filled: FlashPricePoint[] = [];
  let k = 0;
  for (const point of trail) {
    const last = filled.at(-1);
    if (!last || point.t - last.t > 1500) {
      while (k < history.length && history[k]!.t < point.t) {
        const sample = history[k++]!;
        if (sample.t <= now && (!last || sample.t > last.t)) filled.push(sample);
      }
    }
    filled.push(point);
  }
  return filled;
}

/** Price of the series at `t` (ms), linear between samples and clamped at the ends. */
export function sampleAt(series: readonly FlashPricePoint[], t: number) {
  if (!series.length) {
    return null;
  }
  if (t <= series[0]!.t) {
    return series[0]!.p;
  }
  for (let i = 1; i < series.length; i++) {
    const b = series[i]!;
    if (t <= b.t) {
      const a = series[i - 1]!;
      return b.t === a.t ? b.p : lerp(a.p, b.p, (t - a.t) / (b.t - a.t));
    }
  }
  return series[series.length - 1]!.p;
}

/** Mixes two `[r, g, b]` colours; `t` = 0 gives `a`, 1 gives `b`. */
export function mixRgb(a: readonly number[], b: readonly number[], t: number) {
  const k = Math.min(1, Math.max(0, t));
  return [0, 1, 2].map(i => Math.round(lerp(a[i] ?? 0, b[i] ?? 0, k)));
}

// ---------------------------------------------------------------------------------- ticker

export type TickerSlot = {
  /** Position counted from the right, so "$9,999.99" → "$10,000.00" keeps every column in place. */
  key: string;
  char: string;
  /** 0–9 for a rolling digit, null for "$", "," and ".". */
  digit: number | null;
};

export function tickerSlots(text: string): TickerSlot[] {
  const chars = [...text];
  return chars.map((char, i) => ({
    key: `${chars.length - 1 - i}`,
    char,
    digit: char >= '0' && char <= '9' ? Number(char) : null,
  }));
}

/**
 * Which digits roll when the text changes, in order: 0 for the first changed digit from the
 * left, 1 for the next, and so on (the stagger of the roll). Unchanged slots are null.
 */
export function rollPlan(prev: string, next: string): (number | null)[] {
  const before = new Map(tickerSlots(prev).map(s => [s.key, s.char]));
  let order = 0;
  return tickerSlots(next).map(slot => (slot.digit !== null && before.get(slot.key) !== slot.char ? order++ : null));
}
