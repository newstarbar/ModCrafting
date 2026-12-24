export type WitnessCaptureView = 'main' | 'follow' | 'topdown'

const WITNESS_VIEW_LABELS: Record<WitnessCaptureView, string> = {
  main: '默认视角',
  follow: '跟拍',
  topdown: '俯视'
}

/** Human-readable witness camera label; empty when the sequence has no recorded view. */
export function witnessViewLabel(view: string | undefined): string {
  return view === 'main' || view === 'follow' || view === 'topdown' ? WITNESS_VIEW_LABELS[view] : ''
}

/** Compact suffix for list rows: only non-default witness views need a visible tag. */
export function witnessViewTag(view: string | undefined): string {
  return view === 'follow' || view === 'topdown' ? WITNESS_VIEW_LABELS[view] : ''
}
