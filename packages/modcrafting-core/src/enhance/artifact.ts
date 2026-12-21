/**
 * Read-only view of a third-party artifact (jar, zip or folder).
 *
 * Checks need entry names and a few text files. Nothing here extracts archives
 * to disk or executes their contents. Zip reading goes through the existing
 * jar-reader; folders are walked with symlinks skipped for the same reason:
 * an enhancement must not follow a link out of the bytes the author named.
 */

import { createHash } from 'node:crypto'
import { closeSync, copyFileSync, existsSync, lstatSync, mkdirSync, openSync, readFileSync, readdirSync, readSync, statSync, writeFileSync } from 'node:fs'
import { inflateRawSync } from 'node:zlib'
import path from 'node:path'
import {
  readZipDirectory,
  readZipEntryBytes,
  type ZipEntryMeta
} from '../api-intel/jar-reader.ts'

function fail(code: string, message: string): never {
  throw Object.assign(new Error(message), { code })
}

export interface ArtifactEntry {
  /** Forward-slash path inside the artifact. */
  name: string
  size: number
  read(maxBytes?: number): Buffer | undefined
}

export interface Artifact {
  path: string
  type: 'file' | 'directory'
  name: string
  sha256: string
  entries: ArtifactEntry[]
  entry(name: string): ArtifactEntry | undefined
  readText(name: string, maxBytes?: number): string | undefined
}

const DEFAULT_MAX_BYTES = 4 * 1024 * 1024
const MAX_WALK_FILES = 20_000

function sha256File(file: string): string {
  return createHash('sha256').update(readFileSync(file)).digest('hex')
}

function walk(root: string): Array<{ relative: string; absolute: string; size: number }> {
  const files: Array<{ relative: string; absolute: string; size: number }> = []
  const visit = (directory: string, prefix: string): void => {
    const names = readdirSync(directory, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
    for (const item of names) {
      const absolute = path.join(directory, item.name)
      const relative = prefix ? `${prefix}/${item.name}` : item.name
      if (item.isSymbolicLink()) continue
      if (item.isDirectory()) {
        visit(absolute, relative)
      } else if (item.isFile()) {
        if (files.length >= MAX_WALK_FILES) fail('ENHANCE_ARTIFACT_TOO_LARGE', `目录里的文件超过 ${MAX_WALK_FILES} 个：${root}`)
        files.push({ relative, absolute, size: statSync(absolute).size })
      }
    }
  }
  visit(root, '')
  return files
}

function directoryHash(files: ReadonlyArray<{ relative: string; absolute: string }>): string {
  const hash = createHash('sha256')
  hash.update('tree-v1\n')
  for (const file of [...files].sort((a, b) => (a.relative < b.relative ? -1 : a.relative > b.relative ? 1 : 0))) {
    hash.update(file.relative)
    hash.update('\0')
    hash.update(sha256File(file.absolute))
    hash.update('\n')
  }
  return hash.digest('hex')
}

function looksLikeZip(file: string): boolean {
  try {
    const fd = openSync(file, 'r')
    try {
      const head = Buffer.alloc(4)
      if (readSync(fd, head, 0, 4, 0) < 2) return false
      return head[0] === 0x50 && head[1] === 0x4b
    } finally {
      closeSync(fd)
    }
  } catch {
    return false
  }
}

export function readArtifact(inputPath: string): Artifact {
  const absolute = path.resolve(inputPath)
  if (!existsSync(absolute)) fail('ENHANCE_ARTIFACT_MISSING', `找不到产物：${absolute}`)
  const stats = lstatSync(absolute)
  if (stats.isSymbolicLink()) fail('ENHANCE_ARTIFACT_UNSAFE', `产物路径是符号链接，拒绝读取：${absolute}`)

  if (stats.isDirectory()) {
    const files = walk(absolute)
    const entries: ArtifactEntry[] = files.map((file) => ({
      name: file.relative,
      size: file.size,
      read: (maxBytes = DEFAULT_MAX_BYTES) => {
        if (file.size > maxBytes) return undefined
        try { return readFileSync(file.absolute) } catch { return undefined }
      }
    }))
    const byName = new Map(entries.map((entry) => [entry.name, entry]))
    return {
      path: absolute,
      type: 'directory',
      name: path.basename(absolute),
      sha256: directoryHash(files),
      entries,
      entry: (name) => byName.get(name),
      readText(name, maxBytes) {
        return byName.get(name)?.read(maxBytes)?.toString('utf8')
      }
    }
  }

  if (!stats.isFile()) fail('ENHANCE_ARTIFACT_UNSAFE', `产物既不是文件也不是目录：${absolute}`)

  const sha256 = sha256File(absolute)
  if (!looksLikeZip(absolute)) {
    const entries: ArtifactEntry[] = [{
      name: path.basename(absolute),
      size: stats.size,
      read: (maxBytes = DEFAULT_MAX_BYTES) => stats.size > maxBytes ? undefined : readFileSync(absolute)
    }]
    return {
      path: absolute,
      type: 'file',
      name: path.basename(absolute),
      sha256,
      entries,
      entry: (name) => entries.find((entry) => entry.name === name),
      readText(name, maxBytes) {
        const entry = entries.find((candidate) => candidate.name === name)
        return entry?.read(maxBytes)?.toString('utf8')
      }
    }
  }

  const directory = readZipDirectory(absolute)
  const byName = new Map<string, ZipEntryMeta>()
  for (const item of directory) {
    if (item.name.endsWith('/')) continue
    byName.set(item.name, item)
  }
  const entries: ArtifactEntry[] = [...byName.values()].map((meta) => ({
    name: meta.name,
    size: meta.uncompressedSize,
    read: (maxBytes = DEFAULT_MAX_BYTES) => {
      if (meta.uncompressedSize > maxBytes) return undefined
      try { return readZipEntryBytes(absolute, meta, maxBytes) } catch { return undefined }
    }
  }))
  return {
    path: absolute,
    type: 'file',
    name: path.basename(absolute),
    sha256,
    entries,
    entry: (name) => {
      const meta = byName.get(name)
      if (!meta) return undefined
      return {
        name: meta.name,
        size: meta.uncompressedSize,
        read: (maxBytes = DEFAULT_MAX_BYTES) => meta.uncompressedSize > maxBytes ? undefined : readZipEntryBytes(absolute, meta, maxBytes)
      }
    },
    readText(name, maxBytes) {
      const meta = byName.get(name)
      if (!meta) return undefined
      const bytes = readZipEntryBytes(absolute, meta, maxBytes)
      return bytes?.toString('utf8')
    }
  }
}

export function hashArtifact(inputPath: string): string {
  return readArtifact(inputPath).sha256
}

/** Copy a file or folder without following links. The destination is replaced only by the caller's staging flow. */
export function copyArtifact(source: string, destination: string): void {
  const absolute = path.resolve(source)
  const stats = lstatSync(absolute)
  if (stats.isSymbolicLink()) fail('ENHANCE_ARTIFACT_UNSAFE', `产物路径是符号链接，拒绝复制：${absolute}`)
  mkdirSync(path.dirname(destination), { recursive: true })
  if (stats.isDirectory()) {
    mkdirSync(destination, { recursive: true })
    for (const file of walk(absolute)) {
      const target = path.join(destination, ...file.relative.split('/'))
      mkdirSync(path.dirname(target), { recursive: true })
      copyFileSync(file.absolute, target)
    }
    return
  }
  if (!stats.isFile()) fail('ENHANCE_ARTIFACT_UNSAFE', `无法复制该类型的产物：${absolute}`)
  copyFileSync(absolute, destination)
}

export function writeFileEnsured(file: string, contents: string): void {
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, contents, 'utf8')
}


