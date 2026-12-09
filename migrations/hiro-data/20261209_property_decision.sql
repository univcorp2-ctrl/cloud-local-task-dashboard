CREATE TABLE IF NOT EXISTS property_decision_packets (
  event_id TEXT PRIMARY KEY,
  canonical_id TEXT NOT NULL,
  lane TEXT NOT NULL CHECK(lane IN ('kodate','kanashin','shizuoka','jfc','yokohama','other')),
  verified_at TEXT NOT NULL,
  payload TEXT NOT NULL CHECK(json_valid(payload))
);
CREATE INDEX IF NOT EXISTS property_decision_current
ON property_decision_packets(canonical_id,lane,verified_at DESC);
