import { STAGING_LEDGER } from '../../chain/kaia';
// In app mock adapter: serves the Api interface from the design's mock data (design-mock.json, copied from
// platform/design/assets/mock.js by scripts/gen-mock.mjs), shaped by the same ?state= presets the prototype uses.
// A small "chain" lives in sessionStorage (picks made today, the completion reward, stakes, conversions), so a walk
// through the app behaves like the prototype: picks made on Home show on Done, a stake shows on My stakes.
import { QA_ROUND, qaRewards, CACHE_ID, ROUND_DAY, getRound, qaToday, qaResults, qaData } from './qaRound';
import { currentDayId, weekEnd, weekOf } from '../../../../shared/src/time.ts';
import { journal, dailyAnswers, account, syncJournal, post } from './extraClient';
import { presetOf } from '../../lib/preset';
import { ApiError } from '../errors';
import type { Api } from '../client';
import type {
  AppConfig, Dir, InviteInfo, Lang, Market, Me, Position, Positions, QText, Ranking, RankRow, ResultDay, ResultRow, Results,
  SessionState, Today, WalletInfo, Address, Localized,
} from '../types';
import RAW from './design-mock.json';
import { MOCK_QUESTIONS, MOCK_RESULTS_DAY0, mockText } from './questions';
import { devQuestionsForDay, type DevQuestion } from '../../../../shared/src/devQuestions.ts';
import { DATA_MIN_PLAYERS, DATA_MIN_TOP_PLAYERS, type DataDay, type DataMarket, type DataRoom, type DataSide, type DataSplit } from '../../../../shared/src/dataRoom.ts';

// The design's data with compliant questions (questions.ts); today's set shows no outcome yet, the pending hit moves to
// yesterday's set (p2, answer set at 15:40, the +50P lands 1 hour later).
const M = {
  ...RAW,
  questions: MOCK_QUESTIONS as unknown as typeof RAW.questions,
  results: RAW.results.map((d, i) => i === 0 ? { ...d, pending: 0, rows: MOCK_RESULTS_DAY0.map((r) => ({ ...r })) }
    : i === 1 ? { ...d, pending: 50, rows: d.rows.map((r) => (r.q === 'p2' ? { ...r, c: 'r', out: 'pend', at: '16:40' } : r)) } : d) as unknown as typeof RAW.results,
};

const DAY = 86400000;
const now = () => Date.now();
const ago = (d: number) => now() - d * DAY;
const ahead = (d: number) => now() + d * DAY;
const dayStart = (t = now()) => Math.floor(t / DAY) * DAY;
const dayId = () => QA_ROUND ? ROUND_DAY : Math.floor(now() / DAY);
const nextOpen = () => dayStart() + DAY;

type QM = { n?: number; img?: string; cat: string } & Record<Lang, QText>;
const QS = M.questions as unknown as Record<string, QM>;
const text = (id: string): Localized<QText> => ({ en: QS[id].en, ko: QS[id].ko, ja: QS[id].ja, vi: QS[id].vi });

/* ---------- the mock chain (sessionStorage, one daily set) ---------- */
export interface MockChain {
  past?: Record<string,boolean>; carry?: number; day: number; picks: Record<string, 1 | 2>; paid: boolean; stakes: { amount: number; days: number; rate: number; start: number }[];
  closed: string[]; convertedPts: number; ctDelta: number; name: string | null; inviter: string | null; registered: boolean; playKey: { key: Address; expiresAt: number } | null;
}
import { useWalletStore } from '../../wallet/wallet';
const KEY = () => {
  if (!QA_ROUND) return 'cjm.chain';
  const w=useWalletStore.getState();
  return CACHE_ID+'.player'+(w.kind==='privy'?'.'+(w.address?.toLowerCase()||'pending'):'');
};
const storage = () => QA_ROUND ? localStorage : sessionStorage;
export function mockChain(): MockChain {
  let d: MockChain | null = null;
  try { d = JSON.parse(storage().getItem(KEY()) || 'null'); } catch { /* */ }
  if (!d || d.day !== dayId()) {
    const past = { ...d?.past };
    if(d) past[d.day] = d.paid;
    for(const key in past) if(Number(key)<dayId()-6) delete past[key];
    d = { past, carry:(d?.carry || 0)+(d?.paid?100:0), day: dayId(), picks: {}, paid: false, stakes: d?.stakes || [], closed: d?.closed || [], convertedPts: d?.convertedPts || 0, ctDelta: d?.ctDelta || 0, name: d?.name ?? (QA_ROUND&&useWalletStore.getState().kind==='privy'?null:M.user.name), inviter: d?.inviter ?? null, registered: d?.registered ?? true, playKey: d?.playKey ?? null };
    saveChain(d);
  }
  // The account journal is authoritative even when it contains no picks yet.
  if(QA_ROUND && journal()){
    d.picks=dailyAnswers();
    d.paid=Object.keys(d.picks).length===5;
  }
  return d;
}
export function saveChain(d: MockChain) { try { storage().setItem(KEY(), JSON.stringify(d)); } catch { /* */ } }
export function resetDay() { const d = mockChain(); d.picks = {}; d.paid = false; saveChain(d); }

