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
   rows(env.HIRO_DATA,'SELECT * FROM property_purchase_offers ORDER BY updated_at DESC LIMIT 200'),
   rows(env.HIRO_DATA,'SELECT relay_id,kind,canonical_id,source_id,label,status,motozuke_json,g1_summary,reins_drive_summary,notion_board_url,updated_at FROM property_relay_queue ORDER BY updated_at DESC LIMIT 200'),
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
  const priceNum=b.offerPriceMan===null||b.offerPriceMan===undefined||b.offerPriceMan===''?null:Number(b.offerPriceMan);
  const financing=String(b.financing??'').trim().slice(0,80);
  const conditions=String(b.conditions??'').trim().slice(0,500);
  const statusReq=String(b.status??'owner_requested').trim();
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

  const offerId='offer:'+crypto.randomUUID();
  const existing=(await rows(env.HIRO_DATA,"SELECT offer_id FROM property_purchase_offers WHERE canonical_id=? AND status NOT IN ('withdrawn','rejected') ORDER BY updated_at DESC LIMIT 1",[key]))[0];
  const targetId=existing?String(existing.offer_id):offerId;

  if(existing){
   await env.HIRO_DATA.prepare(
    "UPDATE property_purchase_offers SET offer_price_man=COALESCE(?,offer_price_man),financing=CASE WHEN ?!='' THEN ? ELSE financing END,conditions=CASE WHEN ?!='' THEN ? ELSE conditions END,status=?,owner_approved_at=CASE WHEN ?='owner_requested' THEN CURRENT_TIMESTAMP ELSE owner_approved_at END,updated_at=CURRENT_TIMESTAMP WHERE offer_id=?"
   ).bind(priceNum,financing,financing,conditions,conditions,statusReq,statusReq,targetId).run();
  }else{
   await env.HIRO_DATA.prepare(
    "INSERT INTO property_purchase_offers(offer_id,canonical_id,source_id,source,label,offer_price_man,financing,conditions,status,owner_approved_at) VALUES(?,?,?,?,?,?,?,?,?,CURRENT_TIMESTAMP)"
   ).bind(targetId,key,id,source,label.slice(0,240),priceNum,financing||null,conditions||null,statusReq).run();
  }
  const saved=(await rows(env.HIRO_DATA,'SELECT * FROM property_purchase_offers WHERE offer_id=?',[targetId]))[0];
  if(!saved)return jsonResponse({error:'offer_readback_failed'},503);
  return jsonResponse({offer:saved},201);
 }catch{
  return jsonResponse({error:'offer_write_failed'},503);
 }
};
