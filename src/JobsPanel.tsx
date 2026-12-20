import { useMemo, useState } from 'react';
import RentalOperations from './RentalOperations';
import { jobCategories, jobCategory, type JobCategory } from './jobCategories';
import './automation-center.css';
import { fmtJst, type ControlSnapshot, type JobItem, type UsageItem } from './controlState';

const STATUS: Record<JobItem['status'], [string, string]> = {
  running: ['実行中', 'run'], success: ['成功', 'ok'], failed: ['失敗', 'ng'], paused: ['停止中', 'pause'], scheduled: ['待機', 'wait'], ended: ['終了', 'end'],
};
const PLATFORM: Record<string, string> = {
  dots: 'Dots', claude: 'Claude', codex: 'Codex', antigravity: 'Antigravity', muse: 'Muse', windows: 'Windows PC', github: 'GitHub', cloudflare: 'Cloudflare', other: 'その他',
};
const ago = (iso: string | null) => {
  if (!iso) return '';
  const m = Math.round((Date.now() - Date.parse(iso)) / 60_000);
  return m < 60 ? `${m}分前` : m < 1440 ? `${Math.round(m / 60)}時間前` : `${Math.round(m / 1440)}日前`;
};
const dur = (s: number | null) => s === null ? '' : s < 60 ? `${s}秒` : `${Math.floor(s / 60)}分${s % 60 ? `${s % 60}秒` : ''}`;
const norm = (v: string) => v.normalize('NFKC').trim().replace(/\s+/g, ' ');

export type JobRow = JobItem & { source: string; sourceLabel: string; quotaPt: number | null; sharePct: number | null; usage: {tokens:number; share:number|null; window:string; observedAt:string; quality:string}|null };

export function useJobRows(data: ControlSnapshot | null): JobRow[] {
  return useMemo(() => {
    const usage = [...(data?.usage??[])].sort((a,b)=>Date.parse(b.observedAt)-Date.parse(a.observedAt));
    return (data?.jobs ?? []).filter((r) => r.source !== 'handoff-ledger').flatMap((r) => r.items.map((j) => {
      const provider=r.source==='dots'||r.source.startsWith('dots:')?'dots':j.platform;
      let hit:UsageItem|undefined;
      let tokens:JobRow['usage']=null;
      for(const u of usage.filter(u=>u.provider===provider)){
        const items=u.items.filter(x=>x.kind==='scheduled');
        const byId=items.filter(x=>x.key===j.id);
        const byName=items.filter(x=>norm(x.label)===norm(j.name));
        const item=byId.length===1?byId[0]:byName.length===1?byName[0]:undefined;
        if(!item)continue;
        hit??=item;
        if(item.tokens!==null&&Number.isFinite(item.tokens)&&item.tokens>=0) {
          const total=u.totalTokens; const share=total!==null&&total>0&&item.tokens<=total?100*item.tokens/total:null;
          tokens={tokens:item.tokens,share,window:u.window,observedAt:u.observedAt,quality:item.quality??u.quality??'unknown'};break;
        }
      }
      return { ...j, source: r.source, sourceLabel: r.label, quotaPt: hit?.quotaPercent ?? null, sharePct: hit?.sharePercent ?? null, usage:tokens };
    }));
  }, [data]);
}

