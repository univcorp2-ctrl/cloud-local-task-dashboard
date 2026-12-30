# 管理会計ページを1項目ずつ書き換えるAPIとMCP（仕様 v1）

目的：`https://investment-plan-2027-2031.pages.dev/kanri/` の状態・次の一手・担当・期限・リンクを、ページを公開し直さずに1項目だけ変える。
置き場：Cloudflare Worker `kanri-live`（`workers/kanri-live/`、https://kanri-live.univcorp2.workers.dev ）と、D1 `hiro-data` の表2つ（`kanri_base` と `kanri_change`）。タスクコントロールセンターの本体とは分けてあるので、こちらを直しても本体は変わらない。鍵だけを共用する。
/kanri/ 側（読み込みと画面）は別の置き場にあり、このリポジトリには無い。

## 守ること
1. 鍵なしで返してよいのは**暗号文だけ**（`GET /live`）。平文を返す口と書く口は、全部、鍵を確かめてから動く。新しい鍵は作らない。もらった `Authorization` を、タスクコントロールセンターの `POST /api/mcp`（ping）に聞き、通った時だけ動く。鍵は保存せず、ログにも書かない。通った印だけを1分覚える。
2. お金の数字は書けない。書けるのは下の表の項目だけ。HTMLは通さない。リンクは https だけ。
3. 変更は消さずに足していく（追記だけの表）。変更前の値、だれが、いつ、理由を残し、番号を言えば戻せる。
4. ログ、エラー文、PR、Slackに、鍵と項目の中身を書かない。試験データは作り話にする（このリポジトリは公開）。
5. 有料の設定を足さない。定期実行を足さない。今あるAPIとMCPの動きを変えない。

## 保存（D1 `hiro-data`、`workers/kanri-live/schema.sql`）
```sql
CREATE TABLE IF NOT EXISTS kanri_base (id TEXT PRIMARY KEY, body TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS kanri_change (n INTEGER PRIMARY KEY AUTOINCREMENT, k TEXT NOT NULL, f TEXT NOT NULL, old TEXT NOT NULL, new TEXT NOT NULL, by_ TEXT NOT NULL, at TEXT NOT NULL, why TEXT NOT NULL, undo_of INTEGER);
CREATE INDEX IF NOT EXISTS kanri_change_kf ON kanri_change (k, f, n);
```
- `kanri_base` の `base` の行：版に入っている一覧 `{fold,deny,items:[{k,label,base:{state,next,who,due,link}}]}` を、暗号のまま1行で置く。k は `bank:ID` `prop:ID` `task:ID` `work:ID`。版を公開するたびにClaudeが入れ替える。
- `key` の行：Workerが自分で作った鍵の組。公開するほうだけを `GET /pub` で返す。一覧はこの公開鍵で包む（形は `/live` と同じで、schema は `kanri-base-v1`）。
- `fold`：この番号までの変更は、もう版に入っている。`deny`：書けない語。行の `lock`：お金の数字が入っていて、ここからは変えられない項目。
- いまの値＝その k,f で `fold` より新しい最後の `new`。無ければ `base`。

## 書ける項目
| f | 中身 | 決まり |
|---|---|---|
| state | 状態 | `me` `ai` `wt` `new` `ok` `no` のどれか |
| next | 次の一手 | 1〜40文字（task は90文字まで） |
| who | 担当 | `太田さん` `AI` `相手` `担当はまだ` のどれか |
| due | 期限 | `YYYY-MM-DD`（実在する日、日本時間の今日以降）か、空文字 |
| link | 関連リンク | `{"t":"名前 1〜30文字","u":"https://…"}` か、空文字。u は `new URL()` で読め、https、ユーザー名とパスワードなし、400文字まで、空白・`"`・`'`・`<`・`>`・`\`・制御文字なし |

文（next、link.t、why）に共通：前後の空白を取る。改行と制御文字、`< > { } \` バッククォート、`http:` `https:` `www.` `@`、電話番号の形（`0\d{1,4}-?\d{2,4}-?\d{3,4}`）、お金と率（数字の後に 億・万・円・%・％・パーセント。全角の数字も）、`deny` の語があれば 422。
知らない k、知らない f、余分なキーは 422。why は必須で1〜120文字。

## 口
### `GET /live`（鍵なし、暗号文だけ）
平文 `{"n":最後の番号,"items":[{"k","f","v","n","at"}…]}`（`fold` より新しい、項目ごとの最後の1つだけ。why と by は入れない。乱数を混ぜ、長さを4KBごとにそろえるので、sha256や長さから中身を言い当てられない）を、呼ばれるたびに暗号にして返す。
```
{schema:"kanri-live-v1", keyId, sha256:平文のSHA-256(hex), wrappedKey, iv, cipher}   … どれもbase64
```
- 32バイトの使い捨ての鍵で AES-256-GCM（iv 12バイト、AAD は `kanri-live-v1|{keyId}|{sha256}`、タグは cipher の末尾）。その鍵を RSA-OAEP(SHA-256) で包む。
- 公開鍵は、公開済みの `https://investment-plan-2027-2031.pages.dev/kanri/kanri-key-bundle.json` の `publicKey`（spki）と `keyId` を定数で持つ。`SHA-256(publicKey) === keyId` を試験で確かめる。`encryptedPrivate` は写さない。
- `Access-Control-Allow-Origin: https://investment-plan-2027-2031.pages.dev` だけ。`Vary: Origin`、`Cache-Control: no-store`。
- 表が無い、D1に届かない時は 503 と `{"error":"unavailable"}`。

