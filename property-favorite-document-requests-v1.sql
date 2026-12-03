CREATE TABLE IF NOT EXISTS property_favorite_document_requests (
  favorite_key TEXT PRIMARY KEY,
  source_id TEXT NOT NULL,
  source TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'history_pending'
    CHECK (status IN ('history_pending','history_found','hold','sent','cancelled')),
  note TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Preserve held requests in history. A new owner click can request a fresh review.
CREATE UNIQUE INDEX IF NOT EXISTS idx_property_detail_processing
  ON property_detail_requests(canonical_id) WHERE status IN ('queued','running','awaiting_reply');
DROP INDEX IF EXISTS idx_property_detail_active;
