import { z } from 'zod';
import { AppError } from '../services/errors.js';
import * as orders from '../services/orders.js';
import { gatewayConfigured, refFromWebhook } from '../services/paymentGateway.js';

const orderSchema = z.object({ plan: z.string().trim().min(1).max(30), period: z.string().trim().min(1).max(20) }).strict();

export const create = async (req, res) => {
  const r = orderSchema.safeParse(req.body ?? {});
  if (!r.success) throw new AppError(400, 'VALIDATION_ERROR', 'Paket dan periode wajib diisi.');
  const order = await orders.createOrder(req.user, r.data);
  res.status(201).json({ order: orders.publicOrder(order) });
};

export const list = (req, res) => res.json({ orders: orders.listOrders(req.user).map(orders.publicOrder) });

export const get = async (req, res) => res.json({ order: orders.publicOrder(await orders.getOrder(req.user, req.params.id)) });

export const config = (_req, res) => res.json({ enabled: gatewayConfigured() });

// Publik, dipanggil gateway. Dijaga token rahasia di URL; isi body hanya penunjuk pesanan, status dicek ulang ke gateway.
export const webhook = async (req, res) => {
  if (!orders.webhookTokenValid(req.query.token)) throw new AppError(401, 'UNAUTHORIZED', 'Token webhook tidak valid.');
  const order = await orders.handleWebhook(refFromWebhook(req.body));
  res.json({ ok: true, status: order?.status ?? 'unknown' });
};
