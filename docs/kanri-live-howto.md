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
