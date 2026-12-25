import { QA_ROUND } from '../api/mock/qaRound';
import { post } from '../api/mock/extraClient';
import type { Results } from '../api/types';
import { call } from '../api/client';
import { CONFIG } from '../config';

export type Action = { action: 'create' | 'leave' } | { action: 'join'; code: string };
export type Member = { slot: number; me: boolean; hits: number; days: number; points: number };
export type Room = { weekId: number; code: string | null; members: Member[] };
export const sampleCode = 'C0DA15ABCD';

// A fragment stays out of HTTP requests, server access logs and referrers.
// Deliberately rebuild links instead of forwarding any current page parameters.
export function challengeLink(base:string, code:string, mode:'demo'|'privy'|'app'){
  if (!/^[A-F0-9]{10}$/.test(code)) return '';
  const url = new URL('/friends',base);
  if (mode !== 'app') {
    url.searchParams.set('topics','1');
    if(mode==='demo') url.searchParams.set('demo','1');
    else url.searchParams.set('auth','privy');
  }
  url.hash = 'challenge='+code;
  return url.href;
}
export function challengeReturn(candidate:unknown){
  if(typeof candidate!=='string')return;
  const match = /^\/friends#challenge=([A-Fa-f0-9]{10})$/.exec(candidate);
  if (match) return '/friends?topics=1#challenge='+match[1].toUpperCase();
}
export function codeFromLink(hash:string,oldCode:string|null){
  const code=hash.startsWith('#challenge=')?hash.slice('#challenge='.length):oldCode;
  return code && /^[A-F0-9]{10}$/i.test(code) ? code.toUpperCase() : '';
}

export async function challenge(wallet: string, weekId: number, results?: Results, action?: Action): Promise<Room> {
  if (QA_ROUND) {
    const request = action?.action === 'join' ? {action:'friendJoin',code:action.code}
      : {action:action?.action === 'leave' ? 'friendLeave' : action ? 'friendCreate' : 'friendRoom'};
    try { return await post<Room>(wallet,request); }
    catch (error) {
      const status = error instanceof Error ? error.message : '';
      const code = ({404:'INVITE_UNKNOWN',409:'INVITE_ALREADY_LINKED',422:'INVITE_LIMIT',429:'RATE_LIMITED_USER'} as Record<string,string>)[status];
      if (!code) throw error;
      throw Object.assign(new Error(code),{code});
    }
  }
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
