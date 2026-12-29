import pathlib
import sys
import unittest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import kanri_inbox as I


class Result(unittest.TestCase):
    def test_last_line_wins(self):
        r = I.result('KANRI_RESULT {"st":"no","note":"a"}\nKANRI_RESULT {"st":"ok","note":"済み","link":{"t":"記録","u":"https://example.com/a"}}')
        self.assertEqual(r, {"st": "ok", "note": "済み", "link": {"t": "記録", "u": "https://example.com/a"}})

    def test_broken_answer_is_never_done(self):
        for x in ("できました", 'KANRI_RESULT {"st":"ok"}', 'KANRI_RESULT {"st":"done","note":"a"}', "KANRI_RESULT {x}"):
            self.assertEqual(I.result(x)["st"], "no")

    def test_phone_and_address_are_removed(self):
        self.assertEqual(I.result('KANRI_RESULT {"st":"wait","note":"03-1234-5678 と https://a.example と <b> でよいか"}')["note"], "と と b でよいか")


if __name__ == "__main__":
    unittest.main()