function JobCard({ j }: { j: JobRow }) {
  return (
    <details className={`job s-${STATUS[j.status][1]}${j.enabled ? '' : ' off'}`}>
            <summary className="job-main">
              <span className={`job-pill s-${STATUS[j.status][1]}`}>{STATUS[j.status][0]}</span>
              <span className="job-plat">{PLATFORM[platformOf(j)] ?? j.platform}</span>
              <strong title={j.name}>{j.name}</strong>
            </summary>
            <div className="job-details">
            <div className="job-meta">
              <span>⏱ {j.scheduleLabel || j.schedule || '—'}{j.oneShot ? '（1回）' : ''}</span>
              <span>前回 {j.lastRunAt ? `${fmtJst(j.lastRunAt, true)}（${ago(j.lastRunAt)}${j.durationSeconds !== null ? `・${dur(j.durationSeconds)}` : ''}）` : '—'}</span>
              <span>次回 {j.enabled && j.nextRunAt ? fmtJst(j.nextRunAt, true) : '—'}</span>
              {j.model && <span>{j.model}</span>}
              {j.runsPerWeek !== null && <span>週{j.runsPerWeek}回</span>}
            </div>
            {(j.quotaPt !== null || j.sharePct !== null) && <div className="job-cost" title="Claude週枠のうちこのタスクが使った割合（実行回数×実行時間で按分した推定）">
              <div className="ov-bar"><span style={{ width: `${Math.min(100, (j.quotaPt ?? 0) * 2)}%` }} /></div>
              <em>週枠 {j.quotaPt ?? '—'}pt（{PLATFORM[j.platform]}全体の{j.sharePct ?? '—'}%・推定）</em>
            </div>}
            <p className="job-note">{j.usage ? `トークン ${j.usage.tokens.toLocaleString('ja-JP')}（${j.usage.quality==='measured'?'実測':j.usage.quality==='estimated'?'推定':j.usage.quality==='self_reported'?'自己申告':'計測区分不明'}）｜同一取得範囲の比率 ${j.usage.share===null?'未計測':j.usage.share.toFixed(1)+'%'}｜${j.usage.window}・${fmtJst(j.usage.observedAt,true)}時点` : 'トークン数・全体比：未計測'}</p>
            {j.link && <a className="job-source-link" href={j.link} target="_blank" rel="noopener noreferrer">元のタスクを開く ↗</a>}
            {j.note && <details className="job-technical"><summary>技術ログを開く</summary><p className="job-note">{j.note}</p></details>}
            </div>
          </details>
  );
}

const platformOf = (j: JobRow) => j.source === 'dots' || j.source.startsWith('dots:') ? 'dots' : j.platform;

const order = (j: JobRow) => (j.status === 'running' ? 0 : j.status === 'failed' ? 1 : j.enabled ? 2 : 3);

