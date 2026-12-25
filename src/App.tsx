import CrmPage from './CrmPage';
import PrivateAiOperations from './PrivateAiOperations';
import OperationsPulse from './OperationsPulse';
import AiWorkProgress from './AiWorkProgress';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { fallbackSnapshot } from './sample';
import TokenUsagePanel from './TokenUsagePanel';
import QuotaStrip from './QuotaStrip';
import OverviewPage from './OverviewPage';
import BotStatusPanel, { type BotStatusSnapshot } from './BotStatusPanel';
import ConnectDialog from './ConnectDialog';
import { capturePairFromHash, captureShareFromHash, captureTokenFromUrl, fmtJst, useControlState, useOwnerToken, type AgentBeat } from './controlState';
import EarnPage from './EarnPage';
import SortableSidebar from './SortableSidebar';
import './sidebar-sort.css';
import ManualTasksPanel from './ManualTasksPanel';
import DevelopmentProgressPanel from './DevelopmentProgressPanel';
import OperationsOverview from './OperationsOverview';
import JobsPanel from './JobsPanel';
import BackgroundAutomationPage from './BackgroundAutomationPage';
import CaseBoard from './CaseBoard';
import ProgressPanel from './ProgressPanel';
import TaskHub from './TaskHub';
import AiDiscussion from './AiDiscussion';
import { useConnected } from './controlState';
import type { ScheduledTask, TaskSnapshot, TaskStatus } from './types';

const statusLabel: Record<TaskStatus, string> = {
  running: '実行中',
  success: '成功',
  failed: '失敗',
  paused: '停止中',
  scheduled: '待機中',
};

const sourceLabel = {
  local: 'ローカル',
  github: 'GitHub',
  cloudflare: 'Cloudflare',
  other: 'その他',
};

const statusIcon: Record<TaskStatus, string> = {
  running: '▶', success: '✓', failed: '×', paused: 'Ⅱ', scheduled: '◷',
};

function formatDate(value: string | null) {
  if (!value) return '—';
  return new Intl.DateTimeFormat('ja-JP', {
    month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
  }).format(new Date(value));
}

function duration(value: number | null) {
  if (value === null) return '—';
  if (value < 60) return `${value}秒`;
  return `${Math.floor(value / 60)}分${value % 60}秒`;
}

function KpiCard({ tone, label, value, note, icon }: { tone: string; label: string; value: number; note: string; icon: string }) {
  return (
    <article className={`kpi ${tone}`}>
      <div><span className="kpi-label">{label}</span><strong>{value}</strong><small>{note}</small></div>
      <span className="kpi-icon" aria-hidden="true">{icon}</span>
    </article>
  );
}

function TaskRow({ task }: { task: ScheduledTask }) {
  return (
    <tr>
      <td><div className="task-name"><span className={`source-dot ${task.source}`} /> <div><strong>{task.name}</strong><small>{task.environment}</small></div></div></td>
      <td><span className={`status-pill ${task.status}`}>{statusIcon[task.status]} {statusLabel[task.status]}</span></td>
      <td>{task.schedule}</td>
      <td>{formatDate(task.lastRun)}</td>
      <td>{formatDate(task.nextRun)}</td>
      <td>{duration(task.durationSeconds)}</td>
      <td><strong>{task.successRate < 0 ? "未計測" : `${task.successRate.toFixed(1)}%`}</strong></td>
    </tr>
  );
}

