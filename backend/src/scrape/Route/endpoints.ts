// Daftar endpoint scraper. Kategori diambil dari NAMA FOLDER di scrape/ (Downloader, Search, Tools, dst),
// jadi menambah folder baru + entri di bawah otomatis memunculkan kategori baru di Docs, Dashboard, dan OpenAPI.
import type { EndpointParam } from '../../types.ts';
import { AppError } from '../../services/errors.ts';
import { OmdownScraper } from '../Downloader/omdown.ts';
import { resolveAio } from '../Downloader/aioFallback.ts';
import { mediafire } from '../Downloader/mediafire.ts';
import { soundcloud } from '../Downloader/soundcloud.ts';
import { searchPins } from '../Search/pinsearch.ts';
import { search as stickerSearch, getPack } from '../Tools/stickerly.ts';

type Folder = 'Downloader' | 'Search' | 'Tools';
export type ScrapeRun = (query: Record<string, string>) => Promise<Record<string, unknown>>;
export interface ScrapeEndpoint {
  category: string; categoryName: string; module: string;
  method: 'GET'; path: string; description: string; params: EndpointParam[]; sample: Record<string, unknown>;
  run: ScrapeRun;
}

const urlParam = (placeholder = 'https://...'): EndpointParam => ({ name: 'url', in: 'query', required: true, type: 'string', placeholder });
const qParam = (placeholder: string): EndpointParam => ({ name: 'q', in: 'query', required: true, type: 'string', placeholder });
const numParam = (name: string, placeholder: string): EndpointParam => ({ name, in: 'query', required: false, type: 'number', placeholder });

function entry(folder: Folder, file: string, e: Omit<ScrapeEndpoint, 'category' | 'categoryName' | 'module' | 'method'>): ScrapeEndpoint {
  return { category: folder.toLowerCase(), categoryName: folder, module: `${folder}/${file}`, method: 'GET', ...e };
}

// ---- Downloader / omdown.ts: 14 platform (TikTok + 13 lainnya) ----
const OMDOWN: [slug: string, name: string, hosts: string[], example: string, description: string][] = [
  ['tiktok', 'TikTok', ['tiktok.com'], 'https://www.tiktok.com/@user/video/1234567890', 'tautan konten TikTok yang akan diproses'],
  ['instagram', 'Instagram', ['instagram.com'], 'https://www.instagram.com/reel/xxxx/', 'Mengambil video Reels, unggahan video, atau konten Instagram dari tautan publik'],
  ['facebook', 'Facebook', ['facebook.com', 'fb.watch'], 'https://www.facebook.com/watch/?v=123', 'Memproses tautan video Facebook, termasuk video publik dan Reels yang dapat diakses'],
  ['snackvideo', 'SnackVideo', ['snackvideo.com'], 'https://www.snackvideo.com/@user/video/123', 'Mengambil media dari tautan video SnackVideo yang dibagikan'],
  ['pinedrama', 'PineDrama', ['tiktok.com'], 'https://www.tiktok.com/@user/video/1234567890', 'Memproses tautan episode atau cuplikan video PineDrama yang tersedia'],
  ['kuaishou', 'Kuaishou', ['kuaishou.com', 'gifshow.com'], 'https://www.kuaishou.com/short-video/xxxx', 'Mengambil media dari tautan video Kuaishou yang dapat diakses publik'],
  ['rednote', 'RedNote', ['xiaohongshu.com', 'xhslink.com'], 'https://www.xiaohongshu.com/explore/xxxx', 'Memproses tautan catatan RedNote dan mengambil media video yang tersedia'],
  ['youtube', 'YouTube', ['youtube.com', 'youtu.be'], 'https://www.youtube.com/watch?v=xxxx', 'Mengambil informasi dan pilihan format media dari tautan video YouTube'],
  ['threads', 'Threads', ['threads.net', 'threads.com'], 'https://www.threads.net/@user/post/xxxx', 'Memproses tautan unggahan Threads untuk mengambil media yang disertakan'],
  ['capcut', 'CapCut', ['capcut.com'], 'https://www.capcut.com/template-detail/xxxx', 'Mengambil hasil video dari tautan template atau proyek publik CapCut'],
  ['spotify', 'Spotify', ['spotify.com'], 'https://open.spotify.com/track/xxxx', 'Membaca metadata konten Spotify dari tautan lagu, album, atau playlist'],
  ['twitter', 'Twitter / X', ['x.com', 'twitter.com'], 'https://x.com/user/status/123', 'Mengambil media video atau gambar yang dilampirkan pada unggahan Twitter / X'],
  ['mangadex', 'MangaDex', ['mangadex.org'], 'https://mangadex.org/chapter/xxxx', 'Mengambil informasi manga dan chapter dari tautan MangaDex'],
  ['duoyin', 'Douyin', ['douyin.com'], 'https://www.douyin.com/video/123', 'Memproses tautan video Douyin dan mengambil media yang tersedia'],
];

function checkedUrl(raw: string, hosts: string[], platform: string): URL {
  if (!raw || raw.length > 2048) throw new AppError(400, 'INVALID_URL', 'Parameter url wajib diisi dan maksimal 2048 karakter');
  let u: URL;
  try { u = new URL(raw); } catch { throw new AppError(400, 'INVALID_URL', 'URL tidak valid'); }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') throw new AppError(400, 'INVALID_URL', 'URL harus menggunakan HTTP atau HTTPS');
  if (!hosts.some((h) => u.hostname === h || u.hostname.endsWith(`.${h}`))) throw new AppError(400, 'PLATFORM_MISMATCH', `URL bukan berasal dari ${platform}`);
  return u;
}

