import type { Request, RequestHandler, Response } from 'express';
import { AppError } from '../services/errors.ts';
import type { ScrapeEndpoint } from '../scrape/Route/endpoints.ts';

// Satu controller untuk semua endpoint scraper: cek parameter wajib, jalankan scraper, bungkus galat provider.
export const scrapeHandler = (e: ScrapeEndpoint): RequestHandler => async (req: Request, res: Response) => {
  const query: Record<string, string> = {};
  for (const p of e.params) {
    const raw = req.query[p.name];
    const value = typeof raw === 'string' ? raw.trim() : '';
    if (p.required && !value) throw new AppError(400, 'VALIDATION_ERROR', `Parameter ${p.name} wajib diisi`);
    query[p.name] = value;
  }
  try {
    res.json(await e.run(query));
  } catch (error) {
    if (error instanceof AppError) throw error;
    console.error(`[scrape:${e.module}]`, error instanceof Error ? error.message : 'unknown error');
    throw new AppError(502, 'SCRAPER_ERROR', 'Sumber data sedang tidak dapat memproses permintaan ini, coba lagi nanti');
  }
};
