# タスクコントロールセンター / Task Control Center (TCC)

## AIエントリーポイント（30秒で特定）
正式名: タスクコントロールセンター。旧名: AI Operations Hub / Cloud Local Task Dashboard。
別名: タスク、タスクコントロール、コントローラー、ダッシュボード、統合ダッシュボード、開発管理、オペレーションハブ、Task Control Center、TCC。
「タスク」などの一般語は会話文脈により判定。固有のWebアプリ名を指している場合はそのリポジトリへ。

- 本番: https://cloud-local-task-dashboard.pages.dev/#overview（統合ホーム）／ #development
- GitHub正本: https://github.com/univcorp2-ctrl/cloud-local-task-dashboard
- Notion AI索引: https://app.notion.com/p/40810562e58b811aa7a9ca50e2d29f9e
- Google Drive: https://drive.google.com/drive/folders/1Azk8BEl0dkiE1iiAlfZj9_PRDTrgwkJG
- ユーザー追加用Sheet: https://docs.google.com/spreadsheets/d/1O8OoxxzNH91wRFdTjyx56Jr6l-_KIdQjUVFeoliuUVM/edit

## 改修箇所
- `#overview`（既定ホーム）: `src/OverviewPage.tsx`, `src/QuotaGauges.tsx`, `src/controlState.ts`, `src/ConnectDialog.tsx`, `src/overview.css`。データは `/api/state`（KV）＋ `/api/external/*` ＋ 既存JSON。詳細 [control-state-api.md](control-state-api.md)。
- 状態API/MCP: `functions/_lib/{state,mcp,auth,notion}.ts`, `functions/api/state/*`, `functions/api/mcp.ts`。テスト `functions/_lib/__tests__/`。
- `#development`: `src/DevelopmentProgressPanel.tsx`, `src/development-progress.css` とデータ `public/data/development-progress.json`。
- `#my-tasks`: `src/ManualTasksPanel.tsx` + `functions/api/private-tasks.ts`。Notion本人タスクAPIのJWT保護と統合DBの本人確認が必要。
- `#automation`: `src/OperationsOverview.tsx`, `src/TokenUsagePanel.tsx`, `src/QuotaStrip.tsx`, `scripts/collect_ai_quotas.py`。
- 共通ナビ・アプリ追加: `src/App.tsx`, `src/appLinks.ts`。新リンクはユーザー追加Sheetを受け付け、AIが有効性・掲載許可を検証してから変更。
- 収集と公開: `scripts/refresh_inventory_and_publish.py`。秘密・私的ページ情報は静的JSONへ出さない。

## 本人ログイン（メール・パスワード）

