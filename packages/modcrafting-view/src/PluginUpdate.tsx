import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { PluginUpdateStatus } from '../../modcrafting-core/src/plugin-update.ts'
import { action, pluginUpdateStatus } from './client.ts'
import { IconAlert, IconCheck, IconCopy, IconDownload, IconRefresh, IconX } from './Icon.tsx'
import { formatUiError, safeLocalGet, safeLocalSet } from './ui-utils.ts'

const DISMISS_KEY = 'modcrafting-update-dismissed'

function friendlyError(cause: unknown): string {
  return formatUiError(cause)
}

function formatTime(iso?: string): string {
  if (!iso) return '尚未检查'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return '时间未知'
  return date.toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
}

function copyText(text: string): Promise<boolean> {
  try {
    return navigator.clipboard.writeText(text).then(() => true).catch(() => false)
  } catch {
    return Promise.resolve(false)
  }
}

export function usePluginUpdate() {
  const [status, setStatus] = useState<PluginUpdateStatus>()
  const [open, setOpen] = useState(false)
  const [pendingOp, setPendingOp] = useState<'' | 'check' | 'prefs' | 'install'>('')
  const [requestError, setRequestError] = useState('')
  const [dismissed, setDismissed] = useState(() => safeLocalGet(DISMISS_KEY))

  const refresh = useCallback(async () => {
    try {
      const next = await pluginUpdateStatus()
      setStatus(next)
    } catch { /* keep the last known status */ }
  }, [])

  useEffect(() => {
    let active = true
    void pluginUpdateStatus().then((value) => { if (active) setStatus(value) }).catch(() => { /* update info is optional */ })
    return () => { active = false }
  }, [])

  const installing = status?.phase === 'installing'
  // The backend starts its automatic check shortly after the server opens; if
  // the SSE connection was not ready yet, pick the result up with a light retry.
  useEffect(() => {
    const timers = [3500, 7000].map((ms) => setTimeout(() => { void refresh() }, ms))
    return () => { for (const timer of timers) clearTimeout(timer) }
  }, [refresh])
  useEffect(() => {
    if (!installing) return
    let active = true
    const poll = async () => {
      try {
        const next = await pluginUpdateStatus()
        if (active) setStatus((prev) => (!prev || prev.phase === 'installing') ? next : prev)
      } catch { /* SSE remains the primary channel */ }
    }
    const timer = setInterval(() => { void poll() }, 1000)
    return () => { active = false; clearInterval(timer) }
  }, [installing])

  const applyStatus = useCallback((next: PluginUpdateStatus) => { setStatus(next) }, [])

  const checkNow = useCallback(async () => {
    setPendingOp('check')
    setRequestError('')
    try {
      const next = await action<PluginUpdateStatus>({ operation: 'plugin_update_check' })
      setStatus(next)
    } catch (cause) {
      setRequestError(friendlyError(cause))
    } finally {
      setPendingOp('')
    }
  }, [])

  const setAutoCheck = useCallback(async (enabled: boolean) => {
    setPendingOp('prefs')
    setRequestError('')
    try {
      const next = await action<PluginUpdateStatus>({ operation: 'plugin_update_preferences', autoCheck: enabled })
      setStatus(next)
    } catch (cause) {
      setRequestError(friendlyError(cause))
    } finally {
      setPendingOp('')
    }
  }, [])

  const install = useCallback(async (version: string) => {
    setPendingOp('install')
    setRequestError('')
    try {
      const next = await action<PluginUpdateStatus>({ operation: 'plugin_update_install', version, confirm: true })
      setStatus(next)
    } catch (cause) {
      setRequestError(friendlyError(cause))
    } finally {
      setPendingOp('')
    }
  }, [])

  const dismiss = useCallback((version: string) => {
    setDismissed(version)
    safeLocalSet(DISMISS_KEY, version)
  }, [])

  return { status, open, setOpen, pendingOp, requestError, dismissed, applyStatus, refresh, checkNow, setAutoCheck, install, dismiss }
}

export type PluginUpdateState = ReturnType<typeof usePluginUpdate>

