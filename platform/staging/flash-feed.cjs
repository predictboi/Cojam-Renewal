'use strict';

// Shared, server-side Hyperliquid price feed for Flash Market.
// - Price per asset from its order book (l2Book), about once a second, shared by every user:
//   the depth-weighted mid ("microprice", see bookPrice) so it moves with resting sizes while
//   the touch sits still; the plain mid when the book has no usable sizes.
//   Hyperliquid's HTTP allMids is a snapshot that only refreshes every ~10-12 s (measured:
//   every coin changes at the same instant), so on its own it shows flat prices for many seconds.
//   allMids (one request per dex per second) stays as the fallback for any asset without a
//   fresh book sample.
// - The HTTP quote/settlement feed is demand-driven. An asset is polled (1 Hz) only while it is wanted — a client asked for its
//   price in the last DEMAND_MS, or a live round on it holds it until just after its end. Nothing
//   wanted: no HTTP polling. A separate chart-only stream preloads the last minute
//   across markets. Its samples never enter the HTTP quote or settlement buffers.
// - Timeout per request and exponential backoff after failures. Book requests are capped at
//   MAX_BOOKS_PER_SEC (weight 2 each: <= 720 of Hyperliquid's 1200 per minute per IP).
// - Keeps ~5 minutes of 1 Hz samples per tracked symbol for charts and settlement. On a cold
//   start the chart is backfilled once from 1m candles; those points are marked coarse and are
//   never used for quotes, status or settlement.
// Prices sent by clients are never used.

const HL_URL = process.env.FLASH_HL_INFO_URL || 'https://api.hyperliquid.xyz/info';
const SOURCE = 'hyperliquid:allMids';
const BOOK_SOURCE = 'hyperliquid:l2Book';
const MICRO_SOURCE = 'hyperliquid:l2Book:micro';
// Book levels per side whose sizes weight the microprice.
const MICRO_LEVELS = 3;
// Microprice decimals: tick size / 100 (two digits finer than the book), capped here.
const MICRO_MAX_DP = 8;

const POLL_MS = 1000;
const TIMEOUT_MS = 2500;
const HISTORY_MS = 300000;
const DEMAND_MS = 20000;
// Rounds keep their asset polled until this long after their end (the settle sample).
const HOLD_AFTER_END_MS = 5000;
const LOG_EVERY_MS = 10000;
const MAX_BACKOFF_MS = 30000;
const FEED_DOWN_MS = 10000;
// An allMids value is ignored for a symbol whose book mid is newer than this.
const BOOK_FRESH_MS = 3000;
const MAX_BOOKS_PER_SEC = 6;
const SERIES_POINTS = 300;
const PRICE = /^\d{1,15}(\.\d{1,18})?$/;
const SIZE = /^\d{1,15}(\.\d{1,18})?$/;

// Exact midpoint of two decimal strings, e.g. ('59.536', '59.537') -> '59.5365'.
function decimalMid(a, b) {
  const scale = Math.max((a.split('.')[1] || '').length, (b.split('.')[1] || '').length);
  const units = x => {
    const [int, frac = ''] = x.split('.');
    return BigInt(int + frac.padEnd(scale, '0'));
  };
  const sum = (units(a) + units(b)) * 5n; // (a+b)/2 with one more decimal
  const digits = sum.toString().padStart(scale + 2, '0');
  const int = digits.slice(0, digits.length - scale - 1).replace(/^0+(?=\d)/, '');
  const frac = digits.slice(digits.length - scale - 1).replace(/0+$/, '');
  return frac ? `${int}.${frac}` : int;
}

// Decimal string -> BigInt units at `scale` decimals (input must match PRICE / SIZE).
function toUnits(x, scale) {
  const [int, frac = ''] = x.split('.');
  return BigInt(int + frac.slice(0, scale).padEnd(scale, '0'));
}

function fracDigits(x) {
  return (x.split('.')[1] || '').replace(/0+$/, '').length;
}

