import { useCallback, useEffect, useState } from 'react';
import { authHeaders, useOwnerToken } from './controlState';

type Item = { id: string; text: string; checked: boolean };
type Daily = { date: string; today: string; stale: boolean; missing?: boolean; title: string; sections: { heading: string; items: Item[] }[]; updatedAt?: string | null };
const CACHE = 'tcc-daily-checklist-v1';
/** Obsidian `[[link]]` / `[[link|label]]` shows as plain text. */
export const plain = (s: string) => s.replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, '$2').replace(/\[\[([^\]]+)\]\]/g, '$1');

export default function DailyChecklist() {
  const [token] = useOwnerToken();
  const [data, setData] = useState<Daily | null>(() => { try { const d = JSON.parse(localStorage.getItem(CACHE) ?? 'null'); return d && Array.isArray(d.sections) ? d : null; } catch { return null; } });
  const [error, setError] = useState('');
  const [open, setOpen] = useState(true);

  const keep = (d: Daily) => { setData(d); try { localStorage.setItem(CACHE, JSON.stringify(d)); } catch { /* storage full or blocked */ } };
  const load = useCallback(async () => {
    try {
      const r = await fetch('/api/private-daily', { headers: authHeaders(), credentials: 'same-origin', cache: 'no-store' });
      if (!r.ok) throw new Error(r.status === 401 || r.status === 403 ? '接続すると今日のやることが出ます' : `今日のやることを取得できません（HTTP ${r.status}）`);
      const d = await r.json() as Daily;
      if (!d || !Array.isArray(d.sections) || typeof d.date !== 'string') throw new Error('今日のやることの応答形式が想定と違います');
      keep(d); setError('');
    } catch (e) { setError(e instanceof Error ? e.message : '取得できません'); }
  }, []);
  useEffect(() => { void load(); const id = window.setInterval(() => void load(), 300_000); return () => window.clearInterval(id); }, [load, token]);

  async function toggle(item: Item) {
    if (!data) return;
    const next = !item.checked;
    const flip = (v: boolean) => ({ ...data, sections: data.sections.map((s) => ({ ...s, items: s.items.map((i) => i.id === item.id ? { ...i, checked: v } : i) })) });
    keep(flip(next));
    try {
      const r = await fetch('/api/private-daily', { method: 'PATCH', headers: authHeaders({ 'Content-Type': 'application/json' }), credentials: 'same-origin', body: JSON.stringify({ date: data.date, id: item.id, checked: next }) });
      if (!r.ok) throw new Error(`保存できませんでした（HTTP ${r.status}）`);
      setError('');
    } catch (e) { keep(flip(item.checked)); setError(e instanceof Error ? e.message : '保存できませんでした'); }
  }

  if (!data && !error) return null;
  const items = data?.sections.flatMap((s) => s.items) ?? [];
  const done = items.filter((i) => i.checked).length;
  const label = data ? `${Number(data.date.slice(5, 7))}/${Number(data.date.slice(8, 10))}` : '';
  return <section className="th-daily" aria-label="今日やること">
    <button type="button" className="th-daily-head" aria-expanded={open} onClick={() => setOpen(!open)}>
      <strong>✅ 今日やること{label && `（${label}）`}</strong>
      {items.length > 0 && <span className="th-daily-count">{done}/{items.length}</span>}
      <span aria-hidden="true">{open ? '▾' : '▸'}</span>
    </button>
    {data?.stale && !data.missing && <p className="th-daily-note">今日のリストはまだ届いていません。{label}のリストを出しています。</p>}
    {data?.missing && <p className="th-daily-note">今日のリストはまだ届いていません。</p>}
    {error && <p role="alert" className="th-daily-note err">{error}</p>}
    {open && data?.sections.map((s) => <div key={s.heading} className="th-daily-sec">
      <h3>{s.heading}</h3>
      <ul>{s.items.map((i) => <li key={i.id} className={i.checked ? 'done' : ''}>
        <label><input type="checkbox" checked={i.checked} onChange={() => void toggle(i)} /><span>{plain(i.text)}</span></label>
      </li>)}</ul>
    </div>)}
  </section>;
}
