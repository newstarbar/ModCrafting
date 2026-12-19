import type { SourceSpotRef } from '../contracts.ts'
import type { SourceReadResult } from './read.ts'

/** Turn a successful source read into the reference-only shape stored in journeys. */
export function spotFromSourceRead(read: SourceReadResult, extra: { journeyId?: string; stationId?: string; label?: string } = {}): SourceSpotRef {
  if (read.kind === 'mod') {
    return {
      kind: 'mod',
      path: read.sourceLabel,
      lineStart: read.span.startLine,
      lineEnd: read.span.endLine,
      ...(extra.journeyId ? { journeyId: extra.journeyId } : {}),
      ...(extra.stationId ? { stationId: extra.stationId } : {}),
      ...(extra.label ? { label: extra.label } : {})
    }
  }
  return {
    kind: 'vanilla',
    className: read.className,
    ...(read.member ? { member: read.member } : {}),
    ...(read.memberKind ? { memberKind: read.memberKind } : {}),
    ...(read.occurrence ? { occurrence: read.occurrence } : {}),
    mapping: read.mapping,
    lineStart: read.span.startLine,
    lineEnd: read.span.endLine,
    ...(extra.journeyId ? { journeyId: extra.journeyId } : {}),
    ...(extra.stationId ? { stationId: extra.stationId } : {}),
    ...(extra.label ? { label: extra.label } : {})
  }
}

export function describeSourceSpot(target: SourceSpotRef | undefined): string {
  if (!target) return '还没有指定源码位置'
  if (target.kind === 'mod') return target.path || '模组文件'
  if (target.kind === 'vanilla') {
    if (!target.className) return target.label || '原版源码'
    const simple = target.className.split('.').at(-1) || target.className
    return target.member ? `${simple}.${target.member}` : simple
  }
  return target.label || '导览站点'
}
