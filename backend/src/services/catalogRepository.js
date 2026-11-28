import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

// Adapter data: membaca shared/catalog.json (docs, FAQ, changelog, paket).
// Endpoint tidak ada di sini: endpoint hanya berasal dari folder scrape/ (lihat scrape/endpoints.js).
const here = path.dirname(fileURLToPath(import.meta.url));
const catalogPath = process.env.CATALOG_PATH || path.resolve(here, '../../../shared/catalog.json');
const catalog = JSON.parse(readFileSync(catalogPath, 'utf8'));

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
