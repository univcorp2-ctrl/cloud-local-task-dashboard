import AutomationConsolidation from './AutomationConsolidation';
import { useMemo, useState } from 'react';
import { fmtJst, type ControlSnapshot } from './controlState';
import {
  buildBackgroundSummary,
  OWNER_META,
  OWNER_ORDER,
  STATUS_LABEL,
  type BackgroundTaskRow,
  type BgStatus,
  type OwnerAi,
} from './backgroundTasks';
import BackgroundTokenShare from './BackgroundTokenShare';
import './background-automation.css';

type FilterMode = 'all' | 'attention' | 'running' | 'handoff' | 'covered';
type ViewMode = 'cards' | 'table';

function StatusBadge({ status, label }: { status: BgStatus; label?: string }) {
  return <span className={`bg-badge st-${status}`}>{label || STATUS_LABEL[status]}</span>;
}

function TaskItemCard({ row }: { row: BackgroundTaskRow }) {
  const owner = OWNER_META[row.owner];
  return (
    <details className={`bg-task-item st-${row.status}${row.needsAttention ? ' is-alert' : ''}`}>
      <summary className="bg-task-head">
        <strong className="bg-task-name">{row.name}</strong>
        <div className="bg-task-badges">
          <StatusBadge status={row.status} label={row.coverage?.label} />
          <span className="bg-owner-chip" style={{ background: owner.softBg, color: owner.color, borderColor: owner.border }}>
            {owner.label}
          </span>
        </div>
      </summary>
      <div className="bg-task-details">
      {row.winTaskName && row.winTaskName !== row.name && <span className="bg-task-code">{row.winTaskName}</span>}
      <dl className="bg-task-dl">
        <div>
          <dt>実行時刻</dt>
          <dd>{row.scheduleJst}</dd>
        </div>
        <div>
          <dt>状態</dt>
          <dd>{row.statusDetail}</dd>
        </div>
        <div>
          <dt>{row.previousOwner ? '旧実行の前回' : '前回'}</dt>
          <dd className={`res-${row.lastRunOk}`}>{row.lastRunText}</dd>
        </div>
        <div>
          <dt>{row.coverage ? 'Dotsの予定' : '次回'}</dt>
          <dd>{row.nextRunText}</dd>
        </div>
        {row.followupOwner && (
          <div className="bg-task-dl-wide">
            <dt>フォロー担当</dt>
            <dd className={/再実行|代行|通知|スキップ|Muse|Codex|Gemini|HOLD/i.test(row.followupOwner) ? 'fu-active' : 'fu-standby'}>
              {row.followupOwner}
            </dd>
          </div>
        )}
      </dl>

      {row.coverage && <p className="bg-task-sub">{row.coverage.scope}</p>}
      {row.previousOwner && <p className="bg-task-sub">{'旧' + OWNER_META[row.previousOwner].label + 'の履歴：'}{row.legacyStatus}（{row.legacySchedule}）。</p>}
      {row.ownerNote && <p className="bg-task-sub">担当メモ: {row.ownerNote}</p>}
      {row.note && <p className="bg-task-sub">{row.note}</p>}
      </div>
    </details>
  );
}

