import unittest
import sqlite3
from pathlib import Path
from listing_archive_scan import classify, valid_url, sqlval
class Classifier(unittest.TestCase):
 def test_kenbiya(self):
  self.assertEqual(classify("<h1>広告主により掲載終了となりました</h1><p>売却済み／販売中止／掲載中止</p>")[0],"ended")
 def test_related_not_end(self):
  self.assertEqual(classify("<h1>販売中物件</h1><p>別の広告は掲載終了となりました</p>")[0],"review")
 def test_login(self):
  self.assertEqual(classify("<h1>ログイン</h1>")[0],"review")
 def test_no_ssrf(self):
  for url in ["http://www.kenbiya.com/a","https://www.kenbiya.com@evil.example/a","https://127.0.0.1/a","https://www.kenbiya.com/"]:self.assertFalse(valid_url(url))
 def test_sql(self):self.assertEqual(sqlval("a'b"),"'a''b'")
 def test_archive_atomic(self):
  d=sqlite3.connect(":memory:")
  d.executescript("""CREATE TABLE property_favorites(favorite_key TEXT PRIMARY KEY,source_id TEXT,label TEXT,selected INT,revision INT,updated_at TEXT);
CREATE TABLE property_favorite_tracker(canonical_id TEXT PRIMARY KEY,source_id TEXT,label TEXT,signal TEXT,grip_status TEXT,inventory_status TEXT,updated_by TEXT,updated_at TEXT,doc_status TEXT,offer_status TEXT);
CREATE TABLE property_favorite_document_requests(favorite_key TEXT PRIMARY KEY,status TEXT,updated_at TEXT);
INSERT INTO property_favorites VALUES('k','s','test',1,1,'old');
INSERT INTO property_favorite_tracker VALUES('k','s','test','green','gripped','available','old','old','received','sent');
INSERT INTO property_favorite_document_requests VALUES('k','received','old');""")
  d.executescript((Path(__file__).resolve().parents[1]/"property-listing-archive-v1.sql").read_text(encoding="utf-8"))
  ins="INSERT INTO property_listing_archive(canonical_id,source_id,label,source_url,reason,observed_at,evidence_kind,evidence_json,expected_revision) VALUES('k','s','test','https://example.com','listing_ended','2026-12-05','test','{}',?)"
  with self.assertRaises(sqlite3.IntegrityError):d.execute(ins,(2,))
  self.assertEqual(d.execute("SELECT selected FROM property_favorites").fetchone()[0],1)
  d.execute(ins,(1,))
  self.assertEqual(d.execute("SELECT selected,revision FROM property_favorites").fetchone(),(0,2))
  self.assertEqual(d.execute("SELECT signal,grip_status,inventory_status,doc_status,offer_status FROM property_favorite_tracker").fetchone(),("red","closed","ended","received","sent"))
  self.assertEqual(d.execute("SELECT status FROM property_favorite_document_requests").fetchone()[0],"received")
  with self.assertRaises(sqlite3.IntegrityError):d.execute(ins,(1,))
if __name__=="__main__":unittest.main()
