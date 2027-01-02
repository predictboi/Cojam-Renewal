// Authenticated Flash. HTTP and settlement can run in separate processes. Neither
// the browser's chart samples nor user-supplied prices decide a position.
import { createHash, randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { z } from 'zod';
import { currentDayId } from '../../shared/src/time.ts';
import { type Db, sql } from './db/index.ts';
import { ApiError } from './server/errors.ts';
import { balance, dailyComplete, lockWallet, lockWallets, post, revision } from './activityLedger.ts';

const assets = [
  ['btc','BTC','Bitcoin'], ['eth','ETH','Ethereum'], ['bnb','BNB','BNB'], ['sol','SOL','Solana'],
  ['nvda','xyz:NVDA','NVIDIA','stock'], ['skhynix','xyz:SKHX','SK hynix','stock'],
  ['tsla','xyz:TSLA','Tesla','stock'], ['nasdaq100','xyz:XYZ100','Nasdaq-100','index'],
  ['gold','xyz:GOLD','Gold','commodity'], ['wti','xyz:CL','WTI Crude Oil','commodity'],
].map(([id,symbol,name,category='crypto']) => ({
  id, symbol, name, category, dex: category === 'crypto' ? '' : 'xyz',
  schedule: category === 'crypto' ? 'always' : 'weekdays',
}));
type Asset = typeof assets[number];
type Quote = { at: number; price: string | number; source: string };
export interface FlashFeed {
  quote(asset: Asset): Promise<Quote | null>;
  sampleAtOrAfter(symbol: string, ends: number, delay: number): Quote | null;
  hold(asset: Asset, end: number): void;
  demand(asset: Asset): void;
  status(asset: Asset): { open: boolean; reason: string | null };
  latest(symbol: string): { t: number; p: string | number } | null;
  series(symbol: string, seconds: number): { t: string; p: number }[];
  glance(assets: Asset[], maxAge: number): Promise<void>;
  stop(): void;
}
// Shared market data adapter only. Its timers stay idle until the first demand.
const prices: { PriceFeed: new () => FlashFeed; scheduleOpen(key: string, t: number): boolean } =
  createRequire(import.meta.url)('../../staging/flash-feed.cjs');

const terms = { durationSec: 60, lockBeforeEndSec: 15, minStake: 10, maxStake: 100,
  changeFeeBps: 1000, maxChanges: 1, payoutMultiplierBps: 20000, maxConcurrentPerUser: assets.length,
  dailyStakeCapPerUser: 0, switchResetsPrice: true };
const windowMs = 60000;
const iso = (ms: number) => new Date(ms).toISOString();
const assetKey = z.string().refine(id => assets.some(a => a.id === id));
const market = (id: string) => assets.find(a => a.id === id)!;
const pick = z.strictObject({ asset: assetKey, direction: z.enum(['UP','DOWN']) });
const roundId = z.string().max(128).optional();
const request = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('flash'), roundId, selected: assetKey.optional(), multi: z.boolean().optional() }),
  z.strictObject({ action: z.literal('flashRanks'), roundId, period: z.enum(['day','all']) }),
  z.strictObject({ action: z.literal('flashStart'), roundId, requestId: z.uuid(),
    stake: z.int().min(terms.minStake).max(terms.maxStake), picks: z.array(pick).min(1).max(assets.length) }),
  z.strictObject({ action: z.literal('flashFlip'), roundId, id: z.uuid() }),
]);
type Start = Extract<z.infer<typeof request>, { action: 'flashStart' }>;
type Position = typeof terms & z.infer<typeof pick> & {
  id: string; assetName: string; initialDirection: 'UP' | 'DOWN'; initialStake: number; stake: number;
  feePaid: number; changes: number; startPrice: number; referenceAt: string; source: string;
  startAt: string; endAt: string; lockAt: string; status: 'OPEN' | 'WON' | 'LOST' | 'REFUNDED';
  settlePrice: number | null; settledAt: string | null; payout: number; refundReason: string | null;
};
type Row = { id: string; wallet: string; asset: string; ends: number; body: Position };

