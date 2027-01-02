// Extra predictions use the authenticated wallet and UTC day of the indexed
// daily round. A pick cannot contribute to daily completion or replace a pick.
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { sql, type Db } from './db/index.ts';
import { currentDayId } from '../../shared/src/time.ts';
import { balance, dailyComplete, lockWallet, lockWallets } from './activityLedger.ts';
import { ApiError } from './server/errors.ts';
// @ts-expect-error Existing data-only public source adapters are JavaScript.
import { hourlyCandidates, observe } from '../../staging/topics.mjs';
// @ts-expect-error Shares the four-language publication checks.
import { completeQuestion, localizedMarket } from '../../staging/editorial.mjs';

const H = 3600000,
  D = 24 * H,
  limit = 24,
  tiers = [15, 10, 5];
const nextReward = (n: number) => (n >= limit ? 0 : tiers[n < 5 ? 0 : n < 10 ? 1 : 2]);
const id = z.string().regex(/^x\d{13}$/);
const context = { thread: id.or(z.literal('')).optional() };
const requests = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('feed'), ...context }),
  z.strictObject({ action: z.literal('history') }),
  z.strictObject({ action: z.literal('notice'), enabled: z.boolean(), id: context.thread, ...context }),
  z.strictObject({
    action: z.literal('pick'),
    id,
    side: z.union([z.literal(1), z.literal(2)]),
    expectedReward: z.int(),
    ...context,
  }),
  z.strictObject({ action: z.literal('comment'), id, text: z.string().max(200), ...context }),
  z.strictObject({ action: z.enum(['like', 'unlike', 'report', 'delete']), id, n: z.int().positive(), ...context }),
]);
type Market = {
  category: string;
  symbol: string;
  source: string;
  sourceUrl: string;
  t: number;
  at: number;
  threshold: number;
  route?: string;
  coin?: string;
  c?: string;
  key?: string;
  gameId?: string;
  text: Record<string, { title: string }>;
};
type Evidence = {
  value: number;
  sources: { url: string; sha256: string }[];
  detail?: {
    homeScore?: number;
    awayScore?: number;
    goals?: number;
    winner?: string;
  };
};
type Options = {
  now?: () => number;
  publish?: boolean;
  pool?: (now: number) => Promise<Market[]>;
  observe?: (market: Market, now: number) => Promise<Evidence>;
};
type Question = {
  id: string;
  market: Market;
  published: number;
  closes: number;
  due: number;
  evidence: Evidence | null;
  answer: number | null;
  observed: number | null;
};

async function publish(db: Db, clock: () => number, pool: NonNullable<Options['pool']>) {
  const start = clock(),
    slot = Math.floor(start / H) * H,
    key = 'x' + slot;
  if ((await sql`SELECT 1 FROM extra_questions WHERE id=${key}`.execute(db)).rows.length) return;
  const raw = await pool(start);
  const now = clock();
  if (now >= slot + H) return;
  const recent = (await sql<{ market: Market }>`SELECT market FROM extra_questions ORDER BY published DESC LIMIT 2`.execute(db))
    .rows;
  const candidates = raw
    .filter(
      (m) =>
        m.route !== 'eth' &&
        !m.symbol.startsWith('views-') &&
        Number.isFinite(m.threshold) &&
        Number.isSafeInteger(m.t) &&
        Number.isSafeInteger(m.at) &&
        m.at <= now + D &&
        m.sourceUrl.startsWith('https://')
    )
    .map((m) => localizedMarket(m) as Market)
    .filter((m) => completeQuestion(m))
    .map((m) => {
      const closes = m.t + (m.symbol === 'ecb' ? 11 * H : m.symbol === 'fed' ? 16 * H : 0) - 600000;
      const event = [m.symbol, m.gameId ?? m.coin ?? m.c ?? m.key ?? '', m.gameId ? '' : m.t].join('/');
      const penalty = recent[0]?.market.category === m.category ? D : 0;
      return { m, closes, event, score: closes + penalty };
    })
    .filter(({ closes, m }) => closes >= now + H && closes < m.at)
    .sort((a, b) => a.score - b.score);
  for (const { m, closes, event } of candidates) {
    const result = await sql`INSERT INTO extra_questions(id,event,market,published,closes,due)
      SELECT ${key},${event},${JSON.stringify(m)}::jsonb,${now}::bigint,${closes}::bigint,${m.at}::bigint
      WHERE NOT EXISTS (SELECT 1 FROM markets WHERE day_id BETWEEN ${currentDayId(now) - 1} AND ${currentDayId(now) + 1}
        AND status<>'cancelled' AND content->'en'->>'title'=${m.text.en.title})
      ON CONFLICT DO NOTHING RETURNING id`.execute(db);
    if (result.rows.length) return;
  }
}

