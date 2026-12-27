#!/usr/bin/env node
import { build } from 'esbuild'
import { copyFile, cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createHash } from 'node:crypto'
import { parseArgs } from 'node:util'
import { builtinModules } from 'node:module'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const plugin = path.join(root, 'plugins', 'modcrafting-fabric')
const packageJson = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'))
const version = packageJson.version
const { values } = parseArgs({ options: { 'out-dir': { type: 'string' } } })
const outRoot = values['out-dir'] ? path.resolve(values['out-dir']) : path.join(root, 'temp', 'texture-plugin', 'modcrafting-texture')
const dist = path.join(outRoot, 'dist')

const view = await build({
  entryPoints: [path.join(root, 'packages/modcrafting-view/src/texture-main.tsx')],
  absWorkingDir: root, bundle: true, platform: 'browser', format: 'esm', target: 'es2023',
  jsx: 'automatic', jsxImportSource: 'react', minify: true, legalComments: 'eof',
  define: { 'process.env.NODE_ENV': '"production"' }, write: false, metafile: true
})
if (Object.values(view.metafile.outputs).some((output) => output.imports.some((entry) => entry.external))) throw new Error('Texture view has an external runtime dependency')
if (/React\.createElement/.test(view.outputFiles[0].text)) throw new Error('Texture view bundle contains classic React.createElement')
const webAssets = {
  html: '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>ModCrafting · 贴图工作台</title><link rel="stylesheet" href="/view.css"></head><body><div id="root"></div><script type="module" src="/view.js"></script></body></html>',
  js: view.outputFiles[0].text,
  css: (await readFile(path.join(root, 'packages/modcrafting-view/src/view.css'), 'utf8')).replace(/\r\n/g, '\n')
}

const bundle = await build({
  entryPoints: [path.join(plugin, 'src/texture-server.ts')],
  absWorkingDir: root, outfile: path.join(dist, 'texture-server.js'), bundle: true, platform: 'node', format: 'esm',
  target: 'node22', sourcemap: false, legalComments: 'eof', write: false, metafile: true,
  define: { __TEXTURE_VERSION__: JSON.stringify(version), __TEXTURE_ASSETS__: JSON.stringify(webAssets) }
})
const nodeBuiltins = new Set([...builtinModules, ...builtinModules.map((name) => `node:${name}`)])
for (const output of Object.values(bundle.metafile.outputs)) {
  if (output.imports.some((entry) => entry.external && !nodeBuiltins.has(entry.path))) throw new Error('Texture server bundle has a non-builtin external dependency')
}
const serverCode = bundle.outputFiles[0].contents
if (/[A-Za-z]:[\\/](?:Users|project_file)\b|\/home\/[^/]+\//.test(Buffer.from(serverCode).toString('utf8'))) throw new Error('Texture server bundle contains a personal absolute path')

await rm(outRoot, { recursive: true, force: true })
await mkdir(dist, { recursive: true })
await mkdir(path.join(outRoot, '.codex-plugin'), { recursive: true })
await mkdir(path.join(outRoot, 'assets'), { recursive: true })
await writeFile(path.join(dist, 'texture-server.js'), serverCode)
await copyFile(path.join(plugin, 'modcrafting.png'), path.join(outRoot, 'assets/modcrafting.png'))
await copyFile(path.join(plugin, 'LICENSE'), path.join(outRoot, 'LICENSE'))
await cp(path.join(plugin, 'editions/texture/skills'), path.join(outRoot, 'skills'), { recursive: true })
await writeFile(path.join(outRoot, '.mcp.json'), JSON.stringify({
  mcpServers: { 'modcrafting-texture': { command: 'node', args: ['./dist/texture-server.js'], cwd: '.', env: {} } }
}, null, 2) + '\n')
await writeFile(path.join(outRoot, '.codex-plugin/plugin.json'), JSON.stringify({
  name: 'modcrafting-texture',
  version,
  description: 'Standalone Minecraft mod texture workbench: native PNG editing and AI image-to-pixel, without build, game or other project writes.',
  author: { name: 'newstarbar', url: 'https://github.com/newstarbar' },
  homepage: 'https://github.com/newstarbar/ModCrafting',
  repository: 'https://github.com/newstarbar/ModCrafting',
  license: 'GPL-3.0',
  keywords: ['minecraft', 'texture', 'pixel-art', 'modding'],
  skills: './skills/',
  mcpServers: './.mcp.json',
  interface: {
    displayName: 'ModCrafting 贴图工作台',
    shortDescription: '只编辑 Minecraft 模组贴图的独立工作台。',
    longDescription: '打开已有 Fabric 模组工程，逐像素编辑原生 PNG 贴图或使用 AI 图生像素流水线；只写入贴图目录，不提供构建、游戏运行、配方、模型或物品绑定。',
    developerName: 'newstarbar', category: 'Developer Tools', capabilities: ['Read', 'Write', 'Interactive'],
    defaultPrompt: ['Edit textures in my Fabric mod without touching any other files.', 'Turn an AI-generated image into a clean pixel-art item texture.'],
    brandColor: '#5E8C31', composerIcon: './assets/modcrafting.png', logo: './assets/modcrafting.png', screenshots: []
  }
}, null, 2) + '\n')
await writeFile(path.join(outRoot, 'README.md'), '# ModCrafting 贴图工作台\n\n独立的 Minecraft 模组贴图编辑入口：只提供原生 PNG 贴图编辑、程序化合成与 AI 图生像素流水线。\n\n- MCP 工具：`mod_texture`（列出、读取、保存、合成 `synthesize`、提示词、导入、预览）和 `texture_workbench`（打开浏览器工作台）。\n- 只写入工程内的 `assets/<modid>/textures/` 贴图 PNG；不提供构建、启动游戏、修改配方/模型/物品定义或绑定物品的操作。\n- 浏览器工作台只有贴图页面，隐藏音频和物品绑定。\n')

const licenses = new Map()
for (const input of [...Object.keys(bundle.metafile.inputs), ...Object.keys(view.metafile.inputs)].filter((file) => file.replace(/\\/g, '/').includes('node_modules/'))) {
  let directory = path.dirname(path.resolve(root, input))
  while (directory !== root && path.dirname(directory) !== directory) {
    const metadata = path.join(directory, 'package.json')
    if (existsSync(metadata)) {
      const pkg = JSON.parse(await readFile(metadata, 'utf8'))
      if (pkg.name && pkg.version) {
        const license = ['LICENSE', 'LICENSE.md', 'LICENSE.txt', 'license'].map((name) => path.join(directory, name)).find(existsSync)
        if (!license) throw new Error(`Bundled package license missing: ${pkg.name}`)
        licenses.set(`${pkg.name}@${pkg.version}`, await readFile(license, 'utf8'))
        break
      }
    }
    directory = path.dirname(directory)
  }
}
await writeFile(path.join(outRoot, 'THIRD_PARTY_NOTICES.txt'), [...licenses].map(([name, license]) => `${name}\n${license}`).join('\n\n'))
await writeFile(path.join(outRoot, 'texture-edition.json'), JSON.stringify({
  name: 'modcrafting-texture', version, tools: ['mod_texture', 'texture_workbench'], viewer: 'texture-only',
  serverSha256: createHash('sha256').update(serverCode).digest('hex'),
  webBytes: { js: Buffer.byteLength(webAssets.js), css: Buffer.byteLength(webAssets.css) }
}, null, 2) + '\n')
console.log(`Built standalone texture workbench: ${path.relative(root, outRoot)}`)
