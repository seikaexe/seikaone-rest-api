// Scraper Owens AIO (owens.my.id/aio), dipakai endpoint /aio/downloader
const BASE_URL = 'https://owens.my.id/aio';
const API_URL = `${BASE_URL}/api.php`;
const PROXY_KEY = 'aiokey151';

const HEADERS: Record<string, string> = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
  'X-Requested-With': 'fetch',
  Accept: 'application/json',
  Referer: `${BASE_URL}/`,
};

export interface AioMedia { type: string; quality: string; ext: string; size: number | null; url: string }
export interface AioResult {
  success: true;
  title: string;
  source: string;
  thumbnail: string | null;
  duration: number;
  durationFormatted: string;
  video: string | null;
  audio: string | null;
  medias: AioMedia[];
}

/** Format detik ke jam:menit:detik */
export function formatDuration(sec: number | string | null | undefined): string {
  const s = Math.floor(Number(sec) || 0);
  if (s <= 0) return '-';
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  const mm = String(m).padStart(2, '0');
  const ss = String(rem).padStart(2, '0');
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

/** URL unduhan lewat proxy Owens (untuk link langsung yang terhambat CORS/hotlink) */
export function getProxyDownloadUrl(mediaUrl: string, filename = 'video.mp4'): string {
  if (!mediaUrl) return '';
  return `${API_URL}?dl=1&key=${encodeURIComponent(PROXY_KEY)}&url=${encodeURIComponent(mediaUrl)}&name=${encodeURIComponent(filename)}`;
}

/** Ambil metadata dan tautan unduhan media dari link media sosial */
export async function owensAio(targetUrl: string): Promise<AioResult> {
  const url = String(targetUrl ?? '').trim();
  if (!url) throw new TypeError('URL target tidak boleh kosong');

  const res = await fetch(`${API_URL}?url=${encodeURIComponent(url)}`, { method: 'GET', headers: HEADERS, signal: AbortSignal.timeout(30_000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}: gagal menghubungi server Owens AIO`);

  const json = (await res.json().catch(() => null)) as Record<string, any> | null;
  if (!json) throw new Error('Respons server bukan JSON yang valid');
  if (!json.success || !json.data) throw new Error(String(json.error || 'Media tidak ditemukan atau link belum didukung'));

  const data = json.data as Record<string, any>;
  return {
    success: true,
    title: data.title || 'Untitled Media',
    source: data.source || 'Social Media',
    thumbnail: data.thumbnail || null,
    duration: Number(data.duration) || 0,
    durationFormatted: formatDuration(data.duration),
    video: data.video || null,
    audio: data.audio || null,
    medias: Array.isArray(data.medias) ? (data.medias as AioMedia[]) : [],
  };
}
