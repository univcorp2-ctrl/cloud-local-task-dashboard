-- Additive request/heartbeat schema; no property data changed.
CREATE TABLE IF NOT EXISTS property_detail_requests (
 request_id TEXT PRIMARY KEY, canonical_id TEXT NOT NULL, source_id TEXT NOT NULL,
 source TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'queued'
 CHECK(status IN ('queued','running','awaiting_reply','done','hold','failed')),
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 evidence_json TEXT, lease_until TEXT, worker_id TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_property_detail_active
 ON property_detail_requests(canonical_id) WHERE status IN ('queued','running','awaiting_reply','hold');

CREATE TABLE IF NOT EXISTS property_detail_worker_health (
 id INTEGER PRIMARY KEY CHECK(id=1), updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 worker_id TEXT NOT NULL, state TEXT NOT NULL
);
