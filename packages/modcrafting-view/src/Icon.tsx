import type { ReactNode } from 'react'

export type IconProps = { size?: 'xs' | 'sm' | 'md' | 'lg'; className?: string }
const px = (size: IconProps['size']) => size === 'xs' ? 13 : size === 'sm' ? 15 : size === 'lg' ? 20 : 17

function Svg({ size = 'md', className, children }: IconProps & { children: ReactNode }) {
  const n = px(size)
  return (
    <svg width={n} height={n} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={className ? `icon ${className}` : 'icon'}>
      {children}
    </svg>
  )
}

export function IconFolder(p: IconProps) { return <Svg {...p}><path d="M3 7a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /></Svg> }
export function IconWrench(p: IconProps) { return <Svg {...p}><path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z" /></Svg> }
export function IconGamepad(p: IconProps) { return <Svg {...p}><rect x="2" y="6" width="20" height="12" rx="4" /><path d="M6 12h4M8 10v4" /><circle cx="15" cy="11" r="1" fill="currentColor" stroke="none" /><circle cx="17.5" cy="13" r="1" fill="currentColor" stroke="none" /></Svg> }
export function IconPlay(p: IconProps) { return <Svg {...p}><polygon points="6 4 20 12 6 20 6 4" fill="currentColor" stroke="none" /></Svg> }
export function IconSquare(p: IconProps) { return <Svg {...p}><rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor" stroke="none" /></Svg> }
export function IconHome(p: IconProps) { return <Svg {...p}><path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z" /></Svg> }
export function IconPalette(p: IconProps) { return <Svg {...p}><circle cx="13.5" cy="6.5" r=".8" fill="currentColor" /><circle cx="17.5" cy="10.5" r=".8" fill="currentColor" /><circle cx="8.5" cy="7.5" r=".8" fill="currentColor" /><circle cx="6.5" cy="12.5" r=".8" fill="currentColor" /><path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.9 0 1.6-.7 1.6-1.6 0-.4-.2-.8-.4-1.1-.3-.3-.4-.7-.4-1.1 0-.9.7-1.6 1.6-1.6H16c3.3 0 6-2.7 6-6 0-5-4.5-8.6-10-8.6z" /></Svg> }
export function IconBox(p: IconProps) { return <Svg {...p}><path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z" /><path d="m3.3 7 8.7 5 8.7-5M12 22V12" /></Svg> }
export function IconGrid(p: IconProps) { return <Svg {...p}><rect x="3" y="3" width="7" height="7" rx="1" /><rect x="14" y="3" width="7" height="7" rx="1" /><rect x="3" y="14" width="7" height="7" rx="1" /><rect x="14" y="14" width="7" height="7" rx="1" /></Svg> }
export function IconLayers(p: IconProps) { return <Svg {...p}><polygon points="12 2 2 7 12 12 22 7 12 2" /><polyline points="2 12 12 17 22 12" /><polyline points="2 17 12 22 22 17" /></Svg> }
export function IconFlask(p: IconProps) { return <Svg {...p}><path d="M9 3h6M10 3v5.5L4.5 18a2 2 0 0 0 1.7 3h11.6a2 2 0 0 0 1.7-3L14 8.5V3" /><path d="M7.5 14h9" /></Svg> }
export function IconFileText(p: IconProps) { return <Svg {...p}><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" /><polyline points="14 2 14 8 20 8" /><line x1="8" y1="13" x2="16" y2="13" /><line x1="8" y1="17" x2="13" y2="17" /></Svg> }
export function IconShieldCheck(p: IconProps) { return <Svg {...p}><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" /><path d="m9 12 2 2 4-4" /></Svg> }
export function IconZap(p: IconProps) { return <Svg {...p}><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" /></Svg> }
export function IconRefresh(p: IconProps) { return <Svg {...p}><path d="M21 12a9 9 0 1 1-2.64-6.36L21 8" /><polyline points="21 3 21 8 16 8" /></Svg> }
export function IconMessage(p: IconProps) { return <Svg {...p}><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" /></Svg> }
export function IconSun(p: IconProps) { return <Svg {...p}><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41" /></Svg> }
export function IconMoon(p: IconProps) { return <Svg {...p}><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" /></Svg> }
export function IconCheck(p: IconProps) { return <Svg {...p}><polyline points="20 6 9 17 4 12" /></Svg> }
export function IconAlert(p: IconProps) { return <Svg {...p}><path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" /><line x1="12" y1="9" x2="12" y2="13" /><line x1="12" y1="17" x2="12.01" y2="17" /></Svg> }
export function IconSend(p: IconProps) { return <Svg {...p}><line x1="22" y1="2" x2="11" y2="13" /><polygon points="22 2 15 22 11 13 2 9 22 2" /></Svg> }
export function IconSparkles(p: IconProps) { return <Svg {...p}><path d="m12 3 1.9 5.8L20 11l-6.1 2.2L12 19l-1.9-5.8L4 11l6.1-2.2z" /></Svg> }
export function IconLanguages(p: IconProps) { return <Svg {...p}><path d="m5 8 6 6M4 14l6-6 2-3M2 5h12M7 2h1M22 22l-5-10-5 10M14 18h6" /></Svg> }
export function IconCode(p: IconProps) { return <Svg {...p}><polyline points="16 18 22 12 16 6" /><polyline points="8 6 2 12 8 18" /></Svg> }
export function IconCompass(p: IconProps) { return <Svg {...p}><circle cx="12" cy="12" r="10" /><polygon points="16.24 7.76 14.12 14.12 7.76 16.24 9.88 9.88 16.24 7.76" /></Svg> }
export function IconActivity(p: IconProps) { return <Svg {...p}><polyline points="22 12 18 12 15 21 9 3 6 12 2 12" /></Svg> }

export function PanelIcon({ id, size = 'sm' }: { id: string; size?: IconProps['size'] }) {
  switch (id) {
    case 'overview': return <IconHome size={size} />
    case 'textures': case 'paint': return <IconPalette size={size} />
    case 'model': case 'replay': return <IconBox size={size} />
    case 'recipe': return <IconGrid size={size} />
    case 'content': case 'gui': return <IconLayers size={size} />
    case 'build': return <IconWrench size={size} />
    case 'game': return <IconGamepad size={size} />
    case 'tests': return <IconFlask size={size} />
    case 'reports': return <IconFileText size={size} />
    case 'activity': return <IconActivity size={size} />
    case 'discover': return <IconCompass size={size} />
    default: return <IconSparkles size={size} />
  }
}