// Depth-weighted mid ("microprice") of an l2Book response.
//
//   micro = bestBid + (bestAsk - bestBid) * B / (B + A)
//
// B / A = total size of the top MICRO_LEVELS levels on the bid / ask side (levels with a
// zero, missing or malformed size are skipped). Heavy bids pull the price toward the ask and
// vice versa. Chosen over a VWAP-of-levels blend because this form is a convex combination of
// best bid and best ask, so it is always inside [bid, ask] (never a price nobody quotes), it
// moves continuously as resting sizes change while the touch prices sit still, and summing
// several levels means one tiny order at the touch cannot swing it to an edge. A manipulator can
// still shift it, but only within the current spread (one tick on BTC).
//
// Result is exact (BigInt) and rounded half-up to tick/100 decimals (tick = smallest gap
// between adjacent book prices, at most MICRO_MAX_DP decimals), trailing zeros stripped.
// Returns { price, source, bestBid, bestAsk } or null for an unusable book. Without usable
// sizes on both sides it falls back to the exact plain mid (source BOOK_SOURCE).
function bookPrice(book, levels = MICRO_LEVELS) {
  const bids = Array.isArray(book?.levels?.[0]) ? book.levels[0] : [];
  const asks = Array.isArray(book?.levels?.[1]) ? book.levels[1] : [];
  const bid = bids[0]?.px;
  const ask = asks[0]?.px;
  if (!PRICE.test(bid || '') || !PRICE.test(ask || '') || !(Number(bid) > 0) || !(Number(ask) > Number(bid))) return null;
  const mid = { price: decimalMid(bid, ask), source: BOOK_SOURCE, bestBid: bid, bestAsk: ask };

  const pick = side => side.slice(0, levels).filter(l => l && SIZE.test(l.sz || '') && Number(l.sz) > 0).map(l => l.sz);
  const bidSizes = pick(bids);
  const askSizes = pick(asks);
  if (!bidSizes.length || !askSizes.length) return mid;

  const sizeScale = Math.max(...[...bidSizes, ...askSizes].map(x => (x.split('.')[1] || '').length));
  const sum = xs => xs.reduce((acc, x) => acc + toUnits(x, sizeScale), 0n);
  const B = sum(bidSizes);
  const A = sum(askSizes);
  if (B <= 0n || A <= 0n) return mid;

  // Tick: smallest positive gap between adjacent prices on either side (or the spread).
  const pxs = side => side.map(l => l?.px).filter(px => PRICE.test(px || ''));
  const bidPx = pxs(bids);
  const askPx = pxs(asks);
  const pxScale = Math.max(...[...bidPx, ...askPx].map(x => (x.split('.')[1] || '').length));
  let tick = toUnits(ask, pxScale) - toUnits(bid, pxScale);
  for (const side of [bidPx, askPx]) {
    for (let i = 1; i < side.length; i += 1) {
      let gap = toUnits(side[i], pxScale) - toUnits(side[i - 1], pxScale);
      if (gap < 0n) gap = -gap;
      if (gap > 0n && gap < tick) tick = gap;
    }
  }
  let tickDp = pxScale;
  while (tickDp > 0 && tick % 10n === 0n) { tick /= 10n; tickDp -= 1; }
  tickDp = Math.max(tickDp, fracDigits(bid), fracDigits(ask));
  const dp = Math.min(MICRO_MAX_DP, tickDp + 2);

  // micro * 10^dp = (bid*(A+B) + (ask-bid)*B) * 10^dp / ((A+B) * 10^pxScale), half-up.
  const lo = toUnits(bid, pxScale);
  const hi = toUnits(ask, pxScale);
  const num = (lo * (A + B) + (hi - lo) * B) * 10n ** BigInt(dp);
  const den = (A + B) * 10n ** BigInt(pxScale);
  const units = (2n * num + den) / (2n * den);
  const digits = units.toString().padStart(dp + 1, '0');
  const int = digits.slice(0, digits.length - dp);
  const frac = digits.slice(digits.length - dp).replace(/0+$/, '');
  return { price: frac ? `${int}.${frac}` : int, source: MICRO_SOURCE, bestBid: bid, bestAsk: ask };
}