export default function JobsPanel({ data, connected, onConnect, compact = false }: { data: ControlSnapshot | null; connected: boolean; onConnect: () => void; compact?: boolean }) {
  const rows = useJobRows(data);
  const [filter, setFilter] = useState<'active' | 'all'>('active');
  const [platform, setPlatform] = useState('all');
  const [category, setCategory] = useState<JobCategory | 'all'>('all');
  const [query, setQuery] = useState('');
  const isActive = (j: JobRow) => (j.enabled && j.status !== 'ended') || j.status === 'running';
  const active = rows.filter(isActive);
  const running = rows.filter((j) => j.status === 'running');
  const failed = active.filter((j) => j.status === 'failed');
  const next = [...active].filter((j) => j.nextRunAt && Date.parse(j.nextRunAt) > Date.now()).sort((a, b) => Date.parse(a.nextRunAt!) - Date.parse(b.nextRunAt!));
  const platforms = [...new Set([...rows.map(platformOf), ...(!compact && connected ? ['dots'] : [])])];
  const shown = rows.filter((j) => (filter === 'all' || isActive(j)) && (platform === 'all' || platformOf(j) === platform)
    && (category === 'all' || jobCategory(j.category, j.name) === category)
    && j.name.toLowerCase().includes(query.trim().toLowerCase()))
    .sort((a, b) => order(a) - order(b) || (b.quotaPt ?? -1) - (a.quotaPt ?? -1) || (Date.parse(a.nextRunAt ?? '') || 9e15) - (Date.parse(b.nextRunAt ?? '') || 9e15));
  const sections = jobCategories.map(([id, label, color]) => ({ id, label, color, items: shown.filter(j => jobCategory(j.category, j.name) === id) })).filter(s => s.items.length);
  const dotsSource = (data?.jobs ?? []).filter(r => r.source === 'dots' || r.source.startsWith('dots:'));
  const list = compact ? shown.filter((j) => j.status === 'running' || j.status === 'failed' || (j.quotaPt ?? 0) >= 1).slice(0, 8) : shown;

  return (
    <section className={compact ? "panel jobs-panel" : "panel jobs-panel automation-center"} aria-label="AIが動かしているタスク">
      <div className="panel-heading"><div><span className="section-kicker">LIVE JOBS</span><h2>自動化タスクの一覧</h2></div>
        {!compact && <a className="ov-more" href="#background">🤖 裏方の自動化 稼働一覧（AI別カード）を見る →</a>}
        {!compact && connected && <div className="jobs-filters">
          <input type="search" aria-label="タスク名で検索" placeholder="タスク名で検索" value={query} onChange={e => setQuery(e.target.value)} />
          <select aria-label="カテゴリー" value={category} onChange={e => setCategory(e.target.value as JobCategory | 'all')}><option value="all">全カテゴリー</option>{jobCategories.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select>
          <select value={filter} onChange={(e) => setFilter(e.target.value as 'active' | 'all')} aria-label="タスク状態"><option value="active">有効なものだけ</option><option value="all">停止・終了も表示</option></select>
          <select value={platform} onChange={(e) => setPlatform(e.target.value)} aria-label="実行環境"><option value="all">すべての実行環境</option>{platforms.map((p) => <option key={p} value={p}>{PLATFORM[p] ?? p}</option>)}</select>
        </div>}
        {compact && <a className="ov-more" href="#automation">全部見る →</a>}
      </div>
      {!connected && <div className="ov-empty"><p>タスク名・実行履歴は認証後に表示されます（現在 {data?.jobCounts?.total ?? '取得中'} 件を観測・失敗 {data?.jobCounts?.failed ?? '取得中'} 件）。</p><button type="button" onClick={onConnect}>接続する</button></div>}
      {connected && !compact && (category === 'all' || category === 'property') && (platform === 'all' || platform === 'dots') && <RentalOperations query={query} />}
      {connected && rows.length === 0 && <p className="ov-note">まだ報告がありません。データ取得元が未接続、またはまだ実行ログがありません。</p>}
      {connected && rows.length > 0 && <>
        <div className="jobs-tiles">
          <div className="t-run"><span>いま実行中</span><strong>{running.length}</strong><small>{running.slice(0, 2).map((j) => j.name.slice(0, 18)).join('・') || '—'}</small></div>
          <div><span>有効な定期・予約</span><strong>{active.length}</strong><small>{platforms.map((p) => `${PLATFORM[p] ?? p} ${active.filter((j) => platformOf(j) === p).length}`).join(' · ')}</small></div>
          <div className={failed.length ? 't-ng' : ''}><span>直近が失敗</span><strong>{failed.length}</strong><small>{failed.slice(0, 2).map((j) => j.name.slice(0, 18)).join('・') || 'なし'}</small></div>
          <div><span>次に動く</span><strong className="small">{next[0] ? fmtJst(next[0].nextRunAt, true) : '—'}</strong><small>{next[0]?.name.slice(0, 26) ?? ''}</small></div>
        </div>
        {compact ? <div className="jobs-list">{list.map((j) => <JobCard key={`${j.source}:${j.id}`} j={j} />)}
          {list.length === 0 && <p className="ov-note">実行中・失敗・消費の大きいタスクはありません。</p>}</div>
        : sections.map(({ id, label, color, items }) => (
          <section className="jobs-section" key={id} aria-label={label}>
            <h3><span className="automation-dot" style={{ background: color }} aria-hidden="true" />{label} <small>{items.length}件</small></h3>
            <div className="jobs-list">{items.map(job => <JobCard key={job.source + ":" + job.id} j={job} />)}</div>
          </section>
        ))}
        {!compact && dotsSource.length === 0 && <p className="ov-note">Dotsの専用取得元が未接続です。ここに表示される件数は連携済みの実行元だけです。</p>}
        {!compact && shown.length === 0 && <p className="ov-note">表示できるタスクはありません。</p>}
        {!compact && <p className="ov-note">{(data?.jobs ?? []).map((r) => `${r.label}: ${fmtJst(r.observedAt, true)}取得（${ago(r.observedAt)}）`).join('　/　')}</p>}
      </>}
    </section>
  );
}
