import type { EndpointParam } from '../types.ts';

const URL_EX = 'https://www.tiktok.com/@user/video/1234567890';
export interface ScrapeEndpoint {
  category: string; categoryName: string; module: string; handler: string;
  method: 'GET' | 'POST'; path: string; description: string; params: EndpointParam[]; sample: Record<string, unknown>;
}

const platforms = [
  ['instagram', 'Instagram'], ['facebook', 'Facebook'], ['snackvideo', 'SnackVideo'],
  ['pinedrama', 'PineDrama'], ['kuaishou', 'Kuaishou'], ['rednote', 'RedNote'],
  ['youtube', 'YouTube'], ['threads', 'Threads'], ['capcut', 'CapCut'],
  ['spotify', 'Spotify'], ['twitter', 'Twitter / X'], ['mangadex', 'MangaDex'], ['duoyin', 'Douyin'],
] as const;

export const scrapeEndpoints: ScrapeEndpoint[] = [
  { category: 'downloader', categoryName: 'Downloader', module: 'aio', handler: 'aio', method: 'GET', path: '/v1/tiktok/downloader',
    description: 'url (wajib): tautan konten TikTok yang akan diproses',
    params: [{ name: 'url', in: 'query', required: true, type: 'string', placeholder: URL_EX }],
    sample: { success: true, platform: 'TikTok', title: '...', formats: [] } },
  ...platforms.map(([slug, name]) => ({
    category: 'downloader', categoryName: 'Downloader', module: 'aio', handler: 'aio', method: 'GET' as const,
    path: `/v1/${slug}/downloader`, description: `url (wajib): tautan konten ${name} yang akan diproses menggunakan layanan OMDown`,
    params: [{ name: 'url', in: 'query' as const, required: true, type: 'string', placeholder: `https://...` }],
    sample: { success: true, platform: name, title: '...', formats: [] },
  })),
];

export const scrapeRouteKeys = new Set(scrapeEndpoints.map((e) => `${e.method} /api${e.path}`));
export const scrapeCategories = () => [...new Map(scrapeEndpoints.map((e) => [e.category, e.categoryName])).entries()].map(([id, name]) => ({ id, name }));
