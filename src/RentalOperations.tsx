import { useEffect, useState } from 'react';
import { authHeaders, fmtJst } from './controlState';

type Row = {id:string;title:string;url:string;status:string;owner:string;next:string;nextAt:string|null;reason:string;latest:string;updatedAt:string;evidenceUrl:string|null;relatedUrl:string|null};
function safe(value:string|null) {
  if (!value) return undefined;
  try { const u=new URL(value); return u.protocol==='https:' ? u.href : undefined; } catch { return undefined; }
}
function Source({url,label}:{url:string|null;label:string}) {
  const href=safe(url); return href?<a href={href} target="_blank" rel="noopener noreferrer">{label}</a>:null;
}
export default function RentalOperations({query=''}:{query?:string}) {
  const [data,setData]=useState<{items:Row[];hasMore?:boolean}|null>(null);
  const [failed,setFailed]=useState(false);
  useEffect(()=>{
    const ctrl=new AbortController();
    let pending=false;
    const read=async()=>{
      if(pending||ctrl.signal.aborted)return;
      pending=true;
      try {
        const res=await fetch('/api/private-rental-operations',{credentials:'same-origin',cache:'no-store',headers:authHeaders(),signal:ctrl.signal});
        if(!res.ok) throw new Error('source');
        const result=await res.json() as {items:Row[];hasMore?:boolean};
        if(!Array.isArray(result.items))throw new Error('rows');
        if(!ctrl.signal.aborted){setData(result);setFailed(false);}
      } catch { if(!ctrl.signal.aborted){setData(null);setFailed(true);} }
      finally{pending=false;}
    };
    void read();
    const timer=window.setInterval(()=>{if(!document.hidden)void read();},60_000);
    const focus=()=>void read();
    window.addEventListener('focus',focus);
    return ()=>{ctrl.abort();window.clearInterval(timer);window.removeEventListener('focus',focus);};
  },[]);
  const rows=data?.items.filter(r=>[r.title,r.owner,r.status].some(x=>x.toLowerCase().includes(query.trim().toLowerCase())))??[];
  return <section className="jobs-section rental-ops" aria-label="不動産：賃貸募集・客付け">
    <h3><span className="automation-dot" style={{background:'#178267'}} aria-hidden="true" />不動産：賃貸募集・客付け</h3>
    {failed ? <p className="ov-note">進捗データを取得できません。案件なしとは限りません。</p> : !data ? <p className="ov-note">本人用の進捗を取得中…</p> : rows.length===0 ? <p className="ov-note">この条件に一致する進捗はありません。</p> : <div className="jobs-list">
      {rows.map(row=><details className="job s-wait" key={row.id}>
        <summary><strong>{row.title}</strong><p>{row.nextAt?fmtJst(row.nextAt,true):'次回未定'} · {row.owner||'担当未記録'} · {row.next||'次の作業未記録'}</p><span>{row.status} ｜ 詳細・リンクを開く</span></summary>
        <div className="rental-detail"><p>{row.latest}</p>{row.reason&&<p><strong>理由・確認待ち：</strong>{row.reason}</p>}<p>最終記録：{fmtJst(row.updatedAt,true)}　／　トークン数：未計測・全体比：未計測</p>
        <nav aria-label="案件資料"><Source url={row.evidenceUrl} label="問い合わせ台帳" /><Source url={row.relatedUrl} label="関連資料" /><Source url={row.url} label="Notionで進捗を開く" /></nav></div>
      </details>)}
    </div>}
    {data?.hasMore&&<p className="ov-note">最新50件を表示。続きはNotionで確認してください。</p>}
    <p className="ov-note">表示中は1分ごとに取得。担当AIが正本を更新した時刻と、次の予定を分けて表示します。</p>
  </section>;
}
