-- A review is a support request. It cannot mutate the market, settlement, or rewards.
CREATE TABLE oracle_appeals (
  id bigserial PRIMARY KEY,
  wallet text NOT NULL,
  market_id bigint NOT NULL REFERENCES markets(market_id),
  reason text NOT NULL CHECK (reason IN ('source', 'rule', 'other')),
  detail text NOT NULL CHECK (char_length(trim(detail)) BETWEEN 10 AND 500),
  status text NOT NULL DEFAULT 'received' CHECK (status IN ('received','reviewing','closed')),
  reply text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (wallet, market_id),
  CHECK (status <> 'closed' OR char_length(trim(coalesce(reply,''))) > 0)
);
CREATE INDEX oracle_appeals_queue ON oracle_appeals(status,id);
