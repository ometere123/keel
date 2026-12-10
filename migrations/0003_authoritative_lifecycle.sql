PRAGMA foreign_keys = ON;

ALTER TABLE workspace_sessions ADD COLUMN expires_at TEXT;
ALTER TABLE workspace_sessions ADD COLUMN revoked_at TEXT;
ALTER TABLE workspace_sessions ADD COLUMN auth_method TEXT NOT NULL DEFAULT 'anonymous-paper';
ALTER TABLE workspace_sessions ADD COLUMN wallet_address TEXT;

CREATE TABLE IF NOT EXISTS idempotency_keys (
  owner_key TEXT NOT NULL,
  route TEXT NOT NULL,
  idempotency_key TEXT NOT NULL,
  response_status INTEGER NOT NULL,
  response_payload TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (owner_key, route, idempotency_key)
);

CREATE TABLE IF NOT EXISTS experiment_streams (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL,
  receipt_id TEXT NOT NULL UNIQUE,
  state TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (workspace_id) REFERENCES workspaces(id)
);

CREATE TABLE IF NOT EXISTS experiment_observations (
  stream_id TEXT NOT NULL,
  sequence INTEGER NOT NULL,
  observed_at TEXT NOT NULL,
  payload TEXT NOT NULL,
  payload_digest TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (stream_id, sequence),
  FOREIGN KEY (stream_id) REFERENCES experiment_streams(id)
);

CREATE TABLE IF NOT EXISTS experiment_policy_events (
  stream_id TEXT NOT NULL,
  policy_id TEXT NOT NULL,
  event_sequence INTEGER NOT NULL,
  event_type TEXT NOT NULL,
  payload TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (stream_id, policy_id, event_sequence),
  FOREIGN KEY (stream_id) REFERENCES experiment_streams(id)
);

CREATE TABLE IF NOT EXISTS wallet_challenges (
  id TEXT PRIMARY KEY,
  owner_key TEXT NOT NULL,
  wallet_address TEXT NOT NULL,
  message TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  used_at TEXT,
  created_at TEXT NOT NULL,
  FOREIGN KEY (owner_key) REFERENCES workspace_sessions(owner_key)
);

CREATE INDEX IF NOT EXISTS idx_experiment_observations_stream_time ON experiment_observations(stream_id, observed_at);
CREATE INDEX IF NOT EXISTS idx_wallet_challenges_owner ON wallet_challenges(owner_key, created_at DESC);

CREATE TABLE IF NOT EXISTS decision_outcomes (
  decision_id TEXT NOT NULL,
  observed_at TEXT NOT NULL,
  payload TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (decision_id, observed_at),
  FOREIGN KEY (decision_id) REFERENCES decisions(id)
);
