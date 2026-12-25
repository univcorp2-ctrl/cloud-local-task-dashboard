import {useEffect,useState} from 'react';
import {authHeaders,useOwnerToken} from './controlState';

type Result = {state:'available';url:string}|{state:'loading'|'hidden'|'unavailable'};
export default function PrivateAiOperations({onConnect}:{onConnect:()=>void}) {
 const [ownerToken]=useOwnerToken();
 const [attempt,setAttempt]=useState(0);
 const [result,setResult]=useState<{token:string;attempt:number;value:Result}|null>(null);
 const current=result?.token===ownerToken&&result.attempt===attempt?result.value:{state:'loading'} as const;
 useEffect(()=>{
  const abort=new AbortController();
  const apply=(value:Result)=>{if(!abort.signal.aborted)setResult({token:ownerToken,attempt,value});};
  const load=()=>{
   void fetch('/api/private-ai-operations',{cache:'no-store',credentials:'same-origin',headers:authHeaders(),signal:abort.signal})
    .then(async response=>{
     if(response.status===401||response.status===403){apply({state:'hidden'});return;}
     if(!response.ok){apply({state:'unavailable'});return;}
     const data=await response.json();
     const url=typeof data.url==='string'?new URL(data.url):null;
     if(data.state==='available'&&url&&url.protocol==='https:'&&/^[a-z0-9-]+\.[a-z0-9-]+\.chatgpt\.site$/.test(url.hostname)&&url.pathname==='/dispatch/'&&!url.username&&!url.password&&!url.port&&!url.search&&!url.hash)apply({state:'available',url:url.href});
     else apply({state:'unavailable'});
    }).catch(()=>apply({state:'unavailable'}));
  };
  load();const timer=window.setInterval(load,60000);
  return ()=>{abort.abort();window.clearInterval(timer);};
 },[ownerToken,attempt]);
 return <section className="panel" aria-label="全AI運用ダッシュボード" style={{marginBottom:12}}>
  <div className="panel-heading"><div><h2>全AI運用ダッシュボード</h2><p>稼働・実行結果・優先度・要対応・確認根拠を本人専用の既存画面で確認。TCCが入口です。</p></div></div>
  {current.state==='available'?<a className="th-btn" href={current.url} target="_blank" rel="noopener noreferrer">全AI運用を開く（本人専用） →</a>:
   current.state==='hidden'?<button className="th-btn" onClick={onConnect}>本人ログインして全AI運用を開く</button>:
   current.state==='loading'?<p role="status">本人接続を確認中…</p>:<><p role="status">本人専用リンクは未確認。稼働結果を推測しません。</p><button className="th-btn" onClick={()=>setAttempt(n=>n+1)}>再確認</button></>}
  <p><small>既存ダッシュボードの認証は維持されます。データを公開・複製しません。</small></p>
 </section>;
}
