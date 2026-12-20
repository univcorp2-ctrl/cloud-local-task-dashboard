import { fmtJst, type ControlSnapshot, type JobItem, type JobsRecord } from './controlState';

export type OwnerAi = 'claude' | 'antigravity' | 'codex' | 'dots' | 'muse' | 'retired';
export type BgStatus = 'failed' | 'stopped' | 'handoff' | 'running' | 'covered' | 'expired';

export interface OwnerMeta {
  id: OwnerAi;
  label: string;
  subtitle: string;
  color: string;
  softBg: string;
  border: string;
}

export const OWNER_ORDER: OwnerAi[] = ['dots', 'claude', 'muse', 'antigravity', 'codex', 'retired'];

export const OWNER_META: Record<OwnerAi, OwnerMeta> = {
  claude: {
    id: 'claude',
    label: 'Claude',
    subtitle: 'クラウド定期タスク',
    color: '#b45309',
    softBg: '#fffbeb',
    border: '#f59e0b',
  },
  antigravity: {
    id: 'antigravity',
    label: 'Antigravity',
    subtitle: 'PC（Windows タスクスケジューラ AGY-*）',
    color: '#1d4ed8',
    softBg: '#eff6ff',
    border: '#3b82f6',
  },
  codex: {
    id: 'codex',
    label: 'Codex',
    subtitle: 'PC（Windows タスクスケジューラ Codex*）',
    color: '#047857',
    softBg: '#ecfdf5',
    border: '#10b981',
  },
  dots: {
    id: 'dots',
    label: 'Dots',
    subtitle: 'Dots 担当・引き継ぎ分',
    color: '#6d28d9',
    softBg: '#f5f3ff',
    border: '#8b5cf6',
  },
  muse: { id: 'muse', label: 'Muse', subtitle: 'Museの自動化', color: '#0e7490', softBg: '#ecfeff', border: '#06b6d4' },
  retired: {
    id: 'retired',
    label: '廃止',
    subtitle: '停止済み・廃止予定',
    color: '#475569',
    softBg: '#f8fafc',
    border: '#94a3b8',
  },
};

export const STATUS_LABEL: Record<BgStatus, string> = {
  failed: '失敗',
  stopped: '停止中',
  handoff: '引き継ぎ待ち',
  running: '稼働中',
  covered: 'Dotsで定期確認',
  expired: '旧タスク期限終了',
};

export interface BackgroundTaskRow {
  id: string;
  name: string;
  owner: OwnerAi;
  ownerNote: string | null;
  previousOwner?: 'claude' | 'muse';
  legacyStatus?: string;
  legacySchedule?: string;
  coverage?: { label: string; schedule: string; scope: string };
  scheduleJst: string;
  status: BgStatus;
  statusDetail: string;
  lastRunText: string;
  lastRunOk: 'ok' | 'ng' | 'none';
  nextRunText: string;
  needsAttention: boolean;
  isStandby: boolean;
  winTaskName: string | null;
  followupOwner: string | null;
  note: string | null;
}

export interface BackgroundSummary {
  rows: BackgroundTaskRow[];
  attentionRows: BackgroundTaskRow[];
  byOwner: Record<OwnerAi, BackgroundTaskRow[]>;
  counts: {
    total: number;
    running: number;
    handoff: number;
    failed: number;
    stopped: number;
    standby: number;
    covered: number;
  };
  sources: Array<{ source: string; label: string; observedAt: string; count: number }>;
}

const norm = (s: string) => s.normalize('NFKC').toLowerCase().replace(/[\s　【】（）()・／/・\-_:：]/g, '');

function parsePipeNote(note: string | null | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!note) return out;
  for (const part of note.split('｜')) {
    const eq = part.indexOf('=');
    if (eq > 0) {
      out[part.slice(0, eq).trim()] = part.slice(eq + 1).trim();
    }
  }
  return out;
}

function ownerFromLedger(item: JobItem): OwnerAi {
  const cat = (item.category || '').trim();
  if (cat === '廃止' || item.note?.includes('廃止')) return 'retired';
  if (cat === 'Dots' || item.platform === 'dots') return 'dots';
  if (cat === 'Muse' || item.platform === 'muse') return 'muse';
  if (cat === 'Codex' || item.platform === 'codex') return 'codex';
  if (cat === 'Antigravity' || item.platform === 'antigravity') return 'antigravity';
  return 'claude';
}

