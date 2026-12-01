-- Stage migration: apply only after worker and end-to-end verification.
CREATE TABLE IF NOT EXISTS property_detail_review_jobs (
  job_id TEXT PRIMARY KEY,
  canonical_id TEXT NOT NULL,
  source_id TEXT NOT NULL,
  source TEXT NOT NULL CHECK(source IN ('property','ranking','archive')),
  status TEXT NOT NULL CHECK(status IN ('queued','running','waiting_reply','completed','blocked','failed')),
  requested_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  claimed_by TEXT,
  claim_token TEXT,
  result_json TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS property_detail_review_active
ON property_detail_review_jobs(canonical_id)
WHERE status IN ('queued','running','waiting_reply','blocked','failed');
CREATE INDEX IF NOT EXISTS property_detail_review_queue
ON property_detail_review_jobs(status,requested_at);
