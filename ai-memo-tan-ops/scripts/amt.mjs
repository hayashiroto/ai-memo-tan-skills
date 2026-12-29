#!/usr/bin/env node
// AIメモたん エージェント API のクライアント。
// Node.js 20 以降の組み込み fetch のみを使い、外部依存を持たない。
//
// 必要な環境変数:
//   AMT_API_BASE      … agent-api の Function URL（設定画面「AI連携」に表示される）
//   AMT_CLIENT_ID     … 同画面で発行した client_id
//   AMT_CLIENT_SECRET … 発行時に一度だけ表示される client_secret
//   AMT_SCOPE         … （任意）要求スコープ。省略時は資格情報に許可された全スコープ

import { createHash } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

class AmtError extends Error {
  constructor(message, { status, code, hint } = {}) {
    super(message)
    this.status = status
    this.code = code
    this.hint = hint
  }
}

const requireEnv = (name) => {
  const value = process.env[name]
  if (!value) {
    throw new AmtError(`環境変数 ${name} が設定されていません`, {
      hint: 'aimemotan.com の設定画面「AI連携」で資格情報を発行し、環境変数を設定してください。',
    })
  }
  return value
}

const config = () => ({
  base: requireEnv('AMT_API_BASE').replace(/\/$/, ''),
  clientId: requireEnv('AMT_CLIENT_ID'),
  clientSecret: requireEnv('AMT_CLIENT_SECRET'),
  scope: process.env.AMT_SCOPE ?? '',
})

// アクセストークンは短命（1時間）なので、同じ資格情報単位でローカルにキャッシュする
const tokenCachePath = (base, clientId) => {
  const digest = createHash('sha256')
    .update(`${base}\u0000${clientId}`)
    .digest('hex')
    .slice(0, 16)
  return join(tmpdir(), `amt-token-${digest}.json`)
}

const readCachedToken = async (path) => {
  try {
    const cached = JSON.parse(await readFile(path, 'utf8'))
    if (typeof cached.access_token !== 'string') return null
    if (typeof cached.expires_at !== 'number') return null
    // 期限切れ間際のトークンは使い回さない
    if (cached.expires_at - Date.now() < 60_000) return null
    return cached.access_token
  } catch {
    return null
  }
}

const ERROR_HINTS = {
  invalid_client:
    'client_id / client_secret を確認してください。失効させた資格情報は再利用できません。',
  plan_required:
    '所有ユーザーの Pro プランが有効ではありません。プランを確認してください。',
  insufficient_scope:
    'この資格情報には必要なスコープがありません。設定画面でスコープを付け直して再発行してください。',
  invalid_token:
    'アクセストークンが失効しています。`amt.mjs clear-token` でキャッシュを消してから再試行してください。',
  line_link_required:
    '所有ユーザーの LINE 連携が済んでいません。aimemotan.com の設定画面で LINE 連携を完了してください。',
}

const describeError = async (response) => {
  let body = {}
  try {
    body = await response.json()
  } catch {
    /* JSON でない応答はそのまま扱う */
  }
  const code = body.error ?? `http_${response.status}`
  const detail = body.error_description ?? body.message ?? response.statusText
  const hint =
    code === 'rate_limited'
      ? `レート上限に達しました。${response.headers.get('retry-after') ?? '60'} 秒ほど待ってから再試行してください。`
      : ERROR_HINTS[code]
  return new AmtError(detail, { status: response.status, code, hint })
}

const fetchToken = async ({ base, clientId, clientSecret, scope }) => {
  const form = new URLSearchParams({ grant_type: 'client_credentials' })
  if (scope) form.set('scope', scope)

  const response = await fetch(`${base}/oauth/token`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      // client_secret はヘッダで送り、コマンド履歴やログに残さない
      Authorization: `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString('base64')}`,
    },
    body: form.toString(),
  })
  if (!response.ok) throw await describeError(response)

  const token = await response.json()
  await writeFile(
    tokenCachePath(base, clientId),
    JSON.stringify({
      access_token: token.access_token,
      expires_at: Date.now() + (token.expires_in ?? 3600) * 1000,
      scope: token.scope,
    }),
    { mode: 0o600 },
  )
  return token.access_token
}

const accessToken = async (cfg) => {
  const cached = await readCachedToken(tokenCachePath(cfg.base, cfg.clientId))
  if (cached) return cached
  return fetchToken(cfg)
}

