/** Latest published release lookup, shared by `update` and `update --check`. */
import { CliError, EXIT, cliVersion } from './args.mjs'

export const DEFAULT_RELEASE_API = 'https://api.github.com'
const REPOSITORY = 'newstarbar/ModCrafting'
const STABLE_TAG = /^v?(\d+\.\d+\.\d+)$/
const NOTES_LIMIT = 4000

export function releaseApiBase(env = process.env) {
  const configured = env.MODCRAFTING_RELEASE_API
  if (!configured) return DEFAULT_RELEASE_API
  let url
  try {
    url = new URL(configured)
  } catch {
    throw new CliError(`MODCRAFTING_RELEASE_API 不是合法地址：${configured}`, { code: 'USAGE', exitCode: EXIT.USAGE })
  }
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback)) {
    throw new CliError('MODCRAFTING_RELEASE_API 只允许 https，或本机 http 地址', { code: 'USAGE', exitCode: EXIT.USAGE })
  }
  return configured.replace(/\/+$/, '')
}

/** Only stable `X.Y.Z` tags are installable releases. */
export function releaseVersionFromTag(tag) {
  const match = STABLE_TAG.exec(String(tag ?? '').trim())
  return match ? match[1] : undefined
}

/** Keep release notes readable as plain text and bounded in size. */
export function trimNotes(value) {
  const text = String(value ?? '').replace(/\r\n/g, '\n').trim()
  if (!text) return ''
  return text.length > NOTES_LIMIT ? `${text.slice(0, NOTES_LIMIT)}…` : text
}

export function parseLatestRelease(payload) {
  if (!payload || typeof payload !== 'object') {
    throw new CliError('发布信息格式不正确：缺少 JSON 对象', { code: 'NETWORK', exitCode: EXIT.BUNDLE })
  }
  if (payload.draft || payload.prerelease) {
    throw new CliError('最新发布是预发布版本，已跳过；请等待正式版本发布后重试', { code: 'NETWORK', exitCode: EXIT.BUNDLE })
  }
  const version = releaseVersionFromTag(payload.tag_name)
  if (!version) {
    throw new CliError(`发布 tag 不是稳定版本号：${payload.tag_name ?? '（空）'}`, { code: 'NETWORK', exitCode: EXIT.BUNDLE })
  }
  const candidate = typeof payload.html_url === 'string' ? payload.html_url : ''
  const url = candidate.startsWith(`https://github.com/${REPOSITORY}/releases/`) ? candidate : undefined
  return {
    version,
    tag: `v${version}`,
    name: typeof payload.name === 'string' && payload.name.trim() ? payload.name.trim() : `v${version}`,
    publishedAt: typeof payload.published_at === 'string' ? payload.published_at : undefined,
    notes: trimNotes(payload.body),
    ...(url ? { url } : {})
  }
}

export async function fetchLatestRelease({ timeout = 15000, env = process.env } = {}) {
  const base = releaseApiBase(env)
  const url = `${base}/repos/${REPOSITORY}/releases/latest`
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(new Error('timeout')), timeout)
  let response
  try {
    response = await fetch(url, {
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        accept: 'application/vnd.github+json',
        'user-agent': `modcrafting-cli/${cliVersion()}`
      }
    })
  } catch (cause) {
    const reason = cause?.name === 'AbortError' ? '请求超时' : cause?.message ?? String(cause)
    throw new CliError(`查询最新版本失败（${reason}）。请检查网络或代理，稍后重试。`, { code: 'NETWORK', exitCode: EXIT.BUNDLE })
  } finally {
    clearTimeout(timer)
  }
  if (!response.ok) {
    const hint = response.status === 403 || response.status === 429 ? '（GitHub API 可能已限流）' : ''
    throw new CliError(`查询最新版本失败：HTTP ${response.status}${hint}`, { code: 'NETWORK', exitCode: EXIT.BUNDLE })
  }
  let payload
  try {
    payload = await response.json()
  } catch {
    throw new CliError('查询最新版本失败：返回内容不是合法 JSON', { code: 'NETWORK', exitCode: EXIT.BUNDLE })
  }
  return parseLatestRelease(payload)
}
