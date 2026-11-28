/*
  Made By Seikagenou
  Telegram : t.me/seikagenou
  Mohon Untuk Tidak Menghapus, Mengedit, dll Watermark Di Dalam Kode Ini
*/
// Alur login email-link Alight Motion (Firebase Identity Toolkit).
// Memakai fetch bawaan Node (tanpa axios) dan selalu punya timeout.
import { env } from '../config/env.js'

const cfg = {
  key: env.alight.apiKey || 'AIzaSyDtG1AU22ErnQD60AzBAcaknySiz9_CEq0',
  idt: 'https://www.googleapis.com/identitytoolkit/v3/relyingparty',
}

const h1 = {
  'content-type': 'application/json',
  'x-android-package': 'com.alightcreative.motion',
  'x-android-cert': 'ECA6BF91B8715A6F810ED0BBFC65B6CD578F52A8',
  'user-agent': 'dalvik/2.1.0 (linux; u; android 15; 23127pn0cc build/bp1a.250505.005)',
}

// Pesan ramah untuk kode error Firebase. `status` = status HTTP yang dipakai API kita.
const FIREBASE_ERRORS = {
  TOO_MANY_ATTEMPTS_TRY_LATER: { status: 429, code: 'UPSTREAM_RATE_LIMIT', why: 'Terlalu banyak percobaan ke Alight Motion. Tunggu beberapa menit lalu coba lagi.' },
  INVALID_OOB_CODE: { status: 400, code: 'VERIFY_FAILED', why: 'Link verifikasi tidak valid atau sudah dipakai. Minta link baru lewat /send.' },
  EXPIRED_OOB_CODE: { status: 400, code: 'VERIFY_FAILED', why: 'Link verifikasi sudah kedaluwarsa. Minta link baru lewat /send.' },
  INVALID_EMAIL: { status: 400, code: 'INVALID_EMAIL', why: 'Email ditolak oleh Alight Motion.' },
  EMAIL_NOT_FOUND: { status: 400, code: 'VERIFY_FAILED', why: 'Email tidak ditemukan.' },
  USER_DISABLED: { status: 403, code: 'ACCOUNT_DISABLED', why: 'Akun ini dinonaktifkan oleh Alight Motion.' },
}

class UpstreamError extends Error {
  constructor(info, fbMessage) {
    super(info.why)
    this.status = info.status
    this.code = info.code
    this.firebase = fbMessage
  }
}

async function post(path, body) {
  let res
  try {
    res = await fetch(`${cfg.idt}/${path}?key=${cfg.key}`, {
      method: 'POST',
      headers: h1,
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(env.alight.timeoutMs),
    })
  } catch (e) {
    const timeout = e?.name === 'TimeoutError' || e?.name === 'AbortError'
    throw new UpstreamError(
      { status: timeout ? 504 : 502, code: timeout ? 'UPSTREAM_TIMEOUT' : 'UPSTREAM_ERROR', why: timeout ? 'Alight Motion tidak merespons tepat waktu.' : 'Tidak dapat terhubung ke layanan Alight Motion.' },
      null,
    )
  }
  const text = await res.text()
  let data = null
  try { data = text ? JSON.parse(text) : null } catch { /* bukan JSON */ }
  if (!res.ok) {
    const fb = String(data?.error?.message || '').split(/\s|:/)[0]
    const info = FIREBASE_ERRORS[fb] || { status: 502, code: 'UPSTREAM_ERROR', why: 'Alight Motion menolak permintaan.' }
    throw new UpstreamError(info, fb || `HTTP_${res.status}`)
  }
  return data
}

const fail = (e) => ({ ok: false, status: e.status || 502, code: e.code || 'UPSTREAM_ERROR', why: e.message, firebase: e.firebase })

/* ================= SEND ================= */
export async function link(email) {
  const c1 = { identifier: email, continueUri: 'http://localhost' }
  const c2 = {
    requestType: 6,
    email,
    androidInstallApp: true,
    canHandleCodeInApp: true,
    continueUrl: 'https://alightcreative.com?ui_sid=0366624874&ui_sd=0',
    iosBundleId: 'com.alightcreative.motion',
    androidPackageName: 'com.alightcreative.motion',
    androidMinimumVersion: '585',
    clientType: 'CLIENT_TYPE_ANDROID',
  }
  try {
    await post('createAuthUri', c1)
    const r = await post('getOobConfirmationCode', c2)
    return { ok: true, r }
  } catch (e) {
    return fail(e)
  }
}

/* ================= CODE PARSER ================= */
// Mengambil oobCode dari link email: link langsung, link bersarang (?link= / ?q= / ?url=,
// sampai 3 tingkat, termasuk yang ter-encode ganda), atau kode mentah.
export function code(raw) {
  if (!raw || typeof raw !== 'string') return null
  const clean = (c) => (c ? String(c).replace(/[^a-zA-Z0-9_-]/g, '') || null : null)
  let s = raw.trim().replace(/&amp;/g, '&')

  for (let depth = 0; depth < 4; depth++) {
    try { s = decodeURIComponent(s) } catch { /* biarkan apa adanya */ }
    let u = null
    try { u = new URL(s) } catch { /* bukan URL */ }
    if (!u) break
    const direct = u.searchParams.get('oobCode')
    if (direct) return clean(direct)
    const nested = u.searchParams.get('link') || u.searchParams.get('q') || u.searchParams.get('url')
    if (!nested) break
    s = nested
  }
  const m = s.match(/oobCode=([a-zA-Z0-9_-]+)/i)
  if (m) return m[1]
  const t = raw.trim()
  if (/^[a-zA-Z0-9_-]{10,}$/.test(t) && !t.includes('://')) return t
  return null
}

/* ================= VERIFY ================= */
export async function auth(email, raw) {
  const c = code(raw)
  if (!c) return { ok: false, status: 400, code: 'INVALID_LINK', why: 'Kode verifikasi (oobCode) tidak ditemukan di link.' }
  try {
    const a = await post('emailLinkSignin', { email, oobCode: c, clientType: 'CLIENT_TYPE_ANDROID' })
    let u = null
    try {
      const b = await post('getAccountInfo', { idToken: a.idToken })
      u = b?.users?.[0] || null
    } catch { /* info akun opsional */ }
    return {
      ok: true,
      email,
      id: a.idToken,
      ref: a.refreshToken,
      uid: a.localId,
      baru: !!a.isNewUser,
      user: u,
    }
  } catch (e) {
    return fail(e)
  }
}

export default { link, code, auth }
