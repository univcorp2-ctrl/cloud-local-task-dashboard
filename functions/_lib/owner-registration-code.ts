import { jsonResponse, type AuthEnv } from './auth';
import { ownerEmail, registerOwnerPassword } from './password-owner';

export interface RegistrationCodeEnv extends AuthEnv {
  REGISTRATION_MAILER?: { fetch(request: Request): Promise<Response> };
}

export interface RegistrationCodeInput {
  email?: unknown;
  password?: unknown;
  challenge?: unknown;
  code?: unknown;
}

const encoder = new TextEncoder();
const hex = (bytes: Uint8Array) => Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
const nowSeconds = () => Math.floor(Date.now() / 1000);
const error = (message: string, status: number) => jsonResponse({ error: message }, status);

async function digest(key: string, challenge: string, code: string) {
  const secret = await crypto.subtle.importKey('raw', encoder.encode(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(new Uint8Array(await crypto.subtle.sign('HMAC', secret, encoder.encode('owner-registration-code-v1:' + challenge + ':' + code))));
}

function newCode() {
  const sample = new Uint32Array(1);
  do {
    crypto.getRandomValues(sample);
  } while (sample[0] >= 4_200_000_000);
  return String(sample[0] % 100_000_000).padStart(8, '0');
}

export async function handleRegistrationCode(env: RegistrationCodeEnv, data: RegistrationCodeInput, action: 'send_code' | 'confirm_code') {
  const email = ownerEmail(env);
  if (!email || typeof data.email !== 'string' || data.email.trim().toLowerCase() !== email) {
    return action === 'send_code'
      ? jsonResponse({ ok: true, challenge: hex(crypto.getRandomValues(new Uint8Array(16))) }, 202)
      : error('invalid_registration_code', 403);
  }
  const db = env.HIRO_DATA;
  const signingKey = env.TCC_ACCESS_TOKEN?.trim();
  if (!db || !env.TCC_STATE || !signingKey || signingKey.length < 24) return error('registration_unavailable', 503);

  try {
    const now = nowSeconds();
    if (action === 'send_code') {
      if (!env.REGISTRATION_MAILER) return error('registration_mail_unavailable', 503);
      const challenge = hex(crypto.getRandomValues(new Uint8Array(16)));
      const code = newCode();
      const hashed = await digest(signingKey, challenge, code);
      const reserved = await db.prepare(`INSERT INTO owner_registration_codes (email,challenge,digest,expires_at,attempts,resend_at)
        VALUES (?,?,?,?,5,?)
        ON CONFLICT(email) DO UPDATE SET challenge=excluded.challenge, digest=excluded.digest,
        expires_at=excluded.expires_at, attempts=excluded.attempts, resend_at=excluded.resend_at
        WHERE owner_registration_codes.resend_at<=?`).bind(email, challenge, hashed, now + 600, now + 120, now).run();
      if (!reserved.meta.changes) return error('registration_code_cooldown', 429);
      const sent = await env.REGISTRATION_MAILER.fetch(new Request('https://registration-mailer.internal/registration-code', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, code }),
      }));
      if (!sent.ok) return error('registration_mail_unavailable', 503);
      return jsonResponse({ ok: true, challenge }, 202);
    }

    if (typeof data.challenge !== 'string' || !/^[a-f0-9]{32}$/.test(data.challenge) ||
        typeof data.code !== 'string' || !/^[0-9]{8}$/.test(data.code)) return error('invalid_registration_code', 403);
    const hashed = await digest(signingKey, data.challenge, data.code);
    const active = await db.prepare(`SELECT 1 AS valid FROM owner_registration_codes
      WHERE email=? AND challenge=? AND digest=? AND expires_at>? AND attempts>0`).bind(email, data.challenge, hashed, now).first();
    if (!active) {
      await db.prepare(`UPDATE owner_registration_codes SET attempts=attempts-1
        WHERE email=? AND challenge=? AND digest<>? AND expires_at>? AND attempts>0`).bind(email, data.challenge, hashed, now).run();
      return error('invalid_registration_code', 403);
    }
    return registerOwnerPassword(env, data, { challenge: data.challenge, digest: hashed });
  } catch {
    return error('registration_unavailable', 503);
  }
}
