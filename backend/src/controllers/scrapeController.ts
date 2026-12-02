import type { Request, RequestHandler, Response } from 'express';
import { AppError } from '../services/errors.ts';
import type { ScrapeEndpoint } from '../scrape/Route/endpoints.ts';

// Satu controller untuk semua endpoint scraper: validasi parameter dan normalisasi error provider.
export const scrapeHandler = (endpoint: ScrapeEndpoint): RequestHandler => async (req: Request, res: Response) => {
  const query: Record<string, string> = {};
  for (const param of endpoint.params) {
    const raw = req.query[param.name];
    const value = typeof raw === 'string' ? raw.trim() : '';
    if (param.required && !value) {
      throw new AppError(400, 'VALIDATION_ERROR', `Parameter ${param.name} wajib diisi`);
    }
    query[param.name] = value;
  }
  try {
    res.json(await endpoint.run(query));
  } catch (error) {
    if (error instanceof AppError) throw error;
    console.error(`[scrape:${endpoint.module}]`, error instanceof Error ? error.message : 'unknown error');
    throw new AppError(502, 'SCRAPER_ERROR', 'Sumber data sedang tidak dapat memproses permintaan ini, coba lagi nanti');
  }
};
