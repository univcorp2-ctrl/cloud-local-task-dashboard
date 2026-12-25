/** Owner-only launcher for the existing private AI dashboard. No proxy, data copy, or external credentials. */
import { authorize, jsonResponse, type AuthEnv } from '../_lib/auth';
interface Env extends AuthEnv { TCC_STATE?: KVNamespace }
export const AI_OPERATIONS_LINK_KEY = 'private:ai-operations-link:v1';
const headers = {'X-Robots-Tag':'noindex, nofollow, noarchive','Referrer-Policy':'no-referrer'};
function validate(value:string|null):string|null {
 if(!value||value.length>500)return null;
 try {
  const u=new URL(value);
  return u.protocol==='https:' && /^[a-z0-9-]+\.[a-z0-9-]+\.chatgpt\.site$/.test(u.hostname) &&
    u.pathname==='/dispatch/' && !u.username && !u.password && !u.port && !u.search && !u.hash ? u.href:null;
 }catch{return null;}
}
export const onRequest:PagesFunction<Env>=async({request,env})=>{
 const auth=await authorize(request,env);
 if(!auth.ok)return jsonResponse({error:auth.error},auth.status,headers);
 if(auth.actor!=='owner')return jsonResponse({error:'owner_required'},403,headers);
 if(request.method!=='GET')return jsonResponse({error:'method_not_allowed'},405,{...headers,Allow:'GET'});
 if(!env.TCC_STATE)return jsonResponse({error:'private_configuration_unavailable'},503,headers);
 try {
  const url=validate(await env.TCC_STATE.get(AI_OPERATIONS_LINK_KEY));
  return url?jsonResponse({state:'available',url},200,headers):jsonResponse({state:'unavailable'},200,headers);
 }catch{return jsonResponse({error:'private_configuration_unavailable'},503,headers);}
};
