/**
 * Windows 下任何子进程都必须隐藏控制台窗口。
 *
 * 在 Claude Desktop 等没有可见控制台的宿主里，缺少 `windowsHide: true` 的
 * spawn/exec 会弹出黑色 cmd/node 窗口；Win32_Process.Create 没有
 * Win32_ProcessStartup.ShowWindow = 0 也一样。这个守卫扫描仓库源码，
 * 阻止新代码或其它 Agent 再次引入可见窗口。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const SELF = 'scripts/test/harness-process-windows.test.ts'
const SCAN_ROOTS = ['packages', 'plugins', 'scripts']
const SKIP_DIRS = new Set(['node_modules', 'dist', 'temp', 'runtime', '.git'])
const SOURCE_FILE = /\.(?:ts|tsx|mts|cts|mjs|cjs|js)$/
const SPAWN_FNS = ['spawn', 'spawnSync', 'execFile', 'execFileSync', 'exec', 'execSync']
const CHILD_PROCESS_MODULE = String.raw`['"](?:node:)?child_process['"]`

function sourceFiles(directory: string, files: string[] = []): string[] {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    if (SKIP_DIRS.has(entry.name)) continue
    const full = path.join(directory, entry.name)
    if (entry.isDirectory()) sourceFiles(full, files)
    else if (SOURCE_FILE.test(entry.name)) files.push(full)
  }
  return files
}

function relativePath(file: string): string {
  return path.relative(root, file).replace(/\\/g, '/')
}

/** 收集一个文件从 node:child_process 解构/导入的函数名与命名空间别名。 */
function parseBindings(text: string): { functions: string[]; namespaces: string[] } {
  const functions = new Set<string>(), namespaces = new Set<string>()
  const addList = (list: string) => {
    for (const part of list.split(',')) {
      const match = part.trim().match(/^(\w+)(?:\s+as\s+(\w+))?$/)
      if (match && SPAWN_FNS.includes(match[1])) functions.add(match[2] ?? match[1])
    }
  }
  for (const match of text.matchAll(new RegExp(String.raw`import\s*\{([^}]+)\}\s*from\s*${CHILD_PROCESS_MODULE}`, 'g'))) addList(match[1])
  for (const match of text.matchAll(new RegExp(String.raw`import\s+(\w+)\s*(?:,\s*\{[^}]*\})?\s*from\s*${CHILD_PROCESS_MODULE}`, 'g'))) namespaces.add(match[1])
  for (const match of text.matchAll(new RegExp(String.raw`import\s+\*\s+as\s+(\w+)\s+from\s*${CHILD_PROCESS_MODULE}`, 'g'))) namespaces.add(match[1])
  for (const match of text.matchAll(new RegExp(String.raw`(?:const|let|var)\s*\{([^}]+)\}\s*=\s*(?:await\s+)?(?:import\(${CHILD_PROCESS_MODULE}\)|require\(${CHILD_PROCESS_MODULE}\))`, 'g'))) addList(match[1])
  for (const match of text.matchAll(new RegExp(String.raw`(?:const|let|var)\s+(\w+)\s*=\s*(?:await\s+)?(?:import\(${CHILD_PROCESS_MODULE}\)|require\(${CHILD_PROCESS_MODULE}\))`, 'g'))) namespaces.add(match[1])
  return { functions: [...functions], namespaces: [...namespaces] }
}

/** 从开括号起读取完整调用文本，跳过字符串与注释里的括号。 */
function callText(text: string, openParen: number): string {
  let depth = 0
  let quote: string | undefined
  for (let index = openParen; index < text.length; index += 1) {
    const char = text[index]
    if (quote) {
      if (char === '\\') index += 1
      else if (char === quote) quote = undefined
      continue
    }
    if (char === '/' && text[index + 1] === '/') {
      const end = text.indexOf('\n', index)
      index = end < 0 ? text.length : end
      continue
    }
    if (char === '/' && text[index + 1] === '*') {
      const end = text.indexOf('*/', index + 2)
      index = end < 0 ? text.length : end + 1
      continue
    }
    if (char === "'" || char === '"' || char === '`') { quote = char; continue }
    if (char === '(') depth += 1
    else if (char === ')') {
      depth -= 1
      if (depth === 0) return text.slice(openParen, index + 1)
    }
  }
  return text.slice(openParen)
}

function spawnViolations(file: string, text: string): string[] {
  const { functions, namespaces } = parseBindings(text)
  const patterns: RegExp[] = []
  for (const name of functions) patterns.push(new RegExp(String.raw`(?<![\w$.])${name}\s*\(`, 'g'))
  for (const namespace of namespaces) patterns.push(new RegExp(String.raw`(?<![\w$.])${namespace}\s*\.\s*(?:${SPAWN_FNS.join('|')})\s*\(`, 'g'))
  if (/(?:require|import)\(\s*['"](?:node:)?child_process['"]\s*\)/.test(text)) {
    patterns.push(new RegExp(String.raw`(?:require|import)\(\s*['"](?:node:)?child_process['"]\s*\)\s*\.\s*(?:${SPAWN_FNS.join('|')})\s*\(`, 'g'))
  }
  const violations: string[] = []
  for (const pattern of patterns) {
    for (const match of text.matchAll(pattern)) {
      const start = match.index ?? 0
      const open = text.indexOf('(', start + match[0].length - 1)
      const call = callText(text, open)
      if (/windowsHide\s*:\s*true/.test(call)) continue
      const line = text.slice(0, start).split('\n').length
      violations.push(`${file}:${line} 缺少 windowsHide: true -> ${call.replace(/\s+/g, ' ').slice(0, 180)}`)
    }
  }
  return violations
}

test('every child_process spawn/exec call hides its console window on Windows', () => {
  const violations: string[] = []
  for (const directory of SCAN_ROOTS) {
    for (const file of sourceFiles(path.join(root, directory))) {
      const relative = relativePath(file)
      if (relative === SELF) continue
      const text = readFileSync(file, 'utf8')
      if (!text.includes('child_process')) continue
      violations.push(...spawnViolations(relative, text))
    }
  }
  assert.deepEqual(
    violations,
    [],
    `以下子进程调用缺少 windowsHide: true，会在 Claude Desktop 等宿主里弹出黑色 cmd/node 窗口：\n${violations.join('\n')}`
  )
})

test('WMI process creation asks Windows for a hidden window', () => {
  const violations: string[] = []
  for (const directory of SCAN_ROOTS) {
    for (const file of sourceFiles(path.join(root, directory))) {
      const relative = relativePath(file)
      // 测试里的断言字符串不算启动点，只检查真正的运行时代码。
      if (relative === SELF || relative.startsWith('scripts/test/') || /\.test\./.test(relative)) continue
      const text = readFileSync(file, 'utf8')
      if (!/Win32_Process\b/.test(text) || !/MethodName\s+Create/.test(text)) continue
      if (/Win32_ProcessStartup/.test(text) && /ShowWindow\s*=\s*\[?(?:uint16\]?\s*)?0/.test(text)) continue
      violations.push(relative)
    }
  }
  assert.deepEqual(
    violations,
    [],
    `Win32_Process.Create 必须通过 Win32_ProcessStartup.ShowWindow = 0 隐藏新进程的控制台窗口：${violations.join(', ')}`
  )
})
