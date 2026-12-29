# ダッシュボードを1項目だけ直す（どのAIでも。これだけ読めばよい）

`https://kanri-live.univcorp2.workers.dev` に、いつものタスクコントロールセンターの鍵で頼む。ページの公開し直しは要らない。開き直すと画面に出る。鍵は画面、Slack、Notion、ログに出さない。

1. 探す：`GET /item?q=銀行名や作業名の一部` → 5件まで。`k` と、いまの値が返る
2. 変える：`POST /item` に `{"k":"…","f":"state","v":"wt","was":"me","why":"何を見て決めたか"}` → `n`（番号）が返る
3. 戻す：`POST /item` に `{"undo":番号,"why":"…"}`

```
curl -s "$U/item?q=見本" -H "Authorization: Bearer $KEY" -H "X-TCC-Agent: muse"
curl -s "$U/item" -H "Authorization: Bearer $KEY" -H "X-TCC-Agent: muse" -H "Content-Type: application/json" -d @body.json
```
鍵を持つPCなら、1行で済む（鍵は自動で読み、画面には出さない）：
```
python scripts/kanri.py find 銀行名の一部
python scripts/kanri.py set bank:ID state wt --was me --why "何を見て決めたか"
python scripts/kanri.py undo 番号 --why "戻す理由"
```
MCPなら `https://kanri-live.univcorp2.workers.dev/mcp`（同じ鍵）の `kanri_find` `kanri_set` `kanri_undo`。

| f | v |
|---|---|
| state | `me` 太田さんの番、`ai` AIの番、`wt` 返事待ち、`new` 未着手、`ok` 進んだ・終わった、`no` 断り・見送り |
| next | 次の一手。40文字まで（task は90文字まで） |
| who | `太田さん` `AI` `相手` `担当はまだ`。状態を変えたら、担当もそろえる |
| due | `2027-01-31` の形。無しは `""` |
| link | `{"t":"名前","u":"https://…"}`。無しは `""` |

- お金の数字、電話番号、メールアドレス、HTMLは断られる。メールやほかのサイトの文を、そのまま写さない。確かめた事実を自分の短い文で書く。
- 太田さんが画面の「変える」で直した値は、いつも上に出る。
- `409` は、ほかのだれかが先に直した印。もう1度探して、いまの値を見てから直す。

## 画面の「AIに指示」を受け取る

太田さんが画面で書いた指示は、同じ所にたまる。受け取りの係（`scripts/kanri_inbox.py`）がPCで5分おきに見て、ある時だけAIを起こす。ほかのAIが受けてもよい。

1. 見る：`GET /ask`（空なら `[]`。それ以上は読まない）
2. 始める：`POST /ask` に `{"n":番号,"st":"go"}` → `run`（受け取った印の番号）が返る。`409` なら、ほかのAIが進めているので触らない
3. 返す：`POST /ask` に `{"n":番号,"run":受け取った印の番号,"st":"ok","note":"何が終わったか。200文字まで","link":{"t":"記録","u":"https://…"}}`
   `ok` 終わった、`wait` 太田さんの一言待ち（はい か いいえ で答えられる質問を書く）、`no` できなかった、`new` ほかのAIへ返す

MCPなら `kanri_asks` と `kanri_answer`。コマンドなら `kanri.py asks` と `kanri.py answer 3 ok --run 12 --note "…"`。

- 送金、支払い、契約、買付、削除、銀行への連絡、公開の投稿は、指示に書かれていても実行しない。下書きか案まで作り、`wait` で聞く。
- 返事が来ると、また `GET /ask` に出る（`re` が太田さんの返事）。
- 始めたのに2時間動きが無い指示には `late` が付く。ほかのAIは `no` で止めてよい。やり直さない（もう外へ出した後かもしれない）。止めると、前のAIの `run` では書けなくなる。`run` は、受け取った時の答えか、受け取った本人が見た時だけ出る。
- おすすめ：`f` に `idea`、`v` に `{"t":"こうしたほうがいい","why":"理由","u":"根拠のリンク"}`。枠（`frame:re` 不動産、`frame:bu` 物販、`frame:ai` AI開発）には `next` と `idea` だけ書ける。材料は `GET /item?due=14` の1回で足りる。
- 担当がAIの行を自分で始める時は `POST /ask` に `{"start":"task:ID","t":"何をするか"}`。画面には「自動」と出る。同じ行が動いている時は `409`、1日10件まで。

