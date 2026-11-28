import { getDb, save } from './store.js';

const MAX_LOGS = 5000;
const HOURS_KEPT = 48;
const DAYS_KEPT = 35;

export const dayKey = (d = new Date()) => d.toISOString().slice(0, 10); // UTC
export const hourKey = (d = new Date()) => d.toISOString().slice(0, 13); // UTC, YYYY-MM-DDTHH

export function ensureUsage(user) {
  user.usage ??= { total: 0, errors: 0, daily: {}, hourly: {} };
  return user.usage;
}

function prune(map, keep) {
  const keys = Object.keys(map).sort();
  for (const k of keys.slice(0, Math.max(0, keys.length - keep))) delete map[k];
}

export function todayCount(user) {
  return ensureUsage(user).daily[dayKey()]?.n ?? 0;
}

export function secondsUntilReset(now = new Date()) {
  const next = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1);
  return Math.max(1, Math.ceil((next - now.getTime()) / 1000));
}

// Dipanggil SEBELUM handler berjalan: slot kuota langsung diambil (sinkron), sehingga request paralel
// tidak bisa melewati limit harian.
export function reserveUsage(user) {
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
export function completeUsage({ user, key, method, route, status, ms, slot }) {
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
  db.logs.push({ id: db.logs.length ? db.logs[db.logs.length - 1].id + 1 : 1, userId: user.id, keyId: key.id, keyPrefix: key.prefix, method, route, status, ms: Math.round(ms * 10) / 10, at: new Date().toISOString() });
  if (db.logs.length > MAX_LOGS) db.logs.splice(0, db.logs.length - MAX_LOGS);
  save();
}

export function trafficLast24h(user) {
  const u = ensureUsage(user);
  const out = [];
  const now = Date.now();
  for (let i = 23; i >= 0; i--) {
    const d = new Date(now - i * 3_600_000);
    const b = u.hourly[hourKey(d)];
    out.push({ hour: `${String(d.getUTCHours()).padStart(2, '0')}:00`, requests: b?.n ?? 0, errors: b?.err ?? 0 });
  }
  return out;
}

export function last30DaysCount(user) {
  const u = ensureUsage(user);
  const since = dayKey(new Date(Date.now() - 29 * 86_400_000));
  return Object.entries(u.daily).reduce((s, [k, v]) => (k >= since ? s + v.n : s), 0);
}

// ---- Limit per menit (jendela tetap 60 detik, disimpan di memori; reset saat server restart) ----
const minuteBuckets = new Map(); // userId -> { w: nomor jendela, n: jumlah }
const minuteWindow = (now) => Math.floor(now / 60_000);

export function minuteCheck(user, limit, now = Date.now()) {
  if (limit == null) return { ok: true };
  const w = minuteWindow(now);
  const b = minuteBuckets.get(user.id);
  const n = b && b.w === w ? b.n : 0;
  if (n < limit) return { ok: true };
  return { ok: false, retryAfter: Math.max(1, Math.ceil(((w + 1) * 60_000 - now) / 1000)) };
}

export function minuteTake(user, limit, now = Date.now()) {
  if (limit == null) return;
  const w = minuteWindow(now);
  const b = minuteBuckets.get(user.id);
  if (b && b.w === w) b.n++;
  else minuteBuckets.set(user.id, { w, n: 1 });
  if (minuteBuckets.size > 5000) { for (const [id, v] of minuteBuckets) if (v.w !== w) minuteBuckets.delete(id); }
}

export const _resetMinute = () => minuteBuckets.clear();

// ---- Sub-limit harian per fitur (mis. Alight Motion), UTC ----
export function featureCount(user, feature) {
  return ensureUsage(user).features?.[dayKey()]?.[feature] ?? 0;
}

export function featureTake(user, feature) {
  const u = ensureUsage(user);
  u.features ??= {};
  const day = dayKey();
  (u.features[day] ??= {})[feature] = (u.features[day][feature] ?? 0) + 1;
  prune(u.features, DAYS_KEPT);
}
