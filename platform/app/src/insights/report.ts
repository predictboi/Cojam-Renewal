import type { ResultDay, ResultRow } from '../api/types';

export function resolvedPick(row: ResultRow) {
  if (!row.choice || (row.outcome === 'corr' && !row.answer) || !['hit', 'corr', 'pend', 'miss'].includes(row.outcome)) return [];
  // A correction may change either side. The final answer takes priority over the original stamp.
  const answer = row.answer ?? (row.outcome === 'miss' ? (row.choice === 'l' ? 'r' : 'l') : row.choice);
  return [{ ...row, choice: row.choice, answer, hit: row.choice === answer }];
}
export type PickResult = ReturnType<typeof resolvedPick>[number];

export const tiers = [
  { name: ['루키', 'Rookie'], count: 0, rate: 0 },
  { name: ['실버', 'Silver'], count: 10, rate: 55 },
  { name: ['골드', 'Gold'], count: 15, rate: 65 },
  { name: ['마스터', 'Master'], count: 20, rate: 75 },
] as const;

export function score(rows: PickResult[]) {
  const hits = rows.filter(r => r.hit).length;
  const count = rows.length;
  const rate = count ? hits * 100 / count : 0;
  const tier = tiers.filter(t => t.count <= count && t.rate <= rate).length - 1;
  return { count, hits, rate: Math.floor(rate * 10) / 10, tier };
}

export function reportFor(days: ResultDay[]) {
  const recent = days.slice(0, 7);
  const settled = recent.map(day => ({ day, picks: day.rows.flatMap(resolvedPick) })).filter(d => d.picks.length);
  const all = settled.flatMap(d => d.picks);
  const groups = Array.from(new Set(all.map(p => p.category)), category =>
    ({ category, ...score(all.filter(p => p.category === category)) })
  ).sort((a,b) => b.rate - a.rate || b.count - a.count);
  return { settled, groups, totals: score(all) };
}