const where = () => ({ path: location.pathname, st: presetOf(location.search) });
const wait = <T>(v: T, ms = 160) => new Promise<T>((r) => setTimeout(() => r(v), ms));
const never = <T>() => new Promise<T>(() => {});
function guard(path: RegExp) { const w = where(); if (!path.test(w.path)) return ''; return w.st; }

/* ---------- builders ---------- */
const marketId = (slot: number) => String(dayId() * 5 + slot);

function cfg(): AppConfig {
  const st = where().st;
  return {
    ...(QA_ROUND ? STAGING_LEDGER :
      {network: 'kairos' as const, chainId: 1001, rpcUrl: 'https://public-en-kairos.node.kaia.io', explorer: 'https://kaiascan.io'}),
    contracts: { ct: M.token as Address, predict: '0x5064CD6b484d3A1B9a2f3A27c364370ffAa39f58', staking: '0x7879f0a137eae8e45eb670e9ac7bb08c5dfadb84' },
    params: {
      completionPoints: qaRewards().completionPoints, hitPoints: qaRewards().hitPoints, pointsPerCT: 1000, minConvertPoints: 1000, maxConvertCtPerUserPerDay: 50, referralBps: QA_ROUND ? 0 : M.invite.rate * 100,
      welcomePoints: M.invite.welcome, settleDelaySec: 3600, minStake: M.minStake, minClaim: M.minClaim, maxOpenPositions: 20,
      lockDays: [30, 90, 180, 365], tierThresholds: [1000, 10000], ratesPct: M.rates as unknown as Record<string, number[]>, playKeyTtlDays: 30,
    },
    minAppVersion: st === 'update' && /^\/system/.test(location.pathname) ? '9.0.0' : '1.0.0',
    flags: { maintenance: false, stakingPaused: false, convertPaused: false },
    krwPerCt: M.krwPerCt, userTxFeeKaia: M.fee, emailProviders: M.emailProviders, providerNames: M.providerNames,
  };
}

function frozen() { return /^hold/.test(where().st); }

function me(): Me {
  const c = mockChain(), st = where().st;
  const referral=QA_ROUND?journal()?.referral:undefined;
  const code = /^code-/.test(st) && st !== 'code-linked';
  return {
    wallet: useWalletStore.getState().address || M.user.address as Address, email: useWalletStore.getState().kind==='privy' ? useWalletStore.getState().email || '' : M.user.email, name: c.name, language: 'en', onboarded: true, registration: 'registered',
    frozen: frozen(), signedUpAt: new Date(referral?.registered ?? (code ? now() - 3.2 * 3600000 : ago(20))).toISOString(),
    referrer: QA_ROUND ? (referral?.inviter?{name:referral.inviter}:null) : st === 'code-linked' ? { name: 'dalgona' } : c.inviter ? { name: c.inviter } : code ? null : null,
    stats: { weekRank: st === 'unranked' || st === 'hold' ? null : M.around[2].rank, weekPoints: M.around[2].pts, points: points(), newAnswers: QA_ROUND ? qaResults(c.picks,c.paid).days[0]?.rows.filter(r=>!!r.answer).length||0 : 2 },
  };
}
function points() {
  const c = mockChain(), st = where().st;
  if (st === 'zero' && /wallet/.test(location.pathname)) return 0;
  if (st === 'new' && /wallet/.test(location.pathname)) return 450;
  if (st === 'short' && /convert/.test(location.pathname)) return 450;
  if (st === 'cap' && /convert/.test(location.pathname)) return 62250;
  if(QA_ROUND){
    const balance=journal()?.points??0;
    return account()==='demo'?M.user.points+balance-c.convertedPts:balance;
  }
  return M.user.points + (c.carry||0) + (c.paid ? 100 : 0) - c.convertedPts;
}

