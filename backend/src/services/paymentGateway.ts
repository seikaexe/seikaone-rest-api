import { env } from '../config/env.ts';
import { AppError } from './errors.ts';
import type { OrderStatus } from '../types.ts';

// ===========================================================================================
// Adapter payment gateway https://pay.piantech.cc.cd (dokumentasi: invoice QRIS, semua GET, auth = query `apikey`).
//   Buat invoice : GET /api/invoice?apikey&amount[&callback_url]  -> { success, invoice_id, amount, fee, total, qris_image, payment_link, expired_at }
//   Cek status   : GET /api/invoice/status?apikey&invoice_id      -> { status: pending|paid|expired|cancelled, amount, fee, total, ... }
//   Batalkan     : POST /api/invoice/cancel?apikey&invoice_id     -> hanya invoice pending; selain itu HTTP 400
// Pelanggan membayar `total` (= amount + fee). `amount` = harga paket kita, itu yang dicocokkan saat verifikasi.
// Sisa aplikasi (orders.ts, controller) hanya memakai fungsi export di bawah, jadi cukup edit di sini.
// ===========================================================================================

export const gatewayConfigured = () => Boolean(env.pay.apiKey);

// Dipanggil dengan path tanpa query supaya apikey tidak pernah masuk log atau pesan error.
async function call(method: 'GET' | 'POST', path: string, params?: Record<string, unknown>): Promise<Record<string, any>> {
  if (!gatewayConfigured()) throw new AppError(503, 'PAYMENT_NOT_CONFIGURED', 'Pembayaran otomatis belum diaktifkan oleh pemilik situs.');
  const qs = new URLSearchParams({ apikey: env.pay.apiKey });
  for (const [k, v] of Object.entries(params ?? {})) if (v !== undefined && v !== null) qs.set(k, String(v));
  let res: Response;
  try {
    res = await fetch(`${env.pay.baseUrl}${path}?${qs}`, { method, headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(env.pay.timeoutMs) });
  } catch {
    throw new AppError(502, 'PAYMENT_GATEWAY_UNREACHABLE', 'Payment gateway tidak bisa dihubungi. Coba lagi sebentar.');
  }
  const text = await res.text();
  let json: Record<string, any> | null = null;
  try { json = text ? JSON.parse(text) : null; } catch { /* bukan JSON */ }
  if (!res.ok || json?.success === false) {
    console.error(`[pay] ${method} ${path} -> ${res.status}`, text.slice(0, 300));
    throw new AppError(502, 'PAYMENT_GATEWAY_ERROR', 'Payment gateway menolak permintaan. Coba lagi atau hubungi admin.');
  }
  return json ?? {};
}

// Status gateway -> status pesanan kita. Nilai tak dikenal dianggap pending (tidak pernah mengaktifkan paket).
export function normalizeStatus(raw: unknown): OrderStatus {
  switch (String(raw ?? '').toLowerCase()) {
    case 'paid': return 'paid';
    case 'expired': return 'expired';
    case 'cancelled': case 'canceled': return 'cancelled';
    default: return 'pending';
  }
}

// Buat invoice QRIS. Mengembalikan { ref, payUrl, qrisImage, fee, total }.
export async function createPayment({ amount, callbackUrl }: { amount: number; callbackUrl: string }) {
  const json = await call('GET', '/api/invoice', { amount, callback_url: callbackUrl });
  if (!json.invoice_id || !json.payment_link) throw new AppError(502, 'PAYMENT_GATEWAY_ERROR', 'Respons payment gateway tidak berisi link pembayaran.');
  // Nominal yang dikembalikan harus sama dengan yang diminta; kalau beda, jangan teruskan tagihan yang salah ke pelanggan.
  if (Number(json.amount) !== amount) {
    console.error(`[pay] nominal invoice ${json.invoice_id} tidak cocok: minta ${amount}, dapat ${json.amount}`);
    throw new AppError(502, 'PAYMENT_GATEWAY_ERROR', 'Payment gateway mengembalikan nominal yang tidak sesuai.');
  }
  return {
    ref: String(json.invoice_id), payUrl: String(json.payment_link), qrisImage: json.qris_image ? String(json.qris_image) : null,
    fee: Number(json.fee) || 0, total: Number(json.total) || amount,
  };
}

// Status invoice langsung dari gateway (sumber kebenaran). Mengembalikan { status, amount|null }.
export async function getPayment({ ref }: { ref: string | null }) {
  const json = await call('GET', '/api/invoice/status', { invoice_id: ref });
  return { status: normalizeStatus(json.status), amount: json.amount == null ? null : Number(json.amount) };
}

// Batalkan invoice pending (best-effort; gagal tidak masalah karena invoice tetap kedaluwarsa sendiri).
export const cancelPayment = ({ ref }: { ref: string }) => call('POST', '/api/invoice/cancel', { invoice_id: ref }).catch(() => null);

// Webhook gateway (mis. event deposit.cancelled / paid). Format payload tidak didokumentasikan, jadi isinya TIDAK dipercaya:
// hanya diambil invoice_id/order id sebagai penunjuk, lalu status dicek ulang lewat getPayment().
export const refFromWebhook = (body: any): string | null => {
  const b = body ?? {};
  const v = b.invoice_id ?? b.invoiceId ?? b.data?.invoice_id ?? b.data?.invoiceId ?? b.id ?? b.data?.id ?? null;
  return v == null ? null : String(v);
};
