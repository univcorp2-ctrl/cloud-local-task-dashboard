// @vitest-environment node
import { readFileSync } from 'node:fs';
import { createHash, generateKeyPairSync, privateDecrypt, constants, createDecipheriv } from 'node:crypto';
import { createRequire } from 'node:module';
import { beforeEach, describe, expect, it } from 'vitest';
import { handle, seal, KEY_ID, PUBLIC_KEY, PAGE_ORIGIN, TOOLS } from '../../../workers/kanri-live/index.js';

const { DatabaseSync } = createRequire(import.meta.url)('node:sqlite');
const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 3072 });
const der = publicKey.export({ type: 'spki', format: 'der' }), kid = createHash('sha256').update(der).digest('hex');
const KEY = 'k'.repeat(40), H = 'https://kanri-live.test';
const soon = new Date(Date.now() + 40 * 864e5).toISOString().slice(0, 10);
let db, env, asked, gate = null, viewed = null;
const d1 = (s) => ({ prepare: (q) => { const st = s.prepare(q); const mk = (a) => { const v = a.map((x) => (typeof x === 'boolean' ? Number(x) : x)); return { bind: (...b) => mk(b), all: async () => { const results = st.all(...v); if (viewed) await viewed(q); return { results }; }, run: async () => { if (gate) await gate(); const x = st.run(...v); return { meta: { changes: Number(x.changes), last_row_id: x.lastInsertRowid } }; } }; }; return mk([]); } });
const ask = async (_u, o) => { asked += 1; const ok = o.headers.Authorization === 'Bearer ' + KEY; return new Response(JSON.stringify(ok ? { jsonrpc: '2.0', id: 1, result: {} } : { jsonrpc: '2.0', id: null, error: { code: -32001 } }), { status: ok ? 200 : 403 }); };
const call = async (method, path, body, h = {}) => { const r = await handle(new Request(H + path, { method, headers: { Authorization: 'Bearer ' + KEY, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), 'X-TCC-Agent': 'test-ai', ...h }, body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body) }), env, ask); const t = await r.text(); return { s: r.status, t, j: t ? JSON.parse(t) : null, h: r.headers }; };
const set = (k, f, v, more = {}) => call('POST', '/item', { k, f, v, why: '試験で書き換える', ...more });
const mcp = async (name, args) => { const r = await call('POST', '/mcp', { jsonrpc: '2.0', id: 7, method: 'tools/call', params: { name, arguments: args } }); return { ...r, e: r.j.result?.isError, o: r.j.result && JSON.parse(r.j.result.content[0].text) }; };
const open = (p) => { const k = privateDecrypt({ key: privateKey, padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256' }, Buffer.from(p.wrappedKey, 'base64')), c = Buffer.from(p.cipher, 'base64'), d = createDecipheriv('aes-256-gcm', k, Buffer.from(p.iv, 'base64')); d.setAAD(Buffer.from(`kanri-live-v1|${p.keyId}|${p.sha256}`)); d.setAuthTag(c.subarray(-16)); const b = Buffer.concat([d.update(c.subarray(0, -16)), d.final()]); expect(createHash('sha256').update(b).digest('hex')).toBe(p.sha256); return JSON.parse(b); };

const B = { state: 'me', next: '見本の書類をそろえる', who: '太田さん', due: '', link: '' };
const ITEMS = [{ k: 'bank:mihon', label: '見本銀行 山田町支店', base: B }, { k: 'task:t1', label: '見本の作業', base: B }, ...Array.from({ length: 8 }, (_, n) => ({ k: 'prop:p' + n, label: '見本物件' + n, base: B }))];
const setBase = async (more = {}) => { const t = JSON.parse(await (await handle(new Request(H + '/pub'), env, ask)).text()); expect(Object.keys(t).sort()).toEqual(['keyId', 'pub']); db.prepare("INSERT OR REPLACE INTO kanri_base VALUES ('base',?)").run(JSON.stringify(await seal({ fold: 0, deny: ['ひみつの語'], items: ITEMS, ...more }, t.pub, t.keyId, 'kanri-base-v1'))); };
beforeEach(async () => {
  const s = new DatabaseSync(':memory:'); s.exec(readFileSync(new URL('../../../workers/kanri-live/schema.sql', import.meta.url), 'utf8'));
  db = s; asked = 0; gate = null; viewed = null; env = { DB: d1(s), TEST_PUB: der.toString('base64'), TEST_KID: kid };
  await setBase();
});

describe('鍵', () => {
  it('公開鍵の番号が合う', () => expect(createHash('sha256').update(Buffer.from(PUBLIC_KEY, 'base64')).digest('hex')).toBe(KEY_ID));
  it.each([[{ Authorization: '' }, 401], [{ Authorization: 'Bearer short' }, 401], [{ Authorization: 'Bearer ' + 'x'.repeat(40) }, 403], [{ Authorization: 'Basic ' + 'k'.repeat(40) }, 401]])('鍵なし、違う鍵では読めず書けない %#', async (h, st) => {
    const rs = [await call('GET', '/item?q=' + encodeURIComponent('見本'), undefined, h), await call('GET', '/item?history=bank:mihon', undefined, h), await call('POST', '/item', { k: 'bank:mihon', f: 'state', v: 'wt', why: 'だめ' }, h), await call('POST', '/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/list' }, h), await call('POST', '/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'kanri_find', arguments: { q: '見本' } } }, h)];
    for (const r of rs) { expect(r.s).toBe(st); expect(r.t).not.toMatch(/見本|mihon/); }
    expect(db.prepare('SELECT count(*) c FROM kanri_change').get().c).toBe(0);
  });
  it('鍵を聞く先が落ちていれば閉じる', async () => { const r = await handle(new Request(H + '/item?q=a', { headers: { Authorization: 'Bearer ' + 'z'.repeat(40) } }), env, async () => { throw new Error('x'); }); expect(r.status).toBe(503); });
  it('鍵を聞く先が200でも、答えの形が違えば閉じる', async () => { const r = await handle(new Request(H + '/item?q=a', { headers: { Authorization: 'Bearer ' + 'y'.repeat(40) } }), env, async () => new Response('<html>')); expect(r.status).toBe(503); });
  it('ほかのサイトからは書けない', async () => expect((await set('bank:mihon', 'state', 'wt'), await call('POST', '/item', { k: 'bank:mihon', f: 'state', v: 'ok', why: 'x' }, { Origin: 'https://evil.example' })).s).toBe(403));
});

describe('決まり', () => {
  const good = [['state', 'wt'], ['next', '1/19の面談までに資料を3点そろえる'], ['who', 'AI'], ['next', '1/19（火）13時の面談の資料をそろえる'], ['next', '通帳3点と決算書5点を送る'], ['link', { t: 'メール', u: 'https://mail.google.com/mail/?authuser=x#all?compose=thread-f:1885880416696633956%2Bmsg-a:r4069019961555875326' }], ['due', soon], ['due', ''], ['link', { t: '記録', u: 'https://example.com/a?b=1#c' }], ['link', '']];
  it.each(good)('通る %s %j', async (f, v) => { const r = await set('bank:mihon', f, v); expect(r.s).toBe(200); expect(r.j.ok).toBe(true); });
  const ng = [['state', 'late'], ['state', ['me']], ['who', '山田様'], ['next', ''], ['next', '  '], ['next', 5], ['next', 'あ'.repeat(41)], ['next', '<img src=x onerror=alert(1)>'], ['next', '＜b＞'], ['next', 'a\nb'], ['next', 'a\u202eb'], ['next', '`x`'], ['next', 'https://example.com'], ['next', 'a@example.com'], ['next', '03-1234-5678に電話'], ['next', '09012345678'], ['next', '1,000万円で頼む'], ['next', '１０００万'], ['next', '金利3.5％'], ['next', '二千万円'], ['next', '¥500'], ['next', '2億'], ['next', '500\uFE0F万円'], ['next', '7\uFE0F%'], ['next', '500(万円)'], ['next', '6500萬円'], ['next', '3割'], ['next', '500ドル'], ['next', '€500'], ['next', '1兆'], ['next', '数百万円'], ['next', '"onx='], ['next', 'ひみつの語を書く'], ['due', '2020-01-01'], ['due', '2027-02-30'], ['due', '1/19'], ['due', null], ['link', 'https://example.com'], ['link', { t: 'x', u: 'http://example.com' }], ['link', { t: 'x', u: 'javascript:alert(1)' }], ['link', { t: 'x', u: 'https://a:b@example.com/' }], ['link', { t: 'x', u: 'https://example.com/"onclick=' }], ['link', { t: 'x', u: 'https://example.com/ a' }], ['link', { t: '<b>', u: 'https://example.com/' }], ['link', { t: 'x', u: 'https://example.com/?x=500万円' }], ['link', { t: 'x', u: 'https://example.com/?x=' + encodeURIComponent('500万円') }], ['link', { t: 'x', u: 'https://example.com/%3Cscript%3E' }], ['link', { t: 'x', u: 'https://example.com/?q=' + encodeURIComponent('ひみつの語') }], ['link', { t: 'x', u: 'https://example.com/', z: 1 }], ['link', { t: 'x', u: 'https://example.com/' + 'a'.repeat(400) }], ['kin', '1'], ['base', 'x'], ['__proto__', 'x']];
  it.each(ng)('断る %s %j', async (f, v) => { const r = await set('bank:mihon', f, v); expect(r.s).toBe(422); expect(db.prepare('SELECT count(*) c FROM kanri_change').get().c).toBe(0); });
  it('無い行、余分な項目、理由なし、大きすぎ、JSONでない', async () => {
    expect((await set('bank:nai', 'state', 'wt')).s).toBe(404); expect((await set('toString', 'state', 'wt')).s).toBe(404); expect((await set('bank:mihon', 'state', 'wt', { x: 1 })).s).toBe(422);
    expect((await call('POST', '/item', { k: 'bank:mihon', f: 'state', v: 'wt' })).s).toBe(422); expect((await call('POST', '/item', '"' + 'a'.repeat(5000) + '"')).s).toBe(413); expect((await call('POST', '/item', '{')).s).toBe(400);
    expect((await call('POST', '/item', { k: 'bank:mihon', f: 'state', v: 'wt', why: '2,000万円' })).s).toBe(422);
  });
  it('お金の数字が入っている項目は変えられない', async () => { await setBase({ items: [{ ...ITEMS[0], lock: ['next'] }] }); expect((await set('bank:mihon', 'next', '見本')).s).toBe(422); expect((await set('bank:mihon', 'state', 'wt')).s).toBe(200); });
  it('taskの次の一手は90文字まで', async () => { expect((await set('task:t1', 'next', 'あ'.repeat(90))).s).toBe(200); expect((await set('task:t1', 'next', 'あ'.repeat(91))).s).toBe(422); });
});

describe('入力追加ガードと公開鍵の再利用', () => {
  it('7桁以上の連続数字を拒み、短い数字・日付・戸数は通す', async () => {
    for (const v of ['1234567', '１２３４５６７８']) expect((await set('bank:mihon', 'next', v)).s).toBe(422);
    expect((await set('bank:mihon', 'state', 'wt', { why: '1234567' })).s).toBe(422);
    expect(db.prepare('SELECT count(*) c FROM kanri_change').get().c).toBe(0);
    for (const v of ['123456', '3.5', '1/10', '6戸']) expect((await set('bank:mihon', 'next', v)).s).toBe(200);
  });
  it('リンクのパス・クエリ・フラグメントの電話番号を拒む', async () => {
    for (const u of ['https://example.com/03-0000-0000', 'https://example.com/?tel=09000000000', 'https://example.com/?tel=03%2D0000%2D0000', 'https://example.com/#tel=03+0000+0000', 'https://example.com/?tel=%2B81-90-0000-0000', 'https://example.com/?tel=' + encodeURIComponent('０３－００００－００００')]) expect((await set('bank:mihon', 'link', { t: '見本', u })).s).toBe(422);
    expect(db.prepare('SELECT count(*) c FROM kanri_change').get().c).toBe(0);
    for (const u of ['https://example.com/2027/1/10', 'https://example.com/?id=123456789012345678', 'https://example.com/?q=6']) expect((await set('bank:mihon', 'link', { t: '見本', u })).s).toBe(200);
  });
  it('/pubを2回読んでも既存鍵の行を再作成しない', async () => {
    const keyRow = () => db.prepare("SELECT body FROM kanri_base WHERE id='key'").get().body;
    const prior = createHash('sha256').update(keyRow()).digest('hex');
    const before = db.prepare("SELECT count(*) c FROM kanri_base WHERE id='key'").get().c;
    const a = await call('GET', '/pub', undefined, { Authorization: '' }), b = await call('GET', '/pub', undefined, { Authorization: '' });
    expect([a.s,b.s]).toEqual([200,200]); expect(a.j).toEqual(b.j); expect(Object.keys(a.j).sort()).toEqual(['keyId','pub']);
    expect(createHash('sha256').update(keyRow()).digest('hex')).toBe(prior);
    expect(db.prepare("SELECT count(*) c FROM kanri_base WHERE id='key'").get().c).toBe(before); expect(before).toBe(1);
  });
});

describe('書き換えと戻し', () => {
  it('変えて、記録が残り、戻せる', async () => {
    const a = await set('bank:mihon', 'state', 'wt', { was: 'me' }); expect(a.j).toMatchObject({ was: 'me', now: 'wt', n: 1 });
    expect((await call('GET', '/item?k=bank:mihon')).j[0]).toMatchObject({ state: 'wt', next: '見本の書類をそろえる' });
    expect((await set('bank:mihon', 'state', 'wt')).j.same).toBe(true);
    const c = await set('bank:mihon', 'state', 'ok', { was: 'me' }); expect(c.s).toBe(409); expect(c.j.now).toBe('wt');
    await set('bank:mihon', 'state', 'ok'); expect((await call('POST', '/item', { undo: 1, why: '戻す' })).s).toBe(409);
    await call('POST', '/item', { undo: 2, why: '戻す' }); const u = await call('POST', '/item', { undo: 3, why: 'もう1度戻す' }); expect(u.j.now).toBe('ok');
    const h = (await call('GET', '/item?history=bank:mihon')).j; expect(h).toHaveLength(4); expect(h.at(-1)).toMatchObject({ n: 1, f: 'state', old: 'me', new: 'wt', by: 'test-ai', why: '試験で書き換える' }); expect(h[0].at).toMatch(/\+09:00$/);
  });
  it('版に入っていたお金の文にも戻せる', async () => { await setBase({ items: [{ ...ITEMS[0], base: { ...B, next: '100万円の見本' } }] }); await set('bank:mihon', 'next', '見本'); expect((await call('POST', '/item', { undo: 1, why: '戻す' })).j.now).toBe('100万円の見本'); });
  it('探すと5件まで、短い', async () => { const r = await call('GET', '/item?q=' + encodeURIComponent('見本')); expect(r.j).toHaveLength(5); expect((await call('GET', '/item?q=' + encodeURIComponent('山田町'))).t.length).toBeLessThan(200); expect((await call('GET', '/item')).s).toBe(400); expect((await call('GET', '/item?q=%25')).j).toHaveLength(0); });
});

describe('鍵なしで読める暗号文', () => {
  it('項目の文字が出ず、正しい鍵で開ける', async () => {
    await set('bank:mihon', 'next', '見本の次の一手'); await set('bank:mihon', 'state', 'wt'); await set('bank:mihon', 'state', 'ok');
    const r = await call('GET', '/live', undefined, { Authorization: '' }); expect(r.s).toBe(200); expect(r.t).not.toMatch(/見本|mihon|"k"|"v"|"items"|"why"/); expect(Object.keys(r.j).sort()).toEqual(['cipher', 'iv', 'keyId', 'schema', 'sha256', 'wrappedKey']);
    expect(r.h.get('Access-Control-Allow-Origin')).toBe(PAGE_ORIGIN);
    const v = open(r.j); expect(v.n).toBe(3); expect(v.items.map((x) => [x.k, x.f, x.v])).toEqual([['bank:mihon', 'next', '見本の次の一手'], ['bank:mihon', 'state', 'ok']]); expect(Object.keys(v.items[0]).sort()).toEqual(['at', 'f', 'k', 'n', 'v']);
  });
  it('版に入った分は出ない', async () => { await set('bank:mihon', 'state', 'wt'); await setBase({ fold: 1 }); const v = open((await call('GET', '/live')).j); expect(v).toMatchObject({ n: 1, items: [] }); });
  it('表が無ければ503で、中身を言わない', async () => { env.DB = d1(new DatabaseSync(':memory:')); const r = await call('GET', '/live'); expect(r.s).toBe(503); expect(r.t).toBe('{"error":"unavailable"}'); expect((await call('GET', '/item?q=a')).s).toBe(503); });
  it('書き込みは受けない', async () => { expect((await call('POST', '/live', {})).s).toBe(405); expect((await call('GET', '/x')).s).toBe(404); });
});

describe('ぶつかった時', () => {
  const other = (v) => db.prepare("INSERT INTO kanri_change (k,f,old,new,by_,at,why) VALUES ('bank:mihon','state','\"me\"',?,'別のAI','x','x')").run(JSON.stringify(v));
  it.each([['番号を読んだ直後', /ORDER BY n DESC LIMIT 1/], ['いまの値を読んだ直後', /SELECT f,new FROM/]])('%sに別の書き換えが入れば409で、消えない', async (_n, re) => {
    let once = true; viewed = async (q) => { if (once && re.test(q)) { once = false; other('ai'); } };
    const r = await set('bank:mihon', 'state', 'wt'); expect(r.s).toBe(409); viewed = null; expect((await call('GET', '/item?k=bank:mihon')).j[0].state).toBe('ai');
  });
  it('足す直前に入っても409、同時の set と undo は片方だけ通る', async () => {
    let once = true; gate = async () => { if (once) { once = false; other('ai'); } }; expect((await set('bank:mihon', 'state', 'wt')).s).toBe(409); gate = null;
    const a = await set('bank:mihon', 'state', 'ok'); const rs = await Promise.all([set('bank:mihon', 'state', 'no'), call('POST', '/item', { undo: a.j.n, why: '戻す' })]); expect(rs.map((r) => r.s).sort()).toEqual([200, 409]);
  });
  it('返す番号は、自分が足した番号', async () => { const a = await Promise.all([set('bank:mihon', 'state', 'wt'), set('bank:mihon', 'who', 'AI'), set('task:t1', 'who', 'AI')]); for (const r of a) expect(db.prepare('SELECT k,f FROM kanri_change WHERE n=?').get(r.j.n)).toMatchObject({ k: r.j.k, f: r.j.f }); });
});

describe('一覧の置き方', () => {
  it('D1の中でも、一覧は暗号のまま。/pub は秘密の鍵を返さない', async () => { const all = JSON.stringify(db.prepare("SELECT body FROM kanri_base WHERE id='base'").all()); expect(all).not.toMatch(/見本|mihon/); const r = await call('GET', '/pub', undefined, { Authorization: '' }); expect(r.t).not.toMatch(/prv/); const a = r.j.keyId; expect((await call('GET', '/pub')).j.keyId).toBe(a); });
  it('一覧が壊れていたら止まる', async () => { const o = JSON.parse(db.prepare("SELECT body FROM kanri_base WHERE id='base'").get().body); o.sha256 = 'a'.repeat(64); db.prepare("UPDATE kanri_base SET body=? WHERE id='base'").run(JSON.stringify(o)); expect((await call('GET', '/item?q=a')).s).toBe(503); expect((await call('GET', '/live')).s).toBe(503); });
});

describe('暗号文から言い当てられない', () => {
  it('同じ中身でも、sha256と暗号文は毎回変わり、長さは少しの差では変わらない', async () => {
    await set('bank:mihon', 'state', 'wt'); const a = (await call('GET', '/live')).j, b = (await call('GET', '/live')).j; expect(a.sha256).not.toBe(b.sha256); expect(a.cipher).not.toBe(b.cipher);
    await set('bank:mihon', 'next', '見本の長めの一手をここに書いてみる'); expect((await call('GET', '/live')).j.cipher.length).toBe(a.cipher.length);
  });
  it('MCPの書き換えと戻しも、鍵が違えば記録が増えない', async () => { for (const h of [{ Authorization: '' }, { Authorization: 'Bearer ' + 'w'.repeat(40) }]) for (const [name, args] of [['kanri_set', { k: 'bank:mihon', f: 'state', v: 'wt', why: 'x' }], ['kanri_undo', { n: 1, why: 'x' }]]) expect((await call('POST', '/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }, h)).s).toBeGreaterThanOrEqual(401); expect(db.prepare('SELECT count(*) c FROM kanri_change').get().c).toBe(0); });
});

describe('MCP', () => {
  it('つなぐ、一覧、探す、変える、戻す', async () => {
    expect((await call('POST', '/mcp', { jsonrpc: '2.0', id: 1, method: 'initialize', params: {} })).j.result.serverInfo.name).toBe('kanri-live');
    expect((await call('POST', '/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/list' })).j.result.tools).toHaveLength(TOOLS.length); expect((await call('POST', '/mcp', { jsonrpc: '2.0', method: 'notifications/initialized' })).s).toBe(202);
    expect((await mcp('kanri_find', { q: '見本銀行' })).o[0].k).toBe('bank:mihon');
    const a = await mcp('kanri_set', { k: 'bank:mihon', f: 'due', v: soon, why: '試験' }); expect(a.o).toMatchObject({ ok: true, was: '', now: soon });
    expect((await mcp('kanri_undo', { n: a.o.n, why: '戻す' })).o.now).toBe('');
    const b = await mcp('kanri_set', { k: 'bank:mihon', f: 'next', v: '100万円', why: '試験' }); expect(b.e).toBe(true); expect(b.o.ok).toBe(false);
    expect((await call('POST', '/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'constructor' } })).j.error.code).toBe(-32602);
  });
});

describe('AIへの指示', () => {
  const PG = { Authorization: '', Origin: PAGE_ORIGIN }, rid = () => crypto.randomUUID();
  const live = async () => open((await call('GET', '/live', undefined, PG)).j);
  const say = async (o, tk, h = PG) => { const v = await live(); return call('POST', '/say', { tk: tk ?? v.tk, ...('n' in o ? { e: v.asks.find((a) => a.n === o.n)?.e ?? 0 } : {}), ...o }, h); };
  let run; const ans = async (o) => { const x = await call('POST', '/ask', { ...(o.run === undefined && run && o.n ? { run } : {}), ...o }); if (x.j?.run) run = x.j.run; return x; };
  beforeEach(() => { run = undefined; });
  const cnt = () => db.prepare('SELECT count(*) c FROM kanri_ask').get().c;
  it('書く、受け取る、進める、聞く、返事、終わるまでが、画面に戻る', async () => {
    const s = await say({ k: 'bank:mihon', t: '見本の書類を\nそろえて', rid: rid() });
    expect(s.s).toBe(200); expect(s.j).toMatchObject({ ok: true, n: 1, st: 'new' }); expect(s.t).not.toMatch(/見本/);
    expect((await live()).poll).toBe('');
    const g = (await call('GET', '/ask')).j; expect(g).toHaveLength(1); expect(g[0]).toMatchObject({ n: 1, k: 'bank:mihon', l: '見本銀行 山田町支店', t: '見本の書類を\nそろえて', st: 'new', turn: 0 });
    expect((await live()).poll).toBe(''); await call('GET', '/ask', undefined, { 'X-TCC-Agent': 'kanri-inbox' }); expect((await live()).poll).toMatch(/^20/);
    expect((await ans({ n: 1, st: 'got' })).s).toBe(200); expect((await ans({ n: 1, st: 'got' })).s).toBe(409);
    expect((await ans({ n: 1, st: 'go' })).s).toBe(200); expect((await ans({ n: 1, st: 'go' })).s).toBe(409);
    expect((await say({ n: 1, x: true })).s).toBe(409);
    expect((await ans({ n: 1, st: 'wait', note: '2,000万円で出してよいか' })).s).toBe(200); expect((await call('GET', '/ask')).j).toEqual([]);
    expect((await ans({ n: 1, st: 'ok', note: '終わった' })).s).toBe(409);
    expect((await say({ n: 1, re: 'よい' })).s).toBe(200);
    const b = (await call('GET', '/ask')).j[0]; expect(b).toMatchObject({ st: 're', re: 'よい' }); expect(b.turn).toBeGreaterThan(0);
    await ans({ n: 1, st: 'go' }); expect((await ans({ n: 1, st: 'ok', note: '下書きを作った', link: { t: '記録', u: 'https://example.com/a' } })).s).toBe(200);
    expect((await live()).asks[0]).toMatchObject({ n: 1, st: 'ok', note: '下書きを作った', link: { u: 'https://example.com/a' } });
    expect((await call('GET', '/ask')).j).toEqual([]);
  });
  it('券が無い、違う、切れた、直した、では書けない', async () => {
    const { tk } = await live(), [e, m] = tk.split('.'), o = { k: 'all', t: '見本', rid: rid() };
    for (const t of ['', 'x', undefined === 1, (Number(e) - 36e5) + '.' + m, (Number(e) + 1) + '.' + m, e + '.' + 'A'.repeat(43) + '=', KEY]) expect((await say(o, t)).s).toBe(401);
    expect(cnt()).toBe(0); expect((await say(o, tk)).s).toBe(200);
  });
  it('ほかのサイトからは書けず、券で行の書き換えや一覧の読み取りはできない', async () => {
    const { tk } = await live(), o = { k: 'all', t: '見本', rid: rid() };
    expect((await say(o, tk, { Authorization: '', Origin: 'https://evil.example' })).s).toBe(403); expect((await say(o, tk, { Authorization: '' })).s).toBe(403);
    for (const [a, b, c] of [['GET', '/ask'], ['POST', '/ask', { n: 1, st: 'go' }], ['POST', '/item', { k: 'bank:mihon', f: 'state', v: 'ok', why: 'x' }]]) expect((await call(a, b, c, { Authorization: 'Bearer ' + tk })).s).toBeGreaterThan(400);
    for (const h of [{ Authorization: '' }, { Authorization: 'Bearer ' + 'x'.repeat(40) }]) expect([401, 403]).toContain((await call('GET', '/ask', undefined, h)).s);
    expect(cnt()).toBe(0);
  });
  it('OPTIONSは通り、GETは断る', async () => { expect((await call('OPTIONS', '/say', undefined, PG)).s).toBe(204); expect((await call('GET', '/say', undefined, PG)).s).toBe(405); });
  it('同じ番号の送り直しと、同じ文の2度押しは1件にまとまる', async () => {
    const r = rid(), a = await say({ k: 'task:t1', t: '見本', rid: r }), b = await say({ k: 'task:t1', t: '見本', rid: r }), c = await say({ k: 'task:t1', t: '見本', rid: rid() });
    expect([a.j.n, b.j.n, c.j.n]).toEqual([1, 1, 1]); expect(b.j.same && c.j.same).toBe(true); expect(cnt()).toBe(1);
    expect((await say({ k: 'task:t1', t: 'ちがう文', rid: r })).s).toBe(409);
  });
  it('古い画面の「はい」と取り消しは、あとから来た質問や結果に効かない', async () => {
    await say({ k: 'all', t: '見本', rid: rid() }); await ans({ n: 1, st: 'go' }); await ans({ n: 1, st: 'wait', note: '1つ目の質問' }); const e = (await live()).asks[0].e;
    expect((await say({ n: 1, re: 'はい', e })).s).toBe(200); expect((await say({ n: 1, re: 'はい', e })).s).toBe(409);
    run = undefined; await ans({ n: 1, st: 'go' }); await ans({ n: 1, st: 'wait', note: '銀行へ送ってよいか' });
    expect((await say({ n: 1, re: 'はい', e })).s).toBe(409); expect((await say({ n: 1, x: true, e })).s).toBe(409); expect((await live()).asks[0].st).toBe('wait');
    expect((await call('POST', '/say', { tk: (await live()).tk, n: 1, re: 'はい' }, PG)).s).toBe(409);
  });
  it('形の違うリンクが付いた結果は、受け取らない', async () => {
    await say({ k: 'all', t: '見本', rid: rid() }); await ans({ n: 1, st: 'go' });
    for (const l of [false, '', null, 0, 'https://example.com', {}, { u: 'https://example.com/a' }, { t: '', u: 'https://example.com/a' }, { t: '記録' }]) expect((await ans({ n: 1, st: 'ok', note: '済み', link: l })).s).toBe(422);
    expect((await ans({ n: 1, st: 'ok', note: '済み', link: { t: '記録', u: 'https://example.com/a' } })).s).toBe(200);
  });
  it('取り消した指示は、AIに渡らず、返事もできない', async () => {
    await say({ k: 'all', l: '全体', t: '見本', rid: rid() }); expect((await say({ n: 1, x: true })).s).toBe(200);
    expect((await call('GET', '/ask')).j).toEqual([]); expect((await ans({ n: 1, st: 'go' })).s).toBe(409); expect((await say({ n: 1, re: 'あ' })).s).toBe(409);
  });
  it.each([[{ k: 'zzz:nai', t: 'a' }, 422], [{ k: 5, t: 'a' }, 422], [{ k: 'bank:<b>', t: 'a' }, 422], [{ k: 'all', t: '' }, 422], [{ k: 'all', t: 'あ'.repeat(601) }, 422], [{ k: 'all', t: 'a\u202eb' }, 422], [{ k: 'all', t: 'a', x1: 1 }, 422], [{ k: 'all', t: 5 }, 422], [{ n: 9, x: true }, 404], [{ n: 'a', re: 'b' }, 404]])('形の違う指示は断る %#', async (o, st) => { expect((await say({ ...o, ...('k' in o ? { rid: rid() } : {}) })).s).toBe(st); expect(cnt()).toBe(0); });
  it('画面の場所と数字への指示は、名前を付けて残る', async () => { expect((await say({ k: 'num:cash.2027-01', l: '1月の現金', t: '見本', rid: rid() })).s).toBe(200); expect((await call('GET', '/ask')).j[0].l).toBe('1月の現金'); });
  it('1時間に60件を超えると止まる', async () => { for (let i = 0; i < 60; i++) db.prepare('INSERT INTO kanri_ask (k,l,t,at,rid) VALUES (?,?,?,?,?)').run('all', '', 't' + i, new Date(Date.now() + 9 * 36e5).toISOString().slice(0, 19) + '+09:00', 'r' + i); expect((await say({ k: 'all', t: '見本', rid: rid() })).s).toBe(429); });
  it('2つのAIが同時に受け取っても、片方だけが通る', async () => { await say({ k: 'all', t: '見本', rid: rid() }); const r = await Promise.all([ans({ n: 1, st: 'go' }), ans({ n: 1, st: 'go' })]); expect(r.map((x) => x.s).sort()).toEqual([200, 409]); });
  it('2時間動きが無い指示は、ほかのAIは止めるだけで、やり直せない', async () => {
    await say({ k: 'all', t: '見本', rid: rid() }); await ans({ n: 1, st: 'go' }); const old = run; expect((await ans({ n: 1, st: 'no', note: '早い', run: 99 })).s).toBe(409);
    db.prepare("UPDATE kanri_ask_ev SET at='2026-01-01T00:00:00+09:00'").run(); const L = (await call('GET', '/ask', undefined, { 'X-TCC-Agent': 'other' })).j[0]; expect(L.late).toBe(true); expect(L.run).toBeUndefined();
    for (const st of ['go', 'got', 'new', 'ok', 'wait']) expect((await ans({ n: 1, st, note: 'a', run: 99 })).s).toBeGreaterThan(400);
    expect((await ans({ n: 1, st: 'no', note: '知らせが無いので止めた', run: 99 })).s).toBe(200); expect((await ans({ n: 1, st: 'ok', note: '前のAIの答え', run: old })).s).toBe(409);
  });
  it('受け取っていないAIは、終わったと書けない。係が受け取った分は、ほかのAIが横から始められない', async () => { await say({ k: 'all', t: '見本', rid: rid() }); expect((await ans({ n: 1, st: 'ok', note: '済み' })).s).toBe(409); await ans({ n: 1, st: 'got' }); const mine = run; expect((await ans({ n: 1, st: 'go', run: 0 })).s).toBe(409); expect((await ans({ n: 1, st: 'go', run: mine })).s).toBe(200); });
  it('同じ文が同じ時に2つ届いても、1件だけ', async () => { const { tk } = await live(); const r = await Promise.all([say({ k: 'all', t: '同じ', rid: rid() }, tk), say({ k: 'all', t: '同じ', rid: rid() }, tk), say({ k: 'all', t: '同じ', rid: rid() }, tk)]); expect(r.map((x) => x.j.n)).toEqual([1, 1, 1]); expect(cnt()).toBe(1); });
  it.each([['ok', ''], ['wait', undefined], ['ok', 'あ'.repeat(201)], ['ok', '<b>'], ['ok', 'https://example.com'], ['ok', '03-1234-5678'], ['ok', 'ひみつの語'], ['zz', 'a']])('結果の文も形を確かめる %s %#', async (st, note) => { await say({ k: 'all', t: '見本', rid: rid() }); await ans({ n: 1, st: 'go' }); expect((await ans({ n: 1, st, note })).s).toBe(422); });
  it('AIが自分で始めた作業は、太田さんの指示と分かれ、同じ行では重ならず、1日10件まで', async () => {
    expect((await ans({ start: 'task:t1', t: '次の一手を進める' })).j).toMatchObject({ ok: true, n: 1 }); expect((await ans({ start: 'task:t1', t: '次の一手を進める' })).s).toBe(409); expect((await ans({ start: 'all', t: 'a' })).s).toBe(404);
    await say({ k: 'all', t: '見本', rid: rid() }); expect((await live()).asks.map((x) => x.src)).toEqual(['hiro', 'ai']); expect((await say({ start: 'task:t1', t: 'a' })).s).toBeGreaterThan(400);
    for (let i = 0; i < 9; i++) db.prepare("INSERT INTO kanri_ask (k,l,t,at,rid,src) VALUES ('all','','t',?,?,'ai')").run(new Date(Date.now() + 9 * 36e5).toISOString().slice(0, 19) + '+09:00', 'q' + i);
    expect((await ans({ start: 'bank:mihon', t: 'a' })).s).toBe(429);
  });
  it('MCPでも同じ', async () => { await say({ k: 'all', t: '見本', rid: rid() }); expect((await mcp('kanri_asks', {})).o[0].n).toBe(1); const g = (await mcp('kanri_answer', { n: 1, st: 'go' })).o; expect((await mcp('kanri_answer', { n: 1, st: 'ok', note: '済み' })).e).toBe(true); expect((await mcp('kanri_answer', { n: 1, st: 'ok', run: g.run, note: '済み' })).o.ok).toBe(true); expect((await mcp('kanri_answer', { n: 1, st: 'ok', note: '済み' })).e).toBe(true); });
});

describe('おすすめと枠', () => {
  it('枠には next と idea だけ書ける', async () => { expect((await set('frame:re', 'next', '見本の一手')).s).toBe(200); expect((await set('frame:re', 'idea', { t: '見本の案', why: '期限が近い', u: 'https://example.com/a' })).s).toBe(200); expect((await set('frame:re', 'state', 'ok')).s).toBe(422); expect((await set('frame:xx', 'next', 'a')).s).toBe(404); });
  it.each([['案'], [{ t: '案' }], [{ t: '案', why: '1,000万円' }], [{ t: 'あ'.repeat(61), why: 'a' }], [{ t: '<b>', why: 'a' }], [{ t: 'a', why: 'b', u: 'http://example.com' }], [{ t: 'a', why: 'b', z: 1 }]])('形の違う案は断る %#', async (v) => expect((await set('bank:mihon', 'idea', v)).s).toBe(422));
  it('案は消せて、履歴から戻せる', async () => { const a = await set('bank:mihon', 'idea', { t: '見本の案', why: '理由' }); expect((await set('bank:mihon', 'idea', '')).s).toBe(200); expect((await call('GET', '/item?k=bank:mihon')).j[0].idea).toBe(''); expect(a.j.ok).toBe(true); });
  it('提案を作るAIは、期限の近い行と枠を1回で読める', async () => { await setBase({ goals: { 'frame:re': '見本の目標' } }); expect((await call('GET', '/item?due=14')).j.find((x) => x.k === 'frame:re').goal).toBe('見本の目標'); await set('prop:p1', 'who', 'AI'); await set('prop:p1', 'state', 'ok'); const r = await call('GET', '/item?due=14'); expect(r.s).toBe(200); expect(r.j.map((x) => x.k)).toEqual(expect.arrayContaining(['frame:re', 'frame:bu', 'frame:ai', 'bank:mihon'])); expect(r.j.map((x) => x.k)).not.toContain('prop:p1'); expect((await call('GET', '/item?due=99')).s).toBe(400); });
});

describe('買う物件の候補', () => {
  const iso = (d = 0) => new Date(Date.now() + 9 * 36e5 + d).toISOString().slice(0, 19) + '+09:00', day = (d = 0) => iso(d).slice(0, 10);
  const row = (i, more = {}) => ({ i: 'aa0' + i, k: 'u', n: '見本町' + i + ' 戸建て', a: '東京都見本区見本町1丁目', s: '見本線 見本駅 徒歩9分', p: 1780, y: 11.46, yn: '満室の想定', b: '1984年3月', st: '木造2階建', la: '土地60㎡', why: '駅に近い', rk: '接道が未確認', nx: '番地を聞く', ds: 'un', dt: '番地が分からず未確認', o: 57, ob: 'M', sc: [['エリア', 90]], u: 'https://example.com/tokyo/dim1004/3825566/show.html', d: null, m: day(), ...more });
  const C = (rows = [row(1), row(2)], more = {}) => ({ v: 2, at: iso(-864e5), ck: iso(-36e5), scan: 21110, off: { gone: 1 }, rows, ...more });
  const post = (b, h) => call('POST', '/cand', b, h), one = (i, more) => post({ i, why: '見本の理由', ...more });
  const live = async () => open(JSON.parse(await (await handle(new Request(H + '/live'), env, ask)).text()));
  const has = () => db.prepare("SELECT count(*) c FROM kanri_base WHERE id='cand'").get().c;
  it('入れると、暗号で置かれ、鍵のある画面だけに出る。記録は画面に渡さない', async () => {
    expect((await live()).cand).toBeUndefined(); expect((await post(C())).j).toMatchObject({ ok: true, rows: 2 });
    expect(db.prepare("SELECT body FROM kanri_base WHERE id='cand'").get().body).not.toMatch(/見本|example|1780/);
    const t = await (await handle(new Request(H + '/live'), env, ask)).text(); expect(t).not.toMatch(/見本|example/); const c = open(JSON.parse(t)).cand; expect(c.v).toBe(2); expect(c.log).toBeUndefined(); expect(c.rows[0]).toMatchObject({ i: 'aa01', p: 1780, u: row(1).u });
  });
  it('鍵なし、違う鍵、ほかのサイトでは、読めも書けもしない', async () => {
    for (const m of ['GET', 'POST']) { const b = m === 'POST' ? C() : undefined; expect((await call(m, '/cand', b, { Authorization: '' })).s).toBe(401); expect((await call(m, '/cand', b, { Authorization: 'Bearer ' + 'x'.repeat(40) })).s).toBe(403); expect((await call(m, '/cand', b, { Origin: PAGE_ORIGIN })).s).toBe(403); }
    expect(has()).toBe(0);
  });
  it.each([[{ n: '<b>' }], [{ n: '' }], [{ n: 'あ'.repeat(45) }], [{ n: '03-1234-5678' }], [{ why: 'a@example.com' }], [{ rk: '' }], [{ u: 'http://example.com/a' }], [{ u: 'javascript:alert(1)' }], [{ u: 'https://a:b@example.com/a' }], [{ u: 'https://example.com/"onclick' }], [{ u: 5 }], [{ d: 'https://example.com/a' }], [{ p: null }], [{ p: '1780' }], [{ y: 101 }], [{ k: 'q' }], [{ ds: 'ng' }], [{ ds: 'toString' }], [{ k: 'n' }], [{ i: 'aa02' }], [{ i: '../x' }], [{ broker: '見本' }], [{ m: '2020-01-01' }], [{ m: '2027-13-01' }], [{ ob: null }], [{ sc: [['a', 101]] }], [{ sc: 'x' }]])('形の違う行が1つでもあれば、全部断る %#', async (m) => { expect((await post(C([row(1, m), row(2)]))).s).toBeGreaterThanOrEqual(400); expect(has()).toBe(0); });
  it('0件、61件、古いデータ、先の時刻、前の形では入れ替わらない', async () => {
    expect((await post(C([]))).s).toBe(422); expect((await post(C(Array.from({ length: 61 }, (_, i) => row(1, { i: 'bb' + (100 + i) }))))).s).toBe(422); expect((await post(C(undefined, { at: iso(864e5) }))).s).toBe(422); expect((await post(C(undefined, { v: 1 }))).s).toBe(400);
    expect((await post(C())).s).toBe(200); expect((await post(C(undefined, { at: iso(-2 * 864e5) }))).s).toBe(409); expect((await post(C([row(3)], { at: iso(-36e5) }))).s).toBe(200); expect((await live()).cand.rows.map((r) => r.i)).toEqual(['aa03']);
  });
  it('1件だけ足す、直す、外す、戻す', async () => {
    expect((await one('zz01', { set: { k: 'x' } })).s).toBe(409); await post(C());
    const { i, ...set } = row(9); expect((await one('zz09', { set })).j).toMatchObject({ did: '足した', rows: 3 }); expect((await one('zz08', { set: { k: 'x' } })).s).toBe(422);
    expect((await one('zz09', { set: { k: 'x', rk: '再建築できない' } })).j.did).toBe('直した'); expect((await live()).cand.rows[2]).toMatchObject({ k: 'x', rk: '再建築できない', p: 1780, m: day() });
    expect((await one('zz09', { undo: true })).j.did).toBe('戻した'); expect((await live()).cand.rows[2]).toMatchObject({ k: 'u', rk: '接道が未確認' });
    expect((await one('zz09', { del: true })).j).toMatchObject({ did: '外した', rows: 2 }); expect((await one('zz09', { undo: true })).j).toMatchObject({ did: '戻した', rows: 3 });
    expect((await call('GET', '/cand')).j.rows).toHaveLength(3); const g = (await call('GET', '/cand?i=zz09')).j; expect(g.why).toBe('駅に近い'); expect(g.log.at(-1).why).toBe('見本の理由');
    for (const b of [{ set: { k: 'x' }, del: true }, { set: {} }, { set: { i: 'aa01' } }, { set: { broker: 'a' } }, { set: { k: 'x' }, why: '' }, { del: 'yes' }]) expect((await one('aa01', b)).s).toBeGreaterThanOrEqual(400);
    expect((await one('aa77', { del: true })).s).toBe(404);
  });
  it('照らした日を付けずに価格を変えると、価格は画面に出なくなる', async () => {
    await post(C()); expect((await one('aa01', { set: { p: 1500 } })).j.価格は画面に).toMatch('出ない'); expect((await live()).cand.rows[0]).toMatchObject({ p: 1500, m: null });
    expect((await one('aa01', { set: { p: 1500, m: day() } })).j.価格は画面に).toBe('出る'); expect((await live()).cand.ck > iso(-6e5)).toBe(true); expect((await one('aa01', { set: { nx: '現地を見る' } })).j.価格は画面に).toBe('出る');
    expect((await one('aa01', { set: { p: null } })).s).toBe(200); expect((await call('GET', '/item?k=prop:c-aa01')).j[0].価格万円).toBe('未照合');
  });
  it('進めている物件は、置き場所だけ変えられる', async () => { await post(C([row(1), { i: 'pp01', k: 'n', pid: 'mihon' }])); expect((await one('pp01', { set: { k: 'x' } })).s).toBe(200); expect((await one('pp01', { set: { p: 1 } })).s).toBe(422); });
  it('同じ時の書き換えは、あとの1つを断る', async () => { await post(C()); const r = await Promise.all([one('aa01', { set: { nx: '甲' } }), one('aa01', { set: { nx: '乙' } })]); expect(r.map((x) => x.s).sort()).toEqual([200, 409]); });
  it('MCPでも同じように足せる', async () => {
    await post(C()); const mcp = async (name, a) => { const r = await call('POST', '/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: a } }); return { e: r.j.result.isError, j: JSON.parse(r.j.result.content[0].text) }; };
    const { i, ...set } = row(5); expect((await mcp('kanri_cand_set', { i: 'mc05', set, why: '見本' })).j.did).toBe('足した'); expect((await mcp('kanri_cands', {})).j.rows).toHaveLength(3); expect((await mcp('kanri_cand_set', { i: 'mc05', set: { ds: 'ng' }, why: '見本' })).e).toBe(true);
  });
  it('「AIに指示」を受けたAIは、その候補の価格とリンクを読める', async () => {
    await post(C()); expect((await call('GET', '/item?k=prop:c-aa01')).j[0]).toMatchObject({ label: row(1).n, 価格万円: 1780, 掲載: row(1).u }); expect((await call('GET', '/item?k=prop:c-zz99')).s).toBe(404); expect((await set('prop:c-aa01', 'next', '見本')).s).toBe(404);
  });
  it('候補の行が壊れていても、ほかは出る', async () => { db.prepare("INSERT INTO kanri_base VALUES ('cand','{}')").run(); const v = await live(); expect(v.items).toEqual([]); expect(v.cand).toBeUndefined(); expect((await post(C())).s).toBe(200); });
});
