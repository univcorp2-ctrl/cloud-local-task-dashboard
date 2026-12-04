import {authorize,jsonResponse,type AuthEnv} from '../_lib/auth';
import {cards,REPORT_KEY} from '../_lib/kanashin';
import {liveGet,propertyDetailRow} from '../_lib/unified-properties';
import {writeWorkbook,type Sheet} from '../_lib/property-xlsx';
interface Env extends AuthEnv {HIRO_DATA?:D1Database;TCC_STATE?:KVNamespace}
type Doc=Record<string,unknown>;
const fields=['property_id','source','name','address','genre','station','line','walk_min','price_man','gross_yield','rent_year_man','built_year','structure','land_m2','building_m2','road_width_m','road_type','frontage_m','rebuild_ok','hazard','status','last_seen','source_url','notion_page'];
const headers=['物件ID','情報源','物件名','所在地','種別','駅','路線','徒歩分','価格万円','表面利回り%（登録値）','年家賃万円（登録値）','築年','構造','土地㎡','建物㎡','道路幅m','道路種別','接面m','再建築（登録値・未検証含む）','ハザード','DB状態','最終観測','元広告URL','Notion URL','保存点数','18%必要月額家賃（円）','お気に入り','資料請求状態','18%指値参考（万円・未送信）','賃料根拠・条件','過去指値（万円）','過去指値履歴','注記'];
const cell=(v:unknown):string|number|null=>v==null?null:typeof v==='number'?v:typeof v==='string'?v:JSON.stringify(v);
const offer18=(r:Doc):Doc=>{try{return JSON.parse(String(r.raw_json??'{}')).offer18??{}}catch{return {}}};
const data=(r:Doc,fav:unknown=null,note:unknown=null)=>[...fields.map(k=>cell(r[k])),cell(r.score),typeof r.price_man==='number'?r.price_man*150:null,cell(fav),cell(r.document_request_status),cell(r.target18??offer18(r).target_man),cell(r.note18??offer18(r).note),cell(r.offer_price_man),cell(r.offer_note),cell(note)];
async function rows(db:D1Database,sql:string,args:unknown[]=[]){const r=await db.prepare(sql).bind(...args).all<Doc>();if(!r.success)throw Error('query_failed');return r.results??[]}
export const onRequestGet:PagesFunction<Env>=async({request,env})=>{
 const a=await authorize(request,env);if(!a.ok)return jsonResponse({error:a.error},a.status);if(a.actor!=='owner')return jsonResponse({error:'owner_required'},403);
 const db=env.HIRO_DATA;if(!db)return jsonResponse({error:'storage_unavailable'},503);
 const scope=new URL(request.url).searchParams.get('scope')??'all';if(!['all','favorites','other'].includes(scope))return jsonResponse({error:'invalid_scope'},400);
 try{
 const favs=await rows(db,'SELECT f.*,d.status AS document_request_status,d.note AS document_request_note FROM property_favorites f LEFT JOIN property_favorite_document_requests d ON d.favorite_key=f.favorite_key WHERE f.selected=1 ORDER BY f.updated_at DESC,f.favorite_key');
 const keys=new Set(favs.map(x=>String(x.favorite_key))),ids=new Set(favs.map(x=>String(x.source_id)));
 const favorites:Sheet={name:'お気に入り',headers,rows:async function*(){let archive:ReturnType<typeof cards>|undefined;for(const f of favs){let r:Doc={property_id:f.source_id,source:f.source,name:f.label};let note='';if(f.source==='archive'){if(!archive){const html=await env.TCC_STATE?.get(REPORT_KEY);archive=html?cards(html):[]}const c=archive.find(x=>x.id===f.source_id);if(c){r={...r,name:c.name,hazard:c.hazard};note=JSON.stringify({lead:c.lead,metrics:c.metrics,tier:c.tier})}else note='保存原本未取得'}else{const d=propertyDetailRow(await liveGet(db,String(f.source_id),String(f.source)),String(f.source));if(d)r={...r,...d,property_id:d.id??f.source_id};else note='原本未取得'}r.document_request_status=f.document_request_status;yield data(r,'yes',note||f.document_request_note)}}};
 const properties:Sheet={name:scope==='other'?'お気に入り以外':'全登録行',headers,rows:async function*(){let cursor='';for(;;){const batch=await rows(db,"SELECT "+fields.map(k=>'p.'+k).join(',')+",json_extract(CASE WHEN json_valid(p.raw_json) THEN p.raw_json ELSE '{}' END,'$.notion.\"総合点\"') AS score,p.offer_price_man,p.offer_note,json_extract(CASE WHEN json_valid(p.raw_json) THEN p.raw_json ELSE '{}' END,'$.offer18.target_man') AS target18,json_extract(CASE WHEN json_valid(p.raw_json) THEN p.raw_json ELSE '{}' END,'$.offer18.note') AS note18 FROM properties p WHERE p.property_id>? ORDER BY p.property_id LIMIT 1000",[cursor]);if(!batch.length)break;for(const r of batch){const hit=ids.has(String(r.property_id))||keys.has('row:'+r.property_id)||keys.has('ad:'+r.source_url);if(scope==='other'&&hit)continue;yield data(r,hit?'yes':'no','媒体別登録行・販売/適法性は別確認')}cursor=String(batch[batch.length-1].property_id);if(batch.length<1000)break}}};
 const sheets=scope==='favorites'?[favorites]:scope==='all'?[properties,favorites]:[properties];
 // Streaming ZIP avoids retaining the entire database export in Worker memory.
 const stream=new ReadableStream<Uint8Array>({start(controller){void writeWorkbook(sheets,b=>controller.enqueue(b)).then(()=>controller.close(),e=>controller.error(e))}});
 return new Response(stream,{headers:{'Content-Type':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','Content-Disposition':'attachment; filename="properties-'+scope+'-'+new Date().toISOString().slice(0,10)+'.xlsx"','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','X-Robots-Tag':'noindex, nofollow, noarchive'}});
 }catch{return jsonResponse({error:'export_failed'},503)}
};

