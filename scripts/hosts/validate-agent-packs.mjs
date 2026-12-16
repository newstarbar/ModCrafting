#!/usr/bin/env node
/** Structural validation for staged Agent Packs. No host login is performed. */
import { lstatSync, readFileSync, readdirSync } from 'node:fs'
import { createHash } from 'node:crypto'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { inside } from '../../packages/modcrafting-cli/lib/paths.mjs'
import { SKILL_NAMES } from '../../packages/modcrafting-cli/lib/hosts.mjs'
import { COMMAND_TEMPLATES } from '../../packages/modcrafting-cli/lib/host-commands.mjs'
import { PACKS } from './pack-registry.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex')
const PERSONAL_PATH = /(?:^|[^A-Za-z])[A-Za-z]:[\\/]|\/(?:home|Users)\/[^/\\]+\/|\/root\/|\\\\[^\\/\s]+\\[^\\/\s]+/
const ALLOWED_TOKENS = ['${extensionPath}', '${powerPath}', '${CODEBUDDY_PLUGIN_ROOT}', '<absolute path to a writable data directory>']
const TEXT = /\.(json|md|toml|yaml|yml|txt)$/
const stripTokens = (text, tokens) => tokens.reduce((value, token) => value.split(token).join(''), text)

function regularFile(file) {
  try {
    return lstatSync(file).isFile()
  } catch {
    return false
  }
}

/** List ordinary files; junctions/symlinks and special files are reported, never followed. */
function walk(directory, packId, problems, prefix = '') {
  const files = []
  for (const name of readdirSync(directory)) {
    const file = path.join(directory, name), relative = `${prefix}${name}`
    const stat = lstatSync(file)
    if (stat.isSymbolicLink()) problems.push(`${packId}: ${relative}: junction/symlink is not allowed`)
    else if (stat.isDirectory()) files.push(...walk(file, packId, problems, `${relative}/`))
    else if (stat.isFile()) files.push(relative)
    else problems.push(`${packId}: ${relative}: not an ordinary file`)
  }
  return files.sort()
}

/** Pack manifest keys must be plain relative POSIX paths inside the pack. */
function manifestKeyProblem(target, key) {
  if (key === 'pack.json') return 'must not list pack.json itself'
  if (path.isAbsolute(key) || path.win32.isAbsolute(key)) return 'absolute path'
  if (key.includes('\\')) return 'backslash'
  if (key.split('/').some((segment) => !segment || segment === '.' || segment === '..')) return 'empty or dot segment'
  if (!inside(target, path.resolve(target, key))) return 'escapes the pack directory'
  return undefined
}

/** A known command template file, in the extension its pack declares. */
function isCommandFile(pack, relative) {
  if (!pack.commands) return false
  const extension = pack.commands.format === 'toml' ? 'toml' : 'md'
  return COMMAND_TEMPLATES.some((template) => relative === `${pack.commands.directory}/${template.name}.${extension}`)
}

/** A pack may override the placeholder; the format default matches host-commands.mjs. */
function expectedPlaceholder(pack) {
  return pack.commands.argsPlaceholder ?? (pack.commands.format === 'toml' ? '{{args}}' : '$ARGUMENTS')
}

