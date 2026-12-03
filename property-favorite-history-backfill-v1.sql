-- Run only after reviewing the selected identities and the existing worker's send gates.
-- Enqueue history reconciliation, not outreach; never overwrite an existing decision.
INSERT OR IGNORE INTO property_favorite_document_requests(favorite_key,source_id,source,status)
SELECT f.favorite_key,f.source_id,f.source,'history_pending'
FROM property_favorites f
WHERE f.selected=1
  AND f.source IN ('archive','ranking','property')
  AND length(trim(f.favorite_key))>0 AND length(trim(f.source_id))>0;
