import { env } from '../config/env.ts';
import { AppError } from './errors.ts';

// Pengiriman email lewat Resend (https://resend.com). Tanpa RESEND_API_KEY pengiriman dianggap belum dikonfigurasi.
export const mailConfigured = () => Boolean(env.resendApiKey);

export interface Mail { to: string; subject: string; html: string; text: string; from?: string }

export async function sendMail({ to, subject, html, text, from }: Mail): Promise<void> {
  if (!env.resendApiKey) throw new AppError(503, 'MAIL_NOT_CONFIGURED', 'Pengiriman email belum diaktifkan oleh pemilik situs');
  let res: Response;
  try {
    res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.resendApiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: from || env.otp.fromEmail, to: [to], subject, html, text }),
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    throw new AppError(503, 'MAIL_UNAVAILABLE', 'Layanan email tidak bisa dihubungi, coba lagi sebentar');
  }
  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    console.error(`[mail] Resend menolak (${res.status}): ${detail.slice(0, 300)}`);
    // 403 dari Resend biasanya: domain pengirim belum diverifikasi, atau akun uji coba hanya boleh mengirim ke email pemilik akun.
    throw new AppError(502, 'MAIL_REJECTED', 'Email verifikasi gagal dikirim. Periksa konfigurasi pengirim dan pastikan domain email sudah diverifikasi.');
  }
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);

// Email verifikasi premium dengan layout responsif dan fallback teks biasa.
export function otpMail(code: string, minutes: number): Pick<Mail, 'subject' | 'html' | 'text'> {
  const digits = code.split('').map((d) => `<td align="center" style="width:44px;height:56px;border:1px solid #e8dfd2;border-radius:12px;background:#f8f4ed;color:#17130f;font:800 25px/56px 'Courier New',monospace">${esc(d)}</td>`).join('');
  return {
    subject: `${code} · Kode verifikasi Seika One`,
    text: `SEIKA ONE — VERIFIKASI EMAIL\n\nKode verifikasi kamu: ${code}\n\nKode berlaku ${minutes} menit dan hanya dapat digunakan satu kali. Jangan bagikan kode ini kepada siapa pun. Jika kamu tidak merasa membuat akun Seika One, abaikan email ini.\n\nPesan otomatis, mohon jangan membalas email ini.`,
    html: `<!doctype html>
<html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"></head>
<body style="margin:0;padding:36px 14px;background:#f3eee6;font-family:Arial,Helvetica,sans-serif;color:#17130f">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">Satu langkah lagi untuk mengaktifkan akun Seika One kamu.</div>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:540px;margin:0 auto">
<tr><td align="center" style="padding:0 0 18px">
<table role="presentation" cellspacing="0" cellpadding="0"><tr>
<td align="center" width="38" height="38" style="border-radius:12px;background:#17130f;color:#fff;font-size:20px;font-weight:900">S</td>
<td style="padding-left:10px;color:#17130f;font-size:13px;font-weight:800;letter-spacing:2px">SEIKA ONE</td>
</tr></table></td></tr>
<tr><td style="padding:0;background:#fffdfa;border:1px solid #e6ddd0;border-radius:20px;overflow:hidden">
<div style="height:5px;background:linear-gradient(90deg,#9b7745,#e6c58e,#9b7745)"></div>
<div style="padding:36px 30px 30px;text-align:center">
<div style="display:inline-block;padding:7px 11px;border-radius:30px;background:#f7f0e4;color:#8b6b3f;font-size:10px;font-weight:800;letter-spacing:1.4px">ACCOUNT SECURITY</div>
<h1 style="margin:18px 0 9px;font-size:25px;line-height:1.2;letter-spacing:-.7px">Verifikasi email kamu</h1>
<p style="margin:0 auto 25px;max-width:380px;color:#766d63;font-size:14px;line-height:1.7">Masukkan kode berikut pada halaman pendaftaran untuk melanjutkan pembuatan akun Seika One.</p>
<table role="presentation" align="center" cellspacing="5" cellpadding="0" style="margin:0 auto 22px"><tr>${digits}</tr></table>
<div style="margin:0 auto 24px;padding:12px 14px;max-width:330px;border:1px solid #eee4d6;border-radius:12px;background:#fcfaf6;color:#786e63;font-size:12px;line-height:1.6">Kode berlaku <strong style="color:#17130f">${minutes} menit</strong> dan hanya dapat digunakan satu kali.</div>
<p style="margin:0;color:#a09588;font-size:11px;line-height:1.7">Demi keamanan, jangan bagikan kode ini kepada siapa pun.<br>Jika kamu tidak merasa mendaftar, abaikan email ini.</p>
</div>
</td></tr>
<tr><td align="center" style="padding:20px 14px 0;color:#9a9085;font-size:10px;line-height:1.7">Email otomatis dari Seika One · mohon jangan membalas pesan ini.<br>© ${new Date().getFullYear()} Seika One</td></tr>
</table></body></html>`,
  };
}
