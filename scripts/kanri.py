#!/usr/bin/env python3
"""ダッシュボードを1項目だけ直す。決まりは docs/kanri-live-howto.md

  python scripts/kanri.py find 見本銀行
  python scripts/kanri.py set bank:ID state wt --was me --why "返事待ちになった"
  python scripts/kanri.py set bank:ID link https://… --name 関連メール --why "…"
  python scripts/kanri.py undo 12 --why "…"
  python scripts/kanri.py history bank:ID
  python scripts/kanri.py try task:ID          試し書き（変えて、すぐ戻す。APIとMCPの両方）

鍵は環境変数 TCC_AGENT_TOKEN か TCC_ACCESS_TOKEN、無ければこのPCの暗号ファイルから読む。画面にもログにも出さない。
"""
import argparse
import ctypes
import json
import os
import pathlib
import sys
import urllib.error
import urllib.parse
import urllib.request

URL = "https://kanri-live.univcorp2.workers.dev"
DPAPI = pathlib.Path(r"C:\AI-Agent\Private\tcc-secrets\access.dpapi")
read = 0


def key() -> str:
    k = os.environ.get("TCC_AGENT_TOKEN") or os.environ.get("TCC_ACCESS_TOKEN")
    if k:
        return k.strip()
    if os.name != "nt" or not DPAPI.exists():
        sys.exit("鍵が無い。鍵を持つPCか、環境変数のあるところで動かす")

    class Blob(ctypes.Structure):
        _fields_ = [("n", ctypes.c_ulong), ("p", ctypes.POINTER(ctypes.c_char))]

    raw = bytes.fromhex(DPAPI.read_text(encoding="utf-8-sig").strip())
    src, out = Blob(len(raw), ctypes.create_string_buffer(raw, len(raw))), Blob()
    if not ctypes.windll.crypt32.CryptUnprotectData(ctypes.byref(src), None, None, None, None, 0, ctypes.byref(out)):
        sys.exit("このPCのこの利用者では、鍵を開けない")
    try:
        return ctypes.string_at(out.p, out.n).decode("utf-16-le").strip("\0").strip()
    finally:
        ctypes.windll.kernel32.LocalFree(out.p)


def call(path: str, body=None, k=None):
    global read
    head = {"X-TCC-Agent": os.environ.get("TCC_AGENT_NAME", "script"), "User-Agent": "kanri-script"}
    if k:
        head["Authorization"] = "Bearer " + k
    if body is not None:
        head["Content-Type"] = "application/json"
    req = urllib.request.Request(URL + path, None if body is None else json.dumps(body, ensure_ascii=False).encode(), head)
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            code, text = r.status, r.read().decode()
    except urllib.error.HTTPError as e:
        code, text = e.code, e.read().decode(errors="replace")
    read += len(text)
    try:
        return code, json.loads(text)
    except ValueError:
        return code, {"error": "answer is not json"}


def mcp(name: str, args: dict, k):
    code, r = call("/mcp", {"jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": {"name": name, "arguments": args}}, k)
    return code, json.loads(r["result"]["content"][0]["text"]) if "result" in r else r


def trial(item: str, k: str) -> int:
    """変えて、すぐ戻す。出すのは番号と数字だけで、項目の中身は出さない"""
    ok = True

    def step(name, good, note=""):
        nonlocal ok
        ok = ok and bool(good)
        print(("ok" if good else "NG"), name, note)

    code, r = call("/item?" + urllib.parse.urlencode({"k": item}), None, k)
    step("探す", code == 200 and len(r) == 1, code)
    if code != 200:
        return 1
    first, before = r[0]["who"], read
    other = "AI" if first != "AI" else "相手"
    code, a = call("/item", {"k": item, "f": "who", "v": other, "was": first, "why": "試し書き"}, k)
    step("APIで変える", a.get("ok"), f"番号{a.get('n')}")
    size = read
    code, u = call("/item", {"undo": a.get("n"), "why": "試し書きを戻す"}, k)
    step("APIで戻す", u.get("ok") and u.get("now") == first, f"番号{u.get('n')}")
    code, f = mcp("kanri_find", {"k": item}, k)
    step("MCPで探す", code == 200 and isinstance(f, list) and f[0]["who"] == first)
    code, a = mcp("kanri_set", {"k": item, "f": "who", "v": other, "was": first, "why": "試し書き"}, k)
    step("MCPで変える", a.get("ok"), f"番号{a.get('n')}")
    code, u = mcp("kanri_undo", {"n": a.get("n"), "why": "試し書きを戻す"}, k)
    step("MCPで戻す", u.get("ok") and u.get("now") == first, f"番号{u.get('n')}")
    code, r = call("/item?" + urllib.parse.urlencode({"k": item}), None, k)
    step("元の値に戻っている", code == 200 and r[0]["who"] == first)
    code, r = call("/item", {"k": item, "f": "next", "v": "100万円", "why": "試し書き"}, k)
    step("お金の数字は断られる", code == 422, code)
    for name, bad in (("鍵なし", None), ("違う鍵", "x" * 40)):
        c1, _ = call("/item?" + urllib.parse.urlencode({"k": item}), None, bad)
        c2, _ = call("/item", {"k": item, "f": "who", "v": other, "why": "試し書き"}, bad)
        c3, _ = mcp("kanri_find", {"k": item}, bad)
        step(name + "は、読めず書けない", {c1, c2, c3} <= {401, 403}, f"{c1} {c2} {c3}")
    print(f"1回の更新で返ってきた文字数：探す{before}＋変える{size - before}")
    return 0 if ok else 1


def main() -> int:
    sys.stdout.reconfigure(encoding="utf-8")
    p = argparse.ArgumentParser(description="ダッシュボードを1項目だけ直す")
    s = p.add_subparsers(dest="c", required=True)
    s.add_parser("find").add_argument("q")
    s.add_parser("history").add_argument("k")
    s.add_parser("try").add_argument("k")
    q = s.add_parser("set")
    for x in ("k", "f", "v"):
        q.add_argument(x)
    q.add_argument("--name")
    q.add_argument("--was")
    q.add_argument("--why", required=True)
    q = s.add_parser("undo")
    q.add_argument("n", type=int)
    q.add_argument("--why", required=True)
    a = p.parse_args()
    k = key()
    if a.c == "try":
        return trial(a.k, k)
    if a.c == "find":
        code, r = call("/item?" + urllib.parse.urlencode({"q": a.q}), None, k)
    elif a.c == "history":
        code, r = call("/item?" + urllib.parse.urlencode({"history": a.k}), None, k)
    elif a.c == "undo":
        code, r = call("/item", {"undo": a.n, "why": a.why}, k)
    else:
        v = {"t": a.name or "リンク", "u": a.v} if a.f == "link" and a.v else a.v
        code, r = call("/item", {"k": a.k, "f": a.f, "v": v, "why": a.why, **({} if a.was is None else {"was": a.was})}, k)
    print(json.dumps(r, ensure_ascii=False))
    return 0 if code == 200 else 1


if __name__ == "__main__":
    sys.exit(main())
