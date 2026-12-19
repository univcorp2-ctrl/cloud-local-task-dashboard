import { authorize, jsonResponse, safeEqual, type AuthEnv } from '../_lib/auth';
import { d1Store, kcall, KTOOLS } from '../_lib/kanashin';
import {searchParams,liveSearch,liveGet,sourceStats,identityGet,identityStats} from '../_lib/unified-properties';
import {observe,observationHeads} from '../_lib/property-observation';
import {listTrackerItems,upsertTrackerItem} from '../_lib/favorite-tracker';
import { putDecisionPacket } from '../_lib/property-decision';
const UTOOLS=[
{name:'property_decision_packet_record',description:'Record one verified property-bank evidence packet as an immutable D1 observation. No purchase, message, master ranking or grip mutation. Only use a verified original incoming brokerage email for inventory; blank analysis/doc URLs until a human-usable exact HTML/original is verified. Never fill from guesswork.',inputSchema:{type:'object',properties:{eventId:{type:'string'},canonicalId:{type:'string'},lane:{type:'string',enum:['kodate','kanashin','shizuoka','jfc','yokohama','other']},label:{type:'string'},verifiedAt:{type:'string'},inventory:{type:'string',enum:['available','negotiating','ended','unknown']},inventoryAt:{type:'string'},broker:{type:'string'},replyUrl:{type:'string'},documentsUrl:{type:'string'},analysisUrl:{type:'string'},sourceUrl:{type:'string'},note:{type:'string'},blocking:{type:'string'},priceMan:{type:'number'},offerMan:{type:'number'}},required:['eventId','canonicalId','lane','label','verifiedAt','inventory'],additionalProperties:false}},
{name:'property_identity_get',description:'Read source rows for an exact canonical ID. Evidence conflicts remain separate; no fuzzy merge.',inputSchema:{type:'object',properties:{canonicalId:{type:'string'}},required:['canonicalId'],additionalProperties:false}},
{name:'property_identity_status',description:'Current identity coverage and unresolved counts. Exact ad keys are not verified physical parcels.',inputSchema:{type:'object',properties:{},additionalProperties:false}},
{name:'property_observation_heads',description:'Compact exact lookup of the current revision for up to 20 stable provider:listingID keys. Read-only; use expectedRowHash to write an evidence-backed delta with property_observe, never copy full list payloads.',inputSchema:{type:'object',properties:{recordKeys:{type:'array',minItems:1,maxItems:20,items:{type:'string',maxLength:180}}},required:['recordKeys'],additionalProperties:false}},
 {name:'property_observe',description:'Save a new evidence-backed AI observation into shared D1 properties; atomically journal operation and verify readback. Not a decision, recommendation, bank approval or overwrite of Notion/source rows. Stable recordKey provider:listingID; use same across AIs. First expectedRowHash empty, later exact row_hash. Source URL and offset-aware observation timestamp required. Numeric units: 万円, %, m2, years. Never use invented values.',inputSchema:{type:'object',properties:{operationId:{type:'string'},recordKey:{type:'string'},agent:{type:'string'},sourceUrl:{type:'string'},observedAt:{type:'string'},expectedRowHash:{type:'string'},patch:{type:'object',description:'name,address,pref,city,town,station,line,walk_min,genre,price_man,gross_yield,rent_year_man,structure,built_year,land_m2,building_m2,units,road_width_m,road_type,frontage_m,rebuild_ok,hazard,listed_date,status. Required name,address,price_man on create. Omit unknowns.'},evidenceNote:{type:'string'}},required:['operationId','recordKey','agent','sourceUrl','observedAt','expectedRowHash','patch'],additionalProperties:false}},
{name:'property_search',description:'Search shared D1 dashboard. ranked=current scored generation; new=recent ingests; inventory=all sources; review=Notion candidates. Page returns compact 25 rows max; no AI inference. Search results are NOT document-request or send proof.',inputSchema:{type:'object',properties:{mode:{type:'string',enum:['ranked','new','inventory','review']},bank:{type:'string'},area:{type:'string'},source:{type:'string'},genre:{type:'string'},structure:{type:'string'},q:{type:'string'},sort:{type:'string'},maxPrice:{type:'number',minimum:1},minYield:{type:'number',minimum:0.01},maxWalk:{type:'integer',minimum:1},rebuild:{type:'string',enum:['yes','verified','hold']},page:{type:'integer',minimum:1},limit:{type:'integer',minimum:1,maximum:25}},additionalProperties:false}},{name:'property_get',description:'Read exact source property ID or ranking ID. Do not fuzzy-merge or overwrite master.',inputSchema:{type:'object',properties:{id:{type:'string'},source:{type:'string'}},required:['id','source'],additionalProperties:false}},{name:'property_sources',description:'D1 per-source row counts, new today and last seen.',inputSchema:{type:'object',properties:{},additionalProperties:false}},{name:'property_favorites_list',description:'Read owner-selected favorites with document-request status, automated relay queue (TERASS/REINS/motozuke/G1 summary), and purchase offer status. Read-only; verify actual sends/receipts against send_log, Gmail originals, and Notion reconciliation ledger.',inputSchema:{type:'object',properties:{selectedOnly:{type:'boolean'},limit:{type:'integer',minimum:1,maximum:100}},additionalProperties:false}},{name:'property_offers_list',description:'Read owner purchase offers (property_purchase_offers) and automated relay queue (property_relay_queue). Read-only.',inputSchema:{type:'object',properties:{status:{type:'string'},limit:{type:'integer',minimum:1,maximum:100}},additionalProperties:false}},{name:'property_evidence_list',description:'Read D1 send_log records and latest property_detail_requests evidence for an exact canonicalId or sourceUrl. Separate from listing search; does not replace 5-account Gmail original verification.',inputSchema:{type:'object',properties:{canonicalId:{type:'string'},sourceUrl:{type:'string'}},additionalProperties:false}},{name:'property_tracker_list',description:'Read shared color-coded progress tracker for all favorites and offer-tracked properties (sorted by score DESC by default). Includes basic specs (area, station, walk, price, yield, built_year, structure, score), signal (green/yellow/red), grip_status, inventory_status, doc_status, offer_status, offer_price_man, seller_floor_man, rival_offers_count, deadline_at, and motozuke contact.',inputSchema:{type:'object',properties:{signal:{type:'string',enum:['green','yellow','red']},area:{type:'string'},hideEnded:{type:'boolean'},sort:{type:'string',enum:['score','deadline','price','yield','updated']},limit:{type:'integer',minimum:1,maximum:200}},additionalProperties:false}},{name:'property_tracker_update',description:'Upsert/update shared progress tracker fields (signal, grip_status, inventory_status, doc_status, offer_status, offer_price_man, seller_floor_man, price_negotiation_note, rival_offers_count, rival_offers_note, deadline_at, deadline_note, last_mail_summary, updated_by) in D1 so all AIs (Muse, Dots, ChatGPT, Claude, Codex, Antigravity) and the owner dashboard share one live progress table.',inputSchema:{type:'object',properties:{canonicalId:{type:'string'},label:{type:'string'},sourceId:{type:'string'},signal:{type:'string',enum:['auto','green','yellow','red']},gripStatus:{type:'string',enum:['gripped','checking','ungripped','closed','unverified']},inventoryStatus:{type:'string',enum:['available','negotiating','under_offer','ended','unknown']},docStatus:{type:'string',enum:['not_sent','email_sent','form_sent','received','hold','pending']},offerStatus:{type:'string',enum:['none','owner_requested','sent','negotiating','accepted','rejected','withdrawn']},offerPriceMan:{type:['number','null']},sellerFloorMan:{type:['number','null']},priceNegotiationNote:{type:'string'},rivalOffersCount:{type:['integer','null']},rivalOffersNote:{type:'string'},deadlineAt:{type:'string'},deadlineNote:{type:'string'},lastMailSummary:{type:'string'},lastMailAt:{type:'string'},updatedBy:{type:'string'}},required:['canonicalId'],additionalProperties:false}}];
interface Env extends AuthEnv { TCC_STATE?: KVNamespace; HIRO_DATA?: D1Database; KANASHIN_MCP_TOKEN?: string }
async function allowed(request:Request,env:Env){
 const bearer=request.headers.get('Authorization')??'';
 const scoped=env.KANASHIN_MCP_TOKEN?.trim()??'';
 if(scoped.length>=32&&bearer.startsWith('Bearer ')&&safeEqual(bearer.slice(7),scoped))return true;
 const auth=await authorize(request,env);return auth.ok&&auth.actor==='owner';
}
const rpc=(id:unknown,result:unknown)=>jsonResponse({jsonrpc:'2.0',id,result});
const error=(id:unknown,code:number,message:string,status=200)=>jsonResponse({jsonrpc:'2.0',id,error:{code,message}},status);
export const onRequestGet:PagesFunction<Env>=async({request,env})=>!(await allowed(request,env))?error(null,-32001,'authentication_required',401):new Response(null,{status:405,headers:{Allow:'POST'}});
export const onRequestPost:PagesFunction<Env>=async({request,env})=>{
 const origin=request.headers.get('Origin');
 if(origin&&origin!==new URL(request.url).origin)return error(null,-32001,'origin_not_allowed',403);
 if(!(await allowed(request,env)))return error(null,-32001,'authentication_required',401);
 if(!env.TCC_STATE||!env.HIRO_DATA)return error(null,-32000,'storage_unavailable',503);
 if(!request.headers.get('Content-Type')?.startsWith('application/json'))return error(null,-32600,'json_required',415);
 const raw=await request.text();if(raw.length>16000)return error(null,-32600,'request_too_large',413);
 let req:Record<string,unknown>;try{req=JSON.parse(raw)}catch{return error(null,-32700,'parse_error',400)}
 if(!req||typeof req!=='object'||Array.isArray(req)||req.jsonrpc!=='2.0'||typeof req.method!=='string')return error(null,-32600,'invalid_request',400);
 const id=req.id??null;const params=(req.params??{}) as Record<string,unknown>;
 if(req.method==='initialize')return rpc(id,{protocolVersion:params.protocolVersion==='2025-03-26'?'2025-03-26':'2025-06-18',capabilities:{tools:{listChanged:false}},serverInfo:{name:'kanashin-property-editor',version:'1.2.0'},instructions:'Use property_search/get, canonical_id and property_identity_get. property_observe saves evidence-backed source observations into shared D1; Notion decisions and canonical ranking remain protected. Use expectedRowHash and operationId; UI is bounded. Do not send to banks.'});
 if(req.method.startsWith('notifications/'))return new Response(null,{status:202});
 if(req.method==='ping')return rpc(id,{});
 if(req.method==='tools/list')return rpc(id,{tools:[...KTOOLS,...UTOOLS]});
 if(req.method==='resources/list')return rpc(id,{resources:[]});
 if(req.method==='prompts/list')return rpc(id,{prompts:[]});
 if(req.method!=='tools/call')return error(id,-32601,'method_not_found');
 if(typeof params.name!=='string'||![...KTOOLS,...UTOOLS].some(t=>t.name===params.name))return error(id,-32602,'unknown_tool');
 try{
  const args=params.arguments??{};if(!args||typeof args!=='object'||Array.isArray(args))throw Error('invalid_arguments');
  const a=args as Record<string,unknown>;
  let result:unknown;
  if(params.name==='property_decision_packet_record')result=await putDecisionPacket(env.HIRO_DATA,a);
  else if(params.name==='property_observe')result=await observe(env.HIRO_DATA,a);
   else if(params.name==='property_observation_heads')result=await observationHeads(env.HIRO_DATA,a);
  else if(params.name==='property_identity_get')result=await identityGet(env.HIRO_DATA,String(a.canonicalId??''));
  else if(params.name==='property_identity_status')result=await identityStats(env.HIRO_DATA);
  else if(params.name==='property_sources')result=await sourceStats(env.HIRO_DATA);
  else if(params.name==='property_get')result=await liveGet(env.HIRO_DATA,String(a.id??''),String(a.source??''));
  else if(params.name==='property_search'){
    const u=new URL('https://local.invalid/');for(const k of ['mode','bank','area','source','genre','structure','q','sort','maxPrice','minYield','maxWalk','rebuild','page'])if(a[k]!=null)u.searchParams.set(k,String(a[k]));
    const f=searchParams(u.href);if(f.mode==='archive')throw Error('invalid_mode');
    const limit=Math.max(1,Math.min(25,Math.trunc(Number(a.limit??10))||10));
    const d=await liveSearch(env.HIRO_DATA,f,limit);
    result={...d,rows:d.rows.map(({raw_json:_raw,...r})=>r)};
  }else if(params.name==='property_favorites_list'){
    const limit=Math.max(1,Math.min(100,Math.trunc(Number(a.limit??50))||50));
    const where=a.selectedOnly===false?'':'WHERE f.selected=1 ';
    const r=await env.HIRO_DATA.prepare(
     `SELECT f.favorite_key,f.source_id,f.source,f.label,f.selected,f.updated_at,
             d.status AS document_request_status,d.note AS document_request_note,
             q.status AS relay_status,q.motozuke_json,q.g1_summary,q.reins_drive_summary,q.notion_board_url,
             o.status AS offer_status,o.offer_price_man,o.financing,o.relay_note AS offer_note
      FROM property_favorites f
      LEFT JOIN property_favorite_document_requests d ON d.favorite_key=f.favorite_key
      LEFT JOIN property_relay_queue q ON q.rowid=(SELECT q2.rowid FROM property_relay_queue q2 WHERE q2.canonical_id=f.favorite_key AND q2.kind='favorite_doc_request' ORDER BY q2.updated_at DESC,q2.rowid DESC LIMIT 1)
      LEFT JOIN property_purchase_offers o ON o.rowid=(SELECT o2.rowid FROM property_purchase_offers o2 WHERE o2.canonical_id=f.favorite_key ORDER BY o2.updated_at DESC,o2.rowid DESC LIMIT 1)
      ${where}ORDER BY f.selected DESC,f.updated_at DESC LIMIT ?`
    ).bind(limit).all();
    if(!r.success)throw Error('query_failed');
    result={rows:r.results??[],note:'Read-only D1 state; verify actual send/receipt against send_log, Gmail originals, and Notion ledger.'};
  }else if(params.name==='property_offers_list'){
    const limit=Math.max(1,Math.min(100,Math.trunc(Number(a.limit??50))||50));
    const st=typeof a.status==='string'&&a.status.trim()?a.status.trim():'';
    const [offers,relays]=await Promise.all([
     st
      ? env.HIRO_DATA.prepare('SELECT * FROM property_purchase_offers WHERE status=? ORDER BY updated_at DESC LIMIT ?').bind(st,limit).all()
      : env.HIRO_DATA.prepare('SELECT * FROM property_purchase_offers ORDER BY updated_at DESC LIMIT ?').bind(limit).all(),
     env.HIRO_DATA.prepare('SELECT relay_id,kind,canonical_id,source_id,label,status,motozuke_json,g1_summary,reins_drive_summary,notion_board_url,updated_at FROM property_relay_queue ORDER BY updated_at DESC LIMIT ?').bind(limit).all(),
    ]);
    if(!offers.success||!relays.success)throw Error('query_failed');
    result={offers:offers.results??[],relays:relays.results??[]};
  }else if(params.name==='property_evidence_list'){
    const cid=String(a.canonicalId??'').trim(),url=String(a.sourceUrl??'').trim();
    if(!cid&&!url)throw Error('canonical_or_url_required');
    const urls:string[]=url?[url]:[];
    if(cid){
     const idRows=await identityGet(env.HIRO_DATA,cid);
     for(const row of (idRows.rows??[]) as Record<string,unknown>[])if(typeof row.source_url==='string'&&row.source_url)urls.push(row.source_url);
    }
    const uniq=[...new Set(urls)].slice(0,40);
    const [logs,detail]=await Promise.all([
     uniq.length
      ? env.HIRO_DATA.prepare('SELECT record_id,source,source_id,source_url,channel,direction,result,COALESCE(event_at,sent_at,updated_at) AS at,counterpart,evidence_kind,thread_ref,notion_page,next_follow FROM send_log WHERE source_url IN ('+uniq.map(()=>'?').join(',')+') ORDER BY COALESCE(event_at,sent_at,updated_at) DESC LIMIT 50').bind(...uniq).all()
      : Promise.resolve({success:true,results:[]}),
     cid
      ? env.HIRO_DATA.prepare('SELECT request_id,status,created_at,updated_at,evidence_json FROM property_detail_requests WHERE canonical_id=? ORDER BY created_at DESC LIMIT 5').bind(cid).all()
      : Promise.resolve({success:true,results:[]}),
    ]);
    if(!logs.success||!detail.success)throw Error('query_failed');
    result={matchedUrls:uniq,sendLog:logs.results??[],detailRequests:detail.results??[],note:'D1 send_log & detail requests only; always verify 5-account Gmail originals before sending.'};
  }else if(params.name==='property_tracker_list'){
    const items=await listTrackerItems(env.HIRO_DATA,{
     signal:typeof a.signal==='string'?a.signal:'',
     area:typeof a.area==='string'?a.area:'all',
     hideEnded:a.hideEnded===true,
     sort:typeof a.sort==='string'?a.sort:'score',
     limit:typeof a.limit==='number'?a.limit:150,
    });
    result={count:items.length,items};
  }else if(params.name==='property_tracker_update'){
    const saved=await upsertTrackerItem(env.HIRO_DATA,a,typeof a.updatedBy==='string'&&a.updatedBy.trim()?a.updatedBy.trim():'mcp_ai');
    result={item:saved};
  }else result=await kcall(env.TCC_STATE,d1Store(env.HIRO_DATA),params.name,a);
  return rpc(id,{content:[{type:'text',text:JSON.stringify(result)}]});
 }catch(e){const msg=e instanceof Error&&/^[a-z0-9_]+$/.test(e.message)?e.message:'operation_failed';return rpc(id,{content:[{type:'text',text:JSON.stringify({error:msg})}],isError:true})}
};
