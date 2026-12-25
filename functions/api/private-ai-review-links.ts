import {authorize,jsonResponse,type AuthEnv} from '../_lib/auth';
interface Env extends AuthEnv {TCC_STATE?:KVNamespace}
export const AI_REVIEW_LINKS_KEY='private:ai-review-links:v1';
const headers={'X-Robots-Tag':'noindex, nofollow, noarchive','Referrer-Policy':'no-referrer'};
export function parseReview(raw:string|null){
 if(!raw||raw.length>18000)return null;
 try{
  const v=JSON.parse(raw);
  if(!v||!Number.isFinite(Date.parse(v.checkedAt))||!Array.isArray(v.rows)||v.rows.length>20)return null;
  const rows=v.rows.map((r:Record<string,unknown>)=>{
   if(typeof r.title!=='string'||r.title.length>100||typeof r.url!=='string'||typeof r.at!=='string'||!Number.isFinite(Date.parse(r.at)))throw Error();
   const u=new URL(r.url);
   if(u.origin!=='https://app.slack.com'||!/^\/archives\/[A-Z0-9]+\/p\d+$/.test(u.pathname)||u.username||u.password||u.hash||[...u.searchParams.keys()].some(k=>!['thread_ts','cid'].includes(k)))throw Error();
   return {title:r.title,at:r.at,url:u.href};
  });
  return {checkedAt:v.checkedAt,rows};
 }catch{return null;}
}
export const onRequest:PagesFunction<Env>=async({request,env})=>{
 const auth=await authorize(request,env);
 if(!auth.ok)return jsonResponse({error:auth.error},auth.status,headers);
 if(auth.actor!=='owner')return jsonResponse({error:'owner_required'},403,headers);
 if(request.method!=='GET')return jsonResponse({error:'method_not_allowed'},405,{...headers,Allow:'GET'});
 if(!env.TCC_STATE)return jsonResponse({error:'private_configuration_unavailable'},503,headers);
 try{const data=parseReview(await env.TCC_STATE.get(AI_REVIEW_LINKS_KEY));return jsonResponse(data?{state:'available',...data}:{state:'unavailable'},200,headers);}catch{return jsonResponse({error:'private_configuration_unavailable'},503,headers);}
};
