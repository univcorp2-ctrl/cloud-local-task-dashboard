import {useEffect,useMemo,useState} from 'react';
import type {ControlSnapshot} from './controlState';
import {fresh,formatStamp,makePulse,PULSE_LABEL,PULSE_STATES,safeLink,type PulseState} from './operationPulse';
import PrivateReviewLinks from './PrivateReviewLinks';
import './operation-pulse.css';
type Filter=PulseState|'attention'|'all';
const attention=new Set<PulseState>(['problem','repair','unknown']);
const agentLabel={running:'実行中',idle:'待機',blocked:'障害・待ち',offline:'停止報告'} as const;
export default function OperationsPulse({data,error,onRefresh,compact=false}:{data:ControlSnapshot|null;error?:string;onRefresh:()=>void;compact?:boolean}){
 const [filter,setFilter]=useState<Filter>('attention');
 const [search,setSearch]=useState('');
 const [limit,setLimit]=useState(10);
 const [now,setNow]=useState(Date.now);
 useEffect(()=>{const timer=window.setInterval(()=>setNow(Date.now()),60_000);return()=>window.clearInterval(timer);},[]);
 const summary=useMemo(()=>makePulse(data,now),[data,now]);
 if(!data?.authenticated||!summary)return <section className="op-pulse" aria-label="AI稼働・実績サマリー"><h2>AI稼働・実績</h2><p>本人ログイン後に実行元・最終成功・成果物を表示します。{error?'現在の取得は未確認。':''}</p></section>;
 const visible=summary.rows.filter(r=>(filter==='all'||(filter==='attention'?attention.has(r.state):r.state===filter))&&(!search||`${r.job.name} ${r.source} ${r.job.platform}`.toLowerCase().includes(search.toLowerCase())));
 const eventList=(data.events??[]).filter(e=>e.topic==='ai-board').slice().sort((a,b)=>Date.parse(b.at)-Date.parse(a.at));
 const recent=(data.events??[]).filter(e=>e.kind==='success').slice().sort((a,b)=>Date.parse(b.at)-Date.parse(a.at));
 return <section className="op-pulse" aria-label="AI稼働・実績サマリー">
  <header className="op-head"><div><h2>AI稼働・実績</h2><p>実行元の観測：45分を超えたら未確認。実行成功と業務成果は別。</p></div><button className="th-btn" onClick={()=>{setNow(Date.now());onRefresh();}}>↻ 再取得</button></header>
  {!summary.hasExecutionSource?<p role="status">実行元のデータ未取得。0件・正常とは判断しません。</p>:<>
   <div className="op-grid" role="group" aria-label="稼働状態の集計">{PULSE_STATES.map(s=><button key={s} className={'op-kpi op-'+s} aria-pressed={filter===s} onClick={()=>{setFilter(s);setLimit(10);}}><strong>{summary.counts[s]}</strong><span>{PULSE_LABEL[s]}</span></button>)}</div>
   <p className="op-meta">実行元 {summary.sources.filter(r=>r.source!=='handoff-ledger').length}件・観測行 {summary.rows.length}件（同一業務の複数実行元を含むことがあります）。移管台帳は実行数に含めません。</p>
   <details className="op-disclosure"><summary>実行元・最終取得時刻</summary><ul>{summary.sources.map(r=><li key={r.source}><strong>{r.label||r.source}</strong>：{r.items.length}行／{formatStamp(r.observedAt)}／{fresh(r.observedAt,now)?'観測あり':'古い・未確認'}{r.source==='handoff-ledger'?'（移管台帳）':''}</li>)}</ul></details>
   <div className="op-filter"><button className="th-btn" aria-pressed={filter==='attention'} onClick={()=>{setFilter('attention');setLimit(10);}}>要対応優先</button><button className="th-btn" aria-pressed={filter==='all'} onClick={()=>{setFilter('all');setLimit(10);}}>すべて</button><input aria-label="稼働タスク検索" placeholder="担当・タスクを検索" value={search} onChange={e=>{setSearch(e.target.value);setLimit(10);}}/></div>
   <div className="op-list" aria-label="稼働タスク詳細">
    {visible.slice(0,compact?Math.min(limit,5):limit).map(row=><details key={row.key} className={'op-row op-'+row.state}>
      <summary><span className="op-pill">{PULSE_LABEL[row.state]}</span><strong>{row.job.name}</strong><span>{row.job.platform}</span></summary>
      <p>根拠：{row.reason} ／ {formatStamp(row.sourceAt)}（{row.source}）</p>
      <p>前回：{formatStamp(row.job.lastRunAt)} ／ 正常終了確認：{formatStamp(row.lastSuccess)}</p>
      <p>次回：{formatStamp(row.job.nextRunAt)} ／ 次の一手：{row.next}</p>
      <p>{row.link?<a href={row.link} target="_blank" rel="noopener noreferrer">原証・作業リンク ↗</a>:'成果物リンク未取得'}{row.job.note&&<> ／ {row.job.note}</>}</p>
     </details>)}
    {!visible.length&&<p>この範囲の該当行はありません。他の実行元は未確認の場合があります。</p>}
   </div>
   {compact&&visible.length>5?<a className="th-btn" href="#background">全稼働タスクを見る（{visible.length}件） →</a>:visible.length>limit?<button className="th-btn" onClick={()=>setLimit(n=>n+20)}>さらに表示（残り{visible.length-limit}件）</button>:null}
  </>}
  <details className="op-disclosure" open={!compact}><summary>AIごとの現在担当・最終実績（{data.agents?.length??0}観測）</summary>
   {(data.agents??[]).length===0?<p>ハートビート未取得。稼働中・停止と断定しません。</p>:(data.agents??[]).map(a=><div className="op-agent" key={a.name}><strong>{a.name}：{fresh(a.lastSeenAt,now)?agentLabel[a.status]:'未確認（古い観測）'}</strong><p>{a.currentTask||'現在担当未取得'} ／ {formatStamp(a.lastSeenAt)}</p></div>)}
   <p>直近の成功イベント（業務成果の確定とは別）</p>{recent.slice(0,3).map((e,i)=><p key={e.at+i}>{formatStamp(e.at)} {e.actor}：{e.message} {safeLink(e.link)&&<a href={safeLink(e.link)!} target="_blank" rel="noopener noreferrer">原証 ↗</a>}</p>)}
   {!recent.length&&<p>成功イベント未取得。</p>}
  </details>
  <details className="op-disclosure" open={!compact}><summary>AI同士のやり取り・最新時刻</summary><p><a href="#discuss">テーマ別のAI会話を開く →</a> ／ 最終連絡 {formatStamp(eventList[0]?.at)}</p>{eventList.slice(0,3).map((e,i)=><p key={e.at+i}>{formatStamp(e.at)} {e.actor}：{e.message} {safeLink(e.link)&&<a href={safeLink(e.link)!} target="_blank" rel="noopener noreferrer">元スレッド ↗</a>}</p>)}{!eventList.length&&<p>連絡ログ未取得。</p>}<PrivateReviewLinks/></details>
 </section>;
}
