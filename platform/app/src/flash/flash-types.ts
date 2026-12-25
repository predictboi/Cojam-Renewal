// Flash Market: 1-minute UP/DOWN points mini-game. Shapes follow the API (fc-api
// docs/flash-market.md, src/flash/router.js). COJAM normalises responses on
// its staging server, so ids are strings and series times are ms numbers as typed here.

export type FlashDirection = 'UP' | 'DOWN';
export type FlashCategory = 'crypto' | 'stock' | 'index' | 'commodity';
export type FlashStatus = 'OPEN' | 'WON' | 'LOST' | 'REFUNDED' | 'VOID';
export type FlashSchedule = 'always' | 'weekdays';
/** Why a market is closed (`MARKET_CLOSED` details.reason / `closedReason`). */
export type FlashClosedReason = 'schedule' | 'stale' | 'warming-up' | 'no-price' | (string & {});

export type FlashAsset = {
  id: string;
  symbol: string;
  name: string;
  category: FlashCategory;
  /** Whether the market is trading now (stocks and indices close outside their sessions). */
  open: boolean;
  closedReason: FlashClosedReason | null;
  price: number | null;
  priceAt: string | null;
  series?: FlashPricePoint[];
};

export type FlashConfig = {
  switchResetsPrice?: boolean;
  enabled: boolean;
  minStake: number;
  maxStake: number;
  durationSec: number;
  lockBeforeEndSec: number;
  changeFeeBps: number;
  maxChanges: number;
  payoutMultiplierBps: number;
  maxConcurrentPerUser: number;
  paused?:boolean;
  spentStake?:number;
  dailyStakeCapPerUser: number;
  assets: FlashAsset[];
  serverNow: string;
};

/** `t` in ms. */
export type FlashPricePoint = { t: number; p: number };

export type FlashPrices = {
  asset: string;
  price: number | null;
  at: string | null;
  /** Market open now (false while closed or while the game is off). */
  open: boolean;
  closedReason: FlashClosedReason | null;
  series: FlashPricePoint[];
  serverNow: string;
};

export type FlashRound = {
  id: string;
  asset: string;
  assetName: string;
  direction: FlashDirection;
  initialDirection: FlashDirection;
  stake: number;
  initialStake: number;
  changes: number;
  /** Terms snapshotted when the round opened. */
  maxChanges: number;
  changeFeeBps: number;
  payoutMultiplierBps: number;
  feePaid: number;
  startPrice: number;
  referenceAt?: string;
  switchResetsPrice?: boolean;
  startAt: string;
  lockAt: string;
  endAt: string;
  status: FlashStatus;
  settlePrice: number | null;
  settleSource?: string;
  settleAt?: string | null;
  settledAt: string | null;
  /** Win payout, or the refunded amount for REFUNDED / VOID. */
  payout: number;
  refundReason: string | null;
  serverNow: string;
};
