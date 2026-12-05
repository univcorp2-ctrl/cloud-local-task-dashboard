"""Read public listing pages for selected favorites; never contact brokers or fetch private URLs."""
import datetime as dt
from email.utils import parsedate_to_datetime
import html
import json
import os
from pathlib import Path
import re
import urllib.error
import urllib.parse
import urllib.request
import urllib.robotparser
from functools import lru_cache
import time

SCHEMA = Path(__file__).resolve().parents[1] / "property-favorite-lifecycle-v1.sql"
PROVIDERS = {
    "suumo.jp": r"/(?:chukoikkodate|tochi|chukomansion)/[a-z0-9_/-]+/nc_\d+/?",
    "www.rakumachi.jp": r"/syuuekibukken/[a-z0-9_/-]+/\d+/show\.html",
    "www.athome.co.jp": r"/(?:kodate|tochi|mansion)/(?:chuko/)?\d+/?",
    "toushi.homes.co.jp": r"/bukkendetail/index/\d+/?",
    "www.kenbiya.com": r"/pp[a-z0-9_/-]+/re_[a-z0-9]+/?",
    "www.stepon.co.jp": r"/pro/detail_\d+/?",
}
END = re.compile(r"(?:この|こちらの|お探しの|当該)(?:物件|物件情報|掲載物件)(?:について)?[はの、 ]{0,3}(?:掲載|公開|販売|募集)(?:期間)?(?:が|を|は)?(?:すでに|既に)?終了(?:いたしました|しました|しています|いたしております|しております|です)|^(?:物件情報[のは])?(?:掲載|販売|募集)終了(?:しました|いたしました|のお知らせ)?[。！!]?$")
SOLD = re.compile(r"^(?:この物件は|こちらの物件は)?(?:ご成約済み?|成約済み?|売却済み?)(?:です|となりました)?[。！!]?$")
BLOCK = re.compile(r"access denied|just a moment|robot check|captcha|アクセスが制限|アクセスを拒否|ロボットではないこと", re.I)
TAG = re.compile(r"<[^>]*>")
PHONE = re.compile(r"(?<!\d)(0\d{1,4}[-ー]\d{1,4}[-ー]\d{3,4})(?!\d)")
EMAIL = re.compile(r"[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}")
UNKNOWN = ("unknown", "判定に足る公開原文なし", "", "", "", "")


def listing_url(raw):
    try:
        u = urllib.parse.urlsplit(raw)
        if u.scheme != "https" or u.netloc not in PROVIDERS or not re.fullmatch(PROVIDERS[u.netloc], u.path):
            return ""
        return urllib.parse.urlunsplit((u.scheme, u.netloc, u.path, "", ""))
    except (TypeError, ValueError):
        return ""


def clean(s):
    return " ".join(html.unescape(TAG.sub(" ", s)).replace("\u3000", " ").split())


