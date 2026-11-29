import type { Request, Response } from 'express';
// Endpoint kustom buatan Owner: CRUD (dashboard) + eksekusi runtime (/api/<path>).
import * as ce from '../services/customEndpoints.ts';
import { plainParams } from '../services/customCode.ts';
import { AppError } from '../services/errors.ts';
import { canonicalCategoryName, categoryChoices } from '../services/endpointCatalog.ts';

/* ================= Admin (khusus Owner) ================= */
export const adminList = (_req: Request, res: Response) => res.json({ endpoints: ce.listCustomEndpoints({ withCode: true }), categories: categoryChoices() });
// Nama kategori yang sudah ada (bawaan/kustom) dipakai apa adanya, jadi endpoint baru otomatis masuk ke kategori itu di Docs.
const withCanonicalCategory = (body: any) => (body && typeof body.categoryName === 'string' && body.categoryName.trim()
  ? { ...body, categoryName: canonicalCategoryName(body.categoryName) } : body);
export const adminCreate = (req: Request, res: Response) => res.status(201).json({ endpoint: ce.createCustomEndpoint(withCanonicalCategory(req.body)) });
export const adminUpdate = (req: Request, res: Response) => res.json({ endpoint: ce.updateCustomEndpoint(req.params.id, withCanonicalCategory(req.body)) });
export const adminDelete = (req: Request, res: Response) => res.json({ endpoint: ce.deleteCustomEndpoint(req.params.id) });
// Tes kode dari form sebelum disimpan (mode code). Tidak membuat endpoint dan tidak menghitung kuota.
export const adminTest = async (req: Request, res: Response) => res.json(await ce.testCode(req.body ?? {}));

/* ================= Publik: daftar ringkas untuk dokumentasi ================= */
export const publicList = (_req: Request, res: Response) => res.json({ endpoints: ce.publicCustomEndpoints() });

/* ================= Eksekusi: ALL /api/<path> kustom (wajib X-API-Key) ================= */
const UPSTREAM_TIMEOUT_MS = 10_000;

export async function run(req: Request, res: Response) {
  const path = `/${req.params[0] || ''}`.replace(/\/+$/, '') || '/';
  const def = ce.findCustomEndpoint(req.method, path);
  if (!def) throw new AppError(404, 'NOT_FOUND', 'Endpoint tidak ditemukan atau sedang nonaktif.');

  const vars = ce.collectParams(def, req);

  if (def.mode === 'code') {
    const { query, body, params } = plainParams(req, vars);
    const { result } = await ce.runCode(ce.codeSource(def), { params, query, body });
    return res.json(ce.wrapResult(result));
  }

  if (def.mode === 'fetch') {
    const url = ce.buildFetchUrl(def, vars);
    let r: globalThis.Response;
    try {
      r = await fetch(url, { method: def.fetch?.method, signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS) });
    } catch (e: any) {
      const timeout = e?.name === 'TimeoutError' || e?.name === 'AbortError';
      throw new AppError(timeout ? 504 : 502, timeout ? 'UPSTREAM_TIMEOUT' : 'UPSTREAM_ERROR', timeout ? 'Upstream tidak merespons tepat waktu.' : 'Tidak dapat terhubung ke upstream.');
    }
    const text = await r.text();
    let data: unknown;
    try { data = text ? JSON.parse(text) : null; } catch { data = text; }
    if (!r.ok) throw new AppError(502, 'UPSTREAM_ERROR', `Upstream membalas status ${r.status}.`, data);
    return res.json({ success: true, status: r.status, data });
  }

  return res.json(ce.renderStaticResponse(def, vars));
}
