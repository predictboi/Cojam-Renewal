// Real Fastify handlers, worker, indexer, PostgreSQL and CojamPredict on a loopback Hardhat chain.
// Mocked Privy authentication and fixed outcomes are deliberate: this tests arithmetic, not live feeds.
// No token, test identity, private key or request header is written to the optional aggregate report.
import { writeFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { createWalletClient, http, parseEther } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { sql } from 'kysely';
import { dayEnd, dayIdOf, weekOf } from '../../../shared/src/time.ts';
import { buildApp } from '../../src/server/app.ts';
import { createChainClients, createChainReader } from '../../src/chain/index.ts';
import { CategoryIllustrationGenerator } from '../../src/ai/images.ts';
import { FakeProvider } from '../../src/ai/fake.ts';
import { DEFAULT_SETTINGS, type JobContext } from '../../src/jobs/context.ts';
import { publishDay, settleSweep } from '../../src/jobs/markets.ts';
import { processRegistrations, readPlayer } from '../../src/jobs/registration.ts';
import { Indexer } from '../../src/indexer/indexer.ts';
import { Alerts } from '../../src/worker/alerts.ts';
import { cojamPredictAbi, chainNow } from '../../src/worker/chain.ts';
import { silentLogger } from '../../src/worker/log.ts';
import { OperatorSender } from '../../src/worker/sender.ts';
import type { WDb } from '../../src/worker/db.ts';
import { auth, createTestDb, stubVerifier, testConfig, testUser } from '../api/helpers.ts';
import { deploy, postgresAvailable, rpc, startHardhat, warpTo } from './helpers/env.ts';

const coins = ['BTC', 'ETH', 'SOL', 'XRP', 'DOGE'];
const outcomes = [1, 2, 1, 2, 1];
const answers = (i: number) => coins.map((_, slot) => 1 + (((i + 1) >> slot) & 1));
const expectedHits = (i: number) => answers(i).filter((a, s) => a === outcomes[s]).length;

test.skipIf(await postgresAvailable() !== null)('30 wallet registrations, 150 votes, retries, referral credits, settlement and independent mission balances', async () => {
  const node = await startHardhat();
  const t = await createTestDb().catch(e => { node.stop(); throw e; });
  let app: Awaited<ReturnType<typeof buildApp>> | undefined;
  try {
    const d = await deploy(node.url);
    expect(await d.client.getChainId()).toBe(31337);
    const db = t.db as unknown as WDb;
    const config = testConfig({ NETWORK: 'local', CHAIN_ID: '31337', KAIA_RPC_URL: node.url, CT_ADDRESS: d.ct, PREDICT_ADDRESS: d.predict, STAKING_ADDRESS: d.staking });
    const clients = createChainClients(config);
    expect(clients.rpcUrls).toEqual([node.url]);
    const chain = createChainReader(clients);
    const users = Array.from({ length: 30 }, (_, i) => testUser('localqa' + i));
    expect(new Set(users.map(u => u.wallet)).size).toBe(30);
    const verifier = stubVerifier(new Map(users.map(u => [u.token, u])));
    let now = await chainNow(d.client);
    const sender = new OperatorSender(d.client, d.operator, db, silentLogger, { chainId: 31337, receiptTimeoutMs: 10000, receiptPollMs: 50 });
    const contracts = { predict: d.predict, staking: d.staking, ct: d.ct };
    const ctx: JobContext = { db, contracts, sender, client: d.client, alerts: new Alerts(db, silentLogger, []), log: silentLogger, ai: new FakeProvider(), adapters: [],
      images: { generator: new CategoryIllustrationGenerator(), store: null }, settings: { ...DEFAULT_SETTINGS, aiEnabled: false }, now: () => now };
    const indexer = new Indexer(db, d.client, { ...contracts, deployBlock: d.deployBlock, range: 50, minRange: 5, confirmations: 0 }, silentLogger);
    const sync = async () => { now = await chainNow(d.client); await indexer.catchUp(100); };
    const warp = async (ts: number) => { await warpTo(node.url, ts); now = ts; };
    app = await buildApp({ db: t.db, config, chain, rpc: clients.rpc, userAuth: verifier, adminAuth: null, devAuth: null, feePayer: null, now: () => now * 1000, version: 'test' });
    const call = async (i: number, url: string, payload?: Record<string, unknown>) => {
      const r = await app!.inject({ method: payload ? 'POST' : 'GET', url: '/v1/' + url, payload, headers: { ...auth(users[i]), 'x-device-id': 'device-qa-' + i }, remoteAddress: '192.0.2.' + (i + 1) });
      return r.json();
    };

    let day = dayIdOf(now) + 1;
    while (day % 7 !== 4)
      day++; // next Monday UTC, preventing a rollover of this test's ranking week
    const close = dayEnd(day);
    const resolve = close + 12 * 3600;
    await warp(close - 6 * 3600 - 600);
    expect((await call(0, 'session', {})).registration).toBe('pending');
    expect((await processRegistrations(ctx)).registered).toHaveLength(1);

    // Regression: the worker must write the mined block time before the index catches up.
    const reg = await readPlayer(ctx, users[0].wallet);
    const first = await db.selectFrom('users').select(['registered_at', 'registration']).where('wallet', '=', users[0].wallet).executeTakeFirstOrThrow();
    expect(first.registration).toBe('registered');
    expect(first.registered_at?.getTime()).toBe(reg.registeredAt * 1000);
    expect((await call(0, 'session')).invite.enterCodeUntil).toBe(reg.registeredAt + 86400);
    await sync();

    const code = (await call(0, 'invite')).code;
    expect((await call(0, 'invite/redeem', { code })).error.code).toBe('INVITE_OWN');
    for (let i = 1; i < 30; i++) {
      const registration = await call(i, 'session', i < 28 ? { inviteCode: code } : {});
      expect(registration.registration).toBe('pending');
      if (i < 28)
        expect(registration.inviteResult.status).toBe('queued');
    }

    // Simulate the RPC losing the block lookup after a successful transaction.
    // The request stays mined and the indexer restores the registration timestamps.
    const unavailable = { ...ctx.client, getBlock: async () => { throw new Error('block unavailable'); } };
    expect((await processRegistrations({ ...ctx, client: unavailable })).registered).toHaveLength(29);
    const countRegistrations = async (status: 'pending' | 'registered') =>
      (await db.selectFrom('users').select('wallet').where('registration', '=', status).execute()).length;
    expect(await countRegistrations('pending')).toBe(29);
    expect((await db.selectFrom('registration_requests').where('status', '=', 'mined').select('wallet').execute())).toHaveLength(30);
    await sync();
    expect(await countRegistrations('registered')).toBe(30);

    const ref = () => call(28, 'invite/redeem', { code });
    const race = await Promise.all([ref(), ref()]);
    expect(race.filter(x => x.status === 'linked')).toHaveLength(1);
    expect(race.filter(x => x.error?.code === 'INVITE_ALREADY_LINKED')).toHaveLength(1);
    expect((await processRegistrations(ctx)).linked).toEqual([users[28].wallet]);
    await sync();
    expect((await call(0, 'invite/redeem', { code: (await call(1, 'invite')).code })).error.code).toBe('INVITE_LIMIT');
    expect((await call(0, 'invite')).stats).toMatchObject({ friendsJoined: 28, friendsFirstDayDone: 0, bonusLifetime: 0 });

    // The live contract closes on UTC day boundaries. Publish this local test set exactly 6 hours
    // before its own boundary, preserving production 24-hour semantics and the 12-hour price gap.
    for (const [slot, symbol] of coins.entries()) {
      const question = { title: symbol + ' / USDT above its opening price?', left: 'No', right: 'Yes', rule: 'Fixed test outcome', settle: '12:00 UTC' };
      await db.insertInto('markets').values({ market_id: day * 5 + slot, day_id: day, slot, category: 'Crypto', status: 'scheduled', kind: 'continuous',
        closes_at: new Date(close * 1000), resolves_at: new Date(resolve * 1000), observes_at: new Date(resolve * 1000),
        content: JSON.stringify({ en: question, ko: question, ja: question }), sources: JSON.stringify([{ name: 'Local fixture', url: 'https://example.invalid/' + symbol }]) }).execute();
    }
    await warp(close - 6 * 3600 - 1);
    await rpc(node.url, 'evm_setNextBlockTimestamp', [close - 6 * 3600]);
    expect(await publishDay(ctx, day)).toBe('published');
    await sync();
    const publication = await db.selectFrom('markets').select('create_tx').where('day_id', '=', day).executeTakeFirstOrThrow();
    const receipt = await d.client.getTransactionReceipt({ hash: publication.create_tx as `0x${string}` });
    const opened = Number((await d.client.getBlock({ blockHash: receipt.blockHash })).timestamp);
    expect(close - opened).toBe(21600);

    for (let i = 0; i < 30; i++) {
      const user = users[i], account = privateKeyToAccount(user.key);
      await rpc(node.url, 'hardhat_setBalance', [user.wallet, '0x' + parseEther('1').toString(16)]);
      const wallet = createWalletClient({ account, chain: clients.chain, transport: http(node.url) });
      for (const [slot, choice] of answers(i).entries()) {
        const hash = await wallet.writeContract({ address: d.predict, abi: cojamPredictAbi, functionName: 'predict', args: [BigInt(day * 5 + slot), choice] } as never);
        expect((await d.client.waitForTransactionReceipt({ hash })).status).toBe('success');
      }
      if (i === 28) {
        await sync();
        expect((await call(0, 'today')).markets[0].split).toMatchObject({ players: 29, rightShare: null, topRightShare: null });
        expect((await call(29, 'today')).markets[0].split).toBeUndefined();
      }
    }
    await sync();
    expect((await call(29, 'today')).completion).toMatchObject({ points: 100, welcomePoints: 0 });
    expect((await call(29, 'invite/redeem', { code })).status).toBe('linked');
    expect((await processRegistrations(ctx)).linked).toEqual([users[29].wallet]);
    await sync();
    await warp(now + 16); // The live distribution cache is valid for 15 s.
    const refs = await db.selectFrom('referrals').selectAll().execute();
    expect(refs).toHaveLength(29);
    expect(refs.every(r => r.bound_tx && r.welcome_tx && r.first_day_at && r.welcome_points === 100)).toBe(true);
    expect((await call(0, 'invite')).stats).toMatchObject({ friendsJoined: 29, friendsFirstDayDone: 29, bonusLifetime: 280 });
    expect((await db.selectFrom('predictions').select('market_id').execute())).toHaveLength(150);

    for (let i = 0; i < 30; i++) {
      const today = await call(i, 'today');
      expect(today.answered).toBe(5);
      expect(today.markets.map((m: any) => m.myChoice)).toEqual(answers(i));
      expect(today.completion).toMatchObject({ points: 100, welcomePoints: i === 0 ? 0 : 100 });
      for (const market of today.markets)
        expect(market.split).toEqual({ players: 30, rightShare: 50, topRightShare: null });
      const claim = (kind: string) => call(i, 'missions/claim', { key: [kind, day, 1].join(':') });
      expect((await claim('briefing')).error.code).toBe('BAD_REQUEST');
      for (const kind of ['briefing', 'results']) {
        await call(i, 'missions/visit', { kind });
        const claims = await Promise.all([claim(kind), claim(kind)]);
        const balance = kind === 'briefing' ? 10 : 20;
        expect(claims.map(x => x.balance)).toEqual([balance, balance]);
      }
      expect((await call(i, 'wallet')).conversion.blockedReason).toBe('ACCOUNT_TOO_NEW');
    }

    await warp(resolve + 5);
    for (const [slot, outcome] of outcomes.entries()) {
      await sender.send({ job: 'resolution', to: d.predict, abi: cojamPredictAbi, functionName: 'setOutcome', args: [BigInt(day * 5 + slot), outcome] });
    }
    await sync();
    expect((await settleSweep(ctx)).users).toBe(0);
    await warp((await chain.market(day * 5 + 4)).settlesAt + 1);
    expect((await settleSweep(ctx)).users).toBe(30);
    await sync();
    expect((await settleSweep(ctx)).users).toBe(0);

    let total = 0, ranked = 0, mission = 0, hits = 0;

    for (let i = 0; i < 30; i++) {
      const correct = expectedHits(i);
      const score = 100 + correct * 50;
      const result = (await call(i, 'results')).days.find((r: any) => r.dayId === day);
      expect(result).toMatchObject({ hits: correct, hitPointsCredited: correct * 50, hitPointsPending: 0, completionPoints: 100 });
      expect((await call(i, 'ranking/week/' + weekOf(day))).me.points).toBe(score);
      const m = await call(i, 'missions/claim', { key: 'perfect:' + day + ':1' });
      if (correct === 5)
        expect(m.balance).toBe(120);
      else
        expect(m.error.code).toBe('BAD_REQUEST');
      const wallet = await call(i, 'wallet');
      expect(wallet.points).toBe(score + (i === 0 ? 645 : 100));
      total += wallet.points;
      ranked += score;
      hits += correct;
      mission += (await call(i, 'missions')).balance;
    }
    expect({ hits, ranked, total, mission }).toEqual({ hits: 75, ranked: 6750, total: 10295, mission: 700 });
    expect((await call(0, 'invite')).stats).toMatchObject({ bonusLifetime: 645, bonusThisWeek: 645 });

    const totals = async () => {
      const ledger = await db.selectFrom('points_ledger').select(['kind', 'amount', 'ranked']).execute();
      const sum = (kind: string) => ledger.reduce((n, r) => n + (r.kind === kind ? r.amount : 0), 0);
      expect(ledger.filter(x => x.ranked).reduce((n, r) => n + r.amount, 0)).toBe(ranked);
      return { completion: sum('completion'), hits: sum('hits'), welcome: sum('welcome'), referral: sum('referral') };
    };
    const points = await totals();
    expect(points).toEqual({ completion: 3000, hits: 3750, welcome: 2900, referral: 645 });
    await indexer.rebuild();
    await sync();
    expect(await totals()).toEqual(points);

    const claims = await sql<{ n: number; bonus: number }>`SELECT count(*)::int AS n,sum(bonus)::int AS bonus FROM mission_claims`.execute(db);
    expect(claims.rows[0]).toEqual({ n: 61, bonus: 700 });

    if (process.env.QA_DIR)
      writeFileSync(process.env.QA_DIR + '/round.json', JSON.stringify({
        scope: 'Local Fastify, PostgreSQL, worker, Hardhat, actual prediction contract. Stub Privy verifier, fixed outcomes, simulated clock.',
        chainId: 31337, registered: 30, referrals: { atRegistration: 27, beforeCompletion: 1, afterCompletion: 1 }, assets: coins,
        simulatedPublicationUTC: new Date(opened * 1000).toISOString(), simulatedCloseUTC: new Date(close * 1000).toISOString(),
        windowSeconds: close - opened, fixtureOutcomes: outcomes, predictions: 150, settled: 30, hits, ranked, points, total, mission, claims: 61,
        duplicatesPrevented: { concurrentReferral: true, concurrentMissions: 60, secondSettlement: true, chainReplay: true }
      }, null, 2) + '\n');
  } finally {
    await app?.close();
    await t.drop();
    node.stop();
  }
}, 180000);
