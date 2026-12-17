-- Non-convertible bonuses. Neither table affects token conversions or the prediction ledger.
CREATE TABLE mission_visits (
  wallet text NOT NULL,
  day_id integer NOT NULL,
  kind text NOT NULL CHECK (kind IN ('results', 'briefing')),
  visited_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (wallet, day_id, kind)
);
CREATE TABLE mission_claims (
  wallet text NOT NULL,
  mission_key text NOT NULL,
  bonus integer NOT NULL CHECK (bonus > 0),
  claimed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (wallet, mission_key)
);
