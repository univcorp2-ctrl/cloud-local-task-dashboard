"""Conservative hourly check. Dry run by default; --apply archives only explicit same-page closures.
Unsupported/blocked/auth/redirect/error pages remain review; never infer sold from an ad closing.
"""
import argparse, datetime as dt, hashlib, json, os, re, shutil, subprocess, tempfile, time
import urllib.parse, urllib.request, urllib.robotparser
from html.parser import HTMLParser
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
HOSTS={"kenbiya.com","www.kenbiya.com","suumo.jp","www.suumo.jp","rakumachi.jp","www.rakumachi.jp","realestate.yahoo.co.jp","www.athome.co.jp","athome.co.jp","www.homes.co.jp","homes.co.jp"}
UA="PropertyListingStatusCheck/1.0"
END=("広告主により掲載終了となりました","この物件は掲載終了しました","この物件の掲載は終了しました","この物件は募集を終了しました","この物件は販売終了しました")
class Headings(HTMLParser):
 def __init__(self):
  super().__init__();self.depth=0;self.current=[];self.items=[]
 def handle_starttag(self,tag,attrs):
  if tag in {"h1","h2","title"}:
   if not self.depth:self.current=[]
   self.depth+=1
 def handle_data(self,data):
  if self.depth:self.current.append(data)
 def handle_endtag(self,tag):
  if tag in {"h1","h2","title"} and self.depth:
   self.depth-=1
   if not self.depth:self.items.append(re.sub(r"\s+","", "".join(self.current)))
def classify(html):
 p=Headings();p.feed(html)
 for h in p.items:
  if any(h.startswith(x) for x in END):return "ended",h[:240]
 return "review","No validated closure or active template"
def now():return dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds")
def valid_url(url):
 try:
  p=urllib.parse.urlsplit(url)
  return p.scheme=="https" and p.hostname in HOSTS and not p.username and not p.password and p.port in (None,443) and p.path not in ("","/")
 except ValueError:return False
class NoRedirect(urllib.request.HTTPRedirectHandler):
 def redirect_request(self,*args,**kwargs):return None
OPEN=urllib.request.build_opener(NoRedirect())
ROBOTS={}
def fetch(url):
 req=urllib.request.Request(url,headers={"User-Agent":UA,"Accept":"text/html"})
 with OPEN.open(req,timeout=12) as r:
  data=r.read(2_000_001)
  if len(data)>2_000_000:raise ValueError("body_too_large")
  return r.geturl(),r.headers.get_content_charset() or "utf-8",data
def inspect(url):
 out={"url":url,"observed_at":now(),"status":"review"}
 if not valid_url(url):return dict(out,detail="unsupported_or_private_url")
 p=urllib.parse.urlsplit(url);base=f"{p.scheme}://{p.netloc}"
 try:
  if base not in ROBOTS:
   final,charset,data=fetch(base+"/robots.txt")
   rp=urllib.robotparser.RobotFileParser();rp.parse(data.decode(charset,errors="replace").splitlines());ROBOTS[base]=rp
  if not ROBOTS[base].can_fetch(UA,url):return dict(out,detail="robots_disallow")
  time.sleep(2)
  final,charset,data=fetch(url)
  if final!=url:return dict(out,detail="redirect_review")
  result,detail=classify(data.decode(charset,errors="replace"))
  return dict(out,status=result,detail=detail,sha256=hashlib.sha256(data).hexdigest())
 except Exception as e:return dict(out,detail=f"fetch_review:{type(e).__name__}:{getattr(e,'code','')}")
def sqlval(v):
 if v is None:return "NULL"
 if isinstance(v,int):return str(v)
 return "'"+str(v).replace("'","''")+"'"
def run_sql(sql):
 wrangler=shutil.which("wrangler.cmd") or shutil.which("wrangler")
 if not wrangler:raise RuntimeError("wrangler missing")
 cli=Path(wrangler).parent/"node_modules"/"wrangler"/"bin"/"wrangler.js"
 if not cli.exists():raise RuntimeError("Wrangler JS entry missing")
 r=subprocess.run([shutil.which("node") or "node",str(cli),"d1","execute","hiro-data","--remote","--json","--command",sql],cwd=ROOT,capture_output=True,timeout=120)
 if r.returncode:raise RuntimeError("D1 error: "+r.stderr.decode("utf-8","replace")[-300:])
 data=json.loads(r.stdout.decode("utf-8-sig"))
 if any(not x.get("success") for x in data):raise RuntimeError("D1 query failed")
 return data
