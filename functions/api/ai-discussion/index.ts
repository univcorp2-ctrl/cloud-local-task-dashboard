import { authorize, jsonResponse, type AuthEnv } from '../../_lib/auth';
import { agents, bounded, errorResponse as err, hashToken, makePlan, readBody, validAgent, validId } from '../../_lib/discussion';

interface Env extends AuthEnv { HIRO_DATA?: D1Database }
type Discussion = { id: string; task_id: string; title: string; brief: string; created_at: string; expires_at: string; stopped_at: string | null };
type Turn = { position: number; agent: string; role: string; reply: string | null; replied_at: string | null; evidence_id: string | null; claim_until: string | null };

export const onRequest: PagesFunction<Env> = async ({ request, env }) => {
  const auth = await authorize(request, env);
  if (!auth.ok) return err(auth.error, auth.status);
  if (auth.actor !== 'owner') return err('owner_required', 403);
  const db = env.HIRO_DATA;
  if (!db) return err('discussion_storage_unavailable', 503);
  const url = new URL(request.url);
  try {
    if (request.method === 'GET') {
      const task = url.searchParams.get('task');
      const thread = url.searchParams.get('thread');
      if (task && !validId(task)) return err('invalid_task', 400);
      if (thread && !validId(thread)) return err('invalid_thread', 400);
      const connection = await db.prepare('SELECT id,last_seen,last_reply FROM tcc_discussion_agents').all<{ id: string; last_seen: string | null; last_reply: string | null }>();
      const recent = (task
        ? await db.prepare('SELECT * FROM tcc_discussions WHERE task_id=? ORDER BY created_at DESC LIMIT 15').bind(task).all<Discussion>()
        : await db.prepare('SELECT * FROM tcc_discussions ORDER BY created_at DESC LIMIT 15').all<Discussion>()).results ?? [];
      const older = thread && task && !recent.some(d=>d.id===thread)
        ? await db.prepare('SELECT * FROM tcc_discussions WHERE id=? AND task_id=?').bind(thread,task).first<Discussion>()
        : null;
      const rows = older ? [...recent,older] : recent;
      const turns = rows.length
        ? (await db.prepare('SELECT discussion_id,position,agent,role,reply,replied_at,evidence_id,claim_until FROM tcc_discussion_turns WHERE discussion_id IN (' + rows.map(() => '?').join(',') + ') ORDER BY position').bind(...rows.map(r => r.id)).all<Turn & { discussion_id: string }>()).results ?? []
        : [];
      return jsonResponse({ agents: agents.map(id => ({ id, configured: connection.results?.some(a => a.id === id) ?? false, lastSeen: connection.results?.find(a => a.id === id)?.last_seen ?? null, lastReply: connection.results?.find(a => a.id === id)?.last_reply ?? null })), discussions: rows.map(r => ({ ...r, turns: turns.filter(t => t.discussion_id === r.id) })) });
    }
    if (request.method !== 'POST') return err('method_not_allowed', 405);
    if (request.headers.get('Origin') !== url.origin) return err('same_origin_required', 403);
    const body = await readBody(request);
    if (!body) return err('invalid_body', 400);
    const now = new Date();
    if (body.action === 'pair' || body.action === 'revoke' || body.action === 'register-device') {
      if (!validAgent(body.agent)) return err('invalid_agent', 400);
      if (body.action === 'revoke') {
        await db.prepare('DELETE FROM tcc_discussion_agents WHERE id=?').bind(body.agent).run();
        return jsonResponse({ ok: true });
      }
      if (body.action === 'register-device') {
        if (typeof body.fingerprint !== 'string' || !/^[a-f0-9]{64}$/.test(body.fingerprint)) return err('invalid_fingerprint', 400);
        await db.prepare('INSERT INTO tcc_discussion_agents(id,token_hash) VALUES(?,?) ON CONFLICT(id) DO UPDATE SET token_hash=excluded.token_hash,last_seen=NULL,last_reply=NULL WHERE tcc_discussion_agents.token_hash<>excluded.token_hash').bind(body.agent,body.fingerprint).run();
        return jsonResponse({ ok: true, agent: body.agent }, 201);
      }
      const token = 'ad_' + crypto.randomUUID().replace(/-/g, '') + crypto.randomUUID().replace(/-/g, '');
      await db.prepare('INSERT INTO tcc_discussion_agents(id,token_hash) VALUES(?,?) ON CONFLICT(id) DO UPDATE SET token_hash=excluded.token_hash,last_seen=NULL,last_reply=NULL').bind(body.agent, await hashToken(token)).run();
      return jsonResponse({ agent: body.agent, token }, 201);
    }
    if (body.action === 'stop') {
      if (!validId(body.id)) return err('invalid_discussion', 400);
      await db.prepare('UPDATE tcc_discussions SET stopped_at=? WHERE id=? AND stopped_at IS NULL').bind(now.toISOString(), body.id).run();
      return jsonResponse({ ok: true });
    }
    const title = bounded(body.title, 180);
    const brief = bounded(body.brief, 3000);
    const plan = makePlan(body.participants, body.rounds);
    if (body.action !== 'start' || !validId(body.id) || !validId(body.taskId) || !title || !brief || !plan || body.reviewed !== true) return err('invalid_discussion', 400);
    const id = body.id;
    const existing = await db.prepare('SELECT id,task_id,title,brief FROM tcc_discussions WHERE id=?').bind(id).first<Discussion>();
    if (existing) {
      if (existing.task_id !== body.taskId || existing.title !== title || existing.brief !== brief) return err('idempotency_conflict', 409);
      return jsonResponse({ id });
    }
    const exp = new Date(now.getTime() + 24 * 3600000).toISOString();
    await db.batch([
      db.prepare('INSERT INTO tcc_discussions(id,task_id,title,brief,created_at,expires_at) VALUES(?,?,?,?,?,?)').bind(id, body.taskId, title, brief, now.toISOString(), exp),
      ...plan.map((t,index) => db.prepare('INSERT INTO tcc_discussion_turns(discussion_id,position,agent,role) VALUES(?,?,?,?)').bind(id, index, t.agent, t.role)),
    ]);
    return jsonResponse({ id }, 201);
  } catch { return err('discussion_storage_unavailable', 503); }
};
