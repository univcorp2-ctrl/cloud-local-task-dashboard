import {authorize,jsonResponse,type AuthEnv} from '../_lib/auth';
import {liveGet} from '../_lib/unified-properties';
import {queryMarketComps} from '../_lib/live-market-comps';
interface Env extends AuthEnv {HIRO_DATA?:D1Database}
export const onRequestGet:PagesFunction<Env>=async({request,env})=>{
 const auth=await authorize(request,env);
 if(!auth.ok)return jsonResponse({error:auth.error},auth.status);
 if(auth.actor!=='owner')return jsonResponse({error:'owner_token_required'},403);
 const p=new URL(request.url).searchParams,id=p.get('id')??'',source=p.get('source')??'';
 if(!id||id.length>160||!['property','ranking','archive'].includes(source))return jsonResponse({error:'invalid_target'},400);
 if(!env.HIRO_DATA)return jsonResponse({error:'master_unavailable'},503);
 if(source==='archive')return jsonResponse({status:'insufficient_target',listing:[],sold:[],note:'旧保存分析の物件と統一DBの同一性が未照合です。保存原証を参照してください。'});
 try{
  let r=await liveGet(env.HIRO_DATA,id,source);
  if(source==='ranking'&&r?.matched_source_id)r=await liveGet(env.HIRO_DATA,String(r.matched_source_id),'property');
  if(!r)return jsonResponse({error:'target_not_found'},404);
  return new Response(JSON.stringify(await queryMarketComps(env.HIRO_DATA,r)),{headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','X-Robots-Tag':'noindex, nofollow, noarchive'}});
 }catch{return jsonResponse({error:'market_query_failed'},503)}
};