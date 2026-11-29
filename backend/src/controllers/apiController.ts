import type { Request, Response } from 'express';
import { catalogRepository } from '../services/catalogRepository.ts';
import { snapshot } from '../services/statsService.ts';
import { buildOpenApi } from '../services/openapi.ts';
import { allPlans } from '../services/plans.ts';
import { getDb } from '../services/store.ts';
import { endpointCategories, endpointCount, categoryCount } from '../services/endpointCatalog.ts';
import { env } from '../config/env.ts';

const startedAt = Date.now();

export const health = (_req: Request, res: Response) => {
  res.json({ status: 'ok', uptimeSeconds: Math.round((Date.now() - startedAt) / 1000), time: new Date().toISOString() });
};

// Endpoint = route scraper bawaan + endpoint kustom Owner yang aktif, dikelompokkan per kategori untuk halaman Docs.
export const getDocs = (_req: Request, res: Response) => {
  const categories = endpointCategories().map(({ id, name, endpoints }) => ({ id, name, endpoints }));
  res.json({ docs: catalogRepository.docs(), faq: catalogRepository.faq(), categories });
};

export const getStats = (_req: Request, res: Response) => {
  const db = getDb();
  // Total request dan success rate dihitung dari database (permanen, dipakai semua instance),
  // bukan dari counter in-memory yang berbeda di tiap instance dan reset saat restart
  const keyedRequestsTotal = db.users.reduce((s, u) => s + (u.usage?.total ?? 0), 0);
  const errorsTotal = db.users.reduce((s, u) => s + (u.usage?.errors ?? 0), 0);
  res.json({
    ...snapshot(),
    totalRequests: keyedRequestsTotal,
    successRate: keyedRequestsTotal ? Math.round(((keyedRequestsTotal - errorsTotal) / keyedRequestsTotal) * 1000) / 10 : null,
    errorsTotal,
    registeredUsers: db.users.length,
    activeKeys: db.keys.filter((k) => !k.revokedAt).length,
    keyedRequestsTotal,
    endpoints: endpointCount(),
    categories: categoryCount(),
  });
};

export const getOpenApi = (_req: Request, res: Response) => res.json(buildOpenApi(env.siteUrl));

export const getChangelog = (_req: Request, res: Response) => res.json({ changelog: catalogRepository.changelog() });

export const getPlans = (_req: Request, res: Response) => {
  res.json({
    plans: allPlans(),
    compare: catalogRepository.planCompare(),
    faq: catalogRepository.planFaq(),
    addons: catalogRepository.addons(),
    buyContactUrl: env.buyContactUrl || null,
    note: catalogRepository.plansNote() || 'Request limit diperbarui setiap hari sesuai paket yang aktif, total request bersifat kumulatif dan tidak akan direset',
  });
};
