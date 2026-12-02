/*
  Made By Seikagenou
  Telegram : t.me/seikagenou
  Mohon Untuk Tidak Menghapus, Mengedit, dll Watermark Di Dalam Kode Ini

  Seika One integration: direct TikTok page extraction (no third-party downloader API).
*/
import { AppError } from '../../services/errors.ts';

export const UA = 'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36';
export const TIMEOUT_MS = 30_000;
const PAGE_HEADERS: Record<string, string> = {
  'User-Agent': UA,
  Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
  'Accept-Language': 'id-ID,id;q=0.9,en-US;q=0.8,en;q=0.7',
  'Cache-Control': 'no-cache',
  Pragma: 'no-cache',
  'Upgrade-Insecure-Requests': '1',
  'Sec-CH-UA': '"Google Chrome";v="124", "Chromium";v="124", "Not-A.Brand";v="99"',
  'Sec-CH-UA-Mobile': '?1',
  'Sec-CH-UA-Platform': '"Android"',
  'Sec-Fetch-Dest': 'document',
  'Sec-Fetch-Mode': 'navigate',
  'Sec-Fetch-Site': 'none',
};
const TIKTOK_HOST_RE = /^(?:[a-z0-9-]+\.)*tiktok\.com$/i;
const CDN_SUFFIXES = [
  'tiktok.com', 'tiktokv.com', 'tiktokv.us', 'tiktokcdn.com', 'tiktokcdn-us.com',
  'tiktokcdn-eu.com', 'byteoversea.com', 'ibytedtos.com', 'muscdn.com', 'bytecdn.com',
  'ttwstatic.com', 'tiktokv.eu', 'ibyteimg.com', 'byteimg.com', 'ttlivecdn.com',
  'tiktokw.us', 'tiktokw.eu',
];

export interface MediaFormat {
  type: 'video' | 'audio' | 'image' | 'thumbnail';
  quality: string;
  label: string;
  ext: string;
  url: string;
  width?: number;
  height?: number;
  size?: number;
  fps?: number;
  hasAudio?: boolean;
  codec?: string;
  bitrate?: number;
}
export interface MediaResult {
  platform: 'tiktok';
  title: string;
  author: string | null;
  thumbnail: string | null;
  duration: number | null;
  formats: MediaFormat[];
  id?: string;
  description?: string;
  views?: number | null;
  warning?: string;
}

export function isTikTokHost(host: string): boolean { return TIKTOK_HOST_RE.test(host.toLowerCase()); }
export function isAllowedCdnHost(host: string): boolean {
  const h = host.toLowerCase();
  return CDN_SUFFIXES.some((d) => h === d || h.endsWith(`.${d}`));
}
function safeUrl(raw: string, allow: (host: string) => boolean): URL {
  let u: URL;
  try { u = new URL(raw); } catch { throw new AppError(400, 'INVALID_URL', 'URL TikTok tidak valid'); }
  if (u.protocol !== 'https:' || !allow(u.hostname)) throw new AppError(400, 'INVALID_URL', 'URL tidak diizinkan');
  return u;
}

export function normalizeUrl(input: unknown): string {
  const raw = String(input ?? '').trim();
  if (!raw) throw new AppError(400, 'INVALID_URL', 'Parameter "url" wajib diisi');
  if (raw.length > 500) throw new AppError(400, 'INVALID_URL', 'URL terlalu panjang');
  let u: URL;
  try { u = new URL(raw); } catch { throw new AppError(400, 'INVALID_URL', 'URL TikTok tidak valid'); }
  if (!['http:', 'https:'].includes(u.protocol) || u.username || u.password || !isTikTokHost(u.hostname) || (u.port && !['80', '443'].includes(u.port))) {
    throw new AppError(400, 'INVALID_URL', 'Hanya URL TikTok yang didukung');
  }
  u.protocol = 'https:'; u.port = ''; u.hash = '';
  return u.toString();
}

function collectCookies(res: Response, jar: Map<string, string>) {
  const getSetCookie = (res.headers as Headers & { getSetCookie?: () => string[] }).getSetCookie;
  const fromList = getSetCookie?.call(res.headers) ?? [];
  const single = res.headers.get('set-cookie');
  const lines = fromList.length ? fromList : single ? [single] : [];
  for (const line of lines) {
    const pair = line.split(';', 1)[0];
    const i = pair.indexOf('=');
    if (i > 0) jar.set(pair.slice(0, i).trim(), pair.slice(i + 1).trim());
  }
}
const cookieHeader = (jar: Map<string, string>) => [...jar].map(([k, v]) => `${k}=${v}`).join('; ').slice(0, 1500);

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) { reject(new DOMException('Aborted', 'AbortError')); return; }
    const timer = setTimeout(() => { signal.removeEventListener('abort', onAbort); resolve(); }, ms);
    const onAbort = () => { clearTimeout(timer); reject(new DOMException('Aborted', 'AbortError')); };
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

