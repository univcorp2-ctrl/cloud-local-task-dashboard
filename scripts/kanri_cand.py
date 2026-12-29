#!/usr/bin/env python3
"""毎日の物件分析（Investment Lab）の上位を選び、元の掲載ページと照らして、管理会計ページの「買う物件」へ渡す。AIは使わない。

  python kanri_cand.py 入力 --out 結果.json          選んで照らすだけ。どこへも送らない（試し）
  python kanri_cand.py 入力 --out 結果.json --seen 照合.json   ブラウザーで見た照合の結果を先に使う
  python kanri_cand.py 入力 --out 結果.json --send   そのあと、画面へ渡す（鍵は kanri.py と同じ所から読む）

外した数は、1都3県の中だけを数える。入力は、本人専用のダッシュボードHTML（中に暗号でない圧縮データが入っている物）か、同じ形のJSON（run_at と tabs の overall A B C）。
決まり：非公開の印がある行、掲載が終わった行、元のリンクが無い行は出さない。元のページの価格と1割より違う行は、点数が合わないので出さない。
元のページを読めなかった行は「未確認」、相場の目安より半分以下の行は「先に確かめる」に分ける。断られたページは、別の道で読み直さない。
"""
import argparse
import base64
import datetime
import gzip
import html
import json
import pathlib
import re
import sys
import time
import unicodedata
import urllib.error
import urllib.request

KANTO = ("東京都", "神奈川県", "埼玉県", "千葉県")
HOUSES, BLOCKS, DOUBT = 20, 10, 5  # 戸建て、一棟など、先に確かめる物。載せる数の上限
UA = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64)", "Accept-Language": "ja"}
LINK = re.compile(r"https://[a-z0-9.-]+/[^\s\"'<>\\`]*")
CLOSED = re.compile(r"^https://(?:[a-z0-9-]+\.)*estate-board\.com/")  # 業者どうしの場で受け取った物件。公開の掲載ではないので出さない
JST = datetime.timezone(datetime.timedelta(hours=9))


def load(path) -> dict:
    t = pathlib.Path(path).read_text(encoding="utf-8-sig")
    m = re.search(r'id="payload-gz">([A-Za-z0-9+/=\s]+)<', t)
    d = json.loads(gzip.decompress(base64.b64decode(m[1])) if m else t)
    if not isinstance(d.get("tabs"), dict) or not isinstance(d.get("run_at"), str):
        raise SystemExit("入力の形が違う。run_at と tabs が要る")
    return d


def rows(d: dict):
    """使える行を、総合の順に。戸建てと一棟を分ける"""
    seen, n = {}, {"secret": 0, "gone": 0, "nolink": 0}
    for tab in ("overall", "A", "B", "C"):
        for i, r in enumerate(d["tabs"].get(tab) or [], 1):
            i = r.get("rank") if d.get("filter_note") else i  # 先に選んである入力では、並びの番号は元の順位ではない
            if r.get("id") in seen:
                s = seen[r["id"]]
                s["rk"][tab] = i
                if r.get("is_confidential") is not False:  # 一覧によって印が違う時は、きびしいほうに合わせる
                    s["is_confidential"] = True
                if r.get("status") == "removed":
                    s["status"] = "removed"
                continue
            seen[r["id"]] = {**r, "rk": {tab: i}}
    out, same = [], set()
    for r in seen.values():
        u = r.get("evidence_link") or ""
        if r.get("pref") not in KANTO:
            continue
        if r.get("is_confidential") is not False:  # 印が無い、読めない時も出さない
            n["secret"] += 1
        elif r.get("status") == "removed":
            n["gone"] += 1
        elif CLOSED.match(u):
            n["secret"] += 1
        elif not LINK.fullmatch(u) or len(u) > 400:
            n["nolink"] += 1
        elif isinstance(r.get("price"), (int, float)) and r["price"] > 0:
            key = (name(r), r["price"])
            if key not in same:
                same.add(key)
                out.append(r)
    big = 10 ** 6  # 点数の高い順
    order = lambda r: (-(r.get("overall") or 0), r["rk"].get("overall") or big)
    return [r for r in sorted(out, key=order) if r.get("type") == "house"], sorted([r for r in out if r.get("type") != "house"], key=order), n