// Equity/index/commodity perps on builder dexes trade around the clock on a thin book while the
// underlying market is shut. 'weekdays' closes them from Friday 21:00 UTC to Sunday 23:00 UTC.
function scheduleOpen(schedule, at) {
  if (schedule !== 'weekdays') return true;
  const d = new Date(at);
  const day = d.getUTCDay();
  const minutes = d.getUTCHours() * 60 + d.getUTCMinutes();
  if (day === 6) return false;
  if (day === 5 && minutes >= 21 * 60) return false;
  if (day === 0 && minutes < 23 * 60) return false;
  return true;
}

class PriceFeed {
  constructor({ fetchImpl = (...a) => fetch(...a), now = () => Date.now(), url = HL_URL, pollMs = POLL_MS,
    timeoutMs = TIMEOUT_MS, autoStart = true, log = msg => console.info(msg) } = {}) {
    this.fetch = fetchImpl;
    this.now = now;
    this.url = url;
    this.pollMs = pollMs;
    this.timeoutMs = timeoutMs;
    this.autoStart = autoStart;
    this.log = log;
    this.dexes = new Map(); // dex -> { nextAt, failures, inflight, lastOkAt }
    this.symbols = new Map(); // symbol -> { dex, demandUntil, samples: [{t,p,src}], firstAt, changedAt, book, coarse }
    this.chartBooks = new Map(); // Display only. Kept separate from demand, quotes and expiry samples.
    this.bookWindow = { second: -1, count: 0 };
    this.timer = null;
    this.requests = []; // timestamps of outbound requests in the last minute
    this.activeSince = null;
    this.lastLogAt = -Infinity;
  }

  dexState(dex) {
    let s = this.dexes.get(dex);
    if (!s) {
      s = { nextAt: 0, failures: 0, inflight: null, lastOkAt: 0 };
      this.dexes.set(dex, s);
    }
    return s;
  }

  track(asset) {
    if (!this.symbols.has(asset.symbol)) {
      this.symbols.set(asset.symbol, {
        symbol: asset.symbol, dex: asset.dex || '', demandUntil: 0, samples: [], firstAt: 0, changedAt: 0, lastBookAt: 0,
        book: { nextAt: 0, failures: 0, inflight: null }, coarse: [], backfill: null,
      });
    }
    return this.symbols.get(asset.symbol);
  }

  // Someone needs prices of this asset until `until` (default: the next DEMAND_MS).
  demand(asset, until = this.now() + DEMAND_MS) {
    const entry = this.track(asset);
    entry.demandUntil = Math.max(entry.demandUntil, until);
    if (this.autoStart) this.start();
  }

  // A live round: keep the asset polled until just after the round ends.
  hold(asset, endAt) {
    this.demand(asset, Math.max(this.now() + DEMAND_MS, endAt + HOLD_AFTER_END_MS));
  }

  wanted(entry, now) {
    return entry.demandUntil >= now;
  }

  wantedSymbols(now = this.now()) {
    return [...this.symbols].filter(([, e]) => this.wanted(e, now)).map(([symbol]) => symbol);
  }

  note(message) {
    const t = this.now();
    if (t - this.lastLogAt < LOG_EVERY_MS) return;
    this.lastLogAt = t;
    try { this.log(message); } catch { /* A failed diagnostic must not interrupt the price feed. */ }
  }

  start() {
    if (this.timer) return;
    this.activeSince = this.now();
    this.note(`[flash] price feed active (${this.wantedSymbols().length} asset(s))`);
    this.timer = setInterval(() => this.tick(), 250);
    this.timer.unref?.();
  }

  stop() {
    if (this.timer) {
      clearInterval(this.timer);
      this.note('[flash] price feed idle');
    }
    this.timer = null;
    this.activeSince = null;
  }

  // A sample older than FEED_DOWN_MS means the feed was idle (or down): drop the stale history so
  // the chart is backfilled again and staleness is judged on fresh samples only.
  revive(entry, now) {
    const last = entry.samples[entry.samples.length - 1];
    if (!last || now - last.t <= FEED_DOWN_MS || entry.book.inflight) return;
    entry.samples = [];
    entry.coarse = [];
    entry.firstAt = 0;
    entry.changedAt = 0;
    entry.backfill = null;
  }

