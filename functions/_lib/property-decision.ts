import type { TrackerItem } from './favorite-tracker';
const lanes = {kodate:'戸建て', kanashin:'かながわ信用金庫', shizuoka:'静岡銀行', jfc:'日本政策金融公庫', yokohama:'横浜幸銀', other:'その他・振り分け前'};
type Lane = keyof typeof lanes;
type Inventory='available'|'negotiating'|'ended'|'unknown';
export interface Packet {
 eventId:string; canonicalId:string; lane:Lane; label:string; verifiedAt:string;
 inventory:Inventory; inventoryAt:string; broker:string; replyUrl:string;
 documentsUrl:string; analysisUrl:string; sourceUrl:string; note:string; blocking:string;
 priceMan:number|null; offerMan:number|null;
}
const esc=(v:unknown)=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
const text=(v:unknown,n=300)=>typeof v==='string'?v.trim().slice(0,n):'';
const time=(v:unknown)=>{const s=text(v,40);return /^\d{4}-\d\d-\d\dT.*(?:Z|[+-]\d\d:\d\d)$/.test(s)&&Number.isFinite(Date.parse(s))?new Date(s).toISOString():'';};
function link(v:unknown,type:'mail'|'private'|'web'){
 if(!v)return '';
 try{
  const u=new URL(text(v,1000));
  if(u.protocol!=='https:'||u.username||u.password||[...u.searchParams.keys()].some(k=>/token|password|secret|signature|api.?key/i.test(k)))throw Error();
  if(type==='mail'&&!(u.hostname==='mail.google.com'&&u.pathname.startsWith('/mail/')&&/^#(?:all|inbox|sent)\/[\w:-]+$/.test(u.hash)))throw Error();
  if(type==='private'&&!(['drive.google.com','docs.google.com','app.notion.com','chatgpt.com','cloud-local-task-dashboard.pages.dev'].includes(u.hostname)))throw Error();
  return u.href;
 }catch{throw Error('invalid_packet_url');}
}
export function normalizePacket(a:Record<string,unknown>,now=Date.now()):Packet{
 const lane=text(a.lane,20) as Lane, canonicalId=text(a.canonicalId,256), eventId=text(a.eventId,150);
 const verifiedAt=time(a.verifiedAt),inventoryAt=time(a.inventoryAt),label=text(a.label,140);
 if(!Object.hasOwn(lanes,lane)||!canonicalId||!eventId||!label||!verifiedAt||Date.parse(verifiedAt)>now+300000)throw Error('invalid_decision_packet');
 const inventory=text(a.inventory,20) as Inventory;
 if(!['available','negotiating','ended','unknown'].includes(inventory))throw Error('invalid_packet_inventory');
 const broker=text(a.broker,90),replyUrl=link(a.replyUrl,'mail');
 if(inventory!=='unknown'&&(!inventoryAt||!broker||!replyUrl||Date.parse(inventoryAt)>Date.parse(verifiedAt)))throw Error('missing_inventory_evidence');
 const amount=(x:unknown)=>typeof x==='number'&&Number.isFinite(x)&&x>0&&x<=1000000?x:null;
 return {lane,canonicalId,eventId,label,verifiedAt,inventory,inventoryAt,broker,replyUrl,documentsUrl:link(a.documentsUrl,'private'),analysisUrl:link(a.analysisUrl,'private'),sourceUrl:link(a.sourceUrl,'web'),note:text(a.note,220),blocking:text(a.blocking,280),priceMan:amount(a.priceMan),offerMan:amount(a.offerMan)};
}
export async function putDecisionPacket(db:D1Database,a:Record<string,unknown>){
 const p=normalizePacket(a);
 const payload=JSON.stringify(p);
 await db.prepare('INSERT INTO property_decision_packets(event_id,canonical_id,lane,verified_at,payload) VALUES(?,?,?,?,?) ON CONFLICT(event_id) DO NOTHING').bind(p.eventId,p.canonicalId,p.lane,p.verifiedAt,payload).run();
 const row=await db.prepare('SELECT payload FROM property_decision_packets WHERE event_id=?').bind(p.eventId).first<{payload:string}>();
 if(row?.payload!==payload)throw Error('decision_event_conflict');
 return {eventId:p.eventId,canonicalId:p.canonicalId,lane:p.lane,verifiedAt:p.verifiedAt,saved:true};
}
export async function listDecisionPackets(db:D1Database){
 const r=await db.prepare(`SELECT payload FROM (SELECT payload,ROW_NUMBER() OVER(PARTITION BY canonical_id,lane ORDER BY verified_at DESC,rowid DESC) AS rn FROM property_decision_packets) WHERE rn=1`).all<{payload:string}>();
 if(!r.success)throw Error('decision_packets_query_failed');
 return (r.results??[]).map(x=>normalizePacket(JSON.parse(x.payload)));
}
type Track=Pick<TrackerItem,'canonical_id'|'offer_status'|'grip_evidence'|'deadline_at'|'inventory_status'|'closure'|'archived'>;
export function evidenceGate(p:Packet,t:Track|undefined,now=Date.now()){
 const at=Date.parse(p.inventoryAt);
 const stopped=p.inventory==='ended'||t?.inventory_status==='ended'||!!t?.closure||!!t?.archived||t?.offer_status==='withdrawn';
 const live=!stopped&&p.inventory==='available'&&!!(p.replyUrl&&p.broker)&&Number.isFinite(at)&&at<=now&&now-at<=72*3600000;
 const ready=live&&!!(p.documentsUrl&&p.analysisUrl);
 const offer=t?.grip_evidence;
 const first=!!(offer?.stage==='first'&&offer.sent&&offer.received&&offer.rank);
 const due=t?.deadline_at?Date.parse(t.deadline_at):Infinity;
 const decision=ready&&first&&t?.offer_status==='accepted'&&!p.blocking&&due>now;
 const missing=[!live?'販売中の返信（72時間以内）':'',!p.documentsUrl?'主要資料':'',!p.analysisUrl?'HTML分析':''];
 const decisionMissing=[!first?'買付PDF・仲介受領・一番手':'',t?.offer_status!=='accepted'?'売主承諾':'',p.blocking,!(due>now)?'期限の再確認':''];
 return {ready,first,decision,stopped,missing:missing.filter(Boolean),decisionMissing:decisionMissing.filter(Boolean)};
}
const href=(u:string,title:string)=>u?'<a rel="noopener noreferrer" target="_blank" href="'+esc(u)+'">'+title+'</a>':'';
const root='/api/private-kanashin?mode=decision';
export function renderDecisionPage(packets:Packet[],tracker:Track[]|null,filter={lane:'all',view:'decision'},now=Date.now(),snapshot=false){
 const tracks=new Map((tracker??[]).map(t=>[t.canonical_id,t]));
 const rows=packets.filter(p=>filter.lane==='all'||filter.lane===p.lane)
 .map(p=>({p,t:tracks.get(p.canonicalId),g:evidenceGate(p,tracks.get(p.canonicalId),now)})).filter(x=>!x.g.stopped)
 .sort((a,b)=>Number(b.g.decision)-Number(a.g.decision)||Number(b.g.ready)-Number(a.g.ready)||b.p.verifiedAt.localeCompare(a.p.verifiedAt));
 const view=filter.view==='ready'||filter.view==='all'?filter.view:'decision';
 const visible=rows.filter(x=>view==='all'||(view==='ready'?x.g.ready:x.g.decision));
 const jst=(d:number|string)=>{const k=new Date(d);return Number.isFinite(k.getTime())?new Intl.DateTimeFormat('ja-JP',{timeZone:'Asia/Tokyo',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false}).format(k):'未確認';};
 const nav=(v:string,label:string)=>'<a '+(view===v?'class="chosen" aria-current="page" ':'')+'href="'+root+'&amp;view='+v+'&amp;lane='+encodeURIComponent(filter.lane)+'">'+label+'</a>';
 const table=visible.map(({p,t,g})=>{
  const sale=g.ready||g.missing.indexOf('販売中の返信（72時間以内）')<0?'販売中を確認':p.inventory==='available'?'回答期限切れ・要再確認':p.inventory==='negotiating'?'商談中／販売継続未確定':'販売未確認';
  return '<tr><td data-label="物件"><strong>'+esc(p.label)+'</strong><small>'+esc(lanes[p.lane])+'｜'+(p.priceMan===null?'売出未確認':p.priceMan.toLocaleString('ja-JP')+'万円')+'</small></td><td data-label="在庫・担当">'+esc(sale)+'<small>'+esc(p.broker||'担当未確認')+'｜'+esc(jst(p.inventoryAt))+'</small></td><td data-label="資料・HTML分析">'+(p.documentsUrl?'主要資料リンクあり':'資料未確認')+'<small>'+(p.analysisUrl?'HTML分析リンクあり':'HTML未完／未照合')+'</small></td><td data-label="買付・グリップ">'+esc(g.first?'一番手確認済':t?.grip_evidence.stage==='received'?'受領済・番手未確定':t?.grip_evidence.stage==='sent'?'PDF送信済・受領未確認':'買付証跡要確認')+'<small>'+esc(p.offerMan===null?'':p.offerMan+'万円（提出額）')+'</small></td><td data-label="残条件">'+esc(g.decision?'本人の購入判断のみ':g.missing.concat(g.decisionMissing).join('／'))+'<small>'+esc(p.note)+'</small></td><td data-label="根拠">'+[href(p.documentsUrl,'物件資料'),href(p.analysisUrl,'HTML分析'),href(p.replyUrl,'担当者の原文'),href(p.sourceUrl,'元広告'),href(t?.grip_evidence.sent??'','買付送信'),href(t?.grip_evidence.received??'','受領原文'),href(t?.grip_evidence.rank??'','番手原文')].filter(Boolean).join(' ')+'</td></tr>';
 }).join('');
 return '<!doctype html><html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>物件｜購入判断ボード</title><style>body{font:15px system-ui,sans-serif;margin:0;background:#f3f6fa;color:#17263d}main{max-width:1200px;margin:auto;padding:20px}h1{margin:8px 0;font-size:clamp(23px,4vw,35px)}p{line-height:1.65}nav{display:flex;flex-wrap:wrap;gap:8px;margin:17px 0}nav a,.back,button{padding:8px 12px;border:1px solid #9daec2;border-radius:9px;background:white;color:#183b66;text-decoration:none}.chosen{background:#194573;color:white}form{margin:14px 0}select,button{font:inherit;padding:7px}table{width:100%;border-collapse:collapse;background:white}th,td{padding:12px 9px;border-bottom:1px solid #d8e1ec;text-align:left;vertical-align:top}th{background:#e9eff7}a{color:#174e77}td a{display:inline-block;margin:2px 7px 4px 0}small{display:block;color:#4a5e76;margin-top:5px}.notice{padding:10px 13px;background:#fff6d5;border-radius:10px}.quiet{padding:16px;background:white;border-radius:10px} @media(max-width:760px){thead{position:absolute;clip-path:inset(50%)}table,tbody,tr,td{display:block}tr{margin:12px 0;border:1px solid #c8d5e4;border-radius:9px}td:before{content:attr(data-label);display:block;font-size:12px;color:#4a5e76}td:first-child{background:#e9eff7}}</style></head><body><main><a class="back" href="/api/private-kanashin?mode=tracker">既存の物件進捗へ</a><h1>購入判断ボード</h1><p>判断だけ <strong>'+rows.filter(x=>x.g.decision).length+'件</strong>　｜　資料・分析・在庫確認済み <strong>'+rows.filter(x=>x.g.ready).length+'件</strong>　｜　照合対象 '+rows.length+'件（銀行枠別）</p><p>'+ (snapshot?'保存時点のスナップショット。':'画面表示中は60秒ごとに最新の記録を読み直します。仲介メールは受信後、正本の照合・保存が完了してから反映。')+' 照合時刻：'+esc(jst(now))+' JST</p>'+(tracker===null?'<p class="notice">この表示では買付・番手の最新照合ができません。判断枠へ自動昇格しません。</p>':'')+'<nav>'+nav('decision','買うか判断するだけ')+nav('ready','資料・分析・在庫確認済み')+nav('all','全照合・不足確認')+'</nav><form method="get"><input name="mode" value="decision" type="hidden"><input name="view" value="'+view+'" type="hidden"><label>銀行・ジャンル <select name="lane"><option value="all">すべて</option>'+Object.entries(lanes).map(([k,v])=>'<option value="'+k+'"'+(filter.lane===k?' selected':'')+'>'+v+'</option>').join('')+'</select></label> <button>絞る・最新を表示</button></form><p>「販売中」は担当者の72時間以内の返信が必要。広告が見えるだけでは入りません。資料は主要な原本、分析は物件別HTML。買付送信・受領・一番手・売主承諾を分けます。</p>'+(table?'<table><thead><tr><th>物件・銀行</th><th>在庫と担当</th><th>資料・分析</th><th>買付・グリップ</th><th>残条件</th><th>原本リンク</th></tr></thead><tbody>'+table+'</tbody></table>':'<p class="quiet">該当なし。<a href="'+root+'&amp;view=all">全照合・不足を見る</a></p>')+'</main>'+(!snapshot?'<script>setInterval(()=>{if(document.visibilityState==="visible"&&!document.querySelector("select:focus"))location.reload()},60000)</script>':'')+'</body></html>';
}
