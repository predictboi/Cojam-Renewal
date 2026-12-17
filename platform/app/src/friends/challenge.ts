import type { Results } from '../api/types';
import { call } from '../api/client';
import { CONFIG } from '../config';

export type Action = { action: 'create' | 'leave' } | { action: 'join'; code: string };
export type Member = { slot: number; me: boolean; hits: number; days: number; points: number };
export type Room = { weekId: number; code: string | null; members: Member[] };
export const sampleCode = 'C0DA15ABCD';

export async function challenge(wallet: string, weekId: number, results?: Results, action?: Action): Promise<Room> {
  if (!CONFIG.mockApi) return call<Room>(action ? 'POST' : 'GET', '/v1/friends', action);

  // Demo membership lives only on this browser. The example league is opt-in.
  const key = 'cjp.friends.' + weekId;
  const groups: Record<string, Record<string, Member>> = JSON.parse(localStorage.getItem(key) || '{}');
  groups[sampleCode] ??= {
    demo1: { slot: 1, me: false, days: 3, hits: 7, points: 650 },
    demo2: { slot: 2, me: false, days: 2, hits: 4, points: 400 },
  };
  const fail = (code: string): never => { throw Object.assign(new Error(code), { code }); };
  let code: string | null = Object.keys(groups).find(k => !!groups[k][wallet]) ?? null;
  if (action?.action === 'leave') {
    if (code) {
      delete groups[code][wallet];
      if (!Object.keys(groups[code]).length) delete groups[code];
    }
    code = null;
  } else if (action) {
    if (code) fail('INVITE_ALREADY_LINKED');
    code = action.action === 'join' ? action.code : Array.from(crypto.getRandomValues(new Uint8Array(5)), n => n.toString(16).padStart(2, '0')).join('').toUpperCase();
    if (action.action === 'create') groups[code] = {};
    if (!groups[code]) fail('INVITE_UNKNOWN');
    const members = Object.values(groups[code]);
    if (members.length >= 12) fail('INVITE_LIMIT');
    let slot = 1;
    while (members.some(m => m.slot === slot)) slot++;
    groups[code][wallet] = { slot, me: false, days: 0, hits: 0, points: 0 };
  }
  if (code && results) {
    const me = groups[code][wallet];
    me.days = results.days.filter(d => d.completed && Math.floor((d.dayId + 3) / 7) === weekId).length;
    me.hits = results.summary.week.hits;
    me.points = results.summary.week.points;
  }
  if (action || code) localStorage.setItem(key, JSON.stringify(groups));
  const members = code ? Object.entries(groups[code]).map(([w, m]) => ({ ...m, me: w === wallet })) : [];
  return { weekId, code, members: members.sort((a, b) => b.points - a.points || a.slot - b.slot) };
}
