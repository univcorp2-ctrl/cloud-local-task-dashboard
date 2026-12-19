# タスクコントロールセンター / Task Control Center

**AI共通改修入口:** [docs/TASK_CONTROL_CENTER.md](docs/TASK_CONTROL_CENTER.md) — GitHub・Drive・Notionから名称・別名でこのリポジトリを特定。

![GPT Image generated concept](docs/assets/generated-readme-hero.png)

> GPT Imageで作成した画面コンセプトをもとに、同じ情報設計・配色・レスポンシブ構成で実装した定期タスク統合ダッシュボードです。

<p align="center"><img src="docs/assets/dashboard-concept.svg" alt="Task Control Center dashboard concept" width="100%"></p>

## Production

- **Dashboard:** https://cloud-local-task-dashboard.pages.dev
- **Health:** https://cloud-local-task-dashboard.pages.dev/api/health
- **Snapshot:** https://cloud-local-task-dashboard.pages.dev/data/tasks.json
- **Branch:** `main`

## What it does

- Windows Task Scheduler、cron、systemd timers、launchdを収集
- GitHub ActionsとCloudflare Workers Cron Triggersを収集
- 成功・失敗・実行中・停止中、次回実行、成功率、接続元を一画面に統合
- PCとスマートフォンに対応
- 60秒ごとの画面更新、クラウド15分間隔、ローカル5分間隔
- GitHub Actionsでテスト、ビルド、成果物アップロード
- Cloudflare Pagesへ本番公開
- Google Driveへリポジトリ全体を自動同期

## Architecture

```mermaid
flowchart LR
  PC[Windows / macOS / Linux] --> Agent[Python collector]
  GH[GitHub Actions] --> CloudCollector[Cloud collector]
  CF[Cloudflare Cron] --> CloudCollector
  Agent --> JSON[(Task snapshot JSON)]
  CloudCollector --> JSON
  JSON --> UI[React dashboard]
  UI --> Pages[Cloudflare Pages]
  Repo[GitHub] --> Drive[Google Drive backup]
```

Detailed design: [docs/architecture.md](docs/architecture.md)  
Initial setup: [docs/setup.md](docs/setup.md)

## Development

```bash
npm install
npm run dev
```

```bash
npm run lint
npm test
npm run build
python -m unittest discover -s agent -p 'test_*.py'
```

## Production requirements

The demo needs no secret. Real cloud collection uses only the secret names documented in `docs/setup.md`. Local publishing uses a repository-scoped fine-grained GitHub token kept on that machine. Put Cloudflare Access in front of the custom domain before publishing sensitive task metadata.

## Project map

- `src/` — React dashboard
- `agent/` — cross-platform collectors
- `scripts/` — one-command agent installers
- `functions/api/health.ts` — Pages health endpoint
- `.github/workflows/ci.yml` — CI and 15-minute cloud collection
- `docs/architecture.md` — architecture and data flow
- `docs/setup.md` — initial connection guide
- `docs/ai-quotas.md` — quota sources, freshness and sanitized Claude snapshot contract


## かながわ信金：公開比較と非公開の調査差分

- `/kanashin-ranking` は公開広告だけで作った比較スナップショットです。価格や利回りは広告値で、正式推薦・銀行承認ではありません。リンク不達や広告間の矛盾は再確認に回し、成約・売止め扱いにしません。新しい調査結果は下記の非公開リストで確認します。
- 現行DB：`/api/private-kanashin?mode=inventory&bank=kanashin&area=all&sort=score`（銀行候補タグ。掲載状態・正式推薦・案件承諾は別）。
- 神奈川県のAI調査差分：`/api/private-kanashin?mode=research&area=神奈川県&sort=new`。既存のD1取り込み結果と混同しないため、観測は正式推薦・銀行タグ・他の媒体行を上書きせず、調査候補として表示します。
- 分析履歴：`/api/private-kanashin?mode=archive&bank=kanashin`。D1で固定URLが一意に紐付いたものだけ、掲載観測・再確認・掲載終了・成約の状態を添えます。一致しない履歴は未確認です。

### 既存の認可済みMCPクライアント向け

既存の `/api/kanashin-mcp` の認可・権限のまま、次の小さい差分フローを使います。トークンをチャット・ソースコード・レポートに載せません。

1. 調査担当（Muse、Antigravity、Codex等）は原典を確認し、広告固定IDを `provider:listingID` として共有します。広告の表示と売主原文の販売状況は別です。403・429・404・一覧への転送だけなら要確認に留めます。
2. `property_observation_heads({recordKeys:[...]})` で最大20件のキーを読みます。戻り値は存在、ハッシュ、最終観測日、状態だけです。件数が多い場合は20件ずつ。メール・資料本文や住所は返しません。
3. 事実が変わった1件だけ `property_observe` に渡します。新規は空の `expectedRowHash` と実証済みの名前・住所・金額が必要です。既存は取得したハッシュと変更項目のみ。全件の再送・全文要約は不要です。根拠URL・タイムゾーン付き観測日時と、再送時も同じ操作IDを使用します。
4. 競合時は同じキーを再取得し、新しい原典を再照合してから次の差分を作ります。古い観測、確認不能なステータス、未取得の根拠を上書きしません。単なるリンク不通を `ended` や `sold` として登録しません。認可されていないエージェントに資格情報を転送しません。

この経路はランキング承認・買付・資料請求・メール送信・一般公開を行いません。既存の承認済み正本／アーカイブの切替とは別です。
