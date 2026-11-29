CREATE TABLE IF NOT EXISTS property_exclusions (
 exclusion_key TEXT PRIMARY KEY, source_id TEXT NOT NULL, source TEXT NOT NULL CHECK(source IN ('property','ranking','archive')), label TEXT NOT NULL,
 excluded INTEGER NOT NULL CHECK(excluded IN(0,1)), revision INTEGER NOT NULL DEFAULT 1, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_property_exclusions_active ON property_exclusions(excluded,updated_at DESC);
