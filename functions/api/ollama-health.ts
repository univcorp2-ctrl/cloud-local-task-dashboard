import { authorize, jsonResponse, type AuthEnv } from '../_lib/auth';

const KEY = 'tcc:ollama:public-health:v1';
const MAX_AGE = 35 * 60_000;
const STATUS = ['ok', 'running', 'error', 'stale'] as const;
type Health = { status: typeof STATUS[number]; updatedAt: string };
interface Env extends AuthEnv { TCC_STATE?: KVNamespace }

function parse(value: unknown): Health | null {
  if (typeof value !== 'object' || !value || Array.isArray(value)) return null;
  const obj = value as Record<string, unknown>;
  if (Object.keys(obj).length !== 2 || !STATUS.some(s => s === obj.status) ||
      typeof obj.updatedAt !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(obj.updatedAt)) return null;
  const time = Date.parse(obj.updatedAt);
  if (!Number.isFinite(time) || new Date(time).toISOString() !== obj.updatedAt ||
      time > Date.now() + 60_000) return null;
  return {status: obj.status as Health['status'], updatedAt: obj.updatedAt};
}

export const onRequestGet: PagesFunction<Env> = async ({env}) => {
  if (!env.TCC_STATE) return jsonResponse({status:'unknown', updatedAt:null}, 503);
  try {
    const reading = parse(await env.TCC_STATE.get(KEY, 'json'));
    if (!reading) return jsonResponse({status:'unknown', updatedAt:null});
    return jsonResponse({
      status: Date.now() - Date.parse(reading.updatedAt) > MAX_AGE ? 'stale' : reading.status,
      updatedAt: reading.updatedAt,
    });
  } catch {
    return jsonResponse({status:'unknown', updatedAt:null}, 503);
  }
};

export const onRequestPost: PagesFunction<Env> = async ({request, env}) => {
  if (!env.TCC_STATE) return jsonResponse({ok:false}, 503);
  if (!request.headers.get('Authorization')?.startsWith('Bearer ')) return jsonResponse({ok:false}, 401);
  try {
    const auth = await authorize(request, env);
    if (!auth.ok) return jsonResponse({ok:false}, auth.status);
    if (request.headers.get('Content-Type')?.split(';')[0].trim() !== 'application/json') return jsonResponse({ok:false}, 415);
    const body = await request.text();
    if (body.length > 200) return jsonResponse({ok:false}, 413);
    let reading: Health | null;
    try { reading = parse(JSON.parse(body)); } catch { reading = null; }
    if (!reading) return jsonResponse({ok:false}, 400);
    const old = parse(await env.TCC_STATE.get(KEY, 'json'));
    if (old && old.updatedAt >= reading.updatedAt) return jsonResponse({ok:true, applied:false});
    await env.TCC_STATE.put(KEY, JSON.stringify(reading));
    return jsonResponse({ok:true, applied:true});
  } catch {
    return jsonResponse({ok:false}, 503);
  }
};
