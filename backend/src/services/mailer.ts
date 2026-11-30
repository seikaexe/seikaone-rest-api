import nodemailer from 'nodemailer';
import type { Transporter } from 'nodemailer';
import { env } from '../config/env.ts';
import { AppError } from './errors.ts';

// Email dikirim langsung oleh backend lewat SMTP (nodemailer), tanpa API pihak ketiga.
// Isi SMTP_HOST, SMTP_USER, SMTP_PASS (dan SMTP_FROM bila perlu) di environment. Tanpa itu pengiriman dianggap belum dikonfigurasi.

export interface Mail { to: string; subject: string; html: string; text: string; from?: string; replyTo?: string }

let transport: Pick<Transporter, 'sendMail'> | null = null;
export const mailConfigured = () => Boolean(transport) || Boolean(env.smtp.host && env.smtp.user && env.smtp.pass);
// Dipakai tes agar tidak membuka koneksi SMTP sungguhan.
export const setMailTransport = (t: Pick<Transporter, 'sendMail'> | null) => { transport = t; };

const getTransport = () => transport ??= nodemailer.createTransport({
  host: env.smtp.host,
  port: env.smtp.port,
  secure: env.smtp.secure,
  auth: { user: env.smtp.user, pass: env.smtp.pass },
  connectionTimeout: env.smtp.timeoutMs,
  greetingTimeout: env.smtp.timeoutMs,
  socketTimeout: env.smtp.timeoutMs,
});

export async function sendMail({ to, subject, html, text, from, replyTo }: Mail): Promise<void> {
  if (!transport && !mailConfigured()) throw new AppError(503, 'MAIL_NOT_CONFIGURED', 'Pengiriman email belum diaktifkan oleh pemilik situs');
  try {
    await getTransport().sendMail({
      from: from || env.smtp.from,
      to,
      subject,
      html,
      text,
      ...(replyTo ? { replyTo } : {}),
      headers: { 'X-Auto-Response-Suppress': 'All', 'Auto-Submitted': 'auto-generated' },
    });
  } catch (err) {
    const e = err as { code?: string; responseCode?: number; message?: string };
    console.error(`[mail] SMTP gagal (${e.code ?? e.responseCode ?? 'ERR'}): ${String(e.message ?? err).slice(0, 300)}`);
    // Penerima ditolak server tujuan (alamat tidak ada / tidak valid): salah alamat dari sisi user.
    if (e.code === 'EENVELOPE' || (e.responseCode !== undefined && [501, 550, 551, 553].includes(e.responseCode))) {
      throw new AppError(400, 'MAIL_RECIPIENT_REJECTED', 'Alamat email tidak bisa menerima pesan, periksa penulisannya lalu coba lagi');
    }
    // Login SMTP salah, server SMTP mati, atau timeout: masalah di sisi server, bukan salah user.
    throw new AppError(503, 'MAIL_UNAVAILABLE', 'Email kode belum bisa dikirim saat ini, coba lagi beberapa saat lagi');
  }
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);

// ---- Tema email: hitam + emas, huruf serif, tabel inline agar tampil sama di Gmail/Outlook/Apple Mail ----
const GOLD = '#d4af37';
const GOLD_SOFT = '#f0d98a';
const INK = '#0b0908';
const PANEL = '#15110e';
const LINE = '#2c241b';
const TEXT = '#f4ede1';
const MUTED = '#a59886';
const SERIF = "Georgia,'Times New Roman',Times,serif";
const SANS = "'Helvetica Neue',Helvetica,Arial,sans-serif";

interface LuxuryOpts { preheader: string; eyebrow: string; title: string; intro: string; body: string; note: string }

function luxuryShell({ preheader, eyebrow, title, intro, body, note }: LuxuryOpts): string {
  const diamond = `<table role="presentation" align="center" cellpadding="0" cellspacing="0" style="margin:22px auto"><tr>
<td style="width:54px;height:1px;background:linear-gradient(90deg,transparent,${GOLD});font-size:0;line-height:0">&nbsp;</td>
<td style="padding:0 10px;color:${GOLD};font:12px/12px ${SANS}">&#9670;</td>
<td style="width:54px;height:1px;background:linear-gradient(270deg,transparent,${GOLD});font-size:0;line-height:0">&nbsp;</td></tr></table>`;
  return `<!doctype html><html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="dark light"><title>${esc(title)}</title></head>
<body style="margin:0;padding:0;background:${INK};-webkit-text-size-adjust:100%">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent">${esc(preheader)}&#8199;&#847;&#8199;&#847;&#8199;&#847;&#8199;&#847;&#8199;&#847;</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${INK};background-image:radial-gradient(circle at 50% 0,#2a2013 0,${INK} 62%)"><tr><td align="center" style="padding:36px 14px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px">
<tr><td align="center" style="padding:0 0 22px">
<div style="font:700 11px/1 ${SANS};letter-spacing:.42em;color:${GOLD};text-transform:uppercase">Seika One</div>
</td></tr>
<tr><td style="background:${PANEL};border:1px solid ${LINE};border-radius:20px;overflow:hidden;box-shadow:0 18px 50px rgba(0,0,0,.55)">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">
<tr><td style="height:4px;background:linear-gradient(90deg,#8a6a1a,${GOLD},${GOLD_SOFT},${GOLD},#8a6a1a);font-size:0;line-height:0">&nbsp;</td></tr>
<tr><td align="center" style="padding:40px 32px 10px">
<div style="font:600 11px/1 ${SANS};letter-spacing:.3em;color:${MUTED};text-transform:uppercase">${esc(eyebrow)}</div>
<h1 style="margin:16px 0 0;font:400 28px/1.25 ${SERIF};color:${TEXT};letter-spacing:.01em">${esc(title)}</h1>
${diamond}
<p style="margin:0;font:400 14px/1.75 ${SANS};color:${MUTED}">${esc(intro)}</p>
</td></tr>
<tr><td align="center" style="padding:14px 28px 6px">${body}</td></tr>
<tr><td align="center" style="padding:20px 32px 38px">
<p style="margin:0;font:400 12.5px/1.8 ${SANS};color:${MUTED}">${note}</p>
</td></tr>
</table>
</td></tr>
<tr><td align="center" style="padding:24px 12px 0">
<p style="margin:0 0 6px;font:400 11px/1.7 ${SANS};color:#7d715f">Email otomatis dari alamat <span style="color:${GOLD_SOFT}">noreply</span>, mohon tidak membalas pesan ini.</p>
<p style="margin:0;font:400 11px/1.7 ${SANS};color:#5f564a">&copy; ${new Date().getFullYear()} Seika One &middot; seikaone.my.id</p>
</td></tr>
</table></td></tr></table></body></html>`;
}