def name(r) -> str:
    s = unicodedata.normalize("NFKC", str(r.get("title") or ""))
    s = re.sub(r"^健美家[-|]|(?<=.{4})[|].*$|-?\d{7,}\w*$|[-|]\d[\d,.]*万円?|[<>`\"\\]", "", s).strip(" -|_")
    s = re.sub(r"^(?:%s)(?=.{4})" % "|".join(KANTO), "", s)
    return s[:44] or "名前なし"


def place(r) -> str:
    p, c = str(r.get("pref") or ""), re.sub(r"^[都道府県]", "", str(r.get("city") or ""))
    return (c if c.startswith(p) else p + c)[:24]


def station(r) -> str:
    s = unicodedata.normalize("NFKC", str(r.get("station") or "")).strip()
    if not s or s == "未確認":
        return ""
    s = re.sub(r"[(（].*$|[「」]", lambda m: " " if m[0] in "「」" else "", s)
    s = re.sub(r"\s*徒?歩\s*\d+\s*分.*$", "", s)
    w = r.get("walk_min")
    return (re.sub(r"\s+", " ", s).strip() + (f" 徒歩{int(w)}分" if isinstance(w, (int, float)) else ""))[:44]


def plain(h: str) -> str:
    h = re.sub(r"<(script|style)[\s\S]*?</\1>", " ", h)
    return re.sub(r"\s+", " ", unicodedata.normalize("NFKC", html.unescape(re.sub(r"<[^>]+>", " ", h))))


def price_of(t: str):
    """元のページの価格を万円で。「1億1,980万円」を 1980 と読まない"""
    m = re.search(r"価格(?:\s|ヒント|:|\(税込\))*(?:([0-9][0-9,]*)\s*億)?\s*(?:([0-9][0-9,.]*)\s*万)?\s*円", t)
    if not m or not (m[1] or m[2]):
        return None
    f = lambda x: float(x.replace(",", "")) if x else 0
    return f(m[1]) * 10000 + f(m[2])


def access_of(t: str) -> str:
    m = re.search(r"交通\s*([^「」。]{2,24}?)\s*「\s*([^」]{1,14}?)\s*」\s*駅?\s*(?:(バス)\s*(\d+)\s*分|(?:徒歩|歩)\s*(\d+)\s*分)", t)
    return f"{m[1].strip()} {m[2]} {'バス' + m[4] if m[3] else '徒歩' + m[5]}分"[:44] if m else ""


def look(url: str, get=None):
    """元のページを1回だけ読む。(状態, 価格, 気をつけること, 駅, 利回り)"""
    try:
        code, t = (get or fetch)(url)
    except (urllib.error.URLError, OSError, ValueError):
        return "no", None, [], "", None
    t = plain(t)
    if code in (404, 410) or re.search(r"掲載(?:が|は)?終了(?:しま|した|物件)|成約済み?です", t):
        return "gone", None, [], "", None
    if code != 200:
        return "no", None, [], "", None
    w = []
    m = re.search(r"土地(?:の)?権利(?:形態)?(?:\s|ヒント|:)*(\S{2,12})", t)
    if m and re.search(r"借|地上権", m[1]):
        w.append("土地は借地")
    if re.search(r"再建築(?:は)?不可|建築不可", t):
        w.append("再建築不可の字がある")
    y = re.search(r"(?:想定|表面|満室時?)利回り\s*[::]?\s*([0-9]{1,2}(?:\.[0-9]+)?)\s*%", t)
    return "ok", price_of(t), w, access_of(t), float(y[1]) if y else None


def fetch(url: str):
    try:
        with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=25) as r:
            b, c = r.read(3_000_000), r.headers.get_content_charset()
            c = c or (re.search(rb'charset=["\']?([\w-]+)', b[:3000]) or [b"", b"utf-8"])[1].decode()
            return r.status, b.decode(c, "replace")
    except urllib.error.HTTPError as e:
        return e.code, e.read(300_000).decode("utf-8", "replace")


