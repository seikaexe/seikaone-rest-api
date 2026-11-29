import type { Request, Response } from 'express';
import { currentUser } from '../middleware/auth.ts';
import { z } from 'zod';
import { AppError } from '../services/errors.ts';
import * as orders from '../services/orders.ts';
import { gatewayConfigured, refFromWebhook } from '../services/paymentGateway.ts';

const orderSchema = z.object({ plan: z.string().trim().min(1).max(30), period: z.string().trim().min(1).max(20) }).strict();

export const create = async (req: Request, res: Response) => {
  const r = orderSchema.safeParse(req.body ?? {});
  if (!r.success) throw new AppError(400, 'VALIDATION_ERROR', 'Paket dan periode wajib diisi.');
  const order = await orders.createOrder(currentUser(req), r.data);
  res.status(201).json({ order: orders.publicOrder(order) });
};

export const list = (req: Request, res: Response) => res.json({ orders: orders.listOrders(currentUser(req)).map(orders.publicOrder) });

export const get = async (req: Request, res: Response) => res.json({ order: orders.publicOrder(await orders.getOrder(currentUser(req), req.params.id)) });

export const config = (_req: Request, res: Response) => res.json({ enabled: gatewayConfigured() });

// Publik, dipanggil gateway. Dijaga token rahasia di URL; isi body hanya penunjuk pesanan, status dicek ulang ke gateway.
export const webhook = async (req: Request, res: Response) => {
  if (!orders.webhookTokenValid(req.query.token)) throw new AppError(401, 'UNAUTHORIZED', 'Token webhook tidak valid.');
  const order = await orders.handleWebhook(refFromWebhook(req.body));
  res.json({ ok: true, status: order?.status ?? 'unknown' });
};
