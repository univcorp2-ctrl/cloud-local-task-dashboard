import {PREFS,OTHER_KANTO,parseFilters,type Filters} from './property-filters';
const bankAliases:Record<string,string[]>={kanashin:['かながわ信金','かながわ信用金庫','神奈川信金','神奈川信用金庫','神奈川の信金'],kanashin_db:['かながわ信金','かながわ信用金庫','神奈川信金','神奈川信用金庫','神奈川の信金'],shizuoka:['静岡銀行'],jfc:['日本政策金融公庫'],resona:['りそな銀行'],yokohama:['横浜銀行'],chiba:['千葉銀行'],shichijushichi:['七十七銀行'],kobe:['神戸信用金庫','神戸信金'],asuka:['あすか信用組合','あすか信組','飛鳥信用組合'],kiraboshi:['きらぼし銀行'],gunma:['群馬銀行'],tochigi:['栃木銀行'],ashikaga:['足利銀行']};
const modes=['ranked','discovery','new','inventory','research','review','archive'] as const;
export type Mode=typeof modes[number];
export const DISCOVERY_LIMIT=100;
export type Search=Filters&{mode:Mode;q:string;source:string;genre:string;structure:string;sort:string;scored:string;maxPrice?:number;minYield?:number;maxWalk?:number;rebuild?:string;pending?:boolean;qualified?:boolean};
const sources=['all','notion','muse','terass','terass_house','cgs','estateboard','daiwa','ai_observation'];
export function searchParams(url:string):Search{
 const u=new URL(url),p=u.searchParams;const f=parseFilters(url);
 const requested=p.get('mode') as Mode;const mode=p.get('qualified')==='1'&&!['inventory','new','review','discovery'].includes(requested)?'inventory':requested;const source=p.get('source')??'all';
 const positive=(key:string,max:number)=>{const raw=p.get(key);const v=Number(raw);return raw&&Number.isFinite(v)&&v>0&&v<=max?v:undefined};
 return {...f,qualified:p.get('qualified')==='1',pending:p.get('pending')==='1',bank:p.has('bank')?f.bank:'all',mode:(mode==='ranked'||mode==='archive')&&(positive('maxPrice',1000000)||positive('minYield',100)||positive('maxWalk',180)||['yes','verified','hold'].includes(p.get('rebuild')??''))?'inventory':modes.includes(mode)?mode:p.get('bank')==='kanashin'?'archive':'inventory',q:(p.get('q')??'').trim().slice(0,80),source:sources.includes(source)?source:'all',genre:(p.get('genre')??'').trim().slice(0,40),structure:(p.get('structure')??'').trim().slice(0,40),sort:p.get('sort')==='price'?'price':p.get('sort')==='new'||(!p.has('sort')&&mode==='new')?'new':'score',scored:['yes','no'].includes(p.get('scored')??'')?p.get('scored')!:'all',...(positive('maxPrice',1000000)?{maxPrice:positive('maxPrice',1000000)}:{}),...(positive('minYield',100)?{minYield:positive('minYield',100)}:{}),...(positive('maxWalk',180)?{maxWalk:positive('maxWalk',180)}:{}),...(['yes','verified','hold'].includes(p.get('rebuild')??'')?{rebuild:p.get('rebuild')!}:{})};
}
const path=(k:string)=>"json_extract(CASE WHEN json_valid(raw_json) THEN raw_json ELSE '{}' END,'$.notion.\""+k+"\"')";
const bank=path('融資候補銀行'),score=path('総合点'),stage=path('パイプライン段階'),sale=path('販売確認'),status=path('ステータス');
const safeScore=(expr:string)=>"CASE WHEN typeof("+expr+") IN ('integer','real') AND "+expr+" BETWEEN 0 AND 100 THEN "+expr+" ELSE NULL END";
const storedScore=safeScore(score);
const preliminary=(alias:string,field:string)=>"(SELECT ps."+field+" FROM property_preliminary_scores ps WHERE ps.property_id="+alias+".property_id AND ps.source_row_hash="+alias+".row_hash AND ps.formula_sha='c76284c9d92c6a7ab55593a0f5d117764dd74e14')";
const rankPrelim=(alias:string,field:string)=>"(SELECT ps."+field+" FROM property_preliminary_scores ps WHERE ps.property_id='ranking:'||"+alias+".list||':'||"+alias+".rid AND ps.source_row_hash=(SELECT generation_id FROM ranking_active_generation WHERE id=1) AND ps.formula_sha='c76284c9d92c6a7ab55593a0f5d117764dd74e14')";
const effectiveScore="COALESCE("+storedScore+","+preliminary('properties','total_score')+")";
const scoreWhere=(f:Search,expr:string)=>f.scored==='yes'?' AND ('+expr+') IS NOT NULL':f.scored==='no'?' AND ('+expr+') IS NULL':'';
const inactiveSale="'掲載終了','販売終了','成約済','売却済','販売中止','販売停止','売止め','売り止め','募集終了'";
const rejectedStage="'見送り','重複統合済','失効','失効・売却済','成約済','売却済','掲載終了','販売終了'";
const deny="'見送り','買付済','成約済','売却済','掲載終了','販売終了','重複統合済','失効','紹介停止','HOLD','本人承認待ち','本人GO待ち','外部回答待ち'";
const bankWhere=(f:Search,expr:string,args:unknown[])=>{const a=bankAliases[f.bank]??[];if(!a.length)return '';args.push(...a);return ' AND ('+a.map(()=>"instr(COALESCE("+expr+",''),?)>0").join(' OR ')+')'};
export const genreOptions:Record<string,string>={'':'全種別','戸建':'戸建','アパート':'一棟アパート','マンション':'一棟マンション','土地':'土地','区分':'区分マンション','店舗':'店舗・事務所','宿泊':'宿泊施設','その他':'その他'};
export const structureOptions:Record<string,string>={'':'全構造','木造':'木造','軽量鉄骨':'軽量鉄骨','鉄骨':'鉄骨（軽量除く）','RC':'RC（鉄筋コンクリート）','SRC':'SRC（鉄骨鉄筋コンクリート）','unknown':'構造不明'};
const structureAliases:Record<string,string[]>={木造:['木造','木質','W造'],軽量鉄骨:['軽量鉄骨','軽鉄','軽量S'],鉄骨:['鉄骨','重量鉄骨','S造'],RC:['RC','鉄筋コンクリート'],SRC:['SRC','鉄骨鉄筋コンクリート']};
const structureExcluded:Record<string,string[]>={鉄骨:['軽量鉄骨','軽鉄','軽量S','鉄骨鉄筋コンクリート','SRC'],RC:['SRC','鉄骨鉄筋コンクリート']};
const unknown=['','不明','調査中','未取得','-','－'];
export function matchesStructure(value:string,raw:string){
 if(!value)return true;const t=raw.toUpperCase().replace(/[ 　]/g,'');
 if(value==='unknown')return unknown.includes(t);
 return (structureAliases[value]??[value.toUpperCase()]).some(x=>t.includes(x))&&!(structureExcluded[value]??[]).some(x=>t.includes(x));
}
function structureWhere(value:string,args:unknown[]){
 if(!value)return '';
 const col="upper(replace(replace(COALESCE(structure,''),' ',''),'　',''))";
 if(value==='unknown')return " AND "+col+" IN ('','不明','調査中','未取得','-','－')";
 const terms=structureAliases[value]??[value.toUpperCase()];args.push(...terms);
 let w=' AND ('+terms.map(()=> 'instr('+col+',?)>0').join(' OR ')+')';
 for(const x of structureExcluded[value]??[]){w+=' AND instr('+col+',?)=0';args.push(x)}
 return w;
}
const genreTerms=(value:string)=>value==='宿泊'?['宿泊','ホテル','旅館','民泊','簡易宿所','ヴィラ']:value==='店舗'?['店舗','事務所','オフィス']:[value];
export function matchesGenre(value:string,raw:string,name:string){
 return !value||((genreTerms(value).some(x=>raw.includes(x))||(value==='戸建'&&['HOUSE_RESIDENTIAL','HOUSE_INVESTMENT'].includes(raw)))&&!(value==='戸建'&&/一括|一棟アパート/.test(name))&&!(value==='戸建'&&raw.includes('アパート'))&&!(value==='マンション'&&raw.includes('区分')));
}
function genreWhere(value:string,expr:string,args:unknown[]){
 if(!value)return '';const terms=genreTerms(value);args.push(...terms);
 let w=' AND ('+terms.map(()=> 'instr('+expr+',?)>0').join(' OR ')+')';
 if(value==='戸建')w=" AND ("+w.slice(5)+" OR "+expr+" IN ('HOUSE_RESIDENTIAL','HOUSE_INVESTMENT'))";
 if(value==='戸建')w+=" AND instr(COALESCE(name,''),'一括')=0 AND instr(COALESCE(name,''),'一棟アパート')=0 AND instr("+expr+",'アパート')=0";
 if(value==='マンション')w+=" AND instr("+expr+",'区分')=0";
 return w;
}
export function liveSql(f:Search){
 const args:unknown[]=[];
 if(f.mode==='ranked'){
  const rankScore="COALESCE("+safeScore('r.total_score')+","+rankPrelim('r','total_score')+")";
  let w="list='reco' AND NOT EXISTS (SELECT 1 FROM property_exclusions x WHERE x.excluded=1 AND x.exclusion_key=ranked_input.canonical_id) AND NOT EXISTS (SELECT 1 FROM property_listing_archive a WHERE a.canonical_id=ranked_input.canonical_id)"+scoreWhere(f,'effective_score');
  if(f.area==='unknown')w+=" AND (address IS NULL OR trim(address)='')";
  else if(f.area==='other-kanto'){w+=' AND ('+OTHER_KANTO.map(()=> 'address LIKE ?').join(' OR ')+')';args.push(...OTHER_KANTO.map(x=>x+'%'))}
  else if(f.area!=='all'){w+=' AND address LIKE ?';args.push(f.area+'%')}
  if(f.q){w+=" AND instr(COALESCE(name,'')||' '||COALESCE(address,''),?)>0";args.push(f.q)}
  w+=genreWhere(f.genre,"COALESCE(NULLIF(kind,''),genre,'')",args);w+=structureWhere(f.structure,args);
  const safe="CASE WHEN json_valid(raw_json) THEN raw_json ELSE '{}' END";
  const bankExpr="COALESCE(json_extract("+safe+",'$.fmt.loan2.\"②打診すべき銀行\"'),'')||' '||COALESCE(json_extract("+safe+",'$.loan'),'')";
  w+=bankWhere(f,bankExpr,args);
  if(f.source!=='all'){w+=" AND EXISTS (SELECT 1 FROM json_each("+safe+",'$.sources') WHERE value=?)";args.push(f.source)}
  const cte="WITH ranked_input AS (SELECT r.*,i.canonical_id,i.identity_state,i.matched_source_id,"+rankScore+" AS effective_score,CASE WHEN "+safeScore('r.total_score')+" IS NULL THEN "+rankPrelim('r','score_json')+" END AS preliminary_json,"+rankPrelim('r','rank')+" AS preliminary_rank FROM v_rank_active r JOIN v_property_rank_identity i ON i.list=r.list AND i.rid=r.rid), r AS (SELECT *,ROW_NUMBER() OVER(PARTITION BY canonical_id ORDER BY effective_score DESC,pos,rid) AS rn FROM ranked_input WHERE "+w+")";
  return {args,count:cte+' SELECT count(*) n FROM r WHERE rn=1',rows:cte+" SELECT COALESCE(NULLIF(property_id,''),rid) AS id,'ranking' AS source,name,address,station,kind AS genre,price AS price_text,yield AS yield_text,structure,built AS built_text,effective_score AS score,CASE WHEN total_score IS NULL THEN COALESCE(preliminary_rank,rank) ELSE rank END AS rank,preliminary_json,ai_status,top_risk,notion_url AS notion_page,drive_url,run_at AS last_seen,canonical_id,identity_state,matched_source_id,raw_json FROM r WHERE rn=1 ORDER BY "+(f.sort==='new'?'run_at DESC,effective_score DESC':'effective_score DESC,run_at DESC')+",id LIMIT ? OFFSET ?"};
 }
 let w=f.mode==='research'?"status IN ('active','hold') AND source='ai_observation' AND price_man>0":f.pending&&f.mode==='inventory'?"status='hold' AND source='ai_observation' AND price_man>0":"status='active' AND price_man>0";
 w+=" AND COALESCE("+sale+",'') NOT IN ("+inactiveSale+") AND COALESCE("+stage+",'') NOT IN ("+rejectedStage+") AND COALESCE("+status+",'') NOT IN ("+rejectedStage+")";
 if(f.mode==='new')w+=" AND first_seen>=date('now','+9 hours','-1 day')";
 if(f.maxPrice){w+=" AND price_man<=?";args.push(f.maxPrice)}
 if(f.minYield){w+=" AND gross_yield>=?";args.push(f.minYield)}
 if(f.maxWalk){w+=" AND walk_min BETWEEN 0 AND ?";args.push(f.maxWalk)}
 // A bare positive import flag is not proof of legal rebuildability.
 const positiveRebuild="lower(trim(COALESCE(rebuild_ok,''))) IN ('可','再建築可','yes','true','1')";
 const negativeRebuild="lower(trim(COALESCE(rebuild_ok,''))) IN ('不可','再建築不可','no','false','0')";
 const proof="CASE WHEN json_valid(raw_json) THEN raw_json ELSE '{}' END";
 const verifiedRebuild="("+positiveRebuild+" AND COALESCE(json_extract("+proof+",'$.rebuild_verification.status'),'')='verified' AND COALESCE(json_extract("+proof+",'$.rebuild_verification.source_kind'),'') IN ('admin','broker_written') AND length(trim(COALESCE(json_extract("+proof+",'$.rebuild_verification.evidence_ref'),'')))>0 AND length(trim(COALESCE(json_extract("+proof+",'$.rebuild_verification.verified_at'),'')))>0)";
 // An owner's recommendation requires explicitly verified, dated evidence; last_seen is not an inventory check.
 const inv=(key:string)=>"json_extract("+proof+",'$.investment_verification."+key+"')";
 const requiredLegal=['frontage','planning','sediment_red','sediment_yellow','water','building'].map(k=>"COALESCE("+inv(k+"_ref")+",'') LIKE 'https://%'").join(' AND ');
 const approvedScope=f.qualified&&(f.mode==='inventory'||f.mode==='new'||f.mode==='review'||f.mode==='discovery');
 const verifiedComp="CASE WHEN json_type("+proof+",'$.investment_verification.closed_comps')='array' THEN "+inv('closed_comps')+" ELSE '[]' END";
 const compItem="CASE WHEN c.type='object' THEN c.value ELSE '{}' END";
 const verifiedPrice=inv('adjusted_market_price_man');
 const discount="CASE WHEN typeof("+verifiedPrice+") IN ('integer','real') AND "+verifiedPrice+">0 THEN 100.0*("+verifiedPrice+"-price_man)/"+verifiedPrice+" END";
 if(approvedScope){
   w+=" AND "+verifiedRebuild+" AND walk_min BETWEEN 0 AND 14 AND COALESCE("+inv('legal_status')+",'')='all_green' AND "+requiredLegal+" AND typeof("+inv('legal_frontage_m')+") IN ('integer','real') AND "+inv('legal_frontage_m')+">=2 AND date("+inv('verified_at')+") BETWEEN date('now','-30 days') AND date('now') AND COALESCE("+inv('inventory_status')+",'')='confirmed_available' AND COALESCE("+inv('inventory_ref')+",'') LIKE 'https://%' AND datetime("+inv('inventory_at')+") BETWEEN datetime('now','-7 days') AND datetime('now') AND ("+discount+")>=20 AND datetime("+inv('comp_as_of')+") BETWEEN datetime('now','-90 days') AND datetime('now') AND (SELECT COUNT(DISTINCT json_extract("+compItem+",'$.id')) FROM json_each("+verifiedComp+") c WHERE json_extract("+compItem+",'$.url') LIKE 'https://%' AND date(json_extract("+compItem+",'$.closed_date')) BETWEEN date('now','-36 months') AND date('now'))>=3 AND typeof("+inv('gross_on_total_pct')+") IN ('integer','real') AND "+inv('gross_on_total_pct')+">=18";
 }
 if(f.rebuild==='yes')w+=" AND "+positiveRebuild;
 if(f.rebuild==='verified')w+=" AND "+verifiedRebuild;
 if(f.rebuild==='hold')w+=" AND NOT ("+negativeRebuild+") AND NOT "+verifiedRebuild;
 if(f.mode==='review'||f.mode==='discovery')w+=" AND COALESCE("+stage+",'') NOT IN ("+deny+") AND COALESCE("+status+",'') NOT IN ("+deny+") AND COALESCE("+sale+",'') NOT IN ("+deny+") AND COALESCE("+path('次の一手')+",'') NOT LIKE '%重複統合済%' AND NOT ("+negativeRebuild+") AND COALESCE(hazard,'') NOT IN ('赤','レッド','レッドゾーン')";
 if(f.mode==='review')w+=" AND source='notion'";
 if(f.mode==='discovery')w+=" AND source_url LIKE 'https://%' AND length(trim(COALESCE(address,'')))>0 AND last_seen>=date('now','+9 hours','-14 days')";
 if(f.area==='unknown')w+=" AND (pref IS NULL OR trim(pref)='')";
 else if(f.area==='other-kanto'){w+=' AND pref IN (?,?,?,?)';args.push(...OTHER_KANTO)}
 else if(f.area!=='all'){w+=' AND pref=?';args.push(f.area)}
 if(f.source!=='all'){w+=' AND source=?';args.push(f.source)}
 if(f.q){w+=" AND instr(COALESCE(name,'')||' '||COALESCE(address,''),?)>0";args.push(f.q)}
 w+=genreWhere(f.genre,"COALESCE(genre,'')",args);w+=structureWhere(f.structure,args);
 w+=bankWhere(f,bank,args);
 // Keep source IDs distinct. Never merge different physical assets using approximate match_key.
 const fields="property_id AS id,source,source_url,name,address,pref,station,line,walk_min,genre,price_man,gross_yield,rent_year_man,structure,built_year,land_m2,building_m2,units,rebuild_ok,hazard,first_seen,last_seen,notion_page,"+bank+" AS bank,"+effectiveScore+" AS score,raw_json,CASE WHEN "+storedScore+" IS NULL THEN "+preliminary('properties','score_json')+" END AS preliminary_json,COALESCE("+path('総合ランク')+","+preliminary('properties','rank')+") AS rank,"+stage+" AS pipeline,"+sale+" AS sale,"+path('次の一手')+" AS next_action,"+path('主なリスク')+" AS top_risk,"+(approvedScope?discount:"NULL")+" AS verified_discount_pct";
 const order=f.sort==='price'?'price_man ASC,score DESC,property_id':f.sort==='new'?'first_seen DESC,property_id':'score DESC,gross_yield DESC,last_seen DESC,property_id';
 const useIndex=(f.mode==='new'||f.mode==='inventory')&&f.sort==='new'&&f.area==='all'&&f.source==='all'&&f.bank==='all'&&!f.q&&!f.genre&&!f.structure;
 const from='properties'+(useIndex?' INDEXED BY idx_prop_web_first_seen':'');
 const retired=(alias:string)=>'NOT EXISTS (SELECT 1 FROM property_notion_retired_pages t WHERE t.alias_id='+alias+'.property_id AND t.alias_id<>t.target_id)';
 const priority=(alias:string)=>"CASE WHEN "+alias+".source='notion' THEN 0 ELSE 1 END";
 const better="("+priority('peer')+"<"+priority('properties')+" OR ("+priority('peer')+"="+priority('properties')+" AND (COALESCE(peer.last_seen,'')>COALESCE(properties.last_seen,'') OR (COALESCE(peer.last_seen,'')=COALESCE(properties.last_seen,'') AND peer.property_id<properties.property_id))))";
 const hardNegative=f.mode!=='research'&&!f.pending?" AND NOT ("+negativeRebuild+")":"";
 w+=hardNegative;
 const exclusion=" AND "+retired('properties')+" AND NOT EXISTS (SELECT 1 FROM property_listing_groups g WHERE g.url=properties.source_url AND g.conflict=0 AND NOT EXISTS(SELECT 1 FROM property_notion_retired_pages t WHERE t.target_id=properties.property_id) AND EXISTS (SELECT 1 FROM properties peer WHERE peer.source_url=g.url AND "+w+" AND "+retired('peer')+" AND NOT EXISTS(SELECT 1 FROM property_notion_retired_pages t WHERE t.target_id=peer.property_id) AND "+better+"))";
 w+=" AND properties.property_id NOT IN (SELECT i.property_id FROM v_property_identity i JOIN property_listing_archive a ON i.canonical_id=a.canonical_id WHERE i.property_id IS NOT NULL)";
 const hardExclude=" AND NOT EXISTS (SELECT 1 FROM property_exclusions x WHERE x.excluded=1 AND (x.source_id=properties.property_id OR x.exclusion_key=(SELECT i.canonical_id FROM v_property_identity i WHERE i.property_id=properties.property_id)))";
 const base=" FROM "+from+" WHERE "+w+exclusion+hardExclude+scoreWhere(f,effectiveScore);
 const count=f.mode==='discovery'
  ? "SELECT count(*) n FROM (SELECT 1"+base+" LIMIT "+DISCOVERY_LIMIT+")"
  : "SELECT count(*) n"+base;
 return {args:[...args,...args],count,rows:"WITH page AS (SELECT "+fields+base+" ORDER BY "+order+" LIMIT ? OFFSET ?) SELECT page.*,i.canonical_id,i.identity_state,i.ad_rows,i.ad_sources FROM page JOIN v_property_identity i ON i.property_id=page.id ORDER BY "+(f.sort==='price'?"page.price_man ASC,page.score DESC,page.id":f.sort==='new'?"page.first_seen DESC,page.id":"page.score DESC,page.gross_yield DESC,page.last_seen DESC,page.id")};
}

