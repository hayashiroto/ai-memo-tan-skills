# AIメモたん エージェント API リファレンス

`scripts/amt.mjs` のコマンドと、その裏側の HTTP エンドポイントの対応表。素の HTTP を叩く必要が出たときにも参照できる。

## 環境変数

| 変数 | 必須 | 説明 |
| --- | --- | --- |
| `AMT_API_BASE` | ✓ | agent-api の Function URL。末尾スラッシュは付けても可 |
| `AMT_CLIENT_ID` | ✓ | 設定画面「AI連携」で発行した `client_id` |
| `AMT_CLIENT_SECRET` | ✓ | 発行時に一度だけ表示される `client_secret` |
| `AMT_SCOPE` | | 要求スコープ（スペース区切り）。省略時は資格情報の全許可スコープ |

`client_secret` はサーバーにハッシュしか保存されない。紛失した場合は再発行するしかない。

## コマンド一覧

| コマンド | HTTP | 必要スコープ | 備考 |
| --- | --- | --- | --- |
| `whoami` | `GET /v1/me` | なし（有効なトークン） | 所有ユーザー・プラン・スコープ・LINE 連携状態の確認 |
| `memo list [--limit N] [--next TOKEN]` | `GET /v1/memos` | `memo/read` | `limit` は 1〜100（既定 20）。新しい順 |
| `memo search <キーワード>` | `GET /v1/memos/search?q=` | `memo/read` | 本文の部分一致（大文字小文字は無視）。最大100件 |
| `memo add <本文>` | `POST /v1/memos` | `memo/write` | 本文は最大10,000文字。Wiki 日次バッチの取り込み対象になる |
| `group list` | `GET /v1/groups` | `group/send` | 登録済みグループの一覧（status 付き） |
| `group send <宛先> <本文> --yes` | `POST /v1/groups/send` | `group/send` | 実送信。`--yes` が無いと CLI は送信しない |
| `clear-token` | — | — | ローカルのトークンキャッシュを破棄 |

## スコープ

| スコープ | 許可される操作 |
| --- | --- |
| `memo/read` | `GET /v1/memos`, `GET /v1/memos/search` |
| `memo/write` | `POST /v1/memos` |
| `group/send` | `GET /v1/groups`, `POST /v1/groups/send` |

スコープは資格情報の発行時に固定される。後から追加はできないため、必要になったら新しい資格情報を発行して古いものを失効させる。

削除・上書きのエンドポイントは存在しない（v1 の範囲外）。

## トークン取得（`POST /oauth/token`）

OAuth 2.0 client credentials grant。`Authorization: Basic base64(client_id:client_secret)` を推奨（ボディに載せるとログに残りやすい）。

```bash
curl -sS -X POST "$AMT_API_BASE/oauth/token" \
  -u "$AMT_CLIENT_ID:$AMT_CLIENT_SECRET" \
  -d grant_type=client_credentials \
  -d scope="memo/read"
```

```json
{
  "access_token": "amt_at_...",
  "token_type": "Bearer",
  "expires_in": 3600,
  "scope": "memo/read"
}
```

以降のリクエストは `Authorization: Bearer <access_token>`。`amt.mjs` はトークンを `$TMPDIR/amt-token-<hash>.json` に期限付きでキャッシュし、401 を受けたら一度だけ自動再取得する。

## リクエスト/レスポンス例

### 所有ユーザー確認

```bash
curl -sS "$AMT_API_BASE/v1/me" -H "Authorization: Bearer $TOKEN"
```

```json
{
  "userId": "47743a08-...",
  "plan": "pro",
  "clientId": "amt_c_...",
  "scopes": ["memo/read", "memo/write"],
  "lineLinked": true
}
```

### メモ一覧

```bash
curl -sS "$AMT_API_BASE/v1/memos?limit=50" -H "Authorization: Bearer $TOKEN"
```

