import { aio } from '../Downloader/aio.ts';
import { omdown } from '../Downloader/omdown.ts';
import { mediafire } from '../Downloader/mediafire.ts';
import { soundcloud } from '../Downloader/soundcloud.ts';
import { searchPins } from '../Search/pinsearch.ts';
import { search as stickerSearch, getPack } from '../Tools/stickerly.ts';

export interface ScrapeEndpoint {
  category: string;
  categoryName: string;
  module: string;
  method: 'GET';
  path: string;
  description: string;
  params: Array<{ name: string; in: 'query'; required: boolean; type: string; placeholder?: string }>;
  sample: Record<string, unknown>;
  run: (params: Record<string, unknown>) => Promise<unknown>;
}
const urlParam = [{ name: 'url', in: 'query' as const, required: true, type: 'string', placeholder: 'https://...' }];
const queryParam = [{ name: 'q', in: 'query' as const, required: true, type: 'string' }];
const packParam = [{ name: 'id', in: 'query' as const, required: true, type: 'string' }];
const entry = (
  category: string, module: string, path: string, description: string,
  run: (params: Record<string, unknown>) => Promise<unknown>,
  params: ScrapeEndpoint['params'] = urlParam,
  sample: Record<string, unknown> = { success: true, title: 'Example', downloads: [] },
): ScrapeEndpoint => ({
  category: category.toLowerCase(), categoryName: category, module, method: 'GET', path, description, params, sample, run,
});

const platforms = [
  ['tiktok', 'TikTok'], ['instagram', 'Instagram'], ['facebook', 'Facebook'],
  ['snackvideo', 'SnackVideo'], ['pinedrama', 'PineDrama'], ['kuaishou', 'Kuaishou'],
  ['rednote', 'RedNote'], ['youtube', 'YouTube'], ['threads', 'Threads'],
  ['capcut', 'CapCut'], ['spotify', 'Spotify'], ['twitter', 'Twitter / X'],
  ['mangadex', 'MangaDex'], ['duoyin', 'Douyin'],
] as const;

export const scrapeEndpoints: ScrapeEndpoint[] = [
  entry('Downloader', 'Downloader/aio', '/aio/downloader', 'Universal downloader dengan fallback provider', async (p) => aio(String(p.url ?? ''))),
  ...platforms.map(([slug, name]) => entry(
    'Downloader', 'Downloader/omdown', `/${slug}/downloader`, `Download media dari ${name} melalui OMDown`,
    async (p) => omdown(slug, String(p.url ?? '')),
  )),
  entry('Downloader', 'Downloader/mediafire', '/mediafire/downloader', 'Mengambil tautan unduhan langsung MediaFire', async (p) => mediafire(String(p.url))),
  entry('Downloader', 'Downloader/soundcloud', '/soundcloud/downloader', 'Mengambil informasi track dan stream SoundCloud', async (p) => soundcloud(String(p.url))),
  entry('Search', 'Search/pinsearch', '/pinterest/search', 'Mencari pin publik di Pinterest', async (p) => searchPins(String(p.q), Math.min(50, Math.max(1, Number(p.limit) || 25))), [
    ...queryParam, { name: 'limit', in: 'query', required: false, type: 'number' },
  ], { success: true, query: 'wallpaper', total: 0, data: [] }),
  entry('Tools', 'Tools/stickerly', '/stickerly/search', 'Mencari paket stiker publik Sticker.ly', async (p) => stickerSearch(String(p.q), { size: Math.min(50, Math.max(1, Number(p.limit) || 15)) }), [
    ...queryParam, { name: 'limit', in: 'query', required: false, type: 'number' },
  ], { success: true, data: [] }),
  entry('Tools', 'Tools/stickerly', '/stickerly/pack', 'Mengambil seluruh stiker dari sebuah paket Sticker.ly', async (p) => getPack(String(p.id)), packParam, { success: true, stickers: [] }),
];

export const scrapeRouteKeys = new Set(scrapeEndpoints.map((e) => `${e.method} /api${e.path}`));
export function scrapeCategories() {
  const categories = new Map<string, { id: string; name: string; builtin: true; endpoints: ScrapeEndpoint[] }>();
  for (const endpoint of scrapeEndpoints) {
    if (!categories.has(endpoint.category)) categories.set(endpoint.category, {
      id: endpoint.category, name: endpoint.categoryName, builtin: true, endpoints: [],
    });
    categories.get(endpoint.category)!.endpoints.push(endpoint);
  }
  return [...categories.values()];
}
