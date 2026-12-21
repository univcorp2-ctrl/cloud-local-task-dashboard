import {ownerView} from './owner-login-target';

const DASHBOARD_PATH='/api/private-kanashin';
const FALLBACK=DASHBOARD_PATH+'?mode=inventory&bank=all';

export function propertyLoginTarget(value: string | null): string {
  if (!value?.startsWith(DASHBOARD_PATH)) return FALLBACK;
  try {
    const url=new URL(value,'https://dashboard.invalid');
    if (url.origin!=='https://dashboard.invalid'||url.pathname!==DASHBOARD_PATH) return FALLBACK;
    for (const key of ['fragment','register','login_error']) url.searchParams.delete(key);
    return url.pathname+url.search;
  } catch { return FALLBACK; }
}

const loginErrors: Record<string,string> = {
  invalid_credentials: '登録したメールアドレスとパスワードを入力してください。',
  invalid_request: 'メールアドレスとパスワードの入力を確認してください。',
  password_not_configured: 'ログイン機能を利用できません。初回パスワード設定は「新規登録」から進めてください。',
  too_many_attempts: 'ログインの試行回数が上限に達しました。15分ほど待ってから再試行してください。',
  login_unavailable: 'ログイン処理に失敗しました。時間をおいて再試行してください。',
  origin_required: '同じブラウザでログイン画面を開き直し、再試行してください。',
};

export function propertyLoginError(value: unknown): string {
  return typeof value==='string'&&Object.hasOwn(loginErrors,value)?value:'login_unavailable';
}

