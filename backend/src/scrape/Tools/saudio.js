import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { randomBytes } from 'node:crypto'
import { execFile } from 'node:child_process'
import * as zapo from 'zapo-js'

// ─── Config ───────────────────────────────────────────────────────────────────
const MAX_SECONDS = 25
const MAX_BYTES   = 20 * 1024 * 1024
// env FFMPEG_PATH → ffmpeg-static (dependency bot) → ffmpeg sistem
const FFMPEG = process.env.FFMPEG_PATH
  || await import('ffmpeg-static').then(m => m.default || m).catch(() => null)
  || 'ffmpeg'

// Gambar cover kalau input audio/voice note saja
const COVER_IMAGE = './src/lib/menu-media/audiosticker'

// ─── Filter ffmpeg ────────────────────────────────────────────────────────────
const FILTER_PAD  = 'scale=512:512:force_original_aspect_ratio=decrease,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=0x00000000,format=rgba'
const FILTER_CROP = 'crop=min(iw\\,ih):min(iw\\,ih),scale=512:512,format=rgba'

// ─── Helpers ──────────────────────────────────────────────────────────────────
const tmpFile = ext => path.join(os.tmpdir(), `saudio-${randomBytes(6).toString('hex')}${ext}`)
const rm = (...files) => files.flat().forEach(f => { try { fs.unlinkSync(f) } catch {} })

function run(cmd, args, timeoutMs = 90000) {
  return new Promise((res, rej) => {
    execFile(cmd, args, { timeout: timeoutMs, maxBuffer: 50 * 1024 * 1024 }, (err, _, stderr) => {
      if (err) { err.stderr = stderr; return rej(err) }
      res()
    })
  })
}

function parseFlags(args = []) {
  const f = { crop: false, static: false }
  for (const a of args) {
    const v = a.toLowerCase().replace(/^--/, '')
    if (v === 'crop')   f.crop   = true
    if (v === 'static') f.static = true
  }
  return f
}

async function probe(file) {
  let text = ''
  try { await run(FFMPEG, ['-hide_banner', '-i', file], 10000) } catch (e) { text = String(e.stderr || '') }
  const dur = /Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(text)
  return {
    hasAudio: /Stream #\d+:\d+.*Audio:/.test(text),
    hasVideo: /Stream #\d+:\d+.*Video:/.test(text),
    duration:  dur ? (Number(dur[1]) * 3600 + Number(dur[2]) * 60 + Number(dur[3])) : 0
  }
}

async function toWebp(input, output, { isVideo, crop, fps = 15, q = 50 } = {}) {
  const filter = crop ? FILTER_CROP : FILTER_PAD
  const args   = ['-y', '-i', input]
  if (isVideo) {
    args.push('-t', String(MAX_SECONDS), '-vf', `fps=${fps},${filter}`, '-loop', '0')
    args.push('-c:v', 'libwebp', '-lossless', '0', '-compression_level', '3', '-q:v', String(q), '-an', output)
  } else {
    args.push('-frames:v', '1', '-vf', filter)
    args.push('-c:v', 'libwebp', '-lossless', '0', '-compression_level', '6', '-q:v', String(q), '-an', output)
  }
  await run(FFMPEG, args)
}

async function extractAudio(input, output) {
  const base = ['-y', '-i', input, '-map', '0:a:0', '-vn',
    '-t', String(MAX_SECONDS), '-c:a', 'libopus', '-b:a', '48k', '-ar', '48000', '-ac', '1', output]
  try {
    await run(FFMPEG, base, 60000)
  } catch {
    const pcm = `${output}.pcm`
    await run(FFMPEG, ['-y', '-i', input, '-map', '0:a:0', '-vn',
      '-t', String(MAX_SECONDS), '-c:a', 'pcm_s16le', '-ar', '48000', '-ac', '1', pcm], 60000)
    await run(FFMPEG, ['-y', '-f', 's16le', '-ar', '48000', '-ac', '1', '-i', pcm,
      '-c:a', 'libopus', '-b:a', '48k', output], 30000)
    rm(pcm)
  }
  const size = fs.statSync(output).size
  if (size < 100) throw new Error('Audio tidak berhasil diekstrak. Pastikan video punya suara.')
  const info = await probe(output)
  return info.duration || MAX_SECONDS
}

// ─── Proto patch (sama persis seperti audiosticker.js bawaan bot) ─────────────
function getProto() {
  return zapo.Proto ?? zapo.proto ?? zapo.default?.Proto ?? zapo.default?.proto ?? null
}

