"""Prepare source-hash-bound provisional scoring SQL. Never publishes official rankings.
Pass path to canonical score_v2.py downloaded from verified Bukken-DB blob.
"""
import sys, subprocess, json, hashlib, importlib.util, pathlib, datetime, math, re
formula=pathlib.Path(sys.argv[1])
b=formula.read_bytes().replace(b'\r\n',b'\n')
sha=hashlib.sha1(b'blob '+str(len(b)).encode()+b'\0'+b).hexdigest()
assert sha=='c76284c9d92c6a7ab55593a0f5d117764dd74e14',sha
spec=importlib.util.spec_from_file_location('canonical_score',formula)
mod=importlib.util.module_from_spec(spec);sys.modules[spec.name]=mod;spec.loader.exec_module(mod)
q="""SELECT p.property_id,p.row_hash,p.name,p.address,p.pref,p.city,p.price_man,p.gross_yield,p.rent_year_man,p.built_year,p.structure,p.walk_min,p.rebuild_ok,p.source_url,p.status FROM properties p WHERE p.status='active' AND p.genre IN ('戸建','戸建て','HOUSE_RESIDENTIAL','HOUSE_INVESTMENT') AND p.price_man BETWEEN 0.01 AND 500 AND p.walk_min BETWEEN 0 AND 16 ORDER BY p.property_id"""
r=subprocess.run(['wrangler.cmd','d1','execute','hiro-data','--remote','--command',q,'--json'],capture_output=True,check=True,shell=True)
data=json.loads(r.stdout.decode('utf-8-sig'));assert data[0]['success']
rows=data[0]['results']
def n(v):
 return v if isinstance(v,(float,int)) and math.isfinite(v) and v>0 else None
def sql(v):return "'"+str(v).replace("'","''")+"'"
statements=[];hist={};missing=0
for x in rows:
 if not x['row_hash']:continue
 price=n(x['price_man']);y=n(x['gross_yield']);rent=n(x['rent_year_man']);built=n(x['built_year'])
 if rent and y and abs(rent/price*100-y)>max(2,y*0.2):rent=y=None
 st=x['structure'] or ''
 structure='RC' if re.search('RC|鉄筋コンクリート',st) else '鉄骨' if '鉄骨' in st and '軽量' not in st else '木造' if '木造' in st else ''
 age=datetime.date.today().year-built if built and 1800<=built<=datetime.date.today().year else None
 address=x['address'] or (x['pref'] or '')+(x['city'] or '')
 risk='再建築不可' if x['rebuild_ok'] in ('不可','再建築不可') else ''
 risk+=' '+(x['name'] or '')
 missing_fields=['相場利回り・割安率','土地値・積算・担保','販売原証・資料受領状況','接道・法規・権利の原証']
 if not (rent or y):missing_fields.append('家賃・利回り')
 if not structure:missing_fields.append('構造（正本の既定想定）')
 if age is None:missing_fields.append('築年')
 if not address:missing_fields.append('所在地')
 res=mod.score(mod.Inputs(price=price,yield_pct=y,rent=rent,structure=structure,age=age,address=address,risk_text=risk,name=x['name'] or '',has_link=bool(x['source_url'] and x['source_url'].startswith('https://')),ended=False,unverified=True,walk_min=x['walk_min'],docs_state=''))
 assert 0<=res.total<=100 and sum(a[0] for a in res.scores.values())==res.total
 # Unknown inputs must not be presented as verified numerical assessments.
 payload={'scores':res.scores,'angles':res.angles,'score_gates':res.gates,'preliminary':True,'missing':missing_fields,'score_formula_sha':sha,'score_assumptions':res.detail.get('前提'),'input':{'price_man':price,'gross_yield':y,'rent_year_man':rent,'built_year':built,'structure':structure,'walk_min':x['walk_min'],'rebuild_ok':x['rebuild_ok']}}
 j=json.dumps(payload,ensure_ascii=False,separators=(',',':'))
 vals=','.join(map(sql,[x['property_id'],x['row_hash'],sha,res.total,res.rank,j]))
 statements.append("INSERT INTO property_preliminary_scores(property_id,source_row_hash,formula_sha,total_score,rank,score_json) SELECT "+vals+" WHERE EXISTS(SELECT 1 FROM properties WHERE property_id="+sql(x['property_id'])+" AND row_hash="+sql(x['row_hash'])+" AND status='active') ON CONFLICT(property_id) DO UPDATE SET source_row_hash=excluded.source_row_hash,formula_sha=excluded.formula_sha,total_score=excluded.total_score,rank=excluded.rank,score_json=excluded.score_json,computed_at=CURRENT_TIMESTAMP WHERE property_preliminary_scores.source_row_hash<>excluded.source_row_hash OR property_preliminary_scores.formula_sha<>excluded.formula_sha;")
 hist[res.rank]=hist.get(res.rank,0)+1
 if not (rent or y):missing+=1
pathlib.Path('preliminary-batch.tmp.sql').write_text('\n'.join(statements),encoding='utf-8')
print(json.dumps({'rows':len(rows),'prepared':len(statements),'missing_rent_yield':missing,'rank_counts':hist,'sha':sha},ensure_ascii=True))