export function propertyLoginPage(options: {ownerVerified?: boolean; requestUrl?: URL; controlCenterView?: string} = {}): Response {
  const {ownerVerified=false,requestUrl,controlCenterView}=options;
  const isControl=controlCenterView!==undefined;
  const brand=isControl?'タスクコントロールセンター':'物件ダッシュボード';
  const view=ownerView(controlCenterView);
  const dashboardAfterRegister=isControl?'/#'+view:'';
  const openRegistration=isControl&&requestUrl?.searchParams.get('register')==='1';
  const returnTo=isControl?'/api/owner-login?view='+view:propertyLoginTarget(requestUrl?requestUrl.pathname+requestUrl.search:null);
  const safeTarget=returnTo.replace(/&/g,'&amp;').replace(/"/g,'&quot;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
  const errorCode=requestUrl?.searchParams.get('login_error');
  const loginStatus=errorCode?loginErrors[propertyLoginError(errorCode)]:'';
  const html = `<!doctype html>
<html lang="ja">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${brand}｜ログイン・新規登録</title>
<style>
*{box-sizing:border-box}
body{margin:0;background:#f6f5ef;color:#213631;font:16px/1.6 system-ui,sans-serif}
main{max-width:460px;margin:8vh auto;padding:20px}
section{background:white;border:1px solid #d7dfd9;border-radius:12px;padding:22px}
h1{font-size:23px;margin:0 0 12px}h2{font-size:19px}
input,button{font:inherit;width:100%;min-height:48px;margin:6px 0 12px;padding:9px;border:1px solid #a9bdb5;border-radius:7px}
button{background:#17665b;color:white;cursor:pointer}
button:disabled{opacity:.5}
.secondary{background:white;color:#17665b}
[hidden]{display:none!important}
</style>
</head>
<body><main><section>
<h1>${brand}</h1>
<form id="login" method="post" action="/api/password-login" novalidate>
  <input type="hidden" name="returnTo" value="${safeTarget}">
  <label for="email">メールアドレス</label>
  <input id="email" name="email" type="email" inputmode="email" autocapitalize="none" autocomplete="username" required>
  <label for="password">パスワード</label>
  <input id="password" name="password" type="password" autocomplete="current-password" required>
  <button type="submit">ログイン</button>
</form>
<p id="status" role="status">${loginStatus}</p>
<button type="button" id="show-register" class="secondary">${isControl?'パスワードを設定・再設定':'新規登録'}</button>
<form id="register"${ownerVerified ? '' : ' hidden'}>
  <h2>${isControl?'パスワードを設定・再設定':'新規登録'}</h2>
  <p id="reg-help">メールアドレスとパスワードを入力してください。確認コードをメールで送ります。</p>
  <label for="reg-email">メールアドレス</label>
  <input id="reg-email" type="email" inputmode="email" autocapitalize="none" autocomplete="username" required>
  <label for="reg-pass">パスワード（8文字以上）</label>
  <input id="reg-pass" type="password" autocomplete="new-password" minlength="8" maxlength="256" required>
  <label for="reg-confirm">パスワード確認</label>
  <input id="reg-confirm" type="password" autocomplete="new-password" required>
  <div id="code-fields" hidden>
    <label for="reg-code">メールに届いた確認コード（8桁）</label>
    <input id="reg-code" type="text" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{8}" maxlength="8">
    <button id="resend" type="button" class="secondary">確認コードを再送</button>
    <button id="change-email" type="button" class="secondary">メールアドレスを変更</button>
  </div>
  <button id="reg-submit">確認コードを送る</button>
  <p id="reg-status" role="status"></p>
  <button id="back-login" type="button" class="secondary">ログインに戻る</button>
</form>
</section></main>
<script>
const g = id => document.getElementById(id);
const verifiedOwner = ${ownerVerified};
const invite = new URLSearchParams(location.hash.slice(1)).get('invite') || '';
const regUrl = '/api/password-register';
let inviteVerified = false;
let challenge = '';
const messages = {
  invalid_credentials: 'メールアドレスまたはパスワードが違います。',
  owner_email_required: 'ダッシュボードに登録できるメールアドレスを確認してください。',
  invalid_or_expired_invite: '登録リンクは期限切れか使用済みです。この画面から新規登録できます。',
  invalid_registration_code: '確認コードが違うか、期限切れです。必要に応じて確認コードを再送してください。',
  registration_code_cooldown: '確認コードを送れるのは2分に1回です。受信トレイを確認してください。',
  registration_mail_unavailable: '確認コードを送れませんでした。2分ほど待ってからもう一度お試しください。',
  password_length: 'パスワードは8文字以上で入力してください。',
  password_not_configured: 'パスワードが未設定です。初めて利用する場合は新規登録してください。',
  registration_unavailable: '登録を完了できませんでした。時間をおいて再試行してください。',
  login_unavailable: 'ログインできませんでした。時間をおいて再試行してください。',
  too_many_attempts: 'ログインの試行回数が上限に達しました。15分ほど待ってから再試行してください。',
};
function showRegister(open) {
  for (const id of ['login', 'status', 'show-register']) g(id).hidden = open;
  g('register').hidden = !open;
  const direct = verifiedOwner || inviteVerified;
  g('reg-help').textContent = direct
    ? 'メールアドレスと新しいパスワードを入力してください。'
    : 'メールアドレスとパスワードを入力してください。確認コードをメールで送ります。';
  g('reg-submit').textContent = direct || challenge ? '登録してログイン' : '確認コードを送る';
  if (open) (inviteVerified ? g('reg-pass') : challenge ? g('reg-code') : g('reg-email')).focus();
}
async function post(url, body) {
  const r = await fetch(url, {
    method: 'POST', credentials: 'same-origin', cache: 'no-store',
    headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body),
  });
  return { ok: r.ok, data: await r.json().catch(() => ({})) };
}
function error(status, kind) {
  status.textContent = messages[kind] || '処理に失敗しました。時間をおいて再試行してください。';
}
function openDashboard() {
  try { localStorage.removeItem('tcc-access-token-v1'); } catch {}
  const ownerReturn = '${dashboardAfterRegister}';
  if (ownerReturn) { location.replace(ownerReturn); return; }
  const target = new URL(location.href);
  target.searchParams.delete('register');
  target.hash = '';
  location.replace(target.href);
}
async function checkInvite() {
  showRegister(true);
  g('reg-status').textContent = '登録リンクを確認中…';
  g('reg-submit').disabled = true;
  try {
    const result = await post(regUrl, {action: 'verify', invite});
    if (!result.ok || typeof result.data.email !== 'string') {
      error(g('reg-status'), result.data.error);
      return;
    }
    inviteVerified = true;
    g('reg-email').value = g('email').value = result.data.email;
    g('reg-email').readOnly = true;
    g('reg-status').textContent = '';
    showRegister(true);
  } catch {
    error(g('reg-status'));
  } finally {
    g('reg-submit').disabled = false;
  }
}
async function sendCode() {
  const result = await post(regUrl, {action: 'send_code', email: g('reg-email').value});
  if (!result.ok || typeof result.data.challenge !== 'string') {
    error(g('reg-status'), result.data.error);
    return;
  }
  challenge = result.data.challenge;
  g('reg-email').readOnly = true;
  g('code-fields').hidden = false;
  g('reg-code').required = true;
  g('reg-code').value = '';
  g('reg-status').textContent = '登録対象のメールアドレスに確認コードが届きます。8桁のコードを入力してください。';
  showRegister(true);
}
async function registerOperation(action) {
  g('reg-submit').disabled = true;
  g('resend').disabled = true;
  g('change-email').disabled = true;
  g('back-login').disabled = true;
  try { await action(); } catch { error(g('reg-status')); }
  finally {
    g('reg-submit').disabled = false;
    g('resend').disabled = false;
    g('change-email').disabled = false;
    g('back-login').disabled = false;
  }
}
if ('${dashboardAfterRegister}') g('login').onsubmit = async event => {
  event.preventDefault();
  const form = g('login');
  const btn = form.querySelector('button[type=submit]');
  btn.disabled = true;
  g('status').textContent = '';
  try {
    const result = await post('/api/password-login', {email:g('email').value,password:g('password').value});
    if (result.ok) {
      g('password').value = '';
      openDashboard();
    } else error(g('status'),result.data.error);
  } catch { error(g('status')); }
  finally { btn.disabled = false; }
};
g('show-register').onclick = () => {
  if (!g('reg-email').value) g('reg-email').value = g('email').value;
  showRegister(true);
};
g('back-login').onclick = () => {
  g('reg-pass').value = g('reg-confirm').value = '';
  if (verifiedOwner) { openDashboard(); return; }
  showRegister(false);
  g('email').focus();
};
g('resend').onclick = () => registerOperation(sendCode);
g('change-email').onclick = () => {
  challenge = '';
  g('reg-email').readOnly = false;
  g('reg-code').required = false;
  g('reg-code').value = '';
  g('code-fields').hidden = true;
  g('reg-status').textContent = '';
  showRegister(true);
};
g('register').onsubmit = event => {
  event.preventDefault();
  const email = g('reg-email').value;
  const password = g('reg-pass').value;
  if (password !== g('reg-confirm').value) {
    g('reg-status').textContent = 'パスワードが一致しません。';
    return;
  }
  return registerOperation(async () => {
    if (!verifiedOwner && !inviteVerified && !challenge) {
      await sendCode();
      return;
    }
    const body = challenge
      ? {action: 'confirm_code', email, password, challenge, code: g('reg-code').value.trim()}
      : {email, password, invite: inviteVerified ? invite : ''};
    const result = await post(regUrl, body);
    if (result.ok) {
      g('reg-pass').value = g('reg-confirm').value = g('reg-code').value = '';
      openDashboard();
    } else {
      error(g('reg-status'), result.data.error);
    }
  });
};
if (verifiedOwner) showRegister(true);
else if (/^[a-f0-9]{64}$/.test(invite)) void checkInvite();
else if (${openRegistration===true}) showRegister(true);
</script></body></html>`;
  return new Response(html, {
    status: 200,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      'Referrer-Policy': 'same-origin',
      'X-Robots-Tag': 'noindex, nofollow, noarchive',
      'Content-Security-Policy': "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
    },
  });
}
