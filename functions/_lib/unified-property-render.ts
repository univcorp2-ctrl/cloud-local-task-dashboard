import {propertyFeedbackForm,propertyFeedbackScript,propertyFeedbackStyle} from './property-feedback-render';
import {renderInvestmentScenario,investmentScenarioScript,investmentScenarioStyle} from './investment-scenario';
import {renderEconomicProfit,economicProfitScript} from './economic-profit';
import {areaOf,matchesArea} from './property-filters';
import {cards} from './kanashin';
import {PREFS,genreOptions,structureOptions,matchesGenre,matchesStructure,type Search,type Mode} from './unified-properties';
import {directContactRef} from './property-contact-state';
type D=Record<string,unknown>;
const e=(x:unknown)=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
const val=(x:unknown)=>x===undefined||x===null||x===''?'調査中':e(x);
const num=(x:unknown,s:string)=>typeof x==='number'&&Number.isFinite(x)?x.toLocaleString('ja-JP')+s:'調査中';
const obj=(x:unknown):D=>x&&typeof x==='object'&&!Array.isArray(x)?x as D:{};
const json=(x:unknown):D=>{try{return obj(JSON.parse(String(x)))}catch{return {}}};
const link=(x:unknown,t:string)=>{try{const u=new URL(String(x));return u.protocol==='https:'&&!u.username&&!u.password?'<a class="btn" href="'+e(u.href)+'" target="_blank" rel="noopener noreferrer">'+e(t)+'</a>':''}catch{return ''}};

function driveLink(x:unknown){
 try{const u=new URL(String(x));if(u.protocol==='https:'&&!u.username&&!u.password&&['drive.google.com','docs.google.com'].includes(u.hostname))return link(u.href,'資料（Drive）')}catch{/* missing */}
 return '';
}

// Private owner page: source and human correspondence are separate evidence types.
function listingLink(x:unknown){
 try{
  const u=new URL(String(x)),h=u.hostname.toLowerCase(),path=u.pathname;
  if(u.protocol!=='https:'||u.username||u.password||!path||path==='/'||
   /^(mail|drive|docs)\.google\.com$/.test(h)||h==='app.notion.com'||h.endsWith('.notion.so')||
   /(^|\.)notion\.so$/.test(h)||/(?:^|\/)(?:message|request|mail|search|login|inbox|ask1|user|app\/exe)(?:\/|$)/i.test(path))return '';
  return link(u.href,'掲載元');
 }catch{return ''}
}
function humanContactLink(x:unknown){
 const ref=directContactRef({thread_ref:x});
 return ref?link(ref,ref.startsWith('https://mail.google.com/')?'担当者メール':'担当者メッセージ'):'';
}
function contactSlot(value:unknown){
 return '<span class="verified-contact">'+(humanContactLink(value)||'<span class="btn link-missing contact-unverified">担当者連絡・未確認</span>')+'</span>';
}
function rawAd(r:D){const raw=json(r.raw_json);return String(r.source_url??(Array.isArray(raw.links)?obj(raw.links[0]).url:null)??'')}
async function verifiedContactMap(db:D1Database,urls:string[]){
 const out=new Map<string,string>(),keys=[...new Set(urls.filter(Boolean))].slice(0,80);
 if(!keys.length)return out;
 try{
  const r=await db.prepare("SELECT source_url,thread_ref FROM send_log WHERE evidence_kind IN ('gmail_message_read','media_message_read') AND source_url IN ("+keys.map(()=>'?').join(',')+") ORDER BY COALESCE(event_at,sent_at,updated_at) DESC,record_id DESC").bind(...keys).all<D>();
  if(r.success)for(const row of r.results??[]){const k=String(row.source_url),v=String(row.thread_ref);if(!out.has(k)&&humanContactLink(v))out.set(k,v)}
 }catch{/* evidence service unavailable: never invent a link */}
 return out;
}
export async function attachVerifiedContacts(db:D1Database,rows:D[]){
 const map=await verifiedContactMap(db,rows.map(rawAd));
 return rows.map(row=>({...row,verified_contact_url:map.get(rawAd(row))}));
}