function pageBounds(f:Search,limit:number){
 const offset=(f.page-1)*limit;
 const size=f.mode==='discovery'?Math.min(limit,Math.max(0,DISCOVERY_LIMIT-offset)):limit;
 return [size,offset];
}
export async function liveSearch(db:D1Database,f:Search,limit=25){
 const q=liveSql(f);const run=async<T>(sql:string,a:unknown[])=>{const r=await db.prepare(sql).bind(...a).all<T>();if(!r.success)throw Error('query_failed');return r.results??[]};
 const [n,rows]=await Promise.all([run<{n:number}>(q.count,q.args),run<Record<string,unknown>>(q.rows,[...q.args,...pageBounds(f,limit)])]);
 return {total:n[0]?.n??0,rows,page:f.page,limit};
}
export async function liveSearchPage(db:D1Database,f:Search,limit=25){
 const q=liveSql(f);const r=await db.prepare(q.rows).bind(...q.args,...pageBounds(f,limit)).all<Record<string,unknown>>();
 if(!r.success)throw Error('query_failed');return r.results??[];
}
export async function sourceStats(db:D1Database){const r=await db.prepare("SELECT source,count(*) n,sum(status='active') active,sum(first_seen=date('now','+9 hours')) new_today,max(last_seen) last_seen FROM properties GROUP BY source ORDER BY n DESC").all();if(!r.success)throw Error('query_failed');return r.results??[]}
export async function liveGet(db:D1Database,id:string,source:string){
 if(!id||id.length>160)throw Error('invalid_id');
 const sql=source==='ranking'?"SELECT r.*,i.canonical_id,i.identity_state,i.matched_source_id,"+rankPrelim('r','total_score')+" AS preliminary_score,"+rankPrelim('r','score_json')+" AS preliminary_json,"+rankPrelim('r','rank')+" AS preliminary_rank FROM v_rank_active r JOIN v_property_rank_identity i ON i.list=r.list AND i.rid=r.rid WHERE COALESCE(NULLIF(r.property_id,''),r.rid)=? ORDER BY CASE WHEN r.list='reco' THEN 0 ELSE 1 END,r.pos LIMIT 1":"SELECT p.*,i.canonical_id,i.identity_state,i.retired_alias,i.ad_rows,i.ad_sources,"+preliminary('p','total_score')+" AS preliminary_score,"+preliminary('p','score_json')+" AS preliminary_json,"+preliminary('p','rank')+" AS preliminary_rank FROM properties p JOIN v_property_identity i ON i.property_id=p.property_id WHERE p.property_id=? LIMIT 1";
 const r=await db.prepare(sql).bind(id).all();if(!r.success)throw Error('query_failed');return r.results?.[0]??null;
}
export function propertyDetailRow(r:Record<string,unknown>|null,source:string){
 if(!r)return null;
 let notion:Record<string,unknown>={};try{const raw=JSON.parse(String(r.raw_json??'{}'));notion=raw.notion??{}}catch{/* no stored score */}
 const v=source==='ranking'?r.total_score:notion?.['総合点'];
 const stored=typeof v==='number'&&Number.isFinite(v)&&v>=0&&v<=100;
 const score=stored?v:typeof r.preliminary_score==='number'?r.preliminary_score:null;
 return {...r,id:r.property_id??r.rid,source:source==='ranking'?'ranking':r.source,price_text:source==='ranking'?r.price:undefined,yield_text:source==='ranking'?r.yield:undefined,built_text:source==='ranking'?r.built:undefined,score,preliminary_json:stored?null:r.preliminary_json,rank:source==='ranking'?(stored?r.rank:r.preliminary_rank??r.rank):stored?notion?.['総合ランク']:r.preliminary_rank,bank:source==='ranking'?r.bank:notion?.['融資候補銀行'],pipeline:notion?.['パイプライン段階'],sale:notion?.['販売確認'],next_action:notion?.['次の一手'],top_risk:source==='ranking'?r.top_risk:notion?.['主なリスク'],last_seen:r.last_seen??r.run_at,notion_page:r.notion_page??r.notion_url};
}
export async function identityGet(db:D1Database,canonicalId:string){
 if(!canonicalId||canonicalId.length>256)throw Error('invalid_identity');
 const r=await db.prepare("SELECT i.property_id,i.source,i.source_url,i.notion_page,i.identity_state,i.retired_alias,p.name,p.address,p.price_man,p.status,p.last_seen FROM v_property_identity i JOIN properties p ON p.property_id=i.property_id WHERE i.canonical_id=? ORDER BY i.retired_alias,p.source,p.property_id LIMIT 50").bind(canonicalId).all();if(!r.success)throw Error('query_failed');return {canonicalId,rows:r.results??[]};
}
export async function identityStats(db:D1Database){
 const r=await db.prepare("SELECT identity_state,count(*) AS n,count(DISTINCT canonical_id) AS ids FROM v_property_identity GROUP BY identity_state").all();if(!r.success)throw Error('query_failed');return r.results??[];
}
export {PREFS};
