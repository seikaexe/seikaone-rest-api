// Remove background ezremove.ai: buat pekerjaan dari URL gambar, lalu cek status terpisah.
// Dua langkah supaya polling tidak menabrak batas waktu request serverless.
import { AppError } from '../../services/errors.ts';
import { downloadFile, UA } from '../lib/fetch.ts';

const BASE = 'https://api.ezremove.ai/api/ez-remove/v3/background-remove';
const PRODUCT_SERIAL = '5382f8a0338a3262b3c04d5aa3633396';

export async function createRemoveBg({ url }: { url: string }) {
  const file = await downloadFile(url, 20 * 1024 * 1024, 45_000);
  const form = new FormData();
  form.append('mode', 'general_v2');
  form.append('image_file', new Blob([file.buffer], { type: file.contentType }), file.filename);
  let res: Response;
  try {
    res = await fetch(`${BASE}/create-job`, {
      method: 'POST', body: form, signal: AbortSignal.timeout(45_000),
      headers: {
        'Product-Serial': PRODUCT_SERIAL, 'user-agent': UA, Referer: 'https://ezremove.ai/',
        Origin: 'https://ezremove.ai', Accept: 'application/json, text/plain, */*',
      },
    });
  } catch {
    throw new AppError(502, 'REMOVEBG_FAILED', 'Layanan hapus background tidak bisa dihubungi, coba lagi nanti');
  }
  const json = await res.json().catch(() => null) as { result?: { job_id?: string }; message?: string } | null;
  if (!res.ok || !json?.result?.job_id) throw new AppError(502, 'REMOVEBG_FAILED', 'Layanan hapus background menolak gambar, coba lagi nanti');
  return { id: json.result.job_id, status: 'processing' as const };
}

export async function removeBgStatus({ id }: { id: string }) {
  if (!id) throw new AppError(400, 'VALIDATION_ERROR', 'Parameter id wajib diisi');
  let res: Response;
  try {
    res = await fetch(`${BASE}/get-job/${encodeURIComponent(id)}`, {
      headers: { 'Content-Type': 'application/json; charset=UTF-8', 'user-agent': UA, Referer: 'https://ezremove.ai/' },
      signal: AbortSignal.timeout(20_000),
    });
  } catch {
    throw new AppError(502, 'REMOVEBG_FAILED', 'Layanan hapus background tidak bisa dihubungi, coba lagi nanti');
  }
  const json = await res.json().catch(() => null) as { result?: { status?: number; output?: { preview?: string[] }; error?: string } } | null;
  const job = json?.result;
  if (!res.ok || !job) throw new AppError(502, 'REMOVEBG_FAILED', 'Layanan hapus background tidak merespons, coba lagi nanti');
  if (job.status === 2) {
    const downloadUrl = job.output?.preview?.[0];
    if (!downloadUrl) throw new AppError(502, 'REMOVEBG_FAILED', 'Hasil hapus background tidak ditemukan');
    return { id, status: 'done' as const, downloadUrl };
  }
  if (job.status === 1) return { id, status: 'processing' as const, downloadUrl: null };
  throw new AppError(502, 'REMOVEBG_FAILED', job.error || 'Proses hapus background gagal');
}