本人のブラウザでは [ログイン](https://cloud-local-task-dashboard.pages.dev/api/owner-login?view=background) を使用。未接続時にペアリングやトークン入力を先に出さない。初回設定・再設定は同じ画面の「パスワードを設定・再設定」で本人が確認コードを送信し、確認後に新しいパスワードを設定する。自動送信はしない。認証後は許可された元の画面に戻る。メール・パスワード・確認コードを公開資産に保存しない。接続済み端末の詳細設定と、AIの既存MCP・専用キー／登録は別経路。

## 取引・関係者 CRM（本人用）

`#crm` は買付・打診の返信、条件マッチ（未送信）、期限到来フォローを本人認証後にだけ表示。入口から既存のメール・パスワード認証へ遷移できる。読み取り専用 `GET /api/crm` は既存 `TCC_STATE` 内の `private:crm:v1` のみ参照し、代理AI/Botキーは利用不可。送信・下書き・外部書込機能はない。

形式は `{checkedAt, coverage:[{view,state,detail,total?}],rows:[{id,view,title,party?,status,summary,evidenceUrl,observedAt,dueAt?}]}`。view は `buy_replies`、`matches_unsent`、`followups_due`。coverage は全3種類を重複なく列挙し、`verified`、`partial`、`unavailable` のいずれか。範囲・ソースや照合の限界は detail に簡潔に記す。独立に確認した対象総数だけを任意の total に入れる。読み込み済みの行数と総数を別表示し、25件ずつページ送り。300件を超える入力は切り捨てず拒否する。日付はタイムゾーン付きISO8601。followups_due は原本で確認した期限が確認基準以下であるものだけ。未取得は0件扱いしない。原本メール全文や資格情報は保存せず、許可されたHTTPS原本リンクと最小限の業務概要だけを含める。実データをGit、Vite資産、公開JSONに保存しない。

## 本人ログインと実データ鮮度（2026-12-25）

メール・パスワードで発行されたHttpOnlyセッションも `/api/state` で既存の `authorize()` により検証する。認証なしは公開集計のみ、明示的な無効キーは拒否。認証が失われたら画面の private データを消去する。ホームと裏方最上部に、実行元の観測時刻を伴う状態・AIの現在担当・直近成功イベント・連絡ログを表示する。45分を過ぎた実行元は未確認、enabledのみを実行中にしない。本人停止・修復中は時刻付き明示証跡が必要。移管台帳を実行数に加算しない。旧担当別カードと使用量は詳細に保持。

Claudeの既存同期ツール `public/tools/claude_jobs_sync.py` は実際の list_triggers 取得タイムスタンプを保存し、その時刻から45分超・時刻なし・未来の原本は送らない。明示JSONに原本時刻がない場合のみ、実取得時刻を `--observed-at` で渡す。原本に含まれる時刻を上書きしない。送信時刻を観測時刻に補完する旧動作は廃止。

ホームのタスクは既存Notion正本を直接再取得し、最終完全取得時刻と取得行の実際の最終更新時刻を分ける。一部取得・未取得を全件・0件とみなさない。物件APIの障害でタスク取得を巻き込まない。次の一手、原本、既存の実装正本URLを見える位置へ。Slack #ai-review の確認済みリンクは既存private KVの `private:ai-review-links:v1` から `GET /api/private-ai-review-links` により本人のみに提供。最新照合時刻を付し、ライブ取得とは別。実URL・本文を公開Gitへ入れない。

## 全AI運用ダッシュボードの統合入口（本人用）

TCCのホームと `#background` から、既存の本人限定ダッシュボードを開く。既存のログイン・正本・ACLを維持し、画面データを複製しない。 `GET /api/private-ai-operations` は本人認証（owner）のみ。実URLは既存KVの `private:ai-operations-link:v1` に保存し、Gitや公開静的資産・一般公開APIには含めない。未設定と未確認を区別し、匿名・代理AI・書込リクエストは拒否する。リンク先でも既存のChatGPT認証が必要な場合がある。

## 自動化の集約・停止状況（本人用）

`#background` の「自動化の集約・停止状況」は既存本人認証が必要。読み取り専用 `GET /api/automation-consolidation` は `TCC_STATE` の `private:automation-consolidation:v1` だけを参照する。公開版・アセット・Gitには記録を入れない。

形式：`{checkedAt: ISO8601, rows:[{id,title,state,replacement?,summary?,evidenceUrl?}]}`。最大300行。state は `kept`（継続確認）、`paused`（停止を設定から再確認済み）、`pending`（判断保留または証拠未取得）。継続と停止は本文の照合結果と信頼済みの証拠リンクが必要。集約先と停止は別行にして、重複IDは不正として拒否する。件数はこのスナップショット内でのみ集計し、未取得を0件や契約枠とみなさない。この画面からジョブの停止・変更はしない。

## 完了チェックと監査
Notionを唯一の正本として扱う。完了チェックは、認証済みNotionの一意の実レコードIDが確認できるときだけ有効。未紐付けはチェック不可（誤更新防止）。
`PATCH /api/private-tasks` が成功後に同じNotionページへ監査ログ追記。ログ追記に失敗した場合は独立の警告を表示。通常画面では完了を非表示、明示した場合だけ完了済みを表示。
Notion PagesのCloudflare Access設定 `CF_ACCESS_TEAM_DOMAIN`, `CF_ACCESS_AUD`, `NOTION_API_TOKEN`, `NOTION_DATA_SOURCE_ID` は秘密のまま設定。未設定は503で閉鎖。設定・E2Eを通さず有効化と報告しない。

## AI残量
2026-10-31以降は `/api/state`（KV）が正本。PC `TCC-Quota-Push`（30分ごと）とMCP `set_quota` が書く。`operations-catalog.json` の quotas は旧経路（参考）。
Codexの実行ログ、Claude Codeステータスライン、Antigravityのローカル使用枠メタデータ、Museの権限済みサニタイズ済みメタデータを用いる。残りトークン数と利用枠％は別物。
残り50%以上=緑、30〜49%=黄、30%未満=赤。未取得/古い/推定を区別。
Claude Codeに既存ステータスライン保持のサニタイズラッパーを設置（実際の利用時のみ観測）。
古いローカル記録や未接続サービスを0%や100%に補完しない。

## AI実行順
1. 正式名・別名からここへ。該当するURLと狙うセクションを特定。
2. 既存README→関連ファイル→テスト→本番設定（最小範囲で読む）。
3. 安全に最小変更。認証・監査・非公開情報の公開防止を維持。
4. npm run lint / npm test / npm run build / Python unit tests。
5. GitHub SHA・CI・Cloudflareデプロイ・本番画面・Notion同期の証跡が揃うまで「本番完了」としない。

## 2026-10-30 恒久運用ルール：全リポジトリ更新後の同期

リポジトリのコード・PR・デプロイ・復旧を実行したときは、必ず同じ作業内で `#development` の進捗、最終検証、次アクション、公開可能なリンクを更新する。**本番 JSON と表示の一致確認ができるまで「完了」にしない。** ユーザー指示の正本は Notion「全ルール集（正本）」および「全153リポジトリ索引」。詳細手順： [REPOSITORY_DASHBOARD_SYNC.md](REPOSITORY_DASHBOARD_SYNC.md)。

## 2026-11-04｜全AIフォローアップ・回答・回収の一元管理（証拠優先）

- **既存正本を再利用**：案件・対外返信・回収のマスターは [Notion 💹 稼ぐパイプライン盤](https://app.notion.com/p/67cfe9e3503444dc9e5aab80d47fa0ea)。2026-11-04に実読した14行はそのまま保持。新しい同義DBを作らない。TCCの [Notionナビゲーション正本](https://app.notion.com/p/40810562e58b811aa7a9ca50e2d29f9e) を起点にする。
- **追加された既存DB項目**：`実行AI`（ChatGPT/Claude/Codex/Muse等、証拠のあるときのみ）、`実行ログURL`（同一案件のチャット/Run/PR/メール証拠）、`最終実行照合日`、`回収検証`（未確認・証拠照合中・請求済・着金確認済・対象外）。`段階`・`次の一手`・`次の一手の期日`・`Hiro判断待ち`・`証拠URL`は既存項目を使用。
- **何が実証値か**：AIが起動・終了した事実と、相手から返信が来たこと、成約、請求、実入金は別の出来事。送信ID/正式な回答原文/契約書/着金証拠にリンクできたときだけ段階を進める。終了コード0、モデルの推定、他AIの未接続セッションは「成功」や「完了」に補完しない。
- **データ経路**：GitHubはコードとCI、Notionはタスク・案件と段階、Gmail等は正規の返信証拠、私的な決済情報は本人確認可能な出所。TCCの公開`/api/state`は匿名では`public_quota_and_heartbeat_only`であり、案件の返信・回収詳細ではない。公開`/data/tasks.json`は2026-10-20生成の過去スナップショット。認証済みプライベートAPIでの実E2Eが済むまでライブ統合を主張しない。
- **実行/送信ガード**：既存顧客への無断連絡、断られた相手への再送、未入金と推測しての督促、同一宛先の重複送信は禁止。各案件の停止・本人承認・契約・支払い・公開の条件を尊重。ウェブ公開用静的JSONに個人メール、会話本文、顧客・銀行情報を出さない。Cloudflare Access/Notion認証を迂回しない。
- **未完了の実装ゲート**：①各AIの実行RunとNotion案件IDの一意紐付け、②private APIに対する接続・本人認証と読み取り専用の集計、③返信/次回確認/回収のUI反映、④Notion→UIの鮮度と一致を本番E2Eで検証。Cloudflare本番配備とそのJS/API検証が終わるまで、GitHubコミットだけで「完成」としない。


## 2026-11-15｜「稼ぐ・投資」ページ（#earn）と共有リンク

- 画面：`#earn`（`src/EarnPage.tsx`, `src/earn.css`）。全体像にはトップ3だけ（`EarnSummary`）。
- 正本：Notion「💹 稼ぐパイプライン盤」（data source `8809b4a7-383a-4ae7-90ce-722a9a6d6a0e`）。1行＝お金になる流れ。
  - 列：種別（稼ぐ案件／投資案件／守り・その他）、判定（集中／育てる／継続／検証中／縮小／停止）、稼げる・自動化・将来性（各1〜5）、現金化日数、評価メモ。
  - 投資案件だけ：必要資金_円、想定年利_%、最大DD_%、含み益の出方。
  - 各AIは触った行の上記の列も更新する（DBの説明欄にも記載）。画面はDBをそのまま表示するので、コードの変更は不要。
- API：`GET /api/earn`（`functions/api/earn.ts`, 整形は `functions/_lib/earn.ts`）。オーナー認証、または共有キー（`X-TCC-Share`）。KVに5分キャッシュ。`?refresh=1` はオーナーだけ。
- 並び順：稼げる点 → 実入金 → 返信率 → 入金が早い順。判定が「停止」の行は最後。
- 共有リンク：`POST /api/share`（オーナーだけ）で `https://…/#earn=<キー>` を発行。読み取り専用で `/api/earn` だけ見られる。再発行すると古いリンクは無効。`DELETE /api/share` で無効化。キーはKV `tcc:share:earn:v1`。公開の静的ファイルやリポジトリには案件名・相手先名を置かない（このリポジトリは public）。
- 投資案件はペーパー検証の情報だけを載せる。AIは売買しない。
- 旧「Earn Lab 実験DB」のカテゴリー別集計（`/api/private-earnlab`）は、全体像の「くわしいデータ」の中に残した（実験DBは 2026-11-02 で更新が止まっている）。

## 2026-12-21｜#hub「今日やること」チェックリスト

- 画面：`#hub` 最上部 `src/DailyChecklist.tsx`。チェックは即保存（失敗時は元に戻して表示）、端末にも最後の状態を保持。
- API：`functions/api/private-daily.ts`（本人トークンでGET/PATCH、PUTは本人またはエージェントトークン）。個人情報を含むため公開リポジトリ・静的JSONには置かず KV `TCC_STATE` に保存。
- 毎朝の書き込み：KVキー `private:daily:list:YYYY-MM-DD` に `{"markdown":"<Obsidianデイリーノート全文>","updatedAt":"<ISO>"}` を書く（Cloudflare KV API か `PUT /api/private-daily {date, markdown}`）。`- [ ]` / `- [x]` 行と `##` 見出しだけを読む。チェック状態は `private:daily:checks:YYYY-MM-DD`。当日分が無ければ直近7日の最新を「今日分未着」と表示。