def classify(raw, url):
    raw = re.sub(r"<(script|style|aside)\b[^>]*>.*?</\1\s*>", "", raw, flags=re.I | re.S)
    headings = [clean(x) for x in re.findall(r"<(?:title|h[1-3])\b[^>]*>(.*?)</(?:title|h[1-3])\s*>", raw, re.I | re.S)]
    if BLOCK.search(" ".join(headings)):
        return UNKNOWN
    # Never interpret recommendation cards, plain 404/redirects, or vague off-market messages as a sale.
    for line in headings:
        label = line.split("｜", 1)[0].strip()
        if SOLD.fullmatch(label):
            return ("sold", label, "", "", "", "")
        if END.search(label):
            return ("ended", label, "", "", "", "")
    host = urllib.parse.urlsplit(url).hostname
    if host != "suumo.jp":
        return UNKNOWN
    # The corresponding SUUMO listing ID remains the fetch URL, not a guessed address match.
    page = clean(raw)
    specs = {}
    for key, pattern in {
        "land_m2": r"土地面積[ ：:]*([0-9]+(?:\.[0-9]+)?)\s*(?:m[²2]|㎡|平米)",
        "building_m2": r"建物面積[ ：:]*([0-9]+(?:\.[0-9]+)?)\s*(?:m[²2]|㎡|平米)",
        "built_year": r"(?:完成時期|築年月)(?:[（(]築年月[）)])?[ ：:]*((?:19|20)\d{2})年",
        "structure": r"(?:構造・工法|建物構造)[ ：:]*(木造|鉄骨造|鉄筋コンクリート造|RC造|SRC造)",
    }.items():
        m = re.search(pattern, page)
        if m:
            specs[key] = m[1] if key == "structure" else float(m[1])
    # First rail-access line in the listing header: never convert a bus stop walk to station walk.
    m = re.search(r"「([^」]{1,22})」(?:駅)?\s*(?:徒歩|歩)\s*(\d{1,2})分", page[:16000])
    if m and 0 < int(m[2]) < 99:
        specs.update(station=m[1] + ("" if m[1].endswith("駅") else "駅"), walk_min=int(m[2]))
    # SUUMO: only read the labelled broker cells, not site footer or nearby properties.
    rows = [(clean(key), clean(value)) for key, value in re.findall(
        r"<th\b[^>]*>((?:(?!</th>).)*)</th>\s*<td\b[^>]*>((?:(?!</td>).)*)</td>", raw, re.I | re.S)]
    company = person = phone = email = ""
    for key, value in rows:
        if key in ("お問い合わせ先", "お問い合せ先", "問い合わせ先"):
            m = PHONE.search(value)
            e = EMAIL.search(value)
            company = re.split(r"\s*(?:TEL[:：]?|電話[:：]|免許番号[:：])", value, maxsplit=1)[0].strip()[:140]
            phone = m[1].replace("ー", "-") if m else ""
            email = e[0] if e else ""
        if key in ("担当者より", "担当者"):
            m = re.search(r"担当者\s+(.{2,32}?)(?:\s+年齢|\s+業界経験|$)", value)
            if m:
                person = m[1][:32].strip()
    if company and any(re.search(r"\d[\d,]*万円", h) for h in headings):
        price = next((m[1] for h in headings if (m := re.search(r"(?<![\d,])([\d,]+)万円", h)) and "億" not in h), "")
        return ("active", "同一広告の取扱会社・価格欄あり（在庫確約ではない）", company, person, phone, email, int(price.replace(",", "")) if price else None, specs)
    return UNKNOWN


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *_args, **_kwargs):
        return None


USER_AGENT = "PropertyListingStatusCheck/1.0"


@lru_cache(maxsize=12)
def robots_for(origin):
    request = urllib.request.Request(origin + "/robots.txt", headers={"User-Agent": USER_AGENT})
    with urllib.request.build_opener(NoRedirect()).open(request, timeout=8) as res:
        data = res.read(250_001)
        if res.status != 200 or len(data) > 250_000:
            return None
    rules = urllib.robotparser.RobotFileParser()
    rules.parse(data.decode("utf-8", errors="replace").splitlines())
    return rules


COOLDOWN = """CREATE TABLE IF NOT EXISTS property_listing_host_pause (
 host TEXT PRIMARY KEY, resume_at INTEGER NOT NULL, reason TEXT NOT NULL
)"""
PAUSE_SAVE = """INSERT INTO property_listing_host_pause VALUES (?,?,?)
 ON CONFLICT(host) DO UPDATE SET resume_at=excluded.resume_at,reason=excluded.reason
 WHERE excluded.resume_at >= property_listing_host_pause.resume_at"""


def retry_after(value, now):
    try:
        return max(0, int(value))
    except (TypeError, ValueError):
        try:
            return max(0, int(parsedate_to_datetime(value).timestamp() - now))
        except (TypeError, ValueError, OverflowError, AttributeError):
            return 0


