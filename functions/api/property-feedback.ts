import {authorize,jsonResponse,type AuthEnv} from '../_lib/auth';
import {liveGet, searchParams} from '../_lib/unified-properties';
import {cards,REPORT_KEY} from '../_lib/kanashin';
interface Env extends AuthEnv {HIRO_DATA?:D1Database;TCC_STATE?:KVNamespace}
type Args=Record<string,unknown>;
type Row={request_id:string;scope:string;target_key:string;target_json:string;kind:string;agent:string;body:string;status:string;created_at:string;updated_at:string};
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const agents=new Set(['dot','codex','antigravity','muse']);
const fail=(error:string,status:number)=>jsonResponse({error},status);
type Target={scope:'property'|'list';key:string;details:string};
type Problem={error:string;status:number};
const invalid=(error:string,status=400):Problem=>({error,status});
async function resolveTarget(args:Args, db:D1Database, kv?:KVNamespace):Promise<Target|Problem>{
 if(args.scope==='list'){
  if(typeof args.filters!=='string'||args.filters.length>1000)return invalid('invalid_filters');
  const u=new URL('https://property.invalid/');u.search=new URLSearchParams(args.filters).toString();
  const f=searchParams(u.href);
  // Normalize the actual search scope, not a mutable link, page number, or arbitrary URL.
  const {mode,bank,area,source,sort,scored,q,genre,structure,maxPrice,minYield,maxWalk,rebuild,pending}=f;
  const details=JSON.stringify({mode,bank,area,source,sort,scored,q,genre,structure,maxPrice,minYield,maxWalk,rebuild,pending});
  const key=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(details))),b=>b.toString(16).padStart(2,'0')).join('');
  return {scope:'list',key,details};
 }
 const {id,key,source}=args;
 if(args.scope!=='property'||typeof key!=='string'||!key||key.length>256||typeof id!=='string'||!id||id.length>200||typeof source!=='string'||!['property','ranking','archive'].includes(source))return invalid('invalid_target');
 if(source==='archive'){
  if(id!==key)return invalid('target_changed',409);
  const html=await kv?.get(REPORT_KEY);
  if(!html||!cards(html).some(c=>c.id===id))return invalid('target_changed',409);
 }else{
  const row=await liveGet(db,id,source);
  if(!row||row.canonical_id!==key||row.retired_alias===1)return invalid('target_changed',409);
 }
 return {scope:'property',key,details:JSON.stringify({id,source})};
}
async function gate(request:Request,env:Env){
 const a=await authorize(request,env);
 if(!a.ok)return fail(a.error,a.status);
 return a.actor!=='owner'?fail('owner_required',403):!env.HIRO_DATA?fail('storage_unavailable',503):null;
}
export const onRequestGet:PagesFunction<Env>=async({request,env})=>{
 const denied=await gate(request,env);if(denied)return denied;
 const db=env.HIRO_DATA!;
 try{
  const target=await resolveTarget(Object.fromEntries(new URL(request.url).searchParams),db,env.TCC_STATE);
  if('error' in target)return fail(target.error,target.status);
  const r=await db.prepare('SELECT request_id,kind,agent,body,status,created_at,updated_at FROM property_feedback WHERE scope=? AND target_key=? ORDER BY created_at DESC,request_id DESC LIMIT 30').bind(target.scope,target.key).all<Row>();
  if(!r.success)return fail('read_failed',503);
  return jsonResponse({items:r.results??[]});
 }catch{return fail('feedback_storage_unavailable',503);}
};
export const onRequestPost:PagesFunction<Env>=async({request,env})=>{
 const denied=await gate(request,env);if(denied)return denied;
 if(request.headers.get('Origin')!==new URL(request.url).origin)return fail('origin_required',403);
 if(request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase()!=='application/json')return fail('invalid_content_type',415);
 let body:Args;
 try{const raw=await request.text();if(raw.length>12000)return fail('too_large',413);body=JSON.parse(raw);}
 catch{return fail('invalid_json',400);}
 if(!body||typeof body!=='object'||Array.isArray(body))return fail('invalid_json',400);
 const {requestId,kind}=body;
 const note=typeof body.body==='string'?body.body.trim():'';
 const agent=kind==='comment'?'none':body.agent;
 if(typeof requestId!=='string'||!uuid.test(requestId)||!note||note.length>2000||!(kind==='comment'||kind==='instruction')||typeof agent!=='string'||(kind==='instruction'&&!agents.has(agent)))return fail('invalid_feedback',400);
 const db=env.HIRO_DATA!;
 try{
  const target=await resolveTarget(body,db,env.TCC_STATE);if('error' in target)return fail(target.error,target.status);
  const status=kind==='comment'?'saved':'queued';
  const written=await db.prepare('INSERT INTO property_feedback(request_id,scope,target_key,target_json,kind,agent,body,status) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(request_id) DO NOTHING').bind(requestId,target.scope,target.key,target.details,kind,agent,note,status).run();
  if(!written.success)return fail('write_failed',503);
  const row=await db.prepare('SELECT * FROM property_feedback WHERE request_id=?').bind(requestId).first<Row>();
  if(!row)return fail('readback_failed',503);
  if(row.scope!==target.scope||row.target_key!==target.key||row.target_json!==target.details||row.kind!==kind||row.agent!==agent||row.body!==note)return fail('request_conflict',409);
  return jsonResponse({item:{request_id:row.request_id,kind:row.kind,agent:row.agent,body:row.body,status:row.status,created_at:row.created_at,updated_at:row.updated_at}},written.meta?.changes===0?200:201);
 }catch{return fail('feedback_storage_unavailable',503);}
};
