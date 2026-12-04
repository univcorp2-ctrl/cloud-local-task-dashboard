import {authorize,jsonResponse,type AuthEnv} from '../_lib/auth';
import {cards,REPORT_KEY} from '../_lib/kanashin';
import {liveGet} from '../_lib/unified-properties';

interface Env extends AuthEnv {HIRO_DATA?:D1Database;TCC_STATE?:KVNamespace}
type Doc=Record<string,unknown>;

async function rows(db:D1Database,sql:string,a:unknown[]=[]){
 const r=await db.prepare(sql).bind(...a).all<Doc>();
 if(!r.success)throw Error('query_failed');
 return r.results??[];
}

export const onRequestGet:PagesFunction<Env>=async({request,env})=>{
 const a=await authorize(request,env);
 if(!a.ok)return jsonResponse({error:a.error},a.status);
 if(a.actor!=='owner')return jsonResponse({error:'owner_required'},403);
 if(!env.HIRO_DATA)return jsonResponse({error:'storage_unavailable'},503);
 try{
  const [offers,relays]=await Promise.all([
   rows(env.HIRO_DATA,'SELECT * FROM property_purchase_offers ORDER BY updated_at DESC,rowid DESC LIMIT 200'),
   rows(env.HIRO_DATA,'SELECT relay_id,kind,canonical_id,source_id,label,status,motozuke_json,g1_summary,reins_drive_summary,notion_board_url,updated_at FROM property_relay_queue ORDER BY updated_at DESC,rowid DESC LIMIT 200'),
  ]);
  return jsonResponse({offers,relays});
 }catch{
  return jsonResponse({error:'offers_read_failed'},503);
 }
};

export const onRequestPost:PagesFunction<Env>=async({request,env})=>{
 const a=await authorize(request,env);
 if(!a.ok)return jsonResponse({error:a.error},a.status);
 if(a.actor!=='owner')return jsonResponse({error:'owner_required'},403);
 if(request.headers.get('Origin')!==new URL(request.url).origin)return jsonResponse({error:'origin_required'},403);
 if(!env.HIRO_DATA||!request.headers.get('Content-Type')?.startsWith('application/json'))return jsonResponse({error:'invalid_request'},400);
 try{
  const raw=await request.text();
  if(raw.length>4000)return jsonResponse({error:'too_large'},413);
  const b=JSON.parse(raw) as Doc;
  const key=String(b.key??'').trim(),id=String(b.id??'').trim(),source=String(b.source??'').trim();
  const hasPrice='offerPriceMan' in b;
  const priceNum=!hasPrice||b.offerPriceMan===null||b.offerPriceMan===undefined||b.offerPriceMan===''?null:Number(b.offerPriceMan);
  const hasFinancing='financing' in b;
  const financing=hasFinancing?String(b.financing??'').trim().slice(0,80):null;
  const hasConditions='conditions' in b;
  const conditions=hasConditions?String(b.conditions??'').trim().slice(0,500):null;
  const statusReq=String(b.status??'owner_requested').trim();
  const expectedUpdatedAt=typeof b.expectedUpdatedAt==='string'?b.expectedUpdatedAt.trim():'';
  if(!key||key.length>256||!id||id.length>160||!['property','ranking','archive'].includes(source))return jsonResponse({error:'invalid_identity'},400);
  if(priceNum!==null&&(!Number.isFinite(priceNum)||priceNum<=0||priceNum>1000000))return jsonResponse({error:'invalid_price'},400);
  if(!['owner_requested','withdrawn','hold'].includes(statusReq))return jsonResponse({error:'invalid_status'},400);

  let label=String(b.label??'').trim();
  if(source==='archive'){
   if(key!==id)return jsonResponse({error:'invalid_archive_key'},400);
   const html=await env.TCC_STATE?.get(REPORT_KEY);
   const card=html?cards(html).find(c=>c.id===id):null;
   if(!card)return jsonResponse({error:'unknown_archive_card'},404);
   label=card.name;
  }else{
   const r=await liveGet(env.HIRO_DATA,id,source);
   if(!r||r.canonical_id!==key)return jsonResponse({error:'identity_changed_reload'},409);
   label=String(r.name??r.address??id);
  }

  const existing=(await rows(
   env.HIRO_DATA,
   "SELECT offer_id,status,offer_price_man,financing,conditions,updated_at FROM property_purchase_offers WHERE canonical_id=? AND status NOT IN ('withdrawn','rejected') ORDER BY updated_at DESC,rowid DESC LIMIT 1",
   [key]
  ))[0];

  const nowIso=new Date().toISOString();
  if(existing){
   const isSent=['sent','accepted'].includes(String(existing.status));
   if(isSent&&statusReq!=='withdrawn'){
    return jsonResponse({error:'offer_already_sent',offer:existing},409);
   }
   if(expectedUpdatedAt&&String(existing.updated_at??'')!==expectedUpdatedAt){
    return jsonResponse({error:'offer_conflict_reload',offer:existing},409);
   }
   const nextPrice=isSent?(existing.offer_price_man??null):(hasPrice?priceNum:(existing.offer_price_man??null));
   const nextFinancing=isSent?(existing.financing??null):(hasFinancing?(financing||null):(existing.financing??null));
   const nextConditions=isSent?(existing.conditions??null):(hasConditions?(conditions||null):(existing.conditions??null));
   const targetId=String(existing.offer_id);
   const upd=await env.HIRO_DATA.prepare(
    "UPDATE property_purchase_offers SET offer_price_man=?,financing=?,conditions=?,status=?,owner_approved_at=CASE WHEN ?='owner_requested' THEN ? ELSE owner_approved_at END,updated_at=? WHERE offer_id=? AND status=? AND COALESCE(updated_at,'')=?"
   ).bind(nextPrice,nextFinancing,nextConditions,statusReq,statusReq,nowIso,nowIso,targetId,String(existing.status),String(existing.updated_at??'')).run();
   if(!upd.success||(upd.meta&&typeof upd.meta.changes==='number'&&upd.meta.changes===0)){
    const latest=(await rows(env.HIRO_DATA,'SELECT * FROM property_purchase_offers WHERE offer_id=?',[targetId]))[0]??null;
    return jsonResponse({error:'offer_conflict_reload',offer:latest},409);
   }
   const saved=(await rows(env.HIRO_DATA,'SELECT * FROM property_purchase_offers WHERE offer_id=?',[targetId]))[0];
   if(!saved)return jsonResponse({error:'offer_readback_failed'},503);
   return jsonResponse({offer:saved},200);
  }

  const targetId='offer:'+crypto.randomUUID();
  await env.HIRO_DATA.prepare(
   "INSERT INTO property_purchase_offers(offer_id,canonical_id,source_id,source,label,offer_price_man,financing,conditions,status,owner_approved_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,CASE WHEN ?='owner_requested' THEN ? ELSE NULL END,?)"
  ).bind(targetId,key,id,source,label.slice(0,240),priceNum,financing||null,conditions||null,statusReq,statusReq,nowIso,nowIso).run();
  const saved=(await rows(env.HIRO_DATA,'SELECT * FROM property_purchase_offers WHERE offer_id=?',[targetId]))[0];
  if(!saved)return jsonResponse({error:'offer_readback_failed'},503);
  return jsonResponse({offer:saved},201);
 }catch{
  return jsonResponse({error:'offer_write_failed'},503);
 }
};
