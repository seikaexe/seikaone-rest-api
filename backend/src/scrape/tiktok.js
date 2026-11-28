// TikTok downloader: resolusi video/foto TikTok lewat provider (default tikwm.com, bisa diganti
// lewat TIKTOK_PROVIDER_URL). Hanya URL TikTok yang diterima; URL lain ditolak sebelum request keluar.
import { env } from '../config/env.js';
import { AppError } from '../services/errors.js';

const HOST_RE = /^(?:[a-z0-9-]+\.)*tiktok\.com$/i; // tiktok.com, www., m., vm., vt. ...

// Validasi + normalisasi URL TikTok. Melempar AppError 400 bila bukan URL TikTok yang aman.
export function normalizeUrl(input) {
  const raw = String(input ?? '').trim();
  if (!raw) throw new AppError(400, 'INVALID_URL', 'Parameter "url" wajib diisi.');
  if (raw.length > 500) throw new AppError(400, 'INVALID_URL', 'URL terlalu panjang.');
  let u;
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
let chain = Promise.resolve();
const MIN_GAP_MS = 1100;
export const _resetGate = () => { lastCall = 0; chain = Promise.resolve(); };
function gate(minGap = MIN_GAP_MS) {
  const run = chain.then(async () => {
    const wait = lastCall + minGap - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    lastCall = Date.now();
  });
  chain = run.catch(() => {});
  return run;
}

const abs = (u, base) => {
  if (!u || typeof u !== 'string') return null;
  try { return new URL(u, base).toString(); } catch { return null; }
};
const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : null);

// Bentuk respons tikwm: { code: 0, msg, data: { id, title, play, hdplay, wmplay, music_info, author, images, ... } }
export function parseProvider(json, base = env.tiktok.providerUrl) {
  if (!json || typeof json !== 'object') throw new AppError(502, 'UPSTREAM_ERROR', 'Respons provider TikTok tidak dikenali.');
  if (json.code !== 0 || !json.data) {
    const msg = String(json.msg || '');
    if (/limit/i.test(msg)) throw new AppError(429, 'UPSTREAM_RATE_LIMIT', 'Provider TikTok sedang membatasi request. Coba lagi sebentar.');
    if (/pars|not found|private|unavailable|invalid|removed|delete/i.test(msg)) throw new AppError(404, 'VIDEO_NOT_FOUND', 'Video tidak ditemukan, privat, atau sudah dihapus.');
    throw new AppError(502, 'UPSTREAM_ERROR', 'Provider TikTok gagal memproses URL ini.');
  }
  const d = json.data;
  const images = (Array.isArray(d.images) ? d.images : []).map((i) => abs(i, base)).filter(Boolean);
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
      video: abs(d.play, base),
      videoHd: abs(d.hdplay, base),
      videoWatermark: abs(d.wmplay, base),
      images,
      audio: abs(m.play || d.music, base),
    },
    music: d.music_info ? { title: m.title ?? null, author: m.author ?? null, cover: abs(m.cover, base) } : null,
  };
}

export async function download(url, { fetchImpl = fetch, providerUrl = env.tiktok.providerUrl, hd = true, minGap = MIN_GAP_MS } = {}) {
  const target = normalizeUrl(url);
  const api = new URL(providerUrl);
  api.searchParams.set('url', target);
  api.searchParams.set('hd', hd ? '1' : '0');
  await gate(minGap);
  let res;
  try {
    res = await fetchImpl(api, {
      headers: { accept: 'application/json', 'user-agent': 'Mozilla/5.0 (compatible; RestApiSakura/1.0)' },
      signal: AbortSignal.timeout(env.tiktok.timeoutMs),
    });
  } catch (e) {
    const timeout = e?.name === 'TimeoutError' || e?.name === 'AbortError';
    throw new AppError(timeout ? 504 : 502, timeout ? 'UPSTREAM_TIMEOUT' : 'UPSTREAM_ERROR', timeout ? 'Provider TikTok tidak merespons tepat waktu.' : 'Tidak dapat terhubung ke provider TikTok.');
  }
  if (res.status === 429) throw new AppError(429, 'UPSTREAM_RATE_LIMIT', 'Provider TikTok sedang membatasi request. Coba lagi sebentar.');
  const json = await res.json().catch(() => null);
  if (!res.ok && !json) throw new AppError(502, 'UPSTREAM_ERROR', `Provider TikTok membalas HTTP ${res.status}.`);
  return { source: target, ...parseProvider(json, api.origin) };
}