type Page = 'hub' | 'progress' | 'earn' | 'cases' | 'overview' | 'background' | 'automation' | 'work' | 'development' | 'discuss' | 'crm';
const pageFromHash = (hash: string): Page => hash === '#hub' || hash === '' || hash === '#' ? 'hub' : hash.split('?')[0] === '#discuss' ? 'discuss' : hash.split('?')[0] === '#crm' ? 'crm' : hash.split('?')[0] === '#progress' ? 'progress' : hash.startsWith('#earn') ? 'earn' : (hash === '#cases' || hash.startsWith('#cases/property/')) ? 'cases' : hash === '#my-tasks' ? 'work' : hash === '#background' ? 'background' : hash === '#automation' ? 'automation' : hash === '#development' ? 'development' : 'overview';
const pageTitle: Record<Page, [string, string]> = {
  hub: ['タスク全体・進行中の物件', '誰が・何を・いつまでに。チェックで完了、✏️で進捗とAIへの指示。'],
  progress: ['進捗・フォロー', '返信の取りこぼし・今日のフォロー・AIごとの稼働を一画面で。'],
  crm: ['取引・関係者 CRM', '原本に基づく返信・未送信候補・フォロー期限を本人用に整理。'],
  discuss: ['AI同士の会話', '何について話し、誰が何を言い、どこまで決まったか。'],
  earn: ['稼ぐ・投資', '稼げやすい順。入金までの日数・自動化・将来性。'],
  cases: ['案件・タスク進捗', 'カテゴリー別・担当AI・停止理由・次の一手。'],
  overview: ['今日の全体像', '本人タスク・AI稼働・残量・KPI・開発進捗を一画面で。'],
  background: ['裏方の自動化 稼働一覧', '担当AI別（Claude／Antigravity／Codex／Dots／廃止）の稼働・停止・失敗・引き継ぎ状況。'],
  automation: ['クラウド & ローカル定期タスク', 'AI稼働・トークン消費と自動処理を監視。'],
  work: ['全タスク・本人対応', 'Notionのタスクをカテゴリ・担当者別に整理。'],
  development: ['開発進捗・次アクション', '検証ベースの進捗率、次のアクション、実行と結果を可視化。'],
};

