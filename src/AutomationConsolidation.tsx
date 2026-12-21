import {useEffect,useState} from 'react';
import {authHeaders,useOwnerToken} from './controlState';

const states={kept:'継続',paused:'停止確認済み',pending:'保留・未確認'} as const;
type Row={id:string;title:string;state:keyof typeof states;replacement:string;summary:string;evidenceUrl:string};
type Snapshot={state:'checked';checkedAt:string;counts:{verified:number;kept:number;paused:number;pending:number};rows:Row[]};
type Status='loading'|'hidden'|'unavailable'|'error'|Snapshot;
const stamp=new Intl.DateTimeFormat('ja-JP',{dateStyle:'short',timeStyle:'short',timeZone:'Asia/Tokyo'});
export default function AutomationConsolidation(){
 const [ownerToken]=useOwnerToken();
 const [attempt,refresh]=useState(0);
 const [result,setResult]=useState<{token:typeof ownerToken; attempt:number; value:Status}|null>(null);
 const state=result?.token===ownerToken&&result?.attempt===attempt?result.value:'loading';
 useEffect(()=>{
  const ctl=new AbortController();
  const show=(value:Status)=>{if(!ctl.signal.aborted)setResult({token:ownerToken,attempt,value});};
  void fetch('/api/automation-consolidation',{credentials:'same-origin',cache:'no-store',headers:authHeaders(),signal:ctl.signal})
   .then(async r=>{
    if(r.status===401||r.status===403){show('hidden');return;}
    if(!r.ok){show('error');return;}
    const s=await r.json();
    if(s?.state==='checked'&&Number.isFinite(Date.parse(s.checkedAt))&&s.counts&&Array.isArray(s.rows))show(s);
    else show(s?.state==='unavailable'?'unavailable':'error');
   }).catch(()=>show('error'));
  return ()=>ctl.abort();
 },[attempt,ownerToken]);
 if(state==='hidden')return null;
 return <section aria-labelledby="automation-consolidation-heading" className="panel">
  <div className="ai-work-progress-bar"><h3 id="automation-consolidation-heading">自動化の集約・停止状況</h3>
    <button className="th-btn" onClick={()=>refresh(n=>n+1)} disabled={state==='loading'}>集約状況を再取得</button></div>
  {typeof state==='object'?<>
    <p role="status">照合時点：{stamp.format(new Date(state.checkedAt))} JST。対象はこの照合に含まれる自動化のみです。</p>
    <p>判定確認済み {state.counts.verified}件 ／ 継続 {state.counts.kept}件 ／ 停止確認済み {state.counts.paused}件 ／ 保留・未確認 {state.counts.pending}件</p>
    {state.rows.map(row=><details key={row.id} className="ai-progress-card"><summary><strong>{row.title}</strong> <span>{states[row.state]}</span></summary>
      <dl><dt>集約先・代替</dt><dd>{row.replacement||'未確認'}</dd>
       <dt>判断・停止確認</dt><dd>{row.summary||'未確認'}</dd>
       <dt>根拠</dt><dd>{row.evidenceUrl?<a href={row.evidenceUrl} target="_blank" rel="noopener noreferrer">根拠を開く</a>:'未確認'}</dd></dl>
    </details>)}
   </>:<p role="status">{state==='loading'?'集約状況を取得中…':'集約状況は未確認です。0件とは判定しません。'}</p>}
 </section>;
}
