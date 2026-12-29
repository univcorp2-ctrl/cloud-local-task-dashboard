"""毎日の候補の選び方と、元のページとの照らし方。中身は全部見本"""
import base64
import gzip
import json
import pathlib
import sys
import tempfile
import unittest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import kanri_cand as K


def R(i, **o):
    return {"id": f"aa{i:02}", "title": f"東京都見本区見本町{i} 戸建て", "pref": "東京都", "city": "見本区", "type": "house", "price": 1000.0 + i, "yield_pct": 9.0, "station": "見本線「見本」徒歩9分", "walk_min": 9,
            "score_A": 70.1, "score_B": 40.0, "score_C": None, "overall": 50.0 - i, "discount": 20.0, "build_year": 1990, "status": "active", "is_confidential": False, "evidence_link": f"https://example.jp/{i}", **o}


def D(over, C=()):
    return {"run_at": "2026-12-29T17:38:08+09:00", "scan": 254736, "tabs": {"overall": over, "A": [], "B": [], "C": list(C)}}


PAGE = "<title>見本</title><p>※販売価格に対する融資限度額／２００万円</p><dl>価格 <b>ヒント</b> {} 交通 見本線「見本」歩8分 土地の権利形態 ヒント {}</dl>"


def go(rows, C=(), page=None):
    return K.build(D(rows, C), get=page or (lambda u: (403, "")), wait=0)


class T(unittest.TestCase):
    def test_price(self):
        for t, v in [("価格 ヒント 1億1980万円", 11980), ("価格 8,250万円", 8250), ("価格：2億円", 20000), ("販売価格 1,780 万円", 1780), ("販売価格に対する融資限度額／200万円", None), ("価格 未定", None)]:
            self.assertEqual(K.price_of(K.plain(t)), v)

    def test_never_shown(self):
        v = go([R(1, is_confidential=True), R(2, is_confidential=None), R(3, status="removed"), R(4, evidence_link=None), R(5, evidence_link="http://example.jp/5"), R(6, evidence_link="javascript:1"), R(7, pref="大阪府"), R(8, price=None), R(9)])
        self.assertEqual([r["i"] for r in v["rows"]], ["aa09"])
        self.assertEqual(v["off"]["secret"], 2)
        d = D([R(1)]); del d["tabs"]["overall"][0]["is_confidential"]
        self.assertEqual(K.build(d, get=lambda u: (403, ""), wait=0)["rows"], [])

    def test_strict_twin_and_closed(self):
        d = D([R(1), R(2)]); d["tabs"]["A"] = [R(1, is_confidential=True), R(2, status="removed")]
        self.assertEqual(K.build(d, get=lambda u: (403, ""), wait=0)["rows"], [])
        for u in ("https://estate-board.com/property-publication/received/1", "https://www.estate-board.com/a", 'https://example.jp/"x', "https://example.jp/a b", "https://example.jp/" + "a" * 400):
            self.assertEqual(go([R(1, evidence_link=u)])["rows"], [], u)
        self.assertIn("古い", go([R(1, status="stale")])["rows"][0]["w"])

    def test_page(self):
        pages = {"1": (404, ""), "2": (200, "この物件は掲載が終了しました"), "3": (200, PAGE.format("1億1003万円", "所有権")), "4": (200, PAGE.format("1,004万円", "賃借権（旧）")), "5": (200, PAGE.format("1,005万円", "所有権")), "6": (403, "")}
        v = go([R(i) for i in range(1, 7)], page=lambda u: pages[u.rsplit("/", 1)[1]])
        self.assertEqual([(r["i"], r["c"], r["w"]) for r in v["rows"]], [("aa05", "ok", ""), ("aa06", "no", ""), ("aa04", "x", "土地は借地")])
        self.assertEqual((v["off"]["gone"], v["off"]["price"], v["off"]["seen"]), (2, 1, 2))
        self.assertEqual(v["rows"][0]["s"], "見本線 見本 徒歩8分")

    def test_seen(self):
        now = K.datetime.datetime.now(K.JST)
        A, OLD = now.isoformat(timespec="seconds"), (now - K.datetime.timedelta(days=3)).isoformat(timespec="seconds")
        S = [{"state": "closed", "price": None, "at": OLD}, {"state": "open", "price": 11002, "at": A}, {"state": "open", "price": 1003, "right": "所有権", "at": A, "yield": 8.5, "station": "見本線 見本駅 徒歩7分", "built": "1991年03月"}, {"state": "open", "price": 1004, "right": "借地", "at": A}, {"state": "unreadable", "price": None, "at": A}, {"state": "open", "price": 1006, "at": OLD}, {"state": "open", "price": True, "at": A}]
        with tempfile.TemporaryDirectory() as t:
            p = pathlib.Path(t) / "s.json"
            p.write_text(json.dumps([{"i": f"aa{i:02}", "u": f"https://example.jp/{i}", **s} for i, s in enumerate(S, 1)]), encoding="utf-8")
            v = K.build(D([R(i) for i in range(1, 8)]), get=lambda u: (403, ""), wait=0, seen=K.seen_of(p))
        self.assertEqual([(r["i"], r["c"]) for r in v["rows"]], [("aa03", "ok"), ("aa05", "no"), ("aa06", "no"), ("aa07", "no"), ("aa04", "x")])
        self.assertEqual((v["off"]["gone"], v["off"]["price"], v["off"]["seen"]), (1, 1, 2))
        self.assertEqual([v["rows"][0][k] for k in "psyb"], [1003, "見本線 見本駅 徒歩7分", 8.5, 1991])

    def test_cheap(self):
        v = go([R(i, discount=70.0) for i in range(1, 9)] + [R(9, yield_pct=49.0, discount=None), R(10)])
        self.assertEqual([r["i"] for r in v["rows"]], ["aa10", "aa01", "aa02", "aa03", "aa04", "aa05"])
        self.assertEqual(v["off"]["cheap"], 4)
        self.assertTrue(all("先に確かめる" in r["w"] for r in v["rows"][1:]))

    def test_blocks_and_dup(self):
        v = go([R(1), {**R(2), "title": R(1)["title"], "price": R(1)["price"]}], [R(20, type="whole_apartment", overall=4.8), R(21, type="whole_apartment", status="removed")])
        self.assertEqual([(r["i"], r["g"]) for r in v["rows"]], [("aa01", "h"), ("aa20", "b")])

    def test_net_down(self):
        def down(_):
            raise OSError("x")
        self.assertEqual(go([R(1)], page=down)["rows"][0]["c"], "no")

    def test_html_and_text(self):
        with tempfile.TemporaryDirectory() as t:
            p = pathlib.Path(t) / "a.html"
            p.write_text('<script id="payload-gz">' + base64.b64encode(gzip.compress(json.dumps(D([R(1)])).encode())).decode() + "</script>", encoding="utf-8")
            self.assertEqual(K.load(p)["scan"], 254736)
        self.assertEqual(K.name({"title": "健美家-見本市沖見本戸建-110万円-48267096qq"}), "見本市沖見本戸建")
        self.assertNotIn("<", K.name({"title": "<img src=x>見本"}))
        self.assertEqual(K.place({"pref": "神奈川県", "city": "県見本市"}), "神奈川県見本市")


if __name__ == "__main__":
    unittest.main()
