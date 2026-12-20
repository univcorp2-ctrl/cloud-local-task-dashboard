import { jsonResponse } from '../../_lib/auth';
import { bounded, errorResponse as err, hashToken, maxDiscussionTurns, readBody, validAgent, validId } from '../../_lib/discussion';

interface Env { HIRO_DATA?: D1Database }
type Job = { discussion_id: string; position: number; role: string; title: string; brief: string };
const current = `EXISTS(SELECT 1 FROM tcc_discussions d WHERE d.id=t.discussion_id AND d.stopped_at IS NULL AND d.expires_at>?)
AND NOT EXISTS(SELECT 1 FROM tcc_discussion_turns p WHERE p.discussion_id=t.discussion_id AND p.position<t.position AND p.reply IS NULL)`;

export const onRequest: PagesFunction<Env> = async ({ request, env }) => {
  if (request.method !== 'POST') return err('method_not_allowed', 405);
  const token = request.headers.get('Authorization')?.match(/^Bearer (ad_[0-9a-f]{64})$/)?.[1];
  if (!token) return err('agent_key_required', 401);
  const db = env.HIRO_DATA;
  if (!db) return err('discussion_storage_unavailable', 503);
  try {
    const hash = await hashToken(token);
    const identity = await db.prepare('SELECT id FROM tcc_discussion_agents WHERE token_hash=?').bind(hash).first<{ id: string }>();
    if (!identity || !validAgent(identity.id)) return err('invalid_agent_key', 403);
    const id = identity.id;
    const body = await readBody(request);
    if (!body) return err('invalid_body', 400);
    if (body.expectedAgent !== undefined && body.expectedAgent !== id) return err('unexpected_agent', 403);
    const now = new Date();
    const ts = now.toISOString();
    const authorized = 'EXISTS (SELECT 1 FROM tcc_discussion_agents WHERE id=? AND token_hash=?)';
    if (body.action === 'poll') {
      await db.prepare('UPDATE tcc_discussion_agents SET last_seen=? WHERE id=? AND token_hash=? AND (last_seen IS NULL OR last_seen<?)').bind(ts, id, hash, new Date(now.getTime() - 15000).toISOString()).run();
      const job = await db.prepare(`SELECT t.discussion_id,t.position,t.role,d.title,d.brief FROM tcc_discussion_turns t JOIN tcc_discussions d ON t.discussion_id=d.id
        WHERE t.agent=? AND t.reply IS NULL AND (t.claim_until IS NULL OR t.claim_until<=?) AND ${current} ORDER BY d.created_at,t.position LIMIT 1`).bind(id, ts, ts).first<Job>();
      if (!job) return jsonResponse({ agent: id, job: null });
      const claim = crypto.randomUUID();
      const until = new Date(now.getTime() + 10 * 60000).toISOString();
      const grabbed = await db.prepare(`UPDATE tcc_discussion_turns AS t SET claim=?,claim_until=? WHERE discussion_id=? AND position=? AND agent=? AND reply IS NULL AND (claim_until IS NULL OR claim_until<=?) AND ${current} AND ${authorized}`).bind(claim, until, job.discussion_id, job.position, id, ts, ts, id, hash).run();
      if (grabbed.meta.changes !== 1) return jsonResponse({ agent: id, job: null });
      const history = await db.prepare('SELECT agent,reply,replied_at FROM tcc_discussion_turns WHERE discussion_id=? AND position<? ORDER BY position').bind(job.discussion_id, job.position).all();
      return jsonResponse({ agent: id, job: { ...job, claim, claimUntil: until, previous: history.results ?? [] } });
    }
    if (body.action !== 'reply' || !validId(body.id) || !validId(body.claim) || typeof body.position !== 'number' || !Number.isInteger(body.position) || body.position < 0 || body.position >= maxDiscussionTurns) return err('invalid_reply', 400);
    const reply = bounded(body.reply, 3500);
    const evidence = bounded(body.evidenceId, 150);
    if (!reply || !evidence) return err('reply_and_receipt_required', 400);
    const result = await db.batch([
      db.prepare(`UPDATE tcc_discussion_turns AS t SET reply=?,evidence_id=?,replied_at=? WHERE discussion_id=? AND position=? AND agent=? AND claim=? AND claim_until>? AND reply IS NULL AND ${current} AND ${authorized}`).bind(reply, evidence, ts, body.id, body.position, id, body.claim, ts, ts, id, hash),
      db.prepare(`UPDATE tcc_discussion_agents SET last_seen=?,last_reply=? WHERE id=? AND token_hash=? AND EXISTS(SELECT 1 FROM tcc_discussion_turns WHERE discussion_id=? AND position=? AND agent=? AND claim=? AND replied_at=?)`).bind(ts, ts, id, hash, body.id, body.position, id, body.claim, ts),
    ]);
    if (result[0].meta.changes !== 1) {
      const prior = await db.prepare('SELECT 1 AS ok FROM tcc_discussion_turns WHERE discussion_id=? AND position=? AND agent=? AND claim=? AND reply=? AND evidence_id=?').bind(body.id, body.position, id, body.claim, reply, evidence).first();
      if (!prior) return err('turn_not_available', 409);
    }
    return jsonResponse({ ok: true });
  } catch { return err('discussion_storage_unavailable', 503); }
};
