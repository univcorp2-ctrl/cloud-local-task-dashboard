import {authorize,jsonResponse,type AuthEnv} from '../_lib/auth';
import {REPORT_KEY} from '../_lib/kanashin';
import {liveGet,identityGet} from '../_lib/unified-properties';
interface Env extends AuthEnv {HIRO_DATA?:D1Database;TCC_STATE?:KVNamespace}
type D=Record<string,unknown>;
const str=(v:unknown)=>typeof v==='string'?v:'';
function url(v:unknown){try{const u=new URL(str(v));return u.protocol==='https:'&&!u.username&&!u.password?u.href:''}catch{return ''}}
function notion(v:unknown){const s=str(v);const id=/^[0-9a-f-]{32,36}$/i.test(s)?s.replace(/-/g,''):s.match(/^https:\/\/(?:app\.notion\.com\/p\/|www\.notion\.so\/)([0-9a-f]{32})(?:[?#].*)?$/i)?.[1];return id&&id.length===32?'https://app.notion.com/p/'+id:''}
export const onRequestGet:PagesFunction<Env>=async({request,env})=>{
 const a=await authorize(request,env);if(!a.ok)return jsonResponse({error:a.error},a.status);if(a.actor!=='owner')return jsonResponse({error:'owner_required'},403);
 if(!env.HIRO_DATA)return jsonResponse({error:'storage_unavailable'},503);
 const q=new URL(request.url).searchParams,k=q.get('key')||'',id=q.get('id')||'',source=q.get('source')||'';
 if(!k||k.length>256||!id||id.length>160||!['property','ranking','archive'].includes(source))return jsonResponse({error:'invalid_identity'},400);
 try{
 let urls:string[]=[],saleText='販売状況は未確認。掲載情報と成約を区別しています。';
 if(source==='archive'){
  if(k!==id)return jsonResponse({error:'invalid_identity'},400);
  const html=await env.TCC_STATE?.get(REPORT_KEY);
  const section=[...(html||'').matchAll(/<section\b[^>]*data-key="([^"]+)"[^>]*>([\s\S]*?)<\/section>/g)].find(m=>m[1]===id);
  if(!section)return jsonResponse({error:'unknown_archive_card'},404);
  urls=[...section[2].matchAll(/<a\b[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g)].filter(m=>/掲載元|物件URL|販売ページ/.test(m[2].replace(/<[^>]+>/g,''))).map(m=>url(m[1].replace(/&amp;/g,'&'))).filter(Boolean);
 }else{
  const r=await liveGet(env.HIRO_DATA,id,source) as D|null;if(!r||r.canonical_id!==k)return jsonResponse({error:'identity_changed_reload'},409);
  if(source==='property'){urls.push(url(r.source_url));saleText='D1記録：'+(r.status==='ended'?'掲載終了扱い（成約の確証ではない）':r.status==='active'?'active（現時点の販売中を保証しない）':'未確認')+' ｜ 最終観測 '+(str(r.last_seen)||'未確認')}
  const identity=await identityGet(env.HIRO_DATA,k);
  for(const x of identity.rows as D[]){if(!x.retired_alias&&['exact_ad','confirmed_target'].includes(str(x.identity_state)))urls.push(url(x.source_url))}
 }
 urls=[...new Set(urls.filter(Boolean))].slice(0,50);
 let events:D[]=[];
 if(urls.length){const r=await env.HIRO_DATA.prepare("SELECT source_url,notion_page,channel,result,event_at,sent_at,counterpart,evidence_kind FROM send_log WHERE source_url IN ("+urls.map(()=>'?').join(',')+") ORDER BY COALESCE(event_at,sent_at,updated_at) DESC LIMIT 100").bind(...urls).all<D>();if(!r.success)throw Error('read');events=r.results??[]}
 const mapped=events.map(x=>({at:str(x.event_at)||str(x.sent_at),channel:str(x.channel),result:str(x.result),counterpart:str(x.counterpart),evidence:str(x.evidence_kind),link:notion(x.notion_page)}));
 const saleEvents=mapped.filter(x=>/^(sold|listing_ended|sale_confirmed|販売中|販売確認済|掲載終了|成約済|商談中)$/.test(x.result));
 return jsonResponse({saleText,saleEvents,events:mapped,matchedUrls:urls.length,source:'D1 send_log exact listing URL only'});
 }catch{return jsonResponse({error:'evidence_read_failed'},503)}
};
