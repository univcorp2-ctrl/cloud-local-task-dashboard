import datetime as dt
import tempfile
import unittest
from pathlib import Path

import push_bg_tasks as pbt


class PushBgTasksTests(unittest.TestCase):
    def test_format_triggers_jst(self):
        self.assertEqual(
            pbt.format_triggers_jst([
                {"kind": "Daily", "start": "2026-12-17T07:47:00+09:00", "rep": "", "dow": 0},
                {"kind": "Daily", "start": "2026-12-17T12:47:00+09:00", "rep": "", "dow": 0},
                {"kind": "Daily", "start": "2026-12-17T17:47:00+09:00", "rep": "", "dow": 0},
            ]),
            "毎日 07:47・12:47・17:47",
        )
        self.assertEqual(
            pbt.format_triggers_jst([
                {"kind": "Weekly", "start": "2026-12-17T08:41:00+09:00", "rep": "", "dow": 42},
            ]),
            "月水金 08:41",
        )
        self.assertEqual(
            pbt.format_triggers_jst([
                {"kind": "Time", "start": "2026-10-31T11:35:21+09:00", "rep": "PT1H", "dow": 0},
            ]),
            "1時間ごと",
        )
        self.assertEqual(
            pbt.format_triggers_jst([{"kind": "Logon", "start": "", "rep": "", "dow": 0}]),
            "ログオン時",
        )

    def test_classify_win_status(self):
        self.assertEqual(pbt.classify_win_status("Ready", 0, "2026-12-17T01:00:00Z")[0], "success")
        self.assertEqual(pbt.classify_win_status("Ready", 3, "2026-12-17T01:00:00Z")[0], "failed")
        self.assertEqual(pbt.classify_win_status("Ready", 267011, None)[0], "scheduled")
        self.assertEqual(pbt.classify_win_status("Disabled", 0, "2026-12-17T01:00:00Z")[0], "paused")
        self.assertEqual(pbt.classify_win_status("Running", 267009, "2026-12-17T01:00:00Z")[0], "running")

    def test_parse_handoff_ledger_aliases(self):
        sample = """# 台帳
列：Claude側の定期タスク｜引き継ぎ先｜Windowsタスク名｜Claude側の状態｜確認結果｜フォロー担当
| 物件ベスト10レポート（7:47/12:47/17:47） | Antigravity | AGY-bukken-best10 | 稼働中（引き継ぎ確認後に停止） | 未確認 | AGY再実行OK（12/18 10:10） |
| Earn Lab 収集・実装・評価 | Antigravity（週1・月曜） | AGY-earnlab | 稼働中 | 未確認 | 待機（AGY→Codex→Gemini） |
| Upwork受注フォロー | 廃止（Hiro指示 12/17） | なし | 停止済み | — | — |
| テストDots | Dots | — | 稼働中 | 確認済み | Codex代行OK |
"""
        with tempfile.TemporaryDirectory() as td:
            p = Path(td) / "HANDOFF_LEDGER.md"
            p.write_text(sample, encoding="utf-8")
            rec = pbt.parse_handoff_ledger(p, dt.datetime(2026, 12, 17, 2, 0, tzinfo=dt.timezone.utc), {})
            assert rec is not None
            ids = [x["id"] for x in rec["items"]]
            self.assertIn("ledger:AGY-bukken-top10", ids)
            self.assertIn("ledger:AGY-earnlab-1-collect", ids)
            self.assertIn("ledger:AGY-earnlab-2-build", ids)
            self.assertIn("ledger:AGY-earnlab-3-evaluate", ids)
            top10 = [x for x in rec["items"] if x["id"] == "ledger:AGY-bukken-top10"][0]
            self.assertIn("fu=AGY再実行OK（12/18 10:10）", top10["note"])
            dots_row = [x for x in rec["items"] if x["category"] == "Dots"][0]
            self.assertEqual(dots_row["platform"], "dots")
            self.assertIn("fu=Codex代行OK", dots_row["note"])

    def test_resolve_win_names_with_prose(self):
        self.assertEqual(
            pbt.resolve_win_names("AGY-earnlab-1-collect／2-build／3-evaluate"),
            ["AGY-earnlab-1-collect", "AGY-earnlab-2-build", "AGY-earnlab-3-evaluate"],
        )
        self.assertEqual(
            pbt.resolve_win_names("AGY-upwork-follow が登録されたまま（12/21 10:50に動く予定）"),
            ["AGY-upwork-follow"],
        )


if __name__ == "__main__":
    unittest.main()