function valid(q: Quote | null, from: number, until: number): q is Quote {
  return !!q && Number.isSafeInteger(q.at) && q.at >= from && q.at <= until &&
    /^\d{1,15}(\.\d{1,19})?$/.test(String(q.price)) && Number(q.price) > 0;
}
function fresh(feed: FlashFeed, a: Asset, q: Quote | null, t: number): asserts q is Quote {
  if (!valid(q, t - 1500, t) || !feed.status(a).open || !prices.scheduleOpen(a.schedule, t)) {
    throw new ApiError('MARKET_CLOSED', 'Fresh market price unavailable');
  }
}
function settle(r: Position, q: Quote | null, t: number) {
  const price = q ? Number(q.price) : null;
  const refundReason = price === null ? 'PRICE_UNAVAILABLE' : price === r.startPrice ? 'TIE' : null;
  const won = price !== null && (price > r.startPrice) === (r.direction === 'UP');
  const payout = refundReason ? r.stake : won ? Math.floor(r.stake * r.payoutMultiplierBps / 10000) : 0;
  const body = { ...r, settledAt: iso(t), settlePrice: price, settleAt: q ? iso(q.at) : null,
    settleSource: q?.source, payout, refundReason, status: refundReason ? 'REFUNDED' : won ? 'WON' : 'LOST' };
  return { id: r.id, body, net: payout - r.initialStake, payout, event: 'flash/' + (refundReason ? 'refund/' : 'payout/') + r.id };
}

