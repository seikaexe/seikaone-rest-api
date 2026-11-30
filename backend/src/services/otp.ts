import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { getDb } from './store.ts';
import { env } from '../config/env.ts';
import { AppError } from './errors.ts';
import { mailConfigured, otpMail, sendMail } from './mailer.ts';

// OTP pendaftaran TANPA penyimpanan: kode = HMAC(secret, email|exp|nonce) dipotong 6 digit. Server hanya memberi klien
// token bertanda tangan (exp.nonce.sig); kode tidak pernah disimpan, jadi aman di serverless/multi-instance dan tidak
// menambah commit ke database. Kode hanya bisa dipakai sekali karena pendaftaran berhasil membuat email itu terpakai.
const secret = () => env.sessionSecret || getDb().meta.secret;
const mac = (label: string, email: string, exp: number, nonce: string) => createHmac('sha256', secret()).update(`${label}|${email}|${exp}|${nonce}`).digest();
const codeOf = (email: string, exp: number, nonce: string) => String(mac('code', email, exp, nonce).readUInt32BE(0) % 1_000_000).padStart(6, '0');
const sigOf = (email: string, exp: number, nonce: string) => mac('token', email, exp, nonce).toString('base64url');

const safeEq = (a: string, b: string) => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && timingSafeEqual(x, y); };

// Batas percobaan salah per email dan jeda kirim ulang (di memori; per instance, pelengkap rate limit IP).
const fails = new Map<string, { n: number; until: number }>();
const lastSent = new Map<string, number>();
const prune = () => {
  const now = Date.now();
  if (fails.size > 5000) for (const [k, v] of fails) if (v.until < now) fails.delete(k);
  if (lastSent.size > 5000) for (const [k, t] of lastSent) if (now - t > 3_600_000) lastSent.delete(k);
};

export const otpRequired = () => env.otp.required;

export async function sendRegisterOtp(email: string): Promise<{ token: string; expiresInSec: number; resendInSec: number }> {
  const now = Date.now();
  const wait = Math.ceil((env.otp.resendCooldownSec * 1000 - (now - (lastSent.get(email) ?? 0))) / 1000);
  if (wait > 0) throw new AppError(429, 'OTP_COOLDOWN', `Tunggu ${wait} detik sebelum meminta kode lagi`);
  const ttl = env.otp.ttlMinutes * 60_000;
  const exp = now + ttl;
  const nonce = randomBytes(9).toString('base64url');
  const code = codeOf(email, exp, nonce);
  if (!mailConfigured()) {
    // Lokal tanpa SMTP: tampilkan kode di log server agar alur tetap bisa dicoba. Produksi wajib mengisi SMTP_HOST, SMTP_USER, SMTP_PASS.
    if (env.nodeEnv === 'production') throw new AppError(503, 'MAIL_NOT_CONFIGURED', 'Pengiriman email belum diaktifkan oleh pemilik situs');
    console.warn(`[otp] SMTP belum diisi, kode untuk ${email}: ${code}`);
  } else {
    await sendMail({ to: email, ...otpMail(code, env.otp.ttlMinutes) });
  }
  lastSent.set(email, now);
  prune();
  return { token: `${exp}.${nonce}.${sigOf(email, exp, nonce)}`, expiresInSec: Math.round(ttl / 1000), resendInSec: env.otp.resendCooldownSec };
}

export function verifyRegisterOtp(email: string, token: unknown, code: unknown): void {
  const bad = (msg: string, status = 400, c = 'OTP_INVALID') => new AppError(status, c, msg);
  const f = fails.get(email);
  if (f && f.until > Date.now() && f.n >= env.otp.maxAttempts) throw bad('Terlalu banyak kode salah, minta kode baru beberapa menit lagi', 429, 'OTP_LOCKED');
  const [expRaw, nonce, sig] = String(token ?? '').split('.');
  const exp = Number(expRaw);
  if (!expRaw || !nonce || !sig || !Number.isFinite(exp) || !safeEq(sig, sigOf(email, exp, nonce))) throw bad('Kode verifikasi tidak valid, minta kode baru');
  if (exp <= Date.now()) throw bad('Kode sudah kedaluwarsa, minta kode baru', 400, 'OTP_EXPIRED');
  if (!/^\d{6}$/.test(String(code ?? '')) || !safeEq(String(code), codeOf(email, exp, nonce))) {
    const cur = fails.get(email);
    fails.set(email, { n: (cur && cur.until > Date.now() ? cur.n : 0) + 1, until: Date.now() + env.otp.ttlMinutes * 60_000 });
    throw bad('Kode salah, periksa lagi email kamu');
  }
  fails.delete(email);
}
