#!/usr/bin/env node
/** Structural validation for staged Agent Packs. No host login is performed. */
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { createHash } from 'node:crypto'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { PACKS } from './pack-registry.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex')
const PERSONAL_PATH = /(?:^|[^A-Za-z])[A-Za-z]:[\\/]|\/home\/[^/]+\//
const ALLOWED_TOKENS = ['${extensionPath}', '${powerPath}', '${CODEBUDDY_PLUGIN_ROOT}', '<absolute path to a writable data directory>']
// `{{args}}` is the runtime argument placeholder of TOML host commands; every other token must be rendered.
const RUNTIME_TOKENS = ['{{args}}']
const TEXT = /\.(json|md|toml|yaml|yml|txt)$/
const stripTokens = (text, tokens) => tokens.reduce((value, token) => value.split(token).join(''), text)

function walk(directory, prefix = '') {
  const files = []
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const file = path.join(directory, entry.name), relative = `${prefix}${entry.name}`
    if (entry.isDirectory()) files.push(...walk(file, `${relative}/`))
    else if (entry.isFile()) files.push(relative)
  }
  return files.sort()
}

function scanText(target, relative, problems) {
  if (!TEXT.test(relative)) return
  const text = readFileSync(path.join(target, relative), 'utf8')
  if (stripTokens(text, RUNTIME_TOKENS).includes('{{')) problems.push(`${relative}: unresolved template token`)
  if (!PERSONAL_PATH.test(text)) return
  if (PERSONAL_PATH.test(stripTokens(text, ALLOWED_TOKENS))) problems.push(`${relative}: contains a personal absolute path`)
}

export function validateAgentPacks(directory) {
  const problems = []
  for (const pack of PACKS) {
    const target = path.join(directory, pack.id)
    if (!existsSync(target)) {
      problems.push(`${pack.id}: missing directory`)
      continue
    }
    for (const relative of pack.required) if (!existsSync(path.join(target, relative))) problems.push(`${pack.id}: missing ${relative}`)
    const manifestFile = path.join(target, 'pack.json')
    if (!existsSync(manifestFile)) {
      problems.push(`${pack.id}: missing pack.json`)
      continue
    }
    const manifest = JSON.parse(readFileSync(manifestFile, 'utf8'))
    if (manifest.host !== pack.host || !manifest.version || !manifest.install || !manifest.files) problems.push(`${pack.id}: invalid pack.json`)
    for (const [relative, expected] of Object.entries(manifest.files)) {
      const file = path.join(target, relative)
      if (!existsSync(file)) problems.push(`${pack.id}: missing hashed file ${relative}`)
      else if (sha256(readFileSync(file)) !== expected) problems.push(`${pack.id}: hash mismatch ${relative}`)
    }
    for (const relative of walk(target)) scanText(target, relative, problems)
  }
  if (problems.length) throw new Error(`Agent Packs validation failed:\n- ${problems.join('\n- ')}`)
  return true
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const directory = process.argv[2] ? path.resolve(process.argv[2]) : path.join(root, 'temp/agent-packs')
  validateAgentPacks(directory)
  console.log(`Agent Packs validation passed: ${directory}`)
}
