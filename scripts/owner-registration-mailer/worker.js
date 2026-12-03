import { EmailMessage } from 'cloudflare:email';

const from = 'dashboard-auth@univ-corp.com';

export default {
  async fetch(request, env) {
    if (request.method !== 'POST' || new URL(request.url).pathname !== '/registration-code') {
      return new Response(null, { status: 404 });
    }
    const to = env.OWNER_EMAIL?.trim().toLowerCase();
    if (!to || !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(to)) return new Response(null, { status: 503 });
    const input = await request.json().catch(() => null);
    if (input?.email !== to) return new Response(null, { status: 403 });
    const code = input.code;
    if (typeof code !== 'string' || !/^[0-9]{8}$/.test(code)) return new Response(null, { status: 400 });

    const subject = '=?UTF-8?B?' + btoa(String.fromCharCode(...new TextEncoder().encode('物件ダッシュボードの確認コード'))) + '?=';
    const body = '物件ダッシュボードの確認コードは ' + code + ' です。10分以内に登録画面へ入力してください。心当たりがなければ、このメールは無視してください。';
    const mime = [
      'From: ' + from,
      'To: ' + to,
      'Subject: ' + subject,
      'MIME-Version: 1.0',
      'Content-Type: text/plain; charset=utf-8',
      'Content-Transfer-Encoding: base64',
      '',
      (btoa(String.fromCharCode(...new TextEncoder().encode(body))).match(/.{1,76}/g) ?? []).join('\r\n'),
    ].join('\r\n');
    try {
      await env.EMAIL.send(new EmailMessage(from, to, mime));
      return new Response(null, { status: 204 });
    } catch {
      return new Response(null, { status: 503 });
    }
  },
};