function patchProto() {
  const P = getProto()
  if (!P?.Message) throw new Error('Namespace Proto tidak ditemukan di zapo-js')
  if (P.__audioStickerPatched) return

  const M       = P.Message
  const Sticker = M.StickerMessage ?? P.StickerMessage
  const Audio   = M.AudioMessage   ?? P.AudioMessage
  const Future  = M.FutureProofMessage ?? P.FutureProofMessage

  if (!Sticker?.encode || !Audio?.encode || !Future?.encode || !M.encode)
    throw new Error('Class proto tidak punya encode()')

  const rules = [
    [M,       'audioStickerMessage', 1074, Future],
    [Sticker, 'audioMessage',         210, Audio]
  ]

  for (const [type, field, tag, schema] of rules) {
    const original = type.encode
    type.encode = (message, writer) =>
      message?.[field]
        ? schema.encode(message[field], original(message, writer).uint32(tag).fork()).ldelim()
        : original(message, writer)
  }

  P.__audioStickerPatched = true
}

// ─── Upload stiker (sama persis seperti audiosticker.js bawaan bot) ───────────
function normalizeUpload(up) {
  return {
    url:          up.url ?? up.URL,
    directPath:   up.directPath,
    mediaKey:     up.mediaKey,
    fileSha256:   up.fileSha256    ?? up.fileSHA256,
    fileEncSha256: up.fileEncSha256 ?? up.fileEncSHA256,
    fileLength:   up.fileLength
  }
}

async function uploadMedia(client, buffer, type, mimetype) {
  const upload = client?.message?.upload
  if (typeof upload !== 'function') throw new Error('client.message.upload tidak tersedia')

  const attempts = [
    [`(bytes,{type:${type},mimetype})`, () => upload.call(client.message, buffer, { type, mimetype })],
    [`({type:${type},media,mimetype})`, () => upload.call(client.message, { type, media: buffer, mimetype })],
    [`({type:${type},media})`,          () => upload.call(client.message, { type, media: buffer })]
  ]

  const errors = []
  for (const [label, attempt] of attempts) {
    try {
      const result = await attempt()
      if (result) {
        console.log('[saudio] upload OK lewat', label)
        return normalizeUpload(result)
      }
    } catch (err) {
      errors.push(`${label}: ${err?.message ?? err}`)
    }
  }
  throw new Error(`Upload ${type} gagal.\n` + errors.join('\n').slice(0, 1200))
}

// ─── Download media (sama persis seperti audiosticker.js bawaan bot) ──────────
function unwrap(message) {
  let current = message
  for (let i = 0; i < 5 && current; i++) {
    const next =
      current.ephemeralMessage?.message ??
      current.viewOnceMessage?.message ??
      current.viewOnceMessageV2?.message ??
      current.documentWithCaptionMessage?.message
    if (!next) break
    current = next
  }
  return current
}

async function downloadMediaZapo(client, event, msgObj, type) {
  const api    = client?.message
  const shapes = [
    { key: event.key, message: { [type]: msgObj } },
    { [type]: msgObj }
  ]
  const errs = []

  for (const input of shapes) {
    for (const name of ['downloadBytes', 'download', 'downloadMedia']) {
      if (typeof api?.[name] !== 'function') continue
      try {
        const out = await api[name](input, { maxBytes: MAX_BYTES })
        const buf = Buffer.isBuffer(out) ? out : out ? Buffer.from(out) : null
        if (buf?.length) return buf
      } catch (err) {
        errs.push(`${name}: ${err?.message ?? err}`)
      }
    }
  }
  throw new Error(errs.slice(-2).join(' | ') || 'Fungsi download media zapo-js tidak ditemukan')
}

// ─── Deteksi media source ─────────────────────────────────────────────────────
function getMediaSource(event) {
  const m = unwrap(event?.message)

  const contextInfo =
    m?.extendedTextMessage?.contextInfo ??
    m?.videoMessage?.contextInfo ??
    m?.audioMessage?.contextInfo ??
    null

  const quoted = unwrap(contextInfo?.quotedMessage)

  // Prioritaskan quoted
  for (const holder of [quoted, m]) {
    if (!holder) continue
    if (holder.videoMessage) return { type: 'videoMessage', msgObj: holder.videoMessage, isVoice: false }
    if (holder.audioMessage) return { type: 'audioMessage', msgObj: holder.audioMessage, isVoice: true }
  }

  return null
}

// ─── Ambil cover image untuk voice note ──────────────────────────────────────
function getCoverBuffer() {
  // Pakai salah satu webp dari folder audiosticker kalau ada
  if (fs.existsSync(COVER_IMAGE)) {
    const files = fs.readdirSync(COVER_IMAGE).filter(f => f.endsWith('.webp'))
    if (files.length) return fs.readFileSync(path.join(COVER_IMAGE, files[0]))
  }
  // Fallback: cover.jpg atau cover.webp di root assets
  for (const p of ['./assets/cover.webp', './assets/cover.jpg', './database/imgs/rfig.webp']) {
    if (fs.existsSync(p)) return fs.readFileSync(p)
  }
  return null
}