function today(): Today {
  const st = guard(/^\/(list)?$|^\/done/), c = mockChain();
  if (QA_ROUND) return qaToday(c.picks,c.paid);
  const presetAnswered: Record<string, number[]> = { partial: [1, 2], syncing: [1], slow: [1], failed: [1, 3], offline: [1, 2], reconnect: [1], reconnectfail: [1] };
  const isList = /^\/list/.test(location.pathname);
  const listPreset = isList && st !== 'fresh' && st !== 'partial0' && st !== 'hold' && st !== '' ? [1] : [];
  const fixed = st ? (isList ? listPreset : presetAnswered[st] || []) : null;
  const markets: Market[] = M.set.map((id, slot) => {
    const live = devQuestionsForDay(dayId()).today[slot];
    const q = QS[id];
    const mid = marketId(slot);
    const chain = fixed ? (fixed.includes(slot + 1) ? 2 : 0) : c.picks[mid] || 0;
    return { marketId: mid, slot, n: slot + 1, category: q.cat as Market['category'], imageUrl: st === 'noimage' && slot === 0 ? null : q.img || null, closesAt: nextOpen(), text: mockText(live,dayId()), ...(chain ? {split:TODAY_SPLIT[id]} : {}), choice: { chain: chain as 0 | 1 | 2 } };
  });
  return {
    dayId: dayId(), opensAt: dayStart(), nextOpenAt: nextOpen(),
    state: st === 'empty' ? 'empty' : st === 'closed' ? 'closed' : 'open',
    markets: st === 'empty' ? [] : markets, completed: c.paid, welcomePaid: st === 'welcome', inviterName: st === 'welcome' ? M.invite.by : null,
  };
}

function wallet(): WalletInfo {
  const c = mockChain(), st = where().st, path = location.pathname;
  const zero = st === 'zero' && /wallet|staking/.test(path);
  const personal=QA_ROUND&&useWalletStore.getState().kind==='privy';
  let ct = (personal?(journal()?.converted??0)/1000:M.user.ct) + c.ctDelta - c.stakes.reduce((a, s) => a + s.amount, 0);
  if (zero) ct = 0;
  if ((st === 'big' || st === 'review') && /staking/.test(path)) ct = 25000;
  const kaia = personal || st === 'zero' && /wallet/.test(path) ? 0 : (st === 'nokaia' || st === 'hold-nokaia') ? 0.0004 : M.user.kaia;
  return {
    address: useWalletStore.getState().address || M.user.address as Address, ct: Math.round(ct * 1e4) / 1e4, kaia, points: points(),
    staked: zero ? 0 : (personal?0:M.user.staked) + c.stakes.reduce((a, s) => a + s.amount, 0), openStakes: st === 'max20' ? 20 : (personal?0:M.stakes.length) + c.stakes.length,
    pendingHit: QA_ROUND ? null : { points: M.user.pendingHit, landsAt: todayAt(21, 40) },
    convert: { pointsPerCT: 1000, min: 1000, capLeftCt: st === 'cap' ? 0 : 50-(journal()?.spentToday??0)/1000, capPerDayCt: 50, globalCapLeft: st === 'capglobal' ? 0 : 20000, firstConvertAt: st === 'wait' || (st === 'short' && /convert/.test(path)) ? ahead(3.4) : null, paused: st === 'paused' && /convert/.test(path) },
    inviteWeek: QA_ROUND ? journal()?.referral?.week??0 : zero || st === 'new' ? 0 : M.invite.week,
  };
}
/** today's date in Korea at h:m Korean time (the product's clock), whatever the device's time zone */
function todayAt(h: number, m: number) { const k = new Date(Date.now() + 9 * 3600000); return Date.UTC(k.getUTCFullYear(), k.getUTCMonth(), k.getUTCDate(), h - 9, m); }

