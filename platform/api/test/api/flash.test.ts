import { randomUUID } from 'node:crypto';
import { beforeAll, afterAll, beforeEach, test, expect } from 'vitest';
import { createTestDb } from './helpers.ts';
import { currentDayId } from '../../../shared/src/time.ts';
import { createFlash, type FlashFeed } from '../../src/flash.ts';
import { balance, post } from '../../src/activityLedger.ts';
import { sql } from '../../src/db/index.ts';

let kit: Awaited<ReturnType<typeof createTestDb>>;
const player = '0x'+'a'.repeat(40);
const other = '0x'+'b'.repeat(40);
let t: number;
beforeAll(async () => { kit = await createTestDb(); });
afterAll(async () => { await kit.drop(); });
beforeEach(async () => {
  t = Date.parse('2027-01-04T10:00:00Z');
  await sql`TRUNCATE flash_positions,activity_ledger,user_days,mission_claims`.execute(kit.db);
  await sql`INSERT INTO users(privy_user_id,wallet,registration)
    VALUES ('privy-one',${player},'registered'),('privy-two',${other},'registered') ON CONFLICT DO NOTHING`.execute(kit.db);
  await sql`INSERT INTO user_days(wallet, day_id, completed, answered)
    VALUES (${player},${currentDayId(t)},true,5)`.execute(kit.db);
  await sql`INSERT INTO mission_claims VALUES (${player},'weekly',100,now())`.execute(kit.db);
});
function fixture(overrides: Partial<FlashFeed> = {}) {
  const watched = new Set<string>();
  const feed: FlashFeed = {
    quote: async () => ({ price: '100', at: t, source: 'test' }),
    sampleAtOrAfter: (_, at) => ({ price: '101.20', at, source: 'test' }),
    hold: a => { watched.add(a.symbol); },
    demand() {}, stop() {}, glance: async () => {}, latest: () => null, series: () => [],
    status: () => ({ open: true, reason: null }), ...overrides,
  };
  const api = createFlash(kit.db, { clock: () => t, feed });
  return { ...api, watched, state: async (user=player) => {
    const result = await api.handle(user, { action:'flash', selected:'btc', multi:true });
    if (Array.isArray(result)) throw Error('Unexpected ranks');
    return result;
  }};
}
const start = (symbols=['btc'], stake=25) => ({ action:'flashStart', requestId:randomUUID(), stake,
  picks:symbols.map(asset => ({ asset, direction:'UP' })) });

test('daily gate, strict trusted input, stale quotes, rollback of multi-asset reservations',async () => {
  const { handle, state } = fixture({ quote: async a => ({ at:t-(a.id==='eth'?1501:0), price:'100', source:'test' }) });
  expect((await state(other)).config.enabled).toBe(false);
  await expect(handle(other,start())).rejects.toMatchObject({ code:'FORBIDDEN' });
  for (const invalid of [{...start(), price: 42}, {...start(), wallet: other}, start(['btc','btc']),
    start(['invalid']), start(['btc'],10.5), start(['sol'],101), {...start(),picks:[]}]) {
    await expect(handle(player,invalid)).rejects.toMatchObject({ code:'BAD_REQUEST' });
  }
  await expect(handle(player,start(['btc','eth']))).rejects.toMatchObject({ code:'MARKET_CLOSED' });
  expect(await state()).toMatchObject({ points:100, rounds:[], config:{ enabled:true, spentStake:0 } });
});