// Persist an observation before awarding. Once recorded, no refetch or timeout
// may turn an interrupted award into a different answer.
async function settle(db: Db, q: Question, now: number, read: NonNullable<Options['observe']>) {
  if (!q.evidence) {
    let evidence: Evidence | { reason: string };
    if (now >= q.due + D) evidence = { reason: 'timeout' };
    else
      try {
        const e = await read(q.market, now);
        if (
          !Number.isFinite(e.value) ||
          !e.sources?.length ||
          !e.sources.every((s) => s.url.startsWith('https://') && /^[0-9a-f]{64}$/.test(s.sha256))
        )
          throw Error('invalid_observation');
        evidence = e;
      } catch (err) {
        if (err instanceof Error && err.message === 'source_conflict') evidence = { reason: 'conflict' };
        else {
          await sql`UPDATE extra_questions SET retry=${Math.min(now + 300000, q.due + D)},issue='source_pending'
          WHERE id=${q.id} AND observed IS NULL`.execute(db);
          return;
        }
      }
    await sql`UPDATE extra_questions SET observed=${now},evidence=${JSON.stringify(evidence)}::jsonb,issue=NULL
      WHERE id=${q.id} AND observed IS NULL AND market=${JSON.stringify(q.market)}::jsonb AND due=${q.due}`.execute(db);
  }
  await db.transaction().execute(async (tx) => {
    const row = (
      await sql<Question>`SELECT * FROM extra_questions WHERE id=${q.id} AND settled IS NULL
      AND observed<=${now} FOR UPDATE`.execute(tx)
    ).rows[0];
    if (!row?.evidence) return;
    const answer = Number.isFinite(row.evidence.value) ? (row.evidence.value > row.market.threshold ? 2 : 1) : 0;
    if (answer) {
      const winners = (
        await sql<{ wallet: string; reward: number }>`SELECT wallet,reward FROM extra_picks
        WHERE id=${q.id} AND choice=${answer} AND picked>=${row.published} AND picked<${row.closes} ORDER BY wallet`.execute(tx)
      ).rows;
      // Use the same globally ordered locks as Flash. Recheck every matching
      // event after insertion so an inconsistent existing credit cannot be hidden.
      if (winners.length) {
        const event = 'extra/' + q.id;
        await lockWallets(
          tx,
          winners.map((r) => r.wallet)
        );
        await sql`INSERT INTO activity_ledger(wallet,event,delta)
          SELECT wallet,${event},reward FROM extra_picks
          WHERE id=${q.id} AND choice=${answer} AND picked>=${row.published} AND picked<${row.closes}
          ON CONFLICT(wallet,event) DO NOTHING`.execute(tx);
        const posted = (
          await sql<{ n: number }>`SELECT count(*) AS n FROM extra_picks p
          JOIN activity_ledger l ON p.wallet=l.wallet AND l.event=${event} AND p.reward=l.delta
          WHERE p.id=${q.id} AND p.choice=${answer} AND p.picked>=${row.published} AND p.picked<${row.closes}`.execute(tx)
        ).rows[0].n;
        if (posted !== winners.length) throw new ApiError('CONFLICT', 'Inconsistent activity replay');
      }
    }
    await sql`UPDATE extra_questions SET settled=${now},answer=${answer},issue=NULL WHERE id=${q.id}`.execute(tx);
  });
}

