// 管理会計ページを1項目ずつ書き換えるAPIとMCP。仕様は docs/kanri-live-api.md
// 鍵なしで返すのは /live の暗号文だけ。それ以外は、タスクコントロールセンターの鍵が通った時だけ動く。
export const KEY_ID = 'fdb94c1a9255b61f8c72251e0bf29c0bbe66aba321d609665eb59f61ab9fd2ec';
export const PUBLIC_KEY = 'MIIBojANBgkqhkiG9w0BAQEFAAOCAY8AMIIBigKCAYEA3vSO0x0/CMeU6dcs3ZMujass/U1G2QrVrbDhajzhja4krpGYOzXNnD6jVK5VLnLJmISmepaOc2PhdytsZfeG981Krl8AD5Dq1hnow1zsfZXiIIJ/lfW4Veb+QafjgjJVq1I+hjNfRCMI2K0GA2EzcfXjrVyTrTSlGROU8TOujiH61XR0pqOtShGVUweNMkbnNv5KInIPIoCKfeVUqfVwGa+6YtasHdV7ddhWqbMuT8hwxojxYK1EoMAgPNBSdYSBd4xCa6tABBr4Q9uueXwU4Pd1WTccJXcsBDvZ48DVanfVsFswYzT9apLVtX0PqlLqSV4cRCF6ptTRCzJe6WrDoGljA+BauYum1qTcx6WG1EaSDj39OKbox3YCHAGrNNuJoUCYHX6jkdQlIqhTQV1y2IJKzauhKhNKuFPtW6F6EIx/0km9Pzu3Jh9M2qqiZVPN3Z61YpzerfPMrEtAhqQNfIQtprkl54N2hjHUFQDCqsAecnqmMrdNhATvtFKFdk3RAgMBAAE='; // 公開済みの公開鍵（/kanri/kanri-key-bundle.json の publicKey と同じ）
export const PAGE_ORIGIN = 'https://investment-plan-2027-2031.pages.dev';
const TCC = 'https://cloud-local-task-dashboard.pages.dev/api/mcp';

export class Bad extends Error { constructor(status, message, more) { super(message); this.status = status; this.more = more; } }
const bad = (m, status = 422, more) => { throw new Bad(status, m, more); };
const jstDay = (now) => new Date(now + 9 * 36e5).toISOString().slice(0, 10);
const jstIso = (now) => new Date(now + 9 * 36e5).toISOString().slice(0, 19) + '+09:00';

