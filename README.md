# AIメモたん Skills

[AIメモたん](https://aimemotan.com) を AI エージェントから操作するための公式スキル配布リポジトリです。
現在配布しているのは **`ai-memo-tan-ops`**（メモの一覧 / 検索 / 保存、LINE グループへの送信）の1本です。

- 対象: AIメモたん の **Pro プラン**ユーザー
- 動作要件: **Node.js 20 以上**（組み込み `fetch` を使うため）
- 追加の npm パッケージは不要です（外部依存ゼロ）

---

## このスキルでできること

Claude Code や Cursor などのエージェントに入れておくと、ブラウザを開かずに次のことを頼めるようになります。

| 依頼の例 | 実行されるコマンド |
| --- | --- |
| 「最近のメモを見せて」 | `memo list` |
| 「会議についてのメモを探して」 | `memo search` |
| 「これをメモして」 | `memo add` |
| 「送れるグループを一覧して」 | `group list` |
| 「あのグループにこれを送って」 | `group send`（送信前に必ず確認が入ります） |

エージェント経由で保存したメモは、LINE から保存したメモと同じ扱いになり、Wiki の日次バッチ取り込みにも乗ります。

---

## 使い方は3ステップ

1. [資格情報を発行する](#1-資格情報を発行する)（Web UI で1回だけ）
2. [スキルをインストールする](#2-スキルをインストールする)
3. [疎通確認する](#3-疎通確認する)

---

## 1. 資格情報を発行する

資格情報はユーザー本人が Web UI で発行します。エージェントに代理発行させることはできません。

1. <https://aimemotan.com> にサインインする
2. **Pro プラン**であることを確認する（無料プランでは「AI連携」は使えません）
3. **設定画面の「AI連携」** を開く
4. 用途名（例: `Claude Code`）を入力し、許可するスコープを選ぶ
5. **「資格情報を発行」** を押す

発行直後の画面に、そのままシェルへ貼れる形で環境変数が表示されます。

```bash
export AMT_API_BASE="https://xxxxxxxx.lambda-url.ap-northeast-1.on.aws"
export AMT_CLIENT_ID="amt_c_xxxxxxxxxxxx"
export AMT_CLIENT_SECRET="amt_cs_xxxxxxxxxxxxxxxxxxxx"
```

> **`client_secret` はこの1回しか表示されません。**
> サーバー側はハッシュしか保存していないため、控え忘れた場合は再発行するしかありません。
> 画面の「環境変数をまとめてコピー」ボタンを使うのが確実です。

`AMT_API_BASE` の値は環境ごとに異なります。**必ず「AI連携」に表示されている URL をコピーしてください**（このドキュメントには実際の値を書いていません）。

### 環境変数の設定先

| 使い方 | 設定場所 |
| --- | --- |
| 手元のシェルで試す | `export` をそのまま実行 |
| 常用する | `~/.zshrc` / `~/.bashrc` などに追記 |
| エージェントから使う | エージェントを起動するシェルの環境変数、または各ツールの設定ファイル |
| CI から使う | CI のシークレット（例: GitHub Actions の Repository secrets） |

`client_secret` はパスワードと同じ扱いです。リポジトリにコミットしないでください。

### スコープ

必要なものだけを付けるのが安全です。読み取りしかしないエージェントには `memo/read` だけを渡してください。

| スコープ | 許可される操作 | 対応コマンド |
| --- | --- | --- |
| `memo/read` | メモの一覧・検索 | `memo list` / `memo search` |
| `memo/write` | メモの新規保存 | `memo add` |
| `group/send` | グループの一覧と送信 | `group list` / `group send` |

スコープは発行時に固定されます。後から追加はできないので、必要になったら新しい資格情報を発行して、古いものを「AI連携」から失効させてください。

メモの削除・上書きは v1 では提供していません。

---

## 2. スキルをインストールする

### 方法A: リポジトリをクローンして使う

```bash
git clone https://github.com/hayashiroto/ai-memo-tan-skills.git
cp -R ai-memo-tan-skills/ai-memo-tan-ops ~/.claude/skills/
```

展開先はお使いのエージェントのスキルディレクトリに読み替えてください。

### 配置後のディレクトリ構成

```text
ai-memo-tan-ops/
├── SKILL.md                     … エージェントが読む本体
├── references/
│   └── api-reference.md         … コマンド・HTTP・エラーコードの詳細
└── scripts/
    └── amt.mjs                  … CLI クライアント（外部依存なし）
```

---

## 3. 疎通確認する

スキルを置いたディレクトリで実行します。

```bash
node ai-memo-tan-ops/scripts/amt.mjs whoami
```

次のように返れば準備完了です。

```json
{
  "userId": "...",
  "plan": "pro",
  "scopes": ["memo/read", "memo/write", "group/send"],
  "lineLinked": true
}
```

`lineLinked` が `false` の場合、メモの読み書きはできません。aimemotan.com の設定画面で LINE 連携を完了してください。

うまくいかない場合は下の[トラブルシュート](#トラブルシュート)を見てください。

---

## コマンド一覧

`scripts/amt.mjs` は単体の CLI としても使えます。引数なし、または `--help` で使い方が出ます。

```bash
# 疎通確認
node scripts/amt.mjs whoami

# メモ一覧（最大100件、既定20件）
node scripts/amt.mjs memo list --limit 50

# メモ検索（本文の部分一致）
node scripts/amt.mjs memo search 会議

# メモを保存
node scripts/amt.mjs memo add "明日の会議は10時から"

# 送信できるグループの一覧
node scripts/amt.mjs group list

# グループへ送信（まず --yes なしで内容を確認し、承認後に --yes を付けて実行）
node scripts/amt.mjs group send "グループ名" "投稿する本文"
node scripts/amt.mjs group send "グループ名" "投稿する本文" --yes

# トークンキャッシュを破棄
node scripts/amt.mjs clear-token
```

| コマンド | 必要スコープ | 説明 |
| --- | --- | --- |
| `whoami` | なし（有効なトークン） | 所有ユーザー・プラン・スコープを表示 |
| `memo list [--limit N] [--next TOKEN]` | `memo/read` | 自分のメモを新しい順に一覧 |
| `memo search <キーワード>` | `memo/read` | メモ本文の部分一致検索 |
| `memo add <本文>` | `memo/write` | メモを新規保存（上限10,000文字） |
| `group list` | `group/send` | 登録済みグループの一覧 |
| `group send <宛先> <本文> --yes` | `group/send` | グループへの実送信。`--yes` 必須 |
| `clear-token` | — | ローカルのトークンキャッシュを破棄 |

**グループ送信についての注意**: `group send` は実際に LINE グループへ投稿され、取り消せません。CLI は `--yes` が無い限り送信せず、宛先と本文を表示するだけです。同じ宛先＋同じ本文は二重送信防止のため再送できません（`alreadySent: true` が返ります）。

HTTP を直接叩きたい場合は [`ai-memo-tan-ops/references/api-reference.md`](ai-memo-tan-ops/references/api-reference.md) にエンドポイントとレスポンス例をまとめてあります。

---

## トラブルシュート

| 症状 | 原因と対処 |
| --- | --- |
| `環境変数 AMT_API_BASE が設定されていません` | `export` したシェルとエージェントを起動したシェルが違う可能性があります。`env \| grep AMT_` で確認してください |
| `(HTTP 401) [invalid_client]` | `client_id` / `client_secret` の取り違え、または失効済みです。「AI連携」で再発行してください |
| `(HTTP 403) [plan_required]` | Pro プランが有効ではありません。プラン状況を確認してください |
| `(HTTP 403) [insufficient_scope]` | その資格情報に必要なスコープがありません。スコープを付け直して再発行してください |
| `(HTTP 401) [invalid_token]` | 通常は自動で再取得されます。繰り返す場合は `node scripts/amt.mjs clear-token` |
| `(HTTP 400) [line_link_required]` | 所有ユーザーの LINE 連携が未完了です。設定画面で LINE 連携を完了してください |
| `(HTTP 429) [rate_limited]` | レート上限です。表示された秒数だけ待ってから再試行してください |
| `(HTTP 422) [group_post_aborted]` | グループが見つからない / 同名が複数 / グループが active ではありません。`group list` で確認してください |
| `SyntaxError` や `fetch is not defined` | Node.js が 20 未満です。`node --version` を確認してください |

---

## セキュリティについて

- `client_secret` はサーバーにハッシュしか保存されません。漏れた疑いがあれば設定画面の「AI連携」から即座に失効させてください。失効は次のリクエストから有効になり、発行済みアクセストークンも無効になります。
- `amt.mjs` はアクセストークンを一時ディレクトリ（`$TMPDIR/amt-token-*.json`、パーミッション `600`）にキャッシュします。共有マシンで使う場合は作業後に `clear-token` を実行してください。
- 資格情報は `Authorization: Basic` ヘッダで送られます。コマンド履歴やプロセス一覧に平文が残らない作りです。
- 操作対象は常にトークンの所有ユーザー本人のメモと、登録済みグループに限定されます。他ユーザーのメモには到達できません。

---

## ライセンス

[MIT License](LICENSE)

## 関連リンク

- AIメモたん: <https://aimemotan.com>
- 不具合報告・要望: [Issues](https://github.com/hayashiroto/ai-memo-tan-skills/issues)
- 変更履歴: [CHANGELOG.md](CHANGELOG.md)
