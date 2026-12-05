import sqlite3
import unittest
from check_favorite_listings import SCHEMA, ARCHIVE, SAVE, check_record, classify, listing_url

URL = "https://suumo.jp/chukoikkodate/tokyo/sc_x/nc_123/"
ALT = "https://www.stepon.co.jp/pro/detail_123/"
ENDED = ("ended", "掲載終了", "", "", "", "")
ACTIVE = ("active", "価格表示", "テスト不動産", "", "", "")
UNKNOWN = ("unknown", "取得不可", "", "", "", "")


class ListingTests(unittest.TestCase):
    def test_only_exact_allowed_listing_urls_no_redirect(self):
        self.assertEqual(listing_url(URL + "?ref=test#tail"), URL)
        for url in ("https://suumo.jp@invalid.test/", "https://suumo.jp:443/chukoikkodate/tokyo/sc_x/nc_123/", "http://suumo.jp/", "https://suumo.jp/?next=" + URL, "https://127.0.0.1/"):
            self.assertEqual(listing_url(url), "")

    def test_discontinued_is_not_sold(self):
        self.assertEqual(classify("<h1>この物件は掲載終了しました</h1>", URL)[0], "ended")
        self.assertEqual(classify("<h1>成約済み</h1>", URL)[0], "sold")
        self.assertEqual(classify("<title>404 Not Found</title><p>成約済み</p>", URL)[0], "unknown")
        self.assertEqual(classify("<title>Access denied</title><h1>成約済み</h1>", URL)[0], "unknown")

    def test_suumo_extracts_only_labelled_contact(self):
        markup = """<h1>試験戸建て 780万円</h1><p>線「試験」歩12分 土地面積73.02㎡ 建物面積61.27㎡</p><table><tr><th>担当者より</th>
        <td>担当者 試験 太郎 年齢 30代</td></tr><tr><th>お問い合せ先</th>
        <td>試験不動産 TEL：03-1111-2222</td></tr></table><footer>03-2222-3333</footer>"""
        self.assertEqual(classify(markup, URL)[7], {"station": "試験駅", "walk_min": 12, "land_m2": 73.02, "building_m2": 61.27})
        self.assertEqual(classify(markup, URL)[2:5], ("試験不動産", "試験 太郎", "03-1111-2222"))

    def test_cannot_close_if_other_source_is_active_or_unverified(self):
        row = {"exact_urls": f'["{ALT}"]', "direct_url": URL, "favorite_key": "fixture"}
        self.assertEqual(check_record(row, lambda url: ENDED if url == URL else ACTIVE)[1][0], "active")
        self.assertEqual(check_record(row, lambda url: ENDED if url == URL else UNKNOWN)[1][0], "unknown")
        self.assertEqual(check_record(row, lambda _: ENDED)[1][0], "ended")

    def test_archiving_retains_previous_sends_and_rejects_stale_revision(self):
        db = sqlite3.connect(":memory:")
        db.executescript(SCHEMA.read_text() + """
        CREATE TABLE property_favorites (favorite_key TEXT PRIMARY KEY, selected INTEGER, revision INTEGER, updated_at TEXT, source_id TEXT, label TEXT);
        CREATE TABLE property_favorite_document_requests (favorite_key TEXT PRIMARY KEY,status TEXT,updated_at TEXT);
        CREATE TABLE property_favorite_tracker (canonical_id TEXT PRIMARY KEY,source_id TEXT,label TEXT,signal TEXT,grip_status TEXT,inventory_status TEXT,updated_by TEXT,updated_at TEXT);
        INSERT INTO property_favorites VALUES ('fixture',1,3,'','id1','name1'),('other',1,1,'','id2','name2'),('race',1,2,'','id3','name3');
        INSERT INTO property_favorite_document_requests VALUES ('fixture','sent',''),('other','history_pending','');
        """ + SCHEMA.with_name("property-listing-archive-v1.sql").read_text())
        def save(k, rev):
            db.execute(SAVE, (k, rev, "ended", "stamp", URL, "fixture", "", "", "", "", None, "{}", k, rev))
        save("fixture", 3)
        save("other", 1)
        save("race", 1)
        self.assertEqual(db.execute(ARCHIVE, ("stamp",)).rowcount, 2)
        self.assertEqual(db.execute(ARCHIVE, ("stamp",)).rowcount, 0)
        self.assertEqual(db.execute("SELECT revision,selected FROM property_favorites WHERE favorite_key='fixture'").fetchone(), (4, 0))
        self.assertEqual(db.execute("SELECT status FROM property_favorite_document_requests ORDER BY favorite_key").fetchall(), [("sent",), ("cancelled",)])
        self.assertEqual(db.execute("SELECT count(*) FROM property_favorite_lifecycle").fetchone(), (2,))


if __name__ == "__main__":
    unittest.main()