function scanText(pack, target, relative, problems) {
  if (!TEXT.test(relative)) return
  const text = readFileSync(path.join(target, relative), 'utf8')
  let remaining = text
  if (isCommandFile(pack, relative)) {
    const expected = expectedPlaceholder(pack)
    // A custom phrase is not a placeholder at all, so both known tokens are wrong.
    const rejected = expected === '{{args}}'
      ? ['$ARGUMENTS']
      : expected === '$ARGUMENTS' ? ['{{args}}'] : ['$ARGUMENTS', '{{args}}']
    for (const token of rejected) {
      if (!text.includes(token)) continue
      const label = pack.commands.format === 'toml' ? 'TOML command' : 'command'
      problems.push(`${pack.id}: ${relative}: ${label} still contains ${token}`)
    }
    // Only the expected placeholder is exempt from the unresolved-token scan.
    remaining = stripTokens(text, [expected])
  }
  if (remaining.includes('{{')) problems.push(`${pack.id}: ${relative}: unresolved template token`)
  // URLs may legitimately contain /Users/ or /home/; only local paths are personal.
  const local = text.replace(/https?:\/\/[^\s)"']+/g, '')
  if (!PERSONAL_PATH.test(local)) return
  if (PERSONAL_PATH.test(stripTokens(local, ALLOWED_TOKENS))) problems.push(`${pack.id}: ${relative}: contains a personal absolute path`)
}

function checkJson(packId, target, name, problems) {
  const file = path.join(target, name)
  if (!regularFile(file)) return
  try {
    JSON.parse(readFileSync(file, 'utf8'))
  } catch (error) {
    problems.push(`${packId}: ${name} 不是有效 JSON：${error.message}`)
  }
}

export function validateAgentPacks(directory) {
  const problems = []
  let skipPacks = false
  let inputStat
  try {
    inputStat = lstatSync(directory)
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
  }
  if (inputStat?.isSymbolicLink()) {
    problems.push(`root: ${directory}: junction/symlink is not allowed`)
    skipPacks = true
  } else if (inputStat && !inputStat.isDirectory()) {
    problems.push(`root: ${directory}: not a directory`)
    skipPacks = true
  }
  if (!skipPacks) for (const pack of PACKS) {
    const target = path.join(directory, pack.id)
    let targetStat
    try {
      targetStat = lstatSync(target)
    } catch (error) {
      if (error.code !== 'ENOENT') throw error
    }
    if (!targetStat) {
      problems.push(`${pack.id}: missing directory`)
      continue
    }
    if (targetStat.isSymbolicLink()) {
      problems.push(`${pack.id}: junction/symlink is not allowed`)
      continue
    }
    if (!targetStat.isDirectory()) {
      problems.push(`${pack.id}: not a directory`)
      continue
    }
    for (const relative of pack.required) if (!regularFile(path.join(target, relative))) problems.push(`${pack.id}: missing ${relative}`)
    for (const name of ['gemini-extension.json', 'qwen-extension.json', 'mcp.json', 'mcp-snippet.json', 'settings-snippet.json', 'config-snippet.json']) checkJson(pack.id, target, name, problems)
    const manifestFile = path.join(target, 'pack.json')
    if (!regularFile(manifestFile)) {
      problems.push(`${pack.id}: missing pack.json`)
      continue
    }
    let manifest
    try {
      manifest = JSON.parse(readFileSync(manifestFile, 'utf8'))
    } catch (error) {
      problems.push(`${pack.id}: pack.json 不是有效 JSON：${error.message}`)
      continue
    }
    if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest) || manifest.host !== pack.host
      || !manifest.version || !manifest.install || !manifest.files
      || typeof manifest.files !== 'object' || Array.isArray(manifest.files)) {
      problems.push(`${pack.id}: invalid pack.json`)
      continue
    }
    const listed = Object.keys(manifest.files)
    for (const key of listed) {
      const reason = manifestKeyProblem(target, key)
      if (reason) problems.push(`${pack.id}: unsafe pack.json key ${JSON.stringify(key)} (${reason})`)
    }
    const actualAll = walk(target, pack.id, problems)
    const actual = actualAll.filter((relative) => relative !== 'pack.json').sort()
    const registered = [...listed].sort()
    for (const relative of actual) if (!registered.includes(relative)) problems.push(`${pack.id}: unregistered file ${relative}`)
    for (const relative of registered) if (!actual.includes(relative)) problems.push(`${pack.id}: missing hashed file ${relative}`)
    if (JSON.stringify(actual) !== JSON.stringify(registered)) problems.push(`${pack.id}: pack.json files do not cover the staged files exactly`)
    for (const [relative, expected] of Object.entries(manifest.files)) {
      if (manifestKeyProblem(target, relative)) continue
      const file = path.join(target, relative)
      if (!regularFile(file)) continue
      if (sha256(readFileSync(file)) !== expected) problems.push(`${pack.id}: hash mismatch ${relative}`)
    }
    const runtime = [
      'dist/mcp-server.js',
      'LICENSE',
      'THIRD_PARTY_NOTICES.txt',
      'assets/modcrafting.png',
      ...SKILL_NAMES.map((name) => `skills/${name}/SKILL.md`)
    ]
    if (pack.commands) {
      for (const template of COMMAND_TEMPLATES) {
        runtime.push(`${pack.commands.directory}/${template.name}.${pack.commands.format === 'toml' ? 'toml' : 'md'}`)
      }
    }
    if (pack.kind === 'starter' && pack.rules) runtime.push(pack.rules)
    for (const relative of runtime) {
      if (!regularFile(path.join(target, relative))) problems.push(`${pack.id}: missing ${relative}`)
      else if (!listed.includes(relative)) problems.push(`${pack.id}: ${relative} is not registered in pack.json`)
    }
    for (const relative of actualAll) scanText(pack, target, relative, problems)
  }
  if (problems.length) throw new Error(`Agent Packs validation failed:\n- ${problems.join('\n- ')}`)
  return true
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const directory = process.argv[2] ? path.resolve(process.argv[2]) : path.join(root, 'temp/agent-packs')
  validateAgentPacks(directory)
  console.log(`Agent Packs validation passed: ${directory}`)
}
