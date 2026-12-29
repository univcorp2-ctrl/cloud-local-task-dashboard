import {useEffect,useMemo,useState} from 'react';
import {authHeaders,useOwnerToken} from './controlState';
import type {HubTask} from './TaskHub';

export type StrategyView = 'goals'|'projects'|'bank';
const YEAR=2027;
const page='https://investment-plan-2027-2031.pages.dev/kanri/';
const MONTHS=Array.from({length:12},(_,i)=>i+1);
export const bankRelated=(t:HubTask)=>/銀行|融資|信用金庫|信用組合|信金|信組|金融機関|借換|借り換え|資金調達/.test([t.title,t.category,t.goal].filter(Boolean).join(' '));
function dateOnly(raw?:string|null):string|null{
 if(!raw)return null;
 if(/^\d{4}-\d{2}-\d{2}$/.test(raw))return Number.isFinite(Date.parse(raw))?raw:null;
 const n=Date.parse(raw);
 return Number.isFinite(n)?new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Tokyo',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(n)):null;
}
export function taskDate(t:HubTask):string|null{
  for(const raw of [t.planEnd,t.planStart,t.deadline,t.plannedDue,t.due]){
    if(!raw)continue;
    const d=dateOnly(raw);
    if(d?.startsWith(YEAR+'-'))return d;
  }
  return null;
}
export function ganttSpan(t:HubTask):{left:number;width:number}|null{
 const first=dateOnly(t.planStart),last=dateOnly(t.planEnd);
 if(!first||!last||first>last)return null;
 const min=Date.UTC(YEAR,0,1),max=Date.UTC(YEAR+1,0,1),a=Math.max(min,Date.parse(first)),b=Math.min(max,Date.parse(last)+86400000);
 if(a>=b)return null;
 return {left:(a-min)/(max-min)*100,width:(b-a)/(max-min)*100};
}
const hour=(t:HubTask)=>Number.isFinite(t.estimatedHours)&&t.estimatedHours!>=0?`${t.estimatedHours}h`:'未設定';
type Annual = { tasks:HubTask[]; truncated:boolean; lastSuccessfulSync?:string|null; generatedAt?:string };
type Counts = {done:number,total:number};
const count=(tasks:HubTask[]):Counts=>({done:tasks.filter(t=>t.completed).length,total:tasks.length});
const progress=(n:Counts)=>n.total?Math.round(n.done/n.total*100):null;
function Progress({n,partial=false}:{n:Counts;partial?:boolean}){
 const pct=partial?null:progress(n);
 return <><span className="sb-progress-label">{n.done}/{n.total} 作業{partial?'（取得分）':''}{pct!==null?`・${pct}%`:''}</span>{pct!==null&&<progress max={100} value={pct} aria-label="作業完了率"/>}</>;
}
export default function StrategyBoard({view,onView,activeTasks,partial,revision}:{view:StrategyView;onView:(v:StrategyView)=>void;activeTasks:HubTask[];partial:boolean;revision:number}){
 const [token]=useOwnerToken();
 const [annual,setAnnual]=useState<Annual|null>(null);
 const [message,setMessage]=useState('');
 const [mode,setMode]=useState<'gantt'|'table'|'daily'>('gantt');
 const [month,setMonth]=useState<number|null>(null);
 useEffect(()=>{
  if(view!=='goals')return;
  const abort=new AbortController();
  setMessage('');
  setAnnual(null);
  fetch('/api/private-tasks?year='+YEAR,{cache:'no-store',credentials:'same-origin',headers:authHeaders(),signal:abort.signal})
    .then(async r=>{if(!r.ok)throw Error('年間計画を取得できません（HTTP '+r.status+'）');const j=await r.json() as Annual;if(!Array.isArray(j.tasks))throw Error('年間計画の形式未確認');if(!abort.signal.aborted)setAnnual(j);})
    .catch(e=>{if(!abort.signal.aborted)setMessage(e instanceof Error?e.message:'年間計画を取得できません');});
  return ()=>abort.abort();
 },[view,token,revision]);
 const rows=useMemo(()=>Array.from(new Map((annual?.tasks??[]).filter(t=>taskDate(t)).map(t=>[t.id,t])).values()),[annual]);
 const groups=useMemo(()=>{
  const m=new Map<string,HubTask[]>();
  for(const t of rows){const g=t.goal?.trim()||'目標未紐付け';m.set(g,[...(m.get(g)??[]),t]);}
  return [...m.entries()].sort((a,b)=>a[0]==='目標未紐付け'?1:b[0]==='目標未紐付け'?-1:b[1].length-a[1].length);
 },[rows]);
 const visible=rows.filter(t=>month===null||Number(taskDate(t)?.slice(5,7))===month).sort((a,b)=>(taskDate(a)??'').localeCompare(taskDate(b)??''));
 const banks=activeTasks.filter(bankRelated);
 return <section className="sb" aria-label="目標・案件の切替">
  <nav className="sb-nav" aria-label="統合メニュー">
   <button type="button" aria-pressed={view==='goals'} onClick={()=>onView('goals')}>来年の目標</button>
   <a href={page} target="_blank" rel="noopener noreferrer">管理会計 ↗</a>
   <button type="button" aria-pressed={view==='projects'} onClick={()=>onView('projects')}>進行中のプロジェクト</button>
   <button type="button" aria-pressed={view==='bank'} onClick={()=>onView('bank')}>銀行開拓</button>
  </nav>
  {view==='goals'&&<>
   <div className="sb-heading"><h2>{YEAR}年の目標・実行計画</h2><p>Notion正本の期限・目的と完了を直接集計。財務目標・実績は管理会計の正本で確認します。</p></div>
   {message?<p role="alert">{message}。未取得を0件と判定しません。</p>:!annual?<p role="status">年間計画を取得中…</p>:<>
    <div className="sb-total"><strong>年間の作業進捗</strong><Progress n={count(rows)} partial={annual.truncated}/><small>{annual.truncated?'一部取得のみ。率は未確定。':`完全取得：${annual.lastSuccessfulSync??annual.generatedAt??'時刻未確認'}`}</small><small>開始・終了・期限・期日が{YEAR}年の非アーカイブ行だけ。売買金額の達成率ではありません。</small><small>開始・終了・工数が全て入力済み：{rows.filter(t=>dateOnly(t.planStart)&&dateOnly(t.planEnd)&&Number.isFinite(t.estimatedHours)).length}/{rows.length}件｜見積工数の取得分：{rows.reduce((sum,t)=>sum+(Number.isFinite(t.estimatedHours)&&t.estimatedHours!>=0?t.estimatedHours!:0),0).toFixed(1)}h（外部待ちは含みません）</small></div>
    <div className="sb-goals">{groups.map(([goal,tasks])=><details key={goal}><summary><span>{goal}</span><Progress n={count(tasks)} partial={annual.truncated}/></summary><ul>{tasks.map(t=><li key={t.id}><a href={t.url} target="_blank" rel="noopener noreferrer">{t.title}</a> <small>{t.completed?'完了':'未完了'}・{taskDate(t)}</small></li>)}</ul></details>)}</div>
    <div className="sb-mode"><button type="button" aria-pressed={mode==='gantt'} onClick={()=>setMode('gantt')}>ガント</button><button type="button" aria-pressed={mode==='table'} onClick={()=>setMode('table')}>表</button><button type="button" aria-pressed={mode==='daily'} onClick={()=>setMode('daily')}>毎日</button></div>
    {mode==='gantt'&&<div className="sb-months">{MONTHS.map(m=>{const n=count(rows.filter(t=>Number(taskDate(t)?.slice(5,7))===m));return <button type="button" aria-pressed={month===m} key={m} onClick={()=>setMonth(month===m?null:m)}><strong>{m}月</strong><span>{n.done}/{n.total}{annual.truncated?'*':''}</span></button>})}</div>}
    <div className="sb-timeline" aria-label={mode==='gantt'?'2027ガントチャート':'2027作業一覧'}>
     <h3>{month?month+'月':'年間'}の作業（{visible.length}件）</h3>
     {mode==='gantt'&&<div className="sb-axis">{MONTHS.map(m=><span key={m}>{m}</span>)}</div>}
     {visible.map(t=>{const span=ganttSpan(t);return <div className="sb-timeline-row" key={t.id}>
      <a href={t.url} target="_blank" rel="noopener noreferrer">{t.title}</a><span className="sb-task-state">{t.completed?'完了':'未完了'}</span>
      <div className="sb-task-dates"><span>開始 {dateOnly(t.planStart)??'未設定'}</span><span>終了 {dateOnly(t.planEnd)??'未設定'}</span><span>見積 {hour(t)}</span>{dateOnly(t.deadline)&&<span>期限 {dateOnly(t.deadline)}</span>}</div>
      {mode==='gantt'&&(span?<div className="sb-track" aria-label="計画期間"><div className={t.completed?'sb-bar done':'sb-bar'} style={{left:span.left+'%',width:span.width+'%'}}/></div>:<small>計画期間未設定・不整合</small>)}
      {t.executionWbs&&<details><summary>作業WBS</summary><p className="sb-wbs">{t.executionWbs}</p></details>}
     </div>})}
    </div>
   </>}
  </>}
  {view==='projects'&&<div className="sb-heading"><h2>進行中のプロジェクト</h2><p>Notionの未完了タスク {activeTasks.length}件{partial?'（取得分）':''}。下の既存タスク・進行中物件から更新できます。</p><a href="#crm">取引・相手先CRM ↗</a></div>}
  {view==='bank'&&<div className="sb-heading"><h2>銀行開拓・資金調達</h2><p>Notionの件名・分類・目的で該当する未完了作業 {banks.length}件{partial?'（取得分）':''}。以下に絞り込み表示します。送信・審査の状態は各原本で確認してください。</p></div>}
 </section>;
}