function formatWinLastRun(j: JobItem): { text: string; ok: 'ok' | 'ng' | 'none' } {
  if (!j.lastRunAt) return { text: '未実行', ok: 'none' };
  const when = fmtJst(j.lastRunAt, true);
  const kv = parsePipeNote(j.note);
  const res = kv.res !== undefined ? Number(kv.res) : null;
  if (j.status === 'running') return { text: `${when} 実行中`, ok: 'ok' };
  if (j.status === 'failed' || (res !== null && res !== 0 && res !== 267009 && res !== 267011)) {
    const code = res !== null ? `コード${res}` : '失敗';
    return { text: `${when} 失敗（${code}）`, ok: 'ng' };
  }
  return { text: `${when} 成功`, ok: 'ok' };
}

function formatClaudeLastRun(j: JobItem): { text: string; ok: 'ok' | 'ng' | 'none' } {
  if (!j.lastRunAt) return { text: '未実行', ok: 'none' };
  const when = fmtJst(j.lastRunAt, true);
  if (j.status === 'running') return { text: `${when} 実行中`, ok: 'ok' };
  if (j.status === 'failed') return { text: `${when} 失敗`, ok: 'ng' };
  if (j.status === 'success') return { text: `${when} 成功`, ok: 'ok' };
  if (j.status === 'paused') return { text: `${when} 停止前実行`, ok: 'none' };
  return { text: `${when} 実行済み`, ok: 'ok' };
}

function cleanSchedule(s: string | null | undefined): string {
  const v = (s || '').trim();
  if (!v) return '—';
  // Convert compact cron-label forms like "7/12/17時47分" into clearer Japanese wording
  const multi = v.match(/^(\d+(?:\/\d+)+)時(\d{2})分(.*)$/);
  if (multi) {
    const times = multi[1].split('/').map((h) => `${h.padStart(2, '0')}:${multi[2]}`).join('・');
    return `毎日 ${times}${multi[3]}`;
  }
  return v.replace(/^毎日(\d{2}:\d{2})/, '毎日 $1');
}

function findClaudeMatch(
  claudeItems: JobItem[],
  consumedClaude: Set<string>,
  trigId: string | undefined,
  nameHint: string,
): JobItem | undefined {
  if (trigId) {
    const exact = claudeItems.find((c) => c.id === trigId && !consumedClaude.has(c.id));
    if (exact) return exact;
  }
  const key = norm(nameHint.replace(/（[^）]*）/g, ''));
  if (!key || key.length < 3) return undefined;
  return claudeItems.find((c) => {
    if (consumedClaude.has(c.id)) return false;
    const cn = norm(c.name);
    return cn.includes(key) || key.includes(cn);
  });
}

const RETIRED_WIN_HINTS: Record<string, string> = {
  'Upwork受注フォロー': 'AGY-upwork-follow',
};

// Explicitly verified replacement schedules, not inferred from the old task state.
// This roster records the scheduled scope; it does not certify the last execution.
const COVERAGE_CHECKED_JST = '2026/12/20';
function verifiedCoverage(name: string): BackgroundTaskRow['coverage'] {
  const key = name.normalize('NFKC').replace(/\s/g, '').replace(/^【裏方】/, '');
  if (/^物件深掘り調査(?:\(|$)/.test(key)) return {
    label:'Dotsで定期確認', schedule:'毎日 08:10 JST', scope:'既存上位候補の根拠・採算・融資・出口の差分を確認。並行中の案件は二重実行しません。',
  };
  if (/^DB統合の週次点検(?:\(|$)/.test(key)) return {
    label:'Dotsで週次点検', schedule:'月曜 08:10 JST', scope:'マスタータスクDBの不整合を読み取り点検。自動変更・削除は対象外。',
  };
  if (/^物件資料のDrive自動保存(?:\(|$)/.test(key)) return {
    label:'Dotsで資料確認・保存', schedule:'10:50／15:50／20:50 JST', scope:'既存巡回で対象物件の資料を照合し、対象原本だけ保存。新規の資料請求は対象外。',
  };
  if (/^幸手・土屋様の返信ウォッチ(?:\(|$)/.test(key)) return {
    label:'Dotsで返信監視', schedule:'3時間ごとの :20 JST', scope:'対象物件の床面積・建築確認の返信だけを読み取り。再照会はしません。',
  };
  if (/^買付4件\([^)]*みずほ台[^)]*行田[^)]*青梅[^)]*上溝[^)]*\)の返信ウォッチ(?:\(|$)/.test(key)) return {
    label:'Dotsで返信監視', schedule:'対象1件は11:30／16:30 JST。他の2件は各既存枠。', scope:'上溝は交渉終了で監視対象外。みずほ台の値下げ等は読み取り、行田・青梅は既存の個別監視を継続。',
  };
  return undefined;
}

