import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { getDb, save } from './store.ts';
import { AppError } from './errors.ts';
import { env } from '../config/env.ts';
import { PERIOD_DAYS, allPlans, formatRupiah, isOwner, priceFor } from './plans.ts';
import * as gateway from './paymentGateway.ts';
import type { Order, User } from '../types.ts';

const DAY_MS = 86_400_000;
const MAX_PENDING = 5;
const RECHECK_MS = 5_000;

export const publicOrder = (o: Order) => ({
  id: o.id, plan: o.planId, planName: o.planName, period: o.period, days: o.days, amount: o.amount, amountText: formatRupiah(o.amount),
  fee: o.fee ?? 0, total: o.total ?? o.amount, totalText: formatRupiah(o.total ?? o.amount), qrisImage: o.status === 'pending' ? o.qrisImage ?? null : null,
  status: o.status, payUrl: o.status === 'pending' ? o.payUrl : null, createdAt: o.createdAt, expiresAt: o.expiresAt, paidAt: o.paidAt ?? null,
});

const newId = () => `SKR-${Date.now().toString(36).toUpperCase()}${randomBytes(3).toString('hex').toUpperCase()}`;
const ownOrder = (user: User, id: string): Order => {
  const o = getDb().orders.find((x) => x.id === id && x.userId === user.id);
  if (!o) throw new AppError(404, 'NOT_FOUND', 'Pesanan tidak ditemukan.');
  return o;
};

// Token webhook: HMAC dari rahasia (env atau secret sesi) supaya URL callback tidak bisa ditebak.
const webhookToken = () => createHmac('sha256', env.pay.webhookSecret || getDb().meta.secret).update('payments-webhook').digest('hex').slice(0, 40);
export const webhookTokenValid = (given: unknown) => {
  const a = Buffer.from(String(given ?? '')), b = Buffer.from(webhookToken());
  return a.length === b.length && timingSafeEqual(a, b);
};

// Klik ganda / dua tab bersamaan untuk paket+periode yang sama berbagi satu proses, jadi tidak lahir dua invoice.
const inflight = new Map<string, Promise<Order>>();
export interface OrderInput { plan: string; period: string }
export function createOrder(user: User, input: OrderInput): Promise<Order> {
  const key = `${user.id}:${input?.plan}:${input?.period}`;
  const existing = inflight.get(key);
  if (existing) return existing;
  const p = createOrderNow(user, input).finally(() => inflight.delete(key));
  inflight.set(key, p);
  return p;
}

async function createOrderNow(user: User, { plan: planId, period }: OrderInput): Promise<Order> {
  if (isOwner(user)) throw new AppError(400, 'OWNER_NO_PLAN', 'Owner sudah unlimited permanen dan tidak perlu membeli paket.');
  if (!gateway.gatewayConfigured()) throw new AppError(503, 'PAYMENT_NOT_CONFIGURED', 'Pembayaran otomatis belum diaktifkan oleh pemilik situs.');
  const plan = allPlans().find((p) => p.id === planId);
  if (!plan || plan.id === 'free') throw new AppError(400, 'VALIDATION_ERROR', 'Paket tidak bisa dibeli.');
  if (!PERIOD_DAYS[period]) throw new AppError(400, 'VALIDATION_ERROR', 'Periode ini belum bisa dibeli otomatis. Hubungi admin.');
  // Harga SELALU dibaca dari server; angka dari klien tidak pernah dipakai.
  const amount = priceFor(plan.id, period);
  if (!amount) throw new AppError(400, 'PRICE_NOT_SET', 'Harga paket ini belum ditetapkan. Hubungi admin.');

  const db = getDb();
  const now = Date.now();
  // Tagihan yang lewat batas pakai-ulang ditanyakan ke gateway (bisa jadi sudah dibayar); status tidak pernah ditetapkan sepihak.
  for (const o of db.orders) {
    if (o.userId === user.id && o.status === 'pending' && Date.parse(o.expiresAt) <= now) await settleOrder(o, { force: true }).catch(() => null);
  }
  const pending = db.orders.filter((o) => o.userId === user.id && o.status === 'pending');
  // Tagihan yang sama dan masih berlaku dipakai ulang: klik berkali-kali tidak membuat tagihan ganda.
  const same = pending.find((o) => o.planId === plan.id && o.period === period && o.amount === amount && Date.parse(o.expiresAt) > now);
  if (same) return same;
  if (pending.length >= MAX_PENDING) throw new AppError(429, 'TOO_MANY_PENDING', 'Terlalu banyak pesanan belum dibayar. Selesaikan atau tunggu sampai kedaluwarsa.');

  const order: Order = {
    id: newId(), userId: user.id, planId: plan.id, planName: plan.name, period, days: PERIOD_DAYS[period], amount,
    status: 'pending', createdAt: new Date(now).toISOString(), expiresAt: new Date(now + env.pay.orderTtlMinutes * 60_000).toISOString(),
    payUrl: null, gatewayRef: null, checkedAt: 0,
  };
  // Belum disimpan sampai gateway menerima: gagal membuat tagihan tidak meninggalkan pesanan yatim.
  const p = await gateway.createPayment({ amount, callbackUrl: `${env.publicApiUrl}/api/payments/webhook?token=${webhookToken()}` });
  Object.assign(order, { gatewayRef: p.ref, payUrl: p.payUrl, qrisImage: p.qrisImage, fee: p.fee, total: p.total });
  db.orders.push(order);
  save();
  return order;
}

