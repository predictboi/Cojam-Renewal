-- One verifiable observation and one reservation per wallet/market in a request.
-- Storage is independent of the staging simulator and the convertible on-chain ledger.
CREATE TABLE flash_positions (
  id uuid PRIMARY KEY,
  wallet text NOT NULL REFERENCES users(wallet),
  request_id uuid NOT NULL,
  asset text NOT NULL,
  starts bigint NOT NULL,
  ends bigint NOT NULL CHECK (ends > starts),
  settled bigint CHECK (settled >= ends),
  net integer,
  body jsonb NOT NULL,
  CHECK ((settled IS NULL) = (net IS NULL)),
  CHECK ((settled IS NULL) = (body->>'status' = 'OPEN')),
  UNIQUE (wallet,request_id,asset)
);
CREATE UNIQUE INDEX flash_active_asset ON flash_positions(wallet,asset) WHERE settled IS NULL;
CREATE INDEX flash_deadline ON flash_positions(ends,id) WHERE settled IS NULL;
CREATE INDEX flash_history ON flash_positions(wallet,starts DESC);
CREATE INDEX flash_ranking ON flash_positions(settled) WHERE settled IS NOT NULL;
