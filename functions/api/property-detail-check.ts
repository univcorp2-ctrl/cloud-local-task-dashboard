import {authorize,jsonResponse,type AuthEnv} from '../_lib/auth';
import {cards,REPORT_KEY} from '../_lib/kanashin';
import {liveGet} from '../_lib/unified-properties';
interface Env extends AuthEnv {HIRO_DATA?:D1Database;TCC_STATE?:KVNamespace}
export const onRequestPost:PagesFunction<Env>=async({request,env})=>{
 const a=await authorize(request,env);if(!a.ok)return jsonResponse({error:a.error},a.status);
 if(a.actor!=='owner')return jsonResponse({error:'owner_required'},403);
 if(request.headers.get('Origin')!==new URL(request.url).origin)return jsonResponse({error:'origin_required'},403);
 if(!request.headers.get('Content-Type')?.startsWith('application/json'))return jsonResponse({error:'invalid_content_type'},415);
 if(!env.HIRO_DATA)return jsonResponse({error:'storage_unavailable'},503);
 try{
  const raw=await request.text();if(raw.length>2000)return jsonResponse({error:'too_large'},413);
  const b=JSON.parse(raw) as Record<string,unknown>;
  const key=b.key,id=b.id,source=b.source;
  if(typeof key!=='string'||!key||key.length>256||typeof id!=='string'||!id||id.length>160||typeof source!=='string'||!['property','ranking','archive'].includes(source))return jsonResponse({error:'invalid_identity'},400);
  if(source==='archive'){
   if(key!==id)return jsonResponse({error:'identity_changed_reload'},409);
   const html=await env.TCC_STATE?.get(REPORT_KEY);
   if(!html||!cards(html).some(c=>c.id===id))return jsonResponse({error:'unknown_archive_card'},404);
  }else{
   const row=await liveGet(env.HIRO_DATA,id,source);
   if(!row||row.canonical_id!==key)return jsonResponse({error:'identity_changed_reload'},409);
  }
  const requestId=crypto.randomUUID();
  const write=await env.HIRO_DATA.prepare("INSERT OR IGNORE INTO property_detail_requests(request_id,canonical_id,source_id,source) VALUES(?,?,?,?)").bind(requestId,key,id,source).run();
  if(!write.success)return jsonResponse({error:'queue_write_failed'},503);
  const saved=await env.HIRO_DATA.prepare("SELECT request_id,status FROM property_detail_requests WHERE canonical_id=? AND status IN ('queued','running','awaiting_reply','hold') ORDER BY created_at DESC LIMIT 1").bind(key).first<{request_id:string;status:string}>();
  if(!saved)return jsonResponse({error:'queue_readback_failed'},503);
  return jsonResponse({requestId:saved.request_id,status:saved.status,duplicate:saved.request_id!==requestId},202);
 }catch{return jsonResponse({error:'queue_unavailable'},503)}
};
