import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { authHeaders, useOwnerToken } from './controlState';
import './task-hub.css';
import StrategyBoard, { bankRelated, type StrategyView } from './StrategyBoard';

/* ───────── types ───────── */
export type HubTask = {
  id: string; url: string; title: string; category: string; priority: string; status: string; owner: string; executor: string;
  assignedAi?: string; autonomy?: string; due: string | null; nextAction: string; humanAction: string; executionStatus: string;
  order?: number | null; completed: boolean; deadline?: string | null; plannedDue?: string | null; priorityClass?: string; blocker?: string; urgency?: string; important?: boolean;
  hiroNote?: string; hiroNoteAt?: string | null; lastEditedAt?: string | null; goal?: string; parentIds?: string[]; evidenceUrl?:string|null; freshness?:string; linkStatus?:string; planStart?:string|null; planEnd?:string|null; estimatedHours?:number|null; executionWbs?:string;
};
export type HubDeal = {
  id: string; url: string; name: string; stage: string; status: string; rank: string; score: number | null; genre: string; kind: string;
  area: string; station: string; priceMan: number | null; yieldPct: number | null; offerPriceMan: number | null; sale: string; owner: string;
  nextAction: string; due: string | null; risk: string; loan: string; drive: string | null; listing: string | null; lastMemo: string;
  hiroNote: string; hiroNoteAt: string | null; updatedAt: string | null;
};
type Filter = 'hiroFocus' | 'focus' | 'all' | 'overdue' | 'soon' | 'hiro' | 'blocked' | 'stale' | 'noNext' | 'note';
type Edit = { nextAction: string; due: string; instruction: string; rawDue?: string | null };

/* ───────── Notion links (正本) ───────── */
export const NOTION_LINKS = {
  taskCanon: 'https://app.notion.com/p/5f61a18de1f84eac84ac355126311f8b?v=42510562e58b81dd8d1e000c4077165b',
  taskHiro: 'https://app.notion.com/p/5f61a18de1f84eac84ac355126311f8b?v=42510562e58b81f088be000cc82d5d48',
  taskMissed: 'https://app.notion.com/p/5f61a18de1f84eac84ac355126311f8b?v=41610562e58b81139d5c000c446b2d9a',
  deals: 'https://app.notion.com/p/25c2ceb7d2d640f0aceefa790d9ee161',
};

