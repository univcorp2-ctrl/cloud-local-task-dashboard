import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { authHeaders, useOwnerToken } from './controlState';
import './ai-discussion.css';

const labels = { muse: 'Muse', antigravity: 'Antigravity', 'claude-duet': 'Claude Duet', ollama: 'Ollama', grok: 'Grok', gemini: 'Gemini', dot: 'Dot' } as const;
type Agent = keyof typeof labels;
type Connection = { id: Agent; configured: boolean; lastSeen: string | null; lastReply: string | null };
type Turn = { position: number; agent: Agent; role: string; reply: string | null; replied_at: string | null; claim_until: string | null; evidence_id: string | null };
type Discussion = { id: string; task_id: string; title: string; brief: string; created_at: string; expires_at: string; stopped_at: string | null; turns: Turn[] };
type Task = { id: string; title: string; category?: string };
const known = Object.keys(labels) as Agent[];
const readDiscussionRoute = () => {
  const params = new URLSearchParams(location.hash.split('?')[1]);
  return { task:params.get('task') ?? '', thread:params.get('thread') ?? '' };
};
const threadHref = (task = '', thread = '') => {
  const params = new URLSearchParams();
  if(task)params.set('task',task);
  if(thread)params.set('thread',thread);
  return '#discuss' + (params.size ? '?' + params.toString() : '');
};
const latestActivity = (d: Discussion) => d.turns.reduce((at,t) => (t.replied_at && t.replied_at > at) ? t.replied_at : at, d.created_at);
const replyCount = (d: Discussion) => d.turns.filter(t => t.reply?.trim()).length;
const isConnectionTest = (d: Discussion) => /^【(?:接続検証・)?架空の議題\s+TCC-SMOKE[^】]*】/.test(d.brief.trim());
const questionOf = (d: Discussion) => isConnectionTest(d) ? d.brief.trim().replace(/^【[^】]+】\s*/, '') : d.brief.trim();
const preview = (s: string, limit = 105) => {
  const flat = s.replace(/\s+/g, ' ').trim();
  return flat.length > limit ? flat.slice(0, limit) + '…' : flat;
};
const speakersOf = (d: Discussion) => [...new Set(d.turns.filter(t => t.reply?.trim()).map(t => labels[t.agent] || '記録上の担当AI'))];
const timelineStamp = (v: string) => {
  const date = new Date(v);
  return Number.isFinite(date.valueOf()) ? new Intl.DateTimeFormat('ja-JP',{timeZone:'Asia/Tokyo',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'}).format(date) : '時刻不明';
};
const stamp = (v: string) => new Date(v).toLocaleString('ja-JP', { timeZone: 'Asia/Tokyo' });
const live = (v: string | null) => Boolean(v && Date.now() - Date.parse(v) < 5 * 60000);
const state = (v: Discussion) => v.turns.length > 0 && v.turns.every(t => t.reply) ? '完了' : v.stopped_at ? '停止' : Date.parse(v.expires_at) <= Date.now() ? '期限切れ' : '進行中';
const agentColors: Record<Agent, string> = { muse:'#0e7490', antigravity:'#1d4ed8', 'claude-duet':'#b45309', ollama:'#166534', grok:'#374151', gemini:'#9d174d', dot:'#6d28d9' };
function DebateOutcome({ discussion }: { discussion: Discussion }) {
  const done = state(discussion) === '完了';
  const last = discussion.turns.at(-1);
  const arrived = replyCount(discussion);
  const decision = done && last?.reply && /結論|総括|最終判断|取りまとめ/.test(last.role) ? last : null;
  const excerpt = decision?.reply?.trim().replace(/\s+/g, ' ') ?? '';
  return <div className="ai-debate-outcome">
    <strong>結論</strong>
    {decision ? <><small>{labels[decision.agent]}の最終発言から抜粋</small><p>{excerpt.length > 240 ? excerpt.slice(0, 240) + '…' : excerpt}</p></> :
      <p>{done ? '結論の記録はありません。各AIの発言は下にあります。'
        : 'まだ確定していません（' + arrived + '/' + discussion.turns.length + '件の応答・' + state(discussion) + '）。'}</p>}
  </div>;
}
const errorText = '操作を確認できませんでした。再読み込みして状態を確認してください。';
async function post(body: object) {
  const response = await fetch('/api/ai-discussion', { method: 'POST', headers: authHeaders({ 'Content-Type': 'application/json' }), credentials: 'same-origin', body: JSON.stringify(body) });
  if (!response.ok) throw Error('HTTP ' + response.status);
  return response.json();
}

export default function AiDiscussion({ onConnect }: { onConnect: () => void }) {
  const [ownerToken] = useOwnerToken();
  const [connections, setConnections] = useState<Connection[]>([]);
  const [discussions, setDiscussions] = useState<Discussion[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [taskError, setTaskError] = useState(false);
  const [selected, select] = useState(() => readDiscussionRoute().task);
  const [route, setRoute] = useState(readDiscussionRoute);
  const [themeQuery, setThemeQuery] = useState('');
  const [filter, setFilter] = useState<'work'|'test'|'all'>('work');
  const [scopeStatus, setScopeStatus] = useState<'loading'|'ok'|'error'>('ok');
  const focusOnNextRead = useRef(false);
  const reader = useRef<HTMLDivElement>(null);
  const themeInput = useRef<HTMLInputElement>(null);
  const focusOnTopics = useRef(false);
  const [brief, setBrief] = useState('');
  const [allowed, setAllowed] = useState(false);
  const [participants, setParticipants] = useState<Agent[]>(() => known.filter(id => id !== 'ollama' && id !== 'grok' && id !== 'gemini'));
  const [rounds, setRounds] = useState(1);
  const [requestId, setRequestId] = useState<string | null>(null);
  const [status, setStatus] = useState<'loading' | 'auth' | 'error' | 'ok'>('loading');
  const [busy, setBusy] = useState(false);
  const [event, setEvent] = useState('');
  const [secret, setSecret] = useState<{ id: Agent; token: string } | null>(null);
  const [pendingKey, setPendingKey] = useState<{ id: Agent; mode: 'pair' | 'revoke' } | null>(null);
  const [device, setDevice] = useState<Agent>('antigravity');
  const [fingerprint, setFingerprint] = useState('');
  const [pendingStop, setPendingStop] = useState<string | null>(null);
  useEffect(() => {
    const onHash = () => {
      if (location.hash.split('?')[0] !== '#discuss') return;
      const next = readDiscussionRoute();
      setRoute(next);
      if(next.task)select(next.task);
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  const topics = useMemo(() => {
    const map = new Map<string,{id:string;title:string;threads:Discussion[]}>();
    for (const t of tasks) map.set(t.id,{id:t.id,title:t.title,threads:[]});
    for (const d of discussions) {
      const entry = map.get(d.task_id) ?? {id:d.task_id,title:d.title,threads:[]};
      if (!map.has(d.task_id)) map.set(d.task_id,entry);
      entry.threads.push(d);
    }
    for(const topic of map.values())topic.threads.sort((a,b)=>latestActivity(b).localeCompare(latestActivity(a)));
    return [...map.values()].sort((a,b)=>(b.threads[0] ? latestActivity(b.threads[0]) : '').localeCompare(a.threads[0] ? latestActivity(a.threads[0]) : '')||a.title.localeCompare(b.title,'ja'));
  }, [tasks,discussions]);
  const topic = topics.find(t=>t.id===route.task);
  const viewing = topic?.threads.find(t=>t.id===route.thread) ?? (!route.thread ? topic?.threads.find(t=>!isConnectionTest(t)) ?? topic?.threads[0] : undefined);
  const comparable=(value: string)=>value.normalize('NFKC').toLocaleLowerCase();
  const query=comparable(themeQuery.trim());
  const visibleThreads=(entries: Discussion[])=>filter==='test' ? entries.filter(isConnectionTest) : filter==='work' ? entries.filter(d=>!isConnectionTest(d)) : entries;
  const shown=topics.flatMap(t=>{
    const matching=visibleThreads(t.threads).filter(d=>!query||comparable(t.title+' '+questionOf(d)).includes(query));
    const emptyMatch = filter==='all' && t.threads.length===0 && (!query || comparable(t.title).includes(query));
    return matching.length || emptyMatch ? [{...t,threads:matching}] : [];
  });
  const businessCount=discussions.filter(d=>!isConnectionTest(d)).length;
  const testCount=discussions.length-businessCount;
  const open = (taskId: string, threadId = '') => {
    focusOnNextRead.current = Boolean(taskId);
    focusOnTopics.current = !taskId;
    setRoute({task:taskId,thread:threadId});
    if(taskId)select(taskId);
    location.hash = threadHref(taskId,threadId);
  };
  useEffect(() => {
    const phone = window.matchMedia?.('(max-width: 700px)').matches;
    if (!topic && focusOnTopics.current) {
      focusOnTopics.current = false;
      if (phone) window.scrollTo({ top: 0, behavior: 'instant' });
      // Focus the list container, not the search field (which would open the iOS keyboard).
      themeInput.current?.closest('nav')?.focus({ preventScroll: true });
      return;
    }
    if(!topic || !focusOnNextRead.current || !reader.current)return;
    focusOnNextRead.current=false;
    reader.current.focus({preventScroll:true});
    if (phone) window.scrollTo({ top: 0, behavior: 'instant' });
    else reader.current.scrollIntoView?.({block:'start'});
  },[topic,viewing?.id]);
  const task = tasks.find(t => t.id === selected);
  const ready = participants.every(id => connections.some(c => c.id === id && live(c.lastSeen)));

  const refresh = useCallback(async (signal?: AbortSignal) => {
    try {
      const resp = await fetch('/api/ai-discussion', { cache: 'no-store', credentials: 'same-origin', headers: authHeaders(), signal });
      if (signal?.aborted) return;
      if ([401, 403].includes(resp.status)) { setStatus('auth'); setSecret(null); setDiscussions([]); setTasks([]); return; }
      if (!resp.ok) throw Error('unavailable');
      const data = await resp.json() as { agents: Connection[]; discussions: Discussion[] };
      if (signal?.aborted) return;
      setConnections(data.agents);
      setDiscussions(old=>{
        const map=new Map(old.map(d=>[d.id,d]));
        for(const d of data.discussions)map.set(d.id,d);
        return [...map.values()];
      });
      setStatus('ok');
    } catch { if (!signal?.aborted) setStatus('error'); }
  }, [ownerToken]);
  useEffect(() => {
    const ctrl = new AbortController();
    void refresh(ctrl.signal);
    const timer = window.setInterval(() => { if (!document.hidden) void refresh(ctrl.signal); }, 10000);
    return () => { ctrl.abort(); window.clearInterval(timer); };
  }, [refresh]);
  useEffect(() => {
    if(status!=='ok' || !route.task || !/^(?:[a-f0-9]{32}|[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})$/i.test(route.task)) return;
    const ctrl = new AbortController();
    setScopeStatus('loading');
    const params = new URLSearchParams({task:route.task});
    if(route.thread)params.set('thread',route.thread);
    void fetch('/api/ai-discussion?'+params.toString(),{cache:'no-store',credentials:'same-origin',headers:authHeaders(),signal:ctrl.signal})
      .then(async res=>{
        if(ctrl.signal.aborted)return;
        if(res.status===401||res.status===403){setStatus('auth');setDiscussions([]);setTasks([]);return;}
        if(!res.ok)throw Error('thread');
        const data=await res.json() as {discussions:Discussion[]};
        if(ctrl.signal.aborted)return;
        if(!Array.isArray(data.discussions))throw Error('threads');
        setDiscussions(old=>{
          const map=new Map(old.map(d=>[d.id,d]));
          for(const d of data.discussions)if(d.task_id===route.task)map.set(d.id,d);
          return [...map.values()];
        });
        setScopeStatus('ok');
      }).catch(()=>{if(!ctrl.signal.aborted)setScopeStatus('error')});
    return ()=>ctrl.abort();
  },[status,route.task,route.thread,ownerToken]);
  useEffect(() => {
    if (status !== 'ok') return;
    const ctrl = new AbortController();
    setTaskError(false);
    void fetch('/api/private-tasks', { cache: 'no-store', credentials: 'same-origin', headers: authHeaders(), signal: ctrl.signal })
      .then(async res => {
        if (!res.ok) throw Error('tasks');
        const data = await res.json() as { tasks: Task[] };
        if (!Array.isArray(data.tasks)) throw Error('tasks');
        if (!ctrl.signal.aborted) setTasks(data.tasks);
      }).catch(() => { if (!ctrl.signal.aborted) setTaskError(true); });
    return () => ctrl.abort();
  }, [status, ownerToken]);

  async function start(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!task || !allowed || participants.length < 2 || !brief.trim() || busy) return;
    const id = requestId ?? crypto.randomUUID();
    setRequestId(id); setBusy(true); setEvent('');
    try {
      await post({ action: 'start', id, taskId: task.id, title: task.title, brief, participants, rounds, reviewed: true });
      setBrief(''); setAllowed(false); setRequestId(null); open(task.id,id);
      setEvent('議論を作成しました。発言が届くまでは参加未確認です。');
      await refresh();
    } catch { setEvent(errorText); }
    finally { setBusy(false); }
  }

  async function changeKey(id: Agent, mode: 'pair' | 'revoke') {
    setSecret(null); setEvent(''); setBusy(true); setPendingKey(null);
    try {
      const data = await post({ action: mode, agent: id });
      if (mode === 'pair') setSecret({ id, token: data.token });
      else setEvent(labels[id] + ' の接続キーを無効化しました。');
      await refresh();
    } catch { setEvent(errorText); }
    finally { setBusy(false); }
  }
  async function enroll() {
    if (!/^[a-f0-9]{64}$/.test(fingerprint) || busy) return;
    setBusy(true); setEvent('');
    try {
      await post({action: 'register-device', agent: device, fingerprint});
      setFingerprint(''); setEvent(labels[device] + ' のデバイスを登録しました。応答を確認するまで認証待ちです。');
      await refresh();
    } catch { setEvent(errorText); } finally { setBusy(false); }
  }
  async function stop(id: string) {
    setBusy(true); setEvent(''); setPendingStop(null);
    try { await post({ action: 'stop', id }); await refresh(); setEvent('議論を停止しました。'); }
    catch { setEvent(errorText); } finally { setBusy(false); }
  }

  if (status !== 'ok') return <section id="ai-discussion" className="panel ai-debate" aria-labelledby="ai-debate-title">
    <h2 id="ai-debate-title">テーマ別の会話</h2>
    <p role="status">{status === 'auth' ? 'タスクと発言を見るにはオーナー接続が必要です。' : status === 'error' ? '議論のデータに接続できません。未接続のままです。' : '接続を確認中…'}</p>
    {status === 'auth' && <button className="th-btn" type="button" onClick={onConnect}>オーナー接続</button>}
    {status === 'error' && <button className="th-btn" type="button" onClick={() => void refresh()}>再確認</button>}
  </section>;
  return <section id="ai-discussion" className={'panel ai-debate' + (topic ? ' ai-debate-reading' : '')} aria-labelledby="ai-debate-title">
    <div className="ai-debate-head"><div><h2 id="ai-debate-title">テーマ別の会話</h2><p>論点、各AIの発言、結論を読み返せます。担当や期限は<a href="#progress?view=ai-handoff">進捗・引き継ぎ</a>へ。</p></div>
      <button className="th-btn" type="button" disabled={busy} onClick={() => void refresh()}>↻ 更新</button></div>
    <div className={'ai-thread-workspace' + (topic ? ' has-topic' : '')}>
      <nav className="ai-topic-list" tabIndex={-1} aria-label="会話のテーマ">
        <div className="ai-topic-filters" aria-label="表示する会話">
          <button type="button" aria-pressed={filter==='work'} onClick={()=>setFilter('work')}>実務の会話</button>
          <button type="button" aria-pressed={filter==='test'} onClick={()=>setFilter('test')}>接続テスト{testCount ? ' '+testCount+'件' : ''}</button>
          <button type="button" aria-pressed={filter==='all'} onClick={()=>setFilter('all')}>全テーマ</button>
        </div>
        <label>テーマ・論点で検索<input type="search" ref={themeInput} value={themeQuery} onChange={e=>setThemeQuery(e.target.value)} placeholder="例：契約、融資、出品" /></label>
        {!shown.length && <div className="ai-topic-empty" role="status">
          <strong>{!query && filter==='work' && businessCount===0 ? '実務の会話はまだ記録されていません' : '該当するテーマはありません'}</strong>
          {!query && filter==='work' && businessCount===0 && <p>会話の発言と作業の進捗は別です。{testCount>0?'接続確認のやり取りは「接続テスト」に分けています。':'AIが返答すると、ここに表示されます。'}</p>}
        </div>}
        <ul>{shown.map(t=>{
          const last=t.threads[0];
          const speakers=last?speakersOf(last):[];
          return <li key={t.id}>
            <a href={threadHref(t.id,last?.id)} aria-current={topic?.id===t.id?'page':undefined} onClick={e=>{if(!e.metaKey&&!e.ctrlKey&&!e.shiftKey&&!e.altKey){e.preventDefault();open(t.id,last?.id)}}}>
              <strong>{t.title}</strong>
              {last ? <>
                {isConnectionTest(last) && <span className="ai-test-mark">接続テスト</span>}
                <span className="ai-topic-question">{preview(questionOf(last))}</span>
                <small>{speakers.length ? speakers.join('・')+'が発言' : '発言待ち'} · {replyCount(last)}件 · {timelineStamp(latestActivity(last))}</small>
                {t.threads.length>1&&<small>{t.threads.length}スレッド</small>}
              </> : <small>会話の記録なし</small>}
            </a>
          </li>;
        })}</ul>
      </nav>
      {topic ? <div className="ai-thread-reader" ref={reader} tabIndex={-1} aria-label="テーマの会話">
        <a className="th-btn ai-topics-back" href="#discuss" onClick={e=>{e.preventDefault();open('')}}>‹ テーマ一覧へ</a>
        <h3>{topic.title}</h3>
        {topic.threads.length > 1 && <label>スレッドを選ぶ<select value={viewing?.id ?? ''} onChange={e=>open(topic.id,e.target.value)}>
          <option value="" disabled>スレッドを選択</option>
          {topic.threads.map(d=><option key={d.id} value={d.id}>{isConnectionTest(d)?'接続テスト · ':''}{timelineStamp(d.created_at)} · {preview(questionOf(d),43)}</option>)}
        </select></label>}
        {viewing ? <article className="ai-debate-session" aria-label="選択中のスレッド">
          <header>
            {isConnectionTest(viewing)&&<span className="ai-test-mark">接続テスト · 実務の議論ではありません</span>}
            <small>{state(viewing)} · {replyCount(viewing)}/{viewing.turns.length}発言 · {timelineStamp(viewing.created_at)}</small>
            <a className="ai-thread-permalink" href={threadHref(topic.id,viewing.id)}>このスレッドへのリンク</a>
          </header>
          <div className="ai-thread-origin"><strong>話し合ったテーマ</strong><p className="ai-debate-text">{questionOf(viewing) || '論点は記録されていません。'}</p></div>
          <DebateOutcome discussion={viewing} />
          <p className="ai-thread-separator">各AIの発言 · {replyCount(viewing)}件（順番どおり）</p>
          <ol className="ai-debate-turns" aria-label="AIの返答">
            {viewing.turns.map((t,index)=>{
              const prior=viewing.turns.slice(0,index).filter(v=>v.reply);
              const served=Boolean(t.reply || (t.claim_until && Date.parse(t.claim_until)>Date.now()));
              const agent=labels[t.agent]||'記録上の担当AI';
              return <li key={t.position} style={{borderInlineStart:'4px solid '+(agentColors[t.agent]||'#64748b')}}>
                <div className="ai-thread-author"><span className="ai-turn-number" aria-label={String(index+1)+'番目'}>{index+1}</span><strong style={{color:agentColors[t.agent]}}>{agent}</strong>{t.replied_at&&<time dateTime={t.replied_at}>{timelineStamp(t.replied_at)}</time>}</div>
                {t.reply ? <p className="ai-debate-text">{t.reply}</p> : <p>{state(viewing)!=='進行中'?'返答なし':viewing.turns.slice(0,index).some(p=>!p.reply)?'前の返答待ち':served?'処理中':'応答待ち'}</p>}
                <details><summary>{t.reply?'このAIに渡した依頼文':served?'配信した依頼文':'送信予定の依頼内容'}</summary>
                  <dl className="ai-debate-prompt"><dt>担当への指示</dt><dd>{t.role}</dd><dt>共有した論点</dt><dd>{viewing.brief}</dd>
                    {prior.length>0 && <><dt>{served?'渡された直前までの発言':'現在までの発言（予定）'}</dt><dd><ul>{prior.map(p=><li key={p.position}><strong>{labels[p.agent]||'AI'}</strong><span>{p.reply}</span></li>)}</ul></dd></>}
                  </dl>
                  {t.evidence_id && <small>実行参照：{t.evidence_id}</small>}
                </details>
              </li>;
            })}
          </ol>
          {state(viewing)==='進行中' && (pendingStop===viewing.id?<p>残りの発言を止めます。 <button className="th-btn" type="button" disabled={busy} onClick={()=>void stop(viewing.id)}>停止を確定</button> <button className="th-btn" type="button" onClick={()=>setPendingStop(null)}>戻る</button></p>:<button className="th-btn" type="button" disabled={busy} onClick={()=>setPendingStop(viewing.id)}>議論を停止</button>)}
        </article> : <p role="status">{scopeStatus==='loading'?'テーマの会話を読み込み中…':scopeStatus==='error'?'テーマの会話を取得できませんでした。':route.thread?'指定のスレッドは取得できません。テーマ一覧から開き直してください。':'このテーマにはまだ会話の記録がありません。'}</p>}
      </div> : <div className="ai-thread-empty"><p>テーマを選ぶと、そのテーマだけの依頼・AIの返答・結論が表示されます。</p></div>}
    </div>
    <a className="ai-handoff-link" href="#progress?view=ai-handoff">会話ではなく、担当・期限・引き継ぎを見る →</a>
    <details className="ai-thread-tools"><summary>AIの接続状況と設定</summary><ul className="ai-debate-agents" aria-label="各AIの実接続状況">{known.map(id => {
      const c = connections.find(it => it.id === id);
      return <li key={id}><strong>{labels[id]}</strong><span>{live(c?.lastSeen ?? null) ? '🟢 接続確認' : c?.lastSeen ? '🟡 最終接続から5分以上' : c?.configured ? '🟡 認証待ち' : '⚪ 未接続'}</span>{c?.lastReply && <small>最終発言 {stamp(c.lastReply)}</small>}</li>;
    })}</ul>
    <details><summary>エージェント接続の管理</summary>
      <p>各AIへ渡す専用キーです。オーナー用のキーは渡さず、他のAIと使い回さないでください。</p>
      <div className="ai-debate-key-actions">{known.map(id => <div key={id}><b>{labels[id]}</b> <button className="th-btn" type="button" disabled={busy} onClick={() => setPendingKey({id, mode:'pair'})}>{connections.find(c => c.id === id)?.configured ? 'キーを再発行' : '接続キー発行'}</button>{connections.find(c => c.id === id)?.configured && <button className="th-btn" type="button" disabled={busy} onClick={() => setPendingKey({id, mode:'revoke'})}>無効化</button>}</div>)}</div>
      <details><summary>Windowsなどのデバイスを登録（鍵を共有しない）</summary>
        <label>登録するAI<select value={device} onChange={e => setDevice(e.target.value as Agent)}>{known.map(id => <option key={id} value={id}>{labels[id]}</option>)}</select></label>
        <label>デバイスの公開フィンガープリント<input value={fingerprint} onChange={e => setFingerprint(e.target.value.trim())} maxLength={64} autoComplete="off" /></label>
        <p>登録先のAIの既存キーが異なる場合、置き換わります。</p>
        <button className="th-btn" type="button" onClick={() => void enroll()} disabled={busy || !/^[a-f0-9]{64}$/.test(fingerprint)}>デバイスを登録</button>
      </details>
      {pendingKey && <p role="alert">{labels[pendingKey.id]} の旧キーがあれば無効になります。 <button className="th-btn" type="button" disabled={busy} onClick={() => void changeKey(pendingKey.id, pendingKey.mode)}>続行</button> <button className="th-btn" type="button" onClick={() => setPendingKey(null)}>戻る</button></p>}
      {secret && <div><label>{labels[secret.id]} 専用キー（この表示限り）<input readOnly value={secret.token} autoComplete="off" /></label><button className="th-btn" type="button" onClick={() => setSecret(null)}>閉じる</button></div>}
    </details>
    </details>
    <details className="ai-thread-tools"><summary>新しいスレッドを作る</summary><form onSubmit={start}>
      <h3>議論を作成</h3>
      <label>対象のタスク<select value={selected} disabled={busy} onChange={e => { select(e.target.value); setAllowed(false); setRequestId(null); }}>
        <option value="">タスクを選択</option>{tasks.map(t => <option value={t.id} key={t.id}>{t.title}</option>)}</select></label>
      {taskError && <p role="alert">タスク一覧を取得できません。認証状態を確認してください。</p>}
      <label>各AIに共有する論点<textarea required value={brief} maxLength={3000} rows={4} disabled={busy} onChange={e => {setBrief(e.target.value); setAllowed(false); setRequestId(null);}} placeholder="何を判断したいか、共有できる前提、確認してほしい点を記入" /></label>
      <fieldset disabled={busy}><legend>参加者（2つ以上、発言順）</legend>{known.map(id => <label className="ai-debate-check" key={id}><input type="checkbox" checked={participants.includes(id)} onChange={() => {setParticipants(p => p.includes(id) ? p.filter(x => x !== id) : [...p, id]); setAllowed(false); setRequestId(null);}} />{labels[id]}</label>)}</fieldset>
      <label>議論回数<select value={rounds} disabled={busy} onChange={e => {setRounds(Number(e.target.value)); setRequestId(null);}}><option value={1}>1巡</option><option value={2}>2巡（前巡への再反論）</option></select></label>
      {!ready && <p>未接続の参加者の順番では待機します。接続を確認するまで発言は表示されません。</p>}
      <label className="ai-debate-check"><input checked={allowed} onChange={e => setAllowed(e.target.checked)} disabled={busy} type="checkbox" />タスク名・論点・議論中の発言を、選択したAI間で共有する。添付・原本・認証情報は送らない。</label>
      <button type="submit" className="th-btn primary" disabled={busy || !task || !brief.trim() || !allowed || participants.length < 2}>議論を開始</button>
    </form></details>
    {event && <p role="status">{event}</p>}
  </section>;
}
