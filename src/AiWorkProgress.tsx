import { useEffect, useState } from 'react';
import { authHeaders } from './controlState';

type Row = { title:string; status:string; assignee:string; next:string; due:string; backup:string; sourceLabel:string; sourceUrl:string };
type View = { kind:'loading' | 'unavailable' | 'error' | 'auth' } | { kind:'checked'; at:string; rows:Row[] };
const dateFormat=new Intl.DateTimeFormat('ja-JP',{timeZone:'Asia/Tokyo',dateStyle:'medium',timeStyle:'short'});
const known=(t:string)=>t||'未確認';
const stamp=(t:string)=>Number.isFinite(Date.parse(t))?dateFormat.format(new Date(t))+' JST':'未確認';

export default function AiWorkProgress({ownerToken}:{ownerToken:string|null|undefined}){
 const [view,setView]=useState<View>({kind:'loading'});
 const [attempt,reload]=useState(0);
 useEffect(()=>{
  const ctrl=new AbortController();
  setView({kind:'loading'});
  void fetch('/api/ai-work-progress',{credentials:'same-origin',cache:'no-store',headers:authHeaders(),signal:ctrl.signal})
   .then(async r=>{
    if(ctrl.signal.aborted)return;
    if(r.status===401||r.status===403){setView({kind:'auth'});return}
    if(!r.ok){setView({kind:'error'});return}
    const data=await r.json();
    if(ctrl.signal.aborted)return;
    if(data?.state==='checked'&&typeof data.checkedAt==='string'&&Array.isArray(data.rows)){
     setView({kind:'checked',at:data.checkedAt,rows:data.rows});
    }else setView({kind:data?.state==='unavailable'?'unavailable':'error'});
   }).catch(()=>{if(!ctrl.signal.aborted)setView({kind:'error'})});
  return ()=>ctrl.abort();
 },[attempt,ownerToken]);
 return <section id="ai-work-progress" className="ai-work-progress" aria-labelledby="ai-work-progress-title">
  <div className="ai-work-progress-bar"><h3 id="ai-work-progress-title">AI作業進捗・引き継ぎ</h3><button className="th-btn" type="button" disabled={view.kind==='loading'} onClick={()=>reload(n=>n+1)}>進捗を再取得</button></div>
  {view.kind==='checked' ? <>
    <p role="status">確認時点：{stamp(view.at)}。自動化の稼働とは別に、根拠を照合した状態を表示します。</p>
    {view.rows.length===0 ? <p>確認時点で掲載対象の作業は0件です。</p> :
    <div className="ai-work-progress-scroll" tabIndex={0} role="region" aria-label="AI作業進捗表（横スクロール可）">
     <table><thead><tr>{['作業','状態','担当','次の一手','期限','バックアップ','出典・Notion'].map(h=><th key={h} scope="col">{h}</th>)}</tr></thead>
     <tbody>{view.rows.map((r,i)=><tr key={i}><th scope="row">{r.title}</th><td>{known(r.status)}</td><td>{known(r.assignee)}</td><td>{known(r.next)}</td><td>{known(r.due)}</td><td>{known(r.backup)}</td><td>{r.sourceUrl?<a href={r.sourceUrl} target="_blank" rel="noopener noreferrer">{r.sourceLabel||'出典を開く'}</a>:known(r.sourceLabel)}</td></tr>)}</tbody></table>
    </div>}
   </> : <p role="status">{view.kind==='loading'?'進捗を確認中…':view.kind==='unavailable'?'確認済みの最新進捗はまだ取得できていません。0件とは判定しません。':view.kind==='auth'?'進捗表を表示するにはオーナー接続が必要です。':'進捗を取得できません。作業の状態は未確認です。'}</p>}
 </section>;
}
