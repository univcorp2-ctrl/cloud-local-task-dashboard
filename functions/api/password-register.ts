import {authorize,jsonResponse,type AuthEnv} from '../_lib/auth';
import {registerOwnerPassword} from '../_lib/password-owner';
export const onRequestPost:PagesFunction<AuthEnv>=async({request,env})=>{
 if(request.headers.get('Origin')!==new URL(request.url).origin)return jsonResponse({error:'origin_required'},403);
 const auth=await authorize(request,env);
 if(!auth.ok||auth.actor!=='owner')return jsonResponse({error:'owner_verification_required'},403);
 return registerOwnerPassword(request,env);
};
