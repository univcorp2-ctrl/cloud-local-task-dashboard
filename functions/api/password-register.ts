import { authorize, jsonResponse } from '../_lib/auth';
import { ownerEmail, registerOwnerPassword } from '../_lib/password-owner';
import { handleRegistrationCode, type RegistrationCodeEnv, type RegistrationCodeInput } from '../_lib/owner-registration-code';

export const onRequestPost: PagesFunction<RegistrationCodeEnv> = async ({ request, env }) => {
  if (request.headers.get('Origin') !== new URL(request.url).origin) return jsonResponse({ error: 'origin_required' }, 403);
  const auth = await authorize(request, env);
  if (auth.ok && auth.actor !== 'owner') return jsonResponse({ error: 'owner_verification_required' }, 403);
  if (!request.headers.get('Content-Type')?.startsWith('application/json')) return jsonResponse({ error: 'json_required' }, 415);

  let data: RegistrationCodeInput & { invite?: unknown; action?: unknown };
  try {
    const raw = await request.text();
    if (raw.length > 4096) return jsonResponse({ error: 'invalid_request' }, 400);
    data = JSON.parse(raw);
    if (!data || typeof data !== 'object' || Array.isArray(data)) return jsonResponse({ error: 'invalid_request' }, 400);
  } catch {
    return jsonResponse({ error: 'invalid_request' }, 400);
  }

  const email = ownerEmail(env);
  if (auth.ok && data.action === 'verify') return jsonResponse({ ok: true, email }, 200);
  if (data.action === 'send_code' || data.action === 'confirm_code') return handleRegistrationCode(env, data, data.action);
  if (auth.ok) return registerOwnerPassword(env, data);
  if (typeof data.invite !== 'string' || !/^[a-f0-9]{64}$/.test(data.invite) || !email) {
    return jsonResponse({ error: 'owner_verification_required' }, 403);
  }
  if (!env.HIRO_DATA) return jsonResponse({ error: 'registration_unavailable' }, 503);

  try {
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(data.invite));
    const hash = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
    const now = Math.floor(Date.now() / 1000);
    const found = await env.HIRO_DATA.prepare('SELECT 1 AS valid FROM owner_registration_invites WHERE token_hash=? AND expires_at>?').bind(hash, now).first();
    if (!found) return jsonResponse({ error: 'invalid_or_expired_invite' }, 403);
    if (data.action === 'verify') return jsonResponse({ ok: true, email }, 200);
    return registerOwnerPassword(env, data, hash);
  } catch {
    return jsonResponse({ error: 'registration_unavailable' }, 503);
  }
};
