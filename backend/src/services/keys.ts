import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { getDb, save } from './store.ts';
import { AppError } from './errors.ts';
import { quotaFor } from './plans.ts';
import type { ApiKeyRecord, User } from '../types.ts';

const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');

export const publicKey = (k: ApiKeyRecord) => ({
  id: k.id, label: k.label, prefix: k.prefix, last4: k.last4, custom: Boolean(k.custom),
  createdAt: k.createdAt, lastUsedAt: k.lastUsedAt, revokedAt: k.revokedAt, total: k.total ?? 0,
});

export const listKeys = (userId: string) => {
  const db = getDb();
  // Migrasi key lama yang sebelumnya hanya ditandai revoked, sekarang dibuang permanen.
  const active = db.keys.filter((k) => !k.revokedAt);
  if (active.length !== db.keys.length) {
    db.keys = active;
    save();
  }
  return db.keys.filter((k) => k.userId === userId).map(publicKey);
};

// Key utuh hanya dikembalikan sekali saat dibuat; yang disimpan hanya hash SHA-256.
export function createKey(user: User, label: string) {
  const db = getDb();
  const { maxKeys: max, plan } = quotaFor(user);
  const active = db.keys.filter((k) => k.userId === user.id && !k.revokedAt).length;
  if (active >= max) throw new AppError(409, 'KEY_LIMIT', `Batas ${max} API key aktif untuk paket ${plan.name} sudah tercapai.`);
  const raw = `sk_${randomBytes(32).toString('base64url')}`;
  const rec: ApiKeyRecord = {
    id: randomUUID(), userId: user.id, label, prefix: raw.slice(0, 14), last4: raw.slice(-4),
    hash: sha256(raw), createdAt: new Date().toISOString(), lastUsedAt: null, revokedAt: null, total: 0,
  };
  db.keys.push(rec);
  save();
  return { key: raw, record: publicKey(rec) };
}

export function revokeKey(userId: string, id: string) {
  const db = getDb();
  const index = db.keys.findIndex((x) => x.id === id && x.userId === userId);
  if (index < 0) throw new AppError(404, 'NOT_FOUND', 'API key tidak ditemukan.');
  // Hapus record sepenuhnya, bukan menandainya revoked, sehingga tidak tertinggal di daftar key.
  db.keys.splice(index, 1);
  save();
  return { id };
}

export function findActiveByRaw(raw: unknown): ApiKeyRecord | null {
  if (typeof raw !== 'string' || raw.length < 16 || raw.length > 200) return null;
  const h = sha256(raw);
  return getDb().keys.find((k) => k.hash === h && !k.revokedAt) ?? null;
}

// Satu key utama per akun: cabut semua key aktif lalu buat yang baru (dipakai tombol Generate ulang di Profile).
export function rotateKey(user: User) {
  const db = getDb();
  const before = db.keys.length;
  db.keys = db.keys.filter((k) => k.userId !== user.id);
  if (db.keys.length !== before) save();
  return createKey(user, 'Default');
}

// Custom API key: khusus Owner. Owner bebas menentukan isi key dan boleh menggantinya kapan saja;
// key aktif sebelumnya langsung dihapus. Hanya hash SHA-256 yang disimpan. Karena key Owner bebas kuota,
// panjang minimum 16 karakter (huruf, angka, titik, strip, underscore) agar tidak mudah ditebak.
const CUSTOM_KEY_RE = /^[A-Za-z0-9_.-]{16,100}$/;
export const isValidCustomKey = (raw: unknown): raw is string => typeof raw === 'string' && CUSTOM_KEY_RE.test(raw);

export function setCustomKey(user: User, raw: unknown) {
  if (user.role !== 'admin') throw new AppError(403, 'FORBIDDEN', 'Custom API key khusus Owner.');
  if (!isValidCustomKey(raw)) {
    throw new AppError(400, 'VALIDATION_ERROR', 'API key custom 16-100 karakter, hanya huruf, angka, titik (.), strip (-), dan underscore (_).');
  }
  const db = getDb();
  const hash = sha256(raw);
  if (db.keys.some((k) => k.hash === hash && !k.revokedAt && k.userId !== user.id)) {
    throw new AppError(409, 'KEY_TAKEN', 'API key itu tidak bisa dipakai. Pilih isi yang lain.');
  }
  const now = new Date().toISOString();
  db.keys = db.keys.filter((k) => k.userId !== user.id);
  // Prefix/last4 pendek agar key tidak bocor lewat tampilan ber-mask.
  const rec: ApiKeyRecord = {
    id: randomUUID(), userId: user.id, label: 'Custom', prefix: raw.slice(0, 4), last4: raw.slice(-4), custom: true,
    hash, createdAt: now, lastUsedAt: null, revokedAt: null, total: 0,
  };
  db.keys.push(rec);
  save();
  return { key: raw, record: publicKey(rec) };
}
