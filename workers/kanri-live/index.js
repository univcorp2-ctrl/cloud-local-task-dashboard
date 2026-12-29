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
export const FIELDS = ['state', 'next', 'who', 'due', 'link', 'idea'];
const KINDS = ['bank', 'prop', 'task', 'work'];
// 3つの大きな枠。版の一覧には無いので、ここで足す。書けるのは next と idea だけ
export const FRAMES = [['frame:re', '不動産の枠'], ['frame:bu', '物販の枠'], ['frame:ai', 'AI開発の枠']].map(([k, label]) => ({ k, label, base: {} }));
const STATES = ['me', 'ai', 'wt', 'new', 'ok', 'no'], WHO = ['太田さん', 'AI', '相手', '担当はまだ'];
const MONEY = /(?:[0-9.,\s〇一二三四五六七八九十百千数]|[()[\]・~〜-])*[0-9〇一二三四五六七八九十百千数](?:[0-9.,\s〇一二三四五六七八九十百千数]|[()[\]・~〜-])*(?:億|兆|万|萬|円|圓|割|%|‰|パーセント|ドル|ユーロ|元|usd|jpy|yen|percent)|[¥$€£]\s*[0-9]/i;
// 自由記述の長い連続数字を拒む。URLでは長いスレッドIDを許し、電話の形だけを拒む。
const LONG_DIGITS = /\p{Nd}{7,}/u;
const LINK_PHONE = /(?<![0-9])(?:0[0-9]{9,10}|0[0-9]{1,4}[-‐−–ー +][0-9]{1,4}[-‐−–ー +][0-9]{4}|\+81[-‐−–ー ]?0?[0-9]{1,4}[-‐−–ー +]?[0-9]{1,4}[-‐−–ー +]?[0-9]{4})(?![0-9])/u;
export function text(v, max, name, deny = [], money = false) {
  if (typeof v !== 'string') bad(`${name} は文字で書く`);
  const s = v.normalize('NFC').trim(), w = s.normalize('NFKC');
  if (!s) bad(`${name} が空`);
  if ([...s].length > max) bad(`${name} は${max}文字まで`);
  if (/[<>{}`"\\\p{Cc}\p{Cf}\p{Default_Ignorable_Code_Point}\u2028\u2029]/u.test(s) || /[<>{}`\\]/.test(w)) bad(`${name} に使えない記号がある`);
  if (/https?:|www\.|@|javascript:/i.test(w)) bad(`${name} にリンクやアドレスは書けない。リンクは link に書く`);
  if (/0\d{1,4}[-‐−–ー ]?\d{2,4}[-‐−–ー ]?\d{3,4}/.test(w)) bad(`${name} に電話番号らしい数字がある`);
  if (!money && LONG_DIGITS.test(w)) bad(`${name} に7桁以上の連続数字は書けない`);
  if (!money && MONEY.test(w)) bad(`${name} にお金や率の数字は書けない`);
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
// こうしたほうがいい、の提案。t=提案、why=理由、u=根拠のリンク（無くてもよい）
export function idea(v, deny = []) {
  if (v === '') return '';
  if (!v || typeof v !== 'object' || Array.isArray(v) || Object.keys(v).some((x) => !['t', 'why', 'u'].includes(x))) bad('idea は {"t":"提案","why":"理由","u":"https://…"} か、空');
  const o = { t: text(v.t, 60, 'idea の提案', deny), why: text(v.why, 60, 'idea の理由', deny) };
  return v.u === undefined || v.u === '' ? o : { ...o, u: link({ t: '根拠', u: v.u }, deny).u };
}
export function check(k, f, v, { now, deny }) {
  if (!FIELDS.includes(f)) bad(`書ける項目は ${FIELDS.join(' ')} だけ`);
  if (k.startsWith('frame:') && f !== 'next' && f !== 'idea') bad('枠に書けるのは next と idea だけ');
  if (f === 'idea') return idea(v, deny);
  if (f === 'state') return STATES.includes(v) ? v : bad(`state は ${STATES.join(' ')} のどれか`);
  if (f === 'who') return WHO.includes(v) ? v : bad(`who は ${WHO.join('、')} のどれか`);
  if (f === 'due') return day(v, now);
  if (f === 'link') return link(v, deny);
  return text(v, /^(task|frame):/.test(k) ? 90 : 40, 'next', deny);
}

// ---- AIへの指示。太田さんが画面で書き、AIが受け取り、結果を返す。記録は足すだけ
// st: new 送った / got 受け取りの係が受け取った / go AIが進めている / wait 太田さんの一言待ち / re 太田さんが返事をした / ok 終わった / no できなかった / x 取り消した
const OPEN = ['new', 're', 'got', 'go'], LATE = 2 * 36e5;
const said = (v, max) => {
  if (typeof v !== 'string') bad('指示は文字で書く');
  const s = v.normalize('NFC').replace(/\r\n?/g, '\n').replace(/[^\S\n]+/g, ' ').trim();
  if (!s) bad('指示が空');
  if ([...s].length > max) bad(`指示は${max}文字まで`);
  if (/[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069\u200b\u2060\ufeff]/.test(s)) bad('使えない文字がある');
  return s;
};
function asks(db, all, meta, now, keys) {
  const JOIN = "SELECT a.n,a.k,a.l,a.t,a.at,a.src,COALESCE(e.st,'new') st,e.note,e.link,e.by_ AS \"by\",COALESCE(e.at,a.at) up,COALESCE(e.n,0) e,(SELECT r.note FROM kanri_ask_ev r WHERE r.ask=a.n AND r.st='re' ORDER BY r.n DESC LIMIT 1) re,COALESCE((SELECT MAX(r.n) FROM kanri_ask_ev r WHERE r.ask=a.n AND r.st='re'),0) turn FROM kanri_ask a LEFT JOIN kanri_ask_ev e ON e.n=(SELECT MAX(n) FROM kanri_ask_ev WHERE ask=a.n)";
  const row = (r, M) => ({ n: r.n, k: r.k, l: r.l || M?.items.get(r.k)?.label || '', t: r.t, at: r.at, src: r.src, st: r.st, up: r.up, ...(r.note && r.st !== 're' ? { note: r.note } : {}), ...(r.link ? { link: JSON.parse(r.link) } : {}), ...(r.re ? { re: r.re } : {}) });
  const one = async (n) => (Number.isInteger(n) && (await all(JOIN + ' WHERE a.n=?', n))[0]) || bad('その番号の指示は無い', 404);
  // 見た時の最後の番号と同じ時だけ足す。2つのAIが同時に受け取っても、片方だけが通る
  const ev = async (r, st, note, link, by) => {
    const x = await db.prepare('INSERT INTO kanri_ask_ev (ask,st,note,link,by_,at) SELECT ?1,?2,?3,?4,?5,?6 WHERE COALESCE((SELECT MAX(n) FROM kanri_ask_ev WHERE ask=?1),0)=?7').bind(r.n, st, note, link, by, jstIso(now()), r.e).run();
    if (x.meta.changes !== 1) bad('同じ時に別の人が動かした。もう1度見る', 409);
    return { ok: true, n: r.n, st, up: jstIso(now()), e: Number(x.meta.last_row_id), ...(st === 'got' || st === 'go' ? { run: Number(x.meta.last_row_id) } : {}) };
  };
  return {
    async liveAsks() { return (await all(JOIN + " WHERE COALESCE(e.st,'new') NOT IN ('ok','no','x') OR a.n>(SELECT COALESCE(MAX(n),0)-40 FROM kanri_ask) ORDER BY a.n DESC LIMIT 100")).map((r) => ({ ...row(r), e: r.e })); },
    async poll() { const p = (await all("SELECT body FROM kanri_base WHERE id='poll'"))[0]; return p ? jstIso(JSON.parse(p.body).t) : ''; },
    async say(o) { // 画面から。券は handle で確かめてある
      if ('n' in o) {
        keys(o, ['n', 're', 'x', 'e']);
        const r = await one(o.n);
        // e は、画面で見ていた時の最後の番号。古い画面の「はい」が、あとから来た別の質問の答えにならないように
        if (o.e !== r.e) bad('もう先へ進んでいる。いまの状態を見てから書く', 409, { st: r.st });
        if (o.x === true) return ['new', 're', 'got', 'wait'].includes(r.st) ? ev(r, 'x', '', null, 'hiro') : bad('もう動いているか、終わっているので、取り消せない', 409);
        return r.st === 'wait' || r.st === 'ok' || r.st === 'no' ? ev(r, 're', said(o.re, 600), null, 'hiro') : bad('返事を書けるのは、一言待ちか、終わった指示だけ', 409);
      }
      keys(o, ['k', 'l', 't', 'rid']);
      if (typeof o.rid !== 'string' || !/^[a-z0-9-]{16,40}$/.test(o.rid)) bad('rid が無い', 400);
      const M = await meta(), it = typeof o.k === 'string' ? M.items.get(o.k) : null;
      if (!it && !(typeof o.k === 'string' && /^(all|(?:view|num|bank|prop|task|work):[A-Za-z0-9_.@-]{1,60})$/.test(o.k))) bad('どの行への指示か分からない'); // 一覧に無い行（太田さんが端末で足した行など）は、画面が付けた名前で残す
      const l = it ? '' : [...said(o.l || '全体', 200)].slice(0, 60).join('').replace(/\n/g, ' '), t = said(o.t, 600);
      const old = (await all('SELECT n,k,t FROM kanri_ask WHERE rid=?', o.rid))[0];
      if (old) return old.k === o.k && old.t === t ? { ok: true, n: old.n, same: true, ...(({ st, e }) => ({ st, e }))(await one(old.n)) } : bad('rid が重なった', 409);
      if ((await all('SELECT count(*) c FROM kanri_ask WHERE at>?', jstIso(now() - 36e5)))[0].c >= 60) bad('1時間に60件まで。少し待つ', 429);
      // 確かめると足すを1つの文でやる。同じ時に2つ届いても、動いている同じ文は1件だけ
      const x = await db.prepare("INSERT OR IGNORE INTO kanri_ask (k,l,t,at,rid) SELECT ?1,?2,?3,?4,?5 WHERE NOT EXISTS (SELECT 1 FROM kanri_ask a WHERE a.k=?1 AND a.t=?3 AND COALESCE((SELECT e.st FROM kanri_ask_ev e WHERE e.ask=a.n ORDER BY e.n DESC LIMIT 1),'new') IN ('new','re','got','go'))").bind(o.k, l, t, jstIso(now()), o.rid).run();
      if (x.meta.changes === 1) return { ok: true, n: Number(x.meta.last_row_id), st: 'new', e: 0, up: jstIso(now()) };
      const dup = (await all(JOIN + " WHERE a.rid=? OR (a.k=? AND a.t=? AND COALESCE(e.st,'new') IN ('new','re','got','go')) ORDER BY a.n DESC LIMIT 1", o.rid, o.k, t))[0];
      return dup ? { ok: true, n: dup.n, st: dup.st, e: dup.e, same: true } : bad('もう一度送る', 409);
    },
    async open(by) { // AIから。空なら [] だけ。5分おきの受け取り係（kanri-inbox）が見に来た時刻だけを残し、画面に出す
      const t = now(), p = by !== 'kanri-inbox' ? { body: `{"t":${t}}` } : (await all("SELECT body FROM kanri_base WHERE id='poll'"))[0];
      if (!p || t - (Number(JSON.parse(p.body).t) || 0) > 6e4) await db.prepare("INSERT OR REPLACE INTO kanri_base (id,body) VALUES ('poll',?)").bind(JSON.stringify({ t })).run();
      const L = (await all(JOIN + " WHERE COALESCE(e.st,'new') IN ('new','re','got','go') ORDER BY a.n LIMIT 20")), M = L.length ? await meta() : null;
      return L.map((r) => ({ ...row(r, M), turn: r.turn, ...(r.st === 'got' || r.st === 'go' ? { by: r.by, ...(r.by === by ? { run: r.e } : {}) } : {}), ...((r.st === 'go' || r.st === 'got') && t - Date.parse(r.up) > LATE ? { late: true } : {}) }));
    },
    // AIが、担当がAIの行を自分で始める時（毎日の作業）。画面では「自動」と出て、太田さんの指示とは分かれる
    async start(o) {
      keys(o, ['start', 't']);
      const M = await meta(), it = M.items.get(o.start) || bad('その行は無い', 404), t = said(o.t, 300);
      if ((await all("SELECT count(*) c FROM kanri_ask WHERE src='ai' AND at>=?", jstDay(now())))[0].c >= 10) bad('自動で始めるのは1日10件まで', 429);
      const x = await db.prepare("INSERT INTO kanri_ask (k,l,t,at,rid,src) SELECT ?1,'',?2,?3,?4,'ai' WHERE NOT EXISTS (SELECT 1 FROM kanri_ask a WHERE a.k=?1 AND COALESCE((SELECT e.st FROM kanri_ask_ev e WHERE e.ask=a.n ORDER BY e.n DESC LIMIT 1),'new') IN ('new','re','got','go','wait')) AND (SELECT count(*) FROM kanri_ask WHERE src='ai' AND at>=?5)<10").bind(it.k, t, jstIso(now()), crypto.randomUUID(), jstDay(now())).run();
      if (x.meta.changes !== 1) bad('この行は、もう動いている', 409);
      return { ok: true, n: Number(x.meta.last_row_id), st: 'new' };
    },
    async answer(o, by) {
      if (o && typeof o === 'object' && 'start' in o) return this.start(o);
      keys(o, ['n', 'st', 'note', 'link', 'run']);
      if (!['got', 'go', 'ok', 'wait', 'no', 'new'].includes(o.st)) bad('st は got（受け取った） go（始めた） ok（終わった） wait（太田さんの一言待ち） no（できなかった） new（ほかのAIへ返す）');
      const M = await meta(), r = await one(o.n), late = (r.st === 'go' || r.st === 'got') && now() - Date.parse(r.up) > LATE;
      if (!OPEN.includes(r.st)) bad('この指示は、もう動いていない', 409, { st: r.st });
      // 受け取った時に返した番号（run）を持つAIだけが、続きを書ける。2時間たっても知らせが無い時、ほかのAIは no で止めるだけで、やり直さない（もう外へ出した後かもしれないので）
      const mine = o.run === r.e;
      if ((r.st === 'go' || r.st === 'got') && !(mine && !(r.st === 'go' && o.st === 'go')) && !(late && o.st === 'no')) bad(o.st === 'go' ? 'ほかのAIが進めている' : 'run が違う。受け取っていないか、もう止められた', 409, { st: r.st });
      if ((r.st === 'new' || r.st === 're') && ['ok', 'wait', 'no'].includes(o.st)) bad('先に go で受け取る', 409, { st: r.st });
      if (o.st === 'got' && r.st !== 'new' && r.st !== 're') bad('もう受け取っている', 409, { st: r.st });
      if (o.st === 'new' && r.st !== 'go' && r.st !== 'got') bad('まだだれも受け取っていない', 409);
      const need = ['ok', 'wait', 'no'].includes(o.st), note = need || o.note ? text(o.note, 200, 'note', M.deny, true) : '';
      return ev(r, o.st, note, 'link' in o ? JSON.stringify(link(o.link || 0, M.deny)) : null, by);
    },
  };
}
// 画面から指示を送る時の券。/live の暗号文の中にだけ入るので、閲覧キーで開いた画面だけが読める。30分で切れ、画面が自分で取り直す。できるのは指示を書くことだけ
const TK = 18e5;
const say = async (t, use) => crypto.subtle.importKey('raw', await crypto.subtle.digest('SHA-256', new TextEncoder().encode('kanri-say|' + t.prv)), { name: 'HMAC', hash: 'SHA-256' }, false, [use]);
export async function ticket(t, now) { const e = String(now + TK); return e + '.' + b64(await crypto.subtle.sign('HMAC', await say(t, 'sign'), new TextEncoder().encode('kanri-say|' + e))); }
export async function good(t, tk, now) {
  const m = typeof tk === 'string' && tk.match(/^(\d{13})\.([A-Za-z0-9+/]{43}=)$/);
  return !!m && Number(m[1]) > now && Number(m[1]) <= now + TK + 6e4 && crypto.subtle.verify('HMAC', await say(t, 'verify'), bin(m[2]), new TextEncoder().encode('kanri-say|' + m[1]));
}

// ---- 毎日の投資候補。PCの日次の処理（scripts/kanri_cand.py）が、上位だけを1日1回まるごと入れ替える。AIは使わない
// 公開の掲載だけ。値段と利回りは物件の掲載の数字で、太田さんのお金の数字ではない。D1には暗号で置く
const CAND = 'kanri-cand-v1', ISO = /^20\d\d-\d\d-\d\dT[\d:]{8}\+09:00$/;
export function cands(o, now) {
  const has = (x, ok) => x && typeof x === 'object' && !Array.isArray(x) && Object.keys(x).every((q) => ok.includes(q));
  const str = (v, max, name, need) => { if (typeof v !== 'string' || (need && !v.trim()) || [...v].length > max || /[<>{}`"\\\p{Cc}\p{Cf}\u2028\u2029]/u.test(v) || /https?:|www\.|@/i.test(v.normalize('NFKC')) || LINK_PHONE.test(v.normalize('NFKC'))) bad(`${name} の形が違う`); return v.trim(); };
  const n = (v, a, b, name) => (v === null || v === undefined ? null : typeof v === 'number' && Number.isFinite(v) && v >= a && v <= b ? v : bad(`${name} の数が違う`));
  const when = (v, name) => (typeof v === 'string' && ISO.test(v) && Math.abs(now - Date.parse(v)) < 400 * 864e5 && Date.parse(v) < now + 6e5 ? v : bad(`${name} の時刻が違う`));
  if (!has(o, ['at', 'ck', 'scan', 'off', 'rows'])) bad('候補の形が違う', 400);
  if (!Array.isArray(o.rows) || !o.rows.length || o.rows.length > 60) bad('候補は1件から60件まで');
  if (!has(o.off || {}, ['secret', 'gone', 'nolink', 'price', 'seen', 'cheap'])) bad('外した数の形が違う');
  const seen = new Set(), rows = o.rows.map((r) => {
    if (!has(r, ['i', 'g', 'c', 'n', 'a', 's', 'p', 'y', 'o', 'r', 'A', 'B', 'C', 'b', 'd', 'w', 'u'])) bad('候補の行に知らない項目がある');
    if (typeof r.i !== 'string' || !/^[a-z0-9]{4,20}$/.test(r.i) || seen.has(r.i)) bad('候補の番号が違う'); seen.add(r.i);
    if (!['h', 'b'].includes(r.g) || !['ok', 'no', 'x'].includes(r.c)) bad('候補の分け方が違う');
    let u; try { u = new URL(r.u); } catch { bad('候補のリンクが違う'); }
    if (r.u.length > 400 || !/^https:\/\/[a-z0-9.-]+\/[^\s"'<>\\`]*$/.test(r.u) || u.username || u.password || u.port || !u.hostname.includes('.')) bad('候補のリンクが違う');
    return { i: r.i, g: r.g, c: r.c, n: str(r.n, 44, '名前', true), a: str(r.a, 24, '所在地', true), s: str(r.s, 44, '駅'), p: n(r.p, 1, 1e7, '価格') ?? bad('価格が無い'), y: n(r.y, 0, 100, '利回り'), o: n(r.o, 0, 100, '点数'), r: n(r.r, 1, 1000, '順位'), A: n(r.A, 0, 100, '点数'), B: n(r.B, 0, 100, '点数'), C: n(r.C, 0, 100, '点数'), b: n(r.b, 1900, 2100, '築年'), d: n(r.d, -1000, 100, '割安の率'), w: str(r.w, 60, '注意'), u: r.u };
  });
  return { at: when(o.at, 'データ'), ck: when(o.ck, '確かめた'), scan: n(o.scan, 0, 1e9, '全体の数') || 0, off: Object.fromEntries(Object.entries(o.off || {}).map(([k, v]) => [k, n(v, 0, 1e6, '外した数') || 0])), rows };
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
  const cand = async () => { const R = Object.fromEntries((await all("SELECT id,body FROM kanri_base WHERE id IN ('cand','key')")).map((r) => [r.id, JSON.parse(r.body)])); return R.cand && R.key ? unseal(R.cand, R.key, CAND) : null; };
  return {
    cand,
    async setCand(o) { // まるごと入れ替え。前より古いデータでは上書きしない
      const v = cands(o, now()), old = await cand().catch(() => null);
      if (old && Date.parse(v.at) < Date.parse(old.at)) bad('いまの一覧より古いデータ', 409, { at: old.at });
      const t = await transport(db);
      await db.prepare("INSERT OR REPLACE INTO kanri_base (id,body) VALUES ('cand',?)").bind(JSON.stringify(await seal(v, t.pub, t.keyId, CAND))).run();
      return { ok: true, at: v.at, rows: v.rows.length };
    },
    async find(o) {
      keys(o, ['q', 'k', 'due']);
      if (typeof o.k === 'string' && o.k.startsWith('prop:c-')) { // 毎日の候補の1件。「AIに指示」を受けたAIが、価格と掲載のリンクを読む
        const c = await cand(), r = c?.rows.find((x) => 'prop:c-' + x.i === o.k) || bad('その候補は、いまの一覧に無い', 404);
        return [{ k: o.k, label: r.n, 所在地: r.a, 駅: r.s, 価格万円: r.p, 利回り: r.y, 総合: r.o, 注意: r.w, 元のページ: { ok: '確かめた', no: 'まだ見ていない', x: '先に確かめる' }[r.c], 掲載: r.u, データ: c.at }];
      }
      const M = await meta(), { fold } = M;
      if (o.due !== undefined) { // 期限が近い行と、太田さんの番の行。提案を作るAIが1回で読む分
        const d = Number(o.due); if (!Number.isInteger(d) || d < 0 || d > 60) bad('due は 0 から 60 までの日数', 400);
        const to = jstDay(now() + d * 864e5), ch = new Map();
        for (const c of await all('SELECT k,f,new FROM kanri_change WHERE n>? ORDER BY n', fold)) ch.set(c.k, { ...ch.get(c.k), [c.f]: JSON.parse(c.new) });
        return [...M.items.values()].map((r) => ({ k: r.k, label: r.label, goal: r.goal, ...r.base, ...ch.get(r.k) })).filter((r) => r.k.startsWith('frame:') || (r.state !== 'ok' && r.state !== 'no' && ((r.due && r.due <= to) || r.state === 'me')))
          .sort((a, b) => ((a.due || '9') < (b.due || '9') ? -1 : 1)).slice(0, 60).map((r) => Object.fromEntries(['k', 'label', 'goal', 'state', 'who', 'due', 'next', 'idea'].filter((f) => r[f]).map((f) => [f, r[f]])));
      }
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
    ...asks(db, all, meta, now, keys),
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
async function unseal(p, t, schema) {
  if (p.schema !== schema || p.keyId !== t.keyId) throw new Error('base');
  const prv = await crypto.subtle.importKey('pkcs8', bin(t.prv), { name: 'RSA-OAEP', hash: 'SHA-256' }, false, ['decrypt']);
  const key = await crypto.subtle.importKey('raw', await crypto.subtle.decrypt({ name: 'RSA-OAEP' }, prv, bin(p.wrappedKey)), 'AES-GCM', false, ['decrypt']);
  const data = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bin(p.iv), additionalData: new TextEncoder().encode(`${schema}|${p.keyId}|${p.sha256}`) }, key, bin(p.cipher));
  if (await hex(data) !== p.sha256) throw new Error('base');
  return JSON.parse(new TextDecoder().decode(data));
}
let base = { sha256: '', v: null };
async function openBase(all) {
  const R = Object.fromEntries((await all('SELECT id,body FROM kanri_base')).map((r) => [r.id, JSON.parse(r.body)])), p = R.base, t = R.key;
  if (!p || !t || p.schema !== 'kanri-base-v1' || p.keyId !== t.keyId) throw new Error('base');
  if (base.sha256 === p.sha256 && base.keyId === p.keyId) return base.v;
  const j = await unseal(p, t, 'kanri-base-v1');
  const v = { fold: Number(j.fold) || 0, deny: Array.isArray(j.deny) ? j.deny : [], items: new Map([...j.items.filter((r) => KINDS.includes(r.k.split(':')[0])), ...FRAMES.map((r) => ({ ...r, base: j.frames?.[r.k] || {}, goal: j.goals?.[r.k] || '' }))].map((r) => [r.k, r])) };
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
  { name: 'kanri_set', description: '1項目だけ書き換える。f: state(me ai wt new ok no) / next(40字、taskは90字) / who(太田さん AI 相手 担当はまだ) / due(YYYY-MM-DDか空) / link({t,u}か空) / idea(こうしたほうがいい、の提案。{t,why,u}か空)。お金の数字は書けない。was に見た値を付けると、ほかの書き換えとぶつからない。', inputSchema: { type: 'object', properties: { k: { type: 'string' }, f: { type: 'string', enum: FIELDS }, v: {}, why: { type: 'string', description: '何を見て決めたか' }, was: {} }, required: ['k', 'f', 'v', 'why'], additionalProperties: false } },
  { name: 'kanri_undo', description: '書き換えを番号 n で元に戻す。', inputSchema: { type: 'object', properties: { n: { type: 'integer' }, why: { type: 'string' } }, required: ['n', 'why'], additionalProperties: false } },
  { name: 'kanri_asks', description: '太田さんが画面で書いた、AIへの指示の一覧（まだ終わっていないもの）。空なら何もしない。', inputSchema: { type: 'object', properties: {}, additionalProperties: false } },
  { name: 'kanri_answer', description: '指示の進みを返す。go で始めると run（番号）が返るので、そのあとは必ず run を付ける。st: got(受け取った) / go(始めた。先に必ずこれ) / ok(終わった) / wait(太田さんの一言待ち) / no(できなかった) / new(ほかのAIへ返す)。note は結果か聞きたいことを200字まで。送金、支払い、契約、削除、銀行への連絡、公開の投稿は、実行せず wait で聞く。', inputSchema: { type: 'object', properties: { n: { type: 'integer' }, st: { type: 'string', enum: ['got', 'go', 'ok', 'wait', 'no', 'new'] }, run: { type: 'integer' }, note: { type: 'string' }, link: { type: 'object' } }, required: ['n', 'st'], additionalProperties: false } },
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
  if (m.method === 'initialize') return ok({ protocolVersion: p.protocolVersion === '2025-03-26' ? '2025-03-26' : '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'kanri-live', version: '1.1.0' } });
  if (m.method === 'ping') return ok({});
  if (m.method === 'tools/list') return ok({ tools: TOOLS });
  if (m.method !== 'tools/call') return out({ jsonrpc: '2.0', id, error: { code: -32601, message: 'method not found' } });
  const f = new Map([['kanri_find', (a) => S.find(a)], ['kanri_set', (a) => S.set(a, by)], ['kanri_undo', (a) => S.undo(a, by)], ['kanri_asks', () => S.open(by)], ['kanri_answer', (a) => S.answer(a, by)]]).get(p.name);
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
    try {
      const [v, asks, poll, cand, t] = await Promise.all([S.live(), S.liveAsks(), S.poll(), S.cand().catch(() => null), (async () => transport(env.DB))()]);
      return out(await seal({ ...v, asks, poll, ...(cand ? { cand } : {}), tk: await ticket(t, Date.now()) }, env.TEST_PUB, env.TEST_KID), 200, cors);
    } catch { return out({ error: 'unavailable' }, 503, cors); }
  }
  if (u.pathname === '/pub' && request.method === 'GET') {
    try { const { keyId, pub } = await transport(env.DB); return out({ keyId, pub }); } catch { return out({ error: 'unavailable' }, 503); }
  }
  if (u.pathname === '/say') { // 画面から指示を書く口。読めるものは何も返さない
    const cors = { 'Access-Control-Allow-Origin': PAGE_ORIGIN, Vary: 'Origin' };
    if (origin !== PAGE_ORIGIN) return out({ error: 'origin' }, 403);
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: { ...cors, 'Access-Control-Allow-Methods': 'POST', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Max-Age': '600' } });
    if (request.method !== 'POST') return out({ error: 'method' }, 405, cors);
    try {
      const o = await body(request, 8000); if (!o || typeof o !== 'object' || Array.isArray(o)) bad('中身が無い', 400);
      const { tk, ...m } = o;
      if (!(await good(await transport(env.DB), tk, Date.now()))) return out({ ok: false, error: '券が切れている。開き直す' }, 401, cors);
      return out(await S.say(m), 200, cors);
    } catch (e) { return e instanceof Bad ? out({ ok: false, error: e.message, ...e.more }, e.status, cors) : out({ ok: false, error: 'unavailable' }, 503, cors); }
  }
  if (!['/item', '/mcp', '/ask', '/cand'].includes(u.pathname)) return out({ error: 'not found' }, 404);
  if (origin) return out({ error: 'origin' }, 403);
  const a = await allowed(request, ask);
  if (a !== 200) return out({ error: a === 503 ? 'auth unavailable' : 'authentication required' }, a, { 'WWW-Authenticate': 'Bearer' });
  const by = (request.headers.get('X-TCC-Agent') || '').replace(/[^a-z0-9_.-]/gi, '').slice(0, 40) || 'agent';
  try {
    if (u.pathname === '/mcp') return request.method === 'POST' ? await rpc(S, await body(request, 8000), by) : out({ error: 'POST only' }, 405, { Allow: 'POST' });
    if (u.pathname === '/ask') return request.method === 'GET' ? out(await S.open(by)) : request.method === 'POST' ? out(await S.answer(await body(request, 4000), by)) : out({ error: 'method' }, 405);
    if (u.pathname === '/cand') return request.method === 'POST' ? out(await S.setCand(await body(request, 60000))) : out({ error: 'POST only' }, 405, { Allow: 'POST' });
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
