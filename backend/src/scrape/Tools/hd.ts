// HD upscaler image-upscaling.net: unggah gambar, lalu cek status lewat endpoint terpisah.
// Dipisah dua langkah karena polling bisa lebih lama dari batas waktu satu request serverless.
import { AppError } from '../../services/errors.ts';
import { downloadFile, UA } from '../lib/fetch.ts';

const BASE = 'https://image-upscaling.net';
const CLIENT_ID = 'a1b2c3d4e5f60718293a4b5c6d7e8f90';
const MODEL = 'SeedVR2-7b';
const MAX_BYTES = 10 * 1024 * 1024;

// Unggah gambar, kembalikan nama berkas yang dipakai sebagai id pekerjaan.
export async function upscale({ url, scale }: { url: string; scale?: number }) {
  const factor = Number(scale) === 4 ? 4 : 2;
  const file = await downloadFile(url, MAX_BYTES);
  const form = new FormData();
  form.append('image', new Blob([file.buffer], { type: file.contentType }), file.filename);
  form.append('scale', String(factor));
  form.append('model', MODEL);
  let res: Response;
  try {
    res = await fetch(`${BASE}/upscaling_upload`, {
      method: 'POST', body: form, signal: AbortSignal.timeout(45_000),
      headers: { 'user-agent': UA, Cookie: `client_id=${CLIENT_ID}` },
    });
  } catch {
    throw new AppError(502, 'UPSCALE_FAILED', 'Layanan HD tidak bisa dihubungi, coba lagi nanti');
  }
  const text = (await res.text()).trim();
  if (!res.ok || !text) throw new AppError(502, 'UPSCALE_FAILED', 'Layanan HD menolak gambar, coba lagi nanti');
  return { id: text, scale: factor, status: 'processing' as const };
}

// Satu kali cek, id = original_filename dari respons unggah.
export async function upscaleStatus({ id }: { id: string }) {
  if (!id) throw new AppError(400, 'VALIDATION_ERROR', 'Parameter id wajib diisi');
  let res: Response;
  try {
    res = await fetch(`${BASE}/upscaling_get_status_v2`, {
      headers: { 'user-agent': UA, Cookie: `client_id=${CLIENT_ID}` }, signal: AbortSignal.timeout(20_000),
    });
  } catch {
    throw new AppError(502, 'UPSCALE_FAILED', 'Layanan HD tidak bisa dihubungi, coba lagi nanti');
  }
  if (!res.ok) throw new AppError(502, 'UPSCALE_FAILED', 'Layanan HD tidak merespons, coba lagi nanti');
  const list = await res.json().catch(() => null) as Array<{ original_filename?: string; completed?: boolean; image_url?: string }> | null;
  const entry = Array.isArray(list) ? list.find((x) => x.original_filename === id) : undefined;
  if (!entry) throw new AppError(404, 'NOT_FOUND', 'Pekerjaan HD tidak ditemukan, unggah ulang gambarnya');
  if (!entry.completed || !entry.image_url) return { id, status: 'processing' as const, imageUrl: null };
  return { id, status: 'done' as const, imageUrl: entry.image_url };
}