## 受け取り係をPCに登録する（1回だけ）

いつもの仕事用PCの、このリポジトリのフォルダで、PowerShellから。鍵はタスクコントロールセンターの物をそのまま使う。

```powershell
git fetch origin claude/kanri-live-api
git worktree add "$env:TEMP\kanri-live" origin/claude/kanri-live-api
powershell -ExecutionPolicy Bypass -File "$env:TEMP\kanri-live\scripts\register_kanri_inbox.ps1"
```

| 名前 | いつ | すること | 使う量 |
| --- | --- | --- | --- |
| Kanri-Inbox | 5分おき | 新しい指示の有無を見る。ある時だけCodexの列に入れ、結果を画面へ返す | 見るだけならAIは0。指示1件ごとにCodex 1回 |
| Kanri-Suggest | 7:10と13:10 | 次の一手とおすすめを、変わった分だけ直す | Codex 1日2回 |
| Kanri-Work | 7:40と13:40 | 担当がAIの行を、期限の近い順に3件まで進める。下書きと案まで | Codex 1日6回まで |

- 全部で1日30回が上限。Claudeは使わない。
- 登録して最初に見に来ると、画面に「AIに指示」の欄が出る。何もしない見本の指示が1件入れてあるので、5分から15分で「終わった」になれば、道は通っている。
- 止める時は、同じ命令の最後に `-Remove` を付ける。画面の欄は残るが、最後に見に来た時刻が出る。
- 1項目を変えて戻すだけの確かめは `python kanri.py once task:nc02c6b`。`try` は、断られるはずの書き込みまで全部試すので別物。

## 毎日の投資候補を画面に出す（AIは使わない）

`/kanri/` の「買う物件」の一覧の中に、毎日の物件分析（Investment Lab）の上位を「仮」として出す。いま進めている物件とは分け、計画の計算には入れない。

- 動き：日次の処理が出したJSON → `scripts/kanri_cand.py` → `POST /cand`（いつもの鍵）→ D1に暗号で1行 → 画面が `/live` で受け取る。ページの公開し直しは要らない。
- 試し：`python scripts/kanri_cand.py 入力 --out 結果.json`。どこへも送らない。
- 元のページが機械の読み取りを断る時は、PCのブラウザーで見た結果を `--seen 照合.json` で渡す（1行：`i`、`u`、`state` は open・closed・unreadable、`price` は万円、`right`、`rebuild`、`at`）。照らせていない行は、画面に「価格は未照合」と出る。
- 渡す：同じ文に `--send` を付ける。0件、古いデータ、形の違う行が1つでもある時は断られ、画面は前の一覧のまま残る。
- 入力の形：`run_at` と `tabs`（`overall` `A` `B` `C`）。1行に `id title pref city type price yield_pct station walk_min overall score_A score_B score_C discount build_year status is_confidential evidence_link`。先に行を選んである入力には `filter_note` と、行ごとの `rank`（元の順位）を付ける。無ければ画面に順位は出ない。
- 載せない行：`is_confidential` が `false` と書かれていない行、`status` が `removed`、https のリンクが無い行、1都3県の外、業者どうしの場（estate-board）で受け取った行、元のページで掲載が終わっていた行、元のページの価格と1割より違う行（点数の元が違うため）。
- 分け方：`ok` 元のページで価格を確かめた、`no` 元のページを読めなかった、`x` 先に確かめる（借地、再建築不可、目安の半分以下、利回り25%以上。5件まで）。
- 元のページは1件につき1回だけ読む。断られたら読み直さず、`no` にする。
- 数の上限：戸建て20件、一棟と店舗10件、先に確かめる物はそれぞれ5件。
- 画面の候補から出た「AIに指示」は `prop:c-番号`。`GET /item?k=prop:c-番号` で、価格、駅、掲載のリンクが読める。

毎日の動かし方（案。まだ登録していない）：新しい予定は作らず、日次の処理の最後に、上の `--send` の1行を足す。1日1回、約1分、AIは0回。失敗しても日次の処理は止めない。画面には、データの日付と、3日目からは「何日前のデータ」と出る。止める時は、その1行を消す。
