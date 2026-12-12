PRAGMA foreign_keys = ON;

ALTER TABLE experiment_streams ADD COLUMN version INTEGER NOT NULL DEFAULT 0;

ALTER TABLE idempotency_keys ADD COLUMN request_digest TEXT;

CREATE TABLE IF NOT EXISTS receipt_integrity (
  receipt_id TEXT PRIMARY KEY,
  state_digest TEXT NOT NULL,
  observations_digest TEXT NOT NULL,
  payload_digest TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (receipt_id) REFERENCES receipts(id)
);

CREATE INDEX IF NOT EXISTS idx_receipt_integrity_updated_at ON receipt_integrity(updated_at DESC);
