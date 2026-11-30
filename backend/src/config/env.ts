import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Muat .env dari cwd, folder backend, lalu root repo (tidak menimpa variabel yang sudah ada).
const here = path.dirname(fileURLToPath(import.meta.url));
dotenv.config();
dotenv.config({ path: path.resolve(here, '../../.env') });
dotenv.config({ path: path.resolve(here, '../../../.env') });

// Bersihkan nilai env: spasi/CRLF di ujung dan tanda kutip yang ikut tersalin (mis. GOOGLE_CLIENT_ID="abc" di dashboard hosting).
const clean = (v: unknown): string => String(v ?? '').trim().replace(/^(['"])(.*)\1$/, '$2').trim();
// Ambil nilai env pertama yang terisi dari beberapa nama alias.
const pick = (...names: string[]): string => { for (const n of names) { const v = clean(process.env[n]); if (v) return v; } return ''; };
// Nilai contoh dari tutorial/.env.example tidak dihitung sebagai terisi.
const PLACEHOLDER = /^(your[-_ ]|xxx|changeme|isi[-_ ]|<|todo)/i;
const real = (v: string): string => (v && !PLACEHOLDER.test(v) ? v : '');

const num = (v: unknown, d: number): number => (Number.isFinite(Number(v)) && v !== undefined && v !== '' ? Number(v) : d);
const list = (v: string | undefined): string[] => (v || '').split(',').map((s) => s.trim()).filter(Boolean);
const bool = (v: string | undefined, d = false): boolean => (v === undefined || v === '' ? d : ['1', 'true', 'yes', 'on'].includes(String(v).toLowerCase()));
const origin = (v: string | undefined, d: string): string => String(v || d).trim().replace(/\/+$/, '');

const port = num(process.env.PORT, 4000);
// Satu domain produksi. Di Vercel, pakai URL deployment bila PUBLIC_API_URL tidak diisi.
// VERCEL_URL = hostname per-deployment (berubah tiap deploy), jadi redirect URI Google tidak akan cocok. Utamakan domain produksi.
const vercelHost = clean(process.env.VERCEL_PROJECT_PRODUCTION_URL) || clean(process.env.VERCEL_URL);
const SITE_URL = vercelHost ? `https://${vercelHost.replace(/^https?:\/\//, '')}` : 'https://seikaone.my.id';
const production = (process.env.NODE_ENV || 'development') === 'production';
// Dev: API diakses lewat proxy Vite (/api di :5173), jadi redirect URI Google = http://localhost:5173/api/auth/google/callback.
const publicApiUrl = origin(clean(process.env.PUBLIC_API_URL), production ? SITE_URL : 'http://localhost:5173');
const frontendUrl = origin(clean(process.env.FRONTEND_URL), production ? SITE_URL : 'http://localhost:5173');

// TRUST_PROXY: "true", angka (jumlah hop), atau kosong (default 1 hop, cocok di belakang nginx/cloudflared).
const trustProxyRaw = process.env.TRUST_PROXY;
const trustProxy: boolean | number = trustProxyRaw === undefined || trustProxyRaw === '' ? 1 : trustProxyRaw === 'true' ? true : trustProxyRaw === 'false' ? false : num(trustProxyRaw, 1);

export const env = {
  nodeEnv: process.env.NODE_ENV || 'development',
  port,
  siteUrl: SITE_URL,
  publicApiUrl,
  frontendUrl,
  corsOrigins: list(process.env.CORS_ORIGINS || frontendUrl),
  trustProxy,
  // Kunci tanda tangan token sesi. Wajib di Vercel: /tmp berbeda per instance, jadi secret acak di db.json tidak stabil.
  sessionSecret: clean(process.env.SESSION_SECRET),
  // true bila origin hanya bisa dijangkau lewat Cloudflare (Tunnel): pakai CF-Connecting-IP sebagai IP klien.
  behindCloudflare: bool(process.env.BEHIND_CLOUDFLARE, false),
  rateLimitWindowMs: num(process.env.RATE_LIMIT_WINDOW_MS, 60_000),
  rateLimitMax: num(process.env.RATE_LIMIT_MAX, 120),
  requestTimeoutMs: num(process.env.REQUEST_TIMEOUT_MS, 30_000),
  // Penyimpanan data (user, API key, log). "memory" = tidak menulis file (dipakai untuk tes).
  // Vercel filesystem read-only; /tmp writable tapi per-instance dan tidak persisten.
  dataDir: process.env.DATA_DIR || (process.env.VERCEL ? '/tmp/seikaone-data' : path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../data')),
  // Email admin. Admin hanya diberikan bila email terverifikasi Google. Admin: kuota request tanpa batas.
  adminEmails: list(process.env.ADMIN_EMAILS || 'seikageen@gmail.com').map((e) => e.toLowerCase()),
  // Limit harian user biasa (request per hari per akun).
  freeDailyLimit: num(process.env.FREE_DAILY_LIMIT, 200),
  // Awal hari kuota dalam menit dari UTC. 420 = WIB (UTC+7), jadi kuota reset 00:00 WIB.
  dayResetOffsetMinutes: num(process.env.DAY_RESET_OFFSET_MINUTES, 420),
  // Kontak untuk pembelian paket (WhatsApp/Telegram/email). Kosong = tombol beli tidak ditampilkan.
  buyContactUrl: process.env.BUY_CONTACT_URL || '',
  // Email keluar lewat SMTP langsung dari backend (tanpa API pihak ketiga). Isi SMTP_HOST, SMTP_USER, SMTP_PASS dari penyedia email/hosting kamu.
  smtp: {
    host: clean(process.env.SMTP_HOST),
    port: num(process.env.SMTP_PORT, 465),
    // true = TLS langsung (port 465). false = STARTTLS (port 587). Kosong: otomatis true bila port 465.
    secure: bool(process.env.SMTP_SECURE, num(process.env.SMTP_PORT, 465) === 465),
    user: clean(process.env.SMTP_USER),
    pass: clean(process.env.SMTP_PASS),
    // Alamat pengirim "noreply" yang tampil di inbox user.
    from: clean(process.env.SMTP_FROM) || 'Seika One <noreply@seikaone.my.id>',
    timeoutMs: num(process.env.SMTP_TIMEOUT_MS, 15_000),
  },
  // Tujuan notifikasi feedback baru ke email pengelola (opsional; feedback selalu masuk dashboard admin).
  feedbackEmail: clean(process.env.FEEDBACK_EMAIL) || list(process.env.ADMIN_EMAILS || 'seikageen@gmail.com')[0] || '',
  // Pendaftaran akun wajib verifikasi kode OTP yang dikirim backend ke email user (matikan hanya untuk tes: REGISTER_OTP=off).
  otp: {
    required: bool(process.env.REGISTER_OTP, true),
    ttlMinutes: num(process.env.OTP_TTL_MINUTES, 10),
    resendCooldownSec: num(process.env.OTP_RESEND_COOLDOWN_SEC, 60),
    maxAttempts: num(process.env.OTP_MAX_ATTEMPTS, 5),
  },
  // Google OAuth 2.0 (authorization code + PKCE). Kosong = tombol Google dinonaktifkan.
  google: {
    // Alias nama variabel yang sering dipakai tutorial: GOOGLE_OAUTH_CLIENT_ID / GOOGLE_ID, dst.
    clientId: real(pick('GOOGLE_CLIENT_ID', 'GOOGLE_OAUTH_CLIENT_ID', 'GOOGLE_ID', 'AUTH_GOOGLE_ID')),
    clientSecret: real(pick('GOOGLE_CLIENT_SECRET', 'GOOGLE_OAUTH_CLIENT_SECRET', 'GOOGLE_SECRET', 'AUTH_GOOGLE_SECRET')),
    // GOOGLE_CALLBACK_URL diterima sebagai alias (nama yang sering dipakai tutorial Google).
    redirectUri: pick('GOOGLE_REDIRECT_URI', 'GOOGLE_CALLBACK_URL', 'GOOGLE_OAUTH_REDIRECT_URI') || `${publicApiUrl}/api/auth/google/callback`,
  },
  // Payment gateway pembelian paket. Kosong PAY_API_KEY = checkout otomatis nonaktif (tombol beli jatuh ke BUY_CONTACT_URL).
  pay: {
    baseUrl: origin(process.env.PAY_BASE_URL, 'https://pay.piantech.cc.cd'),
    apiKey: process.env.PAY_API_KEY || '',
    // Rahasia di URL webhook (?token=...) supaya hanya gateway yang bisa memicu pengecekan. Kosong = dibuat dari secret sesi.
    webhookSecret: process.env.PAY_WEBHOOK_SECRET || '',
    timeoutMs: num(process.env.PAY_TIMEOUT_MS, 15_000),
    // Batas memakai ulang tagihan yang sama saat user klik beli lagi. Kedaluwarsa invoice sebenarnya ditentukan gateway.
    orderTtlMinutes: num(process.env.PAY_ORDER_TTL_MINUTES, 30),
  },
  // Database di repo GitHub privat (Contents API). Aktif bila GITHUB_DB_TOKEN diisi (fine-grained token, izin Contents: read & write
  // khusus repo database). Tanpa token: file lokal (DATA_DIR) seperti sebelumnya, TIDAK persisten di Vercel.
  githubDb: {
    token: clean(process.env.GITHUB_DB_TOKEN),
    repo: (process.env.GITHUB_DB_REPO || 'seikaexe/seikaone-database').trim().replace(/^https?:\/\/github\.com\//, '').replace(/\.git$/, '').replace(/^\/+|\/+$/g, ''),
    branch: process.env.GITHUB_DB_BRANCH || '', // kosong = branch default repo
    dir: (process.env.GITHUB_DB_DIR ?? 'data').replace(/^\/+|\/+$/g, ''),
    apiUrl: process.env.GITHUB_API_URL || 'https://api.github.com',
    // Selama jeda ini request tidak mengecek GitHub lagi (cek berikutnya murah: 304 tidak dihitung rate limit).
    syncTtlMs: num(process.env.DB_SYNC_TTL_MS, 4_000),
    // Pemakaian (counter, log) hanya ditulis ke GitHub paling sering sekali per jeda ini; perubahan penting (akun, key, paket) langsung.
    softFlushMs: num(process.env.DB_SOFT_FLUSH_MS, 20_000),
  },
  cookieSecure: publicApiUrl.startsWith('https://'),
};

// Cookie state OAuth bersifat per-host: /start dan /callback harus di host yang sama, kalau tidak callback
// selalu gagal dengan GOOGLE_STATE_INVALID. Beri peringatan jelas saat boot, bukan teka-teki di produksi.
if (env.google.clientId && env.google.clientSecret) {
  try {
    const apiHost = new URL(publicApiUrl).host;
    const cbHost = new URL(env.google.redirectUri).host;
    if (apiHost !== cbHost) {
      console.warn(`[google] PERINGATAN: redirect URI (${cbHost}) beda host dengan PUBLIC_API_URL (${apiHost}); cookie state tidak akan terkirim ke callback, samakan keduanya`);
    }
  } catch {
    console.warn('[google] PERINGATAN: GOOGLE_REDIRECT_URI / PUBLIC_API_URL bukan URL yang valid');
  }
  if (!env.google.clientId.endsWith('.apps.googleusercontent.com')) {
    console.warn('[google] PERINGATAN: GOOGLE_CLIENT_ID tidak berakhiran .apps.googleusercontent.com; salin ulang dari Google Cloud Console');
  }
  // Cookie state OAuth ditandatangani dengan secret sesi; tanpa SESSION_SECRET stabil, tiap instance serverless punya secret berbeda.
  if (production && !env.sessionSecret && !env.githubDb.token) {
    console.warn('[google] PERINGATAN: SESSION_SECRET kosong, di Vercel/serverless login Google bisa gagal acak (GOOGLE_STATE_INVALID), isi SESSION_SECRET');
  }
} else if (env.google.clientId || env.google.clientSecret) {
  console.warn(`[google] PERINGATAN: ${env.google.clientId ? 'GOOGLE_CLIENT_SECRET' : 'GOOGLE_CLIENT_ID'} kosong/masih nilai contoh; login Google nonaktif`);
}
