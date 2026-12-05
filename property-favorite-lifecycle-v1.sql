CREATE TABLE IF NOT EXISTS property_favorite_lifecycle (
 favorite_key TEXT PRIMARY KEY,
 revision INTEGER NOT NULL,
 state TEXT NOT NULL CHECK(state IN ('active','ended','sold','unknown')),
 checked_at TEXT NOT NULL,
 source_url TEXT NOT NULL DEFAULT '',
 evidence TEXT NOT NULL DEFAULT '',
 price_man REAL,
 specs_json TEXT NOT NULL DEFAULT '{}',
 company TEXT NOT NULL DEFAULT '',
 person TEXT NOT NULL DEFAULT '',
 phone TEXT NOT NULL DEFAULT '',
 email TEXT NOT NULL DEFAULT ''
);