def seen_of(path) -> dict:
    """ブラウザーで見た照合の結果。リンクごとに、look と同じ形にする。読めなかった行は未確認のまま。見てから2日を過ぎた物は使わない"""
    out, now = {}, datetime.datetime.now(JST)
    for r in json.loads(pathlib.Path(path).read_text(encoding="utf-8-sig")):
        try:
            at = datetime.datetime.fromisoformat(r["at"])
            old = not datetime.timedelta(0) <= now - (at if at.tzinfo else at.replace(tzinfo=JST)) <= datetime.timedelta(days=2)
        except (KeyError, TypeError, ValueError):
            old = True
        st, p = r.get("state"), r.get("price")
        if old and st != "closed":  # 終わった掲載は、日がたっても終わったまま
            continue
        if st == "closed":
            out[r["u"]] = ("gone", None, [], "", None)
        elif st == "open" and type(p) in (int, float) and p > 0:
            w = (["土地は借地"] if r.get("right") == "借地" else []) + (["再建築不可"] if r.get("rebuild") == "不可" else [])
            y, b = r.get("yield"), re.match(r"(?:19|20)\d\d", str(r.get("built") or ""))
            out[r["u"]] = ("ok", float(p), w, re.sub(r"[<>`\"\\]|[(（].*$", "", str(r.get("station") or "")).strip()[:44], float(y) if type(y) in (int, float) and y > 0 else None, int(b[0]) if b else None)
    return out


def num(v, d=2):
    return round(float(v), d) if isinstance(v, (int, float)) else None


def build(d: dict, get=None, wait=1.0, now=None, seen=None) -> dict:
    H, B, n = rows(d)
    out, n["price"], n["seen"], n["cheap"] = [], 0, 0, 0
    for g, L, top in (("h", H, HOUSES), ("b", B, BLOCKS)):
        k = x = 0
        for r in L:
            if k >= top:
                break
            s = (seen or {}).get(r["evidence_link"])
            st, p, w, ac, yy, *by = s or look(r["evidence_link"], get)
            if not s:
                time.sleep(wait)
            if st == "gone":
                n["gone"] += 1
                continue
            if st == "ok" and p and abs(p - r["price"]) > r["price"] * .1:  # 点数の元の価格が違う
                n["price"] += 1
                continue
            ok = st == "ok" and p is not None
            n["seen"] += ok
            ds, y = num(r.get("discount"), 0), yy if ok and yy else num(r.get("yield_pct"))
            cheap = not ok and ((ds or 0) >= 50 or (y or 0) >= 25)
            if cheap:
                w = ["安すぎる。価格の写し間違い、借地、再建築不可を先に確かめる"]
            c = "x" if w else "ok" if ok else "no"
            if c == "x":
                x += 1
                if x > DOUBT:
                    n["cheap"] += 1
                    continue
            if not ok and not w and r.get("status") == "stale":
                w = ["元データに、情報が古いという印がある"]
            out.append({"i": re.sub(r"[^a-z0-9]", "", str(r["id"]).lower())[:20], "g": g, "c": c, "n": name(r), "a": place(r), "s": (ac if ok else "") or station(r), "p": num(p if ok else r["price"], 0), "y": y,
                        "o": num(r.get("overall"), 1), "r": r["rk"].get("overall"), "A": num(r.get("score_A"), 0), "B": num(r.get("score_B"), 0), "C": num(r.get("score_C"), 0),
                        "b": by[0] if by and by[0] else int(r["build_year"]) if isinstance(r.get("build_year"), (int, float)) else None, "d": ds, "w": w[0] if w else "", "u": r["evidence_link"]})
            k += c != "x"
    rank = {"ok": 0, "no": 1, "x": 2}
    out.sort(key=lambda x: (x["g"] != "h", rank[x["c"]], -(x["o"] or 0)))
    at = datetime.datetime.fromisoformat(d["run_at"]).astimezone(JST).isoformat(timespec="seconds")
    return {"at": at, "ck": (now or datetime.datetime.now(JST)).isoformat(timespec="seconds"), "scan": int(d.get("scan") or 0), "off": n, "rows": out}


def main():
    a = argparse.ArgumentParser()
    a.add_argument("src")
    a.add_argument("--out", required=True)
    a.add_argument("--seen")
    a.add_argument("--send", action="store_true")
    a = a.parse_args()
    v = build(load(a.src), seen=seen_of(a.seen) if a.seen else None)
    pathlib.Path(a.out).write_text(json.dumps(v, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"データ {v['at'][:16]}、載せる {len(v['rows'])}件、外した {v['off']}")
    if a.send:
        if not v["rows"]:
            raise SystemExit("0件なので送らない。画面は前の一覧のまま")
        sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
        import kanri
        code, r = kanri.call("/cand", v, kanri.key())
        print("画面へ渡した" if code == 200 else f"渡せなかった {code} {r}")
        raise SystemExit(0 if code == 200 else 1)


if __name__ == "__main__":
    main()
