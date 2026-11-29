import type { EndpointParam } from '../types.ts';

// Daftar endpoint. Hanya modul di folder scrape/ yang dihitung sebagai endpoint; route lain
// (akun, API key, dashboard, aksi tombol di UI) adalah fungsi biasa dan tidak dicantumkan di sini.
// Untuk menambah endpoint: buat modul scraper baru di folder ini, lalu daftarkan di bawah.
const URL_EX = 'https://vt.tiktok.com/ZSsfKen1k/';

export interface ScrapeEndpoint {
  category: string;
  categoryName: string;
  module: string;
  handler: string;
  method: 'GET' | 'POST';
  path: string;
  description: string;
  params: EndpointParam[];
  sample: Record<string, unknown>;
}

export const scrapeEndpoints: ScrapeEndpoint[] = [
  {
    category: 'downloader', categoryName: 'Downloader', module: 'tiktok', handler: 'tiktok',
    method: 'GET', path: '/v1/tiktok/downloader',
    description: 'url (wajib): URL video/foto TikTok. Data diambil langsung dari halaman TikTok tanpa provider API pihak ketiga.',
    params: [
      { name: 'url', in: 'query', required: true, type: 'string', placeholder: URL_EX },
    ],
    sample: { success: true, platform: 'tiktok', source: URL_EX, type: 'video', title: '...', author: '@user', thumbnail: 'https://...', duration: 15, formats: [{ type: 'video', quality: '1080p', label: 'MP4 1080p', ext: 'mp4', url: 'https://...' }], media: { video: 'https://...', videoWatermark: null, images: [], audio: null } },
  },
];

export const scrapeRouteKeys = new Set(scrapeEndpoints.map((e) => `${e.method} /api${e.path}`));
export const scrapeCategories = () => [...new Map(scrapeEndpoints.map((e) => [e.category, e.categoryName])).entries()].map(([id, name]) => ({ id, name }));