function positions(): Positions {
  const st = guard(/^\/stakes/), c = mockChain();
  const S = (id: string, amount: number, days: number, rate: number, start: number): Position => ({ id, amount, lockDays: days, aprPct: rate, start, end: start + days * DAY, claimed: 0, closed: false });
  const personal=QA_ROUND&&useWalletStore.getState().kind==='privy';
  let list: Position[] = personal?[]:[S('a', 1000, 90, 13, ago(21)), S('b', 500, 30, 8, ago(31))];
  if (st === 'claimable' || st === 'claim' || /^hold/.test(st)) list.unshift(S('d', 12000, 180, 20, ago(40)));
  if (st === 'unlocking') list[0] = S('u', 1000, 90, 13, now() - 90 * DAY + 6000);
  if (!st) list = c.stakes.map((s, i) => S('n' + i, s.amount, s.days, s.rate, s.start)).reverse().concat(list).filter((p) => !c.closed.includes(p.id));
  if (st === 'empty') list = [];
  return { positions: list, closed: personal?[]:[{ ...S('c', 300, 30, 8, ago(64)), closed: true, paid: 301.97 }] };
}

function ranking(week: 'current' | 'last' | number): Ranking {
  const current = weekOf(currentDayId(now()));
  const weekId = typeof week === 'number' ? week : current - (week === 'last' ? 1 : 0);
  const st = guard(/^\/ranking/), last = weekId < current;
  let rows: RankRow[] = M.ranking.map((r) => ({ rank: r.rank, name: r.name, points: r.pts, prize: r.prize }));
  if (last) rows = rows.map((r, i) => ({ ...r, points: r.points + 900 - i * 10, prize: +((1196 * M.pool.split[i]) / 100).toFixed(2) }));
  else {
    if (st === 'top10') rows[6] = { rank: 7, name: M.user.name, points: 1150, prize: 51.36, me: true };
    if (st === 'short') rows = rows.slice(0, 6);
  }
  let around: RankRow[] = M.around.slice(1, 4).map((r) => ({ rank: r.rank, name: r.name, points: r.pts, me: !!(r as { me?: boolean }).me }));
  if (last) around = around.map((r, i) => ({ ...r, rank: 30 + i, points: 1250 - i * 50 }));
  const held = st === 'hold';
  const meRank = last ? 31 : st === 'top10' ? 7 : st === 'unranked' || held ? null : M.me.rank;
  return {
    weekId, state: last ? (st === 'sent' ? 'sent' : 'final') : 'live', endsAt: weekEnd(weekId) * 1000,
    pool: { ct: last ? 1196 : M.pool.ct, players: M.pool.players, splitPct: M.pool.split },
    top: rows,
    me: { rank: meRank, points: last ? 1200 : st === 'top10' ? 1150 : M.me.pts, gap: st === 'top10' ? null : M.me.gap, prize: st === 'top10' ? 51.36 : null, held },
    around: st === 'unranked' || held || (!last && st === 'top10') ? [] : around,
    airdropTx: st === 'sent' ? '0x8c41f0a7d2be6953c1e07a4f9b25d83e61a0c7f4b9d2e8351a6f0c4d7e92b3a1' : undefined,
    lastWeek: st === 'winner' ? { rank: 4, amount: 119.6 } : null,
  };
}

