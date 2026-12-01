import sqlite3, unittest, uuid
from pathlib import Path
from property_detail_dispatch import run
class DB:
 def __init__(self):
  self.db=sqlite3.connect(':memory:');self.db.row_factory=sqlite3.Row
  self.db.executescript((Path(__file__).resolve().parents[1]/'property-detail-check-v1.sql').read_text())
 def rows(self,q,p=None):return [dict(r) for r in self.db.execute(q,p or []).fetchall()]
 def query(self,q,p=None):self.db.execute(q,p or [])
class TestDispatcher(unittest.TestCase):
 def test_synthetic(self):
  d=DB();rid=str(uuid.uuid4());d.query("INSERT INTO property_detail_requests(request_id,canonical_id,source_id,source) VALUES(?,?,?,?)",[rid,'test:'+rid,rid,'selftest'])
  run(d)
  r=d.rows("SELECT status,evidence_json FROM property_detail_requests WHERE request_id=?",[rid])[0]
  self.assertEqual(r['status'],'done');self.assertIn('no external action',r['evidence_json']);self.assertEqual(d.rows('SELECT state FROM property_detail_worker_health')[0]['state'],'idle')
