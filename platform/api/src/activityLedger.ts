import { currentDayId } from '../../shared/src/time.ts';
import { type Db, sql } from './db/index.ts';
import { ApiError } from './server/errors.ts';

// Mission bonuses are non-convertible. They are counted once, directly from
// their immutable claims. Do not import an on-chain balance that can be spent
// independently by sending a conversion transaction.
export async function dailyComplete(db: Db, wallet: string, nowMs = Date.now()) {
  return !!(await db.selectFrom('user_days').select('completed')
    .where('wallet','=',wallet.toLowerCase()).where('day_id','=',currentDayId(nowMs))
    .where('completed','=',true).executeTakeFirst());
}
// Use a bounded pool of 4096 ordered locks for both individual and batch
// operations. Hash collisions serialize unrelated wallets but never mix balances.
export async function lockWallet(db: Db, wallet: string) {
  if (!db.isTransaction) throw new Error('Activity writes require a transaction');
  await sql`SELECT pg_advisory_xact_lock(4207,(hashtextextended(${wallet.toLowerCase()},4207) & 4095::bigint)::int)`.execute(db);
}
export async function balance(db: Db, wallet: string) {
  const w=wallet.toLowerCase();
  const result=await sql<{amount:number}>`SELECT (
    COALESCE((SELECT sum(bonus) FROM mission_claims WHERE wallet=${w}),0)
    + COALESCE((SELECT sum(delta) FROM activity_ledger WHERE wallet=${w}),0)
    )::bigint AS amount`.execute(db);
  const amount=result.rows[0].amount;
  if (!Number.isSafeInteger(amount) || amount<0) throw new ApiError('INTERNAL');
  return amount;
}
export async function revision(db: Db, wallet: string) {
  const w=wallet.toLowerCase();
  return (await sql<{rev:number}>`SELECT
    COALESCE((SELECT max(id) FROM activity_ledger WHERE wallet=${w}),0)
    + (SELECT count(*) FROM mission_claims WHERE wallet=${w}) AS rev`.execute(db)).rows[0].rev;
}
export async function post(db: Db,wallet:string,event:string,delta:number):Promise<boolean> {
  if (!Number.isSafeInteger(delta)||delta===0||!/^(flash|extra)\/.{1,180}$/.test(event))
    throw new ApiError('BAD_REQUEST');
  const w=wallet.toLowerCase();
  if(!db.isTransaction) return db.transaction().execute(tx=>post(tx,w,event,delta));
  await lockWallet(db,w);
  const prior=(await sql<{delta:number}>`SELECT delta FROM activity_ledger WHERE wallet=${w} AND event=${event}`.execute(db)).rows[0];
  if(prior){
    if(prior.delta!==delta) throw new ApiError('CONFLICT','Inconsistent activity replay');
    return false;
  }
  if(delta<0 && (await balance(db,w)) < -delta) throw new ApiError('CONFLICT','Insufficient activity points');
  await sql`INSERT INTO activity_ledger(wallet,event,delta) VALUES (${w},${event},${delta})`.execute(db);
  return true;
}
export async function lockWallets(db: Db, wallets: string[]) {
  if(!db.isTransaction) throw new Error('Activity writes require a transaction');
  await sql`SELECT pg_advisory_xact_lock(4207,k) FROM (
    SELECT DISTINCT (hashtextextended(lower(w),4207) & 4095::bigint)::int AS k
    FROM unnest(${wallets}::text[]) AS t(w) ORDER BY 1
  ) locks`.execute(db);
}
