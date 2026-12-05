CREATE TABLE IF NOT EXISTS property_listing_archive (
 canonical_id TEXT PRIMARY KEY, source_id TEXT NOT NULL, label TEXT NOT NULL,
 source_url TEXT NOT NULL, reason TEXT NOT NULL CHECK(reason IN ('listing_ended','sold')),
 observed_at TEXT NOT NULL, evidence_kind TEXT NOT NULL,
 evidence_json TEXT NOT NULL CHECK(json_valid(evidence_json)),
 expected_revision INTEGER NOT NULL, archived_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS property_listing_check_state (
 canonical_id TEXT PRIMARY KEY, checked_at TEXT NOT NULL,
 result TEXT NOT NULL CHECK(result IN ('ended','active','review')),
 evidence_json TEXT NOT NULL CHECK(json_valid(evidence_json))
);
CREATE TRIGGER IF NOT EXISTS listing_archive_guard BEFORE INSERT ON property_listing_archive
BEGIN
 SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM property_favorites f WHERE f.favorite_key=NEW.canonical_id AND f.selected=1 AND f.revision=NEW.expected_revision AND f.source_id=NEW.source_id) THEN RAISE(ABORT,'favorite_revision_conflict') END;
END;
CREATE TRIGGER IF NOT EXISTS listing_archive_apply AFTER INSERT ON property_listing_archive
BEGIN
 INSERT INTO property_favorite_tracker(canonical_id,source_id,label,signal,grip_status,inventory_status,updated_by,updated_at)
 VALUES(NEW.canonical_id,NEW.source_id,NEW.label,'red','closed','ended','listing_archive',NEW.observed_at)
 ON CONFLICT(canonical_id) DO UPDATE SET signal='red',grip_status='closed',inventory_status='ended',updated_by='listing_archive',updated_at=NEW.observed_at;
 UPDATE property_favorites SET selected=0,revision=revision+1,updated_at=CURRENT_TIMESTAMP WHERE favorite_key=NEW.canonical_id AND selected=1 AND revision=NEW.expected_revision;
 UPDATE property_favorite_document_requests SET status='cancelled',updated_at=CURRENT_TIMESTAMP WHERE favorite_key=NEW.canonical_id AND status='history_pending';
END;
-- Guard against a stale agent resurrecting a terminal favorite.
CREATE TRIGGER IF NOT EXISTS listing_archive_no_reselect BEFORE UPDATE OF selected ON property_favorites
WHEN NEW.selected=1 AND EXISTS(SELECT 1 FROM property_listing_archive a WHERE a.canonical_id=NEW.favorite_key)
BEGIN SELECT RAISE(ABORT,'listing_archived'); END;
CREATE TRIGGER IF NOT EXISTS listing_archive_keep_terminal AFTER UPDATE OF signal,grip_status,inventory_status ON property_favorite_tracker
WHEN (NEW.signal<>'red' OR NEW.grip_status<>'closed' OR NEW.inventory_status<>'ended')
AND EXISTS(SELECT 1 FROM property_listing_archive a WHERE a.canonical_id=NEW.canonical_id)
BEGIN UPDATE property_favorite_tracker SET signal='red',grip_status='closed',inventory_status='ended' WHERE canonical_id=NEW.canonical_id; END;
