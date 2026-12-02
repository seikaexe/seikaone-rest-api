import type { Request, Response } from 'express';
import { z } from 'zod';
import { currentUser } from '../middleware/auth.ts';
import { AppError } from '../services/errors.ts';
import * as admin from '../services/admin.ts';
import { getDb } from '../services/store.ts';

const parse = <S extends z.ZodTypeAny>(schema: S, body: unknown): z.infer<S> => {
  const r = schema.safeParse(body ?? {});
  if (!r.success) throw new AppError(400, 'VALIDATION_ERROR', r.error.issues[0]?.message || 'Input tidak valid', r.error.flatten().fieldErrors);
  return r.data;
};

const str = (v: unknown) => (typeof v === 'string' ? v : '');
const int = (v: unknown, d: number) => { const n = Number.parseInt(String(v), 10); return Number.isFinite(n) && n > 0 ? n : d; };

export const overview = (_req: Request, res: Response) => res.json(admin.overview());

export const traffic = (_req: Request, res: Response) => res.json(admin.traffic());

export const users = (req: Request, res: Response) =>
  res.json(admin.listUsers({ q: str(req.query.q).slice(0, 80), plan: str(req.query.plan).slice(0, 30), status: str(req.query.status), page: int(req.query.page, 1) }));

const patchSchema = z.object({
  plan: z.string().trim().min(1).max(30).optional(),
  days: z.number().int().min(1, 'Masa aktif minimal 1 hari').max(3650).nullable().optional(),
  banned: z.boolean().optional(),
}).strict().refine((o) => Object.keys(o).length > 0, 'Tidak ada perubahan');
export const updateUser = (req: Request, res: Response) => res.json({ user: admin.updateUser(currentUser(req), req.params.id as string, parse(patchSchema, req.body)) });

export const deleteUser = (req: Request, res: Response) => res.json(admin.deleteUser(currentUser(req), req.params.id as string));

export const orders = (req: Request, res: Response) =>
  res.json(admin.listOrders({ status: str(req.query.status), q: str(req.query.q).slice(0, 80), page: int(req.query.page, 1) }));

export const feedback = (_req: Request, res: Response) => {
  const db = getDb();
  const byId = new Map(db.users.map((u) => [u.id, u]));
  const items = [...db.feedback].reverse().slice(0, 300);
  // Foto profil dikirim sekali per user (bukan per pesan) supaya respons tetap kecil.
  const avatars: Record<string, string> = {};
  for (const f of items) { const a = byId.get(f.userId)?.avatar; if (a) avatars[f.userId] = a; }
  res.json({ feedback: items.map((f) => ({ ...f, email: byId.get(f.userId)?.email ?? '-' })), avatars });
};
