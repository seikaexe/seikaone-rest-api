import { verifyToken } from '../services/auth.ts';
import { findById } from '../services/users.ts';
import { findActiveByRaw } from '../services/keys.ts';
import { AppError } from '../services/errors.ts';
import { quotaFor } from '../services/plans.ts';
import { completeUsage, minuteCheck, minuteTake, reserveUsage, secondsUntilReset, todayCount } from '../services/usage.ts';
import { beforeEnd, refreshStore, storageMode } from '../services/store.ts';
import { maintenanceEnabled, siteSettings } from '../services/siteSettings.ts';
import type { ApiKeyRecord, User } from '../types.ts';
import type { NextFunction, Request, Response } from 'express';

const bearer = (req: Request): string => {
  const h = req.get('authorization') || '';
  return h.startsWith('Bearer ') ? h.slice(7).trim() : '';
};

// Cari ulang bila tidak ketemu: di mode GitHub, data bisa baru dibuat instance lain beberapa detik lalu.
// Satu kali sinkronisasi ke GitHub (dibatasi 1x/detik), baru dinyatakan tidak ada. Mode lain: langsung.
function resolveWithRefresh<T>(find: () => T | null | undefined | false | '', found: (hit: T) => void, notFound: () => void): void {
  const hit = find();
  if (hit) return found(hit);
  if (storageMode !== 'github') return notFound();
  refreshStore().then(() => { const again = find(); return again ? found(again) : notFound(); }, notFound);
}

// Sesi dashboard: Authorization: Bearer <token dari login>.
export function requireSession(req: Request, _res: Response, next: NextFunction) {
  const token = bearer(req);
  const find = () => { const id = verifyToken(token); return id ? findById(id) : null; };
  resolveWithRefresh(
    find,
    (user) => {
      if (user.banned) return next(new AppError(403, 'ACCOUNT_SUSPENDED', 'Akun ini dinonaktifkan oleh admin, hubungi admin bila ini keliru'));
      req.user = user;
      next();
    },
    () => next(new AppError(401, 'UNAUTHORIZED', 'Silakan login terlebih dahulu')),
  );
}

// Pengguna dari requireSession / requireApiKey. Melempar 401 bila dipanggil tanpa middleware itu.
export function currentUser(req: Request): User {
  if (!req.user) throw new AppError(401, 'UNAUTHORIZED', 'Silakan login terlebih dahulu');
  return req.user;
}

export function requireAdmin(req: Request, _res: Response, next: NextFunction) {
  if (req.user?.role !== 'admin') return next(new AppError(403, 'FORBIDDEN', 'Khusus admin'));
  next();
}

// Akses API publik: header X-API-Key (atau Authorization: Bearer <key>).
// Urutan cek (semua penolakan terjadi SEBELUM slot kuota diambil, jadi request ditolak tidak dihitung):
//   1) limit harian paket  2) limit per menit paket.
// Owner (admin) tidak kena satupun: tanpa batas permanen.
export function requireApiKey(req: Request, res: Response, next: NextFunction) {
  const raw = req.get('x-api-key') || bearer(req);
  if (!raw) return next(new AppError(401, 'API_KEY_REQUIRED', 'Sertakan API key lewat header X-API-Key'));
  const find = () => { const key = findActiveByRaw(raw); const user = key && findById(key.userId); return key && user ? { key, user } : null; };
  resolveWithRefresh(
    find,
    ({ key, user }) => admit(req, res, next, key, user),
    () => next(new AppError(401, 'INVALID_API_KEY', 'API key tidak valid atau sudah dicabut')),
  );
}

function admit(req: Request, res: Response, next: NextFunction, key: ApiKeyRecord, user: User) {
  if (user.banned) return next(new AppError(403, 'ACCOUNT_SUSPENDED', 'Akun pemilik API key ini dinonaktifkan oleh admin'));
  const { unlimited, limit, perMinute, plan } = quotaFor(user);
  const used = todayCount(user);
  req.apiKey = key;
  req.user = user;
  res.set('X-RateLimit-Limit', unlimited ? 'unlimited' : String(limit));

  // Maintenance: endpoint scraper ditutup untuk user biasa, Owner tetap bisa menguji.
  if (user.role !== 'admin' && maintenanceEnabled()) {
    const msg = siteSettings().maintenance.message || 'Layanan sedang dalam perawatan, coba lagi nanti';
    return next(new AppError(503, 'MAINTENANCE', msg));
  }

  if (!unlimited && used >= (limit as number)) {
    res.set('X-RateLimit-Remaining', '0');
    res.set('Retry-After', String(secondsUntilReset()));
    return next(new AppError(429, 'DAILY_LIMIT', `Limit harian ${limit} request tercapai, kuota reset jam 00:00 WIB, coba lagi besok atau upgrade paket`));
  }

  const m = minuteCheck(user, perMinute);
  if (!m.ok) {
    res.set('Retry-After', String(m.retryAfter));
    return next(new AppError(429, 'RATE_LIMITED', `Limit ${perMinute} request/menit untuk paket ${plan.name} tercapai, coba lagi dalam ${m.retryAfter} detik atau upgrade ke Premium untuk bebas rate-limit`));
  }

  minuteTake(user, perMinute);
  const slot = reserveUsage(user); // ambil slot kuota sekarang juga (anti race)
  res.set('X-RateLimit-Remaining', unlimited ? 'unlimited' : String(Math.max(0, (limit as number) - used - 1)));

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
export function hasOwnerKey(req: Request): boolean {
  const raw = req.get('x-api-key') || bearer(req);
  if (!raw) return false;
  const key = findActiveByRaw(raw);
  const user = key && findById(key.userId);
  return user?.role === 'admin';
}
