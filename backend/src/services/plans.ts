import { catalogRepository } from './catalogRepository.ts';
import { getDb, save } from './store.ts';
import { AppError } from './errors.ts';
import { env } from '../config/env.ts';
import type { CatalogPlan, PeriodPrices, User } from '../types.ts';

export type Period = 'harian' | 'mingguan' | 'bulanan';
export interface PlanView extends CatalogPlan {
  dailyLimit: number | null;
  priceValues?: PeriodPrices;
}
export interface Quota {
  unlimited: boolean;
  limit: number | null;
  perMinute: number | null;
  maxKeys: number;
  plan: { id: string; name: string };
}

const OWNER_MAX_KEYS = 50;

// Periode yang bisa dibeli otomatis lewat payment gateway, beserta masa aktifnya (hari).
// "custom" tidak ada di sini: harganya tetap lewat kontak admin.
export const PERIOD_DAYS: Record<string, number> = { harian: 1, mingguan: 7, bulanan: 30 };
export const EDITABLE_PERIODS = Object.keys(PERIOD_DAYS) as Period[];
export const MIN_PRICE = 1000;
export const MAX_PRICE = 100_000_000;

export const formatRupiah = (n: unknown) => `Rp${String(Math.round(Number(n))).replace(/\B(?=(\d{3})+(?!\d))/g, '.')}`;
// "Rp59.900" -> 59900; "Gratis" / null -> null
const parseRupiah = (s: unknown): number | null => {
  const digits = String(s ?? '').replace(/[^\d]/g, '');
  return /rp/i.test(String(s ?? '')) && digits ? Number(digits) : null;
};

// Harga efektif per periode (angka rupiah | null). Harga yang diatur Owner (disimpan di database)
// menimpa harga bawaan katalog; null = tidak dijual untuk periode itu. Dibaca server setiap request,
// jadi perubahan Owner langsung terlihat oleh semua orang.
export function priceValues(plan: CatalogPlan): PeriodPrices {
  if (plan.id === 'free') return {};
  const overrides = getDb().settings?.planPrices?.[plan.id] ?? {};
  const out: PeriodPrices = {};
  for (const period of EDITABLE_PERIODS) {
    out[period] = Object.hasOwn(overrides, period) ? overrides[period] : parseRupiah(plan.prices?.[period]);
  }
  return out;
}

export const priceFor = (planId: string, period: string): number | null => {
  const plan = catalogRepository.plans().find((p) => p.id === planId);
  if (!plan || plan.id === 'free' || !PERIOD_DAYS[period]) return null;
  return priceValues(plan)[period] ?? null;
};

// Limit dibaca dari katalog; dailyLimit null berarti memakai FREE_DAILY_LIMIT dari env (default 100/hari).
export function allPlans(): PlanView[] {
  return catalogRepository.plans().map((p) => {
    const base = { ...p, dailyLimit: p.dailyLimit ?? env.freeDailyLimit };
    if (p.id === 'free') return base;
    const values = priceValues(p);
    const prices: Record<string, string | null> = { ...p.prices };
    for (const period of EDITABLE_PERIODS) prices[period] = values[period] == null ? null : formatRupiah(values[period]);
    return { ...base, prices, priceValues: values };
  });
}

// Owner menetapkan harga satu paket. `prices` = { harian?, mingguan?, bulanan? } angka rupiah atau null.
export function setPlanPrices(planId: string, prices: PeriodPrices) {
  const plan = catalogRepository.plans().find((p) => p.id === planId);
  if (!plan) throw new AppError(404, 'NOT_FOUND', 'Paket tidak ditemukan.');
  if (plan.id === 'free') throw new AppError(400, 'VALIDATION_ERROR', 'Paket Free selalu gratis dan harganya tidak bisa diubah.');
  const db = getDb();
  db.settings.planPrices[plan.id] = { ...(db.settings.planPrices[plan.id] ?? {}), ...prices };
  save();
  return allPlans().find((p) => p.id === plan.id);
}

export function planOf(id: string | undefined): PlanView {
  const plans = allPlans();
  return plans.find((p) => p.id === id) ?? plans.find((p) => p.id === 'free') ?? { id: 'free', name: 'Free', dailyLimit: env.freeDailyLimit, perMinute: 60, maxKeys: 3 };
}

type MaybeUser = Pick<User, 'role'> | null | undefined;
export const isOwner = (user: MaybeUser) => user?.role === 'admin';

// Paket berbayar yang masa aktifnya habis otomatis kembali ke Free. Tanpa planExpiresAt = permanen (diatur admin).
export const planExpired = (user: Pick<User, 'planExpiresAt'> | null | undefined) => Boolean(user?.planExpiresAt) && Date.parse(user!.planExpiresAt as string) <= Date.now();
export const activePlanId = (user: Pick<User, 'plan' | 'planExpiresAt'> | null | undefined) => (planExpired(user) ? 'free' : user?.plan);

// Kuota efektif akun:
// - Owner (admin) = tanpa batas permanen: tidak ada limit harian maupun per menit.
// - User = sesuai paket. perMinute null = bebas rate-limit.
export function quotaFor(user: Pick<User, 'role' | 'plan' | 'planExpiresAt'>): Quota {
  if (isOwner(user)) {
    return { unlimited: true, limit: null, perMinute: null, maxKeys: OWNER_MAX_KEYS, plan: { id: 'owner', name: 'Owner' } };
  }
  const plan = planOf(activePlanId(user));
  return {
    unlimited: false,
    limit: plan.dailyLimit,
    perMinute: plan.perMinute ?? null,
    maxKeys: plan.maxKeys ?? 3,
    plan: { id: plan.id, name: plan.name },
  };
}
