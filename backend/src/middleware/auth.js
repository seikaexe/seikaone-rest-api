import { verifyToken } from '../services/auth.js';
import { findById } from '../services/users.js';
import { findActiveByRaw } from '../services/keys.js';
import { AppError } from '../services/errors.js';
import { quotaFor } from '../services/plans.js';
import { completeUsage, minuteCheck, minuteTake, reserveUsage, secondsUntilReset, todayCount } from '../services/usage.js';
import { beforeEnd, refreshStore, storageMode } from '../services/store.js';
import { maintenanceEnabled, siteSettings } from '../services/siteSettings.js';

const bearer = (req) => {
  const h = req.get('authorization') || '';
  return h.startsWith('Bearer ') ? h.slice(7).trim() : '';
};

// Cari ulang bila tidak ketemu: di mode GitHub, data bisa baru dibuat instance lain beberapa detik lalu.
// Satu kali sinkronisasi ke GitHub (dibatasi 1x/detik), baru dinyatakan tidak ada. Mode lain: langsung.
function resolveWithRefresh(find, found, notFound) {
  const hit = find();
  if (hit) return found(hit);
  if (storageMode !== 'github') return notFound();
  refreshStore().then(() => { const again = find(); return again ? found(again) : notFound(); }, notFound);
}

// Sesi dashboard: Authorization: Bearer <token dari login>.
export function requireSession(req, _res, next) {
  const token = bearer(req);
  const find = () => { const id = verifyToken(token); return id && findById(id); };
  resolveWithRefresh(
    find,
    (user) => { req.user = user; next(); },
    () => next(new AppError(401, 'UNAUTHORIZED', 'Silakan login terlebih dahulu.')),
  );
}

export function requireAdmin(req, _res, next) {
  if (req.user?.role !== 'admin') return next(new AppError(403, 'FORBIDDEN', 'Khusus admin.'));
  next();
}

// Akses API publik: header X-API-Key (atau Authorization: Bearer <key>).
// Urutan cek (semua penolakan terjadi SEBELUM slot kuota diambil, jadi request ditolak tidak dihitung):
//   1) limit harian paket  2) limit per menit paket.
// Owner (admin) tidak kena satupun: tanpa batas permanen.
export function requireApiKey(req, res, next) {
  const raw = req.get('x-api-key') || bearer(req);
  if (!raw) return next(new AppError(401, 'API_KEY_REQUIRED', 'Sertakan API key lewat header X-API-Key.'));
  const find = () => { const key = findActiveByRaw(raw); const user = key && findById(key.userId); return user ? { key, user } : null; };
  resolveWithRefresh(
    find,
    ({ key, user }) => admit(req, res, next, key, user),
    () => next(new AppError(401, 'INVALID_API_KEY', 'API key tidak valid atau sudah dicabut.')),
  );
}

function admit(req, res, next, key, user) {
  const { unlimited, limit, perMinute, plan } = quotaFor(user);
  const used = todayCount(user);
  req.apiKey = key;
  req.user = user;
  res.set('X-RateLimit-Limit', unlimited ? 'unlimited' : String(limit));

  // Maintenance: endpoint scraper ditutup untuk user biasa, Owner tetap bisa menguji.
  if (user.role !== 'admin' && maintenanceEnabled()) {
    const msg = siteSettings().maintenance.message || 'Layanan sedang dalam perawatan. Coba lagi nanti.';
    return next(new AppError(503, 'MAINTENANCE', msg));
  }

  if (!unlimited && used >= limit) {
    res.set('X-RateLimit-Remaining', '0');
    res.set('Retry-After', String(secondsUntilReset()));
    return next(new AppError(429, 'DAILY_LIMIT', `Limit harian ${limit} request tercapai. Kuota reset jam 00:00 WIB. Coba lagi besok atau upgrade paket.`));
  }

  const m = minuteCheck(user, perMinute);
  if (!m.ok) {
    res.set('Retry-After', String(m.retryAfter));
    return next(new AppError(429, 'RATE_LIMITED', `Limit ${perMinute} request/menit untuk paket ${plan.name} tercapai. Coba lagi dalam ${m.retryAfter} detik atau upgrade ke Premium untuk bebas rate-limit.`));
  }

  minuteTake(user, perMinute);
  const slot = reserveUsage(user); // ambil slot kuota sekarang juga (anti race)
  res.set('X-RateLimit-Remaining', unlimited ? 'unlimited' : String(Math.max(0, limit - used - 1)));

  const start = process.hrtime.bigint();
  const finish = () => {
    res.off?.('finish', finish);
    const route = req.route ? `${req.baseUrl}${req.route.path}` : req.path;
    completeUsage({ user, key, slot, method: req.method, route, status: res.statusCode, ms: Number(process.hrtime.bigint() - start) / 1e6 });
  };
  beforeEnd(res, finish); // dicatat sebelum respons dikirim (di serverless, kerja setelah respons bisa terhenti)
  next();
}


// True bila request membawa API key milik Owner. Dipakai agar Owner juga bebas dari limit per-IP.
export function hasOwnerKey(req) {
  const raw = req.get('x-api-key') || bearer(req);
  if (!raw) return false;
  const key = findActiveByRaw(raw);
  const user = key && findById(key.userId);
  return user?.role === 'admin';
}
