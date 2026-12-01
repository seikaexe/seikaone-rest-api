import { getDb, save } from './store.ts';
import { AppError } from './errors.ts';
import { allPlans, planOf, quotaFor } from './plans.ts';
import { dayKey, ensureUsage, todayCount } from './usage.ts';
import type { Order, User } from '../types.ts';

const DAY_MS = 86_400_000;
const SERIES_DAYS = 14;

const lastDays = (n: number) => Array.from({ length: n }, (_, i) => dayKey(new Date(Date.now() - (n - 1 - i) * DAY_MS)));

// Ringkasan untuk dashboard admin: member, keuangan (pesanan lunas), pemakaian API.
export function overview() {
  const db = getDb();
  const days = lastDays(SERIES_DAYS);
  const today = days[days.length - 1] as string;
  const since7 = dayKey(new Date(Date.now() - 6 * DAY_MS));
  const since30 = dayKey(new Date(Date.now() - 29 * DAY_MS));

  const byPlan: Record<string, number> = {};
  let verified = 0, banned = 0, newToday = 0, new7 = 0, activePaid = 0, requestsToday = 0, requestsTotal = 0, errorsTotal = 0;
  const signups = new Map<string, number>();
  for (const u of db.users) {
    const plan = quotaFor(u).plan.id;
    byPlan[plan] = (byPlan[plan] ?? 0) + 1;
    if (u.emailVerified) verified++;
    if (u.banned) banned++;
    if (plan !== 'free' && plan !== 'owner') activePaid++;
    const d = dayKey(new Date(u.createdAt));
    signups.set(d, (signups.get(d) ?? 0) + 1);
    if (d === today) newToday++;
    if (d >= since7) new7++;
    const usage = ensureUsage(u);
    requestsToday += todayCount(u);
    requestsTotal += usage.total;
    errorsTotal += usage.errors;
  }

  const paid = db.orders.filter((o) => o.status === 'paid');
  const revenue = { total: 0, today: 0, last7: 0, last30: 0, fees: 0 };
  const byDay = new Map<string, { revenue: number; orders: number }>();
  const planRevenue: Record<string, { revenue: number; orders: number }> = {};
  for (const o of paid) {
    const d = dayKey(new Date(o.paidAt ?? o.createdAt));
    revenue.total += o.amount;
    revenue.fees += o.fee ?? 0;
    if (d === today) revenue.today += o.amount;
    if (d >= since7) revenue.last7 += o.amount;
    if (d >= since30) revenue.last30 += o.amount;
    const b = byDay.get(d) ?? { revenue: 0, orders: 0 };
    b.revenue += o.amount; b.orders++;
    byDay.set(d, b);
    const p = (planRevenue[o.planName] ??= { revenue: 0, orders: 0 });
    p.revenue += o.amount; p.orders++;
  }
  const pending = db.orders.filter((o) => o.status === 'pending' && Date.parse(o.expiresAt) > Date.now());

  // Leaderboard member berdasarkan total nominal transaksi lunas (Owner tidak dihitung).
  const spentBy = new Map<string, { spent: number; orders: number }>();
  for (const o of paid) { const e = spentBy.get(o.userId) ?? { spent: 0, orders: 0 }; e.spent += o.amount; e.orders++; spentBy.set(o.userId, e); }
  const topMembers = db.users
    .filter((u) => u.role !== 'admin' && spentBy.has(u.id))
    .map((u) => ({ id: u.id, name: u.name, avatar: u.avatar ?? null, plan: quotaFor(u).plan.id, planName: quotaFor(u).plan.name, ...(spentBy.get(u.id) as { spent: number; orders: number }) }))
    .sort((a, b) => b.spent - a.spent || b.orders - a.orders)
    .slice(0, 10);

  return {
    topMembers,
    users: { total: db.users.length, verified, banned, newToday, last7: new7, activePaid, byPlan },
    finance: {
      ...revenue,
      paidOrders: paid.length,
      avgOrder: paid.length ? Math.round(revenue.total / paid.length) : 0,
      pendingOrders: pending.length,
      pendingAmount: pending.reduce((s, o) => s + o.amount, 0),
      expiredOrders: db.orders.filter((o) => o.status === 'expired' || o.status === 'cancelled').length,
      byPlan: Object.entries(planRevenue).map(([plan, v]) => ({ plan, ...v })).sort((a, b) => b.revenue - a.revenue),
    },
    usage: {
      requestsToday, requestsTotal, errorsTotal,
      successRate: requestsTotal ? Math.round(((requestsTotal - errorsTotal) / requestsTotal) * 1000) / 10 : null,
      activeKeys: db.keys.filter((k) => !k.revokedAt).length,
      feedback: db.feedback.length,
    },
    series: days.map((day) => ({ day, revenue: byDay.get(day)?.revenue ?? 0, orders: byDay.get(day)?.orders ?? 0, signups: signups.get(day) ?? 0 })),
  };
}

