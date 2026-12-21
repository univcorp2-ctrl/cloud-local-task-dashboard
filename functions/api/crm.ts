/** Owner-only CRM projection. No sending, imports, mutations or broad provider access. */
import { authorize, jsonResponse, type AuthEnv } from '../_lib/auth';
import {crmViews,type CrmCoverage,type CrmContacts,type CrmRow,type CrmSnapshot,type CrmView} from '../../src/crm-types';

interface Env extends AuthEnv { TCC_STATE?: KVNamespace }
export const CRM_SNAPSHOT_KEY='private:crm:v1';
const headers={'X-Robots-Tag':'noindex, nofollow, noarchive','Referrer-Policy':'no-referrer'};
const allowedEvidenceDomains=new Set(['mail.google.com','drive.google.com','docs.google.com','app.notion.com','notion.so','www.notion.so','chatgpt.com','github.com','app.slack.com']);
const covers=['verified','partial','unavailable'] as const;
const obj=(x:unknown)=>x&&typeof x==='object'&&!Array.isArray(x)?x as Record<string,unknown>:null;
const view=(x:unknown): x is CrmView => crmViews.includes(x as CrmView);
const want=(x:unknown,n:number)=>{if(typeof x!=='string'||!x.trim()||x.length>n||/[\u0000-\u001f\u007f]/u.test(x))throw new Error();return x.trim();};
const stamp=(x:unknown)=>{
 if(typeof x!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(Z|[+-]\d{2}:\d{2})$/.test(x)||!Number.isFinite(Date.parse(x)))throw new Error();
 return x;
};
function evidence(x:unknown){
 if(typeof x!=='string'||x.length>1000)throw new Error();
 const u=new URL(x);
 if(u.protocol!=='https:'||!allowedEvidenceDomains.has(u.hostname)||u.username||u.password||u.port||
    [...u.searchParams.keys()].some(s=>/token|session|signature|api.?key|secret|password|credential|(?:^|[_-])auth(?:$|[_-])/i.test(s))||
    /(?:token|session|api.?key|password|credential|secret)\s*=/i.test(u.hash))throw new Error();
 return u.href;
}
function parseContacts(value:unknown,checkedAt:string):CrmContacts{
 const c=obj(value), coverage=obj(c?.coverage);
 if(!c||!coverage||!covers.includes(coverage.state as CrmCoverage['state'])||!Array.isArray(c.rows)||c.rows.length>300)throw new Error();
 const state=coverage.state as CrmCoverage['state'];
 const candidateCount=coverage.candidateCount;
 if(candidateCount!==undefined&&(typeof candidateCount!=='number'||!Number.isSafeInteger(candidateCount)||candidateCount<0))throw new Error();
 if((state==='unavailable'&&(c.rows.length||candidateCount!==undefined))||(state==='verified'&&candidateCount))throw new Error();
 const contactText=(x:unknown,n:number)=>{
  const value=want(x,n);
  if(/[\p{L}\p{N}_.+%-]+@[\p{L}\p{N}.-]+\.[\p{L}]{2,}/u.test(value))throw new Error();
  return value;
 };
 const ids=new Set<string>();
 const rows=c.rows.map(value=>{
  const r=obj(value);
  if(!r||typeof r.id!=='string'||!/^[a-zA-Z0-9][a-zA-Z0-9:_-]{0,99}$/.test(r.id)||ids.has(r.id))throw new Error();
  ids.add(r.id);
  const observedAt=stamp(r.observedAt);
  if(Date.parse(observedAt)>Date.parse(checkedAt)+300000)throw new Error();
  const evidenceUrl=evidence(r.evidenceUrl);
  if(/%40|@/i.test(evidenceUrl))throw new Error();
  return {id:r.id,title:contactText(r.title,180),status:contactText(r.status,90),summary:contactText(r.summary,420),evidenceUrl,observedAt};
 });
 return {rows,coverage:{state,detail:contactText(coverage.detail,420),...(candidateCount===undefined?{}:{candidateCount})}};
}
export function parseCrm(raw:string,now=Date.now()):CrmSnapshot{
 if(!raw||raw.length>450000)throw new Error();
 const root=obj(JSON.parse(raw));
 if(!root||!Array.isArray(root.coverage)||root.coverage.length!==crmViews.length||!Array.isArray(root.rows)||root.rows.length>300)throw new Error();
 const checkedAt=stamp(root.checkedAt);
 if(Date.parse(checkedAt)>now+300000)throw new Error();
 const seen=new Set<CrmView>();
 const coverage:CrmCoverage[]=root.coverage.map(value=>{
  const c=obj(value);
  if(!c||!view(c.view)||seen.has(c.view)||!covers.includes(c.state as CrmCoverage['state']))throw new Error();
  if(c.total!==undefined&&(typeof c.total!=='number'||!Number.isSafeInteger(c.total)||c.total<0||c.state==='unavailable'))throw new Error();
  seen.add(c.view);
  return {view:c.view,state:c.state as CrmCoverage['state'],detail:want(c.detail,420),...(typeof c.total==='number'?{total:c.total}:{})};
 });
 const ids=new Set<string>();
 const rows:CrmRow[]=root.rows.map(value=>{
  const r=obj(value);
  if(!r||!view(r.view)||coverage.find(c=>c.view===r.view)?.state==='unavailable'||typeof r.id!=='string'||!/^[a-zA-Z0-9][a-zA-Z0-9:_-]{0,99}$/.test(r.id)||ids.has(r.id))throw new Error();
  ids.add(r.id);
  const observedAt=stamp(r.observedAt);
  if(Date.parse(observedAt)>Date.parse(checkedAt)+300000||(r.view==='followups_due'&&r.dueAt===undefined))throw new Error();
  const dueAt=r.dueAt===undefined?undefined:stamp(r.dueAt);
  if(r.view==='followups_due'&&dueAt&&Date.parse(dueAt)>Date.parse(checkedAt))throw new Error();
  return {id:r.id,view:r.view,title:want(r.title,180),status:want(r.status,90),summary:want(r.summary,420),evidenceUrl:evidence(r.evidenceUrl),observedAt,
   ...(r.party===undefined||r.party===''?{}:{party:want(r.party,120)}),...(dueAt?{dueAt}:{})};
 });
 if(coverage.some(c=>c.total!==undefined&&rows.filter(r=>r.view===c.view).length>c.total))throw new Error();
 return {state:'ready',checkedAt,coverage,rows,...(root.contacts===undefined?{}:{contacts:parseContacts(root.contacts,checkedAt)})};
}
export const onRequest:PagesFunction<Env>=async({request,env})=>{
 const auth=await authorize(request,env);
 if(!auth.ok)return jsonResponse({error:auth.error},auth.status,headers);
 if(auth.actor!=='owner')return jsonResponse({error:'owner_required'},403,headers);
 if(request.method!=='GET')return jsonResponse({error:'method_not_allowed'},405,{...headers,Allow:'GET'});
 if(!env.TCC_STATE)return jsonResponse({error:'crm_unavailable'},503,headers);
 try {
  const value=await env.TCC_STATE.get(CRM_SNAPSHOT_KEY);
  return jsonResponse(value===null?{state:'unavailable',checkedAt:null,coverage:[],rows:[]}:parseCrm(value),200,headers);
 }catch{return jsonResponse({error:'crm_unavailable'},503,headers);}
};