// Email kode verifikasi pendaftaran.
export function otpMail(code: string, minutes: number): Pick<Mail, 'subject' | 'html' | 'text'> {
  const digits = code.split('').map((d) => `<td style="padding:0 4px"><div style="width:44px;height:58px;line-height:58px;text-align:center;border-radius:12px;background:linear-gradient(180deg,#221a10,#120e0a);border:1px solid ${GOLD};box-shadow:0 0 0 3px rgba(212,175,55,.10);font:700 26px/58px ${SERIF};color:${GOLD_SOFT}">${esc(d)}</div></td>`).join('');
  const body = `<table role="presentation" align="center" cellpadding="0" cellspacing="0" style="margin:6px auto 4px"><tr>${digits}</tr></table>
<p style="margin:16px 0 0;font:600 11px/1 ${SANS};letter-spacing:.22em;color:${GOLD};text-transform:uppercase">Berlaku ${minutes} menit</p>`;
  return {
    subject: `${code} adalah kode verifikasi Seika One kamu`,
    text: `Seika One\n\nKode verifikasi kamu: ${code}\nBerlaku ${minutes} menit. Masukkan kode ini di halaman pendaftaran.\n\nJangan bagikan kode ini ke siapa pun, termasuk yang mengaku dari Seika One.\nAbaikan email ini bila kamu tidak merasa mendaftar.\n\nEmail otomatis (noreply), mohon tidak membalas.`,
    html: luxuryShell({
      preheader: `Kode verifikasi kamu ${code}, berlaku ${minutes} menit`,
      eyebrow: 'Verifikasi Email',
      title: 'Selamat datang di Seika One',
      intro: 'Masukkan kode berikut di halaman pendaftaran untuk menyelesaikan pembuatan akunmu.',
      body,
      note: 'Demi keamananmu, jangan bagikan kode ini kepada siapa pun.<br>Abaikan email ini bila kamu tidak merasa mendaftar.',
    }),
  };
}

// Notifikasi untuk pengelola saat ada feedback baru.
export function feedbackMail(f: { name: string; email: string; message: string; rating: number | null; at: string }): Pick<Mail, 'subject' | 'html' | 'text'> {
  const stars = f.rating ? `${'&#9733;'.repeat(f.rating)}<span style="color:#4a3f2e">${'&#9733;'.repeat(5 - f.rating)}</span>` : '<span style="color:#7d715f">Tanpa rating</span>';
  const body = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="text-align:left"><tr><td style="padding:18px 20px;background:#0f0c09;border:1px solid ${LINE};border-left:3px solid ${GOLD};border-radius:12px">
<div style="font:600 11px/1 ${SANS};letter-spacing:.16em;color:${MUTED};text-transform:uppercase">${esc(f.name)} &middot; ${esc(f.email)}</div>
<div style="margin:10px 0 12px;font:400 16px/1 ${SANS};letter-spacing:3px;color:${GOLD}">${stars}</div>
<div style="font:400 14px/1.8 ${SERIF};color:${TEXT};white-space:pre-wrap">${esc(f.message)}</div></td></tr></table>`;
  return {
    subject: `[Seika One] Feedback baru dari ${f.name}`,
    text: `Feedback baru\nDari: ${f.name} <${f.email}>\nRating: ${f.rating ?? '-'}\nWaktu: ${f.at}\n\n${f.message}`,
    html: luxuryShell({
      preheader: f.message.slice(0, 90),
      eyebrow: 'Kotak Masuk Admin',
      title: 'Feedback baru masuk',
      intro: 'Seorang pengguna baru saja mengirim masukan lewat halaman Feedback.',
      body,
      note: `Diterima ${esc(new Date(f.at).toLocaleString('id-ID', { dateStyle: 'long', timeStyle: 'short', timeZone: 'Asia/Jakarta' }))} WIB<br>Kelola semua feedback di Dashboard Admin &rsaquo; Feedback.`,
    }),
  };
}