/* ───────── helpers (exported for tests) ───────── */
export const todayJst = (now = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tokyo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
const dayMs = 86_400_000;
export const MAX_CHARS = 1500;
export const DONE_MARK = '✅完了';
/** Date-only values stay as written; date-times are converted to the JST calendar day. */
export function jstDate(due: string | null): string {
  if (!due) return '';
  if (due.length <= 10) return due;
  const t = Date.parse(due);
  return Number.isFinite(t) ? todayJst(new Date(t)) : due.slice(0, 10);
}
export function daysUntil(due: string | null, now = new Date()): number | null {
  if (!due) return null;
  const d = Date.parse(jstDate(due) + 'T00:00:00+09:00');
  const t = Date.parse(todayJst(now) + 'T00:00:00+09:00');
  return Number.isFinite(d) ? Math.round((d - t) / dayMs) : null;
}
export function isHiro(t: HubTask): boolean {
  const ai = t.assignedAi ?? '';
  if (ai.includes('Hiro')) return true;
  return (!ai || ai.includes('未割当')) && t.owner.includes('人間');
}
export const isBlockedTask = (t: HubTask) => /ブロック|エラー/.test(`${t.status} ${t.executionStatus}`);
export const isStale = (iso: string | null | undefined, now = new Date()) => Boolean(iso) && now.getTime() - Date.parse(iso!) > 14 * dayMs;
export const notePending = (note?: string) => Boolean(note && note.trim() && !note.trim().startsWith('対応済'));
export function who(t: HubTask): string {
  if (t.executor === '外部待ち' || /相手待ち/.test(t.status)) return '⏳ 相手待ち';
  if (isHiro(t)) return '👤 Hiro';
  const ai = t.assignedAi ?? '';
  if (ai && !ai.includes('未割当')) return ai;
  return '❓ 担当未定';
}
export function matches(t: HubTask, f: Filter, now = new Date()): boolean {
  const d = daysUntil(t.deadline ?? t.due, now);
  switch (f) {
    case 'hiroFocus': return isHiro(t) && who(t) !== '⏳ 相手待ち' && matches(t, 'focus', now);
    case 'focus': return !t.completed && t.priorityClass !== '⑤保留' && (t.priorityClass === '⓪最重要' || ((t.important || /最高|高/.test(t.priority)) && (/3日以内|今週/.test(t.urgency ?? '') || (d !== null && d <= 7))));
    case 'overdue': return d !== null && d < 0;
    case 'soon': return d !== null && d >= 0 && d <= 3;
    case 'hiro': return isHiro(t);
    case 'blocked': return isBlockedTask(t);
    case 'stale': return isStale(t.lastEditedAt, now);
    case 'noNext': return !t.nextAction.trim();
    case 'note': return notePending(t.hiroNote);
    default: return true;
  }
}
const isParent = (t: HubTask) => typeof t.order !== 'number' || t.order < 1 || Number.isInteger(t.order);
const byOrder = (a: HubTask, b: HubTask) => (a.order ?? 999) - (b.order ?? 999) || (a.due ?? '9999').localeCompare(b.due ?? '9999');
const byDue = (a: HubTask, b: HubTask) => (a.deadline ?? a.due ?? '9999').localeCompare(b.deadline ?? b.due ?? '9999') || byOrder(a, b);

/** Child → parent: the Notion 「上位」 relation wins; otherwise the FIRST parent with the same integer 実行順位 (never duplicated). */
export function groupChildren(parents: HubTask[], children: HubTask[]): Map<string, HubTask[]> {
  const out = new Map<string, HubTask[]>();
  for (const c of children) {
    const byRelation = parents.find((p) => c.parentIds?.includes(p.id));
    // a child that names its parent in Notion is never re-attached by number (its parent may sit in another block)
    const byOrderParent = byRelation || c.parentIds?.length ? undefined : parents.find((p) => typeof p.order === 'number' && typeof c.order === 'number' && Math.floor(c.order) === p.order);
    const target = byRelation ?? byOrderParent;
    if (target) out.set(target.id, [...(out.get(target.id) ?? []), c]);
  }
  return out;
}

export const BLOCKS = [
  { key: 'hiro', label: '👤 Hiroにしかできないこと', hint: '期限の近い順。ここだけはAIが代われません。', tone: 'hiro' },
  { key: '⓪最重要', label: '⓪ 最重要', hint: '全タスクの中で一番効くもの。', tone: 'zero' },
  { key: '①関所', label: '① 関所（攻めを止めている守り）', hint: 'これが終わると止まっている融資・攻めが動きます。', tone: 'gate' },
  { key: '②攻め', label: '② 攻め（稼ぐ・仕入れる・調達する）', hint: '現金に近いものから。', tone: 'attack' },
  { key: '③守り', label: '③ 守り（期限つきの事務・手続き）', hint: '期限を落とさないように。', tone: 'defense' },
  { key: '④AI裏方', label: '④ AI裏方', hint: 'AIだけで回しているもの。', tone: 'ai', collapsed: true },
  { key: '⑤保留', label: '⑤ 保留', hint: 'リマインド停止中。', tone: 'hold', collapsed: true },
  { key: 'none', label: '🔍 区分なし（振り分け待ち）', hint: 'Notionで「優先区分」が空の行。AIが次の回で振り分けます。忘れ物が混ざりやすい場所です。', tone: 'none', collapsed: true },
] as const;

export function bucketOf(t: HubTask): string {
  const c = t.priorityClass ?? '';
  if (isHiro(t) && c !== '⑤保留') return 'hiro';
  return BLOCKS.some((b) => b.key === c) ? c : 'none';
}

export const HOT_STAGES = ['買付済', '買付準備', '銀行打診'];
export const looksDropped = (d: { nextAction: string }) => /^見送り/.test(d.nextAction.trim());
/** Default deal list: every 本命 (買付済・買付準備・銀行打診); others only if touched in 14 days and not judged 見送り. */
export function defaultDeal(d: HubDeal, now = new Date()): boolean {
  if (HOT_STAGES.includes(d.stage)) return true;
  if (looksDropped(d)) return false;
  return Boolean(d.updatedAt) && now.getTime() - Date.parse(d.updatedAt!) <= 14 * dayMs;
}
const STAGE_FLOW = ['深掘り済', '資料請求済', '資料受領', '銀行打診', '買付準備', '買付済'];
const STAGE_LABEL: Record<string, string> = { 深掘り済: '詳細調査', 資料請求済: '資料請求', 資料受領: '資料受領', 銀行打診: '銀行打診', 買付準備: '買付準備', 買付済: '買付済' };
const man = (v: number | null) => v === null ? '—' : v >= 10000 ? `${(v / 10000).toFixed(2)}億円` : `${Math.round(v).toLocaleString('ja-JP')}万円`;
const md = (iso: string | null | undefined) => { const v = jstDate(iso ?? null); return v ? `${Number(v.slice(5, 7))}/${Number(v.slice(8, 10))}` : ''; };
const safeEvidence = (value:string|null|undefined):string|null => { try { const u=new URL(value??''); return u.protocol==='https:'&&!u.username&&!u.password&&![...u.searchParams.keys()].some(k=>/token|secret|password|credential|api.?key/i.test(k))?u.href:null; }catch{return null;} };
const exactJst=(iso:string|null|undefined)=>iso&&Number.isFinite(Date.parse(iso))?new Intl.DateTimeFormat('ja-JP',{timeZone:'Asia/Tokyo',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'}).format(new Date(iso))+' JST':'未確認';
const ago = (iso: string | null | undefined, now = new Date()) => {
  if (!iso || !Number.isFinite(Date.parse(iso))) return '更新日時未確認';
  const d = Math.floor((now.getTime() - Date.parse(iso)) / dayMs);
  return d <= 0 ? '今日更新' : `${d}日前に更新`;
};

/* ───────── small pieces ───────── */
function DueChip({ due }: { due: string | null }) {
  const d = daysUntil(due);
  if (d === null) return <span className="th-due none">期限なし</span>;
  const cls = d < 0 ? 'over' : d <= 3 ? 'soon' : 'ok';
  const text = d < 0 ? `${md(due)}・${-d}日超過` : d === 0 ? `${md(due)}・今日` : `${md(due)}・あと${d}日`;
  return <span className={`th-due ${cls}`}>{text}</span>;
}

function Editor({ initial, onSave, onCancel, busy, dueLabel }: { initial: Edit; onSave: (e: Edit, snapshot: Edit) => void; onCancel: () => void; busy: boolean; dueLabel: string }) {
  const [snapshot] = useState(initial); // values when editing began; dirty fields are judged against this, not the polled row
  const [v, setV] = useState(initial);
  return <div className="th-editor">
    <label>次の一手（進捗を書き換え）<textarea rows={2} maxLength={MAX_CHARS} value={v.nextAction} onChange={(e) => setV({ ...v, nextAction: e.target.value })} /></label>
    <label className="th-editor-due">{dueLabel}<input type="date" value={v.due} onChange={(e) => setV({ ...v, due: e.target.value })} /></label>
    <label>AIへの指示・メモ（Notionの「Hiro→AI指示」に残り、次の回でAIが対応します）<textarea rows={3} maxLength={MAX_CHARS} placeholder="例：この件は来週火曜に銀行へ持ち込むので資料を一式そろえて" value={v.instruction} onChange={(e) => setV({ ...v, instruction: e.target.value })} /></label>
    <small className="th-editor-count">次の一手 {v.nextAction.length}/{MAX_CHARS}字・指示 {v.instruction.length}/{MAX_CHARS}字</small>
    <div className="th-editor-actions"><button type="button" className="th-btn primary" disabled={busy} onClick={() => onSave(v, snapshot)}>{busy ? '保存中…' : 'Notionに保存'}</button><button type="button" className="th-btn" onClick={onCancel} disabled={busy}>閉じる</button></div>
  </div>;
}

/* ───────── main ───────── */
export default function TaskHub({ onConnect }: { onConnect: () => void }) {
  const [token] = useOwnerToken();
  const [tasks, setTasks] = useState<HubTask[] | null>(null);
  const [recentDone, setRecentDone] = useState<HubTask[]>([]);
  const [recentFailed, setRecentFailed] = useState(false);
  const [deals, setDeals] = useState<HubDeal[] | null>(null);
  const [dealError, setDealError] = useState('');
  const [error, setError] = useState('');
  const [fetchedAt, setFetchedAt] = useState('');
  const [sourceEditedAt,setSourceEditedAt]=useState<string|null>(null);
  const [refreshing,setRefreshing]=useState(false);
  const [partial,setPartial]=useState(false);
  const requestVersion=useRef(0);
  const [filter, setFilter] = useState<Filter>('hiroFocus');
  const [strategyView,setStrategyView]=useState<StrategyView>('projects');
  const [strategyRevision,setStrategyRevision]=useState(0);
  const [category, setCategory] = useState('all');
  const [stage, setStage] = useState('all');
  const [allDeals, setAllDeals] = useState(false);
  const [query, setQuery] = useState('');
  const [editing, setEditing] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const [open, setOpen] = useState<Record<string, boolean>>({});

  const reload = useCallback(async () => {
    const version=++requestVersion.current;
    setRefreshing(true);
    try {
      const [tr,dr]=await Promise.allSettled([
        fetch('/api/private-tasks?recentDone=7',{headers:authHeaders(),credentials:'same-origin',cache:'no-store'}),
        fetch('/api/private-deals',{headers:authHeaders(),credentials:'same-origin',cache:'no-store'}),
      ]);
      if(version!==requestVersion.current)return;
      if(tr.status==='rejected')throw new Error('Notionタスクの取得に失敗しました。再取得してください。');
      if(!tr.value.ok)throw new Error([401,403].includes(tr.value.status)?'connect':tr.value.status===503?'Notion接続設定が未完了（HTTP 503）':`タスク取得失敗（HTTP ${tr.value.status}）`);
      const td=await tr.value.json() as {tasks?:HubTask[];recentDone?:HubTask[]|null;truncated?:boolean;generatedAt?:string;lastSuccessfulSync?:string|null;sourceLatestEditedAt?:string|null};
      if(version!==requestVersion.current)return;
      if(!Array.isArray(td.tasks))throw new Error('Notionの応答形式が想定と違います');
      const active=td.tasks.filter(t=>!t.completed);
      setTasks(active);setRecentDone(Array.isArray(td.recentDone)?td.recentDone:[]);setRecentFailed(!Array.isArray(td.recentDone));
      const valid=(v:unknown):v is string=>typeof v==='string'&&Number.isFinite(Date.parse(v));
      const time=td.lastSuccessfulSync??td.generatedAt;
      const latest=active.map(t=>t.lastEditedAt).filter(valid).sort((a,b)=>Date.parse(b)-Date.parse(a))[0]??null;
      setPartial(Boolean(td.truncated));setFetchedAt(td.truncated?'':valid(time)?time:'');
      setSourceEditedAt(valid(td.sourceLatestEditedAt)?td.sourceLatestEditedAt:latest);
      setError(td.truncated?'一部取得のみ。表示件数は全件ではありません。':'');
      if(dr.status==='fulfilled'&&dr.value.ok){
        try{const dd=await dr.value.json() as {deals?:HubDeal[]};if(version===requestVersion.current){setDeals(Array.isArray(dd.deals)?dd.deals:null);setDealError(Array.isArray(dd.deals)?'':'物件応答形式を確認できません。');}}
        catch{if(version===requestVersion.current){setDeals(null);setDealError('物件応答を読み取れません。タスク取得には影響しません。');}}
      }else{
        setDeals(null);setDealError(dr.status==='fulfilled'?`物件取得失敗（HTTP ${dr.value.status}）`:'物件取得失敗。タスク取得には影響しません。');
      }
    }catch(e){if(version===requestVersion.current){setTasks(null);setDeals(null);setRecentDone([]);setSourceEditedAt(null);setFetchedAt('');setPartial(false);setError(e instanceof Error?e.message:'取得できません');}}
    finally{if(version===requestVersion.current)setRefreshing(false);}
  },[]);
  useEffect(()=>{setTasks(null);setDeals(null);setFetchedAt('');setSourceEditedAt(null);void reload();const id=window.setInterval(()=>void reload(),120_000);return()=>{requestVersion.current++;window.clearInterval(id);};},[reload,token]);

  const visible = useMemo(() => (tasks ?? []).filter((t) => (strategyView!=='bank'||bankRelated(t)) && matches(t, filter) && (category === 'all' || t.category === category) && (`${t.title} ${t.nextAction} ${t.category} ${t.blocker ?? ''}`).toLowerCase().includes(query.toLowerCase())), [tasks, filter, query, category,strategyView]);
  const counts = useMemo(() => {
    const all = tasks ?? [];
    const active = all.filter((t) => !['⑤保留'].includes(t.priorityClass ?? ''));
    const c = (f: Filter) => active.filter((t) => matches(t, f)).length;
    return { overdue: c('overdue'), soon: c('soon'), hiro: c('hiro'), blocked: c('blocked'), stale: c('stale'), noNext: c('noNext'), note: c('note'), total: all.length };
  }, [tasks]);
  const grouped = useMemo(() => {
    const m = new Map<string, HubTask[]>();
    for (const t of visible) { const k = bucketOf(t); m.set(k, [...(m.get(k) ?? []), t]); }
    return m;
  }, [visible]);
  const hiddenDeals = useMemo(() => (deals ?? []).filter((d) => !defaultDeal(d)).length, [deals]);
  const dealList = useMemo(() => (deals ?? []).filter((d) => (stage === 'all' ? (allDeals || defaultDeal(d)) : d.stage === stage))
    .sort((a, b) => STAGE_FLOW.indexOf(b.stage) - STAGE_FLOW.indexOf(a.stage) || (a.due ?? '9999').localeCompare(b.due ?? '9999')), [deals, stage, allDeals]);

  async function patch(url: string, body: Record<string, unknown>) {
    const r = await fetch(url, { method: 'PATCH', headers: authHeaders({ 'Content-Type': 'application/json' }), credentials: 'same-origin', body: JSON.stringify(body) });
    if (r.status === 409) { void reload(); throw new Error('この行は別の場所（AIやNotion）で更新されていました。最新の内容に読み直したので、もう一度確認してください。'); }
    if (!r.ok) throw new Error(`Notionに保存できませんでした（HTTP ${r.status}）。画面上も変更していません。`);
    const j = await r.json() as { ok?: boolean; auditLogged?: boolean; nextAction?: string | null };
    if (!j.ok) throw new Error('Notionから保存の確認が返ってきませんでした。');
    return j;
  }
  const auditWarn = (j: { auditLogged?: boolean }) => j.auditLogged === false ? '（保存はできましたが、ページ本文への操作ログ追記は失敗しました）' : '';
  async function completeTask(t: HubTask) {
    if (busy) return;
    setBusy(t.id); setNotice('');
    try {
      const j = await patch('/api/private-tasks', { id: t.id, completed: true });
      setTasks((p) => p?.filter((x) => x.id !== t.id) ?? null);
      setRecentDone((p) => [{ ...t, completed: true, lastEditedAt: new Date().toISOString() }, ...p]);
      setNotice(`「${t.title.slice(0, 30)}」をNotionで完了にしました。${auditWarn(j)}`);
      setStrategyRevision(n=>n+1);
    } catch (e) { setNotice(e instanceof Error ? e.message : '保存失敗'); } finally { setBusy(null); }
  }
  async function saveTask(t: HubTask, e: Edit, snap: Edit) {
    setBusy(t.id); setNotice('');
    const body: Record<string, unknown> = { id: t.id };
    if (e.nextAction !== snap.nextAction) body.nextAction = e.nextAction;
    if (e.due !== snap.due) { body.due = e.due || null; body.expectDue = snap.rawDue ?? null; }
    if (e.instruction.trim()) body.instruction = e.instruction.trim();
    if (Object.keys(body).length === 1) { setBusy(null); setEditing(null); return; }
    body.expectNextAction = snap.nextAction; // server answers 409 if the row changed meanwhile
    try {
      const j = await patch('/api/private-tasks', body);
      setTasks((p) => p?.map((x) => x.id === t.id ? { ...x, ...('nextAction' in body ? { nextAction: e.nextAction } : {}), ...('due' in body ? { plannedDue: e.due || null, due: e.due || x.deadline || null } : {}), hiroNote: e.instruction.trim() ? e.instruction.trim() : x.hiroNote, lastEditedAt: new Date().toISOString() } : x) ?? null);
      setStrategyRevision(n=>n+1); setEditing(null); setNotice('Notionに保存しました。' + (e.instruction.trim() ? 'AIは次の進捗レポートの回（8・14・20時）で指示を読みます。' : '') + auditWarn(j));
    } catch (err) { setNotice(err instanceof Error ? err.message : '保存失敗'); } finally { setBusy(null); }
  }
  async function dealNextDone(d: HubDeal) {
    if (busy) return;
    setBusy(d.id); setNotice('');
    try {
      const j = await patch('/api/private-deals', { id: d.id, nextDone: true, previousNext: d.nextAction });
      setDeals((p) => p?.map((x) => x.id === d.id ? { ...x, hiroNote: `✅ 次の一手「${d.nextAction}」は完了。次の一手と期限を決めて更新してください。`, nextAction: j.nextAction ?? `${DONE_MARK}：${d.nextAction}`, due: null, updatedAt: new Date().toISOString() } : x) ?? null);
      setNotice(`「${d.name.slice(0, 24)}」の次の一手をNotionで完了にし、AIに次の一手の更新を頼みました。${auditWarn(j)}`);
    } catch (e) { setNotice(e instanceof Error ? e.message : '保存失敗'); } finally { setBusy(null); }
  }
  async function saveDeal(d: HubDeal, e: Edit, snap: Edit) {
    setBusy(d.id); setNotice('');
    const body: Record<string, unknown> = { id: d.id };
    if (e.nextAction !== snap.nextAction) body.nextAction = e.nextAction;
    if (e.due !== snap.due) { body.due = e.due || null; body.expectDue = snap.rawDue ?? null; }
    if (e.instruction.trim()) body.instruction = e.instruction.trim();
    if (Object.keys(body).length === 1) { setBusy(null); setEditing(null); return; }
    body.expectNextAction = snap.nextAction; // server answers 409 if the row changed meanwhile
    try {
      const j = await patch('/api/private-deals', body);
      setDeals((p) => p?.map((x) => x.id === d.id ? { ...x, ...('nextAction' in body ? { nextAction: e.nextAction } : {}), ...('due' in body ? { due: e.due || null } : {}), hiroNote: e.instruction.trim() || x.hiroNote, updatedAt: new Date().toISOString() } : x) ?? null);
      setStrategyRevision(n=>n+1); setEditing(null); setNotice('Notionに保存しました。' + auditWarn(j));
    } catch (err) { setNotice(err instanceof Error ? err.message : '保存失敗'); } finally { setBusy(null); }
  }

  if (!tasks) {
    return <section className="task-hub"><div className="th-connect">
      <h2>{error === 'connect' ? '本人ログインが必要です' : error ? 'タスク未取得' : 'Notion正本を取得中…'}</h2>
      {error === 'connect' && <><p>本人ログイン後に、Notionの最新タスクと物件を表示します。</p>
        <button type="button" className="th-btn primary" onClick={onConnect}>接続する</button></>}
      {error&&error!=='connect'&&<><p role="alert">{error}</p><button type="button" className="th-btn" onClick={()=>void reload()}>再取得</button></>}
      <p>未取得を0件・完了とは判定しません。</p>
    </div></section>;
  }

  const renderTask = (t: HubTask, child = false) => {
    const d = daysUntil(t.deadline ?? t.due);
    const flags = [
      isBlockedTask(t) && <span key="b" className="th-flag red">⏸ 止まっている</span>,
      !t.nextAction.trim() && <span key="n" className="th-flag amber">次の一手が空</span>,
      isStale(t.lastEditedAt) && <span key="s" className="th-flag amber">14日以上更新なし</span>,
      !t.lastEditedAt && <span key="unknown" className="th-flag gray">更新日時未確認</span>,
      notePending(t.hiroNote) && <span key="h" className="th-flag blue">📨 AIの対応待ち</span>,
      t.important && <span key="i" className="th-flag pin">📌</span>,
    ].filter(Boolean);
    return <div key={t.id} className={`th-row${child ? ' child' : ''}${d !== null && d < 0 ? ' overdue' : ''}`}>
      <label className="th-check" title="完了にする（Notionに保存）"><input type="checkbox" aria-label={`${t.title}を完了`} checked={busy === t.id} disabled={busy !== null} onChange={(e) => { if (e.target.checked) void completeTask(t); }} /><span /></label>
      <div className="th-main">
        <a className="th-title" href={t.url} target="_blank" rel="noreferrer">{t.title || '無題'}</a>
        <div className="th-task-meta"><span className="th-flag red">{t.priority || '重要度未設定'}</span><span className="th-flag amber">{t.urgency || '緊急度未設定'}</span><DueChip due={t.deadline ?? t.due} />{t.deadline && t.due && t.deadline !== t.due && <span className="th-status">予定 {md(t.due)}</span>}<span className="th-who">{t.category || '分類待ち'}</span></div>
        <div className="th-next th-next-preview"><b>次の一手</b>{t.nextAction.trim() || '未設定（修正が必要）'}</div>{t.humanAction.trim()&&<details className="th-task-detail"><summary>本人の作業</summary><div className="th-next">{t.humanAction}</div></details>}<div className="th-links"><a href={t.url} target="_blank" rel="noopener noreferrer">Notion原本 ↗</a>{safeEvidence(t.evidenceUrl)&&<a href={safeEvidence(t.evidenceUrl)!} target="_blank" rel="noopener noreferrer">実装・成果物の原証 ↗</a>}</div>
        {t.blocker?.trim() && <div className="th-blocker">これが終わると動く：{t.blocker}</div>}
        {notePending(t.hiroNote) && <div className="th-note">📨 {t.hiroNote!.split('\n')[0]}</div>}
        {flags.length > 0 && <div className="th-flags">{flags}</div>}
      </div>
      <div className="th-side">
        <span className="th-who">{who(t)}</span>
        <span className="th-status">{t.status.replace(/^[^\p{L}\p{N}]+/u, '') || '未設定'}</span>
        <small className="th-ago">{ago(t.lastEditedAt)}<br/>{exactJst(t.lastEditedAt)}</small>
        <button type="button" className="th-edit" onClick={() => setEditing(editing === t.id ? null : t.id)}>✏️ 進捗・指示</button>
        <a className="th-edit" href={'#discuss?task=' + encodeURIComponent(t.id)}>AI議論</a>
      </div>
      {editing === t.id && <Editor dueLabel="予定日（Notionの期日）" busy={busy === t.id} initial={{ nextAction: t.nextAction, due: jstDate(t.plannedDue === undefined ? t.due : t.plannedDue), rawDue: t.plannedDue === undefined ? t.due : t.plannedDue, instruction: '' }} onCancel={() => setEditing(null)} onSave={(e, snap) => void saveTask(t, e, snap)} />}
    </div>;
  };

  const renderBlock = (b: typeof BLOCKS[number]) => {
    const items = grouped.get(b.key) ?? [];
    if (!items.length && (b.key === 'none' || filter !== 'all')) return null;
    const ids = new Set(items.map((t) => t.id));
    const hasParentHere = (t: HubTask) => Boolean(t.parentIds?.some((id) => ids.has(id)));
    const parents = b.key === 'hiro' ? [...items].sort(byDue) : items.filter((t) => isParent(t) && !hasParentHere(t)).sort(byOrder);
    const children = b.key === 'hiro' ? [] : items.filter((t) => !isParent(t) || hasParentHere(t));
    const kidsOf = groupChildren(parents, children);
    const placed = new Set([...kidsOf.values()].flat().map((k) => k.id));
    const orphan = children.filter((c) => !placed.has(c.id));
    const over = items.filter((t) => (daysUntil(t.deadline ?? t.due) ?? 1) < 0).length;
    const blocked = items.filter(isBlockedTask).length;
    const isOpen = open[b.key] ?? !('collapsed' in b && b.collapsed);
    return <section key={b.key} className={`th-block tone-${b.tone}`}>
      <button type="button" className="th-block-head" aria-expanded={isOpen} onClick={() => setOpen({ ...open, [b.key]: !isOpen })}>
        <span className="th-block-title">{b.label}</span>
        <span className="th-block-count">{items.length}件</span>
        {over > 0 && <span className="th-flag red">期限切れ {over}</span>}
        {blocked > 0 && <span className="th-flag gray">止まり {blocked}</span>}
        <span className="th-caret">{isOpen ? '▾' : '▸'}</span>
      </button>
      {isOpen && <>
        <p className="th-hint">{b.hint}</p>
        {items.length === 0 ? <div className="th-empty">いまはありません。</div> : <div className="th-rows">
          {parents.map((p) => {
            const kids = (kidsOf.get(p.id) ?? []).sort(byOrder);
            return <div key={p.id} className="th-group">{renderTask(p)}
              {kids.length > 0 && <details className="th-kids"><summary>子タスク {kids.length}件（{kids.filter((k) => (daysUntil(k.deadline ?? k.due) ?? 1) < 0).length}件 期限切れ）</summary>{kids.map((k) => renderTask(k, true))}</details>}
            </div>;
          })}
          {orphan.map((c) => renderTask(c, true))}
        </div>}
      </>}
    </section>;
  };

  const chip = (f: Filter, label: string, n: number, tone: string) => <button type="button" className={`th-chip ${tone}${filter === f ? ' on' : ''}`} onClick={() => setFilter(filter === f ? 'all' : f)}><strong>{n}</strong><span>{label}</span></button>;

  return <section className="task-hub">
    <StrategyBoard view={strategyView} onView={v=>{setStrategyView(v);if(v==='bank'){setFilter('all');setQuery('');setCategory('all');}}} activeTasks={tasks} partial={partial} revision={strategyRevision}/>
    <div className="th-top">
      <div>
        <h2>やること・次の一手</h2><p>正本：Notion。取得時刻と実際の更新時刻を分けて表示。</p>
      </div>
      <div className="th-top-side"><button type="button" className="th-btn" disabled={refreshing} onClick={() => void reload()}>{refreshing?'取得中…':'↻ 正本から再取得'}</button><small>最終完全取得：{exactJst(fetchedAt)}<br/>取得行の最終更新：{exactJst(sourceEditedAt)}<br/>{partial?'一部取得のみ':'2分ごと確認'}</small></div>
    </div>
    {error && <p role="alert" className="th-alert">{error}</p>}
    {notice && <p role="status" className="th-notice">{notice}</p>}

    <p className="th-hint" role="status">未完了 {counts.total}件{partial?'（取得分のみ）':''} ／ 表示 {visible.length}件。絞り込みで隠れた行も「全件」で確認できます。</p>
    <div className="th-focusbar"><button type="button" aria-pressed={filter === 'hiroFocus'} className={'th-btn ' + (filter === 'hiroFocus' ? 'primary' : '')} onClick={() => setFilter('hiroFocus')}>自分の重要・緊急</button><button type="button" className={'th-btn ' + (filter === 'focus' ? 'primary' : '')} onClick={() => setFilter('focus')}>全担当の重要・緊急</button><button type="button" className={'th-btn ' + (filter === 'all' ? 'primary' : '')} onClick={() => setFilter('all')}>全件</button><button type="button" className={'th-btn ' + (filter === 'hiro' ? 'primary' : '')} onClick={() => setFilter('hiro')}>本人</button><select aria-label="カテゴリ" value={category} onChange={(e) => setCategory(e.target.value)}><option value="all">全カテゴリ</option>{[...new Set((tasks ?? []).map(t => t.category).filter(Boolean))].sort().map(c => <option key={c}>{c}</option>)}</select></div>
    <div className="th-chips" aria-label="忘れ物チェック">
      {chip('overdue', '期限切れ', counts.overdue, 'red')}
      {chip('soon', '3日以内が期限', counts.soon, 'orange')}
      {chip('hiro', 'Hiroの一手', counts.hiro, 'hiro')}
      {chip('blocked', '止まっている', counts.blocked, 'gray')}
      {chip('noNext', '次の一手が空', counts.noNext, 'amber')}
      {chip('stale', '14日以上動きなし', counts.stale, 'gray')}
      {chip('note', 'AIの対応待ち指示', counts.note, 'blue')}
      <div className="th-chip done"><strong>{recentFailed ? '—' : recentDone.length}</strong><span>{recentFailed ? '完了件数を取得できず' : 'この7日で完了'}</span></div>
    </div>

    <div className="th-search"><input aria-label="タスクを検索" placeholder="タスク・次の一手を検索" value={query} onChange={(e) => setQuery(e.target.value)} /><span>表示 {visible.length} / {counts.total}件</span></div>
    {filter === 'hiroFocus' && visible.length === 0 && <p className="th-empty">現在の条件に一致する本人担当の重要・緊急タスクはありません。全件や期限切れも選べます。</p>}
    {BLOCKS.map(renderBlock)}
    <details className="th-block tone-deal">
      <summary className="th-block-head"><span className="th-block-title">🏠 進行中の物件（買付・詳細調査）</span><span className="th-block-count">{deals ? `${deals.length}件` : ''}</span><a href={NOTION_LINKS.deals} target="_blank" rel="noreferrer">Notionで開く ↗</a></summary>
      {dealError ? <p className="th-alert soft">{dealError}</p> : !deals ? <div className="th-empty">読み込み中…</div> : <>
        <div className="th-stages">
          <button type="button" className={stage === 'all' ? 'on' : ''} onClick={() => setStage('all')}>すべて <b>{deals.length}</b></button>
          {[...STAGE_FLOW].reverse().map((s) => <button key={s} type="button" className={stage === s ? 'on' : ''} onClick={() => setStage(stage === s ? 'all' : s)}>{STAGE_LABEL[s]} <b>{deals.filter((d) => d.stage === s).length}</b></button>)}
        </div>
        {stage === 'all' && hiddenDeals > 0 && <p className="th-hint">{allDeals ? `全${deals.length}件を表示中。` : '本命（買付済・買付準備・銀行打診）は全件、それ以外は14日以内に動いたものだけ表示中。'}<button type="button" className="th-linkbtn" onClick={() => setAllDeals(!allDeals)}>{allDeals ? '絞り込む' : `残り${hiddenDeals}件（動きなし・見送り判断済み）も表示`}</button></p>}
        {dealList.length === 0 ? <div className="th-empty">この段階の物件はありません。</div> : <div className="th-rows">{dealList.map((d) => {
          const idx = STAGE_FLOW.indexOf(d.stage);
          return <div key={d.id} className={`th-row deal${(daysUntil(d.due) ?? 1) < 0 ? ' overdue' : ''}`}>
            <label className="th-check" title="次の一手を完了にする（AIが次の一手を更新）"><input type="checkbox" aria-label={`${d.name}の次の一手を完了`} checked={busy === d.id} disabled={busy !== null || !d.nextAction.trim() || d.nextAction.startsWith(DONE_MARK)} onChange={(e) => { if (e.target.checked) void dealNextDone(d); }} /><span /></label>
            <div className="th-main">
              <a className="th-title" href={d.url} target="_blank" rel="noreferrer">{d.name || '名称未設定'}</a>
              <div className="th-stepper" aria-label={`段階：${d.stage}`}>{STAGE_FLOW.map((s, i) => <span key={s} className={i < idx ? 'past' : i === idx ? 'now' : ''}>{STAGE_LABEL[s]}</span>)}</div>
              <div className="th-facts">{[d.station || d.area, d.priceMan !== null ? man(d.priceMan) : '', d.yieldPct !== null ? `表面${d.yieldPct}%` : '', d.rank ? `ランク${d.rank}` : '', d.score !== null ? `${Math.round(d.score)}点` : '', d.sale].filter(Boolean).join('・')}</div>
              <div className="th-next"><b>次の一手</b>{d.nextAction.trim() || '— まだ決まっていません（✏️から書けます）'}</div>
              {d.lastMemo && <div className="th-memo">直近：{d.lastMemo}</div>}
              {notePending(d.hiroNote) && <div className="th-note">📨 {d.hiroNote.split('\n')[0]}</div>}
              <div className="th-flags">{looksDropped(d) && <span className="th-flag gray">見送り判断済み（段階が未更新）</span>}{!d.due && !looksDropped(d) && <span className="th-flag amber">期限が未設定</span>}{isStale(d.updatedAt) && <span className="th-flag gray">14日以上動きなし</span>}</div>
              <div className="th-links">{d.drive && <a href={d.drive} target="_blank" rel="noreferrer">資料フォルダ ↗</a>}{d.listing && <a href={d.listing} target="_blank" rel="noreferrer">掲載元 ↗</a>}</div>
            </div>
            <div className="th-side">
              <span className="th-who">{d.owner ? (d.owner === 'Hiro' ? '👤 Hiro' : `🤖 ${d.owner}`) : '❓ 担当未定'}</span>
              <DueChip due={d.due} />
              <span className="th-status">{STAGE_LABEL[d.stage] ?? d.stage}</span>
              <small className="th-ago">{ago(d.updatedAt)}</small>
              <button type="button" className="th-edit" onClick={() => setEditing(editing === d.id ? null : d.id)}>✏️ 進捗・指示</button>
            </div>
            {editing === d.id && <Editor dueLabel="次の一手の期限" busy={busy === d.id} initial={{ nextAction: d.nextAction, due: jstDate(d.due), rawDue: d.due, instruction: '' }} onCancel={() => setEditing(null)} onSave={(e, snap) => void saveDeal(d, e, snap)} />}
          </div>;
        })}</div>}
      </>}
    </details>

    <details className="th-block tone-done"><summary className="th-block-head"><span className="th-block-title">✅ この7日で終わったこと</span><span className="th-block-count">{recentFailed ? '取得失敗' : `${recentDone.length}件`}</span></summary>
      <p className="th-hint">完了済みで、最後の更新が7日以内の行（最大100件）。</p>
      <div className="th-rows">{recentDone.map((t) => <div key={t.id} className="th-row done"><span className="th-check done-mark">✓</span><div className="th-main"><a className="th-title" href={t.url} target="_blank" rel="noreferrer">{t.title}</a></div><div className="th-side"><span className="th-who">{who(t)}</span><small className="th-ago">{ago(t.lastEditedAt)}</small></div></div>)}</div>
    </details>
    <NotionLinks />
  </section>;
}

function NotionLinks() {
  return <div className="th-notion">
    <strong>Notionで見る（同じデータ）</strong>
    <a href={NOTION_LINKS.taskCanon} target="_blank" rel="noreferrer">🎯 タスク即答｜正本 ↗</a>
    <a href={NOTION_LINKS.taskHiro} target="_blank" rel="noreferrer">👤 Hiroがやる ↗</a>
    <a href={NOTION_LINKS.taskMissed} target="_blank" rel="noreferrer">🚨 取りこぼし防止 ↗</a>
    <a href={NOTION_LINKS.deals} target="_blank" rel="noreferrer">🏠 統一物件マスターDB ↗</a>
  </div>;
}