async function safeFetch(startUrl: string, allow: (host: string) => boolean, jar: Map<string, string>, signal: AbortSignal): Promise<Response> {
  let current = safeUrl(startUrl, allow).toString();
  let referer = '';
  for (let hop = 0; hop < 8; hop++) {
    const headers = { ...PAGE_HEADERS };
    if (referer) {
      headers.Referer = referer;
      headers['Sec-Fetch-Site'] = 'same-site';
    }
    if (jar.size) headers.Cookie = cookieHeader(jar);
    const response = await fetch(current, { headers, redirect: 'manual', signal });
    collectCookies(response, jar);
    const location = response.headers.get('location');
    if (response.status >= 300 && response.status < 400 && location) {
      const next = new URL(location, current).toString();
      referer = current;
      current = safeUrl(next, allow).toString();
      await response.body?.cancel().catch(() => {});
      continue;
    }
    return response;
  }
  throw new AppError(502, 'TOO_MANY_REDIRECTS', 'Terlalu banyak pengalihan saat membuka TikTok');
}

function decodeHtml(value: string): string {
  return value.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
}
function cleanUrl(value: unknown): string | undefined {
  if (typeof value !== 'string' || !value) return undefined;
  let s = decodeHtml(value.replace(/\\u002F/gi, '/').replace(/\\u0026/gi, '&').replace(/\\\"/g, '"'));
  if (s.startsWith('//')) s = `https:${s}`;
  try {
    const u = new URL(s);
    return u.protocol === 'https:' && isAllowedCdnHost(u.hostname) ? u.href : undefined;
  } catch { return undefined; }
}
function urlsFrom(value: any): string[] {
  if (!value) return [];
  if (typeof value === 'string') { const u = cleanUrl(value); return u ? [u] : []; }
  if (Array.isArray(value)) return value.flatMap(urlsFrom);
  if (typeof value === 'object') return urlsFrom(value.UrlList ?? value.urlList ?? value.url_list ?? value.url ?? value.Url);
  return [];
}
function scriptJson(html: string, id: string): any | null {
  const escaped = id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const m = html.match(new RegExp(`<script[^>]*id=["']${escaped}["'][^>]*>([\\s\\S]*?)</script>`, 'i'));
  if (!m?.[1]) return null;
  try { return JSON.parse(m[1].trim()); } catch { try { return JSON.parse(decodeHtml(m[1].trim())); } catch { return null; } }
}
function findItem(root: any): any | null {
  const seen = new WeakSet<object>();
  const walk = (value: any): any | null => {
    if (!value || typeof value !== 'object' || seen.has(value)) return null;
    seen.add(value);
    if ((typeof value.id === 'string' || typeof value.itemId === 'string') && (value.video || value.imagePost || value.playAddr || value.downloadAddr)) return value;
    for (const key of Object.keys(value)) { const found = walk(value[key]); if (found) return found; }
    return null;
  };
  return walk(root);
}
function extractItem(html: string): any {
  const universal = scriptJson(html, '__UNIVERSAL_DATA_FOR_REHYDRATION__');
  const detail = universal?.__DEFAULT_SCOPE__?.['webapp.video-detail'];
  const item = detail?.itemInfo?.itemStruct ?? findItem(universal);
  if (item) return item;
  const sigi = scriptJson(html, 'SIGI_STATE');
  const legacy = sigi?.ItemModule ? Object.values(sigi.ItemModule)[0] : findItem(sigi);
  if (legacy) return legacy;
  if (/captcha|verify-bar|security check/i.test(html)) throw new AppError(503, 'TIKTOK_VERIFICATION', 'TikTok meminta verifikasi untuk koneksi server ini');
  throw new AppError(404, 'VIDEO_NOT_FOUND', 'Data video tidak ditemukan. Video mungkin privat, dihapus, atau dibatasi TikTok.');
}
function number(value: unknown): number | undefined {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : undefined;
}
function imageUrls(item: any): string[] {
  const images = item.imagePost?.images ?? item.images ?? item.imagePost?.imageList ?? [];
  if (!Array.isArray(images)) return [];
  return images.flatMap((entry: any) => {
    const values = urlsFrom(entry?.imageURL?.urlList ?? entry?.imageURL ?? entry?.displayImage?.urlList ?? entry?.originUrl ?? entry?.url ?? entry);
    return values.slice(0, 1);
  });
}
function videoFormats(video: any): MediaFormat[] {
  const entries = Array.isArray(video.bitrateInfo) ? video.bitrateInfo : Array.isArray(video.bit_rate) ? video.bit_rate : [];
  const out: MediaFormat[] = [];
  const ranks = [4320, 2160, 1440, 1080, 720];
  for (const entry of entries) {
    const addr = entry?.PlayAddr ?? entry?.play_addr;
    const url = urlsFrom(addr)[0];
    if (!url) continue;
    const width = number(addr?.Width ?? addr?.width);
    const height = number(addr?.Height ?? addr?.height);
    const side = Math.max(width ?? 0, height ?? 0);
    const rank = ranks.find((r) => side >= r * 0.9);
    const quality = rank ? (rank >= 2160 ? `${rank / 1000}K` : `${rank}p`) : 'HD';
    if (out.some((f) => f.quality === quality)) continue;
    out.push({ type: 'video', quality, label: `MP4 ${quality}`, ext: 'mp4', url, width, height, bitrate: number(entry?.Bitrate ?? entry?.bit_rate) });
  }
  if (!out.length) {
    const url = urlsFrom([video.playAddr, video.play_addr, video.downloadAddr, video.download_addr])[0];
    if (url) out.push({ type: 'video', quality: 'HD', label: 'MP4 HD', ext: 'mp4', url, width: number(video.width), height: number(video.height) });
  }
  return out.sort((a, b) => (number(b.height) ?? 0) - (number(a.height) ?? 0));
}

export async function resolveTikTok(inputUrl: string): Promise<MediaResult> {
  const source = normalizeUrl(inputUrl);
  const jar = new Map<string, string>();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    let response = await safeFetch(source, isTikTokHost, jar, controller.signal);
    for (let attempt = 0; attempt < 2 && [429, 503].includes(response.status); attempt++) {
      const retryAfter = Number(response.headers.get('retry-after'));
      const wait = Math.min(
        Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : 800 * 2 ** attempt,
        5_000,
      );
      await response.body?.cancel().catch(() => {});
      await sleep(wait + Math.floor(Math.random() * 250), controller.signal);
      response = await safeFetch(source, isTikTokHost, jar, controller.signal);
    }
    if (!response.ok) throw new AppError(response.status === 429 ? 429 : 502, response.status === 429 ? 'TIKTOK_RATE_LIMIT' : 'TIKTOK_HTTP_ERROR', `TikTok membalas HTTP ${response.status}`);
    const html = await response.text();
    const item = extractItem(html);
    const video = item.video ?? {};
    const photos = imageUrls(item);
    const formats: MediaFormat[] = photos.length
      ? photos.map((url, index) => ({ type: 'image' as const, quality: 'Photo', label: `Foto ${index + 1}`, ext: 'jpg', url }))
      : videoFormats(video);
    const musicUrl = urlsFrom([item.music?.playUrl, item.music?.play_url, item.music?.url, video.music?.playUrl, video.music?.play_url])[0];
    if (musicUrl) formats.push({ type: 'audio', quality: 'MP3', label: 'Audio', ext: 'mp3', url: musicUrl });
    if (!formats.length) throw new AppError(404, 'MEDIA_NOT_FOUND', 'URL media tidak ditemukan pada halaman TikTok');
    const author = item.author;
    const username = typeof author === 'string' ? author : author?.uniqueId ?? author?.unique_id ?? author?.username ?? item.authorMeta?.name;
    const thumbnail = urlsFrom([video.originCover, video.origin_cover, video.cover, item.originCover, item.cover, video.dynamicCover])[0] ?? photos[0] ?? null;
    const description = String(item.desc ?? item.description ?? item.title ?? '').slice(0, 2000);
    return {
      platform: 'tiktok',
      title: (description || 'TikTok').slice(0, 200),
      description,
      author: username ? `@${username}` : null,
      thumbnail,
      duration: number(video.duration ?? item.duration) ?? null,
      id: String(item.id ?? item.itemId ?? item.item_id ?? ''),
      views: number(item.stats?.playCount ?? item.stats?.play_count) ?? null,
      formats,
    };
  } catch (error: any) {
    if (error?.name === 'AbortError' || error?.name === 'TimeoutError') throw new AppError(504, 'TIKTOK_TIMEOUT', 'TikTok terlalu lama merespons, coba lagi nanti');
    throw error;
  } finally { clearTimeout(timer); }
}

// Backward-compatible alias for existing controller/tests and integrations.
export const download = resolveTikTok;
