import {useEffect,useState} from 'react';
import {authHeaders,useOwnerToken} from './controlState';
import {formatStamp,safeLink} from './operationPulse';
type Snapshot={checkedAt:string;rows:Array<{title:string;at:string;url:string}>};
export default function PrivateReviewLinks(){
 const [token]=useOwnerToken();const [snapshot,setSnapshot]=useState<Snapshot|null>(null);
 useEffect(()=>{const abort=new AbortController();setSnapshot(null);
  void fetch('/api/private-ai-review-links',{headers:authHeaders(),credentials:'same-origin',cache:'no-store',signal:abort.signal})
   .then(async r=>{if(!r.ok)return;const s=await r.json();if(!abort.signal.aborted&&s.state==='available'&&Array.isArray(s.rows)&&Number.isFinite(Date.parse(s.checkedAt)))setSnapshot(s);})
   .catch(()=>{});
  return()=>abort.abort();},[token]);
 if(!snapshot)return <p>Slackの最新スレッドリンクは未取得。</p>;
 return <div><p>Slack #ai-review 照合時刻：{formatStamp(snapshot.checkedAt)}（ライブ更新とは別）</p>
  {snapshot.rows.map(r=><p key={r.url}>{formatStamp(r.at)}：{r.title} {safeLink(r.url)&&<a href={safeLink(r.url)!} target="_blank" rel="noopener noreferrer">元スレッド ↗</a>}</p>)}</div>;
}
