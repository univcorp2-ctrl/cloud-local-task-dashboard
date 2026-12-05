import {authorize,jsonResponse,type AuthEnv} from '../_lib/auth';
import {listTrackerItems,upsertTrackerItem} from '../_lib/favorite-tracker';

interface Env extends AuthEnv {HIRO_DATA?:D1Database}

export const onRequestGet:PagesFunction<Env>=async({request,env})=>{
 const a=await authorize(request,env);
 if(!a.ok)return jsonResponse({error:a.error},a.status);
 if(a.actor!=='owner')return jsonResponse({error:'owner_required'},403);
 if(!env.HIRO_DATA)return jsonResponse({error:'storage_unavailable'},503);
 try{
  const u=new URL(request.url).searchParams;
  const items=await listTrackerItems(env.HIRO_DATA,{
   signal:u.get('signal')??'',
   area:u.get('area')??'all',
   hideEnded:u.get('hideEnded')==='1',
   endedOnly:u.get('endedOnly')==='1',
   sort:u.get('sort')??'score',
   limit:Number(u.get('limit')??150)||150,
  });
  return jsonResponse({items,count:items.length});
 }catch{
  return jsonResponse({error:'tracker_read_failed'},503);
 }
};

export const onRequestPost:PagesFunction<Env>=async({request,env})=>{
 const a=await authorize(request,env);
 if(!a.ok)return jsonResponse({error:a.error},a.status);
 if(a.actor!=='owner')return jsonResponse({error:'owner_required'},403);
 if(request.headers.get('Origin')!==new URL(request.url).origin)return jsonResponse({error:'origin_required'},403);
 if(!env.HIRO_DATA||!request.headers.get('Content-Type')?.startsWith('application/json'))return jsonResponse({error:'invalid_request'},400);
 try{
  const raw=await request.text();
  if(raw.length>8000)return jsonResponse({error:'too_large'},413);
  const body=JSON.parse(raw) as Record<string,unknown>;
  const saved=await upsertTrackerItem(env.HIRO_DATA,body,'owner');
  return jsonResponse({item:saved},200);
 }catch(e){
  const msg=e instanceof Error&&/^[a-z0-9_]+$/.test(e.message)?e.message:'tracker_write_failed';
  return jsonResponse({error:msg},msg.startsWith('invalid_')?400:503);
 }
};