class Crawl:
    """Single request at a time; never bypass denial; pause is shared across runs."""
    def __init__(self, pauses=(), save=lambda *args: None, *, clock=time.time,
                 monotonic=time.monotonic, sleep=time.sleep):
        self.paused = {x["host"]: x["resume_at"] for x in pauses}
        self.save, self.clock, self.sleep = save, clock, sleep
        self.monotonic = monotonic
        self.stop = monotonic() + 600
        self.requests = {}
        self.cache = {}
        self.next_allowed = {}

    def pause(self, host, seconds, reason):
        until = max(self.paused.get(host, 0), int(self.clock()) + seconds + 1)
        self.paused[host] = until
        self.save(host, until, reason)

    def __call__(self, value):
        url = listing_url(value)
        if not url:
            return UNKNOWN
        host = urllib.parse.urlsplit(url).netloc
        if url in self.cache:
            return self.cache[url]
        if self.clock() < self.paused.get(host, 0) or self.requests.get(host, 0) >= 30:
            return UNKNOWN
        if self.monotonic() + 22 >= self.stop:
            return UNKNOWN
        try:
            rules = robots_for("https://" + host)
            if rules is None or not rules.can_fetch(USER_AGENT, url):
                self.cache[url] = UNKNOWN
                return UNKNOWN
            delay = max(3, rules.crawl_delay(USER_AGENT) or 0)
            rate = rules.request_rate(USER_AGENT)
            if rate and rate.requests > 0:
                delay = max(delay, rate.seconds / rate.requests)
            wait = max(0, self.next_allowed.get(host, self.monotonic() + delay) - self.monotonic())
            if self.monotonic() + wait + 12 >= self.stop:
                return UNKNOWN
            self.sleep(wait)
            self.requests[host] = self.requests.get(host, 0) + 1
            request = urllib.request.Request(url, headers={"User-Agent": USER_AGENT, "Accept": "text/html"})
            with urllib.request.build_opener(NoRedirect()).open(request, timeout=12) as response:
                if response.status != 200 or response.headers.get_content_type() != "text/html":
                    return UNKNOWN
                body = response.read(2_000_001)
                if len(body) > 2_000_000:
                    return UNKNOWN
                raw = body.decode(response.headers.get_content_charset() or "utf-8", errors="replace")
                headings = re.findall(r"<(?:title|h[1-3])\b[^>]*>(.*?)</(?:title|h[1-3])\s*>", raw, re.I | re.S)
                if BLOCK.search(" ".join(clean(x) for x in headings)):
                    self.pause(host, 86400, "challenge")
                    return UNKNOWN
                result = classify(raw, url)
                self.cache[url] = result
                return result
        except urllib.error.HTTPError as error:
            if error.code in (401, 403, 429, 503):
                base = 86400 if error.code in (401, 403) else 3600
                header = error.headers.get("Retry-After") if error.headers else None
                self.pause(host, max(base, retry_after(header, self.clock())), f"http_{error.code}")
            else:
                self.cache[url] = UNKNOWN
            return UNKNOWN
        except OSError:
            self.pause(host, 1800, "network")
            return UNKNOWN
        except (ValueError, LookupError):
            self.cache[url] = UNKNOWN
            return UNKNOWN
        finally:
            self.next_allowed[host] = self.monotonic() + locals().get("delay", 3)


TARGETS = """
SELECT f.favorite_key,f.revision,f.source,f.source_id,
 COALESCE((SELECT p.source_url FROM properties p WHERE p.property_id=f.source_id),'') AS direct_url,
 (SELECT json_group_array(v.source_url) FROM
   (SELECT DISTINCT i.source_url FROM v_property_identity i
    WHERE i.canonical_id=f.favorite_key AND i.retired_alias=0
      AND i.identity_state IN ('exact_ad','confirmed_target') AND i.source_url<>'' LIMIT 51) v) AS exact_urls
FROM property_favorites f LEFT JOIN property_favorite_lifecycle c ON c.favorite_key=f.favorite_key
WHERE f.selected=1
ORDER BY COALESCE(c.checked_at,''),f.favorite_key LIMIT 150
"""
SAVE = """
INSERT INTO property_favorite_lifecycle(favorite_key,revision,state,checked_at,source_url,evidence,company,person,phone,email,price_man,specs_json)
SELECT ?,?,?,?,?,?,?,?,?,?,?,? WHERE EXISTS (SELECT 1 FROM property_favorites WHERE favorite_key=? AND revision=? AND selected=1)
ON CONFLICT(favorite_key) DO UPDATE SET revision=excluded.revision,state=excluded.state,checked_at=excluded.checked_at,
source_url=excluded.source_url,evidence=excluded.evidence,price_man=excluded.price_man,specs_json=excluded.specs_json,
company=CASE WHEN excluded.source_url=property_favorite_lifecycle.source_url THEN COALESCE(NULLIF(excluded.company,''),property_favorite_lifecycle.company) ELSE excluded.company END,
person=CASE WHEN excluded.source_url=property_favorite_lifecycle.source_url THEN COALESCE(NULLIF(excluded.person,''),property_favorite_lifecycle.person) ELSE excluded.person END,
phone=CASE WHEN excluded.source_url=property_favorite_lifecycle.source_url THEN COALESCE(NULLIF(excluded.phone,''),property_favorite_lifecycle.phone) ELSE excluded.phone END,
email=CASE WHEN excluded.source_url=property_favorite_lifecycle.source_url THEN COALESCE(NULLIF(excluded.email,''),property_favorite_lifecycle.email) ELSE excluded.email END
WHERE excluded.checked_at>=property_favorite_lifecycle.checked_at
"""
ARCHIVE = """INSERT INTO property_listing_archive(canonical_id,source_id,label,source_url,reason,observed_at,evidence_kind,evidence_json,expected_revision)
 SELECT f.favorite_key,f.source_id,f.label,c.source_url,
 CASE WHEN c.state='sold' THEN 'sold' ELSE 'listing_ended' END,c.checked_at,'official_page',
 json_object('status',c.state,'detail',c.evidence,'source_url',c.source_url),f.revision
 FROM property_favorites f JOIN property_favorite_lifecycle c ON c.favorite_key=f.favorite_key
 WHERE f.selected=1 AND c.revision=f.revision AND c.checked_at=? AND c.state IN ('ended','sold')
 AND NOT EXISTS (SELECT 1 FROM property_listing_archive a WHERE a.canonical_id=f.favorite_key)"""


