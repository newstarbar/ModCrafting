/** Network access: one place for URLs, timeouts and the SHA256SUMS parser. */
import { CliError, EXIT } from './args.mjs'

export const RELEASE_BASE = process.env.MODCRAFTING_RELEASE_BASE ?? 'https://github.com/newstarbar/ModCrafting/releases/download'

export function releaseAssetUrl(tag, asset) {
  return `${RELEASE_BASE.replace(/\/$/, '')}/${tag}/${asset}`
}

/** Canonical name first, then the Fabric-prefixed name used by releases up to v0.2.4. */
export function releaseSumsUrls(tag) {
  return [
    releaseAssetUrl(tag, `ModCrafting-SHA256SUMS-${tag}.txt`),
    releaseAssetUrl(tag, `ModCrafting-Fabric-SHA256SUMS-${tag}.txt`)
  ]
}

export function parseSums(text) {
  const map = new Map()
  for (const line of String(text).split(/\r?\n/)) {
    const match = /^([a-f0-9]{64})\s+\*?(.+)$/i.exec(line.trim())
    if (match) map.set(match[2].trim(), match[1].toLowerCase())
  }
  return map
}

const MAX_DOWNLOAD_BYTES = 250 * 1024 * 1024

export async function download(url, { timeout = 120000, redirects = 5 } = {}) {
  const safeTimeout = Number.isFinite(timeout) && timeout > 0 ? timeout : 120000
  let current = url
  for (let attempt = 0; attempt <= redirects; attempt += 1) {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(new Error('timeout')), safeTimeout)
    try {
      let response
      try {
        response = await fetch(current, { redirect: 'manual', signal: controller.signal, headers: { 'user-agent': 'modcrafting-cli' } })
      } catch (cause) {
        throw new CliError(`请求失败 ${current}：${cause.message}`, { code: 'NETWORK', exitCode: EXIT.BUNDLE })
      }
      if ([301, 302, 303, 307, 308].includes(response.status)) {
        const location = response.headers.get('location')
        if (!location) throw new CliError(`重定向缺少 Location：${current}`, { code: 'NETWORK', exitCode: EXIT.BUNDLE })
        const nextUrl = new URL(location, current)
        const prevUrl = new URL(current)
        if (prevUrl.protocol === 'https:' && nextUrl.protocol !== 'https:') {
          throw new CliError(`拒绝不安全的协议降级重定向：${nextUrl.protocol}`, { code: 'NETWORK', exitCode: EXIT.BUNDLE })
        }
        current = nextUrl.toString()
        continue
      }
      if (!response.ok) throw new CliError(`HTTP ${response.status}：${current}`, { code: 'NETWORK', exitCode: EXIT.BUNDLE })
      const declared = Number(response.headers.get('content-length') ?? '')
      if (Number.isFinite(declared) && declared > MAX_DOWNLOAD_BYTES) {
        throw new CliError(`下载体积超过 250MB 限制：${current}`, { code: 'BUNDLE_INVALID', exitCode: EXIT.BUNDLE })
      }
      try {
        const buffer = Buffer.from(await response.arrayBuffer())
        if (buffer.length > MAX_DOWNLOAD_BYTES) {
          throw new CliError(`下载体积超过 250MB 限制：${current}`, { code: 'BUNDLE_INVALID', exitCode: EXIT.BUNDLE })
        }
        return buffer
      } catch (cause) {
        if (cause instanceof CliError) throw cause
        throw new CliError(`读取响应失败 ${current}：${cause.message}`, { code: 'NETWORK', exitCode: EXIT.BUNDLE })
      }
    } finally {
      clearTimeout(timer)
    }
  }
  throw new CliError(`重定向次数过多：${url}`, { code: 'NETWORK', exitCode: EXIT.BUNDLE })
}
