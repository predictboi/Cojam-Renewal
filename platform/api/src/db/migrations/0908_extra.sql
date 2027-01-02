-- All times in ms. One global question per hour. The client never supplies market terms.
CREATE TABLE extra_questions (
  id text PRIMARY KEY, event text NOT NULL UNIQUE, market jsonb NOT NULL,
  published bigint NOT NULL, closes bigint NOT NULL, due bigint NOT NULL,
  retry bigint NOT NULL DEFAULT 0, issue text, evidence jsonb, observed bigint,
  answer smallint CHECK (answer BETWEEN 0 AND 2), settled bigint,
  CHECK (published < closes AND closes < due),
  CHECK ((answer IS NULL) = (settled IS NULL)),
  CHECK ((observed IS NULL) = (evidence IS NULL)),
  CHECK (observed IS NULL OR observed >= due),
  CHECK (settled IS NULL OR (observed IS NOT NULL AND settled >= observed))
);
CREATE INDEX extra_due ON extra_questions (retry,due) WHERE settled IS NULL;
CREATE INDEX extra_open ON extra_questions (closes);
CREATE TABLE extra_picks (
  wallet text NOT NULL, id text NOT NULL REFERENCES extra_questions(id),
  choice smallint NOT NULL CHECK (choice IN (1,2)), picked bigint NOT NULL,
  day_id bigint NOT NULL, reward smallint NOT NULL CHECK (reward IN (5,10,15)),
  PRIMARY KEY(wallet,id)
);
CREATE INDEX extra_trend ON extra_picks(id,picked);
CREATE INDEX extra_history ON extra_picks(wallet,picked DESC);
CREATE TABLE extra_comments (
  n bigserial PRIMARY KEY, wallet text NOT NULL, id text NOT NULL,
  body text NOT NULL, at bigint NOT NULL, hidden boolean NOT NULL DEFAULT false,
  FOREIGN KEY(wallet,id) REFERENCES extra_picks(wallet,id)
);
CREATE INDEX extra_thread ON extra_comments(id,n DESC);
CREATE INDEX extra_recent ON extra_comments(wallet,at);
CREATE TABLE extra_reactions (
  n bigint NOT NULL REFERENCES extra_comments(n), wallet text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('like','report')), PRIMARY KEY(n,wallet,kind)
);
CREATE TABLE extra_notices(wallet text PRIMARY KEY, enabled boolean NOT NULL);
