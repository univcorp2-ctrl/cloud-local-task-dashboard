/** Owner-only report; source snapshot stays in private KV. */
import { authorize, jsonResponse, type AuthEnv } from '../_lib/auth';
import { propertyLoginPage } from '../_lib/property-login';
import { d1Store, renderReport, REPORT_KEY } from '../_lib/kanashin';
import { searchParams,liveSearch,liveSearchPage,liveGet,sourceStats,propertyDetailRow } from '../_lib/unified-properties';
import { archiveRows,linkArchiveIdentity,renderUnified,renderPropertyCards,attachVerifiedContacts } from '../_lib/unified-property-render';
import { listDecisionPackets,renderDecisionPage } from '../_lib/property-decision';
import { listTrackerItems,renderFavoriteTrackerPage } from '../_lib/favorite-tracker';
interface Env extends AuthEnv { TCC_STATE?: KVNamespace; HIRO_DATA?: D1Database }
const UI_VERSION='property-feedback-v1';
export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
 const auth = await authorize(request, env);
 if (!auth.ok) {
   const u=new URL(request.url);
   if((auth.status===401||auth.status===403)&&!request.headers.has('Authorization')&&!request.headers.has('X-TCC-Token')&&!request.headers.has('Cf-Access-Jwt-Assertion')&&request.headers.get('Accept')?.includes('text/html')&&!u.searchParams.has('fragment')){const response=propertyLoginPage({requestUrl:u});response.headers.set('X-Property-UI-Version',UI_VERSION);return response;}
   return jsonResponse({ error: auth.error }, auth.status);
 }
 if (auth.actor !== 'owner') return jsonResponse({ error: 'owner_token_required' }, 403);
 if(new URL(request.url).searchParams.get('register')==='1'&&request.headers.get('Accept')?.includes('text/html')){
   return propertyLoginPage({ownerVerified:true,requestUrl:new URL(request.url)});
 }
 // Private, dated research batch. No master ranking/status mutations.
 if(new URL(request.url).searchParams.get('batch')==='kodate-20261202'){
   const html=await env.TCC_STATE?.get('private:kodate-batch:20261202');
   if(!html)return jsonResponse({error:'private_batch_unavailable'},503);
   html=html.replace('<div class="favbar">','<div class="favbar"><a class="btn" href="/api/private-kanashin?mode=decision">購入判断ボード</a>');
 return new Response(html,{headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'private, no-store, max-age=0','X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY','Referrer-Policy':'no-referrer','X-Robots-Tag':'noindex, nofollow, noarchive','X-Property-UI-Version':'kodate-batch-20261202-v1','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"}});
 }

 const filters=searchParams(request.url);const params=new URL(request.url).searchParams;
 if(params.get('mode')==='decision'){
   if(!env.HIRO_DATA)return jsonResponse({error:'master_unavailable'},503);
   try{
     const [packets,tracker]=await Promise.all([listDecisionPackets(env.HIRO_DATA),Promise.all([listTrackerItems(env.HIRO_DATA,{view:'active',hideEnded:true,all:true}),listTrackerItems(env.HIRO_DATA,{view:'closed',all:true})]).then(([active,closed])=>[...active,...closed]).catch(()=>null)]);
     const body=renderDecisionPage(packets,tracker,{lane:params.get('lane')??'all',view:params.get('view')??'decision'});
     return new Response(body,{headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY','X-Robots-Tag':'noindex, nofollow, noarchive','Referrer-Policy':'no-referrer','X-Property-UI-Version':'purchase-decision-v1','Content-Security-Policy':"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'"}});
   }catch{return jsonResponse({error:'decision_query_failed'},503)}
 }
 if(params.get('mode')==='tracker'){
   if(!env.HIRO_DATA)return jsonResponse({error:'master_unavailable'},503);
   try{
     const sig=params.get('signal')??'';
     const area=params.get('area')??'all';
     const view=params.get('view')==='closed'||params.get('endedOnly')==='1'?'closed':'active';
     const hideEnded=params.get('hideEnded')==='1';
     const sort=params.get('sort')??'score';
     const items=await listTrackerItems(env.HIRO_DATA,{signal:sig,area,hideEnded:view==='active'&&hideEnded,sort,view,all:true});
     const trackerHtml=renderFavoriteTrackerPage(items,{signal:sig,area,hideEnded:view==='active'&&hideEnded,sort,view});
     return new Response(trackerHtml,{headers:{
       'X-Property-UI-Version':UI_VERSION,'Content-Type':'text/html; charset=utf-8','Cache-Control':'private, no-store, max-age=0','X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY','Referrer-Policy':'no-referrer','X-Robots-Tag':'noindex, nofollow, noarchive',
       'Content-Security-Policy':"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'"
     }});
   }catch{return jsonResponse({error:'tracker_query_failed'},503)}
 }
 const detailId=params.get('detailId')??'';const detailSource=params.get('detailSource')??'';if(detailId&&detailSource==='archive'){filters.mode='archive';filters.bank='kanashin';filters.page=1;filters.area='all';filters.q='';}
 if(!env.HIRO_DATA)return jsonResponse({error:'master_unavailable'},503);
 const fragment=params.get('fragment')==='1';
 if(!fragment)filters.page=1;
 let html:string;
 try{
   if(fragment){
     let body='';
     if(filters.mode==='archive'){
       const base=await env.TCC_STATE?.get(REPORT_KEY);
       if(!base)return jsonResponse({error:'private_report_unavailable'},503);
       const revisions=await d1Store(env.HIRO_DATA).list();
       body=(await linkArchiveIdentity(env.HIRO_DATA,archiveRows(renderReport(base,revisions),filters,detailSource==='archive'?detailId:undefined,base))).body;
     }else if(detailId&&['property','ranking'].includes(detailSource)){
       filters.page=1;filters.mode=detailSource==='ranking'?'ranked':'inventory';
       const r=await liveGet(env.HIRO_DATA,detailId,detailSource);
       const row=propertyDetailRow(r,detailSource);
       body=renderPropertyCards(filters,await attachVerifiedContacts(env.HIRO_DATA,row?[row]:[]));
     }else body=renderPropertyCards(filters,await attachVerifiedContacts(env.HIRO_DATA,await liveSearchPage(env.HIRO_DATA,filters)));
     return new Response(body,{headers:{'X-Property-UI-Version':UI_VERSION,'Content-Type':'text/html; charset=utf-8','Cache-Control':'private, no-store, max-age=0','X-Content-Type-Options':'nosniff','X-Robots-Tag':'noindex, nofollow, noarchive','Content-Security-Policy':"default-src 'none'; frame-ancestors 'none'",'X-Frame-Options':'DENY','Referrer-Policy':'no-referrer'}});
   }
   const cachedStats=async()=>{const key='private:property-source-stats:v1';try{const cached=await env.TCC_STATE?.get(key);if(cached){const d=JSON.parse(cached);if(Date.now()-d.at<60000&&Array.isArray(d.rows))return d.rows;}}catch{/* optional aggregate cache */}
     const rows=await sourceStats(env.HIRO_DATA!);try{await env.TCC_STATE?.put(key,JSON.stringify({at:Date.now(),rows}),{expirationTtl:120})}catch{/* cache is not required */}return rows};
   const [stats,revisions]=await Promise.all([cachedStats(),d1Store(env.HIRO_DATA).list()]);
   const ui=JSON.parse(revisions.find(r=>r.target==='ui')?.payload??'{}');
   if(filters.mode==='archive'){
     const base=await env.TCC_STATE?.get(REPORT_KEY);
     if(!base)return jsonResponse({error:'private_report_unavailable'},503);
     const archive=await linkArchiveIdentity(env.HIRO_DATA,archiveRows(renderReport(base,revisions),filters,detailSource==='archive'?detailId:undefined,base));html=renderUnified(filters,{total:0,rows:[],limit:25},stats,archive,ui);
   }else if(detailId&&['property','ranking'].includes(detailSource)){
    filters.page=1;filters.mode=detailSource==='ranking'?'ranked':'inventory';
    const r=await liveGet(env.HIRO_DATA,detailId,detailSource);
    const row=propertyDetailRow(r,detailSource);
    html=renderUnified(filters,{total:row?1:0,rows:await attachVerifiedContacts(env.HIRO_DATA,row?[row]:[]),limit:25},stats,undefined,ui);
   }else {const data=await liveSearch(env.HIRO_DATA,filters);html=renderUnified(filters,{...data,rows:await attachVerifiedContacts(env.HIRO_DATA,data.rows)},stats,undefined,ui);}
 }catch{return jsonResponse({error:'master_query_failed'},503)}
 return new Response(html,{headers:{
 'X-Property-UI-Version':UI_VERSION,'Content-Type':'text/html; charset=utf-8','Cache-Control':'private, no-store, max-age=0','X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY','Referrer-Policy':'no-referrer','X-Robots-Tag':'noindex, nofollow, noarchive',
 'Content-Security-Policy':"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'"
 }});
};
