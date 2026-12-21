/** Daily "今日やること" checklist: Obsidian-style markdown in KV, tick state stored beside it. */
export const DAILY_LIST_PREFIX = 'private:daily:list:';
export const DAILY_CHECKS_PREFIX = 'private:daily:checks:';
export const MAX_DAILY_CHARS = 20000;
export const isDay = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && Number.isFinite(Date.parse(v + 'T00:00:00Z'));
export const jstDay = (now = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tokyo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
export const shiftDay = (day: string, days: number) => new Date(Date.parse(day + 'T00:00:00Z') + days * 86_400_000).toISOString().slice(0, 10);

export type DailyItem = { id: string; text: string; checked: boolean };
export type DailySection = { heading: string; items: DailyItem[] };
export type DailyList = { title: string; sections: DailySection[] };

function fnv(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i += 1) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(36);
}

/** Parses `# title`, `## section` and `- [ ] item` lines; everything else (front matter, notes) is ignored. */
export function parseDaily(markdown: string, checks: Record<string, boolean> = {}): DailyList {
  const body = markdown.replace(/^---\n[\s\S]*?\n---\n?/, '');
  let title = '';
  const sections: DailySection[] = [];
  const seen = new Map<string, number>();
  for (const raw of body.split(/\r?\n/)) {
    const line = raw.trimEnd();
    const h1 = line.match(/^#\s+(.+)/);
    if (h1) { title ||= h1[1].trim(); continue; }
    const h2 = line.match(/^#{2,3}\s+(.+)/);
    if (h2) { sections.push({ heading: h2[1].trim(), items: [] }); continue; }
    const item = line.match(/^\s*[-*]\s+\[( |x|X)\]\s+(.+)/);
    if (!item) continue;
    if (!sections.length) sections.push({ heading: '今日やること', items: [] });
    const text = item[2].trim().slice(0, 500);
    const base = fnv(text);
    const n = seen.get(base) ?? 0; seen.set(base, n + 1);
    const id = n ? `${base}-${n}` : base;
    sections[sections.length - 1].items.push({ id, text, checked: checks[id] ?? item[1] !== ' ' });
  }
  return { title, sections: sections.filter((s) => s.items.length) };
}
