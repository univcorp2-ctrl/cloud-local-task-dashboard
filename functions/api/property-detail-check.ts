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
   if(!row||row.canonical_id!==key||row.retired_alias===1)return jsonResponse({error:'identity_changed_reload'},409);
  }
  const health=await env.HIRO_DATA.prepare("SELECT updated_at FROM property_detail_worker_health WHERE id=1 AND updated_at>=datetime('now',CASE WHEN state='running' THEN '-6 minutes' ELSE '-3 minutes' END)").all();
  // Worker availability is a display state; keep read-only requests durable across PC outages.
  const workerOnline=!!(health.success&&health.results?.length);
  const requestId=crypto.randomUUID();
  const write=await env.HIRO_DATA.prepare("INSERT OR IGNORE INTO property_detail_requests(request_id,canonical_id,source_id,source) VALUES(?,?,?,?)").bind(requestId,key,id,source).all();
  if(!write.success)return jsonResponse({error:'queue_write_failed'},503);
  const saved=await env.HIRO_DATA.prepare("SELECT request_id,status FROM property_detail_requests WHERE canonical_id=? AND status IN ('queued','running','awaiting_reply','hold') ORDER BY created_at DESC,rowid DESC LIMIT 1").bind(key).all<{request_id:string;status:string}>();
  if(!saved.success||!saved.results?.[0])return jsonResponse({error:'queue_readback_failed'},503);
  return jsonResponse({requestId:saved.results[0].request_id,status:saved.results[0].status,duplicate:saved.results[0].request_id!==requestId,workerOnline},202);
 }catch{return jsonResponse({error:'queue_unavailable'},503)}
};

export const onRequestGet:PagesFunction<Env>=async({request,env})=>{
 const a=await authorize(request,env);if(!a.ok)return jsonResponse({error:a.error},a.status);
 if(a.actor!=='owner')return jsonResponse({error:'owner_required'},403);
 if(!env.HIRO_DATA)return jsonResponse({error:'storage_unavailable'},503);
 const key=new URL(request.url).searchParams.get('key');
 if(!key||key.length>256)return jsonResponse({error:'invalid_identity'},400);
 try{
  const [r, health]=await Promise.all([
   env.HIRO_DATA.prepare("SELECT request_id,status,created_at,updated_at,lease_until,evidence_json FROM property_detail_requests WHERE canonical_id=? ORDER BY created_at DESC,rowid DESC LIMIT 1").bind(key).all<Record<string,unknown>>(),
   env.HIRO_DATA.prepare("SELECT updated_at,state,updated_at>=datetime('now',CASE WHEN state='running' THEN '-6 minutes' ELSE '-3 minutes' END) AS online FROM property_detail_worker_health WHERE id=1").first<{updated_at:string;state:string;online:number}>(),
  ]);
  if(!r.success)return jsonResponse({error:'read_failed'},503);
  const row=r.results?.[0];let evidence:unknown=null;
  if(typeof row?.evidence_json==='string')try{evidence=JSON.parse(row.evidence_json)}catch{}
  return jsonResponse({requestId:row?.request_id??null,status:row?.status??null,createdAt:row?.created_at??null,updatedAt:row?.updated_at??null,leaseUntil:row?.lease_until??null,workerOnline:health?.online===1,workerUpdatedAt:health?.updated_at??null,evidence});
 }catch{return jsonResponse({error:'queue_unavailable'},503)}
};
