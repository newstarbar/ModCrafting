/**
 * Minimal AppBridge for MCP Apps widgets.
 *
 * Deliberately dependency-free (the widget bundle must not reference anything outside the
 * package) and tolerant of host payload envelopes.
 */
export type Payload = Record<string, unknown>

const isObject = (value: unknown): value is Payload => Boolean(value) && typeof value === 'object' && !Array.isArray(value)

function findPayload(value: unknown, depth = 0): Payload | undefined {
  if (depth > 5 || !isObject(value)) return undefined
  if (isObject(value.structuredContent)) return value.structuredContent
  if (isObject(value.result)) { const found = findPayload(value.result, depth + 1); if (found) return found }
  if (isObject(value.params)) { const found = findPayload(value.params, depth + 1); if (found) return found }
  if (isObject(value.data)) { const found = findPayload(value.data, depth + 1); if (found) return found }
  if (isObject(value.message)) { const found = findPayload(value.message, depth + 1); if (found) return found }
  return undefined
}

function applyTheme(theme: unknown) {
  if (theme !== 'light' && theme !== 'dark') return
  document.documentElement.style.colorScheme = theme
  document.documentElement.dataset.theme = theme
  document.body.dataset.theme = theme
}

export function connectWidget(render: (payload: Payload) => void) {
  let initializedAcked = false
  const handle = (candidate: unknown) => {
    const payload = findPayload(candidate)
    if (payload) render(payload)
  }
  window.addEventListener('message', (event: MessageEvent) => {
    if (window.parent && window.parent !== window && event.source !== window.parent) return
    const data = event.data
    if (!isObject(data)) return
    if (data.id === 'modcrafting-init' && !initializedAcked) {
      initializedAcked = true
      const resultObj = isObject(data.result) ? data.result : undefined
      const hostContext = resultObj && isObject(resultObj.hostContext) ? resultObj.hostContext : undefined
      if (hostContext?.theme) applyTheme(hostContext.theme)
      try {
        window.parent?.postMessage({ jsonrpc: '2.0', method: 'ui/notifications/initialized', params: {} }, '*')
      } catch { /* sandbox without parent */ }
    }
    const method = typeof data.method === 'string' ? data.method : ''
    if (/host-context-changed|theme/i.test(method)) {
      const params = isObject(data.params) ? data.params : data
      applyTheme(params.theme ?? (isObject(params.hostContext) ? params.hostContext.theme : undefined))
    }
    handle(data)
  })
  try {
    window.parent?.postMessage({
      jsonrpc: '2.0',
      id: 'modcrafting-init',
      method: 'ui/initialize',
      params: { protocolVersion: '2026-01-26', appInfo: { name: 'modcrafting-widget', version: '2' }, appCapabilities: {} }
    }, '*')
  } catch { /* sandbox without a parent */ }
  const injected = (window as unknown as { __MODCRAFTING_TOOL_RESULT__?: unknown }).__MODCRAFTING_TOOL_RESULT__
  if (injected) handle(injected)
}
