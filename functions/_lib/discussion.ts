import { jsonResponse } from './auth';

export const agents = ['muse', 'antigravity', 'claude-duet', 'ollama', 'grok', 'gemini', 'dot'] as const;
export type Agent = (typeof agents)[number];
export const maxDiscussionTurns = agents.length * 2;
export const validAgent = (v: unknown): v is Agent => agents.includes(v as Agent);
export const validId = (v: unknown): v is string => typeof v === 'string' && /^(?:[0-9a-f]{32}|[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/i.test(v);
export const bounded = (v: unknown, limit: number): string | undefined => {
  if (typeof v !== 'string') return;
  const s = v.trim();
  if (s && s.length <= limit) return s;
};
const roles: Record<Agent, string> = {
  muse: '初案：判断材料、推奨案と不明点を示す',
  antigravity: '反証：前の案を検証し、反例と現実的な代案を出す',
  'claude-duet': '独立レビュー：事実と仮定を分け、判断を変える確認事項を示す',
  ollama: 'ローカルレビュー：論点と掲載済みの発言だけを読み、未確認事項と安全な次の一手を示す',
  grok: '反対材料：有力な反論と、結論が変わる条件を挙げる',
  gemini: '別視点：代替案と確認すべき根拠を挙げる',
  dot: '取りまとめ：各発言の合意・反対意見を分け、いつ誰が何をするかを提案する',
};
export function makePlan(participants: unknown, rounds: unknown) {
  if (!Array.isArray(participants) || participants.length < 2 || participants.length > agents.length ||
      !participants.every(validAgent) || new Set(participants).size !== participants.length ||
      (rounds !== 1 && rounds !== 2)) return null;
  const sorted = agents.filter(id => participants.includes(id));
  return Array.from({ length: rounds }, (_, round) => sorted.map((agent) => ({
    agent, role: (round ? '第2巡：前巡を受けて見解を更新。' : '') + roles[agent],
  }))).flat();
}
export async function hashToken(token: string) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
  return Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, '0')).join('');
}
export const errorResponse = (error: string, status: number) => jsonResponse({ error }, status);
export async function readBody(request: Request, max = 26000): Promise<Record<string, unknown> | null> {
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get('Content-Type') ?? '') || !request.body) return null;
  const reader = request.body.getReader();
  let bytes = 0;
  let raw = '';
  const dec = new TextDecoder();
  try {
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      bytes += part.value.byteLength;
      if (bytes > max) { await reader.cancel(); return null; }
      raw += dec.decode(part.value, { stream: true });
    }
    raw += dec.decode();
    const v: unknown = JSON.parse(raw);
    return v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : null;
  } catch { return null; }
}
