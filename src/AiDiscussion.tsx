import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { authHeaders, useOwnerToken } from './controlState';
import AiWorkProgress from './AiWorkProgress';
import './ai-discussion.css';

const labels = { muse: 'Muse', antigravity: 'Antigravity', 'claude-duet': 'Claude Duet', dot: 'Dot' } as const;
type Agent = keyof typeof labels;
type Connection = { id: Agent; configured: boolean; lastSeen: string | null; lastReply: string | null };
type Turn = { position: number; agent: Agent; role: string; reply: string | null; replied_at: string | null; claim_until: string | null; evidence_id: string | null };
type Discussion = { id: string; task_id: string; title: string; brief: string; created_at: string; expires_at: string; stopped_at: string | null; turns: Turn[] };
type Task = { id: string; title: string; category?: string };
const known = Object.keys(labels) as Agent[];
const stamp = (v: string) => new Date(v).toLocaleString('ja-JP', { timeZone: 'Asia/Tokyo' });
const live = (v: string | null) => Boolean(v && Date.now() - Date.parse(v) < 5 * 60000);
const state = (v: Discussion) => v.turns.length > 0 && v.turns.every(t => t.reply) ? '完了' : v.stopped_at ? '停止' : Date.parse(v.expires_at) <= Date.now() ? '期限切れ' : '進行中';
const agentColors: Record<Agent, string> = { muse:'#0e7490', antigravity:'#1d4ed8', 'claude-duet':'#b45309', dot:'#6d28d9' };
function DebateOutcome({ discussion }: { discussion: Discussion }) {
  const done = state(discussion) === '完了';
  const last = discussion.turns.at(-1);
  const arrived = discussion.turns.filter(t => t.reply).length;
  const decision = done && last?.reply && /結論|総括|最終判断|取りまとめ/.test(last.role) ? last : null;
  const excerpt = decision?.reply?.trim().replace(/\s+/g, ' ') ?? '';
  return <div className="ai-debate-outcome">
    <strong>結論サマリー</strong>
    {decision ? <><small>{labels[decision.agent]}の結論発言から抜粋。履歴に全文があります。</small><p>{excerpt.length > 240 ? excerpt.slice(0, 240) + '…' : excerpt}</p></> :
      <p>{done ? '結論担当による最終発言の記録はありません。各AIの出力を確認できます。'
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
  const [selected, select] = useState(() => new URLSearchParams(location.hash.split('?')[1]).get('task') ?? '');
  const [brief, setBrief] = useState('');
  const [allowed, setAllowed] = useState(false);
  const [participants, setParticipants] = useState<Agent[]>(known);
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
  const [expanded, setExpanded] = useState<string | null>(null);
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
      setConnections(data.agents); setDiscussions(data.discussions); setStatus('ok');
    } catch { if (!signal?.aborted) setStatus('error'); }
  }, [ownerToken]);
  useEffect(() => {
    const ctrl = new AbortController();
    void refresh(ctrl.signal);
    const timer = window.setInterval(() => { if (!document.hidden) void refresh(ctrl.signal); }, 10000);
    return () => { ctrl.abort(); window.clearInterval(timer); };
  }, [refresh]);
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
      setBrief(''); setAllowed(false); setRequestId(null); setExpanded(id);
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
    <h2 id="ai-debate-title">AI議論</h2>
    <p role="status">{status === 'auth' ? 'タスクと発言を見るにはオーナー接続が必要です。' : status === 'error' ? '議論のデータに接続できません。未接続のままです。' : '接続を確認中…'}</p>
    {status === 'auth' && <button className="th-btn" type="button" onClick={onConnect}>オーナー接続</button>}
    {status === 'error' && <button className="th-btn" type="button" onClick={() => void refresh()}>再確認</button>}
  </section>;
  return <section id="ai-discussion" className="panel ai-debate" aria-labelledby="ai-debate-title">
    <div className="ai-debate-head"><div><h2 id="ai-debate-title">AI議論</h2><p>タスクごとに提案・反証・レビュー・結論を時系列で確認できます。</p></div>
      <button className="th-btn" type="button" disabled={busy} onClick={() => void refresh()}>↻ 更新</button></div>
    <AiWorkProgress ownerToken={ownerToken} />
    <ul className="ai-debate-agents" aria-label="各AIの実接続状況">{known.map(id => {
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
    <form onSubmit={start}>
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
    </form>
    {event && <p role="status">{event}</p>}
    <h3>議論の履歴</h3>
    {(selected ? discussions.filter(d => d.task_id === selected) : discussions).map(d => <article key={d.id} className="ai-debate-session">
      <header><strong>{d.title}</strong><small>{state(d)} · {d.turns.filter(t => t.reply).length}/{d.turns.length}発言 · {stamp(d.created_at)}</small></header>
      <DebateOutcome discussion={d} />
      <details open={expanded === d.id || undefined} onToggle={e => { if (e.currentTarget.open) setExpanded(d.id); else setExpanded(v => v === d.id ? null : v); }}>
      <summary>共有した論点・各AIのやり取りを開く</summary>
      <p className="ai-debate-text">{d.brief}</p>
      <ol className="ai-debate-turns">{d.turns.map((t, index) => {
        const preceding = d.turns.slice(0,index).filter(previous => previous.reply);
        const served = Boolean(t.reply || (t.claim_until && Date.parse(t.claim_until) > Date.now()));
        return <li key={t.position} style={{ borderInlineStart: '4px solid ' + agentColors[t.agent] }}>
        <strong style={{ color: agentColors[t.agent] }}>{labels[t.agent]}</strong><small>{t.role}</small>
        <details><summary>{t.reply ? 'このAIに渡した依頼文' : served ? '配信した依頼文' : '送信予定の依頼内容'}</summary>
          <small>ボードが記録している共有情報です。AI内部の指示や思考は含みません。</small>
          <dl className="ai-debate-prompt">
            <dt>件名</dt><dd>{d.title}</dd>
            <dt>担当への指示</dt><dd>{t.role}</dd>
            <dt>論点</dt><dd>{d.brief}</dd>
            {preceding.length > 0 && <><dt>{served ? '渡された直前までの発言' : '現在までの発言（予定）'}</dt><dd><ul>{preceding.map(previous => <li key={previous.position}><strong>{labels[previous.agent]}</strong><span>{previous.reply}</span></li>)}</ul></dd></>}
          </dl>
        </details>
        {t.reply && t.replied_at ? <details><summary>このAIの出力</summary><p className="ai-debate-text">{t.reply}</p><small>{stamp(t.replied_at)} · 実行参照：{t.evidence_id}</small></details> :
          <span>{state(d) !== '進行中' ? '発言なし' : d.turns.slice(0,index).some(p => !p.reply) ? '前の発言待ち' : served ? '処理中' : '応答待ち'}</span>}
      </li>;})}</ol>
      </details>
      {state(d) === '進行中' && (pendingStop === d.id ? <p>残りの発言を止めます。 <button className="th-btn" type="button" disabled={busy} onClick={() => void stop(d.id)}>停止を確定</button> <button className="th-btn" type="button" onClick={() => setPendingStop(null)}>戻る</button></p> : <button className="th-btn" type="button" disabled={busy} onClick={() => setPendingStop(d.id)}>議論を停止</button>)}
    </article>)}
    {!discussions.some(d => !selected || d.task_id === selected) && <p>表示する議論はまだありません。</p>}
  </section>;
}
