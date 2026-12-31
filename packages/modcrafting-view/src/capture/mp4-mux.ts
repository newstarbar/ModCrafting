/**
 * Minimal MP4 (ISO BMFF) muxer for one H.264 video track encoded frame by frame
 * with WebCodecs VideoEncoder (`avc: { format: 'avc' }`). Produces a fast-start
 * file with ftyp + moov + mdat so browsers can play and seek without a remux.
 */

export type Mp4EncodedFrame = {
  data: Uint8Array
  timestampUs: number
  keyframe: boolean
}

type Part = Uint8Array

function concat(parts: Part[]): Uint8Array {
  let total = 0
  for (const part of parts) total += part.length
  const output = new Uint8Array(total)
  let offset = 0
  for (const part of parts) { output.set(part, offset); offset += part.length }
  return output
}

function u8(...values: number[]): Uint8Array { return Uint8Array.from(values.map((value) => value & 0xff)) }

function u16(value: number): Uint8Array {
  const bytes = new Uint8Array(2)
  new DataView(bytes.buffer).setUint16(0, value & 0xffff, false)
  return bytes
}

function u32(value: number): Uint8Array {
  const bytes = new Uint8Array(4)
  new DataView(bytes.buffer).setUint32(0, value >>> 0, false)
  return bytes
}

function i32(value: number): Uint8Array {
  const bytes = new Uint8Array(4)
  new DataView(bytes.buffer).setInt32(0, value | 0, false)
  return bytes
}

function ascii(text: string): Uint8Array {
  const bytes = new Uint8Array(text.length)
  for (let index = 0; index < text.length; index += 1) bytes[index] = text.charCodeAt(index) & 0xff
  return bytes
}

function zeros(length: number): Uint8Array { return new Uint8Array(length) }

function box(type: string, ...payload: Part[]): Uint8Array {
  const body = concat(payload)
  return concat([u32(body.length + 8), ascii(type), body])
}

function fullBox(type: string, version: number, flags: number, ...payload: Part[]): Uint8Array {
  return box(type, u8(version, (flags >> 16) & 0xff, (flags >> 8) & 0xff, flags & 0xff), ...payload)
}

const IDENTITY_MATRIX = concat([
  u32(0x00010000), u32(0), u32(0),
  u32(0), u32(0x00010000), u32(0),
  u32(0), u32(0), u32(0x40000000)
])

function videoSampleEntry(width: number, height: number, avcC: Uint8Array): Uint8Array {
  const compressor = zeros(32)
  return box('avc1',
    zeros(6), u16(1),
    u16(0), u16(0), zeros(12),
    u16(width), u16(height),
    u32(0x00480000), u32(0x00480000),
    u32(0), u16(1),
    compressor,
    u16(0x0018), u16(0xffff),
    box('avcC', avcC)
  )
}

function buildMoov(options: {
  width: number
  height: number
  fps: number
  sampleCount: number
  sampleSizes: number[]
  keyframes: number[]
  chunkOffsets: number[]
  avcC: Uint8Array
}): Uint8Array {
  const { width, height, fps, sampleCount, sampleSizes, keyframes, chunkOffsets, avcC } = options
  const timescale = Math.max(1, Math.round(fps * 1000))
  const sampleDelta = 1000
  const mediaDuration = sampleCount * sampleDelta
  const movieDuration = Math.round((sampleCount * 1000) / Math.max(1, fps))

  const mvhd = fullBox('mvhd', 0, 0,
    u32(0), u32(0), u32(1000), u32(movieDuration),
    u32(0x00010000), u16(0x0100), zeros(2), zeros(8),
    IDENTITY_MATRIX, zeros(24), u32(2)
  )
  const tkhd = fullBox('tkhd', 0, 0x000003,
    u32(0), u32(0), u32(1), u32(0), u32(movieDuration),
    zeros(8), u16(0), u16(0), u16(0), u16(0),
    IDENTITY_MATRIX, u32(width << 16), u32(height << 16)
  )
  const mdhd = fullBox('mdhd', 0, 0, u32(0), u32(0), u32(timescale), u32(mediaDuration), u16(0x55c4), u16(0))
  const hdlr = fullBox('hdlr', 0, 0, u32(0), ascii('vide'), zeros(12), ascii('VideoHandler'), u8(0))
  const vmhd = fullBox('vmhd', 0, 1, u16(0), u16(0), u16(0), u16(0))
  const url = fullBox('url ', 0, 1)
  const dref = fullBox('dref', 0, 0, u32(1), url)
  const dinf = box('dinf', dref)
  const stsd = fullBox('stsd', 0, 0, u32(1), videoSampleEntry(width, height, avcC))
  const stts = fullBox('stts', 0, 0, u32(1), u32(sampleCount), u32(sampleDelta))
  const stss = keyframes.length > 0
    ? fullBox('stss', 0, 0, u32(keyframes.length), ...keyframes.map((index) => u32(index + 1)))
    : new Uint8Array(0)
  const stsc = fullBox('stsc', 0, 0, u32(1), u32(1), u32(1), u32(1))
  const stsz = fullBox('stsz', 0, 0, u32(0), u32(sampleCount), ...sampleSizes.map((size) => u32(size)))
  const stco = fullBox('stco', 0, 0, u32(chunkOffsets.length), ...chunkOffsets.map((offset) => u32(offset)))
  const stbl = box('stbl', stsd, stts, stss, stsc, stsz, stco)
  const minf = box('minf', vmhd, dinf, stbl)
  const mdia = box('mdia', mdhd, hdlr, minf)
  const trak = box('trak', tkhd, mdia)
  return box('moov', mvhd, trak)
}

/**
 * @param avcC AVCDecoderConfigurationRecord from `VideoEncoder`'s `decoderConfig.description`.
 */
export function muxMp4(frames: Mp4EncodedFrame[], options: {
  width: number
  height: number
  fps: number
  avcC: Uint8Array
}): Uint8Array {
  if (!frames.length) throw Error('没有可封装的视频帧')
  if (!options.avcC || options.avcC.length < 7) throw Error('缺少 H.264 解码配置（avcC）')
  const ordered = [...frames].sort((left, right) => left.timestampUs - right.timestampUs)
  const ftyp = box('ftyp', ascii('isom'), u32(0x200), ascii('isom'), ascii('iso2'), ascii('avc1'), ascii('mp41'))
  const sampleSizes = ordered.map((frame) => frame.data.length)
  const keyframes = ordered.map((frame, index) => frame.keyframe ? index : -1).filter((index) => index >= 0)
  if (!keyframes.includes(0)) keyframes.unshift(0)
  const base = { width: options.width, height: options.height, fps: options.fps, sampleCount: ordered.length, sampleSizes, keyframes, avcC: options.avcC }
  const placeholder = buildMoov({ ...base, chunkOffsets: ordered.map(() => 0) })
  const mdatPayload = concat(ordered.map((frame) => frame.data))
  const mdatHeaderSize = 8
  const mdat = concat([u32(mdatPayload.length + mdatHeaderSize), ascii('mdat'), mdatPayload])
  let cursor = ftyp.length + placeholder.length + mdatHeaderSize
  const chunkOffsets = ordered.map((frame) => { const offset = cursor; cursor += frame.data.length; return offset })
  if (cursor > 0xffffffff) throw Error('视频过大，超出 MP4 32 位偏移限制')
  const moov = buildMoov({ ...base, chunkOffsets })
  if (moov.length !== placeholder.length) throw Error('MP4 头部长度不一致')
  return concat([ftyp, moov, mdat])
}
