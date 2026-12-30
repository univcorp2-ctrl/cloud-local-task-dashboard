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