```json
{
  "items": [
    {
      "date": "2026-12-30T01:00:00.000Z",
      "content": "明日の会議は10時から",
      "createdAt": "2026-12-30T01:00:00.000Z"
    }
  ],
  "nextToken": null
}
```

`nextToken` が非 null なら `--next` に渡して続きを取得する。返るのは常に呼び出し元ユーザーのメモのみ。

### メモ検索

```bash
curl -sS "$AMT_API_BASE/v1/memos/search?q=%E4%BC%9A%E8%AD%B0" -H "Authorization: Bearer $TOKEN"
```

```json
{ "items": [ { "date": "...", "content": "...", "createdAt": "..." } ], "count": 1 }
```

### メモ保存

```bash
curl -sS -X POST "$AMT_API_BASE/v1/memos" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"content":"明日の会議は10時から"}'
```

```json
{
  "memo": {
    "date": "2026-12-30T01:00:00.000Z",
    "content": "明日の会議は10時から",
    "createdAt": "2026-12-30T01:00:00.000Z"
  }
}
```

### グループ一覧

```bash
curl -sS "$AMT_API_BASE/v1/groups" -H "Authorization: Bearer $TOKEN"
```

```json
{
  "items": [
    {
      "groupRef": "group:C0123...",
      "name": "テストグループ",
      "status": "active",
      "sourceType": "group",
      "maskedSourceId": "C0123…6789"
    }
  ],
  "count": 1
}
```

`groupRef` は送信時の宛先指定に使う（グループ名の完全一致でも指定できる）。送信できるのは `status` が `active` のグループだけ。

### グループ送信

```bash
curl -sS -X POST "$AMT_API_BASE/v1/groups/send" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"groupRef":"テストグループ","text":"投稿する本文"}'
```

```json
{
  "sent": true,
  "alreadySent": false,
  "postId": "group-post-...",
  "groupName": "テストグループ",
  "maskedSourceId": "C0123…6789"
}
```

送信は冪等: 同じ宛先に同じ本文を再送すると送信されず `alreadySent: true` が返る（管理用グループ投稿と同じ二重送信防止の仕組み）。

## エラーコード

| status | code | 意味と対処 |
| --- | --- | --- |
| 400 | `invalid_request` | 必須フィールド不足や JSON 不正。ボディを見直す |
| 400 | `invalid_scope` | 許可されていないスコープを要求した |
| 400 | `unsupported_grant_type` | `grant_type` は `client_credentials` のみ |
| 400 | `line_link_required` | 所有ユーザーの LINE 連携が未完了。設定画面で連携する |
| 401 | `invalid_client` | `client_id` / `client_secret` 不一致、または失効済み |
| 401 | `invalid_token` | トークンが無い / 期限切れ / 失効。再取得する |
| 403 | `insufficient_scope` | 必要スコープが無い。資格情報を再発行する |
| 403 | `plan_required` | 所有ユーザーが Pro でない。操作を中断する |
| 404 | `unknown_route` | パスの綴り間違い |
| 405 | `method_not_allowed` | `Allow` ヘッダに使用可能なメソッドが入る |
| 422 | `group_post_aborted` | グループが見つからない / 同名が複数 / active でない |
| 429 | `rate_limited` | レート上限。`Retry-After` 秒待って再試行 |
| 502 | `line_push_failed` | LINE への push が失敗した |
| 500 | `server_error` | サーバー側エラー。時間をおいて再試行し、続く場合は報告する |

## 制限事項

- レート制限はクライアント単位の分あたり固定ウィンドウ。既定は 60 リクエスト/分。
- 1 ユーザーが同時に持てる有効な資格情報は 5 件まで。
- アクセストークンの有効期間は 1 時間。失効させた資格情報のトークンは、期限前でも即座に無効になる。
- メモ本文の上限は 10,000 文字。グループ投稿文の上限は 5,000 文字（LINE の上限）。
