CREATE TABLE IF NOT EXISTS property_preliminary_scores (
 property_id TEXT PRIMARY KEY, source_row_hash TEXT NOT NULL, formula_sha TEXT NOT NULL, total_score INTEGER NOT NULL CHECK(total_score BETWEEN 0 AND 100), rank TEXT NOT NULL, score_json TEXT NOT NULL CHECK(json_valid(score_json)), computed_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
