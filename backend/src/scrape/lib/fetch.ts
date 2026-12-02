// Unduh berkas dari URL publik untuk endpoint scraper, tolak host privat (SSRF) dan batasi ukuran.
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { AppError } from '../../services/errors.ts';

export const UA = 'Mozilla/5.0 (Linux; Android 13; Mobile) AppleWebKit/537.36 Chrome/124.0.0.0 Mobile Safari/537.36';

function privateIp(address: string): boolean {
  const v = isIP(address);
  if (v === 4) {
    const p = address.split('.').map(Number);
    return p[0] === 0 || p[0] === 10 || p[0] === 127 || p[0] >= 224 ||
      (p[0] === 169 && p[1] === 254) || (p[0] === 172 && p[1] >= 16 && p[1] <= 31) ||
      (p[0] === 192 && p[1] === 168) || (p[0] === 100 && p[1] >= 64 && p[1] <= 127);
  }
  if (v === 6) {
    const a = address.toLowerCase();
    return a === '::' || a === '::1' || a.startsWith('fc') || a.startsWith('fd') || a.startsWith('fe80:') ||
      a.startsWith('::ffff:127.') || a.startsWith('::ffff:10.') || a.startsWith('::ffff:192.168.');
  }
  return true;
}

export async function publicUrl(raw: unknown): Promise<URL> {
  const text = String(raw ?? '').trim();
  if (!text || text.length > 2048) throw new AppError(400, 'INVALID_URL', 'Parameter url wajib diisi dan maksimal 2048 karakter');
  let url: URL;
  try { url = new URL(text); } catch { throw new AppError(400, 'INVALID_URL', 'URL tidak valid'); }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new AppError(400, 'INVALID_URL', 'URL harus HTTP/HTTPS tanpa kredensial');
  const host = url.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (!host || host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local')) throw new AppError(400, 'INVALID_URL', 'Host lokal tidak diizinkan');
  if (isIP(host)) {
    if (privateIp(host)) throw new AppError(400, 'INVALID_URL', 'Alamat IP privat tidak diizinkan');
  } else {
    let addresses: { address: string }[];
    try { addresses = await lookup(host, { all: true, verbatim: true }); }
    catch { throw new AppError(400, 'INVALID_URL', 'Host URL tidak dapat ditemukan'); }
    if (!addresses.length || addresses.some((x) => privateIp(x.address))) throw new AppError(400, 'INVALID_URL', 'Host URL mengarah ke jaringan privat');
  }
  url.hash = '';
  return url;
}

export interface RemoteFile { buffer: Buffer; contentType: string; filename: string }

// Batas ukuran berlaku setelah unduhan selesai, ukuran gambar HD umumnya jauh di bawah batas ini.
export async function downloadFile(raw: unknown, maxBytes: number, timeoutMs = 30_000): Promise<RemoteFile> {
  const url = await publicUrl(raw);
  let res: Response;
  try {
    res = await fetch(url, { redirect: 'follow', headers: { 'user-agent': UA, accept: 'image/*,*/*' }, signal: AbortSignal.timeout(timeoutMs) });
  } catch {
    throw new AppError(502, 'DOWNLOAD_FAILED', 'URL gambar tidak bisa diunduh, coba lagi nanti');
  }
  if (!res.ok) throw new AppError(502, 'DOWNLOAD_FAILED', 'URL gambar menolak unduhan, coba lagi nanti');
  const declared = Number(res.headers.get('content-length') || 0);
  if (declared > maxBytes) throw new AppError(413, 'FILE_TOO_LARGE', `Ukuran gambar melebihi batas ${Math.floor(maxBytes / 1024 / 1024)} MB`);
  const buffer = Buffer.from(await res.arrayBuffer());
  if (!buffer.length) throw new AppError(502, 'DOWNLOAD_FAILED', 'Gambar dari URL kosong');
  if (buffer.length > maxBytes) throw new AppError(413, 'FILE_TOO_LARGE', `Ukuran gambar melebihi batas ${Math.floor(maxBytes / 1024 / 1024)} MB`);
  const type = (res.headers.get('content-type') || '').split(';')[0]!.trim().toLowerCase();
  const contentType = type.startsWith('image/') ? type : 'image/jpeg';
  const ext = contentType.split('/')[1]?.replace('jpeg', 'jpg').replace(/[^a-z0-9]/g, '') || 'jpg';
  return { buffer, contentType, filename: `image.${ext}` };
}
