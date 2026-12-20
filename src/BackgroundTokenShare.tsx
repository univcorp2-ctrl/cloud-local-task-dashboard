import { useEffect, useState } from 'react';
import { fmtJst } from './controlState';
import { OWNER_META } from './backgroundTasks';

type Group = 'dots' | 'claude' | 'muse' | 'antigravity' | 'codex' | 'unattributed';
const order: Group[] = ['dots', 'claude', 'muse', 'antigravity', 'codex', 'unattributed'];
const meta = { ...OWNER_META, muse: { label: 'Muse', color: '#0e7490' }, unattributed: { label: '帰属未特定', color: '#475569' } };
type MeasuredTask = { id: string; name: string; group: Group; count: number };
type Report = { at: string; total: number; amounts: Partial<Record<Group, number>>; tasks: MeasuredTask[] };
const count = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
function executorGroup(v: unknown): Group {
  if (typeof v !== 'string') return 'unattributed';
  const key = v.trim().toLowerCase();
  if (key === 'claude code') return 'claude';
  const match = /^(dots?|claude(?: code)?|muse|antigravity|codex)(?: cli)?$/.exec(key)?.[1];
  if (match === 'dot') return 'dots';
  if (match === 'claude code') return 'claude';
  return match ? match as Group : 'unattributed';
}

export function parseBackgroundTokenShare(raw: unknown): Report | null {
  if (!raw || typeof raw !== 'object') return null;
  const x = raw as { generatedAt?: string; total30d?: number; period?: string; tasks?: unknown[] };
  if (typeof x.generatedAt !== 'string' || !Number.isFinite(Date.parse(x.generatedAt)) || x.period !== '30d' ||
      !count(x.total30d) || x.total30d === 0 || !Array.isArray(x.tasks)) return null;
  const amounts: Report['amounts'] = {};
  const ids = new Set<string>();
  const tasks: MeasuredTask[] = [];
  let measured = 0;
  for (const item of x.tasks) {
    if (!item || typeof item !== 'object') return null;
    const t = item as { id?: string; name?: unknown; executor?: unknown; tokens?: Record<string, unknown> };
    const n = t.tokens?.['30d'];
    if (!count(n)) continue;
    if (typeof t.id !== 'string' || !t.id || ids.has(t.id)) return null;
    ids.add(t.id);
    const group = executorGroup(t.executor);
    amounts[group] = (amounts[group] ?? 0) + n;
    if (n > 0) tasks.push({ id: t.id, name: typeof t.name === 'string' && t.name.trim() ? t.name.trim() : t.id, group, count: n });
    measured += n;
    if (measured > x.total30d) return null;
  }
  const gap = x.total30d - measured;
  if (gap) amounts.unattributed = (amounts.unattributed ?? 0) + gap;
  return { at: x.generatedAt, total: x.total30d, amounts, tasks: tasks.sort((a,b) => b.count - a.count) };
}

export default function BackgroundTokenShare() {
  const [state, setState] = useState<{ report: Report | null; loading: boolean; now: number }>({ report: null, loading: true, now: Date.now() });
  useEffect(() => {
    let live = true;
    let current: AbortController | undefined;
    const load = async () => {
      current?.abort();
      const request = new AbortController();
      current = request;
      let report: Report | null = null;
      try {
        const res = await fetch('/api/token-usage', { cache: 'no-store', signal: request.signal });
        if (res.ok) report = parseBackgroundTokenShare(await res.json());
      } catch { /* Indicate unavailable; never retain stale results as current. */ }
      if (live && !request.signal.aborted) setState({ report, loading: false, now: Date.now() });
    };
    void load();
    const poll = window.setInterval(() => void load(), 120_000);
    return () => { live = false; current?.abort(); window.clearInterval(poll); };
  }, []);
  const { report, loading, now } = state;
  const old = report !== null && now - Date.parse(report.at) > 3 * 86400000;
  const future = report !== null && Date.parse(report.at) > now + 300000;
  const visualization = report && <div className="bg-token-data">
    <p>{fmtJst(report.at, true)}時点 · 30日間の観測合計 {report.total.toLocaleString('ja-JP')}トークン</p>
    <ul>{order.filter(id => id !== 'unattributed' || report.amounts[id] !== undefined).map(id => {
      const n = report.amounts[id];
      const share = n === undefined ? null : n / report.total * 100;
      const label = share === null ? '未計測' : share > 0 && share < 0.1 ? '0.1%未満' : Number(share.toFixed(1)) + '%';
      return <li key={id}>
        <div className="bg-token-label"><span style={{ color: meta[id].color }}>{meta[id].label}</span><strong>{label}</strong></div>
        {share !== null && <div className="bg-token-track" aria-hidden="true"><span style={{ width: share + '%', background: meta[id].color }} /></div>}
      </li>;
    })}</ul>
    {report.tasks.length > 0 && <details className="bg-token-history bg-token-tasks"><summary>計測できたタスク別の内訳（{report.tasks.length}件）</summary>
      <p>担当は計測時の実行元です。現在の状態は「担当AIで探す」から確認できます。</p>
      <ul>{report.tasks.map(t => <li key={t.id}>
        <div className="bg-token-label"><span title={t.name}>{t.name}</span><strong>{t.count / report.total * 100 < .1 ? '0.1%未満' : Number((t.count / report.total * 100).toFixed(1)) + '%'}</strong></div>
        <small style={{ color: meta[t.group].color }}>{meta[t.group].label} · {t.count.toLocaleString('ja-JP')} トークン</small>
        <div className="bg-token-track" aria-hidden="true"><span style={{ width: t.count / report.total * 100 + '%', background: meta[t.group].color }} /></div>
      </li>)}</ul>
    </details>}
  </div>;
  return <section className="bg-token-panel" aria-label="AI別トークン使用比率">
    <h2>AI別トークン使用比率</h2>
    <p>連携済み自動化の計測合計に占める割合です。契約の利用枠や未連携分は含みません。</p>
    {loading ? <p role="status">計測データを取得中</p> : !report || future ? <p>比較に使える計測データは未取得です。</p>
      : old ? <details className="bg-token-history"><summary>最新値は未取得 · 過去の参考値を開く</summary>{visualization}</details>
      : visualization}
  </section>;
}
