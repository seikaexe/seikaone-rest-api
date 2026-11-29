import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import type { CatalogPlan } from '../types.ts';

type Entry = Record<string, any>;
export interface CatalogFile {
  docs: Entry[];
  faq: Entry[];
  changelog?: Entry[];
  plans?: CatalogPlan[];
  plansNote?: string;
  planCompare?: Entry[];
  planFaq?: Entry[];
  addons?: Entry[];
}

// Adapter data: membaca shared/catalog.json (docs, FAQ, changelog, paket).
// Endpoint tidak ada di sini: endpoint hanya berasal dari folder scrape/ (lihat scrape/endpoints.ts).
const here = path.dirname(fileURLToPath(import.meta.url));
const catalogPath = process.env.CATALOG_PATH || path.resolve(here, '../../../shared/catalog.json');
const catalog: CatalogFile = JSON.parse(readFileSync(catalogPath, 'utf8'));

export const catalogRepository = {
  docs: () => catalog.docs,
  faq: () => catalog.faq,
  changelog: () => catalog.changelog ?? [],
  plans: () => catalog.plans ?? [],
  plansNote: () => catalog.plansNote ?? '',
  planCompare: () => catalog.planCompare ?? [],
  planFaq: () => catalog.planFaq ?? [],
  addons: () => catalog.addons ?? [],
};