export function createFlash(db: Db, { feed = new prices.PriceFeed(), clock = Date.now }: { feed?: FlashFeed; clock?: () => number } = {}) {
  async function replay(tx: Db, wallet: string, input: Start) {
    const { rows } = await sql<Row>`SELECT body FROM flash_positions
      WHERE wallet=${wallet} AND request_id=${input.requestId}`.execute(tx);
    if (!rows.length) return false;
    if (rows.length !== input.picks.length || rows.some(({ body: r }) => r.initialStake !== input.stake ||
        !input.picks.some(p => p.asset === r.asset && p.direction === r.initialDirection))) {
      throw new ApiError('CONFLICT', 'The request ID already belongs to a different prediction');
    }
    return true;
  }

  async function start(wallet: string, input: Start) {
    const { picks, stake, requestId } = input;
    if (new Set(picks.map(p => p.asset)).size !== picks.length) throw new ApiError('BAD_REQUEST');
    if (await replay(db, wallet, input)) return;
    if (!(await dailyComplete(db, wallet, clock()))) throw new ApiError('FORBIDDEN');
    // Do not hold a database transaction across a price provider call.
    const quotes = await Promise.all(picks.map(p => feed.quote(market(p.asset))));
    await db.transaction().execute(async tx => {
      await lockWallet(tx, wallet);
      if (await replay(tx, wallet, input)) return;
      const active = await sql<{asset: string}>`SELECT asset FROM flash_positions
        WHERE wallet=${wallet} AND settled IS NULL`.execute(tx);
      if (active.rows.length + picks.length > terms.maxConcurrentPerUser ||
          picks.some(p => active.rows.some(a => a.asset === p.asset))) throw new ApiError('CONFLICT');
      if (await balance(tx, wallet) < stake * picks.length) throw new ApiError('INSUFFICIENT_POINTS');
      const t = clock(), ends = t + terms.durationSec * 1000;
      if (!(await dailyComplete(tx, wallet, t))) throw new ApiError('FORBIDDEN');
      for (const [i, p] of picks.entries()) {
        const q = quotes[i], a = market(p.asset), id = randomUUID();
        fresh(feed, a, q, t);
        const body: Position = { ...terms, ...p, id, assetName: a.name, initialDirection: p.direction,
          initialStake: stake, stake, feePaid: 0, changes: 0, startPrice: Number(q.price), referenceAt: iso(q.at),
          source: q.source, startAt: iso(t), endAt: iso(ends), lockAt: iso(ends - terms.lockBeforeEndSec * 1000),
          status: 'OPEN', settlePrice: null, settledAt: null, payout: 0, refundReason: null };
        await sql`INSERT INTO flash_positions(id,wallet,request_id,asset,starts,ends,body)
          VALUES (${id},${wallet},${requestId},${a.id},${t},${ends},${JSON.stringify(body)}::jsonb)`.execute(tx);
        if (!await post(tx, wallet, 'flash/stake/' + id, -stake)) throw new ApiError('CONFLICT');
      }
    });
  }

  async function flip(wallet: string, id: string) {
    const select = sql<Row>`SELECT asset,body FROM flash_positions WHERE wallet=${wallet} AND id=${id} AND settled IS NULL`;
    const row = (await select.execute(db)).rows[0];
    if (!row) throw new ApiError('NOT_FOUND');
    const a = market(row.asset), q = await feed.quote(a);
    await db.transaction().execute(async tx => {
      await lockWallet(tx, wallet);
      const r = (await sql<Row>`${select} FOR UPDATE`.execute(tx)).rows[0]?.body;
      const t = clock();
      if (!r || t >= Date.parse(r.lockAt) || r.changes >= r.maxChanges) throw new ApiError('CONFLICT');
      fresh(feed, a, q, t);
      if (q.at < Date.parse(r.referenceAt)) throw new ApiError('MARKET_CLOSED');
      const fee = Math.max(1, Math.floor(r.stake * r.changeFeeBps / 10000));
      const body = { ...r, direction: r.direction === 'UP' ? 'DOWN' : 'UP', changes: r.changes + 1,
        stake: r.stake - fee, feePaid: r.feePaid + fee, startPrice: Number(q.price), referenceAt: iso(q.at),
        source: q.source, previous: { price: r.startPrice, at: r.referenceAt, source: r.source } };
      await sql`UPDATE flash_positions SET body=${JSON.stringify(body)}::jsonb WHERE id=${id}`.execute(tx);
    });
  }

  // Sweeps have an independent feed. Restore polling from durable open positions
  // after a process handoff, even if no user has that market visible any more.
  let sweeping = false;
  async function sweep() {
    if (sweeping) return;
    sweeping = true;
    try {
      const t = clock();
      const active = await sql<{asset:string; until:number}>`SELECT asset,max(ends) AS until
        FROM flash_positions WHERE settled IS NULL AND ends>=${t - windowMs} GROUP BY asset`.execute(db);
      for (const { asset, until } of active.rows) feed.hold(market(asset), until);
      let cursor: Pick<Row,'ends'|'id'> | undefined;
      for (;;) {
        const after = cursor ? sql`AND (ends,id) > (${cursor.ends},${cursor.id})` : sql``;
        const due = await sql<Pick<Row,'id'|'asset'|'wallet'|'ends'>>`SELECT id,wallet,asset,ends
          FROM flash_positions WHERE settled IS NULL AND ends<=${t} ${after} ORDER BY ends,id LIMIT 100`.execute(db);
        if (!due.rows.length) break;
        cursor = due.rows[due.rows.length - 1];
        const samples = new Map<string, Quote | null>();
        const wallets: string[] = [];
        for (const { id, wallet, asset, ends } of due.rows) {
          const q = feed.sampleAtOrAfter(market(asset).symbol, ends, windowMs);
          if (valid(q, ends, Math.min(t, ends + windowMs))) samples.set(id, q);
          else if (t > ends + windowMs) samples.set(id, null);
          else continue;
          wallets.push(wallet);
        }
        if (samples.size) await db.transaction().execute(async tx => {
          await lockWallets(tx, wallets);
          const open = await sql<Row>`SELECT body FROM flash_positions
            WHERE id=ANY(${[...samples.keys()]}::uuid[]) AND settled IS NULL FOR UPDATE`.execute(tx);
          const updates = open.rows.map(({body}) => settle(body, samples.get(body.id)!, t));
          if (!updates.length) return;
          // Use one conditional transition and one positive credit per returned
          // winner/refund. An unexpected credit collision rolls back the batch.
          await sql`WITH results AS (
            SELECT * FROM jsonb_to_recordset(${JSON.stringify(updates)}::jsonb)
              AS x(id uuid,body jsonb,net integer,event text,payout integer)
          ), done AS (
            UPDATE flash_positions f SET settled=${t},body=x.body,net=x.net
              FROM results x WHERE f.id=x.id AND f.settled IS NULL
              RETURNING f.wallet,x.event,x.payout
          ) INSERT INTO activity_ledger(wallet,event,delta)
              SELECT wallet,event,payout FROM done WHERE payout>0`.execute(tx);
        });
        if (due.rows.length < 100) break;
      }
    } finally { sweeping = false; }
  }

  let sequence = 0;
  async function state(wallet: string, selected = 'btc', multi = false) {
    if (multi) {
      for (const a of assets) if (prices.scheduleOpen(a.schedule, clock())) feed.demand(a);
    } else feed.demand(market(selected));
    void feed.glance(assets, 2000).catch(() => {});
    return db.transaction().setIsolationLevel('repeatable read').execute(async tx => {
      const points = await balance(tx, wallet);
      const t = clock(), serverNow = iso(t);
      const enabled = await dailyComplete(tx, wallet, t);
      const spent = await sql<{n:number}>`SELECT COALESCE(sum((body->>'initialStake')::int),0) AS n
        FROM flash_positions WHERE wallet=${wallet} AND starts>=${currentDayId(t) * 86400000}`.execute(tx);
      const { rows } = await sql<Row>`SELECT body FROM flash_positions WHERE wallet=${wallet} AND settled IS NULL
        UNION ALL (SELECT body FROM flash_positions WHERE wallet=${wallet} AND settled IS NOT NULL
          ORDER BY starts DESC,id LIMIT 30)`.execute(tx);
      const list = assets.map(a => {
        const { open, reason } = feed.status(a), last = feed.latest(a.symbol);
        return { ...a, open, closedReason: reason, price: last ? Number(last.p) : null, priceAt: last ? iso(last.t) : null,
          series: feed.series(a.symbol, 63).map(x => ({ t: Date.parse(x.t), p: x.p })) };
      });
      return { points, revision: await revision(tx, wallet), sequence: ++sequence,
        config: { ...terms, enabled, paused: false, serverNow, assets: list, spentStake: spent.rows[0].n },
        rounds: rows.map(({body}) => ({ ...body, serverNow })) };
    });
  }

  async function ranks(wallet: string, period: 'day' | 'all') {
    type Rank = { wallet:string; rank:number; n:number; net:number; wins:number };
    const since = period === 'day' ? clock() - 86400000 : 0;
    const { rows } = await sql<Rank>`WITH scores AS (
      SELECT wallet, sum(net) AS net, count(*) AS n, count(*) FILTER (WHERE net>0) AS wins,
        min(ends) AS first_end, count(*) FILTER (WHERE body->>'status'<>'REFUNDED') AS decided
      FROM flash_positions WHERE settled>=${since} GROUP BY wallet
    ), ranked AS (
      SELECT *,row_number() OVER(ORDER BY net DESC,coalesce(1.0*wins/nullif(decided,0),0) DESC,first_end,wallet) AS rank
      FROM scores
    ) SELECT wallet,rank,n,net,wins FROM ranked WHERE rank<=20 OR wallet=${wallet} ORDER BY rank`.execute(db);
    return rows.map(r => ({ rank: r.rank, mine: wallet === r.wallet, n: r.n, net: r.net, wins: r.wins,
      name: 'COJAM ' + createHash('sha256').update('flash/' + r.wallet).digest('hex').slice(0, 6).toUpperCase() }));
  }

  async function handle(address: string, input: unknown) {
    const wallet = address.toLowerCase();
    const parsed = request.safeParse(input);
    if (!parsed.success) throw new ApiError('BAD_REQUEST');
    const body = parsed.data;
    if (body.action === 'flashRanks') return ranks(wallet, body.period);
    if (body.action === 'flash') return state(wallet, body.selected, body.multi);
    if (body.action === 'flashStart') await start(wallet, body);
    else await flip(wallet, body.id);
    return state(wallet);
  }
  return { handle, sweep, close: () => feed.stop() };
}