const omdownEndpoints = OMDOWN.map(([slug, name, hosts, example, description]) => entry('Downloader', 'omdown', {
  path: `/${slug}/downloader`,
  description: `url (wajib): ${description}`,
  params: [urlParam(example)],
  sample: { success: true, platform: name, title: '...', formats: [] },
  run: async ({ url }) => {
    const parsed = checkedUrl(url ?? '', hosts, name);
    const scraper = new OmdownScraper({ baseUrl: 'https://www.omdown.site', locale: 'id', timeoutMs: 25_000, delayMs: 350 });
    const result = await scraper.resolve(parsed.href, name);
    return { success: true, ...result, platform: name, source: parsed.href };
  },
}));

export const scrapeEndpoints: ScrapeEndpoint[] = [
  // Downloader / aio.ts
  entry('Downloader', 'aio', {
    path: '/aio/downloader',
    description: 'url (wajib): URL publik dari berbagai platform; diproses lewat Owens AIO, dengan fallback VideoDownloadTools, GetDL, dan Vidssave',
    params: [urlParam()],
    sample: { success: true, provider: 'OwensAIO', platform: 'YouTube', title: '...', formats: [] },
    run: ({ url }) => resolveAio(url ?? ''),
  }),
  ...omdownEndpoints,
  entry('Downloader', 'mediafire', {
    path: '/mediafire/downloader',
    description: 'url (wajib): tautan file publik MediaFire, mengembalikan nama, ukuran, dan link unduhan langsung',
    params: [urlParam('https://www.mediafire.com/file/xxxx/nama.zip/file')],
    sample: { success: true, title: 'nama.zip', filename: 'nama.zip', size: '12.3 MB', downloads: [{ type: 'file', quality: 'Direct Download', url: 'https://download...' }] },
    run: async ({ url }) => ({ success: true, ...(await mediafire(url ?? '')) }),
  }),
  entry('Downloader', 'soundcloud', {
    path: '/soundcloud/downloader',
    description: 'url (wajib): tautan track SoundCloud, mengembalikan metadata dan link audio MP3',
    params: [urlParam('https://soundcloud.com/artist/track')],
    sample: { success: true, title: '...', artist: '...', audio: { quality: 'sq', format: 'MP3', url: 'https://...' } },
    run: async ({ url }) => {
      const u = checkedUrl(url ?? '', ['soundcloud.com', 'snd.sc'], 'SoundCloud');
      return { success: true, ...(await soundcloud(u.href)) };
    },
  }),
  // Search / pinsearch.ts
  entry('Search', 'pinsearch', {
    path: '/pinterest/search',
    description: 'q (wajib): kata kunci pencarian; limit (opsional): jumlah hasil 1 sampai 50, bawaan 25',
    params: [qParam('anime wallpaper'), numParam('limit', '25')],
    sample: { success: true, query: 'anime wallpaper', total: 1, data: [{ id: '123', title: '...', description: '...', url: 'https://www.pinterest.com/pin/123/', image: 'https://...' }] },
    run: ({ q, limit }) => {
      if (!q || q.length > 100) throw new AppError(400, 'VALIDATION_ERROR', 'Parameter q wajib diisi dan maksimal 100 karakter');
      const n = limit ? Number.parseInt(limit, 10) : 25;
      if (!Number.isInteger(n) || n < 1 || n > 50) throw new AppError(400, 'VALIDATION_ERROR', 'Parameter limit harus angka 1 sampai 50');
      return searchPins(q, n) as unknown as Promise<Record<string, unknown>>;
    },
  }),
  // Tools / stickerly.ts
  entry('Tools', 'stickerly', {
    path: '/stickerly/search',
    description: 'q (wajib): kata kunci sticker pack; size (opsional): jumlah hasil 1 sampai 50, bawaan 15',
    params: [qParam('anime'), numParam('size', '15')],
    sample: { success: true, total: 1, packs: [{ packId: '17KV4C', name: '...', authorName: '...', count: 20, isAnimated: false, shareUrl: 'https://sticker.ly/s/17KV4C', thumbnailUrl: 'https://...' }] },
    run: async ({ q, size }) => {
      if (!q || q.length > 100) throw new AppError(400, 'VALIDATION_ERROR', 'Parameter q wajib diisi dan maksimal 100 karakter');
      const n = size ? Number.parseInt(size, 10) : 15;
      if (!Number.isInteger(n) || n < 1 || n > 50) throw new AppError(400, 'VALIDATION_ERROR', 'Parameter size harus angka 1 sampai 50');
      const packs = await stickerSearch(q, { size: n });
      return { success: true, total: packs.length, packs };
    },
  }),
  entry('Tools', 'stickerly', {
    path: '/stickerly/pack',
    description: 'url (wajib): tautan sticker.ly/s/ID atau Pack ID, mengembalikan seluruh stiker dalam pack',
    params: [urlParam('https://sticker.ly/s/17KV4C')],
    sample: { success: true, packId: '17KV4C', name: '...', totalStickers: 1, stickers: [{ fileName: '1.webp', url: 'https://...', isAnimated: false }] },
    run: async ({ url }) => {
      if (!url || url.length > 300) throw new AppError(400, 'VALIDATION_ERROR', 'Parameter url wajib diisi');
      return { success: true, ...(await getPack(url)) };
    },
  }),
];

export const scrapeRouteKeys = new Set(scrapeEndpoints.map((e) => `${e.method} /api${e.path}`));
export const scrapeCategories = () => [...new Map(scrapeEndpoints.map((e) => [e.category, e.categoryName])).entries()].map(([id, name]) => ({ id, name }));