function results(): Results {
  if (QA_ROUND) { const c=mockChain(); return qaResults(c.picks,c.paid); }
  const st = guard(/^\/results/);
  type MR = { q: string; c: Dir | null; out: string; at?: string; exp?: string };
  type MD = { day: number; done: boolean; total: number; pending?: number; answered?: number; rows: MR[] };
  let days = M.results as unknown as MD[];
  if (st === 'nowaiting') days = days.slice(1);
  if (st === 'noset') days = [{ day: 0, done: true, total: 100, rows: days[0].rows.map((r) => ({ ...r, out: 'wait', exp: r.exp || '16:00' })) }];
  const hm = (s?: string) => { if (!s) return undefined; const [h, m] = s.split(':').map(Number); return todayAt(h, m); };
  // A day's answers fall on the next date (the one its titles name); one read before 09:00 KST falls a date later still.
  const exp = (s: string | undefined, day: number) => {
    if (!s) return undefined;
    const [h, m] = s.split(':').map(Number);
    // A mock day starts at 09:00 KST, even when the device clock has passed midnight.
    return nextOpen() - day * DAY + ((h + 15) % 24 * 60 + m) * 60_000;
  };
  const inv = M.invite.days as unknown as Record<string, { pts: number; n: number }>;
  const out: ResultDay[] = (st === 'empty' ? [] : days).map((g) => ({
    dayId: dayId() - g.day, date: dayStart()-g.day*DAY, answered: g.answered ?? 5, completed: g.done, points: g.total, pendingPoints: g.pending || 0,
    inviteBonus: st === 'noset' || !inv[g.day] ? undefined : { points: inv[g.day].pts, friends: inv[g.day].n },
    rows: g.rows.map((r): ResultRow => {
      const q = QS[r.q], rules = (M.pastRules as unknown as Record<string, string[]>)[r.q];
      const tx = text(r.q);
      if (rules) (['en', 'ko', 'ja'] as Lang[]).forEach((l, i) => { tx[l] = { ...tx[l], rule: tx[l].rule || rules[i] }; });
      const split = g.day === 0 && r.c ? TODAY_SPLIT[r.q] : undefined;
      return { marketId: r.q, category: q.cat as Market['category'], text: tx, choice: r.c, outcome: r.out as ResultRow['outcome'], expectedAt: exp(r.exp, g.day), landsAt: hm(r.at), setAt: ago(g.day), answer: r.out === 'miss' ? (r.c === 'r' ? 'l' : 'r') : r.c || undefined, ...(split ? { split } : {}) };
    }),
  }));
  if (!st) {
    const idx = out.findIndex(d => d.dayId === dayId());
    if (idx >= 0) {
      const chain = mockChain(), day = out[idx];
      day.rows = day.rows.flatMap((row, i) => {
        const c = chain.picks[marketId(i)];
        return !c ? [] : [{ ...row, text: mockText(devQuestionsForDay(dayId()).today[i],dayId()), choice:c===1?'l':'r',
          split: TODAY_SPLIT[M.set[i]], expectedAt:nextOpen()+devQuestionsForDay(dayId()).today[i].resolveAfterMin*60_000, answer:undefined, outcome:'wait' as const }];
      });
      day.answered = day.rows.length;
      day.completed = chain.paid;
      day.points = chain.paid ? 100 : 0;
      if (!day.answered) out.splice(idx,1);
    }
  }
  if(location.pathname==='/rewards') {
    const chain=mockChain();
    for(const [id,done] of Object.entries(chain.past||{})){
      const existing=out.find(d=>d.dayId===Number(id));
      if(existing) existing.completed=done;
      else out.push({dayId:Number(id),date:Number(id)*DAY,answered:done?5:0,completed:done,points:done?100:0,pendingPoints:0,rows:[]});
    }
  }
  return { summary: { week: { points: M.week.pts, hits: M.week.hits, answered: M.week.answered }, all: { points: M.all.pts, hitRate: M.all.rate }, pending: { points: M.user.pendingHit, landsAt: todayAt(21, 40) } }, days: out, nextCursor: st === 'empty' ? null : 'more' };
}
const moreDay: ResultDay = (() => {
  const rows: [string, Dir, string][] = [['p5', 'r', 'hit'], ['p2', 'r', 'hit'], ['p6', 'l', 'miss'], ['p7', 'r', 'miss'], ['p3', 'l', 'miss']];
  return { dayId: 0, date: 0, answered: 5, completed: true, points: 200, pendingPoints: 0, rows: rows.map(([q, c, out]) => ({ marketId: q, category: QS[q].cat as Market['category'], text: text(q), choice: c, outcome: out as ResultRow['outcome'] })) };
})();

function invite(): InviteInfo {
  const st = guard(/^\/invite/), V = M.invite;
  return {
    code: V.code, link: QA_ROUND ? location.origin+'/i/'+V.code : V.link, linkShort: QA_ROUND ? location.host+'/i/'+V.code : V.linkShort, referralBps: V.rate * 100, welcomePoints: V.welcome,
    stats: { joined: st === 'empty' ? 0 : V.joined, firstDay: 3, bonusTotal: st === 'empty' ? 0 : V.total, bonusWeek: st === 'empty' ? 0 : V.week },
    friends: st === 'empty' ? [] : V.friends.map((f) => ({ name: f.name, state: f.st as 'joined' | 'first', points: f.pts })),
  };
}

