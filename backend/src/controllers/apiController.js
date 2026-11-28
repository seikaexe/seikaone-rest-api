import { catalogRepository } from '../services/catalogRepository.js';
import { snapshot } from '../services/statsService.js';
import { buildOpenApi } from '../services/openapi.js';
import { allPlans } from '../services/plans.js';
import { getDb } from '../services/store.js';
import { scrapeEndpoints, scrapeCategories } from '../scrape/endpoints.js';
import { env } from '../config/env.js';

const startedAt = Date.now();

export const health = (_req, res) => {
  res.json({ status: 'ok', uptimeSeconds: Math.round((Date.now() - startedAt) / 1000), time: new Date().toISOString() });
};

// Endpoint = hanya route scraper (folder scrape/). Dikelompokkan per kategori untuk halaman Docs.
export const getDocs = (_req, res) => {
  const categories = scrapeCategories().map((c) => ({
    ...c,
    endpoints: scrapeEndpoints
      .filter((e) => e.category === c.id)
      .map(({ method, path, description, params, sample }) => ({ method, path: `/api${path}`, description, params, sample })),
  }));
  res.json({ docs: catalogRepository.docs(), faq: catalogRepository.faq(), categories });
};

export const getStats = (_req, res) => {
  const db = getDb();
  res.json({
    ...snapshot(),
    registeredUsers: db.users.length,
    activeKeys: db.keys.filter((k) => !k.revokedAt).length,
    keyedRequestsTotal: db.users.reduce((s, u) => s + (u.usage?.total ?? 0), 0),
    endpoints: scrapeEndpoints.length,
    categories: scrapeCategories().length,
  });
};

export const getOpenApi = (_req, res) => res.json(buildOpenApi(env.siteUrl));

export const getChangelog = (_req, res) => res.json({ changelog: catalogRepository.changelog() });

export const getPlans = (_req, res) => {
  res.json({
    plans: allPlans(),
    compare: catalogRepository.planCompare(),
    faq: catalogRepository.planFaq(),
    addons: catalogRepository.addons(),
    buyContactUrl: env.buyContactUrl || null,
    note: catalogRepository.plansNote() || 'Request limit diperbarui setiap hari sesuai paket yang aktif. Total request bersifat kumulatif dan tidak akan direset.',
  });
};
