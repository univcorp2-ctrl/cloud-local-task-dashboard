import {authorize,jsonResponse,type AuthEnv} from '../_lib/auth';
import {cards,REPORT_KEY} from '../_lib/kanashin';
import {areaOf,matchesArea} from '../_lib/property-filters';
import {liveGet,matchesGenre,propertyDetailRow} from '../_lib/unified-properties';
import {writeWorkbook,type Sheet} from '../_lib/property-xlsx';
interface Env extends AuthEnv {HIRO_DATA?:D1Database;TCC_STATE?:KVNamespace}
type Doc=Record<string,unknown>;
const fields=['property_id','source','name','address','genre','station','line','walk_min','price_man','gross_yield','rent_year_man','built_year','structure','land_m2','building_m2','road_width_m','road_type','frontage_m','rebuild_ok','hazard','status','last_seen','source_url','notion_page'];
const headers=['物件ID','情報源','物件名','所在地','種別','駅','路線','徒歩分','価格万円','表面利回り%（登録値）','年家賃万円（登録値）','築年','構造','土地㎡','建物㎡','道路幅m','道路種別','接面m','再建築（登録値・未検証含む）','ハザード','DB状態','最終観測','元広告URL','Notion URL','保存点数','18%必要月額家賃（円）','お気に入り','資料請求状態','元付会社名','取引態様','元付担当者','元付電話番号','元付メール','元付FAX','販売図面','買付状況','買付希望額（万円）','リレー状態','連絡ボードURL','18%指値参考（万円・未送信）','賃料根拠・条件','過去指値（万円）','過去指値履歴','注記'];
const contactHeaders=['区分','物件ID','情報源','物件名','所在地','種別','価格万円','元付会社名','取引態様','元付担当者','元付電話番号','元付メール','元付FAX','販売図面','資料請求状態','買付状況','買付希望額（万円）','リレー状態','元広告URL','連絡ボードURL','注記'];
const cell=(v:unknown):string|number|null=>v==null?null:typeof v==='number'?v:typeof v==='string'?v:JSON.stringify(v);
const parseJson=(v:unknown):Doc=>{
 if(v&&typeof v==='object'&&!Array.isArray(v))return v as Doc;
 if(typeof v==='string'&&v.trim()){try{const o=JSON.parse(v);return o&&typeof o==='object'&&!Array.isArray(o)?o as Doc:{}}catch{return {}}}
 return {};
};
const str=(v:unknown)=>v==null?'':String(v).trim();
const normCo=(s:string)=>s.replace(/株式会社|有限会社|合同会社|\(株\)|（株）|\(有\)|（有）|\(同\)|（同）|\s|　/g,'').toLowerCase();
type Motozuke={company:string;transaction:string;person:string;phone:string;email:string;fax:string;drawing:string};
function extractMotozuke(r:Doc,relayM?:Doc,crmMap?:Map<string,Doc>):Motozuke{
 const raw=parseJson(r.raw_json),notion=parseJson(raw.notion);
 const company=str(relayM?.company)||str(raw['掲載会社商号'])||str(raw['sender.companyName'])||str(raw.company_name)||str(notion['元付会社'])||str(notion['仲介会社'])||str(notion['会社名'])||str(r.co_name);
 const crm=company&&crmMap?crmMap.get(normCo(company)):undefined;
 const transaction=str(relayM?.transaction)||str(raw['取引態様'])||str(raw.transactionCondition)||str(r.co_tx);
 const person=str(relayM?.person)||str(raw['元付担当者'])||str(raw.company_propertyContactName)||str(notion['担当者'])||str(crm?.contact_person)||str(r.co_person);
 const phone=str(relayM?.phone)||str(raw['元付電話'])||str(raw['sender.companyTel'])||str(raw['sender.tel'])||str(raw.company_propertyContactPhone)||str(raw.company_contactPhone)||str(raw.company_mainPhone)||str(notion['電話番号'])||str(notion['元付電話'])||str(crm?.contact_phone)||str(r.co_phone);
 const email=str(relayM?.email)||str(raw['元付メール'])||str(raw['sender.email'])||str(raw.company_propertyContactEmail)||str(raw.company_contactEmail)||str(raw.company_mainEmail)||str(notion['メールアドレス'])||str(crm?.contact_email)||str(r.co_email);
 const fax=str(relayM?.fax)||str(raw['元付FAX'])||str(raw.company_contactFax)||str(r.co_fax);
 const drawing=str(relayM?.drawing_url)||str(relayM?.has_drawing)||str(raw['販売図面PDFURL'])||str(raw['販売図面有無'])||str(raw['販売図面'])||(raw.hasDrawing===true?'あり':'')||str(r.co_drawing);
 return {company,transaction,person,phone,email,fax,drawing};
}
const offer18=(r:Doc):Doc=>{const o=parseJson(r.raw_json).offer18;return o&&typeof o==='object'?o as Doc:{}};
const data=(r:Doc,fav:unknown=null,note:unknown=null,m?:Motozuke,offer?:Doc,relay?:Doc)=>{
 const mz=m??extractMotozuke(r);
 return [
  ...fields.map(k=>cell(r[k])),
  cell(r.score),
  typeof r.price_man==='number'?r.price_man*150:null,
  cell(fav),
  cell(r.document_request_status),
  cell(mz.company||null),
  cell(mz.transaction||null),
  cell(mz.person||null),
  cell(mz.phone||null),
  cell(mz.email||null),
  cell(mz.fax||null),
  cell(mz.drawing||null),
  cell(offer?.status??null),
  cell(offer?.offer_price_man??null),
  cell(relay?.status??null),
  cell(offer?.notion_board_url??relay?.notion_board_url??null),
  cell(r.target18??offer18(r).target_man),
  cell(r.note18??offer18(r).note),
  cell(r.offer_price_man),
  cell(r.offer_note),
  cell(note),
 ];
};
async function rows(db:D1Database,sql:string,args:unknown[]=[]){const r=await db.prepare(sql).bind(...args).all<Doc>();if(!r.success)throw Error('query_failed');return r.results??[]}
export const onRequestGet:PagesFunction<Env>=async({request,env})=>{
 const a=await authorize(request,env);if(!a.ok)return jsonResponse({error:a.error},a.status);if(a.actor!=='owner')return jsonResponse({error:'owner_required'},403);
 const db=env.HIRO_DATA;if(!db)return jsonResponse({error:'storage_unavailable'},503);
 const u=new URL(request.url),scope=u.searchParams.get('scope')??'all';
 if(!['all','favorites','other','contacts'].includes(scope))return jsonResponse({error:'invalid_scope'},400);
 const fGenre=(u.searchParams.get('genre')??'').trim(),fArea=(u.searchParams.get('area')??'all').trim(),fMaxPrice=Number(u.searchParams.get('maxPrice')??'');
 try{
 const [favs,relays,offers,crmRows]=await Promise.all([
  rows(db,'SELECT f.*,d.status AS document_request_status,d.note AS document_request_note FROM property_favorites f LEFT JOIN property_favorite_document_requests d ON d.favorite_key=f.favorite_key WHERE f.selected=1 ORDER BY f.updated_at DESC,f.favorite_key'),
  rows(db,'SELECT canonical_id,source_id,kind,status,motozuke_json,notion_board_url FROM property_relay_queue ORDER BY updated_at DESC,rowid DESC LIMIT 500'),
  rows(db,'SELECT canonical_id,source_id,status,offer_price_man,financing,conditions,broker_company,broker_contact,notion_board_url,relay_note FROM property_purchase_offers ORDER BY updated_at DESC,rowid DESC LIMIT 500'),
  rows(db,"SELECT norm_name,contact_phone,contact_email,contact_person FROM supply_companies WHERE COALESCE(contact_phone,'')!='' OR COALESCE(contact_email,'')!='' LIMIT 2000"),
 ]);
 const relayByKey=new Map<string,Doc>(),offerByKey=new Map<string,Doc>(),crmMap=new Map<string,Doc>();
 for(const x of relays){const k=String(x.canonical_id??'');if(k&&!relayByKey.has(k))relayByKey.set(k,x);const s=String(x.source_id??'');if(s&&!relayByKey.has(s))relayByKey.set(s,x)}
 for(const x of offers){const k=String(x.canonical_id??'');if(k&&!offerByKey.has(k))offerByKey.set(k,x);const s=String(x.source_id??'');if(s&&!offerByKey.has(s))offerByKey.set(s,x)}
 for(const x of crmRows){const k=String(x.norm_name??'');if(k&&!crmMap.has(k))crmMap.set(k,x)}
 const keys=new Set(favs.map(x=>String(x.favorite_key))),ids=new Set(favs.map(x=>String(x.source_id)));
 const favLookup=(r:Doc)=>relayByKey.get('ad:'+r.source_url)??relayByKey.get('row:'+r.property_id)??relayByKey.get(String(r.property_id));
 const offLookup=(r:Doc)=>offerByKey.get('ad:'+r.source_url)??offerByKey.get('row:'+r.property_id)??offerByKey.get(String(r.property_id));

 const jx=(path:string)=>"json_extract(CASE WHEN json_valid(p.raw_json) THEN p.raw_json ELSE '{}' END,'"+path+"')";
 const jxs=(path:string)=>"NULLIF(trim(CAST("+jx(path)+" AS TEXT)),'')";
 const propSql="SELECT "+fields.map(k=>'p.'+k).join(',')+","+jx('$.notion."総合点"')+" AS score,p.offer_price_man,p.offer_note,"+jx('$.offer18.target_man')+" AS target18,"+jx('$.offer18.note')+" AS note18,"+
  "COALESCE("+jxs('$."掲載会社商号"')+","+jxs('$."sender.companyName"')+","+jxs('$.company_name')+","+jxs('$.notion."元付会社"')+","+jxs('$.notion."仲介会社"')+","+jxs('$.notion."会社名"')+") AS co_name,"+
  "COALESCE("+jxs('$."取引態様"')+","+jxs('$.transactionCondition')+") AS co_tx,"+
  "COALESCE("+jxs('$."元付担当者"')+","+jxs('$.company_propertyContactName')+","+jxs('$.notion."担当者"')+") AS co_person,"+
  "COALESCE("+jxs('$."元付電話"')+","+jxs('$."sender.companyTel"')+","+jxs('$."sender.tel"')+","+jxs('$.company_propertyContactPhone')+","+jxs('$.company_contactPhone')+","+jxs('$.company_mainPhone')+","+jxs('$.notion."電話番号"')+","+jxs('$.notion."元付電話"')+") AS co_phone,"+
  "COALESCE("+jxs('$."元付メール"')+","+jxs('$."sender.email"')+","+jxs('$.company_propertyContactEmail')+","+jxs('$.company_contactEmail')+","+jxs('$.company_mainEmail')+","+jxs('$.notion."メールアドレス"')+") AS co_email,"+
  "COALESCE("+jxs('$."元付FAX"')+","+jxs('$.company_contactFax')+") AS co_fax,"+
  "COALESCE("+jxs('$."販売図面PDFURL"')+","+jxs('$."販売図面有無"')+","+jxs('$."販売図面"')+") AS co_drawing "+
  "FROM properties p WHERE p.property_id>? ORDER BY p.property_id LIMIT 1000";

 const matchesFilters=(r:Doc)=>{
  if(fGenre&&!matchesGenre(fGenre,str(r.genre),str(r.name)))return false;
  if(fArea&&fArea!=='all'&&!matchesArea(fArea,areaOf(str(r.address)||str(r.name))))return false;
  if(Number.isFinite(fMaxPrice)&&fMaxPrice>0&&!(typeof r.price_man==='number'&&r.price_man>0&&r.price_man<=fMaxPrice))return false;
  return true;
 };

 const favorites:Sheet={name:'お気に入り',headers,rows:async function*(){let archive:ReturnType<typeof cards>|undefined;for(const f of favs){let r:Doc={property_id:f.source_id,source:f.source,name:f.label};let note='';if(f.source==='archive'){if(!archive){const html=await env.TCC_STATE?.get(REPORT_KEY);archive=html?cards(html):[]}const c=archive.find(x=>x.id===f.source_id);if(c){r={...r,name:c.name,hazard:c.hazard};note=JSON.stringify({lead:c.lead,metrics:c.metrics,tier:c.tier})}else note='保存原本未取得'}else{const d=propertyDetailRow(await liveGet(db,String(f.source_id),String(f.source)),String(f.source));if(d)r={...r,...d,property_id:d.id??f.source_id};else note='原本未取得'}r.document_request_status=f.document_request_status;const rel=relayByKey.get(String(f.favorite_key))??relayByKey.get(String(f.source_id));const off=offerByKey.get(String(f.favorite_key))??offerByKey.get(String(f.source_id));const mz=extractMotozuke(r,rel?parseJson(rel.motozuke_json):undefined,crmMap);yield data(r,'yes',note||f.document_request_note,mz,off,rel)}}};

 const properties:Sheet={name:scope==='other'?'お気に入り以外':'全登録行',headers,rows:async function*(){let cursor='';for(;;){const batch=await rows(db,propSql,[cursor]);if(!batch.length)break;for(const r of batch){const hit=ids.has(String(r.property_id))||keys.has('row:'+r.property_id)||keys.has('ad:'+r.source_url);if(scope==='other'&&hit)continue;const rel=favLookup(r),off=offLookup(r),mz=extractMotozuke(r,rel?parseJson(rel.motozuke_json):undefined,crmMap);yield data(r,hit?'yes':'no','媒体別登録行・販売/適法性は別確認',mz,off,rel)}cursor=String(batch[batch.length-1].property_id);if(batch.length<1000)break}}};

 const favContacts:Sheet={name:'お気に入り元付連絡先',headers:contactHeaders,rows:async function*(){for(const f of favs){const d=f.source==='archive'?null:propertyDetailRow(await liveGet(db,String(f.source_id),String(f.source)),String(f.source));const r:Doc=d?{...d,property_id:d.id??f.source_id}:{property_id:f.source_id,source:f.source,name:f.label};const rel=relayByKey.get(String(f.favorite_key))??relayByKey.get(String(f.source_id));const off=offerByKey.get(String(f.favorite_key))??offerByKey.get(String(f.source_id));const mz=extractMotozuke(r,rel?parseJson(rel.motozuke_json):undefined,crmMap);yield ['お気に入り',cell(r.property_id),cell(r.source),cell(r.name??f.label),cell(r.address),cell(r.genre),cell(r.price_man),cell(mz.company||null),cell(mz.transaction||null),cell(mz.person||null),cell(mz.phone||null),cell(mz.email||null),cell(mz.fax||null),cell(mz.drawing||null),cell(f.document_request_status),cell(off?.status??null),cell(off?.offer_price_man??null),cell(rel?.status??null),cell(r.source_url),cell(off?.notion_board_url??rel?.notion_board_url??null),cell(f.document_request_note)]}}};

 const stockContacts:Sheet={name:'在庫元付連絡先',headers:contactHeaders,rows:async function*(){let cursor='';for(;;){const batch=await rows(db,propSql,[cursor]);if(!batch.length)break;for(const r of batch){if(r.status!=='active'||!matchesFilters(r))continue;const rel=favLookup(r),off=offLookup(r),mz=extractMotozuke(r,rel?parseJson(rel.motozuke_json):undefined,crmMap);if(!mz.company&&!mz.phone&&!mz.email)continue;const hit=ids.has(String(r.property_id))||keys.has('row:'+r.property_id)||keys.has('ad:'+r.source_url);yield [hit?'お気に入り':'在庫',cell(r.property_id),cell(r.source),cell(r.name),cell(r.address),cell(r.genre),cell(r.price_man),cell(mz.company||null),cell(mz.transaction||null),cell(mz.person||null),cell(mz.phone||null),cell(mz.email||null),cell(mz.fax||null),cell(mz.drawing||null),null,cell(off?.status??null),cell(off?.offer_price_man??null),cell(rel?.status??null),cell(r.source_url),cell(off?.notion_board_url??rel?.notion_board_url??null),null]}cursor=String(batch[batch.length-1].property_id);if(batch.length<1000)break}}};

 const sheets=scope==='contacts'?[favContacts,stockContacts]:scope==='favorites'?[favorites,favContacts]:scope==='all'?[properties,favorites,favContacts]:[properties];
 // Streaming ZIP avoids retaining the entire database export in Worker memory.
 const stream=new ReadableStream<Uint8Array>({start(controller){void writeWorkbook(sheets,b=>controller.enqueue(b)).then(()=>controller.close(),e=>controller.error(e))}});
 return new Response(stream,{headers:{'Content-Type':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','Content-Disposition':'attachment; filename="properties-'+scope+'-'+new Date().toISOString().slice(0,10)+'.xlsx"','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','X-Robots-Tag':'noindex, nofollow, noarchive'}});
 }catch{return jsonResponse({error:'export_failed'},503)}
};
