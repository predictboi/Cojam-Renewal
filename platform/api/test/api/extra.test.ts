import { beforeEach, afterEach, describe, expect, it } from 'vitest';
import { createTestDb } from './helpers.ts';
import { sql } from '../../src/db/index.ts';
import { createExtra } from '../../src/extra.ts';
import { balance } from '../../src/activityLedger.ts';
import { currentDayId } from '../../../shared/src/time.ts';

const H = 3600000,
  day = Date.parse('2027-01-02T00:00:00Z'),
  id = 'x' + day;
const alice = '0x' + 'a'.repeat(40),
  bob = '0x' + 'b'.repeat(40);
const sourceUrl = 'https://example.org/final';
const text = Object.fromEntries(
  ['ko', 'ja', 'vi', 'en'].map((lang) => [
    lang,
    { title: 'Fixture ' + lang, rule: 'Win', settle: 'Later', left: 'No', right: 'Yes' },
  ])
);
const market = {
  text,
  sourceUrl,
  source: 'Fixture',
  category: 'sports',
  symbol: 'EPL',
  threshold: 0,
  t: day + 2 * H,
  at: day + 3 * H,
};
const pick = { action: 'pick', side: 2, id, expectedReward: 15 };
const proof = { value: 1, sources: [{ url: sourceUrl, sha256: 'a'.repeat(64) }] };
let now: number, t: Awaited<ReturnType<typeof createTestDb>>;
const run = (read = async () => proof) => createExtra(t.db, { now: () => now, pool: async () => [market], observe: read });
beforeEach(async () => {
  t = await createTestDb();
  now = day;
  await sql`INSERT INTO user_days(wallet,day_id,answered,completed) VALUES(${alice},${currentDayId(now)},5,true)`.execute(t.db);
  await Promise.all([run().sweep(), run().sweep()]);
});
afterEach(async () => t?.drop());

describe('extra predictions', () => {
  it('requires indexed completion, rejects client-supplied rewards and records one immutable answer', async () => {
    const x = run();
    await expect(x.handle(bob, pick)).rejects.toMatchObject({ status: 403 });
    await expect(x.handle(alice, { ...pick, wallet: bob })).rejects.toMatchObject({ status: 400 });
    await expect(x.handle(alice, { ...pick, expectedReward: 1 })).rejects.toMatchObject({ status: 409 });
    await Promise.all([x.handle(alice, pick), x.handle(alice, pick)]);
    await expect(x.handle(alice, { ...pick, side: 1 })).rejects.toMatchObject({ status: 409 });
    expect(await x.handle(alice, { action: 'feed', thread: id })).toMatchObject({
      points: 0,
      stats: { today: 1, hits: 0 },
      items: [{ choice: 2, answer: null, count: 1, yes: 1, reward: 15 }],
    });
    expect(await x.handle(bob, { action: 'history' })).toEqual([]);
    expect(await x.handle(bob, { action: 'feed' })).toMatchObject({
      items: [{ choice: null, count: 0 }],
      stats: { nextReward: 0 },
    });
  });
  it('checks the cutoff and retains discussion ownership and privacy', async () => {
    const x = run();
    await x.handle(alice, pick);
    await sql`INSERT INTO user_days(wallet,day_id,answered,completed) VALUES(${bob},${currentDayId(now)},5,true)`.execute(t.db);
    now = market.t - 600000;
    await expect(x.handle(bob, pick)).rejects.toMatchObject({ status: 409 });
    await expect(x.handle(bob, { action: 'comment', id, text: 'unsolicited' })).rejects.toMatchObject({ status: 403 });
    const feed = await x.handle(alice, { action: 'comment', thread: id, id, text: 'My reasoning' });
    expect(feed).toMatchObject({ items: [{ comments: [{ mine: true, body: 'My reasoning' }] }] });
    expect(JSON.stringify(feed)).not.toContain(alice);
    await expect(x.handle(alice, { action: 'comment', id, text: 'My reasoning' })).rejects.toMatchObject({ status: 429 });
  });
  it('waits for delayed evidence and retries concurrently without duplicating rewards', async () => {
    const x = run(async () => {
      throw Error('not_final');
    });
    await x.handle(alice, pick);
    now = market.at;
    await x.sweep();
    await run().sweep();
    expect(await x.handle(alice, { action: 'history' })).toMatchObject([{ answer: null, amount: 0 }]);
    now += 300000;
    await Promise.all([run().sweep(), run().sweep()]);
    await run().sweep();
    expect(await x.handle(alice, { action: 'history' })).toMatchObject([{ answer: 2, amount: 15, value: 1 }]);
    expect(await balance(t.db, alice)).toBe(15);
  });
  it('rolls back a conflicting payout, then recovers the original evidence after timeout', async () => {
    const x = run();
    await x.handle(alice, pick);
    await sql`INSERT INTO activity_ledger(wallet,event,delta) VALUES(${alice},${'extra/' + id},5)`.execute(t.db);
    now = market.at;
    await expect(x.sweep()).rejects.toMatchObject({ status: 500 });
    expect((await sql`SELECT answer FROM extra_questions`.execute(t.db)).rows).toEqual([{ answer: null }]);
    await sql`DELETE FROM activity_ledger`.execute(t.db);
    now += 25 * H;
    await run(async () => {
      throw Error('not_final');
    }).sweep();
    expect(await balance(t.db, alice)).toBe(15);
    expect(await x.handle(alice, { action: 'history' })).toMatchObject([{ answer: 2, amount: 15 }]);
  });
  it('voids missing and invalid observations instead of awarding the opposite side', async () => {
    const x = run(async () => ({ ...proof, value: NaN }));
    await x.handle(alice, { ...pick, side: 1 });
    now = market.at;
    await x.sweep();
    now += 24 * H;
    await run().sweep();
    expect(await x.handle(alice, { action: 'history' })).toMatchObject([{ answer: 0, amount: 0 }]);
    expect(await balance(t.db, alice)).toBe(0);
  });

  it('serializes picks across tier changes and follows the daily UTC reset', async () => {
    const x = run();
    await sql`INSERT INTO extra_questions (id,event,market,published,closes,due)
      SELECT 'x'||(${day}::bigint+i),'sim/'||i,${JSON.stringify(market)}::jsonb,${day}::bigint,
        ${day + 25 * H}::bigint,${day + 26 * H}::bigint FROM generate_series(1,25) i`.execute(t.db);
    const choose = (i: number, expectedReward: number) => x.handle(alice, { ...pick, id: 'x' + (day + i), expectedReward });
    for (let i = 1; i <= 4; i++) await choose(i, 15);
    const pair = await Promise.allSettled([choose(5, 15), choose(6, 15)]);
    expect(pair.filter((p) => p.status === 'fulfilled')).toHaveLength(1);
    await choose(pair[0].status === 'fulfilled' ? 6 : 5, 10);
    for (let i = 7; i <= 24; i++) await choose(i, i <= 10 ? 10 : 5);
    await expect(choose(25, 5)).rejects.toMatchObject({ status: 409 });
    expect(await x.handle(alice, { action: 'feed' })).toMatchObject({ stats: { today: 24, nextReward: 0 } });
    now += 24 * H;
    await expect(choose(25, 15)).rejects.toMatchObject({ status: 403 });
    await sql`INSERT INTO user_days(wallet,day_id,answered,completed) VALUES(${alice},${currentDayId(now)},5,true)`.execute(
      t.db
    );
    expect(await choose(25, 15)).toMatchObject({ stats: { today: 1, total: 25 } });
  });
});