export default function App() {
  const [activePage, setActivePage] = useState<Page>(() => { if (typeof window === 'undefined') return 'overview'; captureShareFromHash(); return pageFromHash(window.location.hash); });
  useEffect(() => { captureTokenFromUrl(); capturePairFromHash(); const onHashChange = () => setActivePage(pageFromHash(window.location.hash)); window.addEventListener('hashchange', onHashChange); return () => window.removeEventListener('hashchange', onHashChange); }, []);
  const [connectOpen, setConnectOpen] = useState(false);
  const [ownerToken] = useOwnerToken();
  const connected = useConnected();
  const ownerLoginHref = '/api/owner-login?view='+encodeURIComponent(activePage==='work'?'my-tasks':activePage);
  const openOwnerLogin = () => window.location.assign(ownerLoginHref);
  const control = useControlState(120_000);
  const [botAgents, setBotAgents] = useState<AgentBeat[]>([]);
  const [botOllama, setBotOllama] = useState<{ status: string; updatedAt: string | null } | null>(null);
  const [botSnapshot, setBotSnapshot] = useState<BotStatusSnapshot | null>(null);
  useEffect(() => {
    let active = true;
    const read = async (url: string): Promise<Record<string, unknown> | null> => {
      try { const response = await fetch(url, { cache: 'no-store' }); return response.ok ? await response.json() as Record<string, unknown> : null; } catch { return null; }
    };
    const refresh = async () => {
      const [state, ollama, snapshot] = await Promise.all([read('/api/state'), read('/api/ollama-health'), read('/data/bot-status.json')]);
      if (!active) return;
      setBotAgents(Array.isArray(state?.agents) ? state.agents as unknown as AgentBeat[] : []);
      setBotOllama(ollama && typeof ollama.status === 'string' ? { status: ollama.status, updatedAt: typeof ollama.updatedAt === 'string' ? ollama.updatedAt : null } : null);
      setBotSnapshot(snapshot && Array.isArray(snapshot.bots) && typeof snapshot.checkedAt === 'string' ? snapshot as unknown as BotStatusSnapshot : null);
    };
    void refresh();
    const timer = window.setInterval(() => void refresh(), 60_000);
    return () => { active = false; window.clearInterval(timer); };
  }, []);
  const [snapshot, setSnapshot] = useState<TaskSnapshot>({ ...fallbackSnapshot, generatedAt: '', agents: [], tasks: [] });
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState<'all' | TaskStatus>('all');
  const [source, setSource] = useState<'all' | ScheduledTask['source']>('all');
  const [refreshing, setRefreshing] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [mobileBarsHidden, setMobileBarsHidden] = useState(false);
  const [loadError, setLoadError] = useState(false);

  const load = useCallback(async () => {
    setRefreshing(true);
    try {
      const response = await fetch(`/data/tasks.json?t=${Date.now()}`, { cache: 'no-store' });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      setSnapshot(await response.json() as TaskSnapshot);
      setLoadError(false);
    } catch {
      setLoadError(true);
    } finally {
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void load();
    const id = window.setInterval(() => void load(), 60_000);
    return () => window.clearInterval(id);
  }, [load]);

  useEffect(() => {
    const media = window.matchMedia?.('(max-width: 700px)');
    if (!media) return;
    let last = Math.max(0, window.scrollY);
    let run = 0;
    let frame = 0;
    let hidden = false;
    const apply = (value: boolean) => {
      if (hidden !== value) { hidden = value; setMobileBarsHidden(value); }
    };
    const update = () => {
      frame = 0;
      const y = Math.max(0, window.scrollY);
      const delta = y - last;
      last = y;
      if (!media.matches || menuOpen || y < 20) { run = 0; apply(false); return; }
      if (!delta) return;
      run = Math.sign(delta) === Math.sign(run) ? run + delta : delta;
      if (run > 18 && y > 65) apply(true);
      if (run < -14) apply(false);
    };
    const onScroll = () => { if (!frame) frame = window.requestAnimationFrame(update); };
    setMobileBarsHidden(false);
    window.addEventListener('scroll', onScroll, { passive: true });
    media.addEventListener?.('change', onScroll);
    return () => {
      window.removeEventListener('scroll', onScroll);
      media.removeEventListener?.('change', onScroll);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, [activePage, menuOpen]);

  const totals = useMemo(() => ({
    total: snapshot.tasks.length,
    running: snapshot.tasks.filter((task) => task.status === 'running').length,
    success: snapshot.tasks.filter((task) => task.status === 'success').length,
    failed: snapshot.tasks.filter((task) => task.status === 'failed').length,
  }), [snapshot.tasks]);

  const filtered = useMemo(() => snapshot.tasks.filter((task) => {
    const text = `${task.name} ${task.environment} ${task.schedule}`.toLowerCase();
    return text.includes(query.toLowerCase()) && (status === 'all' || task.status === status) && (source === 'all' || task.source === source);
  }), [query, snapshot.tasks, source, status]);

  const recent = useMemo(() => [...snapshot.tasks].filter((task) => task.lastRun).sort((a, b) => +new Date(b.lastRun!) - +new Date(a.lastRun!)).slice(0, 5), [snapshot.tasks]);
  const upcoming = useMemo(() => [...snapshot.tasks].filter((task) => task.nextRun).sort((a, b) => +new Date(a.nextRun!) - +new Date(b.nextRun!)).slice(0, 5), [snapshot.tasks]);
  const successPercent = totals.total ? Math.round((totals.success / totals.total) * 100) : 0;

  const aiBoard = control.data?.authenticated
    ? control.data.events?.filter(event => event.topic === 'ai-board').slice().sort((a,b) => Date.parse(b.at) - Date.parse(a.at)).slice(0,3) ?? []
    : [];

  return (
    <div className={'app-shell' + (mobileBarsHidden && !menuOpen ? ' tcc-bars-hidden' : '')}>
      <aside className={menuOpen ? 'sidebar open' : 'sidebar'}>
        <div className="brand"><span className="brand-mark">☁</span><div><strong>タスクコントロールセンター</strong><small>Task Control Center</small></div></div>
        <nav aria-label="メインナビゲーション">
          <a className={activePage === 'hub' ? 'active' : ''} href="#hub">🧭 <span>自分が今やること</span></a>
          <a className={activePage === 'discuss' ? 'active' : ''} href="#discuss">💬 <span>AI同士のやり取り</span></a>
          <a className={activePage === 'crm' ? 'active' : ''} href="#crm">📇 <span>取引・関係者 CRM</span></a>
          <a className={activePage === 'background' ? 'active' : ''} href="#background">🤖 <span>裏方の稼働と使用量</span></a>
          <details className="tcc-secondary-nav">
            <summary>その他の画面</summary>
            <a className={activePage === 'progress' ? 'active' : ''} href="#progress">進捗・フォロー</a>
            <a className={activePage === 'earn' ? 'active' : ''} href="#earn">稼ぐ・投資</a>
            <a className={activePage === 'cases' ? 'active' : ''} href="#cases">案件・タスク管制</a>
            <a className={activePage === 'overview' ? 'active' : ''} href="#overview">今日の全体像</a>
            <a className={activePage === 'automation' ? 'active' : ''} href="#automation">自動化・AI稼働の詳細</a>
            <a className={activePage === 'work' ? 'active' : ''} href="#my-tasks">全タスク（検索・カンバン）</a>
            <a className={activePage === 'development' ? 'active' : ''} href="#development">開発進捗・次アクション</a>
          </details>
          <SortableSidebar />
        </nav>
        <div className="sidebar-foot"><span className="live-dot" /> 60秒ごとに自動更新<br /><a className="sidebar-connect" href={ownerLoginHref}>メール・パスワードでログイン</a>{(ownerToken || connected) && <><br /><button type="button" className="sidebar-connect" onClick={() => setConnectOpen(true)}>接続済み端末の詳細設定</button></>}</div>
      </aside>

      <main>
        <header className="topbar tcc-compact" id="dashboard">
          <button className="menu-button" onClick={() => setMenuOpen((value) => !value)} aria-label="メニューを開閉">☰</button>
          <div className="topbar-title"><p className="eyebrow">UNIFIED OPERATIONS</p><h1>{pageTitle[activePage][0]}</h1><p>{pageTitle[activePage][1]}</p></div>
          <div className="topbar-right">
          <div id="tcc-quota-readout" className="tcc-quota-readout"><QuotaStrip quotas={control.data?.quotas ?? null} /></div>
          {activePage === 'automation' && <div className="header-actions">
            <span className={loadError ? 'data-state warning' : 'data-state'}><i />{loadError ? '取得失敗' : 'データ接続済み'}</span>
            <button className="refresh-button" onClick={() => void load()} disabled={refreshing}>{refreshing ? '更新中…' : '↻ 更新'}</button>
          </div>}
          </div>
        </header>
        {activePage === 'hub' && <nav className="tcc-home-nav" aria-label="タスクコントロールセンターの3つの入口">
          <div aria-current="page"><strong>自分が今やること</strong><span>本人担当の重要・緊急を先に表示</span></div>
          <a href="#discuss"><strong>AI同士のやり取り</strong><span>タスク別の結論・依頼文・返答</span></a>
          <a href="#crm"><strong>取引・関係者 CRM</strong><span>返信・マッチ候補・フォロー期限</span></a>
          <a href="#background"><strong>裏方の稼働と使用量</strong><span>AI別の担当・停止・失敗・トークン比率</span></a>
        </nav>}
        {(activePage==='hub'||activePage==='background')&&<OperationsPulse data={control.data??null} error={control.error} compact={activePage==='hub'} onRefresh={()=>void control.reload()} />}
        {activePage === 'background' && <PrivateAiOperations onConnect={openOwnerLogin} />}
        {activePage === 'hub' ? <><TaskHub onConnect={openOwnerLogin} /><PrivateAiOperations onConnect={openOwnerLogin}/><BotStatusPanel agents={botAgents.length ? botAgents : control.data?.agents ?? []} ollama={botOllama} snapshot={botSnapshot} /></> : activePage === 'discuss' ? <AiDiscussion onConnect={openOwnerLogin} /> : activePage === 'crm' ? <CrmPage /> : activePage === 'progress' ? <><details className="ops-expanded" open={new URLSearchParams(window.location.hash.split('?')[1]).get('view') === 'ai-handoff'}>
          <summary>AIの担当・引き継ぎ</summary><AiWorkProgress ownerToken={ownerToken} />
        </details><ProgressPanel onConnect={openOwnerLogin} /></> : activePage === 'earn' ? <EarnPage onConnect={openOwnerLogin} /> : activePage === 'cases' ? <CaseBoard onConnect={openOwnerLogin} /> : activePage === 'overview' ? <OverviewPage onConnect={openOwnerLogin} /> : activePage === 'background' ? <details className="ops-expanded"><summary>旧担当別台帳・停止集約・使用量（詳細を開く）</summary><BackgroundAutomationPage data={control.data ?? null} connected={Boolean(control.data?.authenticated)} onConnect={openOwnerLogin} onRefresh={() => void control.reload()} /></details> : activePage === 'automation' ? <>
        <section className="tcc-comms-peek" aria-label="裏方の実行ログとAIの会話">
          <div className="tcc-comms-heading"><h2>AI稼働ログ</h2><a className="th-btn" href="#discuss">テーマ別の会話を開く →</a></div>
          {aiBoard.length > 0 ? <ul>{aiBoard.map((event,i) => <li key={event.at + ':' + i}>
            <strong>{event.actor}</strong> <time dateTime={event.at}>{fmtJst(event.at,true)}</time>
            <span>{event.message}</span>
          </li>)}</ul> : <p>{control.data?.authenticated ? '新しい連絡ログはありません。過去の議論は上のリンクから開けます。' : '連絡ログと議論の本文は本人接続後に表示します。'}</p>}
        </section>
        <JobsPanel data={control.data ?? null} connected={connected} onConnect={openOwnerLogin} />
        <TokenUsagePanel />
        <details className="ops-expanded">
          <summary>☷ 旧インベントリ（10/20時点の固定データ・名前非表示）・リポジトリ一覧を開く <span>{totals.total} 件</span></summary>
        <section className="kpi-grid" aria-label="主要指標">
          <KpiCard tone="blue" label="総タスク数" value={totals.total} note={`${snapshot.agents.filter((agent) => agent.status === 'online').length} エージェント接続`} icon="▤" />
          <KpiCard tone="green" label="実行中" value={totals.running} note="リアルタイム監視" icon="▶" />
          <KpiCard tone="orange" label="成功" value={totals.success} note={`成功率 ${successPercent}%`} icon="✓" />
          <KpiCard tone="red" label="要確認" value={totals.failed} note="直近の失敗" icon="!" />
        </section>

        <OperationsOverview section="catalog" />

        <section className="overview-grid">
          <article className="panel status-panel">
            <div className="panel-heading"><div><span className="section-kicker">OVERVIEW</span><h2>タスク実行状況</h2></div><span className="soft-badge">{snapshot.redacted ? '機密情報を非表示' : '詳細表示'}</span></div>
            <div className="donut-wrap">
              <div className="donut" style={{ '--success': `${successPercent * 3.6}deg`, '--failed': `${(successPercent + (totals.failed / Math.max(totals.total, 1)) * 100) * 3.6}deg` } as React.CSSProperties}><div><strong>{totals.total}</strong><span>合計</span></div></div>
              <div className="legend">
                {(['success', 'failed', 'running', 'paused'] as TaskStatus[]).map((item) => <div key={item}><span className={`legend-dot ${item}`} /><span>{statusLabel[item]}</span><strong>{snapshot.tasks.filter((task) => task.status === item).length}</strong></div>)}
              </div>
            </div>
          </article>

          <article className="panel" id="history">
            <div className="panel-heading"><div><span className="section-kicker">ACTIVITY</span><h2>最近の実行履歴</h2></div></div>
            <div className="activity-list">{recent.map((task) => <div className="activity-item" key={task.id}><span className={`activity-icon ${task.status}`}>{statusIcon[task.status]}</span><div><strong>{task.name}</strong><small>{task.environment}</small></div><span className={`status-text ${task.status}`}>{statusLabel[task.status]}</span><time>{formatDate(task.lastRun)}</time></div>)}</div>
          </article>

          <article className="panel">
            <div className="panel-heading"><div><span className="section-kicker">UP NEXT</span><h2>次回実行予定</h2></div></div>
            <div className="activity-list">{upcoming.map((task) => <div className="activity-item upcoming" key={task.id}><span className="activity-icon scheduled">◷</span><div><strong>{task.name}</strong><small>{task.schedule}</small></div><time>{formatDate(task.nextRun)}</time></div>)}</div>
          </article>
        </section>

        <section className="panel tasks-panel" id="tasks">
          <div className="panel-heading task-heading"><div><span className="section-kicker">ALL TASKS</span><h2>タスク一覧</h2></div><div className="filters"><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="タスクを検索" aria-label="タスクを検索" /><select value={status} onChange={(event) => setStatus(event.target.value as typeof status)} aria-label="ステータスで絞り込み"><option value="all">すべての状態</option>{Object.entries(statusLabel).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select><select value={source} onChange={(event) => setSource(event.target.value as typeof source)} aria-label="接続元で絞り込み"><option value="all">すべての接続元</option>{Object.entries(sourceLabel).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></div></div>
          <div className="table-wrap"><table><thead><tr><th>タスク</th><th>状態</th><th>スケジュール</th><th>最終実行</th><th>次回実行</th><th>所要時間</th><th>成功率</th></tr></thead><tbody>{filtered.map((task) => <TaskRow key={task.id} task={task} />)}</tbody></table>{filtered.length === 0 && <div className="empty-state">条件に一致するタスクはありません。</div>}</div>
        </section>

        <section className="bottom-grid" id="agents">
          <article className="panel agents-panel"><div className="panel-heading"><div><span className="section-kicker">SOURCES</span><h2>接続エージェント</h2></div></div>{snapshot.agents.map((agent) => <div className="agent-row" key={agent.id}><span className={`agent-icon ${agent.status}`}>▣</span><div><strong>{agent.name}</strong><small>{agent.kind}</small></div><span className={`agent-status ${agent.status}`}>{agent.status === 'online' ? 'オンライン' : agent.status === 'offline' ? 'オフライン' : '未接続'}</span><strong>{agent.taskCount}件</strong></div>)}</article>
          <article className="panel setup-panel" id="setup"><div className="panel-heading"><div><span className="section-kicker">QUICK START</span><h2>データ接続</h2></div></div><p>ローカルPCではインストールスクリプトがOSのタスク管理機能へ自動登録します。クラウド側はGitHub Actionsが15分ごとに収集します。</p><div className="setup-steps"><span>1</span><div><strong>ローカルエージェント</strong><small><code>scripts/install-agent.ps1</code> または <code>scripts/install-agent.sh</code></small></div></div><div className="setup-steps"><span>2</span><div><strong>クラウド連携</strong><small>GitHub / Cloudflare用のSecrets名だけを登録</small></div></div><a className="docs-link" href="https://github.com/univcorp2-ctrl/cloud-local-task-dashboard/blob/main/docs/setup.md">設定ガイドを見る →</a></article>
        </section>

        <footer><span>最終スナップショット: {formatDate(snapshot.generatedAt)}</span><span>Task Control Center v2.0</span></footer>
        </details>
        </> : activePage === "development" ? <DevelopmentProgressPanel /> : <ManualTasksPanel />}
      </main>
      {menuOpen && <button className="backdrop" onClick={() => setMenuOpen(false)} aria-label="メニューを閉じる" />}
      {connectOpen && <ConnectDialog onClose={() => setConnectOpen(false)} />}
      <nav className="tabbar tcc-primary-tabs" aria-label="モバイルナビゲーション">
        <a className={activePage === 'hub' ? 'active' : ''} aria-current={activePage === 'hub' ? 'page' : undefined} href="#hub"><span aria-hidden="true">🧭</span><span>自分のタスク</span></a>
        <a className={activePage === 'discuss' ? 'active' : ''} aria-current={activePage === 'discuss' ? 'page' : undefined} href="#discuss"><span aria-hidden="true">💬</span><span>AIの会話</span></a>
        <a className={activePage === 'background' ? 'active' : ''} aria-current={activePage === 'background' ? 'page' : undefined} href="#background"><span aria-hidden="true">🤖</span><span>裏方の稼働</span></a>
      </nav>
    </div>
  );
}