function mapLink(address:unknown){
 const a=String(address??'').trim();
 if(!a||/^(調査中|未確認|不明|住所非公開|[-—]+)$/.test(a))return '<span class="btn link-missing map-unverified">Googleマップ・住所未確認</span>';
 const q=new URL('https://www.google.com/maps/search/');q.searchParams.set('api','1');q.searchParams.set('query',a);
 return link(q.href,'Googleマップ').replace('class="btn"','class="btn map-button"');
}
function topActions(ad:unknown,drive:unknown,notion:unknown,contact?:unknown,address?:unknown){
 return '<div class="property-top-actions" aria-label="物件の原証リンク">'+(listingLink(ad)||'<span class="btn link-missing">掲載元・確認中</span>')+(driveLink(drive)||'<span class="btn link-missing">資料・未取得／照合中</span>')+mapLink(address)+contactSlot(contact)+'<button type="button" class="evidence-button" data-evidence="mail" aria-expanded="false">メール・連絡履歴 ▾</button><button type="button" class="evidence-button" data-evidence="sale" aria-expanded="false">販売状況 ▾</button>'+link(notion,'個別分析・管理')+'</div><div class="evidence-body" data-evidence-body="mail" hidden></div><div class="evidence-body" data-evidence-body="sale" hidden></div>';
}
function archiveTopActions(section:string,lead:string){
 const links=[...section.matchAll(/<a\b[^>]*\bhref="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g)].map(m=>({url:m[1].replace(/&amp;/g,'&'),label:m[2].replace(/<[^>]+>/g,'').trim()}));
 const ad=links.find(x=>/^(掲載元|物件URL|販売ページ)(?:[（(].*)?$/.test(x.label)&&listingLink(x.url));
 const docs=links.find(x=>/資料|図面|Drive|ドライブ/i.test(x.label)&&driveLink(x.url));
 // Keep original archive links intact, including any distinct secondary documents.
 const first=lead.split(/[｜|]/)[0].trim();
 const address=lead.match(/(?:所在地|住所)[：:\s]*([^｜|、。<]+)/)?.[1]?.trim()??(PREFS.some(p=>first.startsWith(p))?first:undefined);
 return topActions(ad?.url,docs?.url,undefined,undefined,address);
}

const modes:Record<Mode,string>={inventory:'全物件検索',new:'新着発掘',ranked:'過去のAI採点（参考）',discovery:'全媒体の調査候補',research:'仕入れ調査候補',review:'精査候補',archive:'かながわ信金・分析履歴'};
const banks:Record<string,string>={all:'全銀行',kanashin:'かながわ信金',shizuoka:'静岡銀行',jfc:'日本政策金融公庫',resona:'りそな銀行',yokohama:'横浜銀行',chiba:'千葉銀行',shichijushichi:'七十七銀行',kobe:'神戸信金',asuka:'あすか信組',kiraboshi:'きらぼし銀行',gunma:'群馬銀行',tochigi:'栃木銀行',ashikaga:'足利銀行',kanashin_db:'かながわ信金（DB記録）'};
const srcs:Record<string,string>={all:'全ソース',notion:'Notion',muse:'Muse',terass:'TERASS',terass_house:'TERASS戸建',cgs:'CGS',estateboard:'EstateBoard',daiwa:'大和ハウス',ai_observation:'AI共通取込',ranking:'AIランキング'};
const url=(f:Search,p:Partial<Search>={})=>'?'+new URLSearchParams(Object.fromEntries(Object.entries({...f,page:1,...p}).filter(([,v])=>v!==undefined).map(([k,v])=>[k,String(v)]))).toString();
const opts=(o:Record<string,string>,selected:string)=>Object.entries(o).map(([k,v])=>'<option value="'+e(k)+'"'+(k===selected?' selected':'')+'>'+e(v)+'</option>').join('');
const metric=(k:string,v:string)=>'<div><span>'+e(k)+'</span><b>'+v+'</b></div>';
const detail=(k:string,v:unknown)=>'<p><strong>'+e(k)+'：</strong>'+val(v)+'</p>';
const css=String.raw`.top-new-nav{margin:10px 0;display:flex;gap:8px}.top-new-nav a{flex:1;min-height:48px;font-weight:700;font-size:16px}.top-new-nav #top-new-only{border:2px solid #17665b}.follow-overdue{color:#9e2424;background:#fff2ef;padding:8px;border-radius:6px;font-weight:700}.property-top-actions{display:flex;flex-wrap:wrap;align-items:center;gap:5px;margin:3px 0 10px}.property-top-actions .btn,.property-top-actions button{flex:0 0 auto;min-width:0;max-width:100%;min-height:32px;padding:3px 8px;font-size:12px;text-align:center;line-height:1.25;white-space:normal;border-radius:5px}.property-top-actions .map-button{min-height:44px;padding:5px 10px;display:inline-flex;align-items:center}.property-top-actions .link-missing.contact-unverified{color:#9e2424;background:#fff2ef}.property-top-actions .link-missing{color:#68766e;background:#f1f3f1;cursor:default}.property-top-actions button[aria-expanded=true]{background:#e3f0ea}.evidence-body:not([hidden]){border:1px solid #d7dfd9;border-radius:7px;padding:8px;margin:0 0 10px}.evidence-body a{display:inline-flex;align-items:center;min-height:44px;padding:4px 8px;margin:2px 4px 2px 0;border:1px solid #a9bdb5;border-radius:6px;color:#16554b}.evidence-body p{margin:4px 0}.market-panel .market-group{border:1px solid #d7dfd9;border-radius:8px;padding:0 9px;margin:9px 0}.market-panel summary{min-height:44px;align-content:center}.market-scroll{overflow-x:auto;max-width:100%;margin:8px 0}.market-table{font-variant-numeric:tabular-nums;min-width:720px}.market-table th,.market-table td{vertical-align:top;white-space:nowrap}.market-table small{display:block}.market-exits{min-width:0;table-layout:fixed}.market-exits th,.market-exits td{white-space:normal;overflow-wrap:anywhere}.market-exits th:first-child{width:24%}.market-exits th:last-child{width:19%}.market-note{margin:0;padding:0;border:0;font-size:12px}.market-note summary{min-height:0}.market-note[open]{overflow-wrap:anywhere}.market-table .btn{min-height:44px;font-size:12px;padding:5px 8px}*{box-sizing:border-box}[hidden]{display:none!important}body{margin:0;color:#213631;background:#f6f5ef;font:15px/1.6 system-ui,sans-serif}.wrap{max-width:860px;margin:auto;padding:14px}.card,.box,.pf{background:#fff;border:1px solid #d7dfd9;border-radius:10px;padding:14px;margin:12px 0;overflow-wrap:anywhere}h1{font-size:25px;margin:0}h2{font-size:18px;margin:8px 0}h3{font-size:15px}p{margin:7px 0}.sub,small,.sm{font-size:13px;color:#52635d}.ch,.tabs,.links,.favbar{display:flex;gap:8px;flex-wrap:wrap;align-items:center}.tabs a,.btn,button{display:inline-flex;align-items:center;justify-content:center;border:1px solid #a9bdb5;background:#fff;color:#16554b;border-radius:7px;padding:8px 12px;min-height:44px;text-decoration:none;font:inherit;cursor:pointer}.tabs a[aria-current=true],button.primary{background:#17665b;color:white;border-color:#17665b}.favb{font-size:23px;width:44px;padding:0}.favb[aria-pressed=true]{color:#9a6500;background:#fff2ce}.tier,.hzb,.no2{display:inline-block;padding:4px 8px;border-radius:5px;font-size:13px;font-weight:bold;background:#e7eee8}.tier{color:#79561a;background:#fff3ce}.kpis{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:7px;margin:12px 0}.kpis div{background:#e9f0e8;padding:9px;border-radius:6px}.kpis span{font-size:12px;display:block;color:#52635d}.kpis b{font-size:19px;display:block} .score-detail{margin:0 0 10px;border:1px solid #b4c0b8;border-radius:8px;padding:0 8px}.score-detail summary{display:flex;align-items:center;gap:8px;flex-wrap:wrap;min-height:44px}.score-detail strong{font-size:14px;font-variant-numeric:tabular-nums;white-space:nowrap}.score-meter{display:block;width:100%;height:5px;border-radius:99px;background:#e6eae7;overflow:hidden}.score-meter.total{flex:1 1 45px;width:auto;max-width:112px;height:7px}.score-meter i{display:block;height:100%;border-radius:99px}.score-meter.missing{background:repeating-linear-gradient(135deg,#e7ebe8 0 4px,#f5f6f5 4px 8px)}.score-detail .score-metrics{table-layout:fixed;font-size:12px}.score-metrics th{width:48%;font-weight:500;background:transparent}.score-metrics th,.score-metrics td{border:0;border-bottom:1px solid #e7ebe8;padding:4px 3px}.score-value{display:block;text-align:right;font-size:11px;font-variant-numeric:tabular-nums;line-height:1.3;margin-bottom:3px}.score-detail h3{font-size:12px;margin:8px 0 2px}.score-detail summary{gap:6px}.score-detail .score-rank,.score-detail .score-hint{font-size:11px!important}.excluded-card{display:none!important}.excludeb,.evidence-button{font-size:12px;min-height:44px}.excluded-row{display:flex;align-items:center;justify-content:space-between;gap:8px}.evidence-body{font-size:13px;white-space:pre-wrap;overflow-wrap:anywhere}.score-detail .score-rank,.score-detail .score-hint{font-size:13px}.score-detail .score-hint{margin-left:auto}.score-detail .score-hint:after{content:' ▾'}.score-detail[open] .score-hint:after{content:' ▴'}.score-detail table{margin:6px 0}details{margin:10px 0;border-top:1px solid #dbe1db;padding-top:8px}summary{font-weight:bold;cursor:pointer;color:#17665b}.grid{display:grid;grid-template-columns:1fr 1fr;gap:8px}.grid label{display:block;font-size:13px;font-weight:bold}.grid select,.grid input{width:100%;min-height:44px;border:1px solid #b4c0b8;border-radius:6px;padding:6px;font:inherit;font-size:16px;background:white}.area-quick{display:flex;flex:0 0 100%;gap:5px;overflow-x:auto;scrollbar-width:thin;white-space:nowrap}.area-quick a{display:inline-flex;align-items:center;justify-content:center;min-height:44px;padding:4px 9px;font-size:13px;border:1px solid #a9bdb5;border-radius:7px;background:#fff;color:#16554b;text-decoration:none;flex-shrink:0}.area-quick a[aria-current=true]{background:#17665b;color:#fff;border-color:#17665b}.favbar{position:sticky;top:0;z-index:5;background:#f6f5ef;padding:6px 0;transition:transform .18s ease,visibility 0s}.favbar.favbar-hidden{transform:translateY(calc(-100% - 2px));visibility:hidden;pointer-events:none;transition:transform .18s ease,visibility 0s .18s}@media(prefers-reduced-motion:reduce){.favbar,.favbar.favbar-hidden{transition:none}}.tablewrap{overflow:auto}table{border-collapse:collapse;width:100%;font-size:13px}th,td{border:1px solid #d7dfd9;padding:6px;text-align:left}th{background:#e9f0e8}.hidden-by-fav{display:none!important}.tA{color:#146c4e;background:#d8f1dc}.tB{background:#fff1be}.tX{background:#f6d9d9;color:#8d2626}@media(max-width:480px){.wrap{padding:10px}.grid{grid-template-columns:1fr 1fr}.kpis b{font-size:17px}.card{padding:11px}}`;

function evidenceRows(value:unknown, kind:string){
 const rows=Array.isArray(value)?value.map(obj).filter(x=>Object.keys(x).length):[];
 if(!rows.length)return '<p class="sub">個別事例未取得・原本リンク未確認（0件とは断定しない）</p>';
 return '<div class="market-scroll" tabindex="0" aria-label="'+e(kind)+'"><table class="market-table"><thead><tr><th>物件・所在地</th><th>価格</th><th>利回り</th><th>土地／建物</th><th>築年・駅徒歩</th><th>事例日・取得日</th><th>情報源</th></tr></thead><tbody>'+rows.map(c=>'<tr><td>'+val(c.name??c.address)+(c.name&&c.address?'<small>'+val(c.address)+'</small>':'')+'</td><td>'+num(c.price_man,'万円')+'</td><td>'+num(c.gross_yield,'%')+'</td><td>'+num(c.land_m2,'㎡')+'／'+num(c.building_m2,'㎡')+'</td><td>'+num(c.built_year,'年')+'／'+num(c.walk_min,'分')+'</td><td>'+val(c.event_date)+'<small>'+val(c.fetched_at)+'</small></td><td>'+val(c.source)+'<small>'+ (link(c.source_url,'原本を開く')||'原本URL未確認')+'</small></td></tr>').join('')+'</tbody></table></div>';
}
function exitRow(label:string, value:unknown){
 const t=typeof value==='string'?value:'';
 const price=t.match(/([\d,]+(?:\.\d+)?)\s*万(?:円)?で売却/)?.[1]??(label==='解体・土地売却'?t.match(/=\s*([\d,]+(?:\.\d+)?)\s*万/)?.[1]:undefined);
 const gain=t.match(/([+＋−－-]\s*[\d,]+(?:\.\d+)?)\s*万/)?.[1];
 return '<tr><th scope="row">'+e(label)+'</th><td>'+(price?e(price)+'万円':'調査中')+'</td><td>'+(gain?e(gain)+'万円':'調査中')+'</td><td><details class="market-note"><summary>根拠</summary>'+val(value)+'</details></td></tr>';
}
function marketPanel(raw:D,exit:D,valuation:D){
 const comps=obj(raw.comparables);
 return '<details class="market-panel"><summary>③ 積算・相場・売却出口</summary><div class="kpis">'+metric('積算（既存値）',typeof raw.sekisan_man==='number'?num(raw.sekisan_man,'万円'):val(raw.sekisan_man))+metric('割安度',val(exit['割安度']))+'</div>'+
 '<details class="market-group"><summary>売出事例一覧</summary><p class="sub">'+val(raw.market_listing)+'</p>'+evidenceRows(comps.listing,'売出事例')+'</details>'+
 '<details class="market-group"><summary>成約事例一覧</summary><p class="sub">'+val(raw.market_contract)+'</p>'+evidenceRows(comps.contract,'成約事例')+'</details>'+
 '<details class="market-group"><summary>公的取引・土地価値の根拠</summary>'+evidenceRows(comps.land,'公的取引・土地事例')+'</details>'+
 '<h3>売却試算（既存値・未検証）</h3><div class="market-scroll" tabindex="0" aria-label="売却試算"><table class="market-table market-exits"><thead><tr><th>出口</th><th>売却額</th><th>概算差額</th><th>詳細</th></tr></thead><tbody>'+exitRow('即売',exit['即売却']??raw.sale_now)+exitRow('3年後',exit['3年後売却']??raw.sale_3y)+exitRow('解体・土地売却',exit['土地値売却']??raw.sale_land)+'</tbody></table></div><details class="market-group"><summary>出口案・前提</summary>'+val(exit['出口3案']??valuation['おすすめの出口'])+'</details><p class="sub">既存試算は原証・算式の再検証前。売出と成約を分離し、同じ土地出口の試算は独立した出口とみなさない。</p></details>';
}

const axes:[string,number][]=[['エリア',22],['融資評価',20],['利回り割安度',16],['土地出口',16],['決算書への影響',15],['融資期間・残債利回り',11]];
function scoreMeter(v:unknown,max:number,total=false){
 const cls='score-meter'+(total?' total':'');
 if(typeof v!=='number'||!Number.isFinite(v)||v<0||v>max)return '<span class="'+cls+' missing" role="img" aria-label="未確認"></span>';
 const pct=Math.round(v/max*1000)/10,h=pct*1.2;
 return '<span class="'+cls+'" role="meter" aria-valuemin="0" aria-valuemax="'+max+'" aria-valuenow="'+v+'" aria-label="'+v+' / '+max+'"><i style="width:'+pct+'%;background:linear-gradient(90deg,hsl('+Math.max(0,h-6).toFixed(1)+',78%,47%),hsl('+Math.min(120,h+6).toFixed(1)+',72%,35%))"></i></span>';
}
function scorePanel(total:unknown,rank:unknown,raw:D,legacy=false){
 const valid=typeof total==='number'&&Number.isFinite(total)&&total>=0&&total<=100;
 const preliminary=raw.preliminary===true;
 const scores=obj(raw.scores),gates=Array.isArray(raw.score_gates)?raw.score_gates:[];
 const rows=axes.map(([k,max])=>{const a=scores[k],ok=Array.isArray(a)&&typeof a[0]==='number'&&Number.isFinite(a[0])&&a[0]>=0&&a[0]<=max&&a[1]===max;return '<tr><th scope="row">'+e(k)+'</th><td><span class="score-value">'+(ok?num(a[0],'')+' / '+max:'未確認 / '+max)+'</span>'+scoreMeter(ok?a[0]:null,max)+'</td></tr>'}).join('');
 const angleNames=['決算書・格付け','売りやすさ・流動性','収益力','融資の付きやすさ','土地値','立地'];
 const angles=obj(raw.angles);
 const angleRows=angleNames.map(k=>{const a=obj(angles[k]),v=a.score;return '<tr><th scope="row">'+e(k)+'</th><td><span class="score-value">'+(typeof v==='number'&&Number.isFinite(v)&&v>=0&&v<=100?num(v,'')+' / 100':'未確認')+'</span>'+scoreMeter(v,100)+'</td></tr>'}).join('');
 return '<details class="score-detail"><summary><strong>'+(valid?(preliminary?'暫定 ':'総合 ')+num(total,'点')+' / 100':'総合 未採点')+'</strong>'+scoreMeter(total,100,true)+'<span class="score-rank">'+(preliminary?'暫定ランク '+val(rank):rank?(legacy?'旧判定 ':'ランク ')+val(rank):'ランク未確認')+'</span><span class="score-hint">評価内訳</span></summary><div class="tablewrap"><table class="score-metrics"><tbody>'+rows+'</tbody></table></div><h3>各角度の100点評価</h3><div class="tablewrap"><table class="score-metrics"><tbody>'+angleRows+'</tbody></table></div><p class="sub">元の採点結果のみ表示。総合点には補正・減点が反映され、内訳の合計と一致しない場合があります。'+(legacy?'旧保存分析の判定は数値採点とは別です。':'')+'</p>'+(preliminary?'<p class="sub"><strong>暫定採点・正式推薦ではありません。</strong> 不足：'+e(Array.isArray(raw.missing)?raw.missing.join('／'):'確認中')+'。前提：'+e(raw.score_assumptions)+'</p>':'')+(gates.length?'<p><strong>補正・減点</strong></p>'+gates.map(g=>'<p class="sub">'+e(g)+'</p>').join(''):'')+'</details>';
}

const cleanText=(v:unknown)=>typeof v==='string'?v.normalize('NFKC').trim():'';
const validText=(v:unknown)=>{const t=cleanText(v);return t&&!/^(?:不明|未取得|調査中|未確認|なし|[-—]+)$/.test(t)?t:''};
const positiveNumber=(v:unknown)=>{if(typeof v!=='number'&&!(typeof v==='string'&&/^\d+(?:\.\d+)?$/.test(v.trim())))return null;const n=Number(v);return Number.isFinite(n)&&n>0?n:null};
const exactUnit=(v:unknown,regex:RegExp)=>{const m=cleanText(v).match(regex);return m?positiveNumber(m[1].replace(/,/g,'')):null};
const fmtTitleNum=(n:number)=>n.toLocaleString('ja-JP',{maximumFractionDigits:1});
export function propertyTitle(r:D,year=new Date().getUTCFullYear()){
 const raw=json(r.raw_json);
 const name=validText(r.name)||'物件名調査中';
 const station=validText(r.station)||validText(raw.station);
 const walk=typeof r.walk_min==='number'&&Number.isInteger(r.walk_min)&&r.walk_min>=0&&r.walk_min<=180?r.walk_min:null;
 let access='駅徒歩調査中';
 if(/バス|停留所|バス停/.test(station))access=station+'（バス便）';
 else if(/徒歩\s*\d+\s*分/.test(station))access=station.replace(/^路線未取得\s*/,'');
 else if(walk!==null&&station)access=station+' 徒歩'+walk+'分';
 else if(walk!==null)access='駅名調査中 徒歩'+walk+'分（DB記録）';
 else if(station)access=station+' 徒歩調査中';
 const built=positiveNumber(r.built_year);
 const ageText=validText(r.built_text)||validText(raw.built);
 let age='築年数調査中';
 if(built!==null&&Number.isInteger(built)&&built>=1800&&built<=year)age='築約'+(year-built)+'年（'+built+'年築）';
 else if(/^(?:築\s*\d+\s*年|新築)$/.test(ageText))age=ageText;
 else {const y=ageText.match(/^(\d{4})年(?:\d{1,2}月)?(?:築)?$/);if(y&&Number(y[1])>=1800&&Number(y[1])<=year)age='築約'+(year-Number(y[1]))+'年（'+y[1]+'年築）';}
 const structure=validText(r.structure)||validText(raw.structure)||'構造調査中';
 const land=positiveNumber(r.land_m2)??exactUnit(raw.land,/^(?:土地(?:面積)?\s*)?([\d,.]+)\s*(?:m2|m²|平米)$/i);
 const price=positiveNumber(r.price_man)??exactUnit(r.price_text??raw.price,/^([\d,.]+)\s*万円$/);
 const unit=land!==null&&price!==null?price* (400/121)/land:null;
 return [name,access,age,structure,land!==null?'土地'+fmtTitleNum(land*(121/400))+'坪（'+fmtTitleNum(land)+'㎡）':'土地面積調査中',unit!==null?'売価坪単価'+fmtTitleNum(unit)+'万円/坪':'坪単価調査中'].join('｜');
}
function archiveTitle(c:ReturnType<typeof cards>[number]){
 const lead=c.lead.normalize('NFKC');
 const station=lead.match(/[^｜|、。]*(?:駅|バス停)[^｜|、。]*徒歩\s*\d+\s*分/)?.[0]?.trim();
 const built=lead.match(/築\s*\d+\s*年|(?:18|19|20)\d{2}年築/)?.[0];
 const structure=lead.match(/軽量鉄骨|鉄骨鉄筋コンクリート|鉄筋コンクリート|木造|鉄骨|SRC|RC/)?.[0];
 const land=lead.match(/土地(?:面積)?\s*([\d,.]+)\s*(?:m2|m²|平米)/i)?.[1];
 const price=Object.entries(c.metrics).find(([k])=>/^(?:価格|売出価格|物件価格)$/.test(k))?.[1];
 return propertyTitle({name:c.name,station,built_text:built,structure,land_m2:land?.replace(/,/g,''),price_text:price});
}

function liveMarketPanel(){
 return '<details class="market-panel" data-live-market><summary>市場分析：需給・滞留・売出／成約事例</summary><div data-market-output aria-live="polite">開くと統一DBから取得します。</div><button type="button" data-market-reload>最新事例を再取得</button></details>';
}

function motozukeBar(raw:D){
 const notion=obj(raw.notion);
 const co=cleanText(raw['掲載会社商号']??raw['sender.companyName']??raw.company_name??notion['元付会社']??notion['仲介会社']??notion['会社名']);
 const tx=cleanText(raw['取引態様']??raw.transactionCondition);
 const tel=cleanText(raw['元付電話']??raw['sender.companyTel']??raw['sender.tel']??raw.company_contactPhone??raw.company_mainPhone??notion['電話番号']);
 const mail=cleanText(raw['元付メール']??raw['sender.email']??raw.company_contactEmail??raw.company_mainEmail??notion['メールアドレス']);
 const fax=cleanText(raw['元付FAX']??raw.company_contactFax);
 const person=cleanText(raw['元付担当者']??raw.company_propertyContactName??notion['担当者']);
 const draw=cleanText(raw['販売図面有無']??(raw.hasDrawing===true?'あり':''));
 if(!co&&!tel&&!mail)return '';
 const parts=[co?e(co)+(tx?'（'+e(tx)+'）':''):'',person?'担当:'+e(person):'',tel?'<a href="tel:'+e(tel.replace(/[^0-9+]/g,''))+'">TEL:'+e(tel)+'</a>':'',mail?'Email:'+e(mail):'',fax?'FAX:'+e(fax):'',draw?'図面:'+e(draw):''].filter(Boolean);
 return '<p class="sub" style="background:#f3f7f5;padding:6px 8px;border-radius:6px;border:1px solid #d7dfd9"><strong>元付連絡先：</strong>'+parts.join(' ｜ ')+'</p>';
}

function card(r:D,i:number){
 const raw=json(r.raw_json),fmt=obj(raw.fmt),loan=obj(fmt.loan2),age=obj(fmt.age),exit=obj(fmt.exit),fin=obj(fmt.fin),valuation=obj(raw.valuation);
 const legacyId=String(r.source)+':'+String(r.id),id=String(r.canonical_id??legacyId),favSource=r.source==='ranking'&&!r.matched_source_id?'ranking':'property',favId=String(r.matched_source_id??r.id),name=r.name||'名称調査中';
 const firstLink=Array.isArray(raw.links)?obj(raw.links[0]).url:null;
 const source=srcs[String(r.source)]??String(r.source);
 const bank=r.bank??loan['②打診すべき銀行']??raw.loan;
 const state=r.source==='ranking'?'既存AI評価・原証再確認':'精査前・HOLD';
 const newLabel=r.first_seen?'初回取込 '+e(r.first_seen):'';
 return '<section class="card" data-key="'+e(id)+'"><h2>'+e(propertyTitle(r))+'</h2>'+(typeof r.verified_discount_pct==='number'?'<p><strong>成約比較の割安率：'+num(r.verified_discount_pct,'%')+'</strong></p>':'')+topActions(r.source_url??firstLink,r.drive_url??raw.drive_url??obj(raw.notion)['Driveフォルダ'],r.notion_page,r.verified_contact_url,r.address)+propertyFeedbackForm('property')+motozukeBar(raw)+liveMarketPanel()+scorePanel(r.score,r.rank,r.preliminary_json?json(r.preliminary_json):raw)+'<div class="ch"><button class="favb" data-fav="'+e(id)+'" data-legacy-fav="'+e(legacyId)+'" data-source-id="'+e(favId)+'" data-source="'+e(favSource)+'" aria-pressed="false" title="お気に入り">☆</button><span class="no2">'+i+'</span><span class="tier">'+e(state)+'</span><span class="tier">'+(r.rank?'既存ランク '+val(r.rank):'ランク未登録')+'</span><span class="hzb">'+val(r.hazard)+'</span></div><p class="sub">'+val(r.address)+'｜'+val(r.station)+(r.walk_min!=null?' 徒歩 '+num(r.walk_min,'分'):'')+'｜'+val(r.structure)+' '+(r.built_text?val(r.built_text):num(r.built_year,'年築'))+'</p><p class="sub">出典：'+e(source)+'　'+newLabel+'　最終記録 '+val(r.last_seen)+'</p><div class="kpis">'+metric('価格',r.price_text?val(r.price_text):num(r.price_man,'万円'))+metric('表面利回り',r.yield_text?val(r.yield_text):num(r.gross_yield,'%'))+metric('満室年家賃',num(r.rent_year_man,'万円'))+'</div>'+renderInvestmentScenario(r.price_man,r.built_year,r.structure)+detail('判定・販売',r.ai_status??r.sale)+detail('融資候補（承認なし）',bank)+detail('注意事項',r.top_risk??raw.topRisk)+detail('AI調査原証・確認範囲',obj(raw.observation).evidenceNote)+detail('名寄せ',r.identity_state==='exact_ad'?'広告固有ID一致・'+String(r.ad_rows??1)+'原行':r.identity_state==='linked'?'ランキングと元データ照合済':r.identity_state==='confirmed_target'?'Notion確認済正本':r.identity_state==='conflict_hold'?'矛盾あり・統合保留':r.identity_state==='unresolved'||r.identity_state==='unresolved_source'?'物理同一性は未確定・独立保存':r.identity_state)+'<details><summary>① 物件詳細・総事業費・指値</summary>'+detail('種別',r.genre)+detail('採点出典',r.source==='ranking'?'既存AI公開採点世代':r.preliminary_json?'共通採点式の暫定（原証不足）':r.score!=null?'既存Notion同期点数':'未採点・原証確認待ち')+detail('残耐用年数',age['表示'])+detail('土地面積',r.land_m2??raw.land)+detail('建物面積',r.building_m2??raw.building)+detail('戸数',r.units)+detail('総事業費・必要指値',obj(raw.nego).note)+'</details><details><summary>② 銀行別融資・返済余力</summary>'+detail('想定融資',raw.loan??bank)+detail('融資選定根拠',loan['選定の視点'])+detail('返済余力・年間CF',raw.cf??fin['手残り（元金返済後・税引前）'])+detail('かながわ信金固有式','保存分析タブ参照。新規物件の個別条件は調査中。')+'</details>'+marketPanel(raw,exit,valuation)+renderEconomicProfit(raw)+'<details><summary>④ リスク・資料・次の一手</summary>'+detail('再建築',r.rebuild_ok)+detail('ハザード',r.hazard)+detail('資料段階',r.pipeline)+detail('未確認',Array.isArray(fmt.missing)?fmt.missing.join('／'):null)+detail('18%指値検討（未送信・要確認）',obj(raw.offer18).target_man)+detail('賃料根拠・条件',obj(raw.offer18).note)+detail('次の一手',r.next_action)+'</details></section>';
}
export function archiveRows(html:string,f:Search,archiveId?:string,baseHtml=html){
 const selected=cards(html).filter(c=>archiveId?c.id===archiveId:matchesArea(f.area,areaOf(c.name))&&(!f.q||c.name.includes(f.q))&&matchesGenre(f.genre,c.name,c.name)&&matchesStructure(f.structure,c.lead));
 const set=new Set(selected.map(c=>c.id));const byId=new Map(selected.map(c=>[c.id,c]));
 const sections=[...html.matchAll(/<section\b([^>]*\bdata-key="([^"]+)"[^>]*)>([\s\S]*?)<\/section>/g)].filter(m=>set.has(m[2])).map(m=>{const c=byId.get(m[2])!;const originalTitle=m[3].match(/<h2\b[^>]*>[\s\S]*?<\/h2>/)?.[0];const title='<h2>'+e(archiveTitle(c))+'</h2>';const actions=archiveTopActions(m[0],c.lead)+propertyFeedbackForm('property')+liveMarketPanel()+scorePanel(null,c.tier,{},true)+renderEconomicProfit();return originalTitle?m[0].replace(originalTitle,'').replace(/^<section\b[^>]*>/,tag=>tag+title+actions):m[0].replace(/^<section\b[^>]*>/,tag=>tag+title+actions)});
 const signatureInputs=Object.fromEntries([...baseHtml.matchAll(/<section\b([^>]*\bdata-key="([^"]+)"[^>]*)>([\s\S]*?)<\/section>/g)].map(m=>[m[2],m[0]]));
 return {total:sections.length,body:sections.slice((f.page-1)*25,f.page*25).join(''),signatureInputs};
}

export function archiveEvidenceStatus(row?:D){
 if(row?.reason==='sold')return '成約確認済・履歴のみ'+(row.observed_at?'｜根拠確認 '+String(row.observed_at):'');
 if(row?.reason==='listing_ended')return '掲載終了・成約未確認・履歴のみ'+(row.observed_at?'｜根拠確認 '+String(row.observed_at):'');
 if(row?.result==='review'||row?.result==='ended')return '販売状況は要確認（リンク不通等のみでは成約・売止め未確認）'+(row.checked_at?'｜照会 '+String(row.checked_at):'');
 if(row?.result==='active')return '掲載観測あり・現在の売主在庫は未確認'+(row.checked_at?'｜観測 '+String(row.checked_at):'');
 return '保存分析・現在の販売状況は未確認';
}
export async function linkArchiveIdentity(db:D1Database,archive:{total:number;body:string;signatureInputs?:Record<string,string>}){
 const sections=[...archive.body.matchAll(/<section\b([^>]*\bdata-key="([^"]+)"[^>]*)>([\s\S]*?)<\/section>/g)];
 const entries=sections.map(m=>({id:m[2],whole:m[0],urls:[...m[3].matchAll(/<a\b[^>]*\bhref="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g)].filter(a=>/掲載元|物件URL|販売ページ/.test(a[2].replace(/<[^>]+>/g,''))).map(a=>a[1].replace(/&amp;/g,'&')).filter(u=>u.startsWith('https://'))}));
 const urls=[...new Set(entries.flatMap(x=>x.urls))].slice(0,80);let hits:D[]=[];
 if(urls.length){const r=await db.prepare("SELECT property_id,canonical_id,source,source_url FROM v_property_identity WHERE source_url IN ("+urls.map(()=>'?').join(',')+") AND retired_alias=0 AND identity_state IN ('exact_ad','confirmed_target')").bind(...urls).all<D>();if(!r.success)throw Error('archive_identity_query');hits=r.results??[]}
 const canonicalIds=[...new Set(hits.map(h=>String(h.canonical_id)))].slice(0,80);
 const states=canonicalIds.length?await db.prepare("SELECT q.canonical_id,a.reason,a.observed_at,c.result,c.checked_at FROM (SELECT DISTINCT canonical_id FROM v_property_identity WHERE canonical_id IN ("+canonicalIds.map(()=>'?').join(',')+")) q LEFT JOIN property_listing_archive a ON a.canonical_id=q.canonical_id LEFT JOIN property_listing_check_state c ON c.canonical_id=q.canonical_id").bind(...canonicalIds).all<D>():{success:true,results:[]};
 if(!states.success)throw Error('archive_state_query');
 const stateMap=new Map((states.results??[]).map(s=>[String(s.canonical_id),s]));
 const scoreIds=entries.map(x=>'archive:'+x.id);
 const scores=scoreIds.length?await db.prepare("SELECT property_id,source_row_hash,total_score,rank,score_json FROM property_preliminary_scores WHERE formula_sha='c76284c9d92c6a7ab55593a0f5d117764dd74e14' AND property_id IN ("+scoreIds.map(()=>'?').join(',')+")").bind(...scoreIds).all<D>():{success:true,results:[]};
 if(!scores.success)throw Error('archive_score_read');
 const scoreMap=new Map((scores.results??[]).map(x=>[x.property_id,x]));
 const directContacts=await verifiedContactMap(db,urls);
 let linked=0;
 const body=(await Promise.all(entries.map(async x=>{const m=hits.filter(h=>x.urls.includes(String(h.source_url))),ids=new Set(m.map(h=>h.canonical_id));const chosen=ids.size===1?m.sort((a,b)=>Number(b.source==='notion')-Number(a.source==='notion')||String(a.property_id).localeCompare(String(b.property_id)))[0]:null;if(chosen)linked++;
 const key=chosen?String(chosen.canonical_id):x.id,source=chosen?'property':'archive',id=chosen?String(chosen.property_id):x.id;
 let whole=x.whole;
 const status=archiveEvidenceStatus(chosen?stateMap.get(key):undefined);
 // Do not replace the saved report or reclassify an unlinked entry.
 whole=whole.replace(/(<h2\b[^>]*>[\s\S]*?<\/h2>)/,'$1<p role="status" class="sub">'+e(status)+'</p>');
 const direct=chosen?x.urls.map(u=>directContacts.get(u)).find(Boolean):undefined;
 if(direct)whole=whole.replace(contactSlot(undefined),contactSlot(direct));
 const sig=archive.signatureInputs?.[x.id],sc=scoreMap.get('archive:'+x.id);
 if(sig&&sc){
  const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(sig))),b=>b.toString(16).padStart(2,'0')).join('');
  if(digest===sc.source_row_hash&&!/class="kpatch"/.test(whole))whole=whole.replace(/<details class="score-detail">[\s\S]*?<\/details>/,scorePanel(sc.total_score,sc.rank,json(sc.score_json),true));
 }
 return whole.replace(/\bdata-fav="[^"]+"/,'data-fav="'+e(key)+'" data-legacy-fav="'+e(x.id)+'" data-source-id="'+e(id)+'" data-source="'+source+'"');
 }))).join('');
 return {...archive,body,linked};
}

const researchStyle='.research-card{max-width:760px;margin-inline:auto}.research-card h2{font-size:1.15rem;margin:4px 0}.research-card .kpis{grid-template-columns:repeat(2,minmax(0,1fr))}.research-gate{display:inline-block;color:#76540b;background:#fff5db;border-radius:6px;padding:4px 8px;font-size:.875rem}.research-card details summary{cursor:pointer;padding:8px 0}.research-card .research-note{overflow-wrap:anywhere}';
function researchCard(r:D){
 const raw=json(r.raw_json),observation=obj(raw.observation),note=typeof observation.evidenceNote==='string'?observation.evidenceNote:'';
 const estimate=note.match(/買値上限(約)?\s*([0-9,]+(?:\.[0-9]+)?)万(?:円)?[（(]18[%％]/);
 const id=r.canonical_id??('ai_observation:'+String(r.id));
 const actual=estimate?(estimate[1]??'')+e(estimate[2])+'万円':'未算定';
 return '<section class="card research-card" data-key="'+e(id)+'" data-feedback-id="'+e(r.id)+'"><span class="research-gate">調査候補・正式推薦ではありません</span><h2>'+e(r.name??'物件名調査中')+'</h2><p class="sub">'+val(r.address)+'｜'+val(r.line)+' '+val(r.station)+(r.walk_min!=null?' 徒歩'+num(r.walk_min,'分'):' 徒歩未確認')+'</p><div class="kpis">'+metric('売出価格',num(r.price_man,'万円'))+metric('総投資18%の試算買値',actual)+'</div>'+
 '<p class="sub">オールグリーン・売主在庫はこの観測だけでは未確認。試算は仲介・売主回答ではありません。</p>'+topActions(r.source_url,r.drive_url,r.notion_page,r.verified_contact_url,r.address)+propertyFeedbackForm('property')+'<details><summary>分析と根拠</summary>'+detail('建物',r.structure)+detail('土地／建物',num(r.land_m2,'㎡')+'／'+num(r.building_m2,'㎡'))+'<p class="research-note">'+val(note)+'</p>'+detail('最終記録',r.last_seen)+'</details></section>';
}
export function renderPropertyCards(f:Search,rows:D[]){return rows.map((r,i)=>f.mode==='research'?researchCard(r):card(r,(f.page-1)*25+i+1)).join("")}
export function renderUnified(f:Search,data:{total:number;rows:D[];limit:number},stats:D[],archive?:{total:number;body:string},ui?:D){
 const total=archive?.total??data.total,pages=Math.max(1,Math.ceil(total/25)),body=archive?.body??renderPropertyCards(f,data.rows);
 const discoveryLink=f.mode==='ranked'
  ? '<p><a class="btn" href="'+e(url(f,{mode:'discovery',scored:'all',page:1}))+'">'+(f.genre==='戸建'?'戸建の調査候補':'全媒体の調査候補')+'を見る</a>　検索条件を引き継ぎ、掲載リンク付きの候補を探します。</p>'
  : f.mode==='discovery'
   ? '<p>直近14日にDBで観測し、所在地・価格・掲載リンクがある候補を、選択した並び順で最大100件表示します。販売状況・接道・融資条件は各物件の確認状況を参照してください。</p>'
   : '';
 const tabs=Object.entries(modes).map(([k,v])=>'<a href="'+e(url(f,{mode:k as Mode,scored:'all',sort:k==='new'||k==='research'?'new':'score',bank:k==='archive'?'kanashin':f.mode==='archive'?'all':f.bank,maxPrice:k==='ranked'||k==='archive'?undefined:f.maxPrice,minYield:k==='ranked'||k==='archive'?undefined:f.minYield,maxWalk:k==='ranked'||k==='archive'?undefined:f.maxWalk,rebuild:k==='ranked'||k==='archive'?undefined:f.rebuild}))+'" aria-current="'+(f.mode===k)+'">'+e(v)+'</a>').join('');
 const quickBase:Partial<Search>={bank:'all',area:'all',source:'all',genre:'',structure:'',q:'',scored:'all',sort:'score',maxPrice:undefined,minYield:undefined,maxWalk:undefined,rebuild:undefined};
 const quickItems:[string,Partial<Search>][]=[['全物件',{mode:'inventory'}],['戸建すべて',{mode:'inventory',genre:'戸建'}],['戸建1000万円以下',{mode:'inventory',genre:'戸建',maxPrice:1000}],['東京500万以下・再建築確認済',{mode:'inventory',area:'東京都',genre:'戸建',maxPrice:500,maxWalk:16,rebuild:'verified',scored:'yes',sort:'score'}],['東京500万以下・確認待ち（安い順）',{mode:'inventory',area:'東京都',genre:'戸建',maxPrice:500,maxWalk:16,rebuild:'hold',sort:'price'}],['新着すべて',{mode:'new',sort:'new'}],['新着戸建',{mode:'new',genre:'戸建',sort:'new'}]];
 const quick='<nav class="tabs" aria-label="全件・新着への直接リンク">'+quickItems.map(([label,patch])=>'<a href="'+e(url(f,{...quickBase,...patch}))+'">'+e(label)+'</a>').join('')+'</nav>';
 const all=stats.reduce((n,r)=>n+Number(r.n??0),0),active=stats.reduce((n,r)=>n+Number(r.active??0),0),fresh=stats.reduce((n,r)=>n+Number(r.new_today??0),0);
 const counts=stats.map(r=>'<tr><td>'+val(srcs[String(r.source)]??r.source)+'</td><td>'+num(r.n,'')+'</td><td>'+num(r.active,'')+'</td><td>'+num(r.new_today,'')+'</td><td>'+val(r.last_seen)+'</td></tr>').join('');

 const areaOpts=Object.fromEntries([['all','全エリア'],['other-kanto','その他関東'],...PREFS.map(p=>[p,p]),['unknown','所在地未確認']]);
 const areaQuick='<nav class="area-quick" aria-label="エリアを切り替える">'+[['all','全エリア'],['東京都','東京'],['神奈川県','神奈川'],['千葉県','千葉'],['other-kanto','その他関東']].map(([area,label])=>'<a href="'+e(url(f,{area}))+'" aria-current="'+(f.area===area)+'">'+e(label)+'</a>').join('')+'</nav>';
 const density=ui?.density==='compact'?9:ui?.density==='spacious'?20:14;const palette=ui?.theme==='highContrast'?'body{background:#fff;color:#101010}.card,.box{border-color:#666}':ui?.theme==='cool'?'body{background:#eef4fb}.kpis div{background:#e2edf9}':'';const renderedBody=ui?.details==='expanded'?body.replace(/<details\b[^>]*>/g,tag=>tag.includes('score-detail')?tag:'<details open>'):ui?.details==='collapsed'?body.replace(/<details\b[^>]*>/g,tag=>tag.includes('score-detail')?tag:'<details>'):body;
 const fsize=typeof ui?.fontSize==='number'?Math.max(14,Math.min(22,ui.fontSize)):15,w=typeof ui?.maxWidth==='number'?Math.max(640,Math.min(1200,ui.maxWidth)):860;
 const contactExportQuery=new URLSearchParams({scope:'contacts',...(f.genre?{genre:f.genre}:{}),...(f.area&&f.area!=='all'?{area:f.area}:{}),...(f.maxPrice?{maxPrice:String(f.maxPrice)}:{})}).toString();
 const gateParams=new URLSearchParams();
 for(const [key,v] of Object.entries(f)){if(v!=null&&key!=='page'&&key!=='qualified'&&key!=='pending'&&v!=='')gateParams.set(key,String(v))}
 if(f.mode!=='inventory'&&f.mode!=='new')gateParams.set('mode','inventory');
 gateParams.set('genre','戸建');if(!f.genre||f.genre!=='戸建')gateParams.delete('maxPrice');
 gateParams.set('qualified','1');
 const approvedGate='<div class="box"><strong>戸建ての正式推薦条件</strong><p>駅徒歩14分以内。販売継続の原証、再建築、法定道路への間口2m以上、市街化調整区域外、土砂レッド・イエロー、浸水、建物適法性をすべて確認。直近の比較成約3件以上を補正した価格より20%以上安く、改修・取得費込みの経費前利回り18%以上を目安にします。売出価格からの値引率と、成約比較の割安率は別です。</p>'+ (f.qualified?'<strong>根拠付きの正式推薦：'+total+'件</strong>':'<a class="btn" href="/api/private-kanashin?'+e(gateParams.toString())+'">根拠付き正式推薦だけ表示</a>')+'</div>';
 const script=economicProfitScript+investmentScenarioScript+propertyFeedbackScript+String.raw`(()=>{let fav={},server={},ready=false,only=new URLSearchParams(location.search).get('favorites')==='1',busy=false,loading=false,nextPage=2,generation=0,favoriteSignature='',moreFailed=false,exOnly=false,exReady=false,exBusy=false,excluded={},offersOnly=false,offersReady=false,offersBusy=false,offersMap={},relaysMap={};
const key='unified-property-favorites-v1',endpoint='/api/property-favorites',results=document.getElementById('property-results'),favoriteResults=document.getElementById('favorite-results'),sentinel=document.getElementById('scroll-status'),progress=document.getElementById('scroll-message'),retry=document.getElementById('scroll-retry'),status=document.getElementById('fav-sync'),toggle=document.getElementById('fav-only');
const exEndpoint='/api/property-exclusions',exToggle=document.getElementById('excluded-only'),exResults=document.getElementById('excluded-results'),exStatus=document.getElementById('excluded-sync');
const offerEndpoint='/api/property-offers',offersToggle=document.getElementById('offers-only'),offersResults=document.getElementById('offers-results');
const pages=Number(results.dataset.pages),total=Number(results.dataset.total),details=results.dataset.details;
try{fav=JSON.parse(localStorage.getItem(key)||'{}')||{};for(let i=0;i<localStorage.length;i++){const k=localStorage.key(i);if(k&&k!==key&&/kanashin.*fav/i.test(k)){const o=JSON.parse(localStorage.getItem(k)||'{}');for(const [id,v] of Object.entries(o))if(v&&!(id in fav))fav[id]=true}}}catch{}

async function loadMarket(panel,force=false){
 if(!panel||panel.dataset.loading==='1'||(!force&&panel.dataset.loaded==='1'))return;
 const card=panel.closest('section'),ref=card?.querySelector('[data-fav]'),out=panel.querySelector('[data-market-output]');
 if(!ref||!out)return;
 panel.dataset.loading='1';out.textContent='売出・成約DBを照合中…';
 const fmt=(v,u='')=>typeof v==='number'&&Number.isFinite(v)?v.toLocaleString('ja-JP')+u:'未確認';
 const append=(parent,tag,value)=>{const n=document.createElement(tag);n.textContent=value;parent.append(n);return n};
 try{
 const response=await fetch('/api/property-market-comps?'+new URLSearchParams({id:ref.dataset.sourceId||ref.dataset.legacyFav||ref.dataset.fav,source:ref.dataset.source||'archive'}),{credentials:'same-origin',cache:'no-store'});
 if(!response.ok)throw Error('query');
 const d=await response.json();out.replaceChildren();append(out,'p',d.note||'');
 if(d.status!=='ok'){panel.dataset.loaded='1';return}
 append(out,'h3','需給・掲載滞留');
 const market=d.market;
 if(!market){append(out,'p','需給・滞留：取得できませんでした。事例一覧の件数を市場件数として使いません。')}
 else {
  const w=market.window, s=market.supply, y=market.demand, a=market.duration;
  append(out,'p',w.from+' ～ '+w.through+'（日本時間・'+w.days+'日）／'+market.scope+'・同一種別'+(d.sold_broad?'（成約はその他分類・用途混在）':''));
  append(out,'p','供給：期間内に観測した掲載中 '+fmt(s.active_seen,'件')+' ｜ 公開日を確認できた新規売出 '+fmt(s.published_new,'件')+' ｜ 公開日不明で初観測 '+fmt(s.first_observed_no_publish_date,'件'));
  append(out,'p','記録媒体：'+(s.sources||'未確認')+' ｜ 最終観測 '+(s.latest_observed||'未確認')+'。DBの観測範囲であり、全市場・現在の在庫を保証しません。');
  append(out,'p','需要：確認済みREINS成約 '+fmt(y.confirmed_sold,'件')+' ｜ 掲載終了扱いの観測 '+fmt(y.ended_observed,'件')+'（成約とは別） ｜ 成約不明の終了 '+fmt(y.ended_unconfirmed,'件'));
  append(out,'p','推定需要 '+fmt(y.estimated,'件')+' ｜ 同じ期間・対象で重複を除ける場合のみ「成約確認＋成約不明の終了×50%」。成約DBの市区町村内最新 '+(y.latest_city_sale||'未確認')+'。');
  append(out,'p','掲載滞留：公開日→最終観測 平均 '+fmt(a.initial_date_mean_days,'日')+'（'+fmt(a.initial_date_n,'件')+'） ｜ 公開日不明の初観測→最終観測の下限 平均 '+fmt(a.observed_lower_mean_days,'日')+'（'+fmt(a.observed_lower_n,'件')+'）。売却に要した日数とは異なります。');
  append(out,'p','90日以上の滞留：公開日基準 '+fmt(a.known_over_90,'件')+' ｜ 観測下限で90日以上 '+fmt(a.observed_over_90,'件')+'。売出日から成約日までの実日数は未確認。');
 }

 for(const [label,rows] of [['売出事例（登録情報）',d.listing],['成約事例（REINS）'+(d.sold_broad?'・その他分類／用途混在':''),d.sold]]){
  append(out,'h3',label+' '+rows.length+'件');
  const summary=d.price_samples?.[label.startsWith('成約')?'sold':'listing'];
  if(summary?.n)append(out,'p','表示事例の坪単価：25%点 '+fmt(summary.p25,'万円/坪')+' ｜ 中央値 '+fmt(summary.median,'万円/坪')+' ｜ 75%点 '+fmt(summary.p75,'万円/坪')+'（'+fmt(summary.n,'件')+'。絞った事例の統計で、市場全体の相場ではありません）');
  if(!rows.length){append(out,'p','一致する事例なし。別種別や他地域で補いません。');continue}
  const dates=rows.map(r=>r.event_date).filter(Boolean).sort();
  if(dates.length){append(out,'p','表示事例の日付：'+dates[0]+' ～ '+dates[dates.length-1]+(label.startsWith('成約')?'（成約日。最新市場を保証しません）':'（DB観測日）'));if(label.startsWith('成約')&&Date.now()-Date.parse(dates[dates.length-1])>90*86400000)append(out,'p','注意：表示成約事例の最新日が90日超前です。追加調査が必要です。');}
  const wrap=document.createElement('div');wrap.className='market-scroll';wrap.tabIndex=0;out.append(wrap);
  const table=document.createElement('table');table.className='market-table';wrap.append(table);
  const head=table.createTHead().insertRow();for(const h of ['所在地・種別','価格','土地／建物','坪単価・分母','築年・構造','駅徒歩','利回り','日付・原証'])append(head,'th',h);
  const body=table.createTBody();
  for(const r of rows){const tr=body.insertRow();const v=[(r.name||[r.city,r.town].filter(Boolean).join(' '))+' ｜ '+(r.genre||''),fmt(r.price_man,'万円'),fmt(r.land_m2,'㎡')+' ／ '+fmt(r.building_m2,'㎡'),fmt(r.unit_man_tsubo,'万円/坪')+'（'+r.unit_basis+'）',fmt(r.built_year,'年築')+' '+(r.structure||'構造未確認'),(r.station||'駅未確認')+' '+(r.walk_min==null?'徒歩未確認':fmt(r.walk_min,'分（DB記録）')),fmt(r.gross_yield,'%')];for(const x of v)append(tr,'td',x);
   const td=append(tr,'td',(r.event_date||'日付未確認')+' ｜ '+(r.source||'出典未確認'));append(td,'small',r.id||'');
   if(r.source_url){try{const u=new URL(r.source_url);if(u.protocol==='https:'&&!u.username&&!u.password){const a=append(td,'a','原証を開く');a.href=u.href;a.target='_blank';a.rel='noopener noreferrer';}}catch{}}
   else append(td,'small','原証URLなし');
  }
 }
 panel.dataset.loaded='1';
 }catch{out.textContent='事例取得に失敗しました。再取得ボタンで再試行できます。';delete panel.dataset.loaded}finally{delete panel.dataset.loading}
}
document.addEventListener('toggle',event=>{const p=event.target;if(p.matches?.('[data-live-market]')&&p.open)void loadMarket(p)},true);
document.addEventListener('click',event=>{const b=event.target.closest?.('[data-market-reload]');if(b)void loadMarket(b.closest('[data-live-market]'),true)});
if(new URLSearchParams(location.search).has('detailId'))for(const p of document.querySelectorAll('[data-live-market]')){p.open=true;void loadMarket(p)}

const buttons=()=>[...document.querySelectorAll('[data-fav]')];
const bar=document.querySelector('.favbar'),scrollRoot=document.scrollingElement||document.documentElement;
const scrollY=()=>Math.max(0,Math.min(window.scrollY,Math.max(0,scrollRoot.scrollHeight-window.innerHeight)));
let lastY=scrollY(),turnY=lastY,direction=0;
function showBar(){bar.classList.remove('favbar-hidden')}
window.addEventListener('scroll',()=>{const y=scrollY(),d=Math.sign(y-lastY);if(!d)return;if(d!==direction){turnY=lastY;direction=d}lastY=y;if(y<=8){showBar();return}if(d>0&&y-turnY>=16){if(!bar.querySelector(':focus-visible'))bar.classList.add('favbar-hidden')}else if(d<0&&turnY-y>=8)showBar()},{passive:true});
bar.addEventListener('focusin',showBar);
document.addEventListener('keydown',e=>{if(e.key==='Tab')showBar()});
window.addEventListener('pageshow',()=>{lastY=scrollY();turnY=lastY;direction=0;showBar()});
const selected=()=>Object.values(server).filter(r=>r.selected===1);
function localSave(){try{localStorage.setItem(key,JSON.stringify(fav))}catch{}}
function state(b){const k=b.dataset.fav;return k in server?!!server[k].selected:!!(fav[k]??fav[b.dataset.legacyFav])}
function excludedRows(){return Object.values(excluded).filter(r=>r.excluded===1)}
function paintExtra(){
 for(const card of document.querySelectorAll('section[data-key]')){
  const f=card.querySelector('[data-fav]');if(!f)continue;
  const k=f.dataset.fav,y=excluded[k]?.excluded===1||excluded[f.dataset.legacyFav]?.excluded===1;
  card.classList.toggle('excluded-card',exReady&&y);
  let b=card.querySelector('[data-exclude]');if(!b){b=document.createElement('button');b.type='button';b.className='excludeb';b.dataset.exclude=k;f.insertAdjacentElement('afterend',b)}
  b.disabled=!exReady;b.textContent='⊘ 一時除外';b.title='削除せず後で復活できます';
  if(!card.querySelector('[data-detail-check]')){
    const b=document.createElement('button');b.type='button';b.className='primary';b.dataset.detailCheck='1';b.textContent='最新の状況を調べる';
    const status=document.createElement('p');status.className='sub';status.dataset.detailCheckStatus='1';status.setAttribute('role','status');
    const bar=card.querySelector('.property-top-actions');if(bar){bar.append(b);const check=document.createElement('button');check.type='button';check.textContent='調査の進捗';check.addEventListener('click',()=>void checkDetailStatus(card));bar.append(check);const ob=document.createElement('button');ob.type='button';ob.dataset.offerToggle='1';ob.textContent='📝 買付依頼（GO）';bar.append(ob);bar.insertAdjacentElement('afterend',status)}
   }
  const existingOffer=offersMap[k]||offersMap[f.dataset.sourceId];
  const existingRelay=relaysMap[k]||relaysMap[f.dataset.sourceId];
  let obadge=card.querySelector('[data-offer-badge]');
  if((existingOffer||existingRelay)&&!obadge){obadge=document.createElement('p');obadge.className='sub';obadge.dataset.offerBadge='1';obadge.style.cssText='background:#fff8e6;border:1px solid #e6cf8b;padding:6px 8px;border-radius:6px';card.querySelector('.property-top-actions')?.insertAdjacentElement('afterend',obadge)}
  if(obadge){
   const parts=[];
   if(existingOffer)parts.push('買付['+existingOffer.status+'] '+(existingOffer.offer_price_man?existingOffer.offer_price_man+'万円':'')+(existingOffer.financing?' ('+existingOffer.financing+')':'')+(existingOffer.relay_note?' ｜ '+existingOffer.relay_note:''));
   if(existingRelay)parts.push('リレー['+existingRelay.kind+'/'+existingRelay.status+'] '+(existingRelay.reins_drive_summary||'')+(existingRelay.g1_summary?' ｜ '+existingRelay.g1_summary:''));
   obadge.textContent=parts.join(' ／ ');
  }
   for(const [kind,label] of [['sale','販売状況'],['mail','メール・連絡履歴']]){
   if(card.querySelector('[data-evidence="'+kind+'"]'))continue;
   const button=document.createElement('button');button.type='button';button.className='evidence-button';button.dataset.evidence=kind;button.textContent=label+' ▾';button.setAttribute('aria-expanded','false');
   const box=document.createElement('div');box.dataset.evidenceBody=kind;box.className='evidence-body';box.hidden=true;
   let bar=card.querySelector('.property-top-actions');if(!bar){bar=document.createElement('div');bar.className='property-top-actions';card.prepend(bar)}bar.append(button);bar.insertAdjacentElement('afterend',box)
  }
 }
 exToggle.setAttribute('aria-pressed',String(exOnly));exToggle.textContent=exOnly?'候補一覧に戻る':'⊘ 一時除外済み '+(exReady?excludedRows().length:'—')+'件';
 offersToggle.setAttribute('aria-pressed',String(offersOnly));offersToggle.textContent=offersOnly?'候補一覧に戻る':'📝 買付・リレー '+(offersReady?Object.keys(offersMap).length:'—')+'件';
 if(exOnly||offersOnly){results.hidden=true;sentinel.hidden=true;favoriteResults.hidden=true}
 exResults.hidden=!exOnly;
 offersResults.hidden=!offersOnly;
 if(offersOnly){
  offersResults.replaceChildren();
  const h=document.createElement('div');h.className='box';h.textContent=offersReady?'買付・自動リレー状況（買付 '+Object.values(offersMap).length+'件 ／ 自動リレー '+Object.values(relaysMap).length+'件）':'買付・リレー状況を取得中…';offersResults.append(h);
  for(const o of Object.values(offersMap)){
   const box=document.createElement('div');box.className='box';
   const t=document.createElement('p');
   const st=document.createElement('strong');st.textContent='[買付:'+String(o.status||'')+']';
   t.append(st,document.createTextNode(' '+String(o.label||o.canonical_id)+' — '+(o.offer_price_man?o.offer_price_man+'万円':'金額未指定')+'（'+String(o.financing||'融資未指定')+'）'));
   box.append(t);
   if(o.conditions){const c=document.createElement('p');c.className='sub';c.textContent='条件：'+String(o.conditions);box.append(c)}
   if(o.broker_contact||o.relay_note){const n=document.createElement('p');n.className='sub';n.textContent=[o.broker_contact,o.relay_note].filter(Boolean).join(' ｜ ');box.append(n)}
   if(o.notion_board_url){try{const u=new URL(o.notion_board_url);if(u.protocol==='https:'&&!u.username&&!u.password){const a=document.createElement('a');a.className='btn';a.href=u.href;a.target='_blank';a.rel='noopener noreferrer';a.textContent='連絡ボードを開く';box.append(a)}}catch{}}
   offersResults.append(box);
  }
  for(const rl of Object.values(relaysMap)){
   const box=document.createElement('div');box.className='box';
   const t=document.createElement('p');t.textContent='[自動リレー:'+rl.kind+'/'+rl.status+'] '+(rl.label||rl.canonical_id);box.append(t);
   const n=document.createElement('p');n.className='sub';n.textContent=[rl.reins_drive_summary,rl.g1_summary].filter(Boolean).join(' ｜ ');box.append(n);
   if(rl.notion_board_url){try{const u=new URL(rl.notion_board_url);if(u.protocol==='https:'){const a=document.createElement('a');a.className='btn';a.href=u.href;a.target='_blank';a.rel='noopener noreferrer';a.textContent='連絡ボードを開く';box.append(a)}}catch{}}
   offersResults.append(box);
  }
 }
 if(exOnly){
  exResults.replaceChildren();const heading=document.createElement('p');heading.className='box';heading.textContent=exReady?'一時除外 '+excludedRows().length+'件（削除していません）':'一時除外を取得できません';exResults.append(heading);
  for(const r of excludedRows()){const item=document.createElement('div');item.className='box excluded-row';const name=document.createElement('span');name.textContent=r.label;const restore=document.createElement('button');restore.type='button';restore.dataset.restore=r.exclusion_key;restore.textContent='↩ 復活';item.append(name,restore);exResults.append(item)}
 }
}
async function syncExclusions(){if(exBusy)return;exBusy=true;try{const r=await fetch(exEndpoint,{credentials:'same-origin',cache:'no-store'});if(!r.ok)throw Error('read');const d=await r.json();excluded=Object.fromEntries((d.rows||[]).map(x=>[x.exclusion_key,x]));exReady=true;exStatus.textContent='除外同期済み'}catch{exReady=false;exStatus.textContent='除外同期未完了'}finally{exBusy=false;paint();maybeMore()}}
async function changeExclusion(b,restore){
 if(!exReady)return;
 const f=b.closest('section')?.querySelector('[data-fav]'),k=restore?b.dataset.restore:f?.dataset.fav;if(!k)return;
 const old=excluded[k];if(restore&&!old)return;
 b.disabled=true;
 try{const r=await fetch(exEndpoint,{method:'POST',credentials:'same-origin',cache:'no-store',headers:{'Content-Type':'application/json'},body:JSON.stringify({key:k,id:restore?old.source_id:(f.dataset.sourceId||f.dataset.legacyFav||k),source:restore?old.source:(f.dataset.source||'archive'),excluded:!restore,expectedRevision:old?.revision||0})});const d=await r.json();if(d.row)excluded[d.row.exclusion_key]=d.row;if(!r.ok)throw Error('save');exStatus.textContent=restore?'候補に復活しました':'一時除外を保存しました';paint();maybeMore()}catch{exStatus.textContent='除外の保存未完了・再試行してください';paint()}finally{b.disabled=false}
}
async function openEvidence(b){
 const card=b.closest('section'),f=card?.querySelector('[data-fav]'),kind=b.dataset.evidence,box=card?.querySelector('[data-evidence-body="'+kind+'"]');if(!f||!box)return;
 box.hidden=!box.hidden;b.setAttribute('aria-expanded',String(!box.hidden));if(box.hidden)return;
 box.textContent='記録取得中…';b.disabled=true;
 try{const q=new URLSearchParams({key:f.dataset.fav,id:f.dataset.sourceId||f.dataset.legacyFav||f.dataset.fav,source:f.dataset.source||'archive'});const r=await fetch('/api/property-evidence?'+q,{credentials:'same-origin',cache:'no-store'});if(!r.ok)throw Error('read');const d=await r.json();
 box.replaceChildren();const h=document.createElement('p');h.textContent=kind==='sale'?d.saleText:(d.contactState?.requestLabel||d.progress?.status||'連絡記録の照合・進捗確認');box.append(h);
 const appendLine=(label,value)=>{const p=document.createElement('p');p.textContent=label+'：'+value;box.append(p)};
 const appendLink=(href,label)=>{try{const u=new URL(href);if(u.protocol!=='https:'||u.username||u.password)return;const a=document.createElement('a');a.href=u.href;a.target='_blank';a.rel='noopener noreferrer';a.textContent=label;box.append(a)}catch{}};
 if(kind==='mail'&&d.contactState){const s=d.contactState;appendLine('資料請求状態',s.requestLabel||'未照合');appendLine('フォロー状態',s.followupLabel||'未確認');appendLine('横断照合日時',s.lastCheckedAt||'未取得');appendLine('最終送信（原証記録）',s.lastSentAt||'未取得');appendLine('最終返信（原証記録）',s.lastRepliedAt||'未取得');appendLine('状態の経過日数',s.ageDays===null||s.ageDays===undefined?'未取得':s.ageDays+'日');appendLine('次行動期限（台帳）',s.nextActionAt||'未登録・未確認');appendLine('担当AI',s.responsibleAI||'未取得');appendLine('状態の台帳ID',s.evidenceRecordId||'未取得');appendLine('照合範囲','同一掲載URLの連絡台帳。資料請求用途・会社一致・全口座照合は未検証');if(d.historyTruncated)appendLine('取得範囲','最新100件。全履歴・過去の停止条件は未照合')}
 if(kind==='mail'){if(Number(d.progress?.overdueDays)>0){const p=document.createElement('p');p.className='follow-overdue';p.textContent='期限超過 '+d.progress.overdueDays+'日｜至急照合・自動送信はしない';box.append(p)}appendLine('次の行動',d.progress?.nextAction||'既存メール・媒体・資料を物件IDで照合');appendLine('次回確認・台帳予定',d.progress?.nextFollow||d.progress?.nextCheck||'個別予定未登録・照合が必要');appendLine('再請求',d.progress?.resend||'送信済み・停止条件の照合まで再送しない')}
 const rows=kind==='sale'?(d.saleEvents||[]):(d.events||[]);if(!rows.length){appendLine('確認状況','原証照合待ち。未送信・未販売とは断定しません。')}
 for(const x of rows){appendLine('記録',[x.at||'日時未確認',x.channel,x.direction,x.result,x.counterpart,x.evidence,x.responsibleAI,x.recordId].filter(Boolean).join(' ｜ '));if(x.nextFollow)appendLine('記録上の次回予定',x.nextFollow);if(x.directLink)appendLink(x.directLink,x.directKind==='gmail'?'Gmailの該当メールを直接開く':x.directKind==='media'?'媒体の該当メッセージを開く':'メール・媒体の原証を開く');else if(kind==='mail')appendLine('原証リンク','未取得・検索ページで代用しない');if(x.link)appendLink(x.link,'台帳記録を開く')}
 }catch{box.textContent='履歴の取得失敗・調査未完。次回巡回で接続と台帳を確認する対象です。再送は照合完了まで保留。'}finally{b.disabled=false}
}
 const detailStates={queued:'受付済み｜調査開始待ち',running:'調査中',awaiting_reply:'返信待ち',done:'調査結果あり',hold:'保留｜確認できなかった項目あり',failed:'処理失敗'};
 const docStates={history_pending:'資料請求候補・履歴照合待ち',history_found:'資料請求済み・既存履歴あり',hold:'資料請求は保留',sent:'資料請求を送信済み',cancelled:'資料請求候補を取り消し'};
 const detailPolls=new WeakMap();
 const jst=value=>{if(!value)return '';const d=new Date(value.replace(' ','T')+(value.endsWith('Z')?'':'Z'));return Number.isNaN(d.getTime())?'':new Intl.DateTimeFormat('ja-JP',{timeZone:'Asia/Tokyo',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'}).format(d)+' JST'};
 function showDocumentRequest(card,row){
  const line=document.createElement('p');line.className='sub';line.textContent=row.document_request_status?(docStates[row.document_request_status]||'資料請求状況を確認中')+(row.document_request_note?' ｜ '+row.document_request_note:''):'資料請求の受付記録なし';card.prepend(line);
 }
 async function checkDetailStatus(card){
  const f=card?.querySelector('[data-fav]'),status=card?.querySelector('[data-detail-check-status]');if(!f||!status)return;
  try{const r=await fetch('/api/property-detail-check?'+new URLSearchParams({key:f.dataset.fav}),{credentials:'same-origin',cache:'no-store'});
   if(!r.ok)throw Error('read');const d=await r.json();
   if(!d.status){status.textContent=d.workerOnline?'まだ調査依頼はありません。':'調査依頼なし・実行PCの応答なし。';return}
   const steps={collecting:'保存済み資料・連絡履歴を照合中',source_check:'掲載元の現在の価格・販売状況を確認中',hold:'調査が止まっています'};
   status.textContent=(detailStates[d.status]||d.status)+(steps[d.evidence?.stage]?' ｜ '+steps[d.evidence.stage]:'')+(d.updatedAt?' ｜ 更新 '+jst(d.updatedAt):'');
   if(['queued','running'].includes(d.status)&&!d.workerOnline)status.append(' ｜ 依頼は保存済み・実行PCの復帰待ち');
   if(d.workerUpdatedAt&&!d.workerOnline)status.append('（最終応答 '+jst(d.workerUpdatedAt)+'）');
   if(d.leaseUntil&&d.status==='running')status.append(' ｜ 停止判定 '+jst(d.leaseUntil));
   if(d.evidence?.summary){const p=document.createElement('p');p.textContent=String(d.evidence.summary);status.append(p)}
   for(const item of d.evidence?.sources||[]){if(!item.source_url)continue;try{const url=new URL(item.source_url);if(url.protocol!=='https:'||url.username||url.password)continue;const a=document.createElement('a');a.href=url.href;a.target='_blank';a.rel='noopener noreferrer';a.textContent=(item.source||'掲載元')+'（DB記録 '+(item.last_seen||'日付未取得')+'）';const p=document.createElement('p');p.append(a);status.append(p)}catch{}}
   if(d.evidence?.research_report){const report=document.createElement('details');const summary=document.createElement('summary');summary.textContent='AI調査レポート（原証は個別確認）';const p=document.createElement('p');p.style.whiteSpace='pre-wrap';p.textContent=String(d.evidence.research_report);report.append(summary,p);status.append(report)}clearTimeout(detailPolls.get(card));
   if(['queued','running'].includes(d.status)&&card.isConnected)detailPolls.set(card,setTimeout(()=>void checkDetailStatus(card),d.workerOnline?15000:60000));
  }catch{status.textContent='調査の進捗を取得できません。「調査の進捗」を押すと再取得できます。'}
 }
 async function requestDetailCheck(b){
  const card=b.closest('section'),f=card?.querySelector('[data-fav]'),status=card?.querySelector('[data-detail-check-status]');if(!f||!status)return;
  b.disabled=true;status.textContent='AI調査の受付を確認中…';
  try{const r=await fetch('/api/property-detail-check',{method:'POST',credentials:'same-origin',cache:'no-store',headers:{'Content-Type':'application/json'},body:JSON.stringify({key:f.dataset.fav,id:f.dataset.sourceId||f.dataset.legacyFav||f.dataset.fav,source:f.dataset.source||'archive'})});
   const d=await r.json();if(!r.ok)throw Error(d.error||'request_failed');
   status.textContent=(detailStates[d.status]||d.status)+(d.duplicate?' ｜ 保存済みの依頼を表示':' ｜ 依頼を保存')+(d.workerOnline===false?' ｜ 実行PCの復帰待ち':'');void checkDetailStatus(card);
  }catch(e){status.textContent='受付未確認：'+(e.message==='worker_offline'?'実行PCの接続待ち':String(e.message||e))+'。送信済みとは扱いません。'}finally{b.disabled=false}
 }
 async function syncOffers(){if(offersBusy)return;offersBusy=true;try{const r=await fetch(offerEndpoint,{credentials:'same-origin',cache:'no-store'});if(!r.ok)throw Error('read');const d=await r.json();offersMap={};relaysMap={};for(const x of d.offers||[])if(!offersMap[x.canonical_id])offersMap[x.canonical_id]=x;for(const x of d.relays||[])if(!relaysMap[x.canonical_id])relaysMap[x.canonical_id]=x;offersReady=true}catch{offersReady=false}finally{offersBusy=false;paint()}}
 function toggleOfferForm(b){
  const card=b.closest('section'),f=card?.querySelector('[data-fav]');if(!f)return;
  let form=card.querySelector('[data-offer-form]');
  if(form){form.hidden=!form.hidden;return}
  form=document.createElement('form');form.dataset.offerForm='1';form.className='box';form.style.margin='8px 0';
  const cur=offersMap[f.dataset.fav];
  const head=document.createElement('p');const strong=document.createElement('strong');strong.textContent='買付依頼（本人GO → 自動リレー起動）';head.append(strong);
  const grid=document.createElement('div');grid.className='grid';
  const lPrice=document.createElement('label');lPrice.textContent='買付希望額（万円）';
  const iPrice=document.createElement('input');iPrice.name='price';iPrice.type='number';iPrice.min='1';iPrice.step='1';iPrice.placeholder='例: 350';if(cur?.offer_price_man!=null)iPrice.value=String(cur.offer_price_man);
  lPrice.append(iPrice);
  const lFin=document.createElement('label');lFin.textContent='融資・資金';
  const sFin=document.createElement('select');sFin.name='financing';
  const finOpts=['現金','日本政策金融公庫','静岡銀行','かながわ信金','その他融資'];
  if(cur?.financing&&!finOpts.includes(String(cur.financing)))finOpts.unshift(String(cur.financing));
  for(const v of finOpts){const op=document.createElement('option');op.value=v;op.textContent=v;sFin.append(op)}
  if(cur?.financing)sFin.value=String(cur.financing);
  lFin.append(sFin);
  grid.append(lPrice,lFin);
  const lCond=document.createElement('label');lCond.style.cssText='display:block;font-size:13px;font-weight:bold;margin-top:6px';lCond.textContent='条件・メモ';
  const iCond=document.createElement('input');iCond.name='conditions';iCond.style.cssText='width:100%;min-height:40px';iCond.placeholder='例: 融資特約なし／年内決済／現況有姿';if(cur?.conditions)iCond.value=String(cur.conditions);
  lCond.append(iCond);
  const sub=document.createElement('button');sub.className='primary';sub.type='submit';sub.style.marginTop='8px';sub.textContent='この条件で買付リレーを起票（本人GO）';
  const msg=document.createElement('p');msg.className='sub';msg.dataset.offerMsg='1';
  form.append(head,grid,lCond,sub,msg);
  form.addEventListener('submit',async ev=>{ev.preventDefault();sub.disabled=true;msg.textContent='D1へ買付依頼（本人GO）を登録中…';try{const fd=new FormData(form);const latestCur=offersMap[f.dataset.fav];const rawPrice=String(fd.get('price')||'').trim();const r=await fetch(offerEndpoint,{method:'POST',credentials:'same-origin',cache:'no-store',headers:{'Content-Type':'application/json'},body:JSON.stringify({key:f.dataset.fav,id:f.dataset.sourceId||f.dataset.legacyFav||f.dataset.fav,source:f.dataset.source||'archive',offerPriceMan:rawPrice?Number(rawPrice):null,financing:String(fd.get('financing')||''),conditions:String(fd.get('conditions')||''),status:'owner_requested',expectedUpdatedAt:latestCur?.updated_at||''})});const d=await r.json();if(d.offer)offersMap[d.offer.canonical_id]=d.offer;if(!r.ok)throw Error(d.error||'offer_failed');msg.textContent='買付依頼（本人GO）保存済：'+(d.offer?.offer_price_man?d.offer.offer_price_man+'万円':'金額未指定')+' / '+(d.offer?.financing||'未指定')+'（5分以内に自動リレー起動）';paint()}catch(err){msg.textContent='登録エラー：'+String(err.message||err)}finally{sub.disabled=false}});
  card.querySelector('.property-top-actions')?.insertAdjacentElement('afterend',form);
 }
 document.addEventListener('click',event=>{const b=event.target.closest?.('[data-offer-toggle]');if(b)toggleOfferForm(b)});
 document.addEventListener('click',event=>{const b=event.target.closest?.('[data-detail-check]');if(b&&!b.disabled)void requestDetailCheck(b)});
 document.addEventListener('click',event=>{const b=event.target.closest?.('[data-exclude],[data-restore],[data-evidence]');if(!b||b.disabled)return;if(b.hasAttribute('data-evidence'))void openEvidence(b);else void changeExclusion(b,b.hasAttribute('data-restore'))});
exToggle.addEventListener('click',()=>{exOnly=!exOnly;only=false;offersOnly=false;generation++;favoriteSignature='';paint();if(exOnly){if(!exReady)void syncExclusions();exResults.scrollIntoView?.({block:'start'})}else maybeMore()});
offersToggle.addEventListener('click',()=>{offersOnly=!offersOnly;only=false;exOnly=false;generation++;favoriteSignature='';paint();if(offersOnly){void syncOffers();offersResults.scrollIntoView?.({block:'start'})}else maybeMore()});
function paint(){for(const b of buttons()){const y=state(b);b.setAttribute('aria-pressed',String(y));b.textContent=y?'★':'☆'}document.getElementById('fav-count').textContent=String(ready?selected().length:Object.values(fav).filter(Boolean).length);toggle.setAttribute('aria-pressed',String(only));toggle.textContent=only?'すべての物件に戻る':'★ お気に入りをすべて表示';results.hidden=only;sentinel.hidden=only;favoriteResults.hidden=!only;paintExtra()}
function accept(row){if(!row)return;server[row.favorite_key]=row;fav[row.favorite_key]=!!row.selected;for(const b of buttons())if(b.dataset.fav===row.favorite_key&&b.dataset.legacyFav)fav[b.dataset.legacyFav]=!!row.selected;localSave()}
async function save(b,selected,legacyImport=false){const k=b.dataset.fav,id=b.dataset.sourceId||b.dataset.legacyFav||k,source=b.dataset.source||'archive';const response=await fetch(endpoint,{method:'POST',credentials:'same-origin',cache:'no-store',headers:{'Content-Type':'application/json'},body:JSON.stringify({key:k,id,source,selected,expectedRevision:server[k]?.revision||0,legacyImport})});const d=await response.json();if(d.row)accept(d.row);if(!response.ok)throw Error(d.error||'sync');return d}
async function importLegacy(list){for(const b of list){const k=b.dataset.fav;if(!(k in server)&&state(b))try{await save(b,true,true)}catch{status.textContent='旧お気に入りの一部が未同期'}}}
function fragmentUrl(params){const u=new URL(location.href);u.search='';for(const [k,v] of Object.entries(params))u.searchParams.set(k,String(v));u.searchParams.set('fragment','1');return u.pathname+u.search}
async function fetchCards(params){const r=await fetch(fragmentUrl(params),{credentials:'same-origin',cache:'no-store'});if(!r.ok)throw Error('read');const d=new DOMParser().parseFromString(await r.text(),'text/html');return [...d.body.children].filter(el=>el.matches('section[data-key]')).map(el=>{if(details==='expanded'||details==='collapsed')for(const x of el.querySelectorAll('details:not(.score-detail)'))x.open=details==='expanded';return document.importNode(el,true)})}
function message(){const n=results.querySelectorAll('section[data-key]').length;progress.textContent=loading?'続きを自動読込中…':moreFailed?'続きを取得できませんでした。':nextPage>pages?n+'件表示・最後まで到達（検索時 '+total+'件）':n+' / '+total+'件・下へスクロールすると自動読込';retry.hidden=!moreFailed}
const base=Object.fromEntries(new URLSearchParams(location.search));delete base.fragment;delete base.detailId;delete base.detailSource;
async function loadMore(){if(only||exOnly||loading||moreFailed||nextPage>pages)return;loading=true;message();try{const nodes=await fetchCards({...base,page:nextPage});if(!nodes.length)throw Error('empty page');const existing=new Set([...results.querySelectorAll('section[data-key]')].map(x=>x.dataset.key));for(const node of nodes)if(!existing.has(node.dataset.key)){existing.add(node.dataset.key);results.append(node)}nextPage++;if(ready)await importLegacy(nodes.flatMap(n=>[...n.querySelectorAll('[data-fav]')]));paint()}catch{moreFailed=true}finally{loading=false;message();if(!moreFailed)maybeMore()}}
function maybeMore(){if(!only&&!exOnly&&!loading&&!moreFailed&&nextPage<=pages&&sentinel.getBoundingClientRect().top<=window.innerHeight+300)void loadMore()}
async function showFavorites(force=false){if(!only)return;if(!ready){favoriteResults.textContent='D1のお気に入りを取得できません。再読込してください。';return}const saved=selected(),sig=JSON.stringify(saved.map(r=>[r.favorite_key,r.revision,r.document_request_status,r.document_request_note]));if(!force&&sig===favoriteSignature)return;favoriteSignature=sig;const token=++generation;favoriteResults.replaceChildren();const heading=document.createElement('p');heading.className='box';heading.textContent='お気に入り 全'+saved.length+'件';favoriteResults.append(heading);if(!saved.length)return;const slots=saved.map(r=>{const s=document.createElement('div');s.className='box';s.textContent=r.label+'：読込中…';favoriteResults.append(s);return s});let cursor=0,failed=0;async function worker(){while(token===generation&&cursor<saved.length){const i=cursor++,r=saved[i];try{const nodes=await fetchCards({detailSource:r.source,detailId:r.source_id});if(token!==generation)return;const node=nodes.find(n=>n.querySelector('[data-fav]')?.dataset.fav===r.favorite_key);if(!node)throw Error('identity');showDocumentRequest(node,r);slots[i].replaceWith(node);paint()}catch{if(token!==generation)return;failed++;slots[i].textContent=r.label+'：お気に入り保存済み。元の掲載情報を再照合できません。';showDocumentRequest(slots[i],r);const b=document.createElement('button');b.textContent='再試行';b.addEventListener('click',()=>void showFavorites(true));slots[i].append(b)}}}await Promise.all(Array.from({length:Math.min(3,saved.length)},worker));if(token===generation)heading.textContent='お気に入り 全'+saved.length+'件'+(failed?'（'+failed+'件取得未完了）':'・すべて表示済み')}
async function sync(){if(busy)return;busy=true;try{const r=await fetch(endpoint,{credentials:'same-origin',cache:'no-store'});if(!r.ok)throw Error('sync');const d=await r.json();server={};for(const x of d.rows||[])accept(x);ready=true;await importLegacy(buttons());status.textContent='D1同期済み';paint();if(only)void showFavorites()}catch{ready=false;status.textContent='同期できません（端末内表示）';paint();if(only)void showFavorites()}finally{busy=false}}
document.addEventListener('click',async event=>{const b=event.target.closest?.('[data-fav]');if(!b||b.disabled)return;b.disabled=true;try{if(!ready)await sync();if(!ready)throw Error('sync');const d=await save(b,!state(b));status.textContent=d.row?.selected?(docStates[d.row.document_request_status]||'お気に入りに保存しました'):'お気に入りから外しました';paint();if(only)void showFavorites()}catch{status.textContent='保存未完了・再試行してください';paint()}finally{b.disabled=false}});
toggle.addEventListener('click',()=>{exOnly=false;offersOnly=false;only=!only;const u=new URL(location.href);if(only)u.searchParams.set('favorites','1');else u.searchParams.delete('favorites');history.replaceState(null,'',u.href);generation++;favoriteSignature='';paint();if(only){favoriteResults.textContent='お気に入りを読み込み中…';if(ready)void showFavorites();else void sync();favoriteResults.scrollIntoView?.({block:'start'})}else maybeMore()});
retry.addEventListener('click',()=>{moreFailed=false;void loadMore()});if('IntersectionObserver' in window)new IntersectionObserver(entries=>{if(entries.some(x=>x.isIntersecting))void loadMore()},{rootMargin:'300px'}).observe(sentinel);else window.addEventListener('scroll',maybeMore,{passive:true});document.addEventListener('visibilitychange',()=>{if(!document.hidden){void sync();void syncExclusions();void syncOffers()}});paint();message();void sync();void syncExclusions();void syncOffers();})();`;
 return '<!doctype html><html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>統一物件ダッシュボード</title><style>'+css+investmentScenarioStyle+researchStyle+propertyFeedbackStyle+'body{font-size:'+fsize+'px}.wrap{max-width:'+w+'px}.card{padding:'+density+'px}'+palette+'</style></head><body><main class="wrap"><header><h1>統一物件ダッシュボード</h1><nav class="top-new-nav tabs" aria-label="物件表示切替"><a id="top-kanashin-current" href="/api/private-kanashin?mode=inventory&amp;bank=kanashin&amp;area=all&amp;sort=score">かながわ信金・現行DB</a><a id="top-new-only" href="/api/private-kanashin?mode=new&amp;bank=all&amp;area=all&amp;sort=new" aria-current="'+(f.mode==='new')+'">🆕 新着のみ</a><a id="top-all-properties" href="/api/private-kanashin?mode=inventory&amp;bank=all&amp;area=all" aria-current="'+(f.mode==='inventory')+'">全物件</a><a id="top-research-only" href="/api/private-kanashin?mode=research&amp;sort=new" aria-current="'+(f.mode==='research')+'">調査候補</a></nav><p class="sub">新着：日本時間の本日・前日に初回取込された有効広告（再取込は新着に戻さない）。</p><p class="sub">Cloudflare D1 hiro-data ｜ AI・媒体共通の検索入口</p><p><a href="/api/private-kanashin?batch=kodate-20261202">12/2 戸建60件（東京・神奈川・群馬）</a>　<a class="btn" href="/api/private-kanashin?register=1">メール・パスワード登録</a></p></header><div class="favbar">'+areaQuick+'<button id="fav-only" aria-pressed="false">★ お気に入りをすべて表示</button><a class="btn" href="/api/private-kanashin?mode=tracker">📊 お気に入り進捗一覧表</a><a class="btn" href="/api/private-kanashin?mode=tracker&amp;view=closed">掲載終了・売却済み履歴</a><span>保存 <b id="fav-count">0</b> 件</span><small id="fav-sync">同期確認中</small><button id="offers-only" aria-pressed="false">📝 買付・リレー</button><button id="excluded-only" aria-pressed="false">⊘ 一時除外済み</button><a class="btn" href="/api/property-export?'+e(contactExportQuery)+'" download>📞 元付連絡先Excel</a><a class="btn" href="/api/property-export?scope=favorites" download>★ お気に入りExcel</a><a class="btn" href="/api/property-export?scope=other" download>お気に入り以外Excel</a><a class="btn" href="/api/property-export?scope=all" download>全登録Excel</a><a class="btn" href="/api/private-kanashin?mode=inventory&bank=all&pending=1">調査保留</a><small id="excluded-sync">除外同期確認中</small></div><div class="box"><div class="kpis">'+metric('D1全登録行',num(all,'行'))+metric('active行',num(active,'行'))+metric('本日初回取込',num(fresh,'行'))+metric('表示条件',num(total,'件'))+'</div><p class="sub">媒体ごとの登録行。実物件数ではなく、重複・資料行を含む。表示件数は証拠一致の広告重複を除く。新着はD1初回取込日であり、販売開始日ではありません。</p><details><summary>データの出典・最終取込状況</summary><div class="tablewrap"><table><thead><tr><th>経路</th><th>全行</th><th>active</th><th>本日新規</th><th>最終観測</th></tr></thead><tbody>'+counts+'</tbody></table></div><p>properties＝全媒体の取り込み、v_rank_active＝既存AI採点結果、bank_terms＝銀行条件。Notionは判断正本の同期元。保存分析は旧HTMLの原本を維持し、掲載元が一致したカードを共通IDで表示。</p></details></div>'+quick+'<nav class="tabs">'+tabs+'</nav>'+discoveryLink+approvedGate+'<form class="box" method="get" action="/api/private-kanashin"><input type="hidden" name="mode" value="'+e(f.mode==='ranked'?'inventory':f.mode)+'">'+(f.qualified?'<input type="hidden" name="qualified" value="1">':'')+'<div class="grid"><label>銀行<select name="bank">'+opts(banks,f.bank)+'</select></label><label>エリア<select name="area">'+opts(areaOpts,f.area)+'</select></label><label>情報源<select name="source">'+opts(srcs,f.source)+'</select></label><label>並び<select name="sort">'+opts({score:'総合・暫定点順',new:'新着順',price:'価格が安い順'},f.sort)+'</select></label>'+(f.mode==='archive'?'':'<label>採点状況<select name="scored">'+opts({all:'すべて（未採点を含む）',yes:'採点済みのみ',no:'未採点のみ'},f.scored)+'</select></label>')+'<label>物件名・住所<input name="q" value="'+e(f.q)+'" placeholder="物件名・地名"></label><label>物件種別<select name="genre">'+opts({...genreOptions,...(f.genre&&!(f.genre in genreOptions)?{[f.genre]:f.genre}:{})},f.genre)+'</select></label><label>建物構造<select name="structure">'+opts({...structureOptions,...(f.structure&&!(f.structure in structureOptions)?{[f.structure]:f.structure}:{})},f.structure)+'</select></label></div>'+(f.mode==='archive'||f.mode==='ranked'?'':'<div class="grid"><label>上限価格（万円）<input name="maxPrice" type="number" min="1" value="'+e(f.maxPrice??'')+'"></label><label>最低表面利回り（%）<input name="minYield" type="number" min="0.01" step="0.01" value="'+e(f.minYield??'')+'"></label><label>駅徒歩上限（分）<input name="maxWalk" type="number" min="1" value="'+e(f.maxWalk??'')+'"></label><label>再建築<select name="rebuild">'+opts({'':'すべて','yes':'可の記録あり（原証未確認を含む）','verified':'再建築確認済（行政・元付書面）','hold':'再建築確認待ち（不可・除外は含めない）'},f.rebuild??'')+'</select></label></div>')+'<button class="primary" style="width:100%;margin-top:10px">検索・更新</button></form>'+propertyFeedbackForm('list')+'<div class="box"><strong>'+e(f.pending?'調査保留・販売未確認':modes[f.mode])+'：'+total+'件</strong>'+(f.mode==='archive'?'':'<p class="sub">'+(f.scored==='yes'?'採点済みのみ・旧採点は再確認が必要':f.scored==='no'?'未採点・調査待ち':'採点済みと未採点の全件。総合・暫定点順では採点済みが先。')+'</p>')+'<p class="sub">'+(f.rebuild==='verified'?'行政原証・元付の具体的書面で再建築可を確認した候補のみ。該当なしの場合も確認待ちを推奨に混ぜません。':f.rebuild==='hold'?'法規確認待ちの調査一覧。正式ランキング・購入推奨ではありません。':f.mode==='archive'?'かながわ信金式の保存原本。種別・構造は原本の名称・概要に明記されたものを抽出。不明の種別は全種別で確認。元のA/B等の判定と順序を維持。数値点の未確認分は捏造しない。':f.mode==='ranked'?'AIが厳選した一部のみ。全件・新着は上の専用リンクへ。AI厳選候補のみ。全物件の点数順は「全物件検索」。最新公開済み採点世代のreco。照合済みは統一IDで表示、未照合は独立IDを保持。':f.mode==='discovery'?'掲載元を照合できる全媒体の調査候補。暫定点と未確認項目を各カードで確認できます。':f.mode==='review'?'Notion判断記録から精査する候補。正式推薦ではありません。':'調査用の一覧です。登録件数は販売在庫や正式推薦の件数ではありません。実際の在庫・法規・相場が未確認の行は推薦しません。')+'</p></div><div id="offers-results" hidden></div><div id="favorite-results" hidden></div><div id="excluded-results" hidden></div><div id="property-results" data-pages="'+pages+'" data-total="'+total+'" data-details="'+e(ui?.details??'')+'">'+(renderedBody||'<div class="box">該当する候補なし。条件を変更してください。</div>')+'</div><div class="box" id="scroll-status" role="status"><p id="scroll-message">全件スクロール表示</p><button id="scroll-retry" hidden>再試行</button></div></main><script>'+script+'</script></body></html>';
}
