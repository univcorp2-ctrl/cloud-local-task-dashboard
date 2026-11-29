import {authorize,jsonResponse,type AuthEnv} from '../_lib/auth';
import {REPORT_KEY} from '../_lib/kanashin';
import {liveGet,identityGet} from '../_lib/unified-properties';
interface Env extends AuthEnv {HIRO_DATA?:D1Database;TCC_STATE?:KVNamespace}
type D=Record<string,unknown>;
const str=(v:unknown)=>typeof v==='string'?v:'';
function url(v:unknown){try{const u=new URL(str(v));return u.protocol==='https:'&&!u.username&&!u.password?u.href:''}catch{return ''}}
function notion(v:unknown){const s=str(v);const id=/^[0-9a-f-]{32,36}$/i.test(s)?s.replace(/-/g,''):s.match(/^https:\/\/(?:app\.notion\.com\/p\/|www\.notion\.so\/)(?:[^/?#]*-)?([0-9a-f]{32})(?:[?#].*)?$/i)?.[1];return id&&id.length===32?'https://app.notion.com/p/'+id:''}

/** Exact advertisement URL only; no address/title guessing, no cross-property thread expansion. */
function ad(v:unknown){
 const u=url(v);if(!u)return '';
 const p=new URL(u);
 if(p.hostname==='www.rakumachi.jp'&&/^\/syuuekibukken\/[^/]+\/[^/]+\/dim\d+\/\d+\/show\.html$/.test(p.pathname))return p.origin+p.pathname;
 return u;
}
function rankAd(r:D){
 try{const raw=JSON.parse(str(r.raw_json)||'{}');const first=Array.isArray(raw.links)?raw.links[0]:null;return ad(r.source_url)||ad(first?.url)}catch{return ad(r.source_url)}
}
export function directRef(x:D){
 const ref=url(x.thread_ref);
 if(ref){const p=new URL(ref);
  if(p.hostname==='www.rakumachi.jp'&&/^\/message\/\d+\/?$/.test(p.pathname))return p.origin+p.pathname;
  if(p.hostname==='mail.google.com'&&p.pathname.startsWith('/mail/')){
   const account=p.searchParams.get('authuser')||p.pathname.match(/^\/mail\/u\/([^/]+)\/?$/)?.[1]||'';
   const m=p.hash.match(/^#(?:all|inbox|sent|spam|trash)\/([a-f0-9]{12,32}|thread-f:\d{1,20}|msg-f:\d{1,20})$/i);
   if(m){
    const id=m[1].includes(':')?BigInt(m[1].split(':')[1]).toString(16):m[1];
    if(/^[a-f0-9]{12,32}$/i.test(id)&&account.includes('@'))return 'https://mail.google.com/mail/u/?authuser='+encodeURIComponent(account)+'#all/'+id;
    if(/^[a-f0-9]{12,32}$/i.test(id)&&/^\d+$/.test(account))return 'https://mail.google.com/mail/u/'+account+'/#all/'+id;
    if(/^[a-f0-9]{12,32}$/i.test(id)&&!account)return 'https://mail.google.com/mail/#all/'+id;
   }
  }
 }
 // No guessed account, search page or listing URL presented as exact mail.
 return '';
}
const closedResult=(r:unknown)=>/^(sold|listing_ended|declined|成約済|売却済|掲載終了|見送り|打ち切り)$/.test(str(r));
const receivedResult=(r:unknown)=>/^(docs_received|replied|返信あり|資料受領)$/.test(str(r));
export function contactProgress(events:D[],storedAction='',now=new Date()){
 const scheduled=events.find(x=>str(x.next_follow));
 const due=scheduled?str(scheduled.next_follow):'';
 const today=new Date(now.getTime()+9*3600000).toISOString().slice(0,10);
 const valid=/^\d{4}-\d{2}-\d{2}/.test(due)&&Number.isFinite(Date.parse(due.slice(0,10)+'T00:00:00Z'));
 const closed=closedResult(events[0]?.result);
 const received=events.some(x=>receivedResult(x.result));
 const overdueDays=valid&&!closed?Math.max(0,Math.floor((Date.parse(today)-Date.parse(due.slice(0,10)))/86400000)):0;
 return {
  status:closed?'終了記録あり・原証確認':received?'返信・資料受領記録あり／当方の検収・判断を確認':events.length?'連絡台帳に記録あり・原証で進捗確認':'連絡履歴の照合待ち（未送信とは断定しない）',
  nextAction:closed?'終了原証を確認し、催促しない':storedAction|| (received?'既受領資料・返信を精査し、当方の未回答と不足項目を確認':events.length?'受付・返信・資料・指値の最新状況を照合し、未回答のみ確認':'Gmail・媒体・受領資料・既存送信台帳を広告IDで照合'),
  nextFollow:due,
  overdueDays,
  nextCheck:closed?'終了記録あり':overdueDays>0?'期限超過・優先照合が必要':scheduled?'台帳記載の次回予定を確認':'既存毎時巡回の個別期限登録・実行は未確認',
  resend:closed||received?'既受領・終了原証を優先。再請求しない':'既送信・送信不明・既存停止を照合するまで再請求しない'
 };
}

// Only explicit, current evidence can promote a property to green. DB active is not proof.
export function saleStatus(events:D[], now=new Date(), dbStatus=''){
 const positive=/^(sale_confirmed|販売中|販売確認済)$/;
 const negative=/^(sold|成約済|売却済|listing_ended|掲載終了|商談中|listing_link_invalid|listing_unverified)$/;
 const stamp=(x:D)=>{const t=str(x.event_at)||str(x.sent_at);return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}.*(?:Z|[+-]\d{2}:\d{2})$/.test(t)?Date.parse(t):NaN};
 const fresh=(x:D)=>{const t=stamp(x);return Number.isFinite(t)&&t<=now.getTime()&&now.getTime()-t<86400000};
 const relevant=events.filter(x=>positive.test(str(x.result))||negative.test(str(x.result))||str(x.result)==='listing_verified');
 const latest=relevant[0];
 const red=(label='販売未確認')=>({tone:'red',label,checkedAt:latest?str(latest.event_at)||str(latest.sent_at):'',validUntil:'',evidenceLink:''});
 if(!latest)return red();
 const result=str(latest.result);
 if(/^(sold|成約済|売却済|listing_ended|掲載終了)$/.test(result)&&directRef(latest))return {tone:'closed',label:/^(sold|成約済|売却済)$/.test(result)?'成約・売却確認済':'掲載終了・販売未確認',checkedAt:str(latest.event_at)||str(latest.sent_at),validUntil:'',evidenceLink:directRef(latest)};
 if(result==='listing_link_invalid')return red('掲載リンク異常・販売未確認');
 if(result==='商談中')return red('商談中・販売要確認');
 if(negative.test(result)||dbStatus==='ended')return red();
 // Producer must persist an explicit listing_verified event and a separate inbound sale confirmation.
 const proof=relevant.find(x=>positive.test(str(x.result))&&['in','inbound','received'].includes(str(x.direction))&&!!directRef(x)&&!!str(x.evidence_kind));
 const listing=relevant.find(x=>str(x.result)==='listing_verified'&&str(x.evidence_kind)==='listing_identity_verified'&&!!url(x.source_url));
 if(!proof||!listing||!fresh(proof)||!fresh(listing)||str(proof.source_url)!==str(listing.source_url))return red();
 if(relevant.some(x=>negative.test(str(x.result))&&(!Number.isFinite(stamp(x))||stamp(x)>=Math.min(stamp(proof),stamp(listing)))))return red();
 return {tone:'green',label:'販売中確認済',checkedAt:new Date(Math.min(stamp(proof),stamp(listing))).toISOString(),validUntil:new Date(Math.min(stamp(proof),stamp(listing))+86400000).toISOString(),evidenceLink:directRef(proof)};
}
export const onRequestGet:PagesFunction<Env>=async({request,env})=>{
 const a=await authorize(request,env);if(!a.ok)return jsonResponse({error:a.error},a.status);if(a.actor!=='owner')return jsonResponse({error:'owner_required'},403);
 if(!env.HIRO_DATA)return jsonResponse({error:'storage_unavailable'},503);
 const q=new URL(request.url).searchParams,k=q.get('key')||'',id=q.get('id')||'',source=q.get('source')||'';
 if(!k||k.length>256||!id||id.length>160||!['property','ranking','archive'].includes(source))return jsonResponse({error:'invalid_identity'},400);
 try{
 let dbStatus='',urls:string[]=[],storedAction='',saleText='販売状況は未確認。掲載情報と成約を区別しています。';
 if(source==='archive'){
  if(k!==id)return jsonResponse({error:'invalid_identity'},400);
  const html=await env.TCC_STATE?.get(REPORT_KEY);
  const section=[...(html||'').matchAll(/<section\b[^>]*data-key="([^"]+)"[^>]*>([\s\S]*?)<\/section>/g)].find(m=>m[1]===id);
  if(!section)return jsonResponse({error:'unknown_archive_card'},404);
  urls=[...section[2].matchAll(/<a\b[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g)].filter(m=>/掲載元|物件URL|販売ページ/.test(m[2].replace(/<[^>]+>/g,''))).map(m=>url(m[1].replace(/&amp;/g,'&'))).filter(Boolean);
 }else{
  const r=await liveGet(env.HIRO_DATA,id,source) as D|null;if(!r||r.canonical_id!==k)return jsonResponse({error:'identity_changed_reload'},409);
  if(source==='ranking')urls.push(rankAd(r));
  if(source==='property'){dbStatus=str(r.status);urls.push(ad(r.source_url));try{storedAction=str(JSON.parse(str(r.raw_json)||'{}')?.notion?.['次の一手'])}catch{/* not parsed */}saleText='D1記録：'+(r.status==='ended'?'掲載終了扱い（成約の確証ではない）':r.status==='active'?'active（現時点の販売中を保証しない）':'未確認')+' ｜ 最終観測 '+(str(r.last_seen)||'未確認')}
  const identity=await identityGet(env.HIRO_DATA,k);
  for(const x of identity.rows as D[]){if(!x.retired_alias&&['exact_ad','confirmed_target'].includes(str(x.identity_state)))urls.push(ad(x.source_url))}
 }
 urls=[...new Set(urls.filter(Boolean))].slice(0,50);
 let events:D[]=[];
 if(urls.length){const r=await env.HIRO_DATA.prepare("SELECT source,source_url,notion_page,channel,direction,result,event_at,sent_at,counterpart,evidence_kind,message_id,thread_ref,next_follow FROM send_log WHERE source_url IN ("+urls.map(()=>'?').join(',')+") ORDER BY COALESCE(event_at,sent_at,updated_at) DESC LIMIT 100").bind(...urls).all<D>();if(!r.success)throw Error('read');events=r.results??[]}
 const mapped=events.map(x=>({direction:str(x.direction),nextFollow:str(x.next_follow),directLink:directRef(x),directKind:directRef(x).startsWith('https://mail.google.com/')?'gmail':directRef(x)?'media':'',at:str(x.event_at)||str(x.sent_at),channel:str(x.channel),result:str(x.result),counterpart:str(x.counterpart),evidence:str(x.evidence_kind),link:notion(x.notion_page)}));
 const saleEvents=mapped.filter(x=>/^(sold|listing_ended|sale_confirmed|販売中|販売確認済|掲載終了|成約済|商談中)$/.test(x.result));
 return jsonResponse({saleText,saleStatus:saleStatus(events,new Date(),dbStatus),saleEvents,events:mapped,matchedUrls:urls.length,progress:contactProgress(events,storedAction),source:'D1 send_log exact listing URL only; Gmail live reconciliation separate'});
 }catch{return jsonResponse({error:'evidence_read_failed'},503)}
};
