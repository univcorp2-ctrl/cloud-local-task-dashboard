-- Additive only; existing properties, offers and document queues are unchanged.
CREATE TABLE IF NOT EXISTS property_feedback (
  request_id TEXT PRIMARY KEY,
  scope TEXT NOT NULL CHECK (scope IN ('property','list')),
  target_key TEXT NOT NULL,
  target_json TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('comment','instruction')),
  agent TEXT NOT NULL CHECK (agent IN ('none','dot','codex','antigravity','muse')),
  body TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('saved','queued','running','completed','held','failed')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS property_feedback_target_created ON property_feedback(scope,target_key,created_at DESC);
CREATE INDEX IF NOT EXISTS property_feedback_queue ON property_feedback(agent,status,created_at);
