import { getDb, save } from './store.ts';
import { env } from '../config/env.ts';
import type { ApiKeyRecord, DayBucket, User, UserUsage } from '../types.ts';

const MAX_LOGS = 5000;
const HOURS_KEPT = 48;
const DAYS_KEPT = 35;
// Awal hari kuota mengikuti zona waktu (default WIB, UTC+7): reset 00:00 WIB.
const OFFSET_MS = (env.dayResetOffsetMinutes ?? 420) * 60_000;
const shift = (d: Date) => new Date(d.getTime() + OFFSET_MS);

// ID log unik lintas instance (waktu*1000 + urutan), supaya dua instance tidak membuat id yang sama.
let logSeq = 0;
const nextLogId = () => Date.now() * 1000 + (logSeq++ % 1000);

export const dayKey = (d: Date = new Date()) => shift(d).toISOString().slice(0, 10);
export const hourKey = (d: Date = new Date()) => shift(d).toISOString().slice(0, 13); // YYYY-MM-DDTHH (waktu lokal)

export function ensureUsage(user: User): UserUsage {
  user.usage ??= { total: 0, errors: 0, daily: {}, hourly: {} };
  return user.usage;
}

function prune(map: Record<string, unknown>, keep: number) {
  const keys = Object.keys(map).sort();
  for (const k of keys.slice(0, Math.max(0, keys.length - keep))) delete map[k];
}

export function todayCount(user: User): number {
  return ensureUsage(user).daily[dayKey()]?.n ?? 0;
}

export function secondsUntilReset(now: Date = new Date()): number {
  const local = shift(now);
  const next = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() + 1);
  return Math.max(1, Math.ceil((next - local.getTime()) / 1000));
}

export const nextResetAt = (now: Date = new Date()) => new Date(now.getTime() + secondsUntilReset(now) * 1000).toISOString();

// Dipanggil SEBELUM handler berjalan: slot kuota langsung diambil (sinkron), sehingga request paralel
// tidak bisa melewati limit harian.
export interface UsageSlot { day: string; hour: string }
export function reserveUsage(user: User): UsageSlot {
  const u = ensureUsage(user);
  const day = dayKey();
  const hour = hourKey();
  u.total++;
  (u.daily[day] ??= { n: 0, err: 0 }).n++;
  (u.hourly[hour] ??= { n: 0, err: 0 }).n++;
  prune(u.daily, DAYS_KEPT);
  prune(u.hourly, HOURS_KEPT);
  return { day, hour };
}

// Dipanggil setelah response selesai. Hanya menyimpan metadata, bukan isi request.
export interface CompleteUsageInput {
  user: User; key: ApiKeyRecord; method: string; route: string; status: number; ms: number; slot?: UsageSlot;
}
export function completeUsage({ user, key, method, route, status, ms, slot }: CompleteUsageInput) {
  const u = ensureUsage(user);
  if (status >= 400) {
    u.errors++;
    const d = (u.daily[slot?.day ?? dayKey()] ??= { n: 0, err: 0 });
    const h = (u.hourly[slot?.hour ?? hourKey()] ??= { n: 0, err: 0 });
    d.err++; h.err++;
  }
  key.total = (key.total ?? 0) + 1;
  key.lastUsedAt = new Date().toISOString();
  const db = getDb();
  db.logs.push({ id: nextLogId(), userId: user.id, keyId: key.id, keyPrefix: key.prefix, method, route, status, ms: Math.round(ms * 10) / 10, at: new Date().toISOString() });
  if (db.logs.length > MAX_LOGS) db.logs.splice(0, db.logs.length - MAX_LOGS);
  save({ soft: true }); // pemakaian: ditulis ke database berkala, bukan satu commit per request
}

export function trafficLast24h(user: User) {
  const u = ensureUsage(user);
  const out: Array<{ hour: string; requests: number; errors: number }> = [];
  const now = Date.now();
  for (let i = 23; i >= 0; i--) {
    const d = new Date(now - i * 3_600_000);
    const b = u.hourly[hourKey(d)];
    out.push({ hour: `${String(shift(d).getUTCHours()).padStart(2, '0')}:00`, requests: b?.n ?? 0, errors: b?.err ?? 0 });
  }
  return out;
}

export function last30DaysCount(user: User) {
  const u = ensureUsage(user);
  const since = dayKey(new Date(Date.now() - 29 * 86_400_000));
  return (Object.entries(u.daily) as Array<[string, DayBucket]>).reduce((s, [k, v]) => (k >= since ? s + v.n : s), 0);
}

// ---- Limit per menit (jendela tetap 60 detik, disimpan di memori; reset saat server restart) ----
const minuteBuckets = new Map<string, { w: number; n: number }>(); // userId -> { w: nomor jendela, n: jumlah }
const minuteWindow = (now: number) => Math.floor(now / 60_000);

export type MinuteCheck = { ok: true } | { ok: false; retryAfter: number };
export function minuteCheck(user: User, limit: number | null | undefined, now = Date.now()): MinuteCheck {
  if (limit == null) return { ok: true };
  const w = minuteWindow(now);
  const b = minuteBuckets.get(user.id);
  const n = b && b.w === w ? b.n : 0;
  if (n < limit) return { ok: true };
  return { ok: false, retryAfter: Math.max(1, Math.ceil(((w + 1) * 60_000 - now) / 1000)) };
}

export function minuteTake(user: User, limit: number | null | undefined, now = Date.now()) {
  if (limit == null) return;
  const w = minuteWindow(now);
  const b = minuteBuckets.get(user.id);
  if (b && b.w === w) b.n++;
  else minuteBuckets.set(user.id, { w, n: 1 });
  if (minuteBuckets.size > 5000) { for (const [id, v] of minuteBuckets) if (v.w !== w) minuteBuckets.delete(id); }
}

export const _resetMinute = () => minuteBuckets.clear();