  tick() {
    const now = this.now();
    const wanted = [...this.symbols.values()].filter(e => this.wanted(e, now));
    if (!wanted.length) {
      this.stop();
      return;
    }
    // allMids is only a fallback: poll a dex while one of its wanted symbols lacks a fresh book mid.
    const dexes = new Set(wanted.filter(e => now - e.lastBookAt >= BOOK_FRESH_MS).map(e => e.dex));
    for (const dex of dexes) {
      const s = this.dexState(dex);
      if (!s.inflight && now >= s.nextAt) this.poll(dex).catch(() => {});
    }
    this.pollBooks();
  }

  takeBookSlot(now) {
    const second = Math.floor(now / 1000);
    if (this.bookWindow.second !== second) this.bookWindow = { second, count: 0 };
    if (this.bookWindow.count >= MAX_BOOKS_PER_SEC) return false;
    this.bookWindow.count += 1;
    return true;
  }

  // Fetch this asset now unless it was fetched within the poll interval: book mid, allMids as the
  // fallback. `chart` also starts the one-off candle backfill for a cold chart.
  async refresh(asset, { chart = true } = {}) {
    const entry = this.track(asset);
    const now = this.now();
    this.revive(entry, now);
    if (chart && !entry.backfill && !entry.samples.length) entry.backfill = this.backfill(asset.symbol).catch(() => {});
    let ok = false;
    if (entry.book.inflight) ok = await entry.book.inflight;
    else if (now >= entry.book.nextAt && this.takeBookSlot(now)) ok = await this.pollBook(asset.symbol);
    else ok = now - entry.lastBookAt < BOOK_FRESH_MS;
    if (!ok) await this.poll(entry.dex);
    return this.latest(asset.symbol);
  }

  // A client is looking at this asset: mark demand, and on a cold feed fetch right away (book +
  // chart backfill) so the first response already has a price and a chart.
  async prime(asset) {
    this.demand(asset);
    const entry = this.symbols.get(asset.symbol);
    const last = this.latest(asset.symbol);
    if (last && this.now() - last.t <= 2 * this.pollMs) return last;
    await this.refresh(asset);
    if (entry.backfill) await entry.backfill;
    return this.latest(asset.symbol);
  }

  // Prices for a list of assets (the asset picker): one shared allMids per dex when the cached
  // values are older than maxAgeMs. Does not create demand, so it starts no polling.
  async glance(assets, maxAgeMs = 5000) {
    const now = this.now();
    const dexes = new Set();
    for (const a of assets) {
      const entry = this.track(a);
      this.revive(entry, now);
      const last = this.latest(a.symbol);
      if (!last || now - last.t > maxAgeMs) dexes.add(a.dex || '');
    }
    await Promise.all([...dexes].map(d => this.poll(d)));
  }

  // For the admin overview: is the feed running, for what, and how many requests it made.
  stats() {
    const now = this.now();
    while (this.requests.length && this.requests[0] < now - 60000) this.requests.shift();
    const assets = this.wantedSymbols(now);
    return {
      state: this.timer || assets.length ? 'active' : 'idle',
      assets,
      requestsLastMinute: this.requests.length,
      activeSince: this.activeSince ? new Date(this.activeSince).toISOString() : null,
    };
  }

  // Order-book mids for wanted symbols, oldest first, within the per-second budget.
  pollBooks() {
    const now = this.now();
    const due = [...this.symbols]
      .filter(([, e]) => this.wanted(e, now) && !e.book.inflight && now >= e.book.nextAt)
      .sort((a, b) => a[1].book.nextAt - b[1].book.nextAt);
    const started = [];
    for (const [symbol, entry] of due) {
      if (!this.takeBookSlot(now)) break;
      this.revive(entry, now);
      started.push(this.pollBook(symbol));
      if (!entry.backfill && !entry.samples.length) entry.backfill = this.backfill(symbol).catch(() => {});
    }
    return Promise.all(started);
  }