// Aktifkan paket. Dipanggil hanya setelah gateway mengonfirmasi lunas. Idempoten: pesanan yang sudah paid tidak diproses ulang.
function activate(order: Order) {
  const user = getDb().users.find((u) => u.id === order.userId);
  order.status = 'paid';
  order.paidAt = new Date().toISOString();
  if (user && user.role !== 'admin') {
    const now = Date.now();
    const stillActive = user.plan === order.planId && user.planExpiresAt && Date.parse(user.planExpiresAt) > now;
    // Beli paket yang sama saat masih aktif = masa aktif diperpanjang; paket lain menggantikan dan mulai dari sekarang.
    const from = stillActive && user.planExpiresAt ? Date.parse(user.planExpiresAt) : now;
    user.plan = order.planId;
    user.planExpiresAt = new Date(from + order.days * DAY_MS).toISOString();
  }
  save();
}

// Cek status ke gateway lalu aktifkan bila lunas. Nominal harus cocok dengan pesanan.
export async function settleOrder(order: Order, { force = false }: { force?: boolean } = {}): Promise<Order> {
  if (order.status !== 'pending') return order;
  if (!force && Date.now() - (order.checkedAt || 0) < RECHECK_MS) return order;
  order.checkedAt = Date.now();
  const r = await gateway.getPayment({ ref: order.gatewayRef });
  if ((order.status as string) !== 'pending') return order; // sudah diproses permintaan lain selama menunggu gateway
  if (r.status === 'paid') {
    if (r.amount != null && r.amount < order.amount) {
      console.error(`[pay] nominal tidak cocok untuk ${order.id}: dibayar ${r.amount}, seharusnya ${order.amount}`);
      return order;
    }
    activate(order);
  } else if (r.status === 'expired' || r.status === 'cancelled') {
    order.status = r.status;
    save();
  }
  return order;
}

export const listOrders = (user: User) => getDb().orders.filter((o) => o.userId === user.id).slice(-20).reverse();

export async function getOrder(user: User, id: string) {
  const order = ownOrder(user, id);
  await settleOrder(order).catch((e: any) => console.error('[pay] cek status gagal:', e.message));
  return order;
}

// Webhook: isi body tidak dipercaya, hanya menunjuk pesanan mana yang perlu dicek ulang ke gateway.
export async function handleWebhook(ref: string | null) {
  const order = ref && getDb().orders.find((o) => o.gatewayRef === ref || o.id === ref);
  if (!order) return null;
  return settleOrder(order, { force: true });
}
