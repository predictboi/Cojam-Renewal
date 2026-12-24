// Both prediction cards use CSS pixels and pointer timestamps in milliseconds.
export const ARM = 0.35;
export type Sample = {x:number; t:number};

export function releaseSpeed(points:Sample[], now:number, dx:number) {
  const sign = Math.sign(dx);
  const pts = points.filter(p => now - p.t <= 100);
  let peak = 0;
  for (let i = 1; i < pts.length; i++) {
    const dt = pts[i].t - pts[i-1].t;
    if (dt > 0) peak = Math.max(peak, sign * (pts[i].x - pts[i-1].x) / dt);
  }
  return peak;
}

// Preview and release must agree on direction. Only the visual movement is bounded.
export function swipeTransform(dx:number) {
  const lean = Math.tanh(dx / 90);
  return `translateX(${lean*8}px) rotate(${lean*0.6}deg)`;
}

const direction = (dx:number): 1|2 => dx < 0 ? 1 : 2;

function horizontal(dx:number, dy:number) {
  return Math.abs(dx) > 1.3 * Math.abs(dy);
}

export function swipePreview(dx:number, dy:number, width:number): {side:1|2; armed:boolean}|null {
  if (width <= 0 || Math.abs(dx) < 10 || !horizontal(dx,dy)) return null;
  return {side:direction(dx), armed:swipeSide(dx,dy,width) !== null};
}

export function swipeSide(dx:number, dy:number, width:number, speed=0): 1|2|null {
  const distance = Math.abs(dx);
  if (width <= 0 || !horizontal(dx,dy)) return null;
  if (distance / width < ARM && !(distance >= 48 && speed >= 0.6)) return null;
  return direction(dx);
}