type Mutation = Exclude<z.infer<typeof requests>, { action: 'feed' | 'history' }>;
async function mutate(tx: Db, wallet: string, req: Mutation, clock: () => number) {
  // Lock order is always question, then wallet (also used by settlement).
  // The acceptance clock is sampled AFTER lock waits, never at request arrival.
  const q =
    req.action === 'pick'
      ? (
          await sql<Question>`SELECT * FROM extra_questions
    WHERE id=${req.id} FOR SHARE`.execute(tx)
        ).rows[0]
      : null;
  await lockWallet(tx, wallet);
  const now = clock();
  if (req.action === 'notice') {
    await sql`INSERT INTO extra_notices VALUES(${wallet},${req.enabled})
      ON CONFLICT(wallet) DO UPDATE SET enabled=excluded.enabled`.execute(tx);
    return;
  }
  const prior = (
    await sql<{ choice: number }>`SELECT choice FROM extra_picks WHERE wallet=${wallet} AND id=${req.id}`.execute(tx)
  ).rows[0];
  if (req.action === 'pick') {
    if (!q) throw new ApiError('NOT_FOUND');
    if (prior) {
      if (prior.choice !== req.side) throw new ApiError('CONFLICT');
      return;
    }
    if (now < q.published || now >= q.closes || q.answer !== null) throw new ApiError('CONFLICT');
    if (!(await dailyComplete(tx, wallet, now))) throw new ApiError('FORBIDDEN');
    const day = currentDayId(now);
    const count = (
      await sql<{ n: number }>`SELECT count(*) AS n FROM extra_picks
      WHERE wallet=${wallet} AND day_id=${day}`.execute(tx)
    ).rows[0].n;
    const reward = nextReward(count);
    if (!reward || req.expectedReward !== reward) throw new ApiError('CONFLICT');
    await sql`INSERT INTO extra_picks (wallet,id,choice,picked,day_id,reward)
      VALUES (${wallet},${q.id},${req.side},${now},${day},${reward})`.execute(tx);
    return;
  }
  if (!prior) throw new ApiError('FORBIDDEN');
  if (req.action === 'comment') {
    const text = req.text.normalize('NFKC').trim();
    if (!text || text.length > 200 || /[<>\p{Cc}\p{Cf}]|https?:|www\.|\w+\.\w{2,}\/|\S+@\S+/iu.test(text))
      throw new ApiError('BAD_REQUEST');
    const recent = (
      await sql<{ body: string; at: number }>`SELECT body,at FROM extra_comments
      WHERE wallet=${wallet} AND at>${now - H} ORDER BY at DESC LIMIT 20`.execute(tx)
    ).rows;
    if (recent.length >= 20 || recent.some((r) => r.body === text || now - r.at < 5000))
      throw new ApiError('RATE_LIMITED_USER');
    await sql`INSERT INTO extra_comments(wallet,id,at,body) VALUES (${wallet},${req.id},${now},${text})`.execute(tx);
    return;
  }
  const c = (
    await sql<{
      wallet: string;
    }>`SELECT wallet FROM extra_comments WHERE n=${req.n} AND id=${req.id} AND NOT hidden FOR UPDATE`.execute(tx)
  ).rows[0];
  if (!c) throw new ApiError('NOT_FOUND');
  if (req.action === 'delete') {
    if (c.wallet !== wallet) throw new ApiError('FORBIDDEN');
    await sql`UPDATE extra_comments SET body='',hidden=true WHERE n=${req.n}`.execute(tx);
    return;
  }
  if (c.wallet === wallet) throw new ApiError('FORBIDDEN');
  if (req.action === 'unlike') {
    await sql`DELETE FROM extra_reactions WHERE n=${req.n} AND wallet=${wallet} AND kind='like'`.execute(tx);
  } else {
    await sql`INSERT INTO extra_reactions(n,wallet,kind) VALUES (${req.n},${wallet},${req.action}) ON CONFLICT DO NOTHING`.execute(
      tx
    );
    if (req.action === 'report')
      await sql`UPDATE extra_comments SET hidden=true WHERE n=${req.n}
      AND (SELECT count(*) FROM extra_reactions WHERE n=${req.n} AND kind='report')>=3`.execute(tx);
  }
}

async function comments(db: Db, wallet: string, thread: string) {
  const rows = (
    await sql<{ wallet: string; n: number; body: string; at: number; choice: number; likes: number; liked: boolean }>`
    SELECT c.wallet,c.n,c.body,c.at,p.choice,
      (SELECT count(*) FROM extra_reactions WHERE n=c.n AND kind='like') AS likes,
      EXISTS(SELECT 1 FROM extra_reactions WHERE n=c.n AND wallet=${wallet} AND kind='like') AS liked
    FROM extra_comments c JOIN extra_picks p USING (wallet,id)
    WHERE c.id=${thread} AND NOT c.hidden
      AND NOT EXISTS(SELECT 1 FROM extra_reactions WHERE n=c.n AND wallet=${wallet} AND kind='report')
    ORDER BY c.n DESC LIMIT 40`.execute(db)
  ).rows;
  return rows.map(({ wallet: author, ...c }) => ({
    ...c,
    mine: wallet === author,
    author:
      'COJAM ' +
      createHash('sha256')
        .update(thread + '|' + author)
        .digest('hex')
        .slice(0, 6)
        .toUpperCase(),
  }));
}

type PickRow = Question & {
  choice: number | null;
  reward: number | null;
  day_id: number | null;
  picked: number | null;
  amount: number;
};
function card(row: PickRow) {
  const { id, published, closes, due, choice, reward, picked, answer, amount } = row;
  const { category, symbol, text, source, key, coin, c } = row.market;
  const { value, detail } = answer ? row.evidence! : { value: undefined, detail: undefined };
  return {
    id,
    opened: published,
    closes,
    due,
    choice,
    picked,
    reward,
    answer,
    amount,
    category,
    symbol,
    text,
    source,
    key,
    coin,
    c,
    value,
    winner: detail?.winner,
    goals: detail?.goals,
    homeScore: detail?.homeScore,
    awayScore: detail?.awayScore,
  };
}
const columns = sql`q.*,p.choice,p.reward,p.day_id,p.picked,coalesce(l.delta,0) AS amount`;
async function history(db: Db, wallet: string) {
  const rows = (
    await sql<PickRow>`SELECT ${columns} FROM extra_picks p JOIN extra_questions q USING(id)
    LEFT JOIN activity_ledger l ON l.wallet=p.wallet AND l.event='extra/'||p.id
    WHERE p.wallet=${wallet} ORDER BY p.picked DESC,p.id DESC LIMIT 50`.execute(db)
  ).rows;
  return rows.map(card);
}

