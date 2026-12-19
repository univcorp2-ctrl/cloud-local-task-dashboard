/** Owner-only read side for the manually verified work progress snapshot. */
import { authorize, jsonResponse, type AuthEnv } from '../_lib/auth';

interface Env extends AuthEnv { TCC_STATE?: KVNamespace }
export const AI_WORK_PROGRESS_KEY='private:ai-work-progress:v1';
const limit=30;
const maxPayload=131072;
const sources=new Set(['app.notion.com','www.notion.so','notion.so','drive.google.com','docs.google.com','github.com','chatgpt.com','agent-cloud.terass.com','cloud-local-task-dashboard.pages.dev']);
const text=(v:unknown,n:number)=>typeof v==='string'?v.trim().slice(0,n):'';
const obj=(v:unknown):Record<string,unknown>|null=>v&&typeof v==='object'&&!Array.isArray(v)?v as Record<string,unknown>:null;
const safeUrl=(v:unknown)=>{
 if(typeof v!=='string'||v.length>1500)return '';
 try{
  const u=new URL(v);
  if(u.protocol!=='https:'||u.username||u.password||u.port||!sources.has(u.hostname)||
     [...u.searchParams.keys()].some(k=>/token|password|secret|signature|api.?key|credential|auth|session/i.test(k)))return '';
  return u.href;
 }catch{return ''}
};
const knownStamp=(v:unknown):v is string=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(v)&&Number.isFinite(Date.parse(v))&&Date.parse(v)<=Date.now()+300000;
const headers={'X-Robots-Tag':'noindex, nofollow, noarchive','Referrer-Policy':'no-referrer'};
const missing=()=>jsonResponse({state:'unavailable',checkedAt:null,rows:[]},200,headers);
export const onRequest:PagesFunction<Env>=async({request,env})=>{
 const auth=await authorize(request,env);
 if(!auth.ok)return jsonResponse({error:auth.error},auth.status,headers);
 if(auth.actor!=='owner')return jsonResponse({error:'owner_token_required'},403,headers);
 if(request.method!=='GET')return jsonResponse({error:'method_not_allowed'},405,{...headers,Allow:'GET'});
 if(!env.TCC_STATE)return jsonResponse({error:'work_progress_storage_unavailable'},503,headers);
 try{
  const raw=await env.TCC_STATE.get(AI_WORK_PROGRESS_KEY);
  if(raw===null)return missing();
  if(raw.length===0||raw.length>maxPayload)return jsonResponse({error:'work_progress_invalid'},503,headers);
  const data=obj(JSON.parse(raw));
  if(!data||!Array.isArray(data.rows)||!knownStamp(data.checkedAt)||data.rows.length>limit)return jsonResponse({error:'work_progress_invalid'},503,headers);
  const rows=data.rows.map(obj).filter(row=>row&&text(row.title,180)).map(row=>({
   title:text(row?.title,180),
   status:text(row?.status,80),assignee:text(row?.assignee,120),next:text(row?.next,500),
   due:text(row?.due,100),backup:text(row?.backup,400),
   sourceLabel:text(row?.sourceLabel,140),sourceUrl:safeUrl(row?.sourceUrl),
  }));
  if(rows.length!==data.rows.length)return jsonResponse({error:'work_progress_invalid'},503,headers);
  return jsonResponse({state:'checked',checkedAt:data.checkedAt,rows},200,headers);
 }catch{return jsonResponse({error:'work_progress_storage_unavailable'},503,headers)}
};
