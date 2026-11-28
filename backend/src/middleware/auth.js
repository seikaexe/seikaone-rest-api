import { verifyToken } from '../services/auth.js';
import { findById } from '../services/users.js';
import { findActiveByRaw } from '../services/keys.js';
import { AppError } from '../services/errors.js';
import { quotaFor } from '../services/plans.js';
import { completeUsage, featureCount, featureTake, minuteCheck, minuteTake, reserveUsage, secondsUntilReset, todayCount } from '../services/usage.js';

const bearer = (req) => {
  const h = req.get('authorization') || '';
  return h.startsWith('Bearer ') ? h.slice(7).trim() : '';
};

// Sesi dashboard: Authorization: Bearer <token dari login>.
export function requireSession(req, _res, next) {
  const id = verifyToken(bearer(req));
  const user = id && findById(id);
  if (!user) return next(new AppError(401, 'UNAUTHORIZED', 'Silakan login terlebih dahulu.'));
  req.user = user;
  next();
}

export function requireAdmin(req, _res, next) {
  if (req.user?.role !== 'admin') return next(new AppError(403, 'FORBIDDEN', 'Khusus admin.'));
  next();
}

// Akses API publik: header X-API-Key (atau Authorization: Bearer <key>).
// Urutan cek (semua penolakan terjadi SEBELUM slot kuota diambil, jadi request ditolak tidak dihitung):
//   1) limit harian paket  2) limit per menit paket  3) sub-limit fitur harian (mis. Alight Motion).
// Owner (admin) tidak kena satupun: tanpa batas permanen.
function apiKeyGuard(feature) {
  return function requireApiKey(req, res, next) {
    const raw = req.get('x-api-key') || bearer(req);
    if (!raw) return next(new AppError(401, 'API_KEY_REQUIRED', 'Sertakan API key lewat header X-API-Key.'));
    const key = findActiveByRaw(raw);
    const user = key && findById(key.userId);
    if (!key || !user) return next(new AppError(401, 'INVALID_API_KEY', 'API key tidak valid atau sudah dicabut.'));

    const { unlimited, limit, perMinute, features, plan } = quotaFor(user);
    const used = todayCount(user);
    req.apiKey = key;
    req.user = user;
    res.set('X-RateLimit-Limit', unlimited ? 'unlimited' : String(limit));

    if (!unlimited && used >= limit) {
      res.set('X-RateLimit-Remaining', '0');
      res.set('Retry-After', String(secondsUntilReset()));
      return next(new AppError(429, 'DAILY_LIMIT', `Limit harian ${limit} request (UTC) tercapai. Coba lagi besok atau upgrade paket.`));
    }

    const m = minuteCheck(user, perMinute);
    if (!m.ok) {
      res.set('Retry-After', String(m.retryAfter));
      return next(new AppError(429, 'RATE_LIMITED', `Limit ${perMinute} request/menit untuk paket ${plan.name} tercapai. Coba lagi dalam ${m.retryAfter} detik atau upgrade ke Premium untuk bebas rate-limit.`));
    }

    const featureLimit = feature ? features[feature] ?? null : null;
    if (featureLimit != null && featureCount(user, feature) >= featureLimit) {
      res.set('Retry-After', String(secondsUntilReset()));
      return next(new AppError(429, 'FEATURE_LIMIT', `Limit harian ${featureLimit} request untuk fitur ini (paket ${plan.name}) tercapai. Coba lagi besok atau upgrade paket.`));
    }

    minuteTake(user, perMinute);
    if (featureLimit != null) featureTake(user, feature);
    const slot = reserveUsage(user); // ambil slot kuota sekarang juga (anti race)
    res.set('X-RateLimit-Remaining', unlimited ? 'unlimited' : String(Math.max(0, limit - used - 1)));

    const start = process.hrtime.bigint();
    const finish = () => {
      res.off('finish', finish);
      const route = req.route ? `${req.baseUrl}${req.route.path}` : req.path;
      completeUsage({ user, key, slot, method: req.method, route, status: res.statusCode, ms: Number(process.hrtime.bigint() - start) / 1e6 });
    };
    res.on('finish', finish);
    next();
  };
}

export const requireApiKey = apiKeyGuard();
// Untuk endpoint yang ikut sub-limit fitur paket, mis. requireApiKeyFor('alight').
export const requireApiKeyFor = (feature) => apiKeyGuard(feature);

// True bila request membawa API key milik Owner. Dipakai agar Owner juga bebas dari limit per-IP.
export function hasOwnerKey(req) {
  const raw = req.get('x-api-key') || bearer(req);
  if (!raw) return false;
  const key = findActiveByRaw(raw);
  const user = key && findById(key.userId);
  return user?.role === 'admin';
}