test('retry is idempotent across processes, a conflicting replay fails and independent workers credit once',async () => {
  const api = fixture(), node = fixture(), worker = fixture(), input = start(['btc','eth']);
  await Promise.all([api.handle(player,input),node.handle(player,input)]);
  await expect(api.handle(player,{...input,stake:26})).rejects.toMatchObject({ code:'CONFLICT' });
  await expect(api.handle(player,start(['btc']))).rejects.toMatchObject({ code:'CONFLICT' });
  expect(await api.state()).toMatchObject({ points:50, config:{ spentStake:50 } });
  await worker.sweep();
  expect([...worker.watched].sort()).toEqual(['BTC','ETH']);
  t+=60000;
  await Promise.all([worker.sweep(), fixture().sweep()]);
  await api.handle(player,input);
  const result=await api.state();
  expect(result.rounds).toHaveLength(2);
  expect(result.points).toBe(150);
  expect(result.rounds.every(r => r.status==='WON' && r.payout===50)).toBe(true);
  const ranks = await api.handle(player,{ action:'flashRanks', period:'day' });
  expect(ranks).toMatchObject([{ rank:1, mine:true, n:2, net:50, wins:2 }]);
  expect(JSON.stringify(ranks)).not.toContain(player);
  t+=86400001;
  expect(await api.handle(other,{ action:'flashRanks', period:'day' })).toEqual([]);
  expect(await api.handle(other,{ action:'flashRanks', period:'all' })).toMatchObject([{mine:false}]);
  expect((await api.state()).config.enabled).toBe(false);
});

test('cross-market concurrent spends cannot overdraw the same wallet',async () => {
  const { handle, state }=fixture();
  const results = await Promise.allSettled([handle(player,start(['eth'],75)),handle(player,start(['btc'],75))]);
  expect(results.filter(r=>r.status==='fulfilled')).toHaveLength(1);
  const current = await state();
  expect(current.points).toBe(25);
  expect(current.rounds).toHaveLength(1);
});

test('one switch only, wrong owner rejected, last 15 seconds locked, fees do not double debit',async () => {
  const { handle,state,sweep }=fixture();
  await handle(player,start(['btc','eth']));
  const [a,b]=(await state()).rounds;
  const flip = { action:'flashFlip', id:a.id };
  await expect(handle(other,flip)).rejects.toMatchObject({ code:'NOT_FOUND' });
  t+=3000;
  const results=await Promise.allSettled([handle(player,flip),handle(player,flip)]);
  expect(results.filter(r=>r.status==='fulfilled')).toHaveLength(1);
  const active=await state();
  expect(active.points).toBe(50);
  expect(active.rounds.find(r=>r.id===a.id)).toMatchObject({ stake:23, feePaid:2, direction:'DOWN' });
  t+=42000;
  await expect(handle(player,{...flip,id:b.id})).rejects.toMatchObject({ code:'CONFLICT' });
  t+=15000;await sweep();
  expect((await state()).rounds.find(r=>r.id===a.id)?.status).toBe('LOST');
  expect(await balance(kit.db,player)).toBe(100);
});

test('invalid observations wait, missing feed and ties refund once even after a restart',async () => {
  const { handle,state }=fixture();
  await handle(player,start(['btc','eth','sol']));
  const worker=fixture({sampleAtOrAfter:(symbol,end)=>({ price:symbol==='ETH'?'100':'-8',at:end,source:'test' })});
  t+=60000;await worker.sweep();
  const mid=await state();
  expect(mid.points).toBe(50);
  expect(mid.rounds.find(r=>r.asset==='eth')?.refundReason).toBe('TIE');
  expect(mid.rounds.filter(r=>r.status==='OPEN')).toHaveLength(2);
  await fixture({sampleAtOrAfter:(_,end)=>({price:'90',at:end+1,source:'future'})}).sweep();
  expect(await balance(kit.db,player)).toBe(50);
  t+=60001;
  const cold=fixture({sampleAtOrAfter:()=>null});
  await cold.sweep();await cold.sweep();
  expect((await state()).rounds.every(r=>r.status==='REFUNDED')).toBe(true);
  expect(await balance(kit.db,player)).toBe(100);
});

test('a conflicting payout rolls back the whole transition',async () => {
  const { handle,state,sweep }=fixture();
  await handle(player,start(['btc','eth']));
  const id=(await state()).rounds[0].id;
  await post(kit.db,player,'flash/payout/'+id,50);
  t+=60000;
  await expect(sweep()).rejects.toMatchObject({code:'23505'});
  const after=await state();
  expect(after.rounds.every(r=>r.status==='OPEN')).toBe(true);
  expect(after.points).toBe(100);
});