export default function BackgroundAutomationPage({
  data,
  connected,
  onConnect,
  onRefresh,
}: {
  data: ControlSnapshot | null;
  connected: boolean;
  onConnect: () => void;
  onRefresh?: () => void;
}) {
  const [filter, setFilter] = useState<FilterMode>('all');
  const [ownerFilter, setOwnerFilter] = useState<OwnerAi | 'all'>('all');
  const [view, setView] = useState<ViewMode>('cards');
  const [showStandby, setShowStandby] = useState(false);

  const summary = useMemo(() => buildBackgroundSummary(data), [data]);

  const matchesFilter = (row: BackgroundTaskRow) => {
    if (ownerFilter !== 'all' && row.owner !== ownerFilter) return false;
    if (filter === 'attention') return row.needsAttention;
    if (filter === 'running') return row.status === 'running';
    if (filter === 'handoff') return row.status === 'handoff';
    if (filter === 'covered') return row.status === 'covered';
    return true;
  };

  const visibleTableRows = useMemo(
    () => summary.rows.filter((r) => (showStandby || !r.isStandby) && matchesFilter(r)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [summary.rows, showStandby, filter, ownerFilter],
  );

  if (!connected) {
    return (
      <section className="bg-page" aria-label="裏方の自動化 稼働一覧">
        <div className="bg-auth-box">
          <h2>裏方の自動化 稼働一覧</h2>
          <p>
            担当AI別（Dots／Claude／Muse／Antigravity／Codex／廃止）の定期タスク名と実行履歴は認証後に表示されます
            （現在 {data?.jobCounts?.total ?? '—'} 件を監視・失敗 {data?.jobCounts?.failed ?? '—'} 件）。
          </p>
          <button type="button" className="bg-primary-btn" onClick={onConnect}>メール・パスワードでログイン</button>
        </div>
      </section>
    );
  }

  return (
    <div className="bg-page" aria-label="裏方の自動化 稼働一覧">
      {/* 1. 一番上：止まっている・失敗しているもの（赤） */}
      <section
        className={`bg-alert-banner ${summary.attentionRows.length > 0 ? 'has-issues' : 'all-clear'}`}
        aria-label="止まっている・失敗しているタスク"
      >
        <div className="bg-alert-top">
          <div>
            <span className="bg-alert-kicker">
              {summary.attentionRows.length > 0 ? '要確認（赤アラート）' : '異常なし'}
            </span>
            <h2>
              {summary.attentionRows.length > 0
                ? `止まっている・失敗しているタスク ${summary.attentionRows.length}件`
                : '止まっている・失敗しているタスクはありません'}
            </h2>
          </div>
          <div className="bg-alert-nums">
            <span className="bg-big-num ng"><strong>{summary.counts.failed}</strong>失敗</span>
            <span className="bg-big-num stop"><strong>{summary.counts.stopped}</strong>停止中</span>
            <span className="bg-big-num handoff"><strong>{summary.counts.handoff}</strong>引き継ぎ待ち</span>
          </div>
        </div>

        {summary.attentionRows.length > 0 && (
          <details className="bg-alert-details"><summary>対象タスク {summary.attentionRows.length}件の詳細</summary>
          <ul className="bg-alert-list">
            {summary.attentionRows.map((row) => (
              <li key={row.id} className={`st-${row.status}`}>
                <div className="bg-alert-row-head">
                  <StatusBadge status={row.status} label={row.coverage?.label} />
                  <span className="bg-owner-chip" style={{ color: OWNER_META[row.owner].color, background: OWNER_META[row.owner].softBg }}>{OWNER_META[row.owner].label}</span>
                  <strong>{row.name}</strong>
                </div>
                <p className="bg-alert-row-meta">
                  {row.statusDetail} ／ 前回: {row.lastRunText} ／ 時刻: {row.scheduleJst}
                  {row.followupOwner ? ` ／ フォロー担当: ${row.followupOwner}` : ''}
                </p>
              </li>
            ))}
          </ul></details>
        )}
      </section>

      <AutomationConsolidation />

      {/* 2. 担当AI別の本数サマリー */}
      <section className="bg-owner-overview" aria-label="担当AI別の本数">
      <h2>担当AIで探す</h2>
      <p className="bg-owner-intro"><strong>「Dotsで定期確認」は、引き継ぎ先の予定を確認済み。</strong> 現在の実行中・成功や、引き継ぎ元の履歴とは別です。 <a href="https://app.notion.com/p/43210562e58b814180e7f407e6abcdab">引き継ぎ台帳</a></p>
      <div className="bg-owner-summary">
        {OWNER_ORDER.filter(ownerId => ownerId !== 'claude').map((ownerId) => {
          const meta = OWNER_META[ownerId];
          const allForOwner = summary.byOwner[ownerId];
          const primary = allForOwner.filter((r) => !r.isStandby);
          const standbyCount = allForOwner.length - primary.length;
          const runningCount = primary.filter((r) => r.status === 'running').length;
          const handoffCount = primary.filter((r) => r.status === 'handoff').length;
          const coveredCount = primary.filter((r) => r.status === 'covered').length;
          const issueCount = primary.filter((r) => r.needsAttention).length;
          const selected = ownerFilter === ownerId;
          const unconnected = allForOwner.length === 0 && (ownerId === 'muse' || ownerId === 'dots') &&
            !summary.sources.some(s => s.source === ownerId || s.source.startsWith(ownerId + ':'));

          return (
            <button
              type="button"
              key={ownerId}
              className={`bg-owner-kpi${selected ? ' selected' : ''}`}
              style={{
                borderLeftColor: meta.border,
                borderTopColor: meta.border,
                backgroundColor: selected ? meta.softBg : '#ffffff',
              }}
              onClick={() => {
                setOwnerFilter(selected ? 'all' : ownerId);
                document.getElementById('bg-task-list')?.scrollIntoView?.({ block: 'start' });
              }}
              aria-pressed={selected}
            >
              <span className="bg-owner-kpi-name" style={{ color: meta.color }}>{meta.label}</span>
              <strong className="bg-owner-kpi-num">{unconnected ? '—' : <>{primary.length}<small>件</small></>}</strong>
              <span className="bg-owner-kpi-sub">
                {unconnected ? '実行データ未取得' : ownerId === 'retired'
                  ? `停止・廃止対象`
                  : [
                    `稼働 ${runningCount}`,
                    coveredCount ? `巡回 ${coveredCount}` : '',
                    handoffCount ? `待 ${handoffCount}` : '',
                    issueCount ? `異常 ${issueCount}` : '',
                    standbyCount ? `予備 ${standbyCount}` : '',
                  ].filter(Boolean).join(' · ')}
              </span>
            </button>
          );
        })}
      </div></section>

      <BackgroundTokenShare />

      {/* 3. 絞り込み・表示切り替え */}
      <section id="bg-task-list" className="bg-toolbar" aria-label="絞り込みと表示切替">
        <div className="bg-filter-chips" role="group" aria-label="状態で絞り込み">
          {([
            ['all', `すべて (${summary.counts.total})`],
            ['attention', `停止・失敗 (${summary.attentionRows.length})`],
            ['running', `稼働中 (${summary.counts.running})`],
            ['covered', `Dotsで定期確認 (${summary.counts.covered})`],
            ['handoff', `引き継ぎ待ち (${summary.counts.handoff})`],
          ] as Array<[FilterMode, string]>).map(([mode, label]) => (
            <button
              key={mode}
              type="button"
              className={filter === mode ? 'active' : ''}
              onClick={() => setFilter(mode)}
            >
              {label}
            </button>
          ))}
          {ownerFilter !== 'all' && (
            <button type="button" className="bg-clear-chip" onClick={() => setOwnerFilter('all')}>
              担当: {OWNER_META[ownerFilter].label} ×
            </button>
          )}
        </div>

        <div className="bg-view-actions">
          <div className="bg-view-toggle" role="group" aria-label="表示形式">
            <button type="button" className={view === 'cards' ? 'active' : ''} onClick={() => setView('cards')}>
              AI別カード
            </button>
            <button type="button" className={view === 'table' ? 'active' : ''} onClick={() => setView('table')}>
              一覧表
            </button>
          </div>
          {onRefresh && (
            <button type="button" className="bg-refresh-btn" onClick={onRefresh}>↻ 更新</button>
          )}
        </div>
      </section>

      {/* 4A. AI別 色分けカード表示（既定） */}
      {view === 'cards' && (
        <div className="bg-owner-cards">
          {OWNER_ORDER.filter((o) => o !== 'claude' && (ownerFilter === 'all' || ownerFilter === o)).map((ownerId) => {
            const meta = OWNER_META[ownerId];
            const ownerRows = summary.byOwner[ownerId];
            const primary = ownerRows.filter((r) => !r.isStandby && matchesFilter(r));
            const standby = ownerRows.filter((r) => r.isStandby && matchesFilter(r));
            if (filter !== 'all' && primary.length === 0 && standby.length === 0) return null;

            return (
              <section
                key={ownerId}
                className={`bg-ai-card owner-${ownerId}`}
                style={{ borderColor: meta.border }}
                aria-label={`${meta.label} 担当タスク`}
              >
                <header className="bg-ai-card-head" style={{ background: meta.softBg, borderBottomColor: meta.border }}>
                  <div>
                    <h3 style={{ color: meta.color }}>{meta.label}</h3>
                    <p>{meta.subtitle}</p>
                  </div>
                  <span className="bg-ai-count" style={{ background: meta.color }}>
                    {primary.length}件
                  </span>
                </header>

                <div className="bg-ai-card-body">
                  {primary.length === 0 ? (
                    <p className="bg-empty-note">
                      {filter === 'all' && (ownerId === 'dots' || ownerId === 'muse') &&
                        !summary.sources.some(s => s.source === ownerId || s.source.startsWith(ownerId + ':'))
                        ? `${meta.label}の実行データは未取得です。担当なしを意味しません。`
                        : '該当するタスクはありません。'}
                    </p>
                  ) : (
                    <div className="bg-task-stack">
                      {primary.map((row) => <TaskItemCard key={row.id} row={row} />)}
                    </div>
                  )}

                  {standby.length > 0 && (
                    <details className="bg-standby-box">
                      <summary>停止中の予備タスク（CodexTakeover） {standby.length}件を表示</summary>
                      <div className="bg-task-stack">
                        {standby.map((row) => <TaskItemCard key={row.id} row={row} />)}
                      </div>
                    </details>
                  )}
                </div>
              </section>
            );
          })}
        </div>
      )}

      {/* 4B. 1行1タスク スマホ対応テーブル表示 */}
      {view === 'table' && (
        <section className="bg-table-panel" aria-label="全タスク一覧表">
          {summary.counts.standby > 0 && (
            <label className="bg-standby-check">
              <input type="checkbox" checked={showStandby} onChange={(e) => setShowStandby(e.target.checked)} />
              停止中の予備タスク（{summary.counts.standby}件）も表に含める
            </label>
          )}
          <table className="bg-responsive-table">
            <thead>
              <tr>
                <th>タスク名</th>
                <th>担当</th>
                <th>実行時刻（日本時間）</th>
                <th>状態</th>
                <th>前回の実行日時と成否</th>
                <th>次回実行</th>
                <th>フォロー担当</th>
              </tr>
            </thead>
            <tbody>
              {visibleTableRows.map((row) => {
                const owner = OWNER_META[row.owner];
                return (
                  <tr key={row.id} className={`st-${row.status}${row.needsAttention ? ' is-alert' : ''}`}>
                    <td data-label="タスク名">
                      <strong>{row.name}</strong>
                      {row.winTaskName && row.winTaskName !== row.name && <small>{row.winTaskName}</small>}
                    </td>
                    <td data-label="担当">
                      <span className="bg-owner-chip" style={{ background: owner.softBg, color: owner.color, borderColor: owner.border }}>
                        {owner.label}
                      </span>
                    </td>
                    <td data-label="実行時刻">{row.scheduleJst}</td>
                    <td data-label="状態">
                      <StatusBadge status={row.status} label={row.coverage?.label} />
                      <small>{row.statusDetail}</small>
                    </td>
                    <td data-label="前回" className={`res-${row.lastRunOk}`}>{row.lastRunText}</td>
                    <td data-label="次回">{row.nextRunText}</td>
                    <td data-label="フォロー担当" className={row.followupOwner && /再実行|代行|通知|スキップ|Muse|Codex|Gemini|HOLD/i.test(row.followupOwner) ? 'fu-active' : ''}>
                      {row.followupOwner || '—'}
                    </td>
                  </tr>
                );
              })}
              {visibleTableRows.length === 0 && (
                <tr>
                  <td colSpan={7} className="bg-empty-cell">条件に一致するタスクはありません。</td>
                </tr>
              )}
            </tbody>
          </table>
        </section>
      )}

      {/* 5. AI同士の連絡ボード（最新ログ） */}
      {(() => {
        const boardEvents = (data?.events ?? []).filter((ev) => ev.topic === 'ai-board').slice(0, 12);
        return (
          <section className="bg-board-panel" aria-label="AI同士の連絡ボード">
            <header className="bg-board-head">
              <h3>AIの実行ログ</h3><a className="th-btn" href="#discuss">テーマ別の会話を開く →</a>
              <span className="bg-board-sub">書式：[AI名] ジョブ名｜状態｜1行メモ（予備：Slack #ai-agents）</span>
            </header>
            {boardEvents.length === 0 ? (
              <p className="bg-empty-note">まだAI連絡ボードの投稿はありません（ジョブの開始・成功・失敗・フォロー依頼が1行ずつ記録されます）。</p>
            ) : (
              <ul className="bg-board-list">
                {boardEvents.map((ev, i) => (
                  <li key={`${ev.at}-${i}`} className={`bg-board-item kind-${ev.kind}`}>
                    <time>{fmtJst(ev.at, true)}</time>
                    <span>{ev.message}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        );
      })()}

      {/* 6. データ取得元フッター */}
      <footer className="bg-sources-foot">
        <p>
          データ取得元：
          {summary.sources.length > 0
            ? summary.sources.map((s) => `${s.label}（${fmtJst(s.observedAt, true)}・${s.count}件）`).join(' ／ ')
            : 'データ未到着（PC同期タスク TCC-BgTasks-Push または claude_jobs_sync の到着待ち）'}
        </p>
      </footer>
    </div>
  );
}