/** Slim persistent notice under the header when a newer version is known. */
export function PluginUpdateBanner({ update, readOnly = false }: { update: PluginUpdateState; readOnly?: boolean }) {
  const status = update.status
  if (!status || readOnly || status.installMode === 'viewer') return null
  if (status.phase === 'awaiting-restart') {
    return (
      <div role="status" className="message top-message plugin-update-banner is-restart">
        <span><IconCheck size="sm" /> 新版本 v{status.pendingRestart?.version ?? status.latestVersion} 已安装，重启宿主后生效。</span>
        <button type="button" onClick={() => update.setOpen(true)}>查看重启说明</button>
      </div>
    )
  }
  if (status.phase !== 'available' || !status.release || update.dismissed === status.release.version) return null
  return (
    <div role="status" className="message top-message plugin-update-banner">
      <span><IconDownload size="sm" /> 发现 ModCrafting 新版本 v{status.release.version}（当前 v{status.currentVersion}）。</span>
      <span className="plugin-update-banner-actions">
        <button type="button" className="primary" onClick={() => update.setOpen(true)}>查看更新</button>
        <button type="button" onClick={() => update.dismiss(status.release!.version)}>忽略此版本</button>
      </span>
    </div>
  )
}

/** Header version pill + "about & update" dialog. */
export function PluginUpdateButton({ update, runningJobs = 0, readOnly = false }: { update: PluginUpdateState; runningJobs?: number; readOnly?: boolean }) {
  const triggerRef = useRef<HTMLButtonElement>(null)
  const closeDialog = useCallback(() => {
    update.setOpen(false)
    triggerRef.current?.focus()
  }, [update.setOpen])
  const status = update.status
  const available = status?.phase === 'available'
  const installing = status?.phase === 'installing'
  const awaiting = status?.phase === 'awaiting-restart'
  const title = !status
    ? 'ModCrafting 版本与更新'
    : status.phase === 'available'
      ? `发现新版本 v${status.release?.version}`
      : status.phase === 'installing'
        ? `正在更新到 v${status.installing?.targetVersion}`
        : status.phase === 'awaiting-restart'
          ? `新版本 v${status.pendingRestart?.version ?? status.latestVersion} 等待重启生效`
          : `ModCrafting v${status.currentVersion}`
  return <>
    <button
      ref={triggerRef}
      type="button"
      className={`header-quick plugin-update-pill${available ? ' has-update' : ''}${installing ? ' is-busy' : ''}${awaiting ? ' is-restart' : ''}`}
      title={title}
      aria-haspopup="dialog"
      aria-expanded={update.open}
      onClick={() => update.setOpen((value) => !value)}
    >
      <IconDownload size="xs" />
      <span>{status ? `v${status.currentVersion}` : '版本'}</span>
      {(available || awaiting) && <i className="plugin-update-dot" aria-hidden="true" />}
      {available && <span className="plugin-update-pill-label">有更新</span>}
    </button>
    {update.open && createPortal(
      <PluginUpdateDialog
        update={update}
        runningJobs={runningJobs}
        readOnly={readOnly}
        onClose={closeDialog}
      />,
      document.body
    )}
  </>
}

function ExternalUpdateNote({ status, manualCommand, copied, onCopy }: { status: PluginUpdateStatus; manualCommand: string; copied: boolean; onCopy: (text: string) => void }) {
  const development = status.externalKind === 'development'
  return (
    <div className="plugin-update-note">
      <strong>{development ? '自动更新不可用：当前运行的是仓库本地构建' : '自动更新不可用'}</strong>
      <p>{status.reason ?? '当前安装不支持在工作台内自动更新。'}</p>
      {status.entryPath && <p className="plugin-update-entry">当前运行入口：<code>{status.entryPath}</code></p>}
      {development ? (
        <p className="plugin-update-muted">这是本地开发副本，浏览器不会自动改写仓库文件。更新源码并重新构建后重启宿主即可；若要让浏览器一键更新，请先用安装器把 ModCrafting 安装到目标宿主。</p>
      ) : (
        <>
          <p className="plugin-update-muted">如果这是通过安装器安装到宿主的版本，可在终端运行下面的命令更新，然后重启宿主；它不会改动其他手动配置的入口。</p>
          <div className="plugin-update-command">
            <code>{manualCommand}</code>
            <button type="button" onClick={() => onCopy(manualCommand)}>
              <IconCopy size="sm" />{copied ? '已复制' : '复制'}
            </button>
          </div>
        </>
      )}
    </div>
  )
}

