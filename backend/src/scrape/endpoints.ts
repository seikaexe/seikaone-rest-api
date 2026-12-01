import type { EndpointParam } from '../types.ts';

const URL_EX = 'https://www.tiktok.com/@user/video/1234567890';
export interface ScrapeEndpoint {
  category: string; categoryName: string; module: string; handler: string;
  method: 'GET' | 'POST'; path: string; description: string; params: EndpointParam[]; sample: Record<string, unknown>;
}

const platforms = [
  ['instagram', 'Instagram', 'Mengambil video Reels, unggahan video, atau konten Instagram dari tautan publik.'],
  ['facebook', 'Facebook', 'Memproses tautan video Facebook, termasuk video publik dan Reels yang dapat diakses.'],
  ['snackvideo', 'SnackVideo', 'Mengambil media dari tautan video SnackVideo yang dibagikan.'],
  ['pinedrama', 'PineDrama', 'Memproses tautan episode atau cuplikan video PineDrama yang tersedia.'],
  ['kuaishou', 'Kuaishou', 'Mengambil media dari tautan video Kuaishou yang dapat diakses publik.'],
  ['rednote', 'RedNote', 'Memproses tautan catatan RedNote dan mengambil media video yang tersedia.'],
  ['youtube', 'YouTube', 'Mengambil informasi dan pilihan format media dari tautan video YouTube.'],
  ['threads', 'Threads', 'Memproses tautan unggahan Threads untuk mengambil media yang disertakan.'],
  ['capcut', 'CapCut', 'Mengambil hasil video dari tautan template atau proyek publik CapCut.'],
  ['spotify', 'Spotify', 'Membaca metadata konten Spotify dari tautan lagu, album, atau playlist.'],
  ['twitter', 'Twitter / X', 'Mengambil media video atau gambar yang dilampirkan pada unggahan Twitter / X.'],
  ['mangadex', 'MangaDex', 'Mengambil informasi manga dan chapter dari tautan MangaDex.'],
  ['duoyin', 'Douyin', 'Memproses tautan video Douyin dan mengambil media yang tersedia.'],
] as const;

export const scrapeEndpoints: ScrapeEndpoint[] = [
  { category: 'downloader', categoryName: 'Downloader', module: 'aio', handler: 'aioFallback', method: 'GET', path: '/aio/downloader',
    description: 'url (wajib): URL publik; diproses melalui VideoDownloadTools dengan fallback GetDL dan Vidssave',
    params: [{ name: 'url', in: 'query', required: true, type: 'string', placeholder: 'https://...' }],
    sample: { success: true, provider: 'VideoDownloadTools', platform: 'YouTube', title: '...', formats: [] } },
  { category: 'downloader', categoryName: 'Downloader', module: 'aio', handler: 'aio', method: 'GET', path: '/tiktok/downloader',
    description: 'url (wajib): tautan konten TikTok yang akan diproses',
    params: [{ name: 'url', in: 'query', required: true, type: 'string', placeholder: URL_EX }],
    sample: { success: true, platform: 'TikTok', title: '...', formats: [] } },
  ...platforms.map(([slug, name, description]) => ({
    category: 'downloader', categoryName: 'Downloader', module: 'aio', handler: 'aio', method: 'GET' as const,
    path: `/${slug}/downloader`, description: `url (wajib): ${description}`,
    params: [{ name: 'url', in: 'query' as const, required: true, type: 'string', placeholder: `https://...` }],
    sample: { success: true, platform: name, title: '...', formats: [] },
  })),
];

export const scrapeRouteKeys = new Set(scrapeEndpoints.map((e) => `${e.method} /api${e.path}`));
export const scrapeCategories = () => [...new Map(scrapeEndpoints.map((e) => [e.category, e.categoryName])).entries()].map(([id, name]) => ({ id, name }));
