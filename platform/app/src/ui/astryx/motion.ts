// Adapted from Meta Astryx v0.7.32, packages/core/src/motion (MIT).
// spring.ts, linearEasing.ts and uikit/sheet.ts are unmodified. See public/licenses/astryx.html.
import { linearEasing } from './linearEasing';
import { solveSpring, springFromResponse } from './spring';
import { sheet } from './sheet';

// UIKit segmented.selectionSpring, sheetDetent, sheetReleaseFast, slider.lift and slider.drop.
const roles = {
  select: [0.4, 0.85],
  sheet: [0.3441442326, 1],
  release: [0.3441442326, 0.8],
  lift: [0.215, 0.6],
  drop: [0.5, 0.7],
} as const;

export function springTiming(response: number, dampingRatio: number) {
  const curve = solveSpring(springFromResponse({ response, dampingRatio }), { from: 0, to: 1 });
  const ms = Math.ceil(1000 * curve.settleTime(0.005));
  return ms + 'ms ' + linearEasing(ms, t => t === ms ? 1 : curve.value(t / 1000));
}

// One calculation at startup. The compositor handles transitions, including interruptions.
export function installMotion() {
  if (!window.CSS?.supports('transition-timing-function', 'linear(0, 1)')) return;
  for (const [role, [response, ratio]] of Object.entries(roles)) {
    document.documentElement.style.setProperty('--ax-' + role, springTiming(response, ratio));
  }
}

// From rubberBand.ts. Only resist upward movement past the open position.
export function sheetOffset(dy: number, height: number) {
  if (dy >= 0 || height <= 0) return Math.max(0, dy);
  return -(1 - 1 / (1 - dy * 0.55 / height)) * height;
}

export function shouldDismiss(dy: number, height: number, speed: number) {
  const { fastSpeed, minProjectionSpeed, projectionSeconds } = sheet.release;
  if (dy < 12 || height <= 0 || speed <= -fastSpeed) return false;
  const projected = dy + (Math.abs(speed) >= minProjectionSpeed ? speed * projectionSeconds : 0);
  return speed >= fastSpeed || projected >= height / 2;
}
