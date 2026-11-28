
/*
  Made By Seikagenou
  Telegram : t.me/seikagenou
  Mohon Untuk Tidak Menghapus, Mengedit, dll Watermark Di Dalam Kode Ini
*/

import { randomInt } from 'node:crypto'
import * as am from '../scrape/alightmotion.js'
import { env } from '../config/env.js'

const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]+\.[^\s@]{2,}$/

const errRes = (res, status, code, message, extra = {}) =>
  res.status(status).json({ error: { code, message, ...extra } })

// Cooldown per email: endpoint /send memicu email dari Alight Motion ke alamat yang diminta,
// jadi dibatasi agar tidak bisa dipakai membanjiri satu inbox.
const sentAt = new Map()
export const _resetCooldown = () => sentAt.clear()

function cooldownLeftMs(email, now = Date.now()) {
  for (const [k, t] of sentAt) if (now - t > env.alight.sendCooldownMs) sentAt.delete(k)
  const last = sentAt.get(email)
  return last ? Math.max(0, env.alight.sendCooldownMs - (now - last)) : 0
}

// Order ID untuk setiap permintaan Alight Motion yang berhasil: SAKURA-PREM-{angka acak 8 digit}.
export const newOrderId = () => `SAKURA-PREM-${randomInt(10_000_000, 100_000_000)}`

const readEmail = (src) => String(src?.email || '').trim().toLowerCase()
const emailOk = (email) => email && email.length <= 254 && EMAIL_RE.test(email)

/* ================= POST /api/v1/alight-motion/send ================= */
export async function send(req, res) {
  const email = readEmail(req.body)
  if (!emailOk(email)) return errRes(res, 400, 'INVALID_EMAIL', 'Format email tidak valid.')

  const wait = cooldownLeftMs(email)
  if (wait > 0) {
    const s = Math.ceil(wait / 1000)
    res.set('Retry-After', String(s))
    return errRes(res, 429, 'COOLDOWN', `Link untuk email ini baru saja diminta. Coba lagi dalam ${s} detik.`, { retryAfterSeconds: s })
  }
  sentAt.set(email, Date.now())

  const result = await am.link(email)
  if (!result.ok) {
    sentAt.delete(email) // gagal: jangan hukum pengguna dengan cooldown
    return errRes(res, result.status || 502, result.code || 'UPSTREAM_ERROR', result.why || 'Gagal mengirim link verifikasi.')
  }
  return res.json({
    success: true,
    orderId: newOrderId(),
    message: 'Link verifikasi telah diminta. Periksa email kamu (cek juga folder spam).',
    email,
  })
}

/* ================= POST /api/v1/alight-motion/verify ================= */
export async function verify(req, res) {
  const email = readEmail(req.body)
  // Verifikasi memakai LINK lengkap dari email. Scraper mengekstrak oobCode sendiri.
  const link = String(req.body?.link || '').trim()

  if (!emailOk(email)) return errRes(res, 400, 'INVALID_EMAIL', 'Format email tidak valid.')
  if (!link) return errRes(res, 400, 'INVALID_LINK', 'Parameter "link" wajib diisi.')
  if (link.length > 4096) return errRes(res, 400, 'INVALID_LINK', 'Link terlalu panjang.')

  let parsedLink
  try { parsedLink = new URL(link) } catch {
    return errRes(res, 400, 'INVALID_LINK', 'Link verifikasi bukan URL yang valid.')
  }
  if (!['http:', 'https:'].includes(parsedLink.protocol)) {
    return errRes(res, 400, 'INVALID_LINK', 'Protokol link tidak valid.')
  }

  const result = await am.auth(email, link)
  if (!result.ok) {
    return errRes(res, result.status || 400, result.code || 'VERIFY_FAILED', result.why || 'Verifikasi gagal. Periksa link dan email.')
  }
  return res.json({
    success: true,
    orderId: newOrderId(),
    verified: true,
    email: result.email,
    uid: result.uid,
    idToken: result.id,
    refreshToken: result.ref,
    isNewUser: result.baru,
  })
}
