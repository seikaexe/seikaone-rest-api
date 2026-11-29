import type { EndpointParam } from '../types.ts';

// Daftar endpoint. Hanya modul di folder scrape/ yang dihitung sebagai endpoint; route lain
// (akun, API key, dashboard, aksi tombol di UI) adalah fungsi biasa dan tidak dicantumkan di sini.
// Untuk menambah endpoint: buat modul scraper baru di folder ini, lalu daftarkan di bawah.
const URL_EX = 'https://www.tiktok.com/@user/video/1234567890';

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
    description: 'url (wajib): URL video TikTok yang akan diunduh',
    params: [
      { name: 'url', in: 'query', required: true, type: 'string', placeholder: URL_EX },
    ],
    sample: { success: true, source: URL_EX, type: 'video', title: '...', author: { username: 'user' }, media: { video: 'https://...', videoWatermark: 'https://...', images: [], audio: 'https://...' } },
  },
];

export const scrapeRouteKeys = new Set(scrapeEndpoints.map((e) => `${e.method} /api${e.path}`));
export const scrapeCategories = () => [...new Map(scrapeEndpoints.map((e) => [e.category, e.categoryName])).entries()].map(([id, name]) => ({ id, name }));
