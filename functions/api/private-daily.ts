/**
 * Owner-only daily checklist for the #hub page.
 *  GET   ?date=YYYY-MM-DD (default: today JST; falls back to the latest list of the past 7 days)
 *  PUT   { date, markdown }          owner or agent token: store that day's list (Obsidian `- [ ]` markdown)
 *  PATCH { date, id, checked }       owner: tick or untick one item
 */
import { authorize, jsonResponse, type AuthEnv } from '../_lib/auth';
import { DAILY_CHECKS_PREFIX, DAILY_LIST_PREFIX, MAX_DAILY_CHARS, isDay, jstDay, parseDaily, shiftDay } from '../_lib/daily';

interface Env extends AuthEnv { TCC_STATE?: KVNamespace }
const headers = { 'X-Robots-Tag': 'noindex, nofollow, noarchive', 'Referrer-Policy': 'no-referrer' };
const ttl = 60 * 60 * 24 * 120;
const readChecks = async (kv: KVNamespace, day: string): Promise<Record<string, boolean>> => {
  try { const v = JSON.parse((await kv.get(DAILY_CHECKS_PREFIX + day)) ?? '{}'); return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; } catch { return {}; }
};

export const onRequest: PagesFunction<Env> = async ({ request, env }) => {
  const auth = await authorize(request, env);
  if (!auth.ok) return jsonResponse({ error: auth.error }, auth.status, headers);
  const kv = env.TCC_STATE;
  if (!kv) return jsonResponse({ error: 'kv_not_configured' }, 503, headers);
  const method = request.method.toUpperCase();

  if (method === 'GET') {
    if (auth.actor !== 'owner') return jsonResponse({ error: 'owner_token_required' }, 403, headers);
    const asked = new URL(request.url).searchParams.get('date');
    const today = jstDay();
    const start = isDay(asked) ? asked : today;
    for (let back = 0; back < (isDay(asked) ? 1 : 8); back += 1) {
      const day = shiftDay(start, -back);
      const raw = await kv.get(DAILY_LIST_PREFIX + day);
      if (!raw) continue;
      let stored: { markdown?: string; updatedAt?: string } = {};
      try { stored = JSON.parse(raw); } catch { stored = { markdown: raw }; }
      const list = parseDaily(stored.markdown ?? '', await readChecks(kv, day));
      return jsonResponse({ date: day, today, stale: day !== today, updatedAt: stored.updatedAt ?? null, ...list }, 200, headers);
    }
    return jsonResponse({ date: start, today, stale: false, missing: true, title: '', sections: [] }, 200, headers);
  }

  let body: Record<string, unknown>;
  try { body = await request.json() as Record<string, unknown>; } catch { return jsonResponse({ error: 'invalid_json' }, 400, headers); }
  if (!isDay(body.date)) return jsonResponse({ error: 'invalid_date' }, 400, headers);
  const day = body.date;

  if (method === 'PUT') {
    const markdown = typeof body.markdown === 'string' ? body.markdown : '';
    if (!markdown.trim() || markdown.length > MAX_DAILY_CHARS) return jsonResponse({ error: 'invalid_markdown' }, 400, headers);
    const items = parseDaily(markdown).sections.reduce((n, s) => n + s.items.length, 0);
    if (!items) return jsonResponse({ error: 'no_checklist_items' }, 400, headers);
    await kv.put(DAILY_LIST_PREFIX + day, JSON.stringify({ markdown, updatedAt: new Date().toISOString(), by: auth.actor }), { expirationTtl: ttl });
    return jsonResponse({ ok: true, date: day, items }, 200, headers);
  }

  if (method === 'PATCH') {
    if (auth.actor !== 'owner') return jsonResponse({ error: 'owner_token_required' }, 403, headers);
    const id = body.id;
    if (typeof id !== 'string' || !/^[a-z0-9]{1,8}(-\d{1,3})?$/.test(id) || typeof body.checked !== 'boolean') return jsonResponse({ error: 'invalid_item' }, 400, headers);
    if (!(await kv.get(DAILY_LIST_PREFIX + day))) return jsonResponse({ error: 'list_not_found' }, 404, headers);
    const checks = await readChecks(kv, day);
    checks[id] = body.checked;
    await kv.put(DAILY_CHECKS_PREFIX + day, JSON.stringify(checks), { expirationTtl: ttl });
    return jsonResponse({ ok: true, date: day, id, checked: body.checked }, 200, headers);
  }
  return jsonResponse({ error: 'method_not_allowed' }, 405, { ...headers, Allow: 'GET, PUT, PATCH' });
};
