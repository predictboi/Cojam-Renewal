-- Weekly, private and independent of referral rewards. No individual picks are copied.
CREATE TABLE friend_challenges (
  week_id bigint NOT NULL,
  wallet text NOT NULL REFERENCES users(wallet) ON DELETE CASCADE,
  code text NOT NULL CHECK (code ~ '^[0-9A-F]{10}$'),
  slot smallint NOT NULL CHECK (slot BETWEEN 1 AND 12),
  PRIMARY KEY (week_id, wallet),
  UNIQUE (week_id, code, slot)
);
