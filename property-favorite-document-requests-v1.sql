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
