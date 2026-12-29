# Changelog

## 1.0.0 - 2026-12-30

- `ai-memo-tan-ops` スキルを初公開。
  - `whoami`: 資格情報の所有ユーザー・プラン・スコープの確認
  - `memo list` / `memo search` / `memo add`: メモの一覧・検索・保存（スコープ `memo/read` / `memo/write`）
  - `group list` / `group send`: 登録済みグループの一覧と送信（スコープ `group/send`、送信は `--yes` 必須）
  - `clear-token`: トークンキャッシュの破棄
- エージェント API は OAuth 2.0 client credentials（アクセストークン有効期間 1 時間）。
