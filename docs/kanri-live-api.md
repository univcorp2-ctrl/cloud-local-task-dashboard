# 管理会計ページを1項目ずつ書き換えるAPIとMCP（仕様 v1）

目的：`https://investment-plan-2027-2031.pages.dev/kanri/` の状態・次の一手・担当・期限・リンクを、ページを公開し直さずに1項目だけ変える。
分担：仕様と受け入れ確認＝Claude。このリポジトリの実装＝Dots。別AIの確認＝Gemini。フォロー＝Muse。/kanri/ 側（読み込みと画面）はClaudeが作る。このPRでは触らない。

## 守ること
1. 鍵なしで返してよいのは**暗号文だけ**（`GET /api/kanri-live`）。平文を返す口と書く口は、全部 `authorize()` を通す。新しい鍵は作らない。今ある `TCC_AGENT_TOKEN` / `TCC_ACCESS_TOKEN` を使う。
2. お金の数字は書けない。書けるのは下の表の項目だけ。HTMLは通さない。リンクは https だけ。
3. 変更は消さずに足していく（追記だけの表）。変更前の値、だれが、いつ、理由を残し、番号を言えば戻せる。
4. ログ、エラー文、PR、Slackに、鍵と項目の中身を書かない。試験データは作り話にする（このリポジトリは公開）。
5. 有料の設定を足さない。定期実行を足さない。今あるAPIとMCPの動きを変えない。

## 保存（D1 `HIRO_DATA`、`migrations/hiro-data/20261229_kanri_live.sql`）
```sql
CREATE TABLE IF NOT EXISTS kanri_item (k TEXT PRIMARY KEY, label TEXT NOT NULL, base TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS kanri_change (n INTEGER PRIMARY KEY AUTOINCREMENT, k TEXT NOT NULL, f TEXT NOT NULL, old TEXT NOT NULL, new TEXT NOT NULL, by_ TEXT NOT NULL, at TEXT NOT NULL, why TEXT NOT NULL, undo_of INTEGER);
CREATE INDEX IF NOT EXISTS kanri_change_kf ON kanri_change (k, f, n);
```
- `kanri_item.k` は `bank:ID` `prop:ID` `task:ID` `work:ID`。`base` は版に入っている値のJSON `{state,next,who,due,link}`。中身はClaudeが版ごとに入れる。
- 特別な行 `k='_meta'`：`base` は `{"fold":番号,"deny":["書けない語",…]}`。`fold` 以下の変更は、もう版に入っている。
- いまの値＝その k,f で `fold` より新しい最後の `new`。無ければ `base`。

## 書ける項目
| f | 中身 | 決まり |
|---|---|---|
| state | 状態 | `me` `ai` `wt` `new` `ok` `no` のどれか |
| next | 次の一手 | 1〜40文字（task は90文字まで） |
| who | 担当 | `太田さん` `AI` `相手` `担当はまだ` のどれか |
| due | 期限 | `YYYY-MM-DD`（実在する日、日本時間の今日以降）か、空文字 |
| link | 関連リンク | `{"t":"名前 1〜30文字","u":"https://…"}` か、空文字。u は `new URL()` で読め、https、ユーザー名とパスワードなし、400文字まで、空白・`"`・`'`・`<`・`>`・`\`・制御文字なし |

文（next、link.t、why）に共通：前後の空白を取る。改行と制御文字、`< > { } \` バッククォート、`http:` `https:` `www.` `@`、電話番号の形（`0\d{1,4}-?\d{2,4}-?\d{3,4}`）、お金と率（数字の後に 億・万・円・%・％・パーセント。全角の数字も）、`_meta.deny` の語があれば 422。
知らない k、知らない f、余分なキーは 422。why は必須で1〜120文字。

## 口
### `GET /api/kanri-live`（鍵なし、暗号文だけ）
平文 `{"n":最後の番号,"items":[{"k","f","v","n","at"}…]}`（`fold` より新しい、項目ごとの最後の1つだけ。why と by は入れない）を、呼ばれるたびに暗号にして返す。
```
{schema:"kanri-live-v1", keyId, sha256:平文のSHA-256(hex), wrappedKey, iv, cipher}   … どれもbase64
```
- 32バイトの使い捨ての鍵で AES-256-GCM（iv 12バイト、AAD は `kanri-live-v1|{keyId}|{sha256}`、タグは cipher の末尾）。その鍵を RSA-OAEP(SHA-256) で包む。
- 公開鍵は、公開済みの `https://investment-plan-2027-2031.pages.dev/kanri/kanri-key-bundle.json` の `publicKey`（spki）と `keyId` を定数で持つ。`SHA-256(publicKey) === keyId` を試験で確かめる。`encryptedPrivate` は写さない。
- `Access-Control-Allow-Origin: https://investment-plan-2027-2031.pages.dev` だけ。`Vary: Origin`、`Cache-Control: no-store`。D1への読みは Cache API で15秒まとめてよい（貯めるのも暗号文だけ）。
- 表が無い、D1に届かない時は 503 と `{"error":"unavailable"}`。

### `GET /api/kanri`（鍵あり）
- `?q=語` か `?k=bank:ID`：合う行を最大5件、`{k,label,state,next,who,due,link}` の短い形で返す。
- `?history=k`：その項目の最近10件 `{n,f,old,new,by,at,why}`。
- 引数なしは 400（全件は返さない）。

### `POST /api/kanri`（鍵あり、本文は4KBまで、`application/json`）
- `{"k","f","v","why","was"?}` → `{ok,n,k,f,was,now}`。`was` を付けて今の値と違えば 409 と今の値。同じ値なら `{ok,n:null,same:true}`。
- `{"undo":番号,"why"}` → その変更の `old` に戻す新しい変更を足す。その項目に、より新しい変更があれば 409。戻す値には文の決まりを当てない。
- `by` は `X-TCC-Agent`（今のMCPと同じ整え方）。他サイトの `Origin` が付いた書き込みは 403。

### MCP（今の `POST /api/mcp` に3つ足す）
`kanri_find {q?|k?}`、`kanri_set {k,f,v,why,was?}`、`kanri_undo {n,why}`。中身は上と同じ関数を使う。説明文は短く。

## 受け入れ
- [ ] 試験：表の決まりを1つずつ、正しい例と断る例で。`<img onerror>`、`javascript:`、`http://`、`1,000万円`、`3.5％`、過去の日、知らないid
- [ ] 試験：鍵なし・違う鍵で `GET/POST /api/kanri` と MCP が 401/403。`GET /api/kanri-live` の本文に、項目の文字が1つも出ない
- [ ] 試験：自分で作った鍵の組で `kanri-live` を開き、sha256が合う
- [ ] 試験：set → undo で元の値。同じ項目の古い番号の undo は 409。`fold` 以下は live に出ない
- [ ] 今ある試験が全部通る。公開した後、上の2つ目を本番で実際に試す
