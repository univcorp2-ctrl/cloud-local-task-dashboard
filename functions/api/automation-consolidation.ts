/** Private verified automation audit snapshot. This endpoint never operates on jobs. */
import { authorize, jsonResponse, type AuthEnv } from '../_lib/auth';
interface Env extends AuthEnv { TCC_STATE?: KVNamespace }
export const AUTOMATION_CONSOLIDATION_KEY = 'private:automation-consolidation:v1';
const headers = {'X-Robots-Tag':'noindex, nofollow, noarchive','Referrer-Policy':'no-referrer'};
const domains = new Set(['app.notion.com','notion.so','www.notion.so','chatgpt.com','github.com','drive.google.com','docs.google.com','app.slack.com']);
const states = ['kept','paused','pending'] as const;
type State = typeof states[number];
const string = (value:unknown,limit:number) => typeof value==='string' ? value.trim().slice(0,limit) : '';
const object = (value:unknown) => value && typeof value==='object' && !Array.isArray(value) ? value as Record<string,unknown>:null;
const url = (value:unknown) => {
 if(typeof value!=='string'||value.length>800)return '';
 try{
  const u=new URL(value);
  return u.protocol==='https:'&&domains.has(u.hostname)&&!u.username&&!u.password&&!u.port&&!u.hash&&
    ![...u.searchParams.keys()].some(s=>/token|session|signature|auth|api.?key|secret|password|credential/i.test(s))?u.href:'';
 }catch{return '';}
};
export function parseConsolidation(raw:string,now=Date.now()) {
 if(!raw||raw.length>160000)throw Error();
 const root=object(JSON.parse(raw));
 if(!root||typeof root.checkedAt!=='string'||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?(?:Z|[+-]\d\d:\d\d)$/.test(root.checkedAt)||
    !Number.isFinite(Date.parse(root.checkedAt))||Date.parse(root.checkedAt)>now+300000||!Array.isArray(root.rows)||root.rows.length>300)throw Error();
 const ids=new Set<string>(), counts={verified:0,kept:0,paused:0,pending:0};
 const rows=root.rows.map(item=>{
  const v=object(item);
  if(!v||typeof v.id!=='string'||!/^[a-zA-Z0-9][a-zA-Z0-9:_-]{0,99}$/.test(v.id)||ids.has(v.id)||!states.includes(v.state as State)||!string(v.title,180))throw Error();
  const evidenceUrl=url(v.evidenceUrl);
  const state=v.state as State;
  const summary=string(v.summary,450);
  if((state==='kept'||state==='paused')&&(!evidenceUrl||!summary))throw Error();
  ids.add(v.id);counts[state]++;if(state!=='pending')counts.verified++;
  return {id:v.id,title:string(v.title,180),state,replacement:string(v.replacement,180),summary,evidenceUrl};
 });
 return {state:'checked',checkedAt:root.checkedAt,counts,rows};
}
export const onRequest:PagesFunction<Env>=async({request,env})=>{
 const auth=await authorize(request,env);
 if(!auth.ok)return jsonResponse({error:auth.error},auth.status,headers);
 if(auth.actor!=='owner')return jsonResponse({error:'owner_token_required'},403,headers);
 if(request.method!=='GET')return jsonResponse({error:'method_not_allowed'},405,{...headers,Allow:'GET'});
 if(!env.TCC_STATE)return jsonResponse({error:'snapshot_unavailable'},503,headers);
 try {
  const raw=await env.TCC_STATE.get(AUTOMATION_CONSOLIDATION_KEY);
  return jsonResponse(raw===null?{state:'unavailable',checkedAt:null,counts:null,rows:[]}:parseConsolidation(raw),200,headers);
 }catch{return jsonResponse({error:'snapshot_unavailable'},503,headers);}
};
