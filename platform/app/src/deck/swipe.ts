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

export function swipeSide(dx:number, dy:number, width:number, speed=0): 1|2|null {
  const distance = Math.abs(dx);
  if (width <= 0 || distance <= 1.3 * Math.abs(dy)) return null;
  if (distance / width < ARM && !(distance >= 48 && speed >= 0.6)) return null;
  return dx < 0 ? 1 : 2;
}
