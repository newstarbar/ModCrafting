/**
 * MCP Apps (ui://) descriptors shared by the server and the widget bundle.
 */
export const UI_MIME = 'text/html;profile=mcp-app'
export const WIDGET_MAX_BYTES = 256 * 1024

export type UiPreset = 'session' | 'project' | 'media' | 'workbench'

/** Tools whose structuredContent renders well as an inline card, and which card they use. */
export const UI_TOOLS: Record<string, UiPreset> = {
  // Consolidated v1.0 surface
  mod_session: 'session',
  mod_build: 'session',
  mc_client: 'session',
  mc_test: 'session',
  mod_environment: 'project',
  mod_project: 'project',
  mod_validate: 'project',
  mod_texture: 'media',
  mc_observe: 'media',
  mc_build_workspace: 'media',
  mod_workbench: 'workbench',
  // Legacy compatibility surface
  modcrafting_session: 'session',
  fabric_job_status: 'session',
  minecraft_runtime_status: 'session',
  minecraft_test_status: 'session',
  modcrafting_environment_status: 'project',
  fabric_project_inspect: 'project',
  fabric_validate: 'project',
  fabric_texture_workspace: 'media',
  fabric_gui_texture_workspace: 'media',
  fabric_build_workspace: 'media',
  minecraft_screenshot: 'media',
  modcrafting_open_workbench: 'workbench'
}

export const uriOf = (preset: UiPreset) => `ui://modcrafting/${preset}.html`

export function uiMetaFor(tool: string): { ui: { resourceUri: string } } | undefined {
  const preset = UI_TOOLS[tool]
  return preset ? { ui: { resourceUri: uriOf(preset) } } : undefined
}

const CSS = `
:root,:root[data-theme="light"],body[data-theme="light"]{color-scheme:light dark;--bg:#ffffff;--fg:#18211b;--muted:#5b695e;--line:#dfe5df;--accent:#2f7d47;--warn:#9a6200;--bad:#b4232c;--chip:#eef5f0}
@media (prefers-color-scheme:dark){:root:not([data-theme="light"]){--bg:#121614;--fg:#edf2ee;--muted:#9aa89e;--line:#263029;--accent:#68c982;--warn:#e2b25c;--bad:#f08a8d;--chip:#1c2520}}
:root[data-theme="dark"],body[data-theme="dark"]{--bg:#121614;--fg:#edf2ee;--muted:#9aa89e;--line:#263029;--accent:#68c982;--warn:#e2b25c;--bad:#f08a8d;--chip:#1c2520}
*{box-sizing:border-box}
html,body{margin:0;padding:0;background:var(--bg);color:var(--fg)}
body{font:13px/1.55 -apple-system,"Segoe UI",system-ui,"PingFang SC","Microsoft YaHei",sans-serif;padding:12px 14px}
h1{margin:0 0 2px;font-size:14px;font-weight:600}
.sub{color:var(--muted);font-size:12px;margin-bottom:10px;word-break:break-all}
.row{display:flex;gap:8px;align-items:baseline;padding:3px 0}
.row>span:first-child{color:var(--muted);min-width:76px;flex:none}
.row>span:last-child{word-break:break-all}
.chip{display:inline-block;padding:2px 8px;border-radius:999px;background:var(--chip);font-size:12px}
.pass{color:var(--accent);font-weight:600}
.fail{color:var(--bad);font-weight:600}
.unknown{color:var(--warn);font-weight:600}
.btn{display:inline-block;margin-top:8px;padding:6px 12px;border-radius:6px;background:var(--accent);color:#fff;text-decoration:none;font-weight:600;font-size:12px}
table{width:100%;border-collapse:collapse;margin-top:8px;font-size:12px}
th,td{text-align:left;padding:4px 6px;border-bottom:1px solid var(--line);vertical-align:top}
th{color:var(--muted);font-weight:500}
ul{margin:8px 0 0;padding-left:18px}
li{margin:2px 0}
.notice{margin-top:10px;color:var(--muted);font-size:12px}
img{max-width:100%;image-rendering:pixelated;border:1px solid var(--line);border-radius:6px;margin-top:8px;background:#0002}
.empty{color:var(--muted)}
code{font-family:ui-monospace,Consolas,monospace;font-size:12px;word-break:break-all}
`

/** Self-contained document: no <script src>, no <link>, no network fetch. */
export function widgetHtml(preset: UiPreset, script: string) {
  const html = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">`
    + `<meta name="viewport" content="width=device-width,initial-scale=1">`
    + `<title>ModCrafting</title><style>${CSS}</style></head>`
    + `<body data-preset="${preset}"><div id="root"><p class="empty">等待 ModCrafting 工具结果…</p></div>`
    + `<script>${script.replace(/<\/(script)/gi, '<\\/$1')}</script></body></html>`
  if (Buffer.byteLength(html) > WIDGET_MAX_BYTES) throw new Error('WIDGET_TOO_LARGE: the MCP Apps host stops inlining HTML above 256KB')
  return html
}