// ---- 書ける項目と決まり
export const FIELDS = ['state', 'next', 'who', 'due', 'link'];
const KINDS = ['bank', 'prop', 'task', 'work'];
const STATES = ['me', 'ai', 'wt', 'new', 'ok', 'no'], WHO = ['太田さん', 'AI', '相手', '担当はまだ'];
const MONEY = /(?:[0-9.,\s〇一二三四五六七八九十百千数]|[()[\]・~〜-])*[0-9〇一二三四五六七八九十百千数](?:[0-9.,\s〇一二三四五六七八九十百千数]|[()[\]・~〜-])*(?:億|兆|万|萬|円|圓|割|%|‰|パーセント|ドル|ユーロ|元|usd|jpy|yen|percent)|[¥$€£]\s*[0-9]/i;
// 自由記述の長い連続数字を拒む。URLでは長いスレッドIDを許し、電話の形だけを拒む。
const LONG_DIGITS = /\p{Nd}{7,}/u;
const LINK_PHONE = /(?<![0-9])(?:0[0-9]{9,10}|0[0-9]{1,4}[-‐−–ー +][0-9]{1,4}[-‐−–ー +][0-9]{4}|\+81[-‐−–ー ]?0?[0-9]{1,4}[-‐−–ー +]?[0-9]{1,4}[-‐−–ー +]?[0-9]{4})(?![0-9])/u;
export function text(v, max, name, deny = []) {
  if (typeof v !== 'string') bad(`${name} は文字で書く`);
  const s = v.normalize('NFC').trim(), w = s.normalize('NFKC');
  if (!s) bad(`${name} が空`);
  if ([...s].length > max) bad(`${name} は${max}文字まで`);
  if (/[<>{}`"\\\p{Cc}\p{Cf}\p{Default_Ignorable_Code_Point}\u2028\u2029]/u.test(s) || /[<>{}`\\]/.test(w)) bad(`${name} に使えない記号がある`);
  if (/https?:|www\.|@|javascript:/i.test(w)) bad(`${name} にリンクやアドレスは書けない。リンクは link に書く`);
  if (/0\d{1,4}[-‐−–ー ]?\d{2,4}[-‐−–ー ]?\d{3,4}/.test(w)) bad(`${name} に電話番号らしい数字がある`);
  if (LONG_DIGITS.test(w)) bad(`${name} に7桁以上の連続数字は書けない`);
  if (MONEY.test(w)) bad(`${name} にお金や率の数字は書けない`);
  for (const d of deny) if (d && w.toLowerCase().includes(String(d).normalize('NFKC').toLowerCase())) bad(`${name} に書けない語がある`);
  return s;
}
export function day(v, now) {
  if (v === '') return '';
  if (typeof v !== 'string' || !/^20\d\d-\d\d-\d\d$/.test(v)) bad('due は 2027-01-31 の形か、空');
  const d = new Date(v + 'T00:00:00Z');
  if (isNaN(d) || d.toISOString().slice(0, 10) !== v) bad('due の日が実在しない');
  if (v < jstDay(now)) bad('due に過ぎた日は書けない');
  return v;
}
export function link(v, deny = []) {
  if (v === '') return '';
  if (!v || typeof v !== 'object' || Array.isArray(v) || Object.keys(v).some((x) => x !== 't' && x !== 'u')) bad('link は {"t":"名前","u":"https://…"} か、空');
  const t = text(v.t, 30, 'link の名前', deny);
  if (typeof v.u !== 'string' || v.u.length > 400 || !/^https:\/\/[a-z0-9.-]+(?::\d+)?(?:[/?#][^\s"'<>\\`\p{Cc}\p{Cf}]*)?$/iu.test(v.u)) bad('link は https だけ。400文字まで');
  let u; try { u = new URL(v.u); } catch { bad('link が読めない'); }
  if (u.protocol !== 'https:' || u.username || u.password || !u.hostname.includes('.')) bad('link は https だけ');
  let plain, linkParts;
  try {
    plain = decodeURIComponent(v.u);
    linkParts = [u.pathname, u.search, u.hash].map((part) => decodeURIComponent(part).normalize('NFKC'));
  } catch { bad('link のURLエンコードが読めない'); }
  if (linkParts.some((part) => LINK_PHONE.test(part))) bad('link に電話番号らしい数字がある');
  if (/[<>"'`\\\p{Cc}\p{Default_Ignorable_Code_Point}]/u.test(plain) || MONEY.test(plain.normalize('NFKC')) || deny.some((d) => d && plain.normalize('NFKC').toLowerCase().includes(String(d).normalize('NFKC').toLowerCase()))) bad('link に書けない語か記号がある');
  return { t, u: v.u };
}
export function check(k, f, v, { now, deny }) {
  if (!FIELDS.includes(f)) bad(`書ける項目は ${FIELDS.join(' ')} だけ`);
  if (f === 'state') return STATES.includes(v) ? v : bad(`state は ${STATES.join(' ')} のどれか`);
  if (f === 'who') return WHO.includes(v) ? v : bad(`who は ${WHO.join('、')} のどれか`);
  if (f === 'due') return day(v, now);
  if (f === 'link') return link(v, deny);
  return text(v, k.startsWith('task:') ? 90 : 40, 'next', deny);
}

// ---- 保存。kanri_base は版に入っている一覧（暗号のまま1行）、kanri_change は変更の記録。記録は足すだけで、消さない
export function store(db, now = () => Date.now()) {
  const all = async (q, ...a) => (await db.prepare(q).bind(...a).all()).results || [];
  const meta = () => openBase(all);
  const item = (M, k) => (typeof k === 'string' && M.items.get(k)) || bad('その行は無い。先に find で k を確かめる', 404);
  const last = async (k, f) => (await all('SELECT n,new FROM kanri_change WHERE k=? AND f=? ORDER BY n DESC LIMIT 1', k, f))[0];
  const view = async (row, fold) => {
    const v = { ...row.base };
    for (const c of await all('SELECT f,new FROM kanri_change WHERE k=? AND n>? ORDER BY n', row.k, fold)) v[c.f] = JSON.parse(c.new);
    return { k: row.k, label: row.label, ...Object.fromEntries(FIELDS.map((f) => [f, v[f] ?? ''])) };
  };
  const add = async (c, prev) => {
    const r = await db.prepare('INSERT INTO kanri_change (k,f,old,new,by_,at,why,undo_of) SELECT ?1,?2,?3,?4,?5,?6,?7,?8 WHERE COALESCE((SELECT MAX(n) FROM kanri_change WHERE k=?1 AND f=?2),0)=?9')
      .bind(c.k, c.f, JSON.stringify(c.old), JSON.stringify(c.new), c.by, jstIso(now()), c.why, c.undo ?? null, prev).run();
    if (r.meta.changes !== 1) bad('同じ時に別の書き換えがあった。いまの値を見てやり直す', 409);
    return Number(r.meta.last_row_id);
  };
  const keys = (o, ok) => { if (!o || typeof o !== 'object' || Array.isArray(o)) bad('中身が無い', 400); const x = Object.keys(o).filter((q) => !ok.includes(q)); if (x.length) bad('知らない項目がある。使えるのは ' + ok.join(' ')); };
  return {
    async find(o) {
      keys(o, ['q', 'k']);
      const M = await meta(), { fold } = M;
      if (o.k !== undefined) return [await view(item(M, o.k), fold)];
      if (typeof o.q !== 'string' || !o.q.trim() || o.q.length > 60) bad('q（探す語）か k を付ける', 400);
      const n = (x) => x.normalize('NFKC').toLowerCase(), q = n(o.q.trim()), rows = [...M.items.values()].filter((r) => n(r.label).includes(q) || r.k.includes(q)).slice(0, 5);
      return Promise.all(rows.map((r) => view(r, fold)));
    },
    async history(k) {
      item(await meta(), k);
      return (await all('SELECT n,f,old,new,by_ AS "by",at,why,undo_of FROM kanri_change WHERE k=? ORDER BY n DESC LIMIT 10', k)).map((c) => ({ ...c, old: JSON.parse(c.old), new: JSON.parse(c.new) }));
    },
    async set(o, by) {
      keys(o, ['k', 'f', 'v', 'why', 'was']);
      const M = await meta(), { fold, deny } = M, row = item(M, o.k);
      if (Array.isArray(row.lock) && row.lock.includes(o.f)) bad('この行のこの項目には、お金の数字が入っているので、ここからは変えられない');
      const v = check(o.k, o.f, o.v, { now: now(), deny }), why = text(o.why, 120, 'why', deny);
      // 番号を先に読む。このあと別の書き換えが入れば、足す時に番号が合わず409になる
      const l = await last(o.k, o.f), was = (await view(row, fold))[o.f];
      if (o.was !== undefined && JSON.stringify(o.was) !== JSON.stringify(was)) bad('いまの値が was と違う', 409, { now: was });
      if (JSON.stringify(was) === JSON.stringify(v)) return { ok: true, n: null, same: true };
      return { ok: true, n: await add({ k: o.k, f: o.f, old: was, new: v, by, why }, l?.n || 0), k: o.k, f: o.f, was, now: v };
    },
    async undo(o, by) {
      keys(o, ['n', 'undo', 'why']);
      const n = o.n ?? o.undo, M = await meta(), why = text(o.why, 120, 'why', M.deny);
      const c = Number.isInteger(n) ? (await all('SELECT * FROM kanri_change WHERE n=?', n))[0] : null;
      if (!c) bad('その番号の書き換えは無い', 404);
      item(M, c.k);
      if ((await last(c.k, c.f)).n !== c.n) bad('この項目には、もっと新しい書き換えがある', 409);
      return { ok: true, n: await add({ k: c.k, f: c.f, old: JSON.parse(c.new), new: JSON.parse(c.old), by, why, undo: c.n }, c.n), k: c.k, f: c.f, was: JSON.parse(c.new), now: JSON.parse(c.old) };
    },
    async live() {
      const { fold } = await meta();
      const items = (await all('SELECT k,f,new,n,at FROM kanri_change WHERE n IN (SELECT MAX(n) FROM kanri_change WHERE n>? GROUP BY k,f) ORDER BY n', fold)).map((c) => ({ k: c.k, f: c.f, v: JSON.parse(c.new), n: c.n, at: c.at }));
      return { n: items.at(-1)?.n ?? fold, items };
    },
  };
}

// ---- 暗号。閲覧キーで開ける鍵だけが読める
const b64 = (b) => { let s = ''; for (const x of new Uint8Array(b)) s += String.fromCharCode(x); return btoa(s); };
const bin = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const hex = async (b) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', b))].map((x) => x.toString(16).padStart(2, '0')).join('');
export async function seal(value, pub = PUBLIC_KEY, keyId = KEY_ID, schema = 'kanri-live-v1') {
  // 乱数を混ぜ、長さを4KBごとにそろえる。sha256や長さから、中身を言い当てられないようにする
  const enc = new TextEncoder(), salt = b64(crypto.getRandomValues(new Uint8Array(24))), size = enc.encode(JSON.stringify({ ...value, salt, pad: '' })).length;
  const data = enc.encode(JSON.stringify({ ...value, salt, pad: ' '.repeat((4096 - (size % 4096)) % 4096) })), sha256 = await hex(data), iv = crypto.getRandomValues(new Uint8Array(12));
  const rsa = await crypto.subtle.importKey('spki', bin(pub), { name: 'RSA-OAEP', hash: 'SHA-256' }, false, ['encrypt']);
  const raw = crypto.getRandomValues(new Uint8Array(32)), key = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt']);
  const wrappedKey = b64(await crypto.subtle.encrypt({ name: 'RSA-OAEP' }, rsa, raw));
  const cipher = b64(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(`${schema}|${keyId}|${sha256}`) }, key, data));
  raw.fill(0);
  return { schema, keyId, sha256, wrappedKey, iv: b64(iv), cipher };
}

// 一覧を受け取るための鍵の組。このWorkerが自分で作り、秘密のほうはD1から外へ出さない。渡す側は /pub の公開鍵で包み、kanri_base の base の行に入れる
export async function transport(db) {
  const get = async () => (await db.prepare("SELECT body FROM kanri_base WHERE id='key'").bind().all()).results[0];
  let row = await get();
  if (!row) {
    const k = await crypto.subtle.generateKey({ name: 'RSA-OAEP', modulusLength: 3072, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['encrypt', 'decrypt']);
    const pub = await crypto.subtle.exportKey('spki', k.publicKey);
    await db.prepare("INSERT OR IGNORE INTO kanri_base (id,body) VALUES ('key',?)").bind(JSON.stringify({ keyId: await hex(pub), pub: b64(pub), prv: b64(await crypto.subtle.exportKey('pkcs8', k.privateKey)) })).run();
    row = await get();
  }
  return JSON.parse(row.body);
}
let base = { sha256: '', v: null };
async function openBase(all) {
  const R = Object.fromEntries((await all('SELECT id,body FROM kanri_base')).map((r) => [r.id, JSON.parse(r.body)])), p = R.base, t = R.key;
  if (!p || !t || p.schema !== 'kanri-base-v1' || p.keyId !== t.keyId) throw new Error('base');
  if (base.sha256 === p.sha256 && base.keyId === p.keyId) return base.v;
  const prv = await crypto.subtle.importKey('pkcs8', bin(t.prv), { name: 'RSA-OAEP', hash: 'SHA-256' }, false, ['decrypt']);
  const key = await crypto.subtle.importKey('raw', await crypto.subtle.decrypt({ name: 'RSA-OAEP' }, prv, bin(p.wrappedKey)), 'AES-GCM', false, ['decrypt']);
  const data = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bin(p.iv), additionalData: new TextEncoder().encode(`kanri-base-v1|${p.keyId}|${p.sha256}`) }, key, bin(p.cipher));
  if (await hex(data) !== p.sha256) throw new Error('base');
  const j = JSON.parse(new TextDecoder().decode(data));
  const v = { fold: Number(j.fold) || 0, deny: Array.isArray(j.deny) ? j.deny : [], items: new Map(j.items.filter((r) => KINDS.includes(r.k.split(':')[0])).map((r) => [r.k, r])) };
  base = { sha256: p.sha256, keyId: p.keyId, v };
  return v;
}

// ---- 鍵。新しい鍵は作らず、タスクコントロールセンターに聞く。通った鍵は、そのままでは持たず、1分だけ印を覚える
const seen = new Map();
export async function allowed(request, ask = fetch, now = Date.now()) {
  const m = (request.headers.get('Authorization') || '').match(/^Bearer ([\x21-\x7e]{24,512})$/);
  if (!m) return 401;
  const h = await hex(new TextEncoder().encode(m[1]));
  if ((seen.get(h) || 0) > now) return 200;
  let r; try { r = await ask(TCC, { method: 'POST', headers: { Authorization: 'Bearer ' + m[1], 'Content-Type': 'application/json' }, body: '{"jsonrpc":"2.0","id":1,"method":"ping"}', redirect: 'manual' }); } catch { return 503; }
  if (r.status === 401 || r.status === 403) return 403;
  const j = r.status === 200 ? await r.json().catch(() => null) : null;
  if (!j || j.id !== 1 || j.error || !('result' in j)) return 503;
  if (seen.size > 50) seen.clear();
  seen.set(h, now + 60000);
  return 200;
}

export const TOOLS = [
  { name: 'kanri_find', description: '管理会計ページの行を探す。q=銀行名、物件名、作業名の一部（5件まで）か、k=行の番号。', inputSchema: { type: 'object', properties: { q: { type: 'string' }, k: { type: 'string' } }, additionalProperties: false } },
  { name: 'kanri_set', description: '1項目だけ書き換える。f: state(me ai wt new ok no) / next(40字、taskは90字) / who(太田さん AI 相手 担当はまだ) / due(YYYY-MM-DDか空) / link({t,u}か空)。お金の数字は書けない。was に見た値を付けると、ほかの書き換えとぶつからない。', inputSchema: { type: 'object', properties: { k: { type: 'string' }, f: { type: 'string', enum: FIELDS }, v: {}, why: { type: 'string', description: '何を見て決めたか' }, was: {} }, required: ['k', 'f', 'v', 'why'], additionalProperties: false } },
  { name: 'kanri_undo', description: '書き換えを番号 n で元に戻す。', inputSchema: { type: 'object', properties: { n: { type: 'integer' }, why: { type: 'string' } }, required: ['n', 'why'], additionalProperties: false } },
];
const out = (o, status = 200, more = {}) => new Response(o === null ? null : JSON.stringify(o), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...more } });
const body = async (request, max) => {
  if (!(request.headers.get('Content-Type') || '').startsWith('application/json')) bad('application/json で送る', 415);
  const s = await request.text(); if (s.length > max) bad('大きすぎる', 413);
  try { return JSON.parse(s); } catch { return bad('JSONが読めない', 400); }
};
async function rpc(S, m, by) {
  if (!m || typeof m !== 'object' || Array.isArray(m) || m.jsonrpc !== '2.0' || typeof m.method !== 'string') return out({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'invalid request' } }, 400);
  const id = m.id ?? null, ok = (result) => out({ jsonrpc: '2.0', id, result }), p = m.params || {};
  if (m.method.startsWith('notifications/')) return out(null, 202);
  if (m.method === 'initialize') return ok({ protocolVersion: p.protocolVersion === '2025-03-26' ? '2025-03-26' : '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'kanri-live', version: '1.0.0' } });
  if (m.method === 'ping') return ok({});
  if (m.method === 'tools/list') return ok({ tools: TOOLS });
  if (m.method !== 'tools/call') return out({ jsonrpc: '2.0', id, error: { code: -32601, message: 'method not found' } });
  const f = new Map([['kanri_find', (a) => S.find(a)], ['kanri_set', (a) => S.set(a, by)], ['kanri_undo', (a) => S.undo(a, by)]]).get(p.name);
  if (!f) return out({ jsonrpc: '2.0', id, error: { code: -32602, message: 'unknown tool' } });
  try { return ok({ content: [{ type: 'text', text: JSON.stringify(await f(p.arguments || {})) }], isError: false }); }
  catch (e) { if (!(e instanceof Bad)) throw e; return ok({ content: [{ type: 'text', text: JSON.stringify({ ok: false, error: e.message, ...e.more }) }], isError: true }); }
}

export async function handle(request, env, ask = fetch) {
  const u = new URL(request.url), origin = request.headers.get('Origin'), S = store(env.DB);
  if (u.pathname === '/live') {
    const cors = { 'Access-Control-Allow-Origin': PAGE_ORIGIN, Vary: 'Origin' };
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: { ...cors, 'Access-Control-Allow-Methods': 'GET', 'Access-Control-Max-Age': '600' } });
    if (request.method !== 'GET') return out({ error: 'method' }, 405, cors);
    try { return out(await seal(await S.live(), env.TEST_PUB, env.TEST_KID), 200, cors); } catch { return out({ error: 'unavailable' }, 503, cors); }
  }
  if (u.pathname === '/pub' && request.method === 'GET') {
    try { const { keyId, pub } = await transport(env.DB); return out({ keyId, pub }); } catch { return out({ error: 'unavailable' }, 503); }
  }
  if (u.pathname !== '/item' && u.pathname !== '/mcp') return out({ error: 'not found' }, 404);
  if (origin) return out({ error: 'origin' }, 403);
  const a = await allowed(request, ask);
  if (a !== 200) return out({ error: a === 503 ? 'auth unavailable' : 'authentication required' }, a, { 'WWW-Authenticate': 'Bearer' });
  const by = (request.headers.get('X-TCC-Agent') || '').replace(/[^a-z0-9_.-]/gi, '').slice(0, 40) || 'agent';
  try {
    if (u.pathname === '/mcp') return request.method === 'POST' ? await rpc(S, await body(request, 8000), by) : out({ error: 'POST only' }, 405, { Allow: 'POST' });
    if (request.method === 'GET') {
      const q = Object.fromEntries(u.searchParams);
      return out(q.history !== undefined ? await S.history(q.history) : await S.find(q));
    }
    if (request.method !== 'POST') return out({ error: 'method' }, 405);
    const o = await body(request, 4000);
    return out(o && typeof o === 'object' && 'undo' in o ? await S.undo(o, by) : await S.set(o, by));
  } catch (e) {
    if (e instanceof Bad) return out({ ok: false, error: e.message, ...e.more }, e.status);
    return out({ ok: false, error: 'unavailable' }, 503);
  }
}
export default { fetch: (request, env) => handle(request, { DB: env.DB }) };