def q(sql):return run_sql(sql)[0]["results"]
def targets(limit):
 return q("""SELECT f.favorite_key,f.source_id,f.label,f.revision,p.source_url,
 COALESCE(c.checked_at,'') AS checked_at FROM property_favorites f
 LEFT JOIN properties p ON p.property_id=f.source_id
 LEFT JOIN property_listing_check_state c ON c.canonical_id=f.favorite_key
 WHERE f.selected=1 ORDER BY checked_at,f.favorite_key LIMIT """+str(limit)+";")
def alias_urls(t):
 rows=q("SELECT DISTINCT p.source_url FROM v_property_identity i JOIN properties p ON p.property_id=i.property_id WHERE i.canonical_id="+sqlval(t["favorite_key"])+" AND COALESCE(p.source_url,'')<>'';")
 urls={r["source_url"] for r in rows}
 if t.get("source_url"):urls.add(t["source_url"])
 if t["favorite_key"].startswith("ad:https://"):urls.add(t["favorite_key"][3:])
 return sorted(urls)
def archive_statement(t,urls,checks,reason="listing_ended",kind="official_page"):
 if not urls:raise ValueError("no URLs")
 v=[t["favorite_key"],t["source_id"],t["label"],urls[0],reason,now(),kind,json.dumps(checks,ensure_ascii=False),t["revision"]]
 return "INSERT INTO property_listing_archive(canonical_id,source_id,label,source_url,reason,observed_at,evidence_kind,evidence_json,expected_revision) VALUES("+",".join(map(sqlval,v))+");"
def process(t,apply=False):
 urls=alias_urls(t);checks=[inspect(u) for u in urls]
 result="ended" if checks and all(c["status"]=="ended" for c in checks) else "review"
 cid=t["favorite_key"]
 if apply:
  if result=="ended":
   if urls!=alias_urls(t):result="review"
   else:
    run_sql(archive_statement(t,urls,checks))
    saved=q("SELECT a.reason,f.selected,t.inventory_status,t.grip_status,t.signal FROM property_listing_archive a JOIN property_favorites f ON f.favorite_key=a.canonical_id JOIN property_favorite_tracker t ON t.canonical_id=a.canonical_id WHERE a.canonical_id="+sqlval(cid)+";")
    if not saved or saved[0]["selected"]!=0 or saved[0]["inventory_status"]!="ended" or saved[0]["grip_status"]!="closed" or saved[0]["signal"]!="red":raise RuntimeError("archive readback mismatch")
  vals=[cid,now(),result,json.dumps(checks,ensure_ascii=False)]
  run_sql("INSERT INTO property_listing_check_state VALUES("+",".join(map(sqlval,vals))+") ON CONFLICT(canonical_id) DO UPDATE SET checked_at=excluded.checked_at,result=excluded.result,evidence_json=excluded.evidence_json;")
 return {"canonical_id":cid,"result":result,"checks":checks}
def main():
 ap=argparse.ArgumentParser();ap.add_argument("--apply",action="store_true");ap.add_argument("--limit",type=int,default=40);ap.add_argument("--only",default="");a=ap.parse_args()
 rows=targets(max(1,min(a.limit,200)))
 if a.only:rows=[t for t in rows if a.only in t["favorite_key"]]
 out=[]
 for t in rows:
  try:out.append(process(t,a.apply))
  except Exception as e:out.append({"canonical_id":t["favorite_key"],"result":"error","detail":str(e)})
 print(json.dumps({"checked":len(out),"ended":sum(x["result"]=="ended" for x in out),"review":sum(x["result"]=="review" for x in out),"error":sum(x["result"]=="error" for x in out),"applied":a.apply,"results":out},ensure_ascii=False))
 return 1 if any(x["result"]=="error" for x in out) else 0
if __name__=="__main__":raise SystemExit(main())