// 401 の場合はキャッシュ済みトークンを捨てて一度だけ再取得する
const callApi = async (cfg, path, { method = 'GET', body } = {}) => {
  const send = async (token) =>
    fetch(`${cfg.base}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    })

  let response = await send(await accessToken(cfg))
  if (response.status === 401) {
    response = await send(await fetchToken(cfg))
  }
  if (!response.ok) throw await describeError(response)
  return response.json()
}

const parseArgs = (argv) => {
  const args = { _: [] }
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i]
    if (!token.startsWith('--')) {
      args._.push(token)
      continue
    }
    const key = token.slice(2)
    const next = argv[i + 1]
    if (next === undefined || next.startsWith('--')) {
      args[key] = true
    } else {
      args[key] = next
      i += 1
    }
  }
  return args
}

const commands = {
  async whoami(cfg) {
    return callApi(cfg, '/v1/me')
  },

  async memo(cfg, args) {
    const sub = args._[0]
    if (sub === 'list') {
      const params = new URLSearchParams()
      if (args.limit) params.set('limit', String(args.limit))
      if (args.next) params.set('nextToken', String(args.next))
      const query = params.toString()
      return callApi(cfg, `/v1/memos${query ? `?${query}` : ''}`)
    }
    if (sub === 'search') {
      const keyword = args._.slice(1).join(' ').trim()
      if (!keyword) {
        throw new AmtError('検索キーワードを指定してください', {
          hint: '例: amt.mjs memo search 会議',
        })
      }
      return callApi(
        cfg,
        `/v1/memos/search?q=${encodeURIComponent(keyword)}`,
      )
    }
    if (sub === 'add') {
      const content = args._.slice(1).join(' ').trim()
      if (!content) {
        throw new AmtError('保存するメモ本文を指定してください', {
          hint: '例: amt.mjs memo add "明日の会議は10時から"',
        })
      }
      return callApi(cfg, '/v1/memos', {
        method: 'POST',
        body: { content },
      })
    }
    throw new AmtError(`不明な memo サブコマンドです: ${sub ?? '(なし)'}`, {
      hint: 'memo list / memo search <語> / memo add <本文> のいずれかを使ってください。',
    })
  },

  async group(cfg, args) {
    const sub = args._[0]
    if (sub === 'list') {
      return callApi(cfg, '/v1/groups')
    }
    if (sub === 'send') {
      const groupRef = args._[1]
      const text = args._.slice(2).join(' ').trim()
      if (!groupRef || !text) {
        throw new AmtError('送信先グループと本文を指定してください', {
          hint: '例: amt.mjs group send "グループ名" "本文" --yes（先に group list で宛先を確認）',
        })
      }
      // 実送信の誤爆防止: --yes が無ければ送信内容を表示するだけで送らない
      if (!args.yes) {
        return {
          dryRun: true,
          message:
            'まだ送信していません。宛先と本文を確認し、問題なければ --yes を付けて再実行してください。',
          groupRef,
          text,
        }
      }
      return callApi(cfg, '/v1/groups/send', {
        method: 'POST',
        body: { groupRef, text },
      })
    }
    throw new AmtError(`不明な group サブコマンドです: ${sub ?? '(なし)'}`, {
      hint: 'group list / group send <宛先> <本文> --yes のいずれかを使ってください。',
    })
  },

  async 'clear-token'(cfg) {
    const path = tokenCachePath(cfg.base, cfg.clientId)
    await writeFile(path, '{}', { mode: 0o600 })
    return { cleared: true, path }
  },
}

const usage = () => `使い方: node amt.mjs <command> [options]

コマンド:
  whoami                                   資格情報の所有ユーザー・プラン・スコープを表示
  memo list [--limit N] [--next TOKEN]     自分のメモを新しい順に一覧表示
  memo search <キーワード>                 メモ本文を部分一致で検索
  memo add <本文>                          メモを新規保存（Wiki 日次バッチにも乗る）
  group list                               送信できる登録済みグループを一覧表示
  group send <宛先> <本文> [--yes]         グループへ送信。--yes が必須（無ければ内容表示のみ）
  clear-token                              ローカルのトークンキャッシュを破棄

必要な環境変数: AMT_API_BASE, AMT_CLIENT_ID, AMT_CLIENT_SECRET

注意: group send は実際に LINE グループへ投稿されます。実行前に必ず
宛先グループ名と本文をユーザーに提示して確認を取ってください。
`

const main = async () => {
  const [command, ...rest] = process.argv.slice(2)
  if (!command || command === 'help' || command === '--help') {
    process.stdout.write(usage())
    return
  }

  const run = commands[command]
  if (!run) {
    process.stderr.write(`不明なコマンド: ${command}\n\n${usage()}`)
    process.exitCode = 2
    return
  }

  try {
    const result = await run(config(), parseArgs(rest))
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`)
  } catch (error) {
    if (error instanceof AmtError) {
      const code = error.code ? ` [${error.code}]` : ''
      const status = error.status ? ` (HTTP ${error.status})` : ''
      process.stderr.write(`エラー${status}${code}: ${error.message}\n`)
      if (error.hint) process.stderr.write(`ヒント: ${error.hint}\n`)
    } else {
      process.stderr.write(`予期しないエラー: ${error.message}\n`)
    }
    process.exitCode = 1
  }
}

await main()