### `GET /item`（鍵あり）
- `?q=語` か `?k=bank:ID`：合う行を最大5件、`{k,label,state,next,who,due,link}` の短い形で返す。
- `?history=k`：その項目の最近10件 `{n,f,old,new,by,at,why}`。
- 引数なしは 400（全件は返さない）。

### `POST /item`（鍵あり、本文は4KBまで、`application/json`）
- `{"k","f","v","why","was"?}` → `{ok,n,k,f,was,now}`。`was` を付けて今の値と違えば 409 と今の値。同じ値なら `{ok,n:null,same:true}`。
- `{"undo":番号,"why"}`（MCPは `n`）→ その変更の `old` に戻す新しい変更を足す。その項目に、より新しい変更があれば 409。戻す値には文の決まりを当てない。
- `by` は `X-TCC-Agent`（英数字だけ）。`Origin` が付いた読み書き（ブラウザから）は 403。

### MCP（`POST /mcp`、Streamable HTTP、鍵あり）
`kanri_find {q?|k?}`、`kanri_set {k,f,v,why,was?}`、`kanri_undo {n,why}`。中身は上と同じ関数を使う。説明文は短く。

## AIへの指示（v1.1）

- 保存：`kanri_ask`（指示）と `kanri_ask_ev`（進み）。足すだけで、書き換えない。状態は最後の1行。
- `POST /say`（画面から）：`{tk,k,l,t,rid}` で書く、`{tk,n,re}` で返事、`{tk,n,x:true}` で取り消し。
  - `tk` は券。`/live` の暗号文の中にだけ入るので、閲覧キーで開いた画面だけが読める。Workerの中の鍵で署名し、30分で切れる（画面が自分で取り直す）。漏れた時は、`kanri_base` の `key` の行を作り直すと、全部の券がすぐ無効になる。できるのは指示を書くことだけで、行の書き換えと読み取りはできない。ページの中に、書き込み用の鍵は置かない。
  - Origin がダッシュボードの時だけ通す。`rid` が同じ送り直しと、動いている同じ文の2度押しは1件にまとめる。1時間に60件まで、1件600文字まで。
- `GET /ask` と `POST /ask`（鍵あり、AIから）。同時に受け取っても、片方だけが通る。続きは、受け取った時の `run` を持つAIだけが書ける。2時間たっても知らせが無い時は、ほかのAIは `no` で止めるだけで、やり直さない（もう外へ出した後かもしれないため）。返事と取り消しは、画面で見ていた時の番号 `e` が違えば断る。
- AIの名前（`X-TCC-Agent`）は自分で名乗るだけで、本人の証明ではない。鍵は全部のAIで1つなので、協力して動く前提。ほかのAIの仕事を止めるのは `run` の番号だけで、列へ入れるのはPCの受け取り係だけにする。
- 受け取りの係は、銀行への連絡、お金、契約、削除、公開の指示を語で見分け、AIが「終わった」と答えても `wait` で止める。AIへの文だけに頼らないため。
- 画面の状態：送った（`new`）→ 受け取った（`got`。受け取りの係が見た時だけ）→ AIが進めている（`go`。AIが動き始めた時だけ）→ 一言待ち（`wait`）→ 終わった（`ok`）か、できなかった（`no`）。
- `/live` に、係が最後に見た時刻（`poll`）を入れる。係が動いていない時に「受け取った」と見せないため。

## 受け入れ
- [x] 試験：表の決まりを1つずつ、正しい例と断る例で。`<img onerror>`、`javascript:`、`http://`、`1,000万円`、`3.5％`、過去の日、知らないid
- [x] 試験：鍵なし・違う鍵で `GET/POST /item` と `/mcp` が 401/403。`GET /live` の本文に、項目の文字が1つも出ない
- [x] 試験：自分で作った鍵の組で `kanri-live` を開き、sha256が合う
- [x] 試験：set → undo で元の値。同じ項目の古い番号の undo は 409。`fold` 以下は live に出ない
- [x] 今ある試験が全部通る
- [x] 指示の往復（書く、受け取る、進める、聞く、返事、終わる）、取り消し、2度押し、切断のあとの続き、券の切れと作り替えを試験で確かめる
- [ ] 公開した後、鍵なしで読めず書けないこと、見本の1項目の変更と戻しを、本番で実際に試す
