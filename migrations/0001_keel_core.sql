PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS workspaces (
  id TEXT PRIMARY KEY,
  owner_address TEXT,
  mode TEXT NOT NULL CHECK (mode IN ('paper','live-intelligence','local-test')),
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS market_observations (
  id TEXT PRIMARY KEY,
  workspace_id TEXT,
  source TEXT NOT NULL,
  provider_object_id TEXT,
  network TEXT NOT NULL,
  payload_digest TEXT,
  observed_at TEXT NOT NULL,
  received_at TEXT NOT NULL,
  freshness_seconds INTEGER,
  confidence TEXT,
  FOREIGN KEY (workspace_id) REFERENCES workspaces(id)
);

CREATE TABLE IF NOT EXISTS decisions (
  id TEXT PRIMARY KEY,
  workspace_id TEXT,
  mode TEXT NOT NULL,
  objective TEXT NOT NULL,
  horizon_days INTEGER NOT NULL,
  policy_version TEXT NOT NULL,
  observation_ids TEXT NOT NULL,
  payload TEXT NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (workspace_id) REFERENCES workspaces(id)
);

CREATE TABLE IF NOT EXISTS experiments (
  id TEXT PRIMARY KEY,
  workspace_id TEXT,
  mode TEXT NOT NULL CHECK (mode IN ('paper','local-test','live')),
  payload TEXT NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (workspace_id) REFERENCES workspaces(id)
);

CREATE TABLE IF NOT EXISTS paper_ledger (
  id TEXT PRIMARY KEY,
  experiment_id TEXT NOT NULL,
  policy_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  asset_mint TEXT,
  quantity_raw TEXT,
  value_usd_e12 TEXT,
  source_observation_id TEXT,
  created_at TEXT NOT NULL,
  UNIQUE (experiment_id, policy_id, event_type, created_at),
  FOREIGN KEY (experiment_id) REFERENCES experiments(id)
);

CREATE TABLE IF NOT EXISTS transaction_intents (
  id TEXT PRIMARY KEY,
  signer_address TEXT NOT NULL,
  cluster TEXT NOT NULL,
  mode TEXT NOT NULL,
  message_hash TEXT NOT NULL,
  max_debit_raw TEXT NOT NULL,
  min_output_raw TEXT,
  expires_at TEXT NOT NULL,
  state TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS transaction_receipts (
  signature TEXT PRIMARY KEY,
  intent_id TEXT NOT NULL,
  slot INTEGER,
  status TEXT NOT NULL,
  metadata TEXT NOT NULL,
  confirmed_at TEXT,
  FOREIGN KEY (intent_id) REFERENCES transaction_intents(id)
);

CREATE INDEX IF NOT EXISTS idx_market_observations_source_time ON market_observations(source, observed_at);
CREATE INDEX IF NOT EXISTS idx_experiments_created_at ON experiments(created_at);