/* ---------- the data room (platform/shared/src/dataRoom.ts): closed days only, built from the dev question sets ---------- */
/** today's live split on the player's own picks (shown once the pick is sent); q2 is still under the minimum */
const TODAY_SPLIT: Record<string, DataSplit> = {
  q1: { players: 642, rightShare: 61, topRightShare: 68 },
  q2: { players: 18, rightShare: null, topRightShare: null },
  q3: { players: 588, rightShare: 44, topRightShare: 39 },
  q4: { players: 515, rightShare: 50, topRightShare: 57 },
  q5: { players: 601, rightShare: 73, topRightShare: 64 },
};
/** [players, right share, top right share, outcome, Polymarket right price] per slot; null outcome = not answered yet */
type DR = [number, number | null, number | null, DataSide | null, number?];
const DATA_DAYS: { back: number; pool: 'yesterday' | 'earlier' | 'today'; rows: DR[] }[] = [
  // closed this morning: answers mostly still to come; a Polymarket line above, a Counting row, a 50:50 row, one below
  { back: 1, pool: 'yesterday', rows: [[1284, 62, 71, null, 55], [22, null, null, null], [903, 50, 58, null], [1102, 42, 35, 1, 30], [1250, 71, 66, null]] },
  { back: 2, pool: 'earlier', rows: [[1410, 64, 70, 2], [1388, 55, 48, 1], [1205, 31, 27, 1, 39], [1342, 58, 61, 2, 58], [1190, 47, null, 2]] },
  { back: 3, pool: 'today', rows: [[1167, 68, 74, 2, 69], [1093, 39, 33, 1], [26, null, null, 2], [1220, 57, 60, 1], [1301, 81, 85, 2]] },
  // the second page
  { back: 4, pool: 'yesterday', rows: [[998, 59, 63, 2], [1012, 35, 30, 1], [976, 52, 55, 2], [1044, 66, 72, 1, 61], [1003, 45, 41, 1]] },
  { back: 5, pool: 'earlier', rows: [[871, 73, 79, 2], [902, 40, 38, 1], [866, 61, 57, 2], [911, 50, 52, 1], [889, 56, 60, 2]] },
];
function dataDay(d: (typeof DATA_DAYS)[number]): DataDay {
  const id = dayId() - d.back, set: DevQuestion[] = devQuestionsForDay(id)[d.pool];
  const markets = d.rows.map(([players, right, top, outcome, pm], slot): DataMarket => {
    const q = set[slot % set.length], tx = mockText(q,id);
    const txt = (l: Lang) => ({ title: tx[l].title, a: tx[l].left, b: tx[l].right });
    const shown = players >= DATA_MIN_PLAYERS ? right : null;
    const larger: DataSide | null = shown === null || shown === 50 ? null : shown > 50 ? 2 : 1;
    return {
      marketId: String(id * 5 + slot), slot, category: q.category, text: { en: txt('en'), ko: txt('ko'), ja: txt('ja'), vi: txt('vi') },
      split: { players, rightShare: shown, topRightShare: shown === null || players < DATA_MIN_TOP_PLAYERS * 5 ? null : top },
      ...(pm === undefined ? {} : { outside: { source: 'polymarket' as const, url: 'https://polymarket.com/event/' + q.key, rightPrice: pm, takenAt: (id + 1) * 86400 } }),
      outcome, crowdRight: outcome === null || larger === null ? null : outcome === larger,
    };
  });
  return { dayId: id, closedAt: (id + 1) * 86400, markets };
}
function dataRoom(page: 0 | 1): DataRoom {
  const st = guard(/^\/data/);
  if (st === 'empty') return { crowd: { rightPercent: null, questions: 0 }, days: [], nextCursor: null };
  const all = DATA_DAYS.map(dataDay);
  const judged = all.flatMap((d) => d.markets).filter((m) => m.crowdRight !== null);
  const right = judged.filter((m) => m.crowdRight).length;
  return {
    crowd: { rightPercent: judged.length ? Math.round((right / judged.length) * 100) : null, questions: judged.length },
    days: page === 0 ? all.slice(0, 3) : all.slice(3),
    nextCursor: page === 0 ? 'p2' : null,
  };
}

/* which query is the screen's main read, for the loading and error presets */
const MAIN: Record<string, RegExp> = { data: /^\/data/, today: /^\/(list)?$/, results: /^\/results/, ranking: /^\/ranking/, positions: /^\/stakes/, invite: /^\/invite/, wallet: /^\/(staking|convert|withdraw|deposit)$/ };
function gate<T>(name: string, v: () => T, ms?: number): Promise<T> {
  if (QA_ROUND && ['today','results','data','wallet','me'].includes(name)) return getRound().then(async()=>{
    if(account()!=='pending'&&(!journal()?.referral||(name==='today'&&account()!=='demo')))await syncJournal(undefined,true);
    return v();
  });
  const w = where();
  if (w.st === 'loading' && (MAIN[name]?.test(w.path) || name === 'wallet' && w.path !== '/profile')) return never();
  if (w.st === 'error' && MAIN[name]?.test(w.path)) return new Promise((_, rej) => setTimeout(() => rej(new ApiError('NETWORK', 'mock error')), 120));
  return wait(v(), ms);
}