  async post(body) {
    const at = this.now();
    this.requests.push(at);
    while (this.requests.length && this.requests[0] < at - 60000) this.requests.shift();
    const response = await this.fetch(this.url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(this.timeoutMs),
      redirect: 'error',
    });
    if (!response.ok) throw new Error('Price source unavailable');
    const data = await response.json();
    // Hyperliquid answers an overloaded request with a literal `null`.
    if (!data || typeof data !== 'object') throw new Error('Price source unavailable');
    return data;
  }

  pollBook(symbol) {
    const entry = this.symbols.get(symbol);
    if (!entry) return Promise.resolve(false);
    const b = entry.book;
    if (b.inflight) return b.inflight;
    b.nextAt = this.now() + this.pollMs;
    b.inflight = (async () => {
      try {
        const book = await this.post({ type: 'l2Book', coin: symbol });
        const priced = bookPrice(book);
        if (!priced) throw new Error('Price source unavailable');
        const t = this.now();
        this.push(entry, t, priced.price, priced.source, { bid: priced.bestBid, ask: priced.bestAsk });
        entry.lastBookAt = t;
        b.failures = 0;
        return true;
      } catch {
        b.failures += 1;
        b.nextAt = this.now() + Math.min(MAX_BACKOFF_MS, this.pollMs * 2 ** b.failures);
        return false;
      } finally {
        b.inflight = null;
      }
    })();
    return b.inflight;
  }

  // Chart history for a cold start: closes of the last 1m candles before the first live sample.
  async backfill(symbol) {
    const entry = this.symbols.get(symbol);
    const endTime = this.now();
    const candles = await this.post({
      type: 'candleSnapshot', req: { coin: symbol, interval: '1m', startTime: endTime - HISTORY_MS, endTime },
    });
    if (!Array.isArray(candles)) return;
    const firstLive = entry.samples[0]?.t ?? Infinity;
    entry.coarse = candles
      .filter(c => c && c.s === symbol && c.i === '1m' && Number.isSafeInteger(c.T) && PRICE.test(c.c || '') && Number(c.c) > 0)
      .map(c => ({ t: c.T + 1, p: c.c }))
      .filter(c => c.t >= endTime - HISTORY_MS && c.t < Math.min(firstLive, endTime))
      .sort((a, b) => a.t - b.t);
  }

  // One shared request per dex; concurrent callers await the same promise.
  poll(dex) {
    const s = this.dexState(dex);
    if (s.inflight) return s.inflight;
    const now = this.now();
    if (now < s.nextAt) return Promise.resolve(false);
    s.nextAt = now + this.pollMs;
    s.inflight = (async () => {
      try {
        const mids = await this.post(dex ? { type: 'allMids', dex } : { type: 'allMids' });
        this.record(dex, mids, this.now());
        s.failures = 0;
        s.lastOkAt = this.now();
        return true;
      } catch {
        s.failures += 1;
        s.nextAt = this.now() + Math.min(MAX_BACKOFF_MS, this.pollMs * 2 ** s.failures);
        return false;
      } finally {
        s.inflight = null;
      }
    })();
    return s.inflight;
  }

  record(dex, mids, t) {
    for (const [symbol, entry] of this.symbols) {
      if (entry.dex !== dex) continue;
      const text = mids[symbol];
      if (typeof text !== 'string' || !PRICE.test(text) || !(Number(text) > 0)) continue;
      // The allMids snapshot lags the book by seconds; do not interleave it with fresher mids.
      if (entry.lastBookAt && t - entry.lastBookAt < BOOK_FRESH_MS) continue;
      this.push(entry, t, text, SOURCE);
    }
  }

  // Every refresh adds a timestamped point, even when the value is unchanged.
  // `book` (best bid/ask behind a book sample) is kept in memory for debugging only.
  push(entry, t, text, src, book) {
    const last = entry.samples[entry.samples.length - 1];
    if (last && t < last.t) return;
    // Preserve the visible minute if revive() resets stale quote state after idle time.
    this.recordChartPoint(entry.symbol, t, text, true);
    if (!entry.firstAt) entry.firstAt = t;
    if (last && last.p !== text) entry.changedAt = t;
    entry.samples.push(book ? { t, p: text, src, book } : { t, p: text, src });
    while (entry.samples.length && entry.samples[0].t < t - HISTORY_MS) entry.samples.shift();
    while (entry.coarse.length && entry.coarse[0].t < t - HISTORY_MS) entry.coarse.shift();
  }

  latest(symbol) {
    const entry = this.symbols.get(symbol);
    return entry?.samples[entry.samples.length - 1] ?? null;
  }

  // A recent price for opening a round. Polls now when the cached sample is too old.
  async quote(asset, maxAgeMs = 1500) {
    this.demand(asset);
    let last = this.latest(asset.symbol);
    if (!last || this.now() - last.t > maxAgeMs) {
      // Join a pending book read first. With ten active markets a full rotation
      // can take two seconds, and allMids ignores books less than 3s old.
      last = await this.refresh(asset, { chart: false });
      if (this.autoStart && last && this.now() - last.t > maxAgeMs) {
        // Allow one short wait for the shared scheduler, never a stale entry.
        const deadline = Date.now() + 800;
        do {
          await new Promise(resolve => setTimeout(resolve, 80));
          last = this.latest(asset.symbol);
        } while (last && this.now() - last.t > maxAgeMs && Date.now() < deadline);
      }
    }
    if (!last || this.now() - last.t > maxAgeMs) return null;
    return { price: last.p, at: last.t, source: last.src || SOURCE };
  }

  // Whether a round may be opened now. Reasons: schedule, no-price, stale, warming-up.
  status(asset, staleSec = 30) {
    const now = this.now();
    const entry = this.symbols.get(asset.symbol);
    const last = entry?.samples[entry.samples.length - 1];
    if (!scheduleOpen(asset.schedule, now)) return { open: false, reason: 'schedule' };
    if (!last || now - last.t > FEED_DOWN_MS) return { open: false, reason: 'no-price' };
    const window = staleSec * 1000;
    const observed = now - entry.firstAt;
    const sinceChange = entry.changedAt ? now - entry.changedAt : observed;
    // The mid did not change across any sample of the last staleSec seconds.
    if (observed >= window && sinceChange >= window) return { open: false, reason: 'stale' };
    // Before a full window was observed (e.g. right after a restart), markets that can close
    // need one observed change. Crypto trades continuously.
    if (observed < window && !entry.changedAt && asset.category !== 'crypto') return { open: false, reason: 'warming-up' };
    return { open: true, reason: null };
  }

  // The first sample at or after `at`, no later than `at + maxDelayMs`.
  sampleAtOrAfter(symbol, at, maxDelayMs) {
    const entry = this.symbols.get(symbol);
    if (!entry) return null;
    const hit = entry.samples.find(s => s.t >= at);
    return hit && hit.t <= at + maxDelayMs ? { price: hit.p, at: hit.t, source: hit.src || SOURCE } : null;
  }

  // A single public subscription per market, shared across sessions. Record exchange
  // timestamps, not arrival times, so a delayed snapshot cannot masquerade as a new tick.
  recordChartBook(book) {
    const t = book?.time;
    const now = this.now();
    if (!Number.isSafeInteger(t) || t > now || t < now - FEED_DOWN_MS || typeof book.coin !== 'string') return false;
    const price = bookPrice(book);
    return !!price && this.recordChartPoint(book.coin, t, price.price);
  }

  recordChartPoint(symbol, t, value, live = false) {
    if (typeof value !== 'string' || !PRICE.test(value) || !(Number(value) > 0)) return false;
    const points = this.chartBooks.get(symbol) ?? [];
    const last = points.at(-1);
    if (last && (t < last.t || (t === last.t && !live))) return false;
    if (last && Math.floor(last.t / 1000) === Math.floor(t / 1000)) {
      if (last.live && !live) return false;
      points.pop();
    }
    points.push({ t, p: value, live });
    while (points[0].t < t - 65000) points.shift();
    this.chartBooks.set(symbol, points);
    return true;
  }

  watchCharts(assets, connect = () => new WebSocket('wss://api.hyperliquid.xyz/ws')) {
    const markets = new Map(assets.map(a => [a.symbol, a]));
    let socket, timer, stopped = false, delay = 1000;
    const retry = () => {
      clearTimeout(timer);
      const previous = socket;
      socket = null;
      previous?.close();
      if (stopped) return;
      timer = setTimeout(open, delay);
      timer.unref?.();
      delay = Math.min(MAX_BACKOFF_MS, delay * 2);
    };
    const watchdog = () => {
      clearTimeout(timer);
      timer = setTimeout(retry, 15000);
      timer.unref?.();
    };
    const open = () => {
      try {
        const ws = socket = connect();
        watchdog();
        ws.onopen = () => {
          if (socket !== ws) return;
          for (const coin of markets.keys()) {
            ws.send(JSON.stringify({ method: 'subscribe', subscription: { type: 'l2Book', coin } }));
          }
        };
        ws.onmessage = event => {
          if (socket !== ws) return;
          let msg;
          try { msg = JSON.parse(event.data); } catch { return; }
          const asset = markets.get(msg?.data?.coin);
          if (msg?.channel !== 'l2Book' || !asset || !scheduleOpen(asset.schedule, this.now())) return;
          if (this.recordChartBook(msg.data)) {
            delay = 1000;
            watchdog();
          }
        };
        ws.onerror = ws.onclose = () => { if (socket === ws) retry(); };
      } catch { retry(); }
    };
    // When the stream stalls, use one mid-price snapshot per affected dex.
    // Do not call poll(): that would also populate the settlement samples.
    const fallback = new Map();
    const check = () => {
      const now = this.now();
      const missing = assets.filter(a => scheduleOpen(a.schedule, now) &&
        now - (this.chartBooks.get(a.symbol)?.at(-1)?.t ?? 0) >= 2500);
      for (const dex of new Set(missing.map(a => a.dex || ''))) {
        const state = fallback.get(dex) ?? { next: 0, delay: 3000 };
        if (now < state.next) continue;
        state.next = Infinity;
        fallback.set(dex, state);
        this.post(dex ? { type: 'allMids', dex } : { type: 'allMids' }).then(mids => {
          if (stopped) return;
          const at = this.now();
          for (const asset of missing) {
            if ((asset.dex || '') !== dex) continue;
            if ((this.chartBooks.get(asset.symbol)?.at(-1)?.t ?? 0) > now) continue;
            this.recordChartPoint(asset.symbol, at, mids[asset.symbol]);
          }
          state.delay = 3000;
          state.next = now + state.delay;
        }).catch(() => {
          state.delay = Math.min(MAX_BACKOFF_MS, state.delay * 2);
          state.next = this.now() + state.delay;
        });
      }
    };
    open();
    const monitor = setInterval(check, 1000);
    monitor.unref?.();
    return () => { stopped = true; clearInterval(monitor); retry(); };
  }

  // Last `seconds` of prices at 1 s resolution (last value seen in each second), at most
  // SERIES_POINTS points. Backfilled candle closes before the first live sample carry coarse: true.
  series(symbol, seconds = 120) {
    const entry = this.symbols.get(symbol);
    const from = this.now() - seconds * 1000;
    const buckets = new Map();
    // The actual live quote wins when both feeds observed the same second.
    for (const source of [this.chartBooks.get(symbol), entry?.samples]) {
      for (const s of source ?? []) if (s.t >= from) buckets.set(Math.floor(s.t / 1000), s);
    }
    const live = [...buckets].sort(([a], [b]) => a - b)
      .map(([sec, s]) => ({ t: new Date(sec * 1000).toISOString(), p: Number(s.p) }));
    const firstLive = live.length ? Date.parse(live[0].t) : Infinity;
    const coarse = (entry?.coarse ?? [])
      .filter(c => c.t >= from && c.t < firstLive)
      .map(c => ({ t: new Date(c.t).toISOString(), p: Number(c.p), coarse: true }));
    return [...coarse, ...live].slice(-SERIES_POINTS);
  }
}

const feed = new PriceFeed();

module.exports = { PriceFeed, feed, scheduleOpen, decimalMid, bookPrice, SOURCE, BOOK_SOURCE, MICRO_SOURCE, MICRO_LEVELS, SERIES_POINTS, DEMAND_MS, HOLD_AFTER_END_MS };
