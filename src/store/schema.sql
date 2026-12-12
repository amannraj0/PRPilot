-- PR Pilot schema (PostgreSQL). Applied automatically on first connection.

CREATE TABLE IF NOT EXISTS app_config (
  id            INT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  app_id        TEXT NOT NULL,
  slug          TEXT NOT NULL,
  owner         TEXT NOT NULL DEFAULT '',
  html_url      TEXT NOT NULL DEFAULT '',
  secrets       TEXT NOT NULL,              -- AES-256-GCM: private key, webhook secret, client secret
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS installations (
  id            BIGINT PRIMARY KEY,
  account       TEXT NOT NULL,
  account_type  TEXT NOT NULL DEFAULT '',
  repos         JSONB NOT NULL DEFAULT '[]',
  active        BOOLEAN NOT NULL DEFAULT true,
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Webhook deliveries already processed (GitHub retries on timeouts).
CREATE TABLE IF NOT EXISTS deliveries (
  id            TEXT PRIMARY KEY,
  event         TEXT NOT NULL,
  received_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Job queue: workers claim with FOR UPDATE SKIP LOCKED.
CREATE TABLE IF NOT EXISTS jobs (
  id            BIGSERIAL PRIMARY KEY,
  kind          TEXT NOT NULL,
  dedupe_key    TEXT,
  payload       JSONB NOT NULL,
  status        TEXT NOT NULL DEFAULT 'queued',   -- queued | running | done | failed
  attempts      INT NOT NULL DEFAULT 0,
  max_attempts  INT NOT NULL DEFAULT 3,
  run_after     TIMESTAMPTZ NOT NULL DEFAULT now(),
  locked_by     TEXT,
  locked_at     TIMESTAMPTZ,
  error         TEXT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS jobs_ready ON jobs (status, run_after, id);
CREATE UNIQUE INDEX IF NOT EXISTS jobs_dedupe ON jobs (dedupe_key) WHERE status IN ('queued', 'running');

CREATE TABLE IF NOT EXISTS reviews (
  id            BIGSERIAL PRIMARY KEY,
  repo          TEXT NOT NULL,
  pr_number     INT NOT NULL,
  head_sha      TEXT NOT NULL,
  title         TEXT NOT NULL,
  author        TEXT,
  trigger       TEXT,
  mode          TEXT NOT NULL,
  model         TEXT NOT NULL,
  status        TEXT NOT NULL,                 -- done | failed
  summary       TEXT NOT NULL DEFAULT '',
  findings      JSONB NOT NULL DEFAULT '[]',
  dropped       INT NOT NULL DEFAULT 0,
  tests         JSONB NOT NULL DEFAULT '[]',
  usage         JSONB NOT NULL DEFAULT '{}',
  trace         JSONB NOT NULL DEFAULT '[]',
  diff          JSONB NOT NULL DEFAULT '{}',
  duration_ms   INT NOT NULL DEFAULT 0,
  review_url    TEXT,
  error         TEXT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS reviews_recent ON reviews (created_at DESC);
CREATE INDEX IF NOT EXISTS reviews_repo ON reviews (repo, pr_number);

CREATE TABLE IF NOT EXISTS memory (
  id            BIGSERIAL PRIMARY KEY,
  repo          TEXT NOT NULL,
  kind          TEXT NOT NULL,                 -- convention | suppression
  text          TEXT NOT NULL,
  key           TEXT NOT NULL,
  path          TEXT,
  reason        TEXT,
  added_by      TEXT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (repo, kind, key)
);
