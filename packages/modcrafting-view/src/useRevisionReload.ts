import { useEffect, useRef } from 'react'

/**
 * Reload a panel when its workspace fingerprint changes.
 *
 * `enabled` is the draft guard: while a panel has unsaved edits or an action in
 * flight, a remote change must not replace what the user is looking at. The hook
 * remembers the latest revision it saw, so once the draft is gone (saved or
 * discarded) the pending refresh runs. It never reloads on mount — the panel's
 * own initial load already covers that.
 */
export function useRevisionReload(
  revision: string | undefined,
  enabled: boolean,
  reload: () => void | Promise<void>
): void {
  const reloadRef = useRef(reload)
  reloadRef.current = reload
  const seen = useRef<string | undefined>(undefined)

  useEffect(() => {
    if (revision === undefined) return
    if (seen.current === undefined) { seen.current = revision; return }
    if (seen.current === revision) return
    if (!enabled) return
    seen.current = revision
    void Promise.resolve(reloadRef.current()).catch(() => { /* panels surface their own load error */ })
  }, [revision, enabled])
}
