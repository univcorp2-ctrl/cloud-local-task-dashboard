import {authorize,jsonResponse,type AuthEnv} from '../_lib/auth';
import {cards,REPORT_KEY} from '../_lib/kanashin';
import {liveGet} from '../_lib/unified-properties';
interface Env extends AuthEnv {HIRO_DATA?:D1Database;TCC_STATE?:KVNamespace}
type Identity={key:string;id:string;source:string};
type Job={job_id:string;canonical_id:string;source_id:string;source:string;status:string;requested_at:string;updated_at:string;claimed_by?:string;result_json?:string};
const columns='job_id,canonical_id,source_id,source,status,requested_at,updated_at,claimed_by,result_json';
const active="('queued','running','waiting_reply','blocked','failed')";
export function parseIdentity(b:Record<string,unknown>):Identity|null{
 const {key,id,source}=b;
 if(typeof key!=='string'||!key||key.length>256||typeof id!=='string'||!id||id.length>160||typeof source!=='string'||!['property','ranking','archive'].includes(source))return null;
 return {key,id,source};
}
async function validate(env:Env,i:Identity):Promise<boolean>{
 if(i.source==='archive'){
  if(i.key!==i.id)return false;
  const html=await env.TCC_STATE?.get(REPORT_KEY);
  return !!html&&cards(html).some(c=>c.id===i.id);
 }
 const r=await liveGet(env.HIRO_DATA!,i.id,i.source);
 return !!r&&r.canonical_id===i.key;
}
async function recent(db:D1Database,key:string,onlyActive=false){
 const sql='SELECT '+columns+' FROM property_detail_review_jobs WHERE canonical_id=?'+(onlyActive?' AND status IN '+active:'')+' ORDER BY requested_at DESC, rowid DESC LIMIT 1';
 return db.prepare(sql).bind(key).first<Job>();
}
export const onRequestGet:PagesFunction<Env>=async({request,env})=>{
 const a=await authorize(request,env);if(!a.ok)return jsonResponse({error:a.error},a.status);if(a.actor!=='owner')return jsonResponse({error:'owner_required'},403);
 if(!env.HIRO_DATA)return jsonResponse({error:'storage_unavailable'},503);
 const i=parseIdentity(Object.fromEntries(new URL(request.url).searchParams));if(!i)return jsonResponse({error:'invalid_identity'},400);
 try{if(!await validate(env,i))return jsonResponse({error:'identity_changed_reload'},409);return jsonResponse({job:await recent(env.HIRO_DATA,i.key),workerVerified:false})}catch{return jsonResponse({error:'review_queue_unavailable'},503)}
};
export const onRequestPost:PagesFunction<Env>=async({request,env})=>{
 const a=await authorize(request,env);if(!a.ok)return jsonResponse({error:a.error},a.status);if(a.actor!=='owner')return jsonResponse({error:'owner_required'},403);
 if(request.headers.get('Origin')!==new URL(request.url).origin)return jsonResponse({error:'origin_required'},403);
 if(!env.HIRO_DATA)return jsonResponse({error:'storage_unavailable'},503);
 if(!request.headers.get('Content-Type')?.startsWith('application/json'))return jsonResponse({error:'invalid_content_type'},415);
 let i:Identity|null;try{const raw=await request.text();if(raw.length>2500)return jsonResponse({error:'too_large'},413);const b=JSON.parse(raw);i=b&&typeof b==='object'&&!Array.isArray(b)?parseIdentity(b):null}catch{return jsonResponse({error:'invalid_body'},400)}
 if(!i)return jsonResponse({error:'invalid_identity'},400);
 try{
  if(!await validate(env,i))return jsonResponse({error:'identity_changed_reload'},409);
  const db=env.HIRO_DATA,id=crypto.randomUUID();
  // A partial unique index is the concurrency guard; no external message is sent here.
  const write=await db.prepare("INSERT OR IGNORE INTO property_detail_review_jobs(job_id,canonical_id,source_id,source,status) VALUES(?,?,?,?,'queued')").bind(id,i.key,i.id,i.source).run();
  if(!write.success)return jsonResponse({error:'review_queue_write_failed'},503);
  const saved=await recent(db,i.key,true);if(!saved)return jsonResponse({error:'review_queue_readback_failed'},503);
  return jsonResponse({job:saved,reused:saved.job_id!==id,workerVerified:false},202);
 }catch{return jsonResponse({error:'review_queue_unavailable'},503)}
};