def d1_query(sql, params=()):
    account, database, token = (os.environ[k] for k in ("CF_ACCOUNT_ID", "TCC_D1_ID", "CF_API_TOKEN"))
    if not all(re.fullmatch(r"[0-9a-fA-F-]+", x) for x in (account, database)):
        raise RuntimeError("invalid D1 identifier")
    request = urllib.request.Request(
        f"https://api.cloudflare.com/client/v4/accounts/{account}/d1/database/{database}/query",
        json.dumps({"sql": sql, "params": list(params)}).encode(),
        {"Authorization": "Bearer " + token, "Content-Type": "application/json"},
    )
    try:
        with urllib.request.build_opener(NoRedirect()).open(request, timeout=35) as response:
            data = json.load(response)
    except urllib.error.HTTPError as exc:
        raise RuntimeError(f"D1 HTTP {exc.code}; confirm database permission") from None
    if not data.get("success") or not data.get("result") or not data["result"][0].get("success"):
        raise RuntimeError("D1 operation rejected (no private response logged)")
    return data["result"][0]


def check_record(row, observe):
    urls = json.loads(row["exact_urls"] or "[]")
    raw_url = row["direct_url"] or (row["favorite_key"][3:] if row["favorite_key"].startswith("ad:") else "")
    if raw_url:
        urls.append(raw_url)
    unique = list(dict.fromkeys(listing_url(x) for x in urls))
    if not unique or len(unique) > 8:
        return ("", UNKNOWN)
    out = [(url, observe(url) if url else UNKNOWN) for url in unique]
    active = next(((url, data) for url, data in out if data[0] == "active"), None)
    if active:
        return active
    if all(data[0] in ("ended", "sold") for _, data in out):
        return next(((url, data) for url, data in out if data[0] == "sold"), out[0])
    return (next((u for u in unique if u), ""), UNKNOWN)


def main():
    d1_query(SCHEMA.read_text())
    targets = d1_query(TARGETS)["results"]
    at = dt.datetime.now(dt.timezone.utc).isoformat(timespec="milliseconds")
    d1_query(COOLDOWN)
    pauses = d1_query("SELECT host,resume_at FROM property_listing_host_pause")["results"]
    crawl = Crawl(pauses, lambda *args: d1_query(PAUSE_SAVE, args))
    observations = [check_record(row, crawl) for row in targets]
    for row, (url, result) in zip(targets, observations):
        key, rev = row["favorite_key"], row["revision"]
        state, evidence, company, person, phone, email, *extra = result
        d1_query(SAVE, (key, rev, state, at, url, evidence, company, person, phone, email, extra[0] if extra else None, json.dumps(extra[1] if len(extra) > 1 else {}, ensure_ascii=False), key, rev))
    d1_query(ARCHIVE, (at,))
    readback = d1_query("""SELECT COUNT(*) AS archived FROM property_listing_archive a
     JOIN property_favorites f ON f.favorite_key=a.canonical_id AND f.selected=0
     WHERE a.observed_at=? AND f.revision=a.expected_revision+1""", (at,))["results"][0]["archived"]
    print(f"observed={len(targets)} unknown={sum(v[1][0]=='unknown' for v in observations)} archived_readback={readback}")


if __name__ == "__main__":
    main()