const STATUS_RANK: Record<BgStatus, number> = {
  failed: 0,
  stopped: 1,
  handoff: 2,
  running: 3,
  covered: 4,
  expired: 5,
};

export function buildBackgroundSummary(data: ControlSnapshot | null): BackgroundSummary {
  const jobRecords: JobsRecord[] = data?.jobs ?? [];
  const claudeRec = jobRecords.find((r) => r.source === 'claude-cloud');
  const pcRec = jobRecords.find((r) => r.source === 'pc-bg-tasks');
  const ledgerRec = jobRecords.find((r) => r.source === 'handoff-ledger');
  const cloudRecs = jobRecords.filter((r) => /^(dots|muse)(:|$)/.test(r.source));

  const claudeItems = claudeRec?.items ?? [];
  const pcItems = pcRec?.items ?? [];
  const ledgerItems = ledgerRec?.items ?? [];

  const pcById = new Map<string, JobItem>(pcItems.map((p) => [p.id, p]));
  const consumedPc = new Set<string>();
  const consumedClaude = new Set<string>();
  const rows: BackgroundTaskRow[] = [];

  // 1. Reconcile HANDOFF_LEDGER rows with live PC tasks and Claude triggers
  for (const l of ledgerItems) {
    // These were sheet headers or Codex infrastructure, not transferred business jobs.
    if (l.name.startsWith('Claudeに残すもの') || /^(Windowsタスク名|Codex Bridge Local|Codex-Queue-Runner)$/.test(l.name.trim())) continue;
    const kv = parsePipeNote(l.note);
    const owner = ownerFromLedger(l);
    const toRaw = kv.to || '';
    const cstate = kv.cstate || '';
    const check = kv.check || '';
    const trigId = kv.trig || '';
    const winKey = (kv.win && kv.win !== 'なし' && kv.win !== '—' ? kv.win : RETIRED_WIN_HINTS[l.name]) || '';

    const pcTask = winKey ? pcById.get(winKey) : undefined;
    const pcKv = parsePipeNote(pcTask?.note);
    const followupOwnerRaw = (kv.fu || pcKv.fu || '').trim();
    const followupOwner = followupOwnerRaw && followupOwnerRaw !== '—' ? followupOwnerRaw : null;
    const resolvedTrig = trigId || pcKv.trig || '';
    const claudeTask = findClaudeMatch(claudeItems, consumedClaude, resolvedTrig, l.name);
    if (pcTask) consumedPc.add(pcTask.id);
    if (claudeTask) consumedClaude.add(claudeTask.id);

    const ownerNote = toRaw && toRaw !== OWNER_META[owner].label ? toRaw : null;
    const scheduleJst = cleanSchedule(pcTask?.scheduleLabel || l.scheduleLabel || claudeTask?.scheduleLabel);

    let status: BgStatus = 'running';
    let statusDetail = '稼働中';
    let needsAttention = false;

    if (owner === 'retired') {
      status = 'stopped';
      if (claudeTask?.enabled) {
        statusDetail = cstate.includes('承認待ち') ? '廃止予定（Hiro承認待ち・Claude稼働中）' : '廃止予定（Claude側まだ有効）';
      } else {
        statusDetail = cstate.includes('承認待ち') ? '廃止（Hiro承認待ち）' : '廃止・停止済み';
      }
      needsAttention = false;
    } else if (pcTask) {
      if (pcTask.status === 'failed') {
        status = 'failed';
        statusDetail = '直近の実行で失敗';
        needsAttention = true;
      } else if (pcTask.enabled) {
        status = 'running';
        statusDetail = check === '未確認' ? '稼働中（引き継ぎ確認待ち）' : '稼働中';
      } else if (claudeTask?.enabled) {
        status = 'handoff';
        statusDetail = '引き継ぎ待ち（PC停止中／Claude稼働中）';
      } else if (claudeTask && !claudeTask.enabled) {
        status = 'stopped';
        statusDetail = '停止中（PC・Claudeとも停止）';
        needsAttention = true;
      } else if (cstate.includes('稼働中')) {
        status = 'handoff';
        statusDetail = '引き継ぎ待ち（PC停止中／台帳上Claude稼働中）';
      } else {
        status = 'stopped';
        statusDetail = '停止中（Windowsタスク無効）';
        needsAttention = true;
      }
    } else if (claudeTask) {
      if (claudeTask.status === 'failed') {
        status = 'failed';
        statusDetail = '直近の実行で失敗';
        needsAttention = true;
      } else if (claudeTask.enabled) {
        status = owner === 'claude' ? 'running' : 'handoff';
        statusDetail = owner === 'claude' ? '稼働中' : '引き継ぎ待ち（Claude稼働中）';
      } else {
        status = 'stopped';
        statusDetail = '停止中';
        needsAttention = true;
      }
    } else {
      status = cstate.includes('稼働中') ? 'handoff' : 'stopped';
      statusDetail = cstate || '状態未取得';
      needsAttention = status === 'stopped';
    }

    let lastRunText = '未実行';
    let lastRunOk: 'ok' | 'ng' | 'none' = 'none';
    if (pcTask?.lastRunAt) {
      const r = formatWinLastRun(pcTask);
      lastRunText = r.text;
      lastRunOk = r.ok;
    } else if (claudeTask?.lastRunAt) {
      const r = formatClaudeLastRun(claudeTask);
      lastRunText = pcTask ? `PC未実行（Claude ${r.text}）` : r.text;
      lastRunOk = r.ok;
    }

    let nextRunText = '—';
    if (pcTask?.enabled && pcTask.nextRunAt) {
      nextRunText = fmtJst(pcTask.nextRunAt, true);
    } else if (claudeTask?.enabled && claudeTask.nextRunAt) {
      nextRunText = `${fmtJst(claudeTask.nextRunAt, true)}（Claude）`;
    }

    rows.push({
      id: `bg:${pcTask?.id || claudeTask?.id || l.id}`,
      name: l.name,
      owner,
      ownerNote,
      scheduleJst,
      status,
      statusDetail,
      lastRunText,
      lastRunOk,
      nextRunText,
      needsAttention,
      isStandby: false,
      winTaskName: pcTask?.id ?? (winKey || null),
      followupOwner,
      note: claudeTask?.note || null,
    });
  }

  // 2. Remaining Claude cloud scheduled tasks
  for (const c of claudeItems) {
    if (consumedClaude.has(c.id) || /^(Windowsタスク名|Codex Bridge Local|Codex-Queue-Runner)$/.test(c.name.trim())) continue;
    const isFailed = c.status === 'failed';
    const isStopped = !c.enabled && c.status !== 'running';
    const status: BgStatus = isFailed ? 'failed' : isStopped ? 'stopped' : 'running';
    const last = formatClaudeLastRun(c);
    rows.push({
      id: `bg:claude:${c.id}`,
      name: c.name,
      owner: 'claude',
      ownerNote: null,
      scheduleJst: cleanSchedule(c.scheduleLabel || c.schedule),
      status,
      statusDetail: isFailed ? '直近の実行で失敗' : isStopped ? '停止中（Claude無効）' : '稼働中',
      lastRunText: last.text,
      lastRunOk: last.ok,
      nextRunText: c.enabled && c.nextRunAt ? fmtJst(c.nextRunAt, true) : '—',
      needsAttention: isFailed || isStopped,
      isStandby: false,
      winTaskName: null,
      followupOwner: null,
      note: c.note,
    });
  }

  // 3. Remaining PC tasks (Codex* and any unmapped AGY-*)
  for (const p of pcItems) {
    if (consumedPc.has(p.id)) continue;
    const owner: OwnerAi = p.platform === 'antigravity' ? 'antigravity' : p.platform === 'muse' ? 'muse' : 'codex';
    const isStandby = p.category === 'codex-standby' || (p.id.startsWith('CodexTakeover-') && !p.enabled);
    const isFailed = p.status === 'failed';
    const isStopped = !p.enabled && p.status !== 'running';
    const status: BgStatus = isFailed ? 'failed' : isStopped ? 'stopped' : 'running';
    const last = formatWinLastRun(p);
    const pKv = parsePipeNote(p.note);
    const pFu = (pKv.fu || '').trim();
    rows.push({
      id: `bg:pc:${p.id}`,
      name: p.name,
      owner,
      ownerNote: isStandby ? '予備（停止中）' : null,
      scheduleJst: cleanSchedule(p.scheduleLabel || p.schedule),
      status,
      statusDetail: isFailed ? '直近の実行で失敗' : isStandby ? '予備・停止中' : isStopped ? '停止中（Windows無効）' : '稼働中',
      lastRunText: last.text,
      lastRunOk: last.ok,
      nextRunText: p.enabled && p.nextRunAt ? fmtJst(p.nextRunAt, true) : '—',
      needsAttention: isFailed || (isStopped && !isStandby),
      isStandby,
      winTaskName: p.id,
      followupOwner: pFu || null,
      note: null,
    });
  }

  // 4. Dots live sources (if connected)
  for (const dr of cloudRecs) {
    const owner = dr.source.startsWith('muse') ? 'muse' : 'dots';
    for (const d of dr.items) {
      const isFailed = d.status === 'failed';
      const isStopped = !d.enabled && d.status !== 'running';
      const status: BgStatus = isFailed ? 'failed' : isStopped ? 'stopped' : 'running';
      const last = formatClaudeLastRun(d);
      if (dr.source === 'muse' && d.id === 'freee-tax-reduction-hourly') {
        // A cutover receipt is distinct from the collector's snapshot.
        const stoppedAt = '2026-12-20T04:07:00Z';
        const reportedStop = '12/20 13:07 JSTに停止（Muse報告）';
        const observedAt = Date.parse(dr.observedAt);
        const isNewSnapshot = Number.isFinite(observedAt) && observedAt >= Date.parse(stoppedAt);
        const conflicts = isNewSnapshot && (d.enabled || d.status === 'running');
        const legacyStatus = conflicts
          ? 'Muse停止報告後の取得で稼働を表示・要照合'
          : isNewSnapshot ? '停止を最新の取得で確認' : reportedStop + '・取得データは停止前';
        const coverage = {
          label: 'Dotsへ移管済み',
          schedule: '毎正時：4工程／30分ごと：読み取り（JST）',
          scope: '読み取り監査と、作業指示・回答回収・台帳記録・修正案。帳簿修正・申告・納付は対象外。',
        };
        rows.push({
          id: 'bg:dots:airly-readonly-review', name: 'Airly/freeeの決算監査', owner: 'dots', ownerNote: null,
          scheduleJst: coverage.schedule, status: 'covered',
          statusDetail: conflicts
            ? 'Dots担当。旧Muse側の稼働表示が停止報告と相違しています。'
            : 'Dots担当。13:00 JSTの定期初回で4工程を確認済み。',
          lastRunText: '12/20 13:00 JST 初回確認済み', lastRunOk: 'ok',
          nextRunText: coverage.schedule, needsAttention: conflicts, isStandby: false,
          winTaskName: null, followupOwner: 'Dots', note: null,
          previousOwner: 'muse', legacyStatus, legacySchedule: cleanSchedule(d.scheduleLabel || d.schedule), coverage,
        });
        rows.push({
          id: `bg:${dr.source}:${d.id}`, name: d.name,
          owner: conflicts ? 'muse' : 'retired', ownerNote: null,
          scheduleJst: cleanSchedule(d.scheduleLabel || d.schedule),
          status: conflicts ? status : 'stopped',
          statusDetail: legacyStatus, lastRunText: last.text, lastRunOk: last.ok,
          nextRunText: conflicts && d.nextRunAt ? fmtJst(d.nextRunAt, true) : '—',
          needsAttention: conflicts, isStandby: false, winTaskName: null, followupOwner: 'Dots', note: d.note,
        });
        continue;
      }
      rows.push({
        id: `bg:${dr.source}:${d.id}`,
        name: d.name,
        owner,
        ownerNote: null,
        scheduleJst: cleanSchedule(d.scheduleLabel || d.schedule),
        status,
        statusDetail: isFailed ? '直近の実行で失敗' : isStopped ? '停止中' : '稼働中',
        lastRunText: last.text,
        lastRunOk: last.ok,
        nextRunText: d.enabled && d.nextRunAt ? fmtJst(d.nextRunAt, true) : '—',
        needsAttention: isFailed || isStopped,
        isStandby: false,
        winTaskName: null,
        followupOwner: null,
        note: d.note,
      });
    }
  }

  const sortRows = (list: BackgroundTaskRow[]) =>
    [...list].sort((a, b) =>
      Number(a.isStandby) - Number(b.isStandby)
      || STATUS_RANK[a.status] - STATUS_RANK[b.status]
      || a.name.localeCompare(b.name, 'ja'),
    );

  // Business ownership and the runner's last observation are separate.
  // A reassignment is not proof that the old scheduler stopped or that Dots executed.
  const sortedAll = sortRows(rows.map(row => {
    if (row.owner !== 'claude') return row;
    const coverage = verifiedCoverage(row.name);
    const expired = /格安M&A候補ハンター.*12\/15まで/.test(row.name.normalize('NFKC'));
    return {
      ...row,
      owner: 'dots' as const,
      previousOwner: 'claude' as const,
      status: expired ? 'expired' as const : coverage ? 'covered' as const : 'handoff' as const,
      statusDetail: expired ? '旧Claude枠は12/15で期限終了。Dotsの公開情報調査を別枠で試行（平日14:00 JST、12/21開始、1/8まで）。'
        : coverage ? '既存のDots巡回を確認済み（' + COVERAGE_CHECKED_JST + '）。個別の実行中・成功を示すものではありません。'
        : 'Dotsの実行枠は未確認。旧Claudeの記録は詳細に表示します。',
      legacyStatus: row.statusDetail,
      legacySchedule: row.scheduleJst,
      coverage,
      lastRunText: row.lastRunOk === 'none' && row.lastRunText === '未実行' ? row.lastRunText : '旧実行：' + row.lastRunText,
      scheduleJst: coverage?.schedule || '—',
      nextRunText: expired ? '—' : coverage?.schedule || 'Dotsの個別実行は台帳で確認',
      needsAttention: false,
      ownerNote: null,
      followupOwner: 'Dots',
    };
  }));
  const byOwner: Record<OwnerAi, BackgroundTaskRow[]> = {
    claude: [],
    antigravity: [],
    codex: [],
    dots: [],
    muse: [],
    retired: [],
  };
  for (const row of sortedAll) byOwner[row.owner].push(row);

  const primaryRows = sortedAll.filter((r) => !r.isStandby);
  const attentionRows = sortedAll.filter((r) => r.needsAttention);

  const relevantSources = [claudeRec, pcRec, ledgerRec, ...cloudRecs]
    .filter((r): r is JobsRecord => Boolean(r))
    .map((r) => ({ source: r.source, label: r.label, observedAt: r.observedAt, count: r.items.length }));

  return {
    rows: sortedAll,
    attentionRows,
    byOwner,
    counts: {
      total: primaryRows.length,
      running: primaryRows.filter((r) => r.status === 'running').length,
      handoff: primaryRows.filter((r) => r.status === 'handoff').length,
      failed: primaryRows.filter((r) => r.status === 'failed').length,
      stopped: primaryRows.filter((r) => r.status === 'stopped' && r.owner !== 'retired').length,
      standby: sortedAll.filter((r) => r.isStandby).length,
      covered: primaryRows.filter((r) => r.status === 'covered').length,
    },
    sources: relevantSources,
  };
}
