// TikTok downloader: resolusi video/foto TikTok lewat provider. Alamat provider disimpan di sini
// (bukan env) supaya endpoint scraper tetap satu paket dengan sumbernya.
// Hanya URL TikTok yang diterima; URL lain ditolak sebelum request keluar.
import { AppError } from '../services/errors.ts';

export const PROVIDER_URL = 'https://www.tikwm.com/api/';
export const TIMEOUT_MS = 15_000;

const HOST_RE = /^(?:[a-z0-9-]+\.)*tiktok\.com$/i; // tiktok.com, www., m., vm., vt. ...

// Validasi + normalisasi URL TikTok. Melempar AppError 400 bila bukan URL TikTok yang aman.
export function normalizeUrl(input: unknown): string {
  const raw = String(input ?? '').trim();
  if (!raw) throw new AppError(400, 'INVALID_URL', 'Parameter "url" wajib diisi.');
  if (raw.length > 500) throw new AppError(400, 'INVALID_URL', 'URL terlalu panjang.');
  let u: URL;
  try { u = new URL(raw); } catch { throw new AppError(400, 'INVALID_URL', 'URL tidak valid. Contoh: https://www.tiktok.com/@user/video/123...'); }
  if (!['http:', 'https:'].includes(u.protocol)) throw new AppError(400, 'INVALID_URL', 'Hanya URL http(s) yang diterima.');
  if (u.username || u.password) throw new AppError(400, 'INVALID_URL', 'URL tidak boleh memuat kredensial.');
  if (!HOST_RE.test(u.hostname)) throw new AppError(400, 'INVALID_URL', 'Hanya URL TikTok (tiktok.com) yang didukung.');
  if (u.port && u.port !== '443' && u.port !== '80') throw new AppError(400, 'INVALID_URL', 'Port URL tidak valid.');
  u.protocol = 'https:';
  u.port = '';
  u.hash = '';
  return u.toString();
}

// Provider gratis umumnya membatasi 1 request/detik: antrekan panggilan keluar.
let lastCall = 0;
let chain: Promise<unknown> = Promise.resolve();
const MIN_GAP_MS = 1100;
export const _resetGate = () => { lastCall = 0; chain = Promise.resolve(); };
function gate(minGap = MIN_GAP_MS): Promise<void> {
  const run = chain.then(async () => {
    const wait = lastCall + minGap - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    lastCall = Date.now();
  });
  chain = run.catch(() => {});
  return run;
}

const abs = (u: unknown, base?: string): string | null => {
  if (!u || typeof u !== 'string') return null;
  try { return new URL(u, base).toString(); } catch { return null; }
};
const num = (v: unknown): number | null => (Number.isFinite(Number(v)) ? Number(v) : null);

// Bentuk respons tikwm: { code: 0, msg, data: { id, title, play, wmplay, music_info, author, images, ... } }
export function parseProvider(json: any, base: string = PROVIDER_URL) {
  if (!json || typeof json !== 'object') throw new AppError(502, 'UPSTREAM_ERROR', 'Respons provider TikTok tidak dikenali.');
  if (Number(json.code) !== 0 || !json.data) {
    const msg = String(json.msg || '');
    if (/limit/i.test(msg)) throw new AppError(429, 'UPSTREAM_RATE_LIMIT', 'Provider TikTok sedang membatasi request. Coba lagi sebentar.');
    if (/pars|not found|private|unavailable|invalid|removed|delete/i.test(msg)) throw new AppError(404, 'VIDEO_NOT_FOUND', 'Video tidak ditemukan, privat, atau sudah dihapus.');
    throw new AppError(502, 'UPSTREAM_ERROR', 'Provider TikTok gagal memproses URL ini.');
  }
  const d = json.data;
  const images = (Array.isArray(d.images) ? d.images : []).map((i: unknown) => abs(i, base)).filter((x: string | null): x is string => Boolean(x));
  const m = d.music_info || {};
  return {
    id: String(d.id ?? ''),
    type: images.length ? 'image' : 'video',
    title: String(d.title ?? ''),
    region: d.region ?? null,
    duration: num(d.duration),
    createdAt: d.create_time ? new Date(Number(d.create_time) * 1000).toISOString() : null,
    cover: abs(d.cover, base),
    author: {
      id: d.author?.id != null ? String(d.author.id) : null,
      username: d.author?.unique_id ?? null,
      nickname: d.author?.nickname ?? null,
      avatar: abs(d.author?.avatar, base),
    },
    stats: { plays: num(d.play_count), likes: num(d.digg_count), comments: num(d.comment_count), shares: num(d.share_count), downloads: num(d.download_count) },
    media: {
      video: abs(d.hdplay || d.play, base),
      videoWatermark: abs(d.wmplay, base),
      images,
      audio: abs(m.play || d.music, base),
    },
    music: d.music_info ? { title: m.title ?? null, author: m.author ?? null, cover: abs(m.cover, base) } : null,
  };
}

export interface DownloadOptions { fetchImpl?: typeof fetch; providerUrl?: string; timeoutMs?: number; minGap?: number }
export async function download(url: unknown, { fetchImpl = fetch, providerUrl = PROVIDER_URL, timeoutMs = TIMEOUT_MS, minGap = MIN_GAP_MS }: DownloadOptions = {}) {
  const target = normalizeUrl(url);
  const api = new URL(providerUrl);
  const body = new URLSearchParams({ url: target, hd: '1', count: '12', cursor: '0', web: '1' });
  await gate(minGap);
  let res: Response;
  try {
    res = await fetchImpl(api, {
      method: 'POST',
      headers: {
        accept: 'application/json',
        'content-type': 'application/x-www-form-urlencoded;charset=UTF-8',
        'user-agent': 'Mozilla/5.0 (compatible; SeikaOne/1.0)',
      },
      body,
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (e: any) {
    const timeout = e?.name === 'TimeoutError' || e?.name === 'AbortError';
    throw new AppError(timeout ? 504 : 502, timeout ? 'UPSTREAM_TIMEOUT' : 'UPSTREAM_ERROR', timeout ? 'Provider TikTok tidak merespons tepat waktu.' : 'Tidak dapat terhubung ke provider TikTok.');
  }
  if (res.status === 429) throw new AppError(429, 'UPSTREAM_RATE_LIMIT', 'Provider TikTok sedang membatasi request. Coba lagi sebentar.');
  const json = await res.json().catch(() => null);
  if (!res.ok) throw new AppError(502, 'UPSTREAM_ERROR', `Provider TikTok membalas HTTP ${res.status}.`);
  return { source: target, ...parseProvider(json, api.origin) };
}
