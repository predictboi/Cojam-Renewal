-- Signed participation points. Never mirror a convertible on-chain balance here.
CREATE TABLE activity_ledger (
  id bigserial PRIMARY KEY,
  wallet text NOT NULL CHECK (wallet = lower(wallet)),
  event text NOT NULL CHECK (event ~ '^(flash|extra)/.{1,180}$'),
  delta bigint NOT NULL CHECK (delta <> 0),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE(wallet,event)
);
CREATE INDEX activity_history ON activity_ledger (wallet,id DESC);
