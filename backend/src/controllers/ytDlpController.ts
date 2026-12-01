import type { Request, Response } from 'express';
import { spawn } from 'node:child_process';
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { AppError } from '../services/errors.ts';

const MAX_OUTPUT = 4 * 1024 * 1024;
const TIMEOUT_MS = 30_000;

function isPrivateAddress(address: string): boolean {
  const version = isIP(address);
  if (version === 4) {
    const p = address.split('.').map(Number);
    return p[0] === 0 || p[0] === 10 || p[0] === 127 || p[0] >= 224 ||
      (p[0] === 169 && p[1] === 254) || (p[0] === 172 && p[1] >= 16 && p[1] <= 31) ||
      (p[0] === 192 && p[1] === 168) || (p[0] === 100 && p[1] >= 64 && p[1] <= 127);
  }
  if (version === 6) {
    const normalized = address.toLowerCase();
    return normalized === '::' || normalized === '::1' || normalized.startsWith('fc') ||
      normalized.startsWith('fd') || normalized.startsWith('fe80:') || normalized.startsWith('::ffff:127.') ||
      normalized.startsWith('::ffff:10.') || normalized.startsWith('::ffff:192.168.');
  }
  return true;
}

async function validatePublicUrl(raw: string): Promise<URL> {
  if (!raw || raw.length > 2048) throw new AppError(400, 'INVALID_URL', 'Parameter url wajib diisi dan maksimal 2048 karakter');
  let parsed: URL;
  try { parsed = new URL(raw); } catch { throw new AppError(400, 'INVALID_URL', 'URL tidak valid'); }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') throw new AppError(400, 'INVALID_URL', 'URL harus menggunakan HTTP atau HTTPS');
  if (parsed.username || parsed.password) throw new AppError(400, 'INVALID_URL', 'URL dengan kredensial tidak diizinkan');
  const host = parsed.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (!host || host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local')) {
    throw new AppError(400, 'INVALID_URL', 'Host lokal tidak diizinkan');
  }
  if (isIP(host)) {
    if (isPrivateAddress(host)) throw new AppError(400, 'INVALID_URL', 'Alamat IP privat tidak diizinkan');
  } else {
    let addresses: { address: string }[];
    try { addresses = await lookup(host, { all: true, verbatim: true }); }
    catch { throw new AppError(400, 'INVALID_URL', 'Host URL tidak dapat ditemukan'); }
    if (!addresses.length || addresses.some(({ address }) => isPrivateAddress(address))) {
      throw new AppError(400, 'INVALID_URL', 'Host URL mengarah ke jaringan privat dan tidak diizinkan');
    }
  }
  parsed.hash = '';
  return parsed;
}

function runYtDlp(url: string): Promise<Record<string, any>> {
  return new Promise((resolve, reject) => {
    const executable = process.env.YTDLP_PATH || 'yt-dlp';
    const child = spawn(executable, [
      '--dump-single-json', '--no-warnings', '--no-playlist', '--skip-download',
      '--socket-timeout', '15', '--retries', '1', '--extractor-retries', '1', '--', url,
    ], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    let stdout = '';
    let stderr = '';
    let settled = false;
    const cleanup = () => clearTimeout(timer);
    const fail = (error: Error) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(error);
    };
    const succeed = (value: Record<string, any>) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(value);
    };
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      fail(new AppError(504, 'YTDLP_TIMEOUT', 'Proses yt-dlp melewati batas waktu 30 detik'));
    }, TIMEOUT_MS);
    child.stdout.on('data', (chunk: Buffer) => {
      stdout += chunk.toString('utf8');
      if (stdout.length > MAX_OUTPUT) {
        child.kill('SIGKILL');
        fail(new AppError(502, 'YTDLP_OUTPUT_TOO_LARGE', 'Metadata media dari provider terlalu besar'));
      }
    });
    child.stderr.on('data', (chunk: Buffer) => { if (stderr.length < 12_000) stderr += chunk.toString('utf8'); });
    child.on('error', (error) => {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        fail(new AppError(503, 'YTDLP_NOT_INSTALLED', 'yt-dlp belum terpasang di server. Pasang yt-dlp dan atur YTDLP_PATH bila diperlukan.'));
      } else fail(new AppError(503, 'YTDLP_UNAVAILABLE', 'Tidak dapat menjalankan yt-dlp di server'));
    });
    child.on('close', (code) => {
      if (settled) return;
      if (code !== 0) {
        // Jangan teruskan stderr mentah karena dapat memuat URL/token dari provider.
        fail(new AppError(502, 'YTDLP_FAILED', 'yt-dlp gagal memproses URL. Pastikan konten dapat diakses secara publik.'));
        return;
      }
      try {
        succeed(JSON.parse(stdout.trim()) as Record<string, any>);
      } catch {
        fail(new AppError(502, 'YTDLP_INVALID_RESPONSE', 'yt-dlp mengembalikan metadata yang tidak valid'));
      }
    });
  });
}

export async function aioDownloadHandler(req: Request, res: Response) {
  const url = await validatePublicUrl(String(req.query.url ?? '').trim());
  const info = await runYtDlp(url.href);
  const formats = Array.isArray(info.formats) ? info.formats : [];
  res.json({
    success: true,
    extractor: info.extractor_key ?? info.extractor ?? null,
    platform: info.extractor_key ?? info.extractor ?? null,
    id: info.id ?? null,
    title: info.title ?? null,
    description: info.description ?? null,
    uploader: info.uploader ?? info.channel ?? null,
    duration: info.duration ?? null,
    thumbnail: info.thumbnail ?? null,
    webpageUrl: info.webpage_url ?? url.href,
    formats: formats.map((format: Record<string, any>) => ({
      formatId: format.format_id ?? null,
      format: format.format ?? null,
      ext: format.ext ?? null,
      resolution: format.resolution ?? format.format_note ?? null,
      filesize: format.filesize ?? format.filesize_approx ?? null,
      hasVideo: format.vcodec !== 'none',
      hasAudio: format.acodec !== 'none',
      url: format.url ?? null,
    })).filter((format: Record<string, any>) => typeof format.url === 'string'),
  });
}
