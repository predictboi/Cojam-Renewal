'use client';

import type { MutableRefObject } from 'react';
import { useEffect, useRef } from 'react';

import type { Lang } from '../i18n/langs';

import { fmtPrice } from './flash-format';
import { priceDigits } from './flash-math';
import { fitRange, lerp, mixRgb, monotoneSegments, niceTicks, springStep, tickDigits } from './flash-motion';
import type { FlashDirection, FlashPricePoint } from './flash-types';
import { useReducedMotion } from './use-flash-motion';

export type ChartRound = { startPrice: number; startAt: number; referenceAt?: number; lockAt: number; endAt: number; direction: FlashDirection };

type Props = {
  /** Scopes the trail: a new asset starts a new line. */
  asset: string | null;
  series: FlashPricePoint[];
  price: number | null;
  /** Server clock minus client clock, ms. */
  offset: MutableRefObject<number>;
  round?: ChartRound | null;
  lang: Lang;
  labels: { toBeat: string; lock: string };
  candles: boolean;
  emptyLabel: string;
};

type Rgb = number[];
type Point = { t: number; p: number };

const IDLE_SPAN = 60_000;
/** Leave space for the approaching switch cutoff and finish line. */
const LIVE_LEAD = 12_000;
const GUTTER = 69;
const TOP = 16;
const BOTTOM = 24;
/** Smallest visible range as a fraction of the price (0.04 %). */
const MIN_RANGE = 0.0004;
const HEAD_OMEGA = 7;
const RANGE_OMEGA = 4.5;

const rgba = (c: Rgb, a: number) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;

function parseColor(ctx: CanvasRenderingContext2D, value: string, fallback: Rgb): Rgb {
  if (!value) {
    return fallback;
  }
  ctx.fillStyle = '#000';
  ctx.fillStyle = value.trim();
  const out = String(ctx.fillStyle);
  if (out.startsWith('#')) {
    return [1, 3, 5].map(i => Number.parseInt(out.slice(i, i + 2), 16));
  }
  const parts = out.match(/[\d.]+/g);
  return parts && parts.length >= 3 ? parts.slice(0, 3).map(Number) : fallback;
}

