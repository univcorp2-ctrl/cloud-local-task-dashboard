import os
import pathlib
import sys
import tempfile
import unittest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import kanri_inbox as I


class Result(unittest.TestCase):
    def test_last_line_wins(self):
        r = I.result('KANRI_RESULT {"st":"no","note":"a"}\nKANRI_RESULT {"st":"ok","note":"済み","link":{"t":"記録","u":"https://example.com/a"}}')
        self.assertEqual(r, {"st": "ok", "note": "済み", "link": {"t": "記録", "u": "https://example.com/a"}})

    def test_broken_answer_is_never_done(self):
        for x in ("できました", 'KANRI_RESULT {"st":"ok"}', 'KANRI_RESULT {"st":"done","note":"a"}', "KANRI_RESULT {x}", 'KANRI_RESULT {"st":"ok","note":""}', 'KANRI_RESULT {"st":"ok","note":"済み"}\nKANRI_RESULT {"st":', 'KANRI_RESULT {"st":"ok","note":"済み"}\nやっぱり途中', 'KANRI_RESULT {"st":"ok","note":"済み","x":1}'):
            self.assertEqual(I.result(x)["st"], "no")

    def test_bad_link_is_never_done(self):
        for u in ('false', '""', 'null', '{}', '{"u":"https://example.com/a"}', '{"t":"","u":"https://example.com/a"}', '{"t":1,"u":"https://example.com/a"}', '{"t":"記録"}', '{"t":"記録","u":"C:/a"}', '{"t":"記録","u":"https://example.com/a","x":1}'):
            r = I.result('KANRI_RESULT {"st":"ok","note":"済み","link":' + u + '}')
            self.assertEqual((r["st"], "link" in r), ("no", False), u)
            self.assertIn("済み", r["note"])

    def test_only_one_runs(self):
        with tempfile.TemporaryDirectory() as d:
            old, I.HOME = I.HOME, pathlib.Path(d)
            try:
                f = I.alone()
                self.assertTrue(f)
                os.utime(I.HOME / "inbox.lock", (1, 1))
                self.assertIsNone(I.alone())
                f.close()
                g = I.alone()
                self.assertTrue(g)
                g.close()
            finally:
                I.HOME = old

    def test_phone_and_address_are_removed(self):
        self.assertEqual(I.result('KANRI_RESULT {"st":"wait","note":"03-1234-5678 と https://a.example と <b> でよいか"}')["note"], "と と b でよいか")


    def test_risky_orders_stop_for_him(self):
        a = {"src": "hiro", "k": "all"}
        for t in ("見本銀行にこの文を送って", "見積もりの額を振り込んで", "この下書きは削除して", "noteに投稿して"):
            self.assertTrue(I.held({**a, "t": t}), t)
        for t in ("業者に電話して", "担当へ架電して", "TELして", "申込書に署名して", "電子サインして", "押印して返す", "ハンコを押して", "材料を注文して", "部品を発注して", "この本を購入して", "切手を買って", "規約に同意して", "条件を承諾して", "見積もりを承認して", "資料を共有して", "フォルダーをシェアして", "カレンダーに招待して"):
            self.assertTrue(I.held({**a, "t": t}), t)
        for t in ("デザインを直して", "サインインの画面を調べて", "購入候補を比べて"):
            self.assertFalse(I.held({**a, "t": t}), t)
        for t in ("条件を調べて一覧にして", "期限を直して"):
            self.assertFalse(I.held({**a, "k": "bank:mihon", "t": t}), t)
        self.assertTrue(I.held({**a, "k": "bank:mihon", "t": "返信して"}))
        self.assertFalse(I.held({**a, "t": "見本銀行に送って", "re": "はい"}))


if __name__ == "__main__":
    unittest.main()