// ─── Main ─────────────────────────────────────────────────────────────────────
export default {
  command: ['saudio', 'stikeraudio', 'videosticker', 'vs'],

  async run({ client, event, jid, args }) {
    const reply = text => client.message.send(jid, text, { quote: event })

    const source = getMediaSource(event)

    if (!source) {
      return reply(
        '*Cara pakai .saudio*\n\n' +
        '• Kirim / balas *video* → `.saudio` (animasi + suara)\n' +
        '• Kirim / balas *video* → `.saudio --static` (diam + suara)\n' +
        '• Kirim / balas *video* → `.saudio --crop` (kotak + suara)\n' +
        '• Balas *voice note*    → `.saudio` (stiker beraudio)\n\n' +
        `_Maks durasi: ${MAX_SECONDS} detik, maks ukuran: 20 MB_`
      )
    }

    const flags   = parseFlags(args)
    const isVideo = source.type === 'videoMessage'
    const files   = []
    const tmp     = ext => { const f = tmpFile(ext); files.push(f); return f }

    try {
      // ── Download ────────────────────────────────────────────────────────────
      const buf = await downloadMediaZapo(client, event, source.msgObj, source.type)
      if (!buf || buf.length === 0) return reply('❌ Gagal mengunduh media.')
      if (buf.length > MAX_BYTES)   return reply('❌ File terlalu besar (maks 20 MB).')

      const input = tmp(isVideo ? '.mp4' : '.bin')
      fs.writeFileSync(input, buf)

      // ── Probe ────────────────────────────────────────────────────────────────
      const info = await probe(input)
      if (!info.hasAudio) {
        return reply(isVideo
          ? '❌ Video ini tidak punya suara.\nUntuk stiker biasa pakai *.sticker*.'
          : '❌ File audio tidak terbaca.')
      }

      // ── WebP ─────────────────────────────────────────────────────────────────
      const webpFile = tmp('.webp')

      if (isVideo) {
        await toWebp(input, webpFile, { isVideo: !flags.static, crop: flags.crop, fps: 15, q: 50 })
        if (fs.statSync(webpFile).size > 900_000) {
          await toWebp(input, webpFile, { isVideo: !flags.static, crop: flags.crop, fps: 10, q: 30 })
        }
        if (fs.statSync(webpFile).size > 900_000) {
          await toWebp(input, webpFile, { isVideo: !flags.static, crop: flags.crop, fps: 8, q: 15 })
        }
      } else {
        // Voice note → pakai cover image
        const coverBuf = getCoverBuffer()
        if (!coverBuf) return reply('❌ Tidak ada gambar cover. Simpan dulu lewat .setas nama (balas gambar).')
        fs.writeFileSync(webpFile, coverBuf)
        // Pastikan sudah 512x512 webp
        const coverTmp = tmp('.source.webp')
        fs.writeFileSync(coverTmp, coverBuf)
        await toWebp(coverTmp, webpFile, { isVideo: false, crop: flags.crop, q: 60 })
      }

      // ── Audio ────────────────────────────────────────────────────────────────
      let audioMsg

      if (source.isVoice) {
        // Voice note → pakai proto langsung tanpa re-upload
        audioMsg = { ...source.msgObj, ptt: true }
        if (!audioMsg.seconds || audioMsg.seconds < 1) {
          audioMsg.seconds = Math.max(1, Math.round(info.duration || MAX_SECONDS))
        }
      } else {
        // Video → ekstrak audio dulu
        const oggFile = tmp('.ogg')
        const realSec = await extractAudio(input, oggFile)
        const sec = Math.max(1, Math.round(realSec))
        const upA = await uploadMedia(client, fs.readFileSync(oggFile), 'audio', 'audio/ogg; codecs=opus')
        audioMsg = {
          url:           upA.url,
          directPath:    upA.directPath,
          mediaKey:      upA.mediaKey,
          fileSha256:    upA.fileSha256,
          fileEncSha256: upA.fileEncSha256,
          fileLength:    upA.fileLength,
          mimetype:      'audio/ogg; codecs=opus',
          seconds:       sec,
          ptt:           true
        }
      }

      // ── Patch proto & upload stiker ──────────────────────────────────────────
      patchProto()
      const up = await uploadMedia(client, fs.readFileSync(webpFile), 'sticker', 'image/webp')

      const sticker = {
        url:           up.url,
        directPath:    up.directPath,
        mediaKey:      up.mediaKey,
        fileSha256:    up.fileSha256,
        fileEncSha256: up.fileEncSha256,
        fileLength:    up.fileLength,
        mimetype:      'image/webp',
        width:         512,
        height:        512,
        isAnimated:    isVideo && !flags.static,
        audioMessage:  { ...audioMsg, ptt: true }
      }

      // ── Kirim ────────────────────────────────────────────────────────────────
      await client.message.send(jid, {
        stickerMessage:      sticker,
        audioStickerMessage: { message: { stickerMessage: sticker } },
        messageContextInfo:  { messageSecret: randomBytes(32) }
      })

    } catch (err) {
      console.error('[saudio]', err)
      return reply(`❌ Gagal: ${err.message}`)
    } finally {
      rm(files)
    }
  }
}