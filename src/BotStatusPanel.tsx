import type { AgentBeat } from './controlState';
import './bot-status.css';

export type BotStatusObservation = {
  id: 'dot' | 'ollama' | 'claude-duet' | 'grok' | 'muse';
  authStatus: 'ok' | 'unknown';
  authCheckedAt: string | null;
  lastSlackPostAt: string | null;
  evidence: string;
};
export type BotStatusSnapshot = { checkedAt: string; bots: BotStatusObservation[] };
type OllamaHealth = { status?: string; updatedAt?: string | null } | null;
type BotId = BotStatusObservation['id'];
const JP = {
  section: 'BOT\u7a3c\u50cd\u72b6\u614b',
  refresh: '\u72b6\u614bAPI\u306f60\u79d2、heartbeat\u306f120\u79d2以内\u66f4\u65b0',
  explanation: '\u300c\u672a\u5831\u544a\u300d\u306f\u505c\u6b62\u3092\u610f\u5473\u3057\u307e\u305b\u3093\u3002\u5b9f\u6e2cheartbeat\u304c\u306a\u3044BOT\u306f\u7a3c\u50cd\u4e2d\u3068\u63a8\u5b9a\u305b\u305a\u3001Slack\u8a8d\u8a3c\u30fb\u6700\u7d42\u6295\u7a3f\u3068\u5206\u3051\u3066\u8868\u793a\u3057\u307e\u3059\u3002',
  running: '\u7a3c\u50cd\u4e2d', ok: '\u6b63\u5e38', error: '\u30a8\u30e9\u30fc', stale: '\u66f4\u65b0\u9045\u5ef6', unknown: '\u672a\u78ba\u8a8d',
  idle: '\u5f85\u6a5f\u4e2d', blocked: '\u8981\u5bfe\u5fdc', offline: '\u505c\u6b62', unreported: '\u672a\u5831\u544a',
  auth: 'Slack\u8a8d\u8a3c', authOk: '\u8a8d\u8a3cOK', authStale: '\u524d\u56deOK\u30fb\u518d\u78ba\u8a8d\u8981', unverified: '\u672a\u691c\u8a3c',
  lastPost: '\u6700\u7d42\u6295\u7a3f', observation: '\u72b6\u614b\u89b3\u6e2c', notFetched: '\u672a\u53d6\u5f97', checkedAt: '\u8a8d\u8a3c\u78ba\u8a8d\u6642\u523b',
  publicOnly: '\u516c\u958b\u60c5\u5831\u306f\u7a3c\u50cd\u72b6\u614b\u30fb\u8a8d\u8a3c\u7d50\u679c\u30fb\u6642\u523b\u306e\u307f',
};
const BOT_ROWS: Array<{ id: BotId; label: string; aliases: string[] }> = [
  { id: 'dot', label: 'DOT', aliases: ['dot', 'dots', 'bukken511-dot'] },
  { id: 'ollama', label: 'Ollama', aliases: ['ollama'] },
  { id: 'claude-duet', label: 'Claude Duet', aliases: ['claude-duet'] },
  { id: 'grok', label: 'Grok', aliases: ['grok'] },
  { id: 'muse', label: 'Muse', aliases: ['muse'] },
];
const timeFormat = new Intl.DateTimeFormat('ja-JP', { timeZone: 'Asia/Tokyo', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const formatTime = (value: string | null | undefined) => {
  const time = value ? Date.parse(value) : NaN;
  return Number.isFinite(time) ? timeFormat.format(time) + ' JST' : JP.notFetched;
};
function ageMinutes(value: string | null | undefined, now: number): number | null {
  const time = value ? Date.parse(value) : NaN;
  return Number.isFinite(time) ? Math.max(0, Math.round((now - time) / 60_000)) : null;
}
function runtimeStatus(id: BotId, agents: AgentBeat[], ollama: OllamaHealth, now: number): { label: string; tone: string; observedAt: string | null } {
  if (id === 'ollama') {
    const age = ageMinutes(ollama?.updatedAt, now);
    if (age === null || age > 35 || !ollama?.status) return { label: age !== null && age > 35 ? JP.stale : JP.unknown, tone: 'unknown', observedAt: ollama?.updatedAt ?? null };
    if (ollama.status === 'running') return { label: JP.running, tone: 'running', observedAt: ollama.updatedAt ?? null };
    if (ollama.status === 'ok') return { label: JP.ok, tone: 'running', observedAt: ollama.updatedAt ?? null };
    if (ollama.status === 'error') return { label: JP.error, tone: 'blocked', observedAt: ollama.updatedAt ?? null };
    return { label: JP.stale, tone: 'unknown', observedAt: ollama.updatedAt ?? null };
  }
  const aliases = BOT_ROWS.find((row) => row.id === id)?.aliases ?? [];
  const agent = agents.find((item) => aliases.includes(item.name.toLowerCase()));
  if (!agent) return { label: JP.unreported, tone: 'unknown', observedAt: null };
  const age = ageMinutes(agent.lastSeenAt, now);
  if (age === null || age > 180) return { label: JP.stale, tone: 'unknown', observedAt: agent.lastSeenAt };
  const labels: Record<AgentBeat['status'], { label: string; tone: string }> = {
    running: { label: JP.running, tone: 'running' }, idle: { label: JP.idle, tone: 'idle' },
    blocked: { label: JP.blocked, tone: 'blocked' }, offline: { label: JP.offline, tone: 'offline' },
  };
  return { ...labels[agent.status], observedAt: agent.lastSeenAt };
}

export default function BotStatusPanel({ agents, ollama, snapshot }: { agents: AgentBeat[]; ollama: OllamaHealth; snapshot: BotStatusSnapshot | null }) {
  const now = Date.now();
  const observations = new Map((snapshot?.bots ?? []).map((item) => [item.id, item]));
  return <section className="panel bot-status-panel" aria-label={JP.section}>
    <div className="panel-heading">
      <div><span className="section-kicker">BOT STATUS</span><h2>{JP.section}</h2></div>
      <small>{JP.refresh}</small>
    </div>
    <p className="ov-note">{JP.explanation}</p>
    <div className="bot-status-grid">
      {BOT_ROWS.map((row) => {
        const observation = observations.get(row.id);
        const runtime = runtimeStatus(row.id, agents, ollama, now);
        const authAge = ageMinutes(observation?.authCheckedAt, now);
        const authLabel = observation?.authStatus === 'ok' && authAge !== null
          ? authAge <= 30 ? JP.authOk : JP.authStale
          : JP.unverified;
        return <article className="bot-status-card" key={row.id}>
          <header><strong>{row.label}</strong><span className={`bot-runtime ${runtime.tone}`}>{runtime.label}</span></header>
          <dl>
            <div><dt>{JP.auth}</dt><dd>{authLabel}</dd></div>
            <div><dt>{JP.lastPost}</dt><dd>{formatTime(observation?.lastSlackPostAt)}</dd></div>
            <div><dt>{JP.observation}</dt><dd>{formatTime(runtime.observedAt)}</dd></div>
          </dl>
          <small>{observation?.evidence ?? JP.notFetched}</small>
        </article>;
      })}
    </div>
    <p className="bot-status-foot">{JP.checkedAt}: {formatTime(snapshot?.checkedAt)} ? {JP.publicOnly}</p>
  </section>;
}
