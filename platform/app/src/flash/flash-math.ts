import type { FlashDirection, FlashRound } from './flash-types';

// Pure maths shared by the modal, the stats block and the tests.

const ms = (iso: string | null | undefined) => (iso ? Date.parse(iso) : Number.NaN);

/**
 * Offset to add to the client clock to get server time. Uses the midpoint of the request so
 * half the round trip is not counted as skew.
 */
export function clockOffset(serverNow: string, sentAt: number, receivedAt: number) {
  const server = ms(serverNow);
  if (!Number.isFinite(server)) {
    return 0;
  }
  return Math.round(server - (sentAt + receivedAt) / 2);
}

export const serverTime = (clientNow: number, offset: number) => clientNow + offset;

/** Milliseconds left until `iso`, never negative. */
export function remainingMs(iso: string, clientNow: number, offset: number) {
  const end = ms(iso);
  return Number.isFinite(end) ? Math.max(0, end - serverTime(clientNow, offset)) : 0;
}

/** Whole seconds shown on the countdown: 60 at the start, 1 during the last second, 0 at the end. */
export const countdownSeconds = (left: number) => Math.max(0, Math.ceil(left / 1000));

/** 1 at the start of the round, 0 at the end. */
export function roundProgress(round: Pick<FlashRound, 'startAt' | 'endAt'>, clientNow: number, offset: number) {
  const start = ms(round.startAt);
  const end = ms(round.endAt);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) {
    return 0;
  }
  return Math.min(1, Math.max(0, (end - serverTime(clientNow, offset)) / (end - start)));
}

export type RoundPhase = 'open' | 'locked' | 'settling' | 'settled';

export function roundPhase(round: Pick<FlashRound, 'status' | 'lockAt' | 'endAt'>, clientNow: number, offset: number): RoundPhase {
  if (round.status !== 'OPEN') {
    return 'settled';
  }
  const now = serverTime(clientNow, offset);
  if (now >= ms(round.endAt)) {
    return 'settling';
  }
  return now >= ms(round.lockAt) ? 'locked' : 'open';
}

/** Fee for changing direction, as the API charges it: rounded down, at least 1 FP when the fee is on. */
export const flipFee = (stake: number, feeBps: number) => (feeBps > 0 ? Math.max(1, Math.floor((stake * feeBps) / 10_000)) : 0);

export function flipPreview(stake: number, feeBps: number) {
  const fee = flipFee(stake, feeBps);
  return { fee, remaining: Math.max(0, stake - fee) };
}

/** Amount paid back on a correct call (the stake is included). */
export const payoutFor = (stake: number, multiplierBps: number) => Math.floor((stake * multiplierBps) / 10_000);

export type FlipBlock = 'locked' | 'maxChanges' | 'tooSmall' | 'closed' | null;

/** Why the direction cannot be switched now (terms come from the round's own snapshot). */
export function flipBlock(
  round: Pick<FlashRound, 'status' | 'lockAt' | 'endAt' | 'changes' | 'stake' | 'maxChanges' | 'changeFeeBps'>,
  clientNow: number,
  offset: number,
): FlipBlock {
  const phase = roundPhase(round, clientNow, offset);
  if (phase === 'settled') {
    return 'closed';
  }
  if (phase !== 'open') {
    return 'locked';
  }
  if (round.changes >= round.maxChanges) {
    return 'maxChanges';
  }
  return flipPreview(round.stake, round.changeFeeBps).remaining < 1 ? 'tooSmall' : null;
}

export const opposite = (direction: FlashDirection): FlashDirection => (direction === 'UP' ? 'DOWN' : 'UP');

/** Fractional change from `from` to `to` (0.0012 = +0.12 %). */
export const change = (from: number, to: number) => (from > 0 && Number.isFinite(to) ? (to - from) / from : 0);

export type Lean = 'ahead' | 'behind' | 'even';

/** Whether the pick would win if the round ended at `price`. */
export function lean(direction: FlashDirection, start: number, price: number): Lean {
  if (!Number.isFinite(price) || price === start) {
    return 'even';
  }
  return (price > start) === (direction === 'UP') ? 'ahead' : 'behind';
}

/** Colour of the stage: purple above the start price, red below. */
export const tone = (start: number, price: number): 'up' | 'down' | 'flat' =>
  !Number.isFinite(price) || price === start ? 'flat' : price > start ? 'up' : 'down';

/** The FP change a settled round made to the balance (fees included). */
export function roundNet(round: Pick<FlashRound, 'status' | 'payout' | 'initialStake' | 'stake' | 'feePaid'>) {
  if (round.status === 'OPEN') {
    return 0;
  }
  return round.payout - round.initialStake;
}

/** Stake chips and stepper clamp to the configured range and the balance. */
export function clampStake(value: number, min: number, max: number, balance: number) {
  const top = Math.min(max, Math.floor(balance));
  if (!Number.isFinite(value)) {
    return min;
  }
  return Math.max(min, Math.min(Math.round(value), Math.max(min, top)));
}

export const STAKE_CHIPS = [10, 25, 50, 100] as const;

/** Countdown values that are spoken to screen readers. */
export const ANNOUNCE_AT = [30, 15, 10, 5] as const;

/** Polling delays while waiting for settlement: ~20 s in total, then the user can retry. */
export const SETTLE_BACKOFF = [500, 800, 1000, 1500, 2000, 2500, 3000, 3500, 4000] as const;
export const SETTLE_TIMEOUT = SETTLE_BACKOFF.reduce((sum, value) => sum + value, 0);

/** Price decimals for display: fewer for large prices, more for small ones. */
export function priceDigits(price: number) {
  // About seven significant figures, so the order-book price's small moves stay visible.
  const abs = Math.abs(price);
  if (!Number.isFinite(abs) || abs === 0) {
    return 2;
  }
  return Math.min(8, Math.max(2, 6 - Math.floor(Math.log10(abs))));
}

// A switch changes the baseline. Never infer market direction from the user's pick
// or a refund, and never compare against a quote while a round is still open.
export function settledMove({status,startPrice,settlePrice}: Pick<FlashRound,'status'|'startPrice'|'settlePrice'>): FlashDirection | null {
  if ((status !== 'WON' && status !== 'LOST') || settlePrice === null ||
      !Number.isFinite(settlePrice) || !Number.isFinite(startPrice) || startPrice === settlePrice) return null;
  return settlePrice > startPrice ? 'UP' : 'DOWN';
}
