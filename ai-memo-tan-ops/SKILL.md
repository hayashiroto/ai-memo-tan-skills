---
name: ai-memo-tan-ops
description: AIメモたん（aimemotan.com）のメモを OAuth 経由で読み書きし、LINE グループへ送信するワークフロー。「メモを見せて」「メモを検索して」「これをメモして」「あのグループに送って」のように AIメモたん の保存済みメモやグループ送信を操作したいときに使用する。Pro プランの資格情報が必要。グループ送信は実送信のため、実行前の確認が必須。
---

# AIメモたん Ops

## 概要
AIメモたん は LINE で送ったテキストをメモとして保存し、Wiki 化して振り返れるサービス。このスキルは Pro ユーザー向けのエージェント API（OAuth 2.0 client credentials）を使い、ブラウザを開かずにメモの `list` / `search` / `add` と、登録済み LINE グループへの `group send` を実行する。操作対象は常に資格情報の所有ユーザー本人のメモと、ボットが参加している登録済みグループだけに限られる。

## クイックワークフロー
1. `node scripts/amt.mjs whoami` で資格情報とスコープを確認する。未設定なら下の「初回セットアップ」をユーザーに案内する。
2. 依頼内容から操作を決める。判断に迷ったら [references/api-reference.md](references/api-reference.md) のコマンド表を参照する。
3. コマンドを実行し、結果をユーザーへ要約して伝える。メモ本文をそのまま大量に貼らず、件数と要点を先に伝える。
4. **グループ送信は実送信**。実行前に必ず宛先グループ名と本文を提示してユーザーの確認を取り、確認が取れた場合だけ `--yes` を付けて実行する。

## 初回セットアップ（ユーザーに依頼する手順）
資格情報はユーザー本人が Web UI で発行する。エージェントが代理発行することはできない。

1. https://aimemotan.com にサインインし、Pro プランであることを確認する。
2. 設定画面の「AI連携」（Pro 限定）で、用途名（例: `Claude Code`）と許可するスコープを選んで「資格情報を発行」を押す。
3. 表示された環境変数をそのままシェルに設定する。**client_secret はこの1回しか表示されない。**

```bash
export AMT_API_BASE="https://xxxxxxxx.lambda-url.ap-northeast-1.on.aws"
export AMT_CLIENT_ID="amt_c_..."
export AMT_CLIENT_SECRET="amt_cs_..."
```

4. `node scripts/amt.mjs whoami` が `{"userId": ..., "plan": "pro", ...}` を返せば準備完了。

スコープは必要なものだけ渡すのが望ましい。読み取りしかしないエージェントには `memo/read` だけを付ける。

## 入力解釈ガイド
### 操作の判定
- 「メモを見せて」「最近のメモは？」→ `memo list`（新しい順。既定20件）。
- 「◯◯についてのメモある？」「◯◯を検索して」→ `memo search ◯◯`（本文の部分一致、大文字小文字は無視）。
- 「これをメモして」「メモに残して」→ `memo add <本文>`。保存したメモは通常のメモと同じく Wiki の日次バッチ取り込み対象になる。
- 「どのグループに送れる？」→ `group list`。`status` が `active` のグループだけ送信できる。
- 「あのグループに送って」→ `group send`。**必ず事前確認**（下記）。

### グループ送信の事前確認（必須）
`group send` は実際に LINE グループへ投稿され、取り消せない。次をすべて守ること。

1. `group list` で宛先の正式なグループ名（または groupRef）を確認する。同名グループがある場合は groupRef（PK）で一意に指定する。
2. 宛先グループ名と本文の全文をユーザーに提示し、送信してよいか確認を取る。
3. 確認が取れたら `--yes` を付けて実行する。`--yes` が無い実行は内容を表示するだけで送信されない。
4. 応答の `alreadySent: true` は「同じ宛先＋同じ本文は送信済み（二重送信防止）」という意味。文面を変えない限り再送はできない。

### 対象の決定
- メモの読み書きは資格情報の所有ユーザー本人の分だけ。ほかのユーザーのメモには構造的に到達できない。
- 所有ユーザーの LINE 連携が済んでいないとメモ系は `line_link_required` になる。その場合は設定画面での LINE 連携を案内する。

## 実行手順
### 1. 事前チェック
- `node --version` が 20 以上であること（組み込み `fetch` を使用）。
- `env | grep AMT_` で3つの環境変数が揃っているか確認。
- `node scripts/amt.mjs whoami` で `plan: "pro"` とスコープ、`lineLinked: true` を確認。`plan_required` が返る場合は Pro が失効している。

### 2. コマンド構築
```bash
# 疎通確認
node scripts/amt.mjs whoami

# メモ一覧（最大100件、既定20件）
node scripts/amt.mjs memo list --limit 50

# 続きを取得
node scripts/amt.mjs memo list --next <nextToken>

# メモ検索
node scripts/amt.mjs memo search 会議

# メモを保存
node scripts/amt.mjs memo add "明日の会議は10時から。資料は前日に共有する"

# 送信できるグループの一覧
node scripts/amt.mjs group list

# グループへ送信（事前確認のうえ --yes を付ける）
node scripts/amt.mjs group send "グループ名" "投稿する本文" --yes
```

### 3. 監視すべき出力
- `memo list` 成功時: `items[].date` / `content` / `createdAt`、続きがある場合は `nextToken`。
- `memo add` 成功時: `memo.date` と `memo.createdAt`（201）。保存したメモは Web アプリのメモ一覧にも同じ形で並ぶ。
- `group send` 成功時: `sent: true` と `postId`、`groupName`。`alreadySent: true` なら二重送信防止で送信されていない。
- エラーは `エラー (HTTP nnn) [code]: メッセージ` 形式で stderr に出る。`ヒント:` 行があればそれに従う。

### 4. 完了確認・共有
- メモ保存後は `memo list` の先頭に同じメモがあることを確認してから完了を伝える。
- グループ送信後は `sent` / `alreadySent` の別と宛先グループ名を伝える。本文の全文を繰り返し貼らない。

## トラブルシュート
- **`invalid_client` (401)**: `client_id` / `client_secret` の取り違え、または設定画面で失効済み。ユーザーに再発行を依頼する。
- **`plan_required` (403)**: 所有ユーザーの Pro が切れている。プラン状況の確認を依頼し、操作は中断する。
- **`insufficient_scope` (403)**: その資格情報に必要なスコープが無い。付け直した資格情報の再発行を依頼する（既存の資格情報にスコープを追加する操作は無い）。
- **`invalid_token` (401)**: トークンの期限切れ。スクリプトが自動再取得するが、繰り返す場合は `node scripts/amt.mjs clear-token` でキャッシュを破棄する。
- **`line_link_required` (400)**: 所有ユーザーの LINE 連携が未完了。aimemotan.com の設定画面で LINE 連携を済ませてもらう。
- **`rate_limited` (429)**: クライアント単位のレート上限。`ヒント:` に出る秒数だけ待ってから再試行する。
- **`group_post_aborted` (422)**: グループが見つからない / 同名が複数ある / グループが active でない。`group list` で宛先と status を確認する。同名が複数ある場合は groupRef（`group:...`）で指定する。

## 参考リソース
- [references/api-reference.md](references/api-reference.md): コマンド一覧、HTTP エンドポイント、スコープ、エラーコード表。
- [scripts/amt.mjs](scripts/amt.mjs): クライアント本体。外部依存なし、Node.js 20+ の組み込み `fetch` のみを使用。
