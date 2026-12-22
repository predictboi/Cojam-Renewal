# Flash Market on COJAM staging

The chart, board and price feed come from polyquest-solana/fc-frontend at
fd399c278c01858b1ae23ecb55c87eac5b374904 and polyquest-solana/fc-api at
90b01f6d1ee0320880d2faf38398045524b41064. The COJAM service runs its own
rounds in the existing staging SQLite database. It does not connect to Forecast
accounts, submit exchange orders or send on-chain transactions.

Open /live from the menu or the daily completion screen. An account needs
today's complete/YYYY-MM-DD credit (KST) to start. The spendable amount is
the signed sum of journal entries, excluding any UI-only demo balance.

- Choose 10–100 P per asset. A request reserves all stakes atomically. A player
  may hold one round per asset. Retry a start with the same requestId to avoid
  a second charge. Each round lasts 60 seconds from server acceptance.
- Switching once before 45 seconds resets the reference price. It consumes
  10% of the reserved stake, rounded down with a minimum of 1 P.
- Only live Hyperliquid book or mid samples count. Historical candles are
  for chart display. Settlement uses the first sample within 60 seconds
  from expiry. A win pays twice the remaining stake including principal.
  A tie or missing sample refunds the remaining stake.
- A 500 ms sweep resumes pending rounds on restart. Settlement and the journal
  entry commit together. Flash debits cannot be counted as CT conversions.
  The rolling 24-hour and all-time rankings use net P on settled rounds.

Run node --test staging/flash.test.mjs staging/ledger.test.mjs staging/extra.test.mjs
from platform. The tests use an in-memory database, a controlled clock and simulated prices.

## Chart history

Staging shares one Hyperliquid l2Book WebSocket across the ten markets. It
keeps the most recent observation per second in a 65-second memory buffer.
When updates stall, a shared allMids snapshot covers the affected markets on
each dex, with backoff on failure. The API returns up to 63 seconds per asset
for a 60-second viewport, including a small margin for the left edge.
After restart or a source outage the history fills as actual samples arrive.
A local fixture or a custom HTTP source does not start the public stream.

This buffer is for display only. The separate HTTP feed controls live
eligibility, quotes, flips and settlement, and wins timestamp collisions.