async function feed(db: Db, wallet: string, now: number, thread?: string) {
  const rows = (
    await sql<PickRow>`SELECT ${columns} FROM extra_questions q
    LEFT JOIN extra_picks p ON p.id=q.id AND p.wallet=${wallet}
    LEFT JOIN activity_ledger l ON l.wallet=p.wallet AND l.event='extra/'||p.id
    WHERE q.published<=${now} AND (q.closes>${now} OR p.picked>${now - 7 * D}) ORDER BY q.closes,q.id`.execute(db)
  ).rows;
  const today = rows.filter((r) => r.day_id === currentDayId(now)),
    picked = rows.filter((r) => r.choice);
  // The voting trend is only rendered in an open discussion. Never scan all
  // players across a week of markets on every background feed refresh.
  let count = 0, yes = 0;
  const series: number[][] = [];
  const selected = thread && picked.some(r => r.id === thread) ? thread : undefined;
  if (selected) {
    const buckets = (
      await sql<{ t: number; n: number; y: number }>`SELECT picked/300000*300000 AS t,
      count(*) AS n,count(*) FILTER(WHERE choice=2) AS y FROM extra_picks
      WHERE id=${selected} GROUP BY t ORDER BY t`.execute(db)
    ).rows;
    for (const { t, n, y } of buckets) {
      count += n;
      yes += y;
      series.push([t, Math.round((100 * yes) / count)]);
    }
  }
  const list = selected ? await comments(db, wallet, selected) : undefined;
  const enabled =
    (await sql<{ enabled: boolean }>`SELECT enabled FROM extra_notices WHERE wallet=${wallet}`.execute(db)).rows[0]?.enabled ??
    false;
  const playable = await dailyComplete(db, wallet, now);
  return {
    points: await balance(db, wallet),
    now,
    next: (Math.floor(now / H) + 1) * H,
    enabled,
    daily: [],
    extraPolicy: { limit, tiers, enabled: playable },
    stats: {
      today: today.length,
      total: picked.length,
      decided: picked.filter((r) => r.answer).length,
      hits: picked.filter((r) => r.amount).length,
      earned: today.reduce((s, r) => s + r.amount, 0),
      nextReward: playable ? nextReward(today.length) : 0,
    },
    items: rows.map((row) => ({
      ...card(row),
      ...(selected === row.id ? { count, yes, series } : { count: 0, yes: 0, series: [] }),
      opinion: null,
      comments: thread === row.id ? list : undefined,
    })),
  };
}

export function createExtra(db: Db, options: Options = {}) {
  const clock = options.now ?? Date.now;
  const pool = options.pool ?? ((now: number) => hourlyCandidates(now, { includeChain: false }));
  let checking = false,
    nextPublication = 0;
  async function sweep() {
    if (checking) return;
    checking = true;
    try {
      const now = clock();
      const due = (
        await sql<Question>`SELECT * FROM extra_questions WHERE settled IS NULL
        AND due<=${now} AND retry<=${now} ORDER BY retry,due LIMIT 24`.execute(db)
      ).rows;
      const failures: unknown[] = [];
      async function run() {
        while (due.length) {
          const question = due.shift()!;
          try {
            await settle(db, question, now, options.observe ?? observe);
          } catch (err) {
            await sql`UPDATE extra_questions SET retry=${now + 60000},issue='award_pending'
              WHERE id=${question.id} AND settled IS NULL`.execute(db);
            failures.push(err);
          }
        }
      }
      await Promise.all([run(), run(), run()]);
      if (options.publish !== false && clock() >= nextPublication) {
        nextPublication = clock() + 300000;
        await publish(db, clock, pool);
      }
      if (failures.length) throw new ApiError('INTERNAL', 'Extra settlement pending');
    } finally {
      checking = false;
    }
  }
  async function handle(address: string, input: unknown) {
    const wallet = address.toLowerCase();
    const parsed = requests.safeParse(input);
    if (!parsed.success) throw new ApiError('BAD_REQUEST');
    const request = parsed.data;
    if (request.action === 'history') return history(db, wallet);
    if (request.action !== 'feed') await db.transaction().execute((tx) => mutate(tx, wallet, request, clock));
    return db
      .transaction()
      .setIsolationLevel('repeatable read')
      .execute((tx) => feed(tx, wallet, clock(), request.thread));
  }
  return { handle, sweep };
}
