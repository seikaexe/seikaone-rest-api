// Satu sumber daftar endpoint + kategori untuk Docs, Dashboard, Stats, dan OpenAPI:
// endpoint bawaan (scrape/endpoints.ts) digabung dengan endpoint kustom buatan Owner yang aktif.
// Kategori dikenali dari NAMA (tanpa beda huruf besar/kecil): custom endpoint dengan nama kategori yang sama
// dengan kategori yang sudah ada otomatis masuk ke kategori itu, tidak membuat kategori ganda.
import { scrapeEndpoints } from '../scrape/Route/endpoints.ts';
import { listCustomEndpoints } from './customEndpoints.ts';
import type { EndpointParam } from '../types.ts';

export interface CatalogEndpoint {
  method: string;
  path: string;
  description: string;
  params: EndpointParam[];
  sample: Record<string, unknown>;
  custom?: boolean;
  disabled?: boolean;
}
export interface EndpointCategory { id: string; name: string; builtin: boolean; endpoints: CatalogEndpoint[] }

export const categoryKey = (name: unknown) => String(name ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
const slug = (name: unknown) => categoryKey(name).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'lainnya';

// includeDisabled: untuk pilihan kategori di dashboard Owner (kategori dari endpoint nonaktif tetap muncul).
export function endpointCategories({ includeDisabled = false }: { includeDisabled?: boolean } = {}): EndpointCategory[] {
  const map = new Map<string, EndpointCategory>();
  const bucket = (name: string, id: string, builtin: boolean): EndpointCategory => {
    const k = categoryKey(name);
    let b = map.get(k);
    if (!b) { b = { id, name, builtin, endpoints: [] }; map.set(k, b); }
    return b;
  };

  for (const e of scrapeEndpoints) {
    bucket(e.categoryName, e.category, true).endpoints.push({
      method: e.method, path: `/api${e.path}`, description: e.description, params: e.params, sample: e.sample,
    });
  }

  const customs = listCustomEndpoints().filter((c) => includeDisabled || c.enabled).sort((a, b) => (a.createdAt > b.createdAt ? 1 : -1));
  for (const c of customs) {
    const cat = bucket(c.categoryName, `custom-${slug(c.categoryName)}`, false);
    cat.endpoints.push({
      method: c.method,
      path: `/api${c.path}`,
      description: c.description || `Endpoint ${c.method} /api${c.path}`,
      params: c.params.map(({ name, in: where, required, type, placeholder }) => ({ name, in: where, required, type, placeholder })),
      sample: c.mode === 'static' ? { success: true, ...(c.response ?? {}) } : { success: true },
      custom: true,
      ...(c.enabled ? {} : { disabled: true }),
    });
  }
  return [...map.values()];
}

export const endpointCount = () => endpointCategories().reduce((n, c) => n + c.endpoints.length, 0);
export const categoryCount = () => endpointCategories().length;

// Untuk form Owner: kategori yang sudah ada (bawaan + kustom) beserta jumlah endpoint-nya.
export const categoryChoices = () => endpointCategories({ includeDisabled: true }).map((c) => ({ id: c.id, name: c.name, builtin: c.builtin, count: c.endpoints.length }));

// Nama kategori yang sudah ada dipakai apa adanya (huruf besar/kecil mengikuti yang lama).
export function canonicalCategoryName(name: unknown): string {
  const k = categoryKey(name);
  const hit = endpointCategories({ includeDisabled: true }).find((c) => categoryKey(c.name) === k);
  return hit ? hit.name : String(name).trim().replace(/\s+/g, ' ');
}
