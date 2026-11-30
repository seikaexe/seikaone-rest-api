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
    throw new AppError(502, 'MAIL_REJECTED', 'Email kode tidak bisa dikirim, pastikan alamat email benar lalu coba lagi');
  }
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);

// Email kode verifikasi: tema krem seperti situs.
export function otpMail(code: string, minutes: number): Pick<Mail, 'subject' | 'html' | 'text'> {
  const digits = code.split('').map((d) => `<span style="display:inline-block;width:38px;line-height:48px;margin:0 3px;border-radius:10px;background:#efe8dc;border:1px solid #e6ddd0;font:800 22px/48px 'Courier New',monospace;color:#16110f;text-align:center">${esc(d)}</span>`).join('');
  return {
    subject: `${code} adalah kode verifikasi Seika One`,
    text: `Kode verifikasi Seika One kamu: ${code}\nBerlaku ${minutes} menit. Jangan bagikan kode ini ke siapa pun.\nAbaikan email ini bila kamu tidak merasa mendaftar.`,
    html: `<!doctype html><html><body style="margin:0;padding:24px 12px;background:#f6f1e9;font-family:Inter,Arial,sans-serif;color:#16110f">
<div style="max-width:420px;margin:0 auto;background:#fffdf9;border:1px solid #e6ddd0;border-radius:16px;padding:28px 24px;text-align:center">
<div style="font-weight:800;font-size:15px;letter-spacing:-.01em">Seika One</div>
<h1 style="margin:18px 0 6px;font-size:18px">Verifikasi email kamu</h1>
<p style="margin:0 0 18px;font-size:13px;color:#7a6f65">Masukkan kode berikut di halaman pendaftaran</p>
<div style="margin:0 0 18px">${digits}</div>
<p style="margin:0;font-size:12px;color:#7a6f65">Kode berlaku ${minutes} menit. Jangan bagikan ke siapa pun.<br>Abaikan email ini bila kamu tidak merasa mendaftar.</p>
</div></body></html>`,
  };
}