function PluginUpdateDialog({ update, runningJobs, readOnly, onClose }: { update: PluginUpdateState; runningJobs: number; readOnly: boolean; onClose: () => void }) {
  const status = update.status
  const [confirming, setConfirming] = useState(false)
  const [copied, setCopied] = useState('')
  const closeRef = useRef<HTMLButtonElement>(null)
  const dialogRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    closeRef.current?.focus()
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); onClose(); return }
      if (event.key === 'Tab' && dialogRef.current) {
        const focusable = Array.from(dialogRef.current.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
        ))
        if (focusable.length === 0) return
        const first = focusable[0]
        const last = focusable[focusable.length - 1]
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault()
          last.focus()
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault()
          first.focus()
        }
      }
    }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      document.body.style.overflow = previousOverflow
    }
  }, [onClose])

  useEffect(() => { setConfirming(false) }, [status?.phase, status?.latestVersion])

  const copy = async (key: string, text: string) => {
    if (await copyText(text)) {
      setCopied(key)
      setTimeout(() => setCopied((current) => current === key ? '' : current), 2000)
    }
  }

  const busy = update.pendingOp !== ''
  const viewerMode = readOnly || status?.installMode === 'viewer'
  const manualCommand = status?.manualCommand ?? 'npx -y modcrafting@latest update'
  const phase = status?.phase ?? 'idle'
  const checking = Boolean(status?.checking) || update.pendingOp === 'check'
  const release = status?.release
  const unsupported = Boolean(status && (status.installMode !== 'installer' || !status.autoUpdateSupported))

  return (
    <div
      className="plugin-update-overlay"
      onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="plugin-update-title"
        className="plugin-update-dialog"
      >
        <div className="plugin-update-head">
          <div>
            <span className="eyebrow">MODCRAFTING PLUGIN</span>
            <h2 id="plugin-update-title">版本与更新</h2>
          </div>
          <button ref={closeRef} type="button" className="icon-btn" aria-label="关闭更新窗口" onClick={onClose}><IconX size="sm" /></button>
        </div>

        {!status && <p className="plugin-update-muted">正在读取版本信息…</p>}

        {status && (
          <>
            <div className="plugin-update-versions">
              <div><span>当前版本</span><strong>v{status.currentVersion}</strong></div>
              <div className="plugin-update-arrow" aria-hidden="true">→</div>
              <div>
                <span>最新版本</span>
                <strong>{status.latestVersion ? `v${status.latestVersion}` : '尚未检查'}</strong>
              </div>
            </div>

            {viewerMode ? (
              <div className="plugin-update-note">
                <IconAlert size="sm" /> 离线回看为只读模式：可以查看版本，但不能检查或安装更新。重新打开实时工作台后再更新。
              </div>
            ) : (
              <>
                {phase === 'checking' && !release && (
                  <div className="plugin-update-state"><span className="plugin-update-spinner" aria-hidden="true" />正在检查更新…</div>
                )}

                {phase === 'error' && (
                  <div role="alert" className="plugin-update-error">
                    <IconAlert size="sm" />
                    <div>
                      <strong>检查更新没有完成</strong>
                      <p>{status.error?.message ?? '请检查网络或代理后重试。'}</p>
                    </div>
                  </div>
                )}

                {phase === 'installing' && (
                  <div role="status" aria-live="polite" className="plugin-update-progress">
                    <strong>正在更新到 v{status.installing?.targetVersion ?? status.latestVersion}…</strong>
                    <div className="plugin-update-bar" aria-hidden="true"><i /></div>
                    <p>安装器正在下载并校验新版本、更新宿主配置。请不要重启宿主；完成后这里会列出重启提示。</p>
                  </div>
                )}

                {phase === 'awaiting-restart' && (
                  <div role="status" aria-live="polite" className="plugin-update-success">
                    <h3><IconCheck size="sm" /> 已安装 v{status.pendingRestart?.version ?? status.latestVersion}，等待重启宿主</h3>
                    <p>当前页面仍运行旧版本 v{status.currentVersion}，更新不会自动重启宿主，也不会打断正在运行的任务。</p>
                    {status.pendingRestart?.hosts.length ? (
                      <ul className="plugin-update-hosts">
                        {status.pendingRestart.hosts.map((host) => (
                          <li key={host.id}>
                            <strong>{host.label ?? host.id}</strong>
                            {host.restartHint && <span>{host.restartHint}</span>}
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p>请重启通过安装器配置的 AI 宿主，让新的插件版本生效。</p>
                    )}
                    <div className="plugin-update-actions">
                      <button
                        type="button"
                        onClick={() => void copy('restart', [
                          `ModCrafting v${status.pendingRestart?.version ?? status.latestVersion} 已安装，请重启以下宿主后生效：`,
                          ...(status.pendingRestart?.hosts ?? []).map((host) => `- ${host.label ?? host.id}${host.restartHint ? `：${host.restartHint}` : ''}`)
                        ].join('\n'))}
                      >
                        <IconCopy size="sm" />{copied === 'restart' ? '已复制' : '复制重启提示'}
                      </button>
                    </div>
                  </div>
                )}

                {phase === 'available' && release && (
                  <div className="plugin-update-release">
                    <div className="plugin-update-release-head">
                      <strong>{release.name}</strong>
                      {release.publishedAt && <time>{formatTime(release.publishedAt)}</time>}
                    </div>
                    {release.notes && <pre className="plugin-update-notes">{release.notes}</pre>}
                    {release.url && <a href={release.url} target="_blank" rel="noopener noreferrer">查看完整发布说明 ↗</a>}

                    {unsupported ? (
                      <ExternalUpdateNote
                        status={status}
                        manualCommand={manualCommand}
                        copied={copied === 'manual'}
                        onCopy={(text) => void copy('manual', text)}
                      />
                    ) : (
                      <>
                        <p className="plugin-update-muted">
                          将通过随包安装器下载、校验并更新本机已安装的 {status.installerHostIds.length} 个宿主{status.installerHostIds.length ? `（${status.installerHostIds.join('、')}）` : ''}。
                        </p>
                        {!confirming ? (
                          <div className="plugin-update-actions">
                            <button type="button" className="primary" disabled={busy} onClick={() => setConfirming(true)}>
                              <IconDownload size="sm" />更新到 v{release.version}
                            </button>
                          </div>
                        ) : (
                          <div className="plugin-update-confirm" role="group" aria-label="确认更新">
                            <strong>确认更新到 v{release.version}？</strong>
                            <p>安装器会先校验 SHA-256，再写入新版本并备份宿主配置；失败时旧版本仍可继续使用。</p>
                            <p>更新本身不会停止任何任务；但<strong>重启宿主</strong>会让正在运行的构建、游戏和测试中断{runningJobs > 0 ? `（当前有 ${runningJobs} 个运行中的作业）` : ''}。</p>
                            <div className="plugin-update-actions">
                              <button type="button" className="primary" disabled={busy} onClick={() => void update.install(release.version)}>
                                {update.pendingOp === 'install' ? '正在启动更新…' : '确认更新'}
                              </button>
                              <button type="button" disabled={update.pendingOp === 'install'} onClick={() => setConfirming(false)}>取消</button>
                            </div>
                          </div>
                        )}
                      </>
                    )}
                  </div>
                )}

                {(phase === 'up-to-date' || phase === 'idle') && (
                  <div className="plugin-update-state">
                    {phase === 'up-to-date'
                      ? <><IconCheck size="sm" /> 已是最新版本（v{status.currentVersion}）。</>
                      : <>还没有检查过更新。点击下方按钮查询最新正式版。</>}
                    {phase === 'idle' && status.installMode !== 'installer' && status.reason && (
                      <p className="plugin-update-muted">{status.reason}</p>
                    )}
                  </div>
                )}

                {(update.requestError || (status.error && phase !== 'error')) && (
                  <div role="alert" className="plugin-update-error compact">
                    <IconAlert size="sm" />
                    <div>{update.requestError || status.error?.message}</div>
                  </div>
                )}

                {unsupported && phase !== 'available' && phase !== 'installing' && phase !== 'awaiting-restart' && (
                  <ExternalUpdateNote
                    status={status}
                    manualCommand={manualCommand}
                    copied={copied === 'manual'}
                    onCopy={(text) => void copy('manual', text)}
                  />
                )}

                {phase !== 'installing' && phase !== 'awaiting-restart' && (
                  <div className="plugin-update-tools">
                    <label className="plugin-update-toggle">
                      <input
                        type="checkbox"
                        checked={status.autoCheck}
                        disabled={!status.autoCheckConfigurable || update.pendingOp === 'prefs'}
                        onChange={(event) => void update.setAutoCheck(event.target.checked)}
                      />
                      <span>自动检查更新{!status.autoCheckConfigurable ? '（已由 MODCRAFTING_UPDATE_CHECK 关闭）' : ''}</span>
                    </label>
                    <button type="button" disabled={busy || checking} onClick={() => void update.checkNow()}>
                      <IconRefresh size="sm" />{checking ? '检查中…' : phase === 'available' ? '重新检查' : '检查更新'}
                    </button>
                  </div>
                )}
              </>
            )}

            {status && (
              <div className="plugin-update-foot">
                <span>上次检查：{formatTime(status.checkedAt)}</span>
                {!viewerMode && status.checkedAt && <span>启动时自动检查（结果缓存 6 小时），不会自动安装。</span>}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  )
}