function pill(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/**
 * The live price chart, drawn on a canvas every animation frame. Time flows continuously (the
 * axis scrolls even when the price is flat) and the newest point eases towards each sample with
 * a critically damped spring, so the line never steps. The trail is what was shown on screen, so
 * it is never redrawn after the fact. Under reduced motion it redraws four times a second
 * without easing.
 */
export function FlashChart({ asset, series, price, offset, round = null, lang, labels, candles, emptyLabel }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const reduced = useReducedMotion();
  const input = useRef({ asset, series, price, round, lang, labels, candles });
  input.current = { asset, series, price, round, lang, labels, candles };
  const empty = price === null && series.length === 0;

  useEffect(() => {
    const el = canvas.current;
    const wrap = box.current;
    const ctx = el?.getContext('2d');
    if (!el || !wrap || !ctx) {
      return;
    }
    let width = 0;
    let height = 0;
    const resize = () => {
      const rect = wrap.getBoundingClientRect();
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      width = rect.width;
      height = rect.height;
      el.width = Math.max(1, Math.round(width * dpr));
      el.height = Math.max(1, Math.round(height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    let colors = { idle: [218, 255, 56], up: [80, 40, 247], down: [196, 43, 28], ink: [24, 23, 44], muted: [94, 93, 115], line: [227, 224, 238], surface: [255, 255, 255] };
    let font = 'system-ui, sans-serif';
    let styleAge = 1e9;
    const readStyle = () => {
      const style = getComputedStyle(wrap);
      const get = (name: string, fallback: Rgb) => parseColor(ctx, style.getPropertyValue(name), fallback);
      colors = {
        idle: get('--flash-trace', colors.idle),
        up: get('--flash-up-fill', colors.up),
        down: get('--flash-down-fill', colors.down),
        ink: get('--flash-ink', colors.ink),
        muted: get('--flash-muted', colors.muted),
        line: get('--flash-line', colors.line),
        surface: get('--flash-surface', colors.surface),
      };
      font = style.fontFamily || font;
    };

    // Animation state.
    let trail: Point[] = [];
    let trailAsset: string | null = null;
    let head = { x: Number.NaN, v: 0 };
    let lo = { x: Number.NaN, v: 0 };
    let hi = { x: Number.NaN, v: 0 };
    let live = { x: 0, v: 0 };
    let win = { x: 0.5, v: 0 };
    let clock = Number.NaN;
    let lastNow = Number.NaN;
    let lastFrame = 0;
    let lastPush = 0;
    let seen: FlashPricePoint[] | null = null;
    let waiting = false;

    const draw = (frame: number) => {
      const { asset: key, series: data, price: latest, round: r, lang: language, labels: text } = input.current;
      const dt = reduced ? 1 : Math.min(0.1, Math.max(0, (frame - lastFrame) / 1000));
      lastFrame = frame;
      styleAge += dt;
      if (styleAge > 0.6) {
        styleAge = 0;
        readStyle();
      }
      // Server time, with the offset eased so a network hiccup does not shake the axis.
      const wantClock = offset.current;
      clock = !Number.isFinite(clock) || Math.abs(wantClock - clock) > 1500 || reduced ? wantClock : lerp(clock, wantClock, Math.min(1, dt * 4));
      const now = Date.now() + clock;
      const target = latest ?? data[data.length - 1]?.p ?? null;
      ctx.clearRect(0, 0, width, height);
      if (target === null || width < 40 || height < 40) {
        return;
      }

      // (Re)start the trail from the history: first frame, another asset, or after a pause.
      const jumped = Number.isFinite(lastNow) && (now - lastNow > 3_000 || now < lastNow - 1_000);
      if (trailAsset !== key || !Number.isFinite(head.x) || jumped || (waiting && seen !== data)) {
        // After a pause the cached price is old: hold the line until fresh history arrives.
        waiting = jumped && trailAsset === key;
        trailAsset = key;
        trail = data.filter(p => p.t <= now).map(p => ({ t: p.t, p: p.p }));
        head = { x: target, v: 0 };
        lo = { x: Number.NaN, v: 0 };
        lastPush = 0;
        seen = data;
      } else if (seen !== data) {
        // A fresh history: fill any hole in the trail (tab was hidden, slow network) from it.
        seen = data;
        const filled: Point[] = [];
        let k = 0;
        for (let i = 0; i < trail.length; i++) {
          const a = trail[i]!;
          filled.push(a);
          const next = trail[i + 1];
          if (next && next.t - a.t > 1_500) {
            while (k < data.length && data[k]!.t <= a.t) {
              k++;
            }
            for (; k < data.length && data[k]!.t < next.t; k++) {
              filled.push({ t: data[k]!.t, p: data[k]!.p });
            }
          }
        }
        trail = filled;
      }
      lastNow = now;
      head = reduced ? { x: target, v: 0 } : springStep(head.x, head.v, target, dt, HEAD_OMEGA);
      if (!waiting && now - lastPush >= (reduced ? 250 : 110)) {
        lastPush = now;
        trail.push({ t: now, p: head.x });
        if (trail.length > 1600) {
          trail = trail.filter(p => p.t > now - 150_000);
        }
      }

      // Keep a rolling minute. Both deadlines move with the same clock as the ticks.
      live = reduced ? { x: r ? 1 : 0, v: 0 } : springStep(live.x, live.v, r ? 1 : 0, dt, 5);
      const b = Math.min(1, Math.max(0, live.x));
      const right = now + lerp(IDLE_SPAN * 0.035, LIVE_LEAD, b);
      const left = right - IDLE_SPAN;
      const plotW = width - GUTTER;
      const plotH = height - TOP - BOTTOM;
      const xOf = (t: number) => ((t - left) / (right - left)) * plotW;

      // Points in view (one before the left edge keeps the line running off-screen).
      let first = 0;
      while (first < trail.length - 1 && trail[first + 1]!.t < left) {
        first++;
      }
      // Don't connect a stale off-screen sample across a market closure.
      if (trail[first] && trail[first]!.t < left - 3000) first++;
      const pts = trail.slice(first);
      pts.push({ t: now, p: head.x });
      let min = head.x;
      let max = head.x;
      for (const p of pts) {
        if (p.t >= left) {
          min = Math.min(min, p.p);
          max = Math.max(max, p.p);
        }
      }
      if (r) {
        min = Math.min(min, r.startPrice);
        max = Math.max(max, r.startPrice);
      }
      const fit = fitRange(min, max, MIN_RANGE, 0.22);
      if (!Number.isFinite(lo.x) || reduced) {
        lo = { x: fit.lo, v: 0 };
        hi = { x: fit.hi, v: 0 };
      } else {
        lo = springStep(lo.x, lo.v, fit.lo, dt, RANGE_OMEGA);
        hi = springStep(hi.x, hi.v, fit.hi, dt, RANGE_OMEGA);
      }
      const yOf = (p: number) => TOP + (1 - (p - lo.x) / (hi.x - lo.x)) * plotH;

      // Lime before entry and at parity. Mint and coral indicate the pick's position.
      const ahead = r ? (target === r.startPrice ? null : (target > r.startPrice) === (r.direction === 'UP')) : null;
      if (r && ahead !== null) {
        win = reduced ? { x: ahead ? 1 : 0, v: 0 } : springStep(win.x, win.v, ahead ? 1 : 0, dt, 9);
      } else if (!r) {
        win = { x: 1, v: 0 };
      }
      const tone = ahead === null ? colors.idle : mixRgb(colors.down, colors.up, win.x);
      const { ink, muted, line, surface } = colors;
      const digits = priceDigits(target);

      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.textBaseline = 'middle';

      // Price grid and axis.
      const clampY = (y: number) => Math.min(TOP + plotH - 2, Math.max(TOP + 2, y));
      const headTagY = clampY(yOf(head.x));
      const rawStartY = r ? yOf(r.startPrice) : 0;
      // Keep the two tags apart when the price sits on the start line.
      let startTagY = clampY(rawStartY);
      if (Math.abs(startTagY - headTagY) < 20) {
        const below = rawStartY >= headTagY;
        startTagY = below ? headTagY + 20 : headTagY - 20;
        if (startTagY > height - 10 || startTagY < 10) startTagY = below ? headTagY - 20 : headTagY + 20;
      }
      const { step, ticks } = niceTicks(lo.x, hi.x, 4);
      const axisDigits = tickDigits(step, 0);
      ctx.font = `600 11px ${font}`;
      ctx.textAlign = 'right';
      for (const tick of ticks) {
        const y = Math.round(yOf(tick)) + 0.5;
        if (y < TOP - 2 || y > TOP + plotH + 2) {
          continue;
        }
        ctx.strokeStyle = rgba(line, 0.75);
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(plotW, y);
        ctx.stroke();
        // Leave room for the live and start price tags.
        if (Math.abs(y - headTagY) > 15 && (!r || b < 0.5 || Math.abs(y - startTagY) > 15)) {
          ctx.fillStyle = rgba(muted, 0.95);
          ctx.fillText(fmtPrice(language, tick, axisDigits).replace('$', ''), width - 6, y);
        }
      }

      // Time grid: every 15 s. It scrolls with the clock, so the chart moves even on a flat price.
      ctx.textAlign = 'center';
      const every = r && plotW >= 340 ? 5_000 : r ? 10_000 : 15_000;
      const base = r ? r.startAt : 0;
      for (let t = base + Math.ceil((left - base) / every) * every; t <= right; t += every) {
        const x = Math.round(xOf(t)) + 0.5;
        if (x < 8 || x > plotW - 4) {
          continue;
        }
        ctx.strokeStyle = rgba(line, 0.6);
        ctx.setLineDash([2, 5]);
        ctx.beginPath();
        ctx.moveTo(x, TOP);
        ctx.lineTo(x, TOP + plotH);
        ctx.stroke();
        ctx.setLineDash([]);
        const label = r && b > 0.5
          ? (t >= r.startAt && t <= r.endAt ? `${Math.round((r.endAt - t) / 1000)}s` : '')
          : `:${String(new Date(t).getUTCSeconds()).padStart(2, '0')}`;
        ctx.fillStyle = rgba(muted, 0.9);
        if (label && x > 14 && x < plotW - 14) {
          ctx.fillText(label, x, height - BOTTOM / 2 + 1);
        }
      }

      // Lock zone: the last seconds of the round, when the pick can no longer be switched.
      if (r && b > 0.02) {
        const x0 = Math.max(0, xOf(r.lockAt));
        const x1 = Math.min(plotW, xOf(r.endAt));
        if (x1 > x0) {
          ctx.fillStyle = rgba(ink, 0.045 * b);
          ctx.fillRect(x0, TOP, x1 - x0, plotH);
          ctx.save();
          ctx.beginPath();
          ctx.rect(x0, TOP + plotH - 5, x1 - x0, 5);
          ctx.clip();
          ctx.strokeStyle = rgba(ink, 0.4 * b);
          ctx.lineWidth = 1.5;
          for (let x = x0 - 8; x < x1 + 8; x += 6) {
            ctx.beginPath();
            ctx.moveTo(x, TOP + plotH + 1);
            ctx.lineTo(x + 6, TOP + plotH - 6);
            ctx.stroke();
          }
          ctx.restore();
          ctx.fillStyle = rgba(muted, b);
          ctx.textAlign = 'center';
          ctx.font = `700 10.5px ${font}`;
          if (x1 - x0 > ctx.measureText(text.lock).width + 8) {
            ctx.fillText(text.lock, (x0 + x1) / 2, TOP + 9);
          }
          if (r.endAt <= right) {
            ctx.strokeStyle = rgba(ink, 0.55 * b);
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            ctx.moveTo(Math.round(x1) + 0.5, TOP);
            ctx.lineTo(Math.round(x1) + 0.5, TOP + plotH);
            ctx.stroke();
          }
        }
      }

      // The line.
      const xs = pts.map(p => xOf(p.t));
      const ys = pts.map(p => yOf(p.p));
      const segs = monotoneSegments(xs, ys);
      const trace = (close?: number) => {
        ctx.beginPath();
        ctx.moveTo(xs[0]!, ys[0]!);
        for (const s of segs) {
          ctx.bezierCurveTo(s.c1x, s.c1y, s.c2x, s.c2y, s.x, s.y);
        }
        if (close !== undefined) {
          ctx.lineTo(xs[xs.length - 1]!, close);
          ctx.lineTo(xs[0]!, close);
          ctx.closePath();
        }
      };
      const headX = xs[xs.length - 1]!;
      const headY = ys[ys.length - 1]!;
      const startX = r ? xOf(r.referenceAt ?? r.startAt) : -1;
      const startY = r ? yOf(r.startPrice) : 0;

      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, plotW, height - BOTTOM + 1);
      ctx.clip();

      if (input.current.candles) {
        // Use actual samples for OHLC, never the spring-interpolated trail.
        const bars = new Map<number, { open: number; close: number; high: number; low: number }>();
        for (const { t, p } of data) {
          if (t < left - 3000 || t > now) {
            continue;
          }
          const bucket = Math.floor(t / 3000) * 3000;
          const bar = bars.get(bucket) ?? { open: p, close: p, high: p, low: p };
          bar.high = Math.max(bar.high, p);
          bar.low = Math.min(bar.low, p);
          bar.close = p;
          bars.set(bucket, bar);
        }
        const w = plotW / 30;
        for (const [time, bar] of bars) {
          const x = xOf(Math.min(time + 1500, now));
          ctx.fillStyle = rgba(bar.close >= bar.open ? colors.up : colors.down, 1);
          ctx.fillRect(x - 0.75, yOf(bar.high), 1.5, yOf(bar.low) - yOf(bar.high));
          ctx.fillRect(x - w / 2, yOf(Math.max(bar.open, bar.close)), w, Math.max(2, Math.abs(yOf(bar.open) - yOf(bar.close))));
        }
      } else {
      // Close both areas at the plot floor, even when the price drops below entry.
        if (b < 0.98) {
          const fill = ctx.createLinearGradient(0, TOP, 0, TOP + plotH);
          fill.addColorStop(0, rgba(colors.idle, 0.25 * (1 - b)));
          fill.addColorStop(1, rgba(colors.idle, 0));
          ctx.fillStyle = fill;
          trace(TOP + plotH);
          ctx.fill();
        }
        if (r && b > 0.02) {
          ctx.save();
          ctx.beginPath();
          ctx.rect(Math.max(0, startX), 0, plotW, height);
          ctx.clip();
          const fill = ctx.createLinearGradient(0, TOP, 0, TOP + plotH);
          fill.addColorStop(0, rgba(tone, 0.28 * b));
          fill.addColorStop(0.7, rgba(tone, 0.14 * b));
          fill.addColorStop(1, rgba(tone, 0));
          ctx.fillStyle = fill;
          trace(TOP + plotH);
          ctx.fill();
          ctx.restore();
        }

        // Before the entry the line is muted; from the entry on it carries the round's colour.
        if (r && b > 0.02 && startX > 0) {
          ctx.save();
          ctx.beginPath();
          ctx.rect(0, 0, startX, height);
          ctx.clip();
          ctx.strokeStyle = rgba(muted, 0.55);
          ctx.lineWidth = 2.6;
          trace();
          ctx.stroke();
          ctx.restore();
        }
        ctx.save();
        if (r && b > 0.02 && startX > 0) {
          ctx.beginPath();
          ctx.rect(startX, 0, plotW, height);
          ctx.clip();
        }
        // Trailing glow behind the newest stretch.
        const glow = ctx.createLinearGradient(headX - 90, 0, headX, 0);
        glow.addColorStop(0, rgba(tone, 0));
        glow.addColorStop(1, rgba(tone, 0.28));
        ctx.strokeStyle = glow;
        ctx.lineWidth = 9;
        trace();
        ctx.stroke();
        ctx.strokeStyle = rgba(tone, 1);
        ctx.lineWidth = 3.2;
        trace();
        ctx.stroke();
        // A light sweep along the line every few seconds: the feed is live.
        if (!reduced) {
          const cycle = (frame % 3200) / 3200;
          if (cycle < 0.55) {
            const at = lerp(-80, headX + 80, cycle / 0.55);
            const sweep = ctx.createLinearGradient(at - 70, 0, at + 70, 0);
            sweep.addColorStop(0, rgba(surface, 0));
            sweep.addColorStop(0.5, rgba(ink, 0.8));
            sweep.addColorStop(1, rgba(surface, 0));
            ctx.strokeStyle = sweep;
            trace();
            ctx.stroke();
          }
        }
        ctx.restore();
      }
      ctx.restore();

      // Start price: dotted line, label and entry marker.
      if (r && b > 0.02) {
        const y = Math.round(startY) + 0.5;
        ctx.strokeStyle = rgba(ink, 0.7 * b);
        ctx.lineWidth = 1.4;
        ctx.setLineDash([1.5, 5]);
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(plotW, y);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.globalAlpha = b;
        ctx.font = `700 10.5px ${font}`;
        const w = ctx.measureText(text.toBeat).width + 14;
        const above = headY > startY || startY + 22 > TOP + plotH;
        const py = above && startY - 24 >= TOP - 6 ? startY - 22 : startY + 5;
        pill(ctx, 6, py, w, 17, 8.5);
        ctx.fillStyle = rgba(ink, 1);
        ctx.fill();
        ctx.fillStyle = rgba(surface, 1);
        ctx.textAlign = 'left';
        ctx.fillText(text.toBeat, 13, py + 9);
        if (startX > 0 && startX < plotW) {
          ctx.beginPath();
          ctx.arc(startX, startY, 5, 0, Math.PI * 2);
          ctx.fillStyle = rgba(surface, 1);
          ctx.fill();
          ctx.lineWidth = 2.2;
          ctx.strokeStyle = rgba(ink, 1);
          ctx.stroke();
        }
        ctx.globalAlpha = 1;
      }

      // Live point with a breathing halo.
      const pulse = reduced ? 0.4 : (frame % 1600) / 1600;
      ctx.beginPath();
      ctx.arc(headX, headY, 5 + pulse * 13, 0, Math.PI * 2);
      ctx.fillStyle = rgba(tone, 0.26 * (1 - pulse));
      ctx.fill();
      ctx.beginPath();
      ctx.arc(headX, headY, 8, 0, Math.PI * 2);
      ctx.fillStyle = rgba(tone, 0.2);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(headX, headY, 4.6, 0, Math.PI * 2);
      ctx.fillStyle = rgba(tone, 1);
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = rgba(surface, 1);
      ctx.stroke();

      // Axis tags: the start price (outlined) and the live price (filled).
      ctx.font = `700 11px ${font}`;
      ctx.textAlign = 'right';
      const tag = (value: number, y: number, filled: boolean) => {
        const label = fmtPrice(language, value, digits).replace('$', '');
        const w = Math.min(GUTTER - 2, ctx.measureText(label).width + 10);
        const cy = y;
        pill(ctx, width - 1 - w, cy - 9, w, 18, 6);
        ctx.fillStyle = filled ? rgba(tone, 1) : rgba(surface, 1);
        ctx.fill();
        if (!filled) {
          ctx.lineWidth = 1;
          ctx.strokeStyle = rgba(ink, 0.55);
          ctx.stroke();
        }
        ctx.fillStyle = filled ? rgba(surface, 1) : rgba(ink, 1);
        ctx.fillText(label, width - 6, cy + 0.5, w - 10);
      };
      if (r && b > 0.5) {
        tag(r.startPrice, startTagY, false);
      }
      ctx.strokeStyle = rgba(tone, 0.45);
      ctx.lineWidth = 1;
      ctx.setLineDash([2, 3]);
      ctx.beginPath();
      ctx.moveTo(headX + 9, Math.round(headY) + 0.5);
      ctx.lineTo(plotW, Math.round(headY) + 0.5);
      ctx.stroke();
      ctx.setLineDash([]);
      // The curve eases between samples. Both price readouts show the quoted value.
      tag(target, headTagY, true);
    };

    // Resizing clears the canvas. Repaint before the first frame at the new size,
    // even when reduced motion limits the normal refresh rate.
    resize();
    const observer = new ResizeObserver(() => {
      resize();
      draw(performance.now());
    });
    observer.observe(wrap);

    let raf = 0;
    let timer: ReturnType<typeof setInterval> | undefined;
    if (reduced) {
      draw(performance.now());
      timer = setInterval(() => draw(performance.now()), 250);
    } else {
      const loop = (frame: number) => {
        draw(frame);
        raf = requestAnimationFrame(loop);
      };
      raf = requestAnimationFrame(loop);
    }
    return () => {
      cancelAnimationFrame(raf);
      clearInterval(timer);
      observer.disconnect();
    };
  }, [offset, reduced]);

  return (
    <div ref={box} className="flash-chart" data-empty={empty}>
      <canvas ref={canvas} aria-hidden="true" />
      {empty && <p className="flash-chart-empty">{emptyLabel}</p>}
    </div>
  );
}
