import contextlib
import datetime as dt
import importlib.util
import io
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

path=Path(__file__).resolve().parents[1]/"public"/"tools"/"claude_jobs_sync.py"
spec=importlib.util.spec_from_file_location("claude_jobs_sync",path)
sync=importlib.util.module_from_spec(spec)
spec.loader.exec_module(sync)

class TestClaudeObservation(unittest.TestCase):
    def test_valid_source_timestamp_is_not_upload_time(self):
        now=dt.datetime.now(dt.timezone.utc)
        observed=(now-dt.timedelta(minutes=10)).isoformat()
        with tempfile.TemporaryDirectory() as d:
            f=Path(d)/"receipt.json"
            f.write_text(json.dumps({"observedAt":observed,"data":[{"id":"fixture","name":"fixture","enabled":True}]}),encoding="utf-8")
            output=io.StringIO()
            with patch("sys.argv",["sync","--dry-run",str(f)]),contextlib.redirect_stdout(output):
                self.assertEqual(sync.main(),0)
            self.assertEqual(json.loads(output.getvalue())["jobs"][0]["observedAt"],observed)

    def test_old_receipt_cannot_be_refreshed_by_upload_or_cli_override(self):
        old=(dt.datetime.now(dt.timezone.utc)-dt.timedelta(days=5)).isoformat()
        now=dt.datetime.now(dt.timezone.utc).isoformat()
        with tempfile.TemporaryDirectory() as d:
            f=Path(d)/"receipt.json"
            f.write_text(json.dumps({"observedAt":old,"data":[{"id":"fixture","enabled":True}]}),encoding="utf-8")
            with patch("sys.argv",["sync","--observed-at",now,str(f)]),patch("urllib.request.urlopen") as send,contextlib.redirect_stderr(io.StringIO()):
                self.assertEqual(sync.main(),2)
                send.assert_not_called()

    def test_missing_or_future_or_naive_time_rejected(self):
        now=dt.datetime.now(dt.timezone.utc)
        for value in [None,"",now.replace(tzinfo=None).isoformat(),(now+dt.timedelta(hours=1)).isoformat()]:
            with self.subTest(value=value),self.assertRaises(ValueError):
                sync.observation_time(value,now)
