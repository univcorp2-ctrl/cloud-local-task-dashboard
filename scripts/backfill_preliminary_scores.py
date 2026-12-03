"""Backfill conservative, source-hash-bound provisional scores, never official ranking."""
import argparse, datetime, hashlib, importlib.util, json, math, pathlib, re, subprocess, sys, tempfile
P=argparse.ArgumentParser()
P.add_argument('formula', type=pathlib.Path)
P.add_argument('--apply', action='store_true')
P.add_argument('--batch', type=int, default=1500)
P.add_argument('--max-rows', type=int, default=100000)
P.add_argument('--houses', action='store_true', help='Update houses only')
P.add_argument('--d1-module', type=pathlib.Path, help='Use the shared data-platform D1 client')
a=P.parse_args()
if a.batch < 1 or a.max_rows < 1:
 P.error('--batch and --max-rows must be positive')
blob=a.formula.read_bytes().replace(b'\r\n',b'\n');sha=hashlib.sha1(b'blob '+str(len(blob)).encode()+b'\0'+blob).hexdigest()
assert sha=='c76284c9d92c6a7ab55593a0f5d117764dd74e14',sha
spec=importlib.util.spec_from_file_location('canonical_score',a.formula);mod=importlib.util.module_from_spec(spec);sys.modules[spec.name]=mod;spec.loader.exec_module(mod)
d1=None
if a.d1_module:
 spec=importlib.util.spec_from_file_location('shared_d1_client',a.d1_module)
 d1=importlib.util.module_from_spec(spec)
 spec.loader.exec_module(d1)
def run(args):
 p=subprocess.run(['wrangler.cmd','d1','execute','hiro-data','--remote',*args,'--json'],capture_output=True,shell=True)
 if p.returncode:raise RuntimeError('wrangler exit '+str(p.returncode)+' '+p.stderr.decode('utf-8','replace')[-500:])
 return [{'success':True}] if '--file' in args else json.loads(p.stdout.decode('utf-8-sig'))
def sql(v):return "'"+str(v).replace("'","''")+"'"
def n(v):return v if isinstance(v,(float,int)) and math.isfinite(v) and v>0 else None
stored_score="json_extract(CASE WHEN json_valid(p.raw_json) THEN p.raw_json ELSE '{}' END,'$.notion.総合点')"
stored=f"COALESCE(typeof({stored_score}) IN ('integer','real') AND {stored_score} BETWEEN 0 AND 100,0)"
genre=" AND (p.genre LIKE '%戸建%' OR p.genre IN ('HOUSE_RESIDENTIAL','HOUSE_INVESTMENT'))" if a.houses else ""
cursor='';total=0;missing_yield=0;zeros=0
while total<a.max_rows:
 q="""SELECT p.property_id,p.row_hash,p.name,p.address,p.pref,p.city,p.price_man,p.gross_yield,p.rent_year_man,p.built_year,p.structure,p.walk_min,p.rebuild_ok,p.source_url,p.status FROM properties p LEFT JOIN property_preliminary_scores s ON p.property_id=s.property_id AND p.row_hash=s.source_row_hash AND s.formula_sha="""+sql(sha)+""" WHERE p.status='active' AND p.price_man>0 AND p.row_hash IS NOT NULL AND p.row_hash<>'' AND NOT ("""+stored+""") AND s.property_id IS NULL AND p.property_id>"""+sql(cursor)+" ORDER BY p.property_id LIMIT "+str(min(a.batch,a.max_rows-total))
 q=q.replace(" ORDER BY p.property_id LIMIT ",genre+" ORDER BY p.property_id LIMIT ",1)
 rows=d1.rows(q) if d1 else run(['--command',q])[0]['results']
 if not rows:break
 statements=[]
 for x in rows:
  price=n(x['price_man']);y=n(x['gross_yield']);rent=n(x['rent_year_man']);built=n(x['built_year'])
  if y and y>100:y=None
  if rent and y and abs(rent/price*100-y)>max(2,y*0.2):rent=y=None
  if rent and rent/price>1:rent=None
  st=x['structure'] or ''
  structure='RC' if re.search('RC|SRC|鉄筋コンクリート',st) else '鉄骨' if '鉄骨' in st and '軽量' not in st else '木造' if '木造' in st else ''
  age=datetime.date.today().year-built if built and 1800<=built<=datetime.date.today().year else None
  address=x['address'] or (x['pref'] or '')+(x['city'] or '')
  risk='再建築不可' if x['rebuild_ok'] in ('不可','再建築不可') else ''
  name=x['name'] or ''
  has_link=bool(x['source_url'] and x['source_url'].startswith('https://'))
  missing=['相場利回り・割安率','土地値・積算・担保','販売原証・資料受領状況','接道・法規・権利の原証']
  if not has_link:missing.append('個別掲載元URL')
  if not (rent or y):missing.append('家賃・利回り');missing_yield+=1
  if not structure:missing.append('構造（正本の既定想定）')
  if age is None:missing.append('築年')
  if not address:missing.append('所在地')
  walk=x['walk_min'] if isinstance(x['walk_min'],(float,int)) and 0<=x['walk_min']<=300 else None
  res=mod.score(mod.Inputs(price=price,yield_pct=y,rent=rent,structure=structure,age=age,address=address,risk_text=risk,name=name,has_link=has_link,ended=False,unverified=True,walk_min=walk,docs_state=''))
  assert 0<=res.total<=100 and sum(v[0] for v in res.scores.values())==res.total
  zeros+=res.total==0
  payload={'scores':res.scores,'angles':res.angles,'score_gates':res.gates,'preliminary':True,'missing':missing,'score_formula_sha':sha,'score_assumptions':res.detail.get('前提'),'input':{'price_man':price,'gross_yield':y,'rent_year_man':rent,'built_year':built,'structure':structure,'walk_min':walk,'rebuild_ok':x['rebuild_ok']}}
  vals=','.join(sql(v) for v in [x['property_id'],x['row_hash'],sha,res.total,res.rank,json.dumps(payload,ensure_ascii=False,separators=(',',':'))])
  statements.append("INSERT INTO property_preliminary_scores(property_id,source_row_hash,formula_sha,total_score,rank,score_json) SELECT "+vals+" WHERE EXISTS(SELECT 1 FROM properties p WHERE p.property_id="+sql(x['property_id'])+" AND p.row_hash="+sql(x['row_hash'])+" AND p.status='active' AND NOT ("+stored+")) ON CONFLICT(property_id) DO UPDATE SET source_row_hash=excluded.source_row_hash,formula_sha=excluded.formula_sha,total_score=excluded.total_score,rank=excluded.rank,score_json=excluded.score_json,computed_at=CURRENT_TIMESTAMP WHERE property_preliminary_scores.source_row_hash<>excluded.source_row_hash OR property_preliminary_scores.formula_sha<>excluded.formula_sha;")
 if a.apply and d1:
  d1.run_statements([statement.rstrip(';') for statement in statements])
 elif a.apply:
  with tempfile.TemporaryDirectory() as d:
   file=pathlib.Path(d)/'batch.sql';file.write_text('\n'.join(statements),encoding='utf-8')
   result=run(['--file',str(file),'--yes'])
   if not all(x.get('success',False) for x in result):raise RuntimeError('D1 import not successful')
 total+=len(rows);cursor=rows[-1]['property_id']
 print(json.dumps({'prepared':total,'batch':len(rows),'missing_yield':missing_yield,'zero_by_formula':zeros,'apply':a.apply}),flush=True)
print(json.dumps({'complete':True,'prepared':total,'apply':a.apply}),flush=True)

