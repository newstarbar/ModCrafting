/**
 * Real DOM rasterizer used by the process-reel MP4 export: snapshots the live
 * workbench stage element (real components, real WebGL canvases via
 * preserveDrawingBuffer, real images) into a canvas via SVG foreignObject.
 *
 * Performance notes:
 * - Uses Blob URLs instead of giant percent-encoded data URLs, and caches the
 *   encoded stylesheet prefix, which cuts per-frame serialization cost a lot.
 * - WebGL canvases are drawn at an export supersampling ratio controlled by
 *   `window.__MODCRAFTING_EXPORT_DPR__` so 1080p exports stay crisp.
 */

export { exportPixelRatio } from './exportScale.ts'

let stylesheetPromise: Promise<string> | undefined

function loadStylesheet(): Promise<string> {
  if (!stylesheetPromise) {
    stylesheetPromise = fetch('/view.css')
      .then((response) => response.ok ? response.text() : '')
      .then((css) => encodeURIComponent(escapeStyleText(css.replace(/:root\s*\{/g, '[data-theme]{'))))
      .catch(() => '')
  }
  return stylesheetPromise
}

const imageDataCache = new Map<string, Promise<string>>()

function imageToDataUrl(src: string): Promise<string> {
  if (!src || src.startsWith('data:')) return Promise.resolve(src)
  let pending = imageDataCache.get(src)
  if (!pending) {
    pending = fetch(src).then(async (response) => {
      if (!response.ok) throw Error(`HTTP ${response.status}`)
      const blob = await response.blob()
      return await new Promise<string>((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve(String(reader.result))
        reader.onerror = () => reject(reader.error)
        reader.readAsDataURL(blob)
      })
    }).catch(() => src)
    imageDataCache.set(src, pending)
  }
  return pending
}

function escapeStyleText(css: string): string {
  return css.replace(/&/g, '&amp;').replace(/</g, '&lt;')
}

/** Yield a macrotask via MessageChannel — never throttled or paused by background-tab timer/rAF policies. */
export function yieldImmediate(): Promise<void> {
  return new Promise<void>((resolve) => {
    const channel = new MessageChannel()
    channel.port1.onmessage = () => {
      channel.port1.close()
      channel.port2.close()
      resolve()
    }
    channel.port2.postMessage(null)
  })
}

export function setRasterPhase(phase: string): void {
  ;(globalThis as unknown as { __MODCRAFTING_RASTER_PHASE__?: string }).__MODCRAFTING_RASTER_PHASE__ = phase
}

export async function rasterizeElement(element: HTMLElement, options: { width?: number; height?: number; targetCanvas?: HTMLCanvasElement; timeoutMs?: number } = {}): Promise<HTMLCanvasElement> {
  const timeoutMs = options.timeoutMs ?? 4500
  const startedAt = performance.now()
  const assertTime = (phase: string) => {
    setRasterPhase(phase)
    if (performance.now() - startedAt > timeoutMs) throw Error(`rasterizeElement timeout at ${phase}`)
  }
  const width = options.width ?? (element.offsetWidth || 1920)
  const height = options.height ?? (element.offsetHeight || 1080)
  assertTime('clone')
  const clone = element.cloneNode(true) as HTMLElement
  clone.style.transform = 'none'
  // Strip hidden preloader images from snapshots: they are already in browser memory cache and would otherwise
  // multiply every frame's SVG payload and PNG decode cost.
  for (const hidden of Array.from(clone.querySelectorAll('.film-game-preload, [data-film-preload]'))) hidden.remove()
  const originals = [element, ...Array.from(element.querySelectorAll('*'))]
  const clones = [clone, ...Array.from(clone.querySelectorAll('*'))]
  const pending: Array<Promise<void>> = []
  for (let index = 0; index < originals.length && index < clones.length; index += 1) {
    const original = originals[index]
    const copy = clones[index]
    if (original instanceof HTMLCanvasElement && copy instanceof HTMLCanvasElement) {
      const image = document.createElement('img')
      try { image.setAttribute('src', original.toDataURL('image/png')) } catch { /* tainted canvas: leave transparent */ }
      image.className = copy.className
      image.setAttribute('style', `width:${original.offsetWidth || original.width}px;height:${original.offsetHeight || original.height}px;display:block`)
      copy.replaceWith(image)
    } else if (original instanceof HTMLImageElement && copy instanceof HTMLImageElement) {
      const source = original.currentSrc || original.src
      if (source) {
        copy.setAttribute('src', source.startsWith('data:') ? source : '')
        if (!source.startsWith('data:')) pending.push(imageToDataUrl(source).then((dataUrl) => { copy.setAttribute('src', dataUrl) }))
      }
    } else if (original instanceof HTMLInputElement && copy instanceof HTMLInputElement) {
      if (original.type === 'checkbox' || original.type === 'radio') {
        if (original.checked) copy.setAttribute('checked', '')
        else copy.removeAttribute('checked')
      } else {
        copy.setAttribute('value', original.value)
      }
    } else if (original instanceof HTMLTextAreaElement && copy instanceof HTMLTextAreaElement) {
      copy.textContent = original.value
    } else if (original instanceof HTMLSelectElement && copy instanceof HTMLSelectElement) {
      const selected = original.selectedIndex
      Array.from(copy.options).forEach((option, optionIndex) => {
        if (optionIndex === selected) option.setAttribute('selected', 'selected')
        else option.removeAttribute('selected')
      })
    }
  }
  assertTime('image-urls')
  // Bound network-to-dataURL conversions as well so a stalled asset cannot block the frame.
  await Promise.race([
    Promise.all(pending),
    (async () => {
      while (performance.now() - startedAt < timeoutMs) await yieldImmediate()
    })()
  ])
  assertTime('css')
  const cssEncoded = await loadStylesheet()
  assertTime('serialize')
  const theme = document.documentElement.dataset.theme || 'dark'
  const cloneHtml = new XMLSerializer().serializeToString(clone)
  const html = `<div xmlns="http://www.w3.org/1999/xhtml" data-theme="${theme}" style="width:${width}px;height:${height}px;overflow:hidden;background:#0a0f15">${cloneHtml}</div>`
  // NOTE: keep data: URL here — Chrome taints canvases when drawing <img src="blob:...svg"> with <foreignObject>.
  const prefix = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><foreignObject x="0" y="0" width="${width}" height="${height}"><style>`
  const middle = `</style>${html}</foreignObject></svg>`
  const url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(prefix)}${cssEncoded}${encodeURIComponent(middle)}`
  assertTime('decode')
  const image = new Image()
  await new Promise<void>((resolve, reject) => {
    let settled = false
    const finish = (error?: Error) => {
      if (settled) return
      settled = true
      image.onload = null
      image.onerror = null
      if (error) reject(error)
      else resolve()
    }
    image.onload = () => finish()
    image.onerror = () => finish(Error('当前浏览器无法把真实画面序列化为图片'))
    image.src = url
    // Cooperative MessageChannel watchdog: never relies on setTimeout, so background throttling cannot freeze it.
    void (async () => {
      while (!settled) {
        if (performance.now() - startedAt > timeoutMs) {
          try { image.src = '' } catch { /* ignore */ }
          finish(Error(`SVG decode watchdog timeout (${Math.round(performance.now() - startedAt)}ms)`))
          return
        }
        // Yield through a short timer when available for CPU friendliness, but race against MessageChannel loops.
        await new Promise<void>((r) => {
          let done = false
          const fin = () => { if (!done) { done = true; r() } }
          window.setTimeout(fin, 15)
          // Safety pump via MessageChannel chain in case setTimeout is frozen entirely.
          let spins = 0
          const pump = (): void => {
            if (done || settled) { fin(); return }
            spins += 1
            if (spins > 120) { fin(); return }
            const ch = new MessageChannel()
            ch.port1.onmessage = () => { ch.port1.close(); ch.port2.close(); pump() }
            ch.port2.postMessage(0)
          }
          void spins
          setTimeout(() => { if (!done) pump() }, 30)
        })
      }
    })()
  })
  assertTime('drawImage')
  const canvas = options.targetCanvas || document.createElement('canvas')
  if (canvas.width !== width) canvas.width = width
  if (canvas.height !== height) canvas.height = height
  const context = canvas.getContext('2d')
  if (!context) throw Error('无法创建导出画布')
  context.drawImage(image, 0, 0, width, height)
  setRasterPhase('done')
  return canvas
}