const adminUser = (u: User) => {
  const q = quotaFor(u);
  const keys = getDb().keys.filter((k) => k.userId === u.id && !k.revokedAt).length;
  const spent = getDb().orders.filter((o) => o.userId === u.id && o.status === 'paid').reduce((s, o) => s + o.amount, 0);
  return {
    id: u.id, email: u.email, name: u.name, role: u.role, plan: q.plan.id, planName: q.plan.name,
    planExpiresAt: q.plan.id === 'owner' || q.plan.id === 'free' ? null : u.planExpiresAt ?? null,
    emailVerified: Boolean(u.emailVerified), google: Boolean(u.googleId), banned: Boolean(u.banned),
    createdAt: u.createdAt, avatar: u.avatar ?? null,
    totalRequests: ensureUsage(u).total, todayRequests: todayCount(u), activeKeys: keys, spent,
  };
};

export interface UserQuery { q?: string; plan?: string; status?: string; page?: number; pageSize?: number }
export function listUsers({ q = '', plan = '', status = '', page = 1, pageSize = 15 }: UserQuery) {
  const needle = q.trim().toLowerCase();
  let rows = getDb().users.slice();
  if (needle) rows = rows.filter((u) => `${u.email} ${u.name}`.toLowerCase().includes(needle));
  if (plan) rows = rows.filter((u) => quotaFor(u).plan.id === plan);
  if (status === 'banned') rows = rows.filter((u) => u.banned);
  else if (status === 'unverified') rows = rows.filter((u) => !u.emailVerified);
  else if (status === 'active') rows = rows.filter((u) => !u.banned);
  rows.sort((a, b) => Number(b.role === 'admin') - Number(a.role === 'admin') || Date.parse(b.createdAt) - Date.parse(a.createdAt));
  const p = Math.max(1, Math.floor(page) || 1);
  return { total: rows.length, page: p, pageSize, items: rows.slice((p - 1) * pageSize, p * pageSize).map(adminUser), plans: allPlans().map((x) => ({ id: x.id, name: x.name })) };
}

const byId = (id: string): User => {
  const u = getDb().users.find((x) => x.id === id);
  if (!u) throw new AppError(404, 'NOT_FOUND', 'Member tidak ditemukan');
  return u;
};

export interface UserPatch { plan?: string; days?: number | null; banned?: boolean }
export function updateUser(actor: User, id: string, patch: UserPatch) {
  const u = byId(id);
  if (u.role === 'admin') throw new AppError(400, 'FORBIDDEN_TARGET', 'Akun Owner tidak bisa diubah dari sini');
  if (patch.banned !== undefined) {
    if (u.id === actor.id) throw new AppError(400, 'FORBIDDEN_TARGET', 'Kamu tidak bisa memblokir akun sendiri');
    u.banned = patch.banned;
    if (patch.banned) u.bannedAt = new Date().toISOString(); else delete u.bannedAt;
  }
  if (patch.plan !== undefined) {
    if (!allPlans().some((p) => p.id === patch.plan)) throw new AppError(400, 'VALIDATION_ERROR', `Paket tidak dikenal: ${patch.plan}`);
    u.plan = planOf(patch.plan).id;
    // days = masa aktif dari sekarang; kosong/null = permanen sampai diubah lagi. Free tidak punya masa aktif.
    if (u.plan !== 'free' && patch.days) u.planExpiresAt = new Date(Date.now() + patch.days * DAY_MS).toISOString();
    else delete u.planExpiresAt;
  }
  save();
  return adminUser(u);
}

// Hapus member beserta key, log, dan feedback-nya. Riwayat pesanan sengaja dipertahankan sebagai catatan keuangan.
export function deleteUser(actor: User, id: string) {
  const u = byId(id);
  if (u.role === 'admin') throw new AppError(400, 'FORBIDDEN_TARGET', 'Akun Owner tidak bisa dihapus');
  if (u.id === actor.id) throw new AppError(400, 'FORBIDDEN_TARGET', 'Kamu tidak bisa menghapus akun sendiri');
  const db = getDb();
  db.users.splice(db.users.indexOf(u), 1);
  db.keys = db.keys.filter((k) => k.userId !== id);
  db.logs = db.logs.filter((l) => l.userId !== id);
  db.feedback = db.feedback.filter((f) => f.userId !== id);
  save();
  return { id };
}

const adminOrder = (o: Order) => {
  const u = getDb().users.find((x) => x.id === o.userId);
  return {
    id: o.id, email: u?.email ?? '(akun dihapus)', name: u?.name ?? '-', plan: o.planName, period: o.period, amount: o.amount,
    fee: o.fee ?? 0, total: o.total ?? o.amount, status: o.status, createdAt: o.createdAt, paidAt: o.paidAt ?? null,
  };
};

export interface OrderQuery { status?: string; q?: string; page?: number; pageSize?: number }
export function listOrders({ status = '', q = '', page = 1, pageSize = 15 }: OrderQuery) {
  const needle = q.trim().toLowerCase();
  let rows = getDb().orders.map(adminOrder);
  if (status) rows = rows.filter((o) => o.status === status);
  if (needle) rows = rows.filter((o) => `${o.email} ${o.id} ${o.plan}`.toLowerCase().includes(needle));
  rows.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  const p = Math.max(1, Math.floor(page) || 1);
  return { total: rows.length, page: p, pageSize, items: rows.slice((p - 1) * pageSize, p * pageSize) };
}
