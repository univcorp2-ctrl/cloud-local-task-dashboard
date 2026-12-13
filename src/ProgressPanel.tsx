import { useCallback, useEffect, useState } from 'react';
import { authHeaders, useOwnerToken, type ControlSnapshot, type Kpi } from './controlState';
import './progress.css';

type Agent = { ai: string; sent7: number; rows7: number; lastAt: string | null };
type Contact = { counterpart: string; lastReply?: string; nextFollow?: string; thread?: string | null; result?: string };
type Day = { day: string; sent: number; replies: number };
type Progress = {
  generatedAt: string;
  kpi: { sent?: number; replies?: number; docs?: number; errors?: number; sentUnknownActor?: number };
  agents: Agent[]; ballOurs: Contact[]; due: Contact[]; daily: Day[];
};

type MasterTask = { id: string; url: string; title: string; owner?: string; assignedAi?: string; executor?: string;
  status?: string; executionStatus?: string; completed?: boolean; priorityClass?: string; order?: number | null;
  deadline?: string | null; plannedDue?: string | null; nextAction?: string; lastEditedAt?: string | null };
type MasterTasks = { generatedAt: string; truncated?: boolean; tasks: MasterTask[] };
type PrivateRead<T> = { value: T | null; failed: boolean };
const noData = <T,>(): PrivateRead<T> => ({value: null, failed: false});
const timestamp = (s?: string | null) => {
  const t=parseTime(s);
  if(t===null)return '未確認';
  return new Intl.DateTimeFormat('ja-JP',{timeZone:'Asia/Tokyo',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'}).format(t);
};
const taskDate=(value?:string|null)=>!value?'未設定':/^\d{4}-\d{2}-\d{2}$/.test(value)?value.replaceAll('-','/'):timestamp(value);
const numberText=(v?:number|null,unit='')=>typeof v==='number'&&Number.isFinite(v)?v.toLocaleString('ja-JP')+unit:'未確認';
const rank=(value?:string)=>{const i='⓪①②③④⑤'.indexOf(value?.charAt(0)??'?');return i>=0?i:9;};
function taskPriority(a:MasterTask,b:MasterTask){
  return rank(a.priorityClass)-rank(b.priorityClass)||(a.order??Number.MAX_SAFE_INTEGER)-(b.order??Number.MAX_SAFE_INTEGER)
    || (parseTime(a.deadline??a.plannedDue)??Infinity)-(parseTime(b.deadline??b.plannedDue)??Infinity);
}
async function readPrivate<T>(url:string,init:RequestInit,valid:(value:T)=>boolean):Promise<PrivateRead<T>>{
  try{
    const res=await fetch(url,init);
    if(!res.ok)return {value:null,failed:true};
    const value=await res.json() as T;
    return valid(value)?{value,failed:false}:{value:null,failed:true};
  }catch{return {value:null,failed:true};}
}
const AI_LABEL: Record<string, string> = { claude: 'Claude', muse: 'Muse', antigravity: 'Antigravity', codex: 'Codex', unknown: '記録なし' };
const parseTime = (s?: string | null) => {
  if (!s) return null;
  const iso = /^\d{4}-\d{2}-\d{2}$/.test(s) ? `${s}T00:00:00+09:00` : s;
  const t = Date.parse(iso);
  return Number.isNaN(t) ? null : t;
};
const hoursSince = (s?: string | null) => { const t = parseTime(s); return t === null ? null : (Date.now() - t) / 3_600_000; };
const fmt = (s?: string | null) => {
  const t = parseTime(s);
  if (t === null) return '—';
  return new Intl.DateTimeFormat('ja-JP', { timeZone: 'Asia/Tokyo', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(t));
};
const lamp = (h: number | null) => h === null ? 'off' : h <= 24 ? 'ok' : h <= 72 ? 'warn' : 'stop';
const lampText = { ok: '24時間以内に動いた', warn: '1〜3日動いていない', stop: '3日以上止まっている', off: '記録なし' } as const;
const safeHref = (u?: string | null) => (u && /^https:\/\//.test(u) ? u : null);

export default function ProgressPanel({ onConnect }: { onConnect: () => void }) {
  const [token] = useOwnerToken();
  const [data, setData] = useState<Progress | null>(null);
  const [error, setError] = useState('');
  const [tasks,setTasks]=useState(noData<MasterTasks>);
  const [metrics,setMetrics]=useState(noData<ControlSnapshot>);
  const load = useCallback(async (signal:AbortSignal) => {
    const options:RequestInit={headers:authHeaders(),credentials:'same-origin',cache:'no-store',signal};
    try {
      const r = await fetch('/api/progress', options);
      const j = await r.json() as Progress & { error?: string };
      if(signal.aborted)return;
      if (!r.ok) { setError(j.error ?? `HTTP ${r.status}`);setData(null);setTasks(noData<MasterTasks>());setMetrics(noData<ControlSnapshot>());return; }
      setError(''); setData(j);
      const [taskRead,kpiRead]=await Promise.all([
        readPrivate<MasterTasks>('/api/private-tasks',options,v=>Boolean(v&&Array.isArray(v.tasks))),
        readPrivate<ControlSnapshot>('/api/state',options,v=>Boolean(v?.authenticated&&Array.isArray(v.kpis)))
      ]);
      if(!signal.aborted){setTasks(taskRead);setMetrics(kpiRead);}
    } catch { if(!signal.aborted){setError('network_error');setData(null);setTasks(noData<MasterTasks>());setMetrics(noData<ControlSnapshot>());} }
  }, []);
  useEffect(() => {
    const controller=new AbortController();
    void load(controller.signal);
    const id=window.setInterval(()=>void load(controller.signal),60_000);
    return()=>{controller.abort();window.clearInterval(id);};
  }, [load, token]);

  if (error === 'authentication_required' || error === 'invalid_token' || error === 'owner_token_required') {
    return <section className="pg-card"><p>進捗を見るには接続が必要です。</p><button type="button" className="pg-btn" onClick={onConnect}>接続する</button></section>;
  }
  if (error) return <section className="pg-card pg-error"><p>進捗データを読めませんでした（{error}）。60秒後に自動で再試行します。</p></section>;
  if (!data) return <section className="pg-card"><p>読み込み中…</p></section>;

  const k = data.kpi;
  const sent = Number(k.sent ?? 0), replies = Number(k.replies ?? 0);
  const rate = sent ? Math.round((replies / sent) * 1000) / 10 : 0;
  const unknownShare = sent ? Math.round((Number(k.sentUnknownActor ?? 0) / sent) * 100) : 0;
  const maxDay = Math.max(1, ...data.daily.map((d) => Number(d.sent) + Number(d.replies)));

  const dated=(tasks.value?.tasks??[]).filter(t=>!t.completed&&(t.deadline||t.plannedDue)).sort(taskPriority);
  const records=metrics.value?.kpis??[];
  const kdis=records.filter(m=>m.group?.toLowerCase()==='kdi');
  const kpis=records.filter(m=>m.group?.toLowerCase()!=='kdi');
  const renderMeasurement=(m:Kpi)=><li key={m.id}>
    <span className="pg-name">{safeHref(m.link)?<a href={safeHref(m.link)!} target="_blank" rel="noreferrer">{m.label}</a>:m.label}</span>
    <span className="pg-meta">目標 {numberText(m.target,m.unit)} ／ 実績 {numberText(m.actual,m.unit)} · 対象 {m.period||'未確認'} · 記録時点 {timestamp(m.updatedAt)} · {m.source||'出典未確認'}</span>
  </li>;
  return (
    <div className="pg">
      <section className="pg-card" id="pg-master-deadlines">
        <h2>業務の締切・担当</h2>
        <p className="pg-muted">マスタータスクDB · 取得 {timestamp(tasks.value?.generatedAt)} JST{tasks.value?.truncated?' · 一部取得':''}</p>
        {tasks.failed?<p>業務締切を取得できません。未確認です。</p>:!tasks.value?<p>取得中…</p>:dated.length===0?<p>取得した未完了タスクに日付登録はありません。</p>:<>
          <p className="pg-muted">日付あり {dated.length}件のうち上位{Math.min(dated.length,12)}件。優先区分・実行順位順。日付のないものは <a href="https://app.notion.com/p/5f61a18de1f84eac84ac355126311f8b" target="_blank" rel="noreferrer">マスター全件</a> で確認してください。</p>
          <ul className="pg-list">{dated.slice(0,12).map(t=><li key={t.id}>
            <span className="pg-name">{safeHref(t.url)?<a href={t.url} target="_blank" rel="noreferrer">{t.title}</a>:t.title}
              {t.nextAction&&<small> · 次：{t.nextAction}</small>}</span>
            <span className="pg-meta">{t.priorityClass||'優先区分未設定'} · 締切 {taskDate(t.deadline)} · 内部期日 {taskDate(t.plannedDue)} · 担当 {t.owner||'未設定'}{t.assignedAi?` ／ ${t.assignedAi}`:''}{t.executor?` ／ ${t.executor}`:''} · 状態 {t.status||'未確認'}{t.executionStatus&&t.executionStatus!==t.status?` ／ ${t.executionStatus}`:''}</span>
          </li>)}</ul>
        </>}
      </section>

      <section className="pg-card" id="pg-measurement">
        <h2>KPI（成果）・KDI（行動）</h2>
        <p className="pg-muted">登録指標の取得 {timestamp(metrics.value?.generatedAt)} JST。未確認は0と区別します。</p>
        <h3>KPI</h3>
        {kpis.length?<ul className="pg-list">{kpis.map(renderMeasurement)}</ul>:<p>目標・実績：{metrics.failed?'取得できず未確認':'登録指標なし／未確認'}</p>}
        <h3>KDI</h3>
        {kdis.length?<ul className="pg-list">{kdis.map(renderMeasurement)}</ul>:<p>登録KDIの目標・実績：{metrics.failed?'取得できず未確認':'未確認'}</p>}
        <ul className="pg-list"><li><span className="pg-name">送信の記録（send_log）</span>
          <span className="pg-meta">目標 未確認 ／ 実績 {numberText(k.sent,'件')} · 今日と過去7暦日（日本時間） · 集計 {timestamp(data.generatedAt)} JST</span>
        </li></ul>
      </section>
      <section className={`pg-card pg-alert ${data.ballOurs.length ? 'hot' : 'calm'}`} id="pg-ball">
        <div className="pg-alert-head">
          <h2>相手から返信あり・こちらが未返信</h2>
          <span className="pg-big">{data.ballOurs.length}<small>件</small></span>
        </div>
        {data.ballOurs.length === 0 ? <p className="pg-muted">いまボールがこちらにある相手はいません。</p> : (
          <ul className="pg-list">
            {data.ballOurs.map((c) => {
              const href = safeHref(c.thread);
              const h = hoursSince(c.lastReply);
              return <li key={c.counterpart} className={h !== null && h > 24 ? 'late' : ''}>
                <span className="pg-name">{href ? <a href={href} target="_blank" rel="noreferrer">{c.counterpart}</a> : c.counterpart}</span>
                <span className="pg-meta">{c.result === 'docs_received' ? '資料受領' : '返信'}・{fmt(c.lastReply)}{h !== null && h > 24 ? `（${Math.floor(h / 24)}日放置）` : ''}</span>
              </li>;
            })}
          </ul>
        )}
      </section>

      <section className="pg-kpis" id="pg-kpi" aria-label="直近7日の数字">
        <div className="pg-kpi"><span>送信</span><strong>{sent}</strong><small>直近7日</small></div>
        <div className="pg-kpi"><span>返信・資料</span><strong>{replies}</strong><small>返信率 {rate}%</small></div>
        <div className="pg-kpi"><span>今日が連絡予定</span><strong>{data.due.length}</strong><small>期日超え含む</small></div>
        <div className={`pg-kpi ${unknownShare > 20 ? 'bad' : ''}`}><span>送った人の記録なし</span><strong>{unknownShare}%</strong><small>送信のうち</small></div>
      </section>

      <section className="pg-card" id="pg-agents">
        <h2>AIごとの稼働ランプ</h2>
        <div className="pg-agents">
          {data.agents.map((a) => {
            const l = lamp(hoursSince(a.lastAt));
            return <div key={a.ai} className={`pg-agent ${l}`}>
              <span className="pg-dot" aria-hidden="true" />
              <div><strong>{AI_LABEL[a.ai] ?? a.ai}</strong><small>{lampText[l]}</small></div>
              <div className="pg-agent-num"><b>{a.sent7}</b><small>送信/7日</small></div>
              <div className="pg-agent-last"><small>最後</small>{fmt(a.lastAt)}</div>
            </div>;
          })}
        </div>
      </section>

      <section className="pg-card" id="pg-due">
        <h2>今日フォローする相手</h2>
        {data.due.length === 0 ? <p className="pg-muted">期日が来ている相手はいません。</p> : (
          <ul className="pg-list">
            {data.due.map((c) => {
              const href = safeHref(c.thread);
              return <li key={c.counterpart}>
                <span className="pg-name">{href ? <a href={href} target="_blank" rel="noreferrer">{c.counterpart}</a> : c.counterpart}</span>
                <span className="pg-meta">予定 {fmt(c.nextFollow)}</span>
              </li>;
            })}
          </ul>
        )}
      </section>

      <section className="pg-card" id="pg-daily">
        <h2>日ごとの送信と返信（14日）</h2>
        <div className="pg-bars">
          {data.daily.map((d) => (
            <div key={d.day} className="pg-bar" title={`${d.day} 送信${d.sent}・返信${d.replies}`}>
              <div className="pg-bar-stack" style={{ height: `${((Number(d.sent) + Number(d.replies)) / maxDay) * 100}%` }}>
                <span className="r" style={{ flex: Number(d.replies) || 0 }} />
                <span className="s" style={{ flex: Number(d.sent) || 0 }} />
              </div>
              <small>{d.day.slice(5).replace('-', '/')}</small>
            </div>
          ))}
        </div>
        <p className="pg-legend"><span className="s" />送信 <span className="r" />返信・資料</p>
      </section>
      <p className="pg-foot">出典：Cloudflare D1 hiro-data（send_log）・取得 {fmt(data.generatedAt)}・60秒ごとに更新</p>
    </div>
  );
}