// ---------------------------------------------------------------------------
// In-memory zip reading for nested jars (Fabric jar-in-jar)
// ---------------------------------------------------------------------------

export interface BufferZipEntry {
  name: string
  localHeaderOffset: number
  compressedSize: number
  uncompressedSize: number
  compressionMethod: number
}

export function readBufferZipDirectory(buffer: Buffer): BufferZipEntry[] {
  if (buffer.length < 22) return []
  let eocd = -1
  for (let i = buffer.length - 22; i >= Math.max(0, buffer.length - 65557); i -= 1) {
    if (buffer.readUInt32LE(i) === 0x06054b50) { eocd = i; break }
  }
  if (eocd < 0) return []
  const count = buffer.readUInt16LE(eocd + 10)
  const size = buffer.readUInt32LE(eocd + 12)
  const offset = buffer.readUInt32LE(eocd + 16)
  if (offset + size > buffer.length || count > 100_000) return []
  const entries: BufferZipEntry[] = []
  let at = offset
  for (let index = 0; index < count && at + 46 <= offset + size; index += 1) {
    if (buffer.readUInt32LE(at) !== 0x02014b50) break
    const compressionMethod = buffer.readUInt16LE(at + 10)
    const compressedSize = buffer.readUInt32LE(at + 20)
    const uncompressedSize = buffer.readUInt32LE(at + 24)
    const nameLength = buffer.readUInt16LE(at + 28)
    const extraLength = buffer.readUInt16LE(at + 30)
    const commentLength = buffer.readUInt16LE(at + 32)
    const localHeaderOffset = buffer.readUInt32LE(at + 42)
    const name = buffer.toString('utf8', at + 46, at + 46 + nameLength)
    if (!name.endsWith('/')) entries.push({ name, localHeaderOffset, compressedSize, uncompressedSize, compressionMethod })
    at += 46 + nameLength + extraLength + commentLength
  }
  return entries
}

export function readBufferZipEntry(buffer: Buffer, entry: BufferZipEntry, maxBytes = 4 * 1024 * 1024): Buffer | undefined {
  if (entry.uncompressedSize > maxBytes) return undefined
  const header = entry.localHeaderOffset
  if (header + 30 > buffer.length || buffer.readUInt32LE(header) !== 0x04034b50) return undefined
  const nameLength = buffer.readUInt16LE(header + 26)
  const extraLength = buffer.readUInt16LE(header + 28)
  const start = header + 30 + nameLength + extraLength
  if (start + entry.compressedSize > buffer.length) return undefined
  const raw = buffer.subarray(start, start + entry.compressedSize)
  try {
    if (entry.compressionMethod === 0) return Buffer.from(raw)
    if (entry.compressionMethod === 8) return inflateRawSync(raw, { maxOutputLength: maxBytes })
  } catch { return undefined }
  return undefined
}
