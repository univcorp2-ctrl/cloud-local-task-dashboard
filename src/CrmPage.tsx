import {useEffect,useState} from 'react';
import {authHeaders,useOwnerToken} from './controlState';
import {crmViews,type CrmSnapshot,type CrmRow} from './crm-types';
import './crm.css';

const tabs=[...crmViews,'contacts'] as const;
type Tab=(typeof tabs)[number];
const labels:Record<Tab,string>={buy_replies:'買付・打診の返信',matches_unsent:'条件マッチ（未送信）',followups_due:'フォロー期限到来',contacts:'顧客一覧'};
const coverageLabel={verified:'記載の対象範囲を照合済み',partial:'一部のみ取得・未照合あり',unavailable:'確認できる原本なし'};
const format=new Intl.DateTimeFormat('ja-JP',{dateStyle:'short',timeStyle:'short',timeZone:'Asia/Tokyo'});
const stamp=(s:string)=>format.format(new Date(s))+' JST';
type State='loading'|'auth'|'unavailable'|'error'|CrmSnapshot;
export default function CrmPage(){
 const [ownerToken]=useOwnerToken();
 const [view,setView]=useState<Tab>('buy_replies');
 const [attempt,refresh]=useState(0);
 const [page,setPage]=useState(0);
 const [filter,setFilter]=useState<'confirmed'|'pending'>('confirmed');
 const [status,setStatus]=useState('');
 const pageSize=25;
 const [result,setResult]=useState<{token:typeof ownerToken;attempt:number;value:State}|null>(null);
 const state=result?.token===ownerToken&&result?.attempt===attempt?result.value:'loading';
 useEffect(()=>{
  const ctrl=new AbortController();
  const show=(value:State)=>{if(!ctrl.signal.aborted)setResult({token:ownerToken,attempt,value});};
  void fetch('/api/crm',{headers:authHeaders(),credentials:'same-origin',cache:'no-store',signal:ctrl.signal})
   .then(async r=>{
    if(r.status===401||r.status===403){show('auth');return;}
    if(!r.ok){show('error');return;}
    const data=await r.json();
    if(data?.state==='ready'&&Number.isFinite(Date.parse(data.checkedAt))&&Array.isArray(data.coverage)&&Array.isArray(data.rows))show(data);
    else show(data?.state==='unavailable'?'unavailable':'error');
   }).catch(()=>show('error'));
  return ()=>ctrl.abort();
 },[ownerToken,attempt]);
 useEffect(()=>{
  const check=()=>{if(!document.hidden)refresh(n=>n+1);};
  document.addEventListener('visibilitychange',check);
  return ()=>document.removeEventListener('visibilitychange',check);
 },[]);
 const ready=typeof state==='object'?state:null;
 const contactView=view==='contacts';
 const scope=contactView?ready?.contacts?.coverage:ready?.coverage.find(c=>c.view===view);
 const total=scope&&'total' in scope?scope.total:undefined;
 const contacts=ready?.contacts?.rows??[];
 const statuses=Array.from(new Set(contacts.map(row=>row.status))).sort((a,b)=>a.localeCompare(b,'ja'));
 const selected=contactView?contacts.filter(row=>!status||row.status===status):ready?.rows.filter(row=>row.view===view);
 const rows=(selected as Array<Omit<CrmRow,'view'>>|undefined)?.sort((a,b)=>view==='followups_due'?Date.parse(a.dueAt!)-Date.parse(b.dueAt!):Date.parse(b.observedAt)-Date.parse(a.observedAt))??[];
 const last=Math.max(0,Math.ceil(rows.length/pageSize)-1);
 const cursor=Math.min(page,last);
 const shown=rows.slice(cursor*pageSize,(cursor+1)*pageSize);
 return <section className="panel crm-view" aria-labelledby="crm-title">
  <header className="crm-head"><h2 id="crm-title">取引・関係者 CRM</h2>
   {state!=='auth'&&<button type="button" className="th-btn" onClick={()=>refresh(n=>n+1)} disabled={state==='loading'}>確認結果を再取得</button>}
  </header>
  {state==='auth'?<p>本人接続が必要です。 <a href="/api/owner-login?view=crm">メール・パスワードでログイン</a></p>:!ready?
   <p role="status">{state==='loading'?'本人用データを確認中…':'原本との照合結果を取得できていません。0件とは判定しません。'}</p>:<>
   <p className="crm-caption">確認基準 {stamp(ready.checkedAt)}。読み取り専用です。1回の照合結果は、活動一覧と顧客一覧それぞれ最大300件。未取得の履歴を含む全体件数とは区別します。</p>
   <div className="crm-tabs" role="group" aria-label="CRMの分類">
     {tabs.map(id=><button type="button" key={id} className="th-btn" aria-pressed={view===id} onClick={()=>{setView(id);setPage(0);}}>{labels[id]}</button>)}
   </div>
   <h3>{labels[view]}</h3>
   {scope&&<p role="status" className="crm-coverage"><strong>{coverageLabel[scope.state]}</strong>：{scope.detail}</p>}
   {contactView&&scope&&scope.state!=='unavailable'&&<>
    <div className="crm-tabs" role="group" aria-label="顧客の確認状態">
      <button type="button" className="th-btn" aria-pressed={filter==='confirmed'} onClick={()=>{setFilter('confirmed');setPage(0);}}>確認済み {contacts.length}件</button>
      <button type="button" className="th-btn" aria-pressed={filter==='pending'} onClick={()=>{setFilter('pending');setPage(0);}}>要分類 {ready.contacts?.coverage.candidateCount===undefined?'件数未確認':(ready.contacts?.coverage.candidateCount??0)+'件'}</button>
    </div>
    {filter==='confirmed'&&<label>状態で絞り込む <select value={status} onChange={e=>{setStatus(e.target.value);setPage(0);}}><option value="">すべて</option>{statuses.map(value=><option key={value}>{value}</option>)}</select></label>}
   </>}
   {!scope||scope.state==='unavailable'?<p>取得できていないため件数は未判定です。</p>:contactView&&filter==='pending'?<p>要分類は未判定の候補であり、顧客数に加えていません。分類・照合後に一覧へ反映します。</p>:<>
    <p>読み込み済み：{rows.length}件。{contactView?'（絞り込み後）。全履歴の顧客総数は未確認。':total===undefined?'全履歴の総数は未確認。':`確認済みの対象総数：${total}件。`}{scope?.state==='partial'?'全体の件数ではありません。':''}</p>
    {rows.length>0&&<p>表示 {cursor*pageSize+1}–{cursor*pageSize+shown.length}件目／読み込み済み {rows.length}件</p>}
    {rows.length>0&&<ul className="crm-rows">{shown.map(row=><li key={row.id}>
      <div className="crm-row-title"><strong>{row.title}</strong><span>{row.status}</span></div>
      {row.party&&<p className="crm-party">{row.party}</p>}
      <p>{row.summary}</p>
      <div className="crm-row-meta">
        <span>原本時刻 {stamp(row.observedAt)}</span>
        {row.dueAt&&<strong>期限 {stamp(row.dueAt)}</strong>}
        <a href={row.evidenceUrl} target="_blank" rel="noopener noreferrer">原本で確認する</a>
      </div>
    </li>)}</ul>}
    {last>0&&<nav className="crm-row-meta crm-pages" aria-label="CRMページ切り替え">
      <button type="button" className="th-btn" disabled={cursor===0} onClick={()=>setPage(cursor-1)}>前のページ</button>
      <span>{cursor+1} / {last+1} ページ</span>
      <button type="button" className="th-btn" disabled={cursor===last} onClick={()=>setPage(cursor+1)}>次のページ</button>
    </nav>}
   </>}
  </>}
 </section>;
}