export const mockApi: Api & { moreResults(): ResultDay; inviteKnown: Record<string, string>; selfCode: string } = {
  config: () => wait(cfg(), 20),
  emailCheck: async (email) => {
    const dom = (email.split('@')[1] || '').toLowerCase();
    return wait({ allowed: M.emailProviders.includes(dom), reason: M.emailProviders.includes(dom) ? undefined : 'provider', supportedProviders: M.emailProviders }, 300);
  },
  createSession: async (code) => {
    const c = mockChain();
    if (code && M.invite.known[code as keyof typeof M.invite.known]) c.inviter = M.invite.known[code as keyof typeof M.invite.known];
    saveChain(c);
    return wait(sessionState(), 400);
  },
  session: () => wait(sessionState(), 200),
  me: () => gate('me', me),
  patchMe: async (p) => { const c = mockChain(); if (p.name !== undefined) c.name = p.name; saveChain(c); return wait(me(), 200); },
  today: () => gate('today', today, 180),
  invite: async () => {
    if(!QA_ROUND)return gate('invite',invite);
    const info=await post<Omit<InviteInfo,'link'|'linkShort'>>(account(),{action:'invite'});
    const path='/i/'+info.code;
    return {...info,link:location.origin+path,linkShort:location.host+path};
  },
  inviteLookup: async (code) => {
    if(QA_ROUND)return /^[PD][A-F0-9]{7}$/.test(code)
      ? post<{valid:boolean;inviterName?:string}>(account(),{action:'inviteLookup',code}):{valid:false};
    const known = M.invite.known as Record<string, string>;
    return wait(known[code] ? { valid: true, inviterName: known[code] } : { valid: false }, 500);
  },
  inviteRedeem: async (code) => {
    if(QA_ROUND){
      const result=await post<{status:'linked';inviterName:string}>(account(),{action:'inviteRedeem',code});
      await syncJournal().catch(()=>undefined);
      return result;
    }
    const known = M.invite.known as Record<string, string>;
    await wait(null, 500);
    if (code.length < 6) throw new ApiError('INVITE_SHORT', 'short');
    if (code === M.invite.self || code === M.invite.code && /^\/profile/.test(location.pathname)) throw new ApiError('INVITE_OWN', 'own');
    if (!known[code]) throw new ApiError('INVITE_UNKNOWN', 'unknown');
    const c = mockChain(); c.inviter = known[code]; saveChain(c);
    return { status: 'linked', inviterName: known[code] };
  },
  results: (cursor) => cursor && !QA_ROUND ? wait({ summary: results().summary, days: [{ ...moreDay, dayId: dayId() - 3, date: ago(3) }], nextCursor: null }, 300) : gate('results', results),
  ranking: (week) => gate('ranking', () => ranking(week)),
  wallet: () => gate('wallet', wallet),
  stakingQuote: async (amount, lock) => {
    const tier = amount >= 10000 ? 2 : amount >= 1000 ? 1 : 0, r = (M.rates as unknown as Record<string, number[]>)[lock][tier];
    const st = where().st;
    return { tier, aprPct: r, interest: (amount * r / 100) * lock / 365, capacityLeft: st === 'full' ? 300 : st === 'fullnone' ? 0 : 1e9 };
  },
  positions: () => gate('positions', positions),
  sponsor: async () => wait({ txHash: '0x' + Math.random().toString(16).slice(2).padEnd(64, '0').slice(0, 64), action: 'mock' }, 350),
  tx: async (hash) => ({ hash, status: 'mined' }),
  getDataRoom: (cursor) => QA_ROUND ? gate('data',qaData) : (cursor ? wait(dataRoom(1), 300) : gate('data', () => dataRoom(0), 220)),
  moreResults: () => moreDay,
  inviteKnown: M.invite.known as Record<string, string>,
  selfCode: M.invite.self,
};
function sessionState(): SessionState {
  const c = mockChain();
  return { registration: 'registered', frozen: frozen(), playKey: c.playKey, invite: { code: M.invite.code, linkedTo: c.inviter }, isNew: true };
}

export const DESIGN = M;
