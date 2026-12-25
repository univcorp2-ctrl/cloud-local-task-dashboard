import type {ControlSnapshot,JobItem,JobsRecord} from './controlState';

export const OPERATION_FRESH_MS=45*60*1000;
export type PulseState='problem'|'repair'|'unknown'|'running'|'success'|'waiting'|'ownerStop'|'ended';
export const PULSE_STATES:PulseState[]=['problem','repair','unknown','running','success','waiting','ownerStop','ended'];
export const PULSE_LABEL:Record<PulseState,string>={problem:'障害',repair:'修復中',unknown:'未確認',running:'実行中',success:'直近実行成功',waiting:'予定・待機',ownerStop:'本人指示で停止',ended:'終了・予備'};
export const formatStamp=(v:string|null|undefined)=>v&&Number.isFinite(Date.parse(v))?new Intl.DateTimeFormat('ja-JP',{timeZone:'Asia/Tokyo',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'}).format(new Date(v))+' JST':'未取得';
export function fresh(v:string|null|undefined,now=Date.now()){const t=Date.parse(v??'');return Number.isFinite(t)&&t<=now+5*60*1000&&now-t<=OPERATION_FRESH_MS;}
export function safeLink(v:string|null|undefined){try{const u=new URL(v??'');return u.protocol==='https:'&&!u.username&&!u.password&&![...u.searchParams.keys()].some(k=>/token|secret|password|credential|api.?key/i.test(k))?u.href:null;}catch{return null;}}
export interface PulseRow {key:string;source:string;sourceAt:string;job:JobItem;state:PulseState;reason:string;lastSuccess:string|null;next:string;link:string|null}
function noteValue(note:string|null,key:string){return note?.split('｜').find(v=>v.startsWith(key+'='))?.slice(key.length+1).trim()??'';}
export function classify(j:JobItem,rec:JobsRecord,now=Date.now()):PulseRow{
 const current=fresh(rec.observedAt,now), repair=noteValue(j.note,'repairState')==='running'&&fresh(noteValue(j.note,'repairObservedAt'),now);
 const stop=noteValue(j.note,'ownerStop')==='true'&&Number.isFinite(Date.parse(noteValue(j.note,'ownerStopAt')));
 let state:PulseState,reason:string,next:string;
 if(!current){state='unknown';reason='実行元の観測時刻が古い・未取得';next='実行元を再取得し、現在の状態・結果を照合';}
 else if(j.status==='running'&&j.enabled){state='running';reason='実行元が実行中と報告';next='終了・業務成果を確認';}
 else if(repair&&j.status==='failed'){state='repair';reason='時刻付き修復中の証跡あり';next='修復実行の終了と成果を確認';}
 else if(j.status==='failed'){state='problem';reason='直近実行が失敗';next='エラー原証と重複防止を確認し修復';}
 else if(!j.enabled&&stop&&j.status==='paused'){state='ownerStop';reason='本人停止の時刻付き記録あり';next='勝手に再開しない';}
 else if(j.status==='ended'||(!j.enabled&&j.category==='codex-standby')){state='ended';reason='終了または予備設定';next='必要時のみ確認、無断再開しない';}
 else if(!j.enabled||j.status==='paused'){state='unknown';reason='停止中だが本人停止か障害か不明';next='停止理由・引継ぎを照合。再開はしない';}
 else if(j.status==='success'&&Number.isFinite(Date.parse(j.lastFinishedAt??j.lastRunAt??''))){state='success';reason='実行元が直近成功を報告（業務成果は別）';next='成果物・次回時刻を照合';}
 else if(j.status==='scheduled'){state='waiting';reason='実行予定、開始・成功は未確認';next='予定時刻後に実行結果を確認';}
 else{state='unknown';reason='有効設定のみ、実行証拠なし';next='実際の実行結果を確認';}
 return {key:rec.source+':'+j.id,source:rec.source,sourceAt:rec.observedAt,job:j,state,reason,lastSuccess:j.status==='success'?j.lastFinishedAt??j.lastRunAt:null,next,link:safeLink(j.link)};
}
export function makePulse(data:ControlSnapshot|null,now=Date.now()){
 if(!data?.authenticated)return null;
 const sources=data.jobs??[];
 // Handoff ledger is ownership evidence, not another executing scheduler.
 const rows=sources.filter(r=>r.source!=='handoff-ledger').flatMap(r=>r.items.map(j=>classify(j,r,now))).sort((a,b)=>PULSE_STATES.indexOf(a.state)-PULSE_STATES.indexOf(b.state)||a.job.name.localeCompare(b.job.name,'ja'));
 const counts=Object.fromEntries(PULSE_STATES.map(state=>[state,rows.filter(r=>r.state===state).length])) as Record<PulseState,number>;
 return {rows,counts,sources,hasExecutionSource:sources.some(r=>r.source!=='handoff-ledger')};
}
