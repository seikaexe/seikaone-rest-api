import { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID } from 'node:crypto';
import { env } from '../config/env.ts';
import { getDb, save } from './store.ts';
import { AppError } from './errors.ts';
import { quotaFor } from './plans.ts';
import type { ApiKeyRecord, User } from '../types.ts';

const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');

// Enkripsi key custom: kunci diturunkan dari secret server, jadi isi database saja tidak cukup untuk membukanya.
const vaultKey = () => createHash('sha256').update(`apikey-vault:${env.sessionSecret || getDb().meta.secret}`).digest();
const seal = (raw: string) => {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', vaultKey(), iv);
  const body = Buffer.concat([c.update(raw, 'utf8'), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), body]).toString('base64url');
};
const unseal = (enc: string | undefined): string | null => {
  if (!enc) return null;
  try {
    const buf = Buffer.from(enc, 'base64url');
    const d = createDecipheriv('aes-256-gcm', vaultKey(), buf.subarray(0, 12));
    d.setAuthTag(buf.subarray(12, 28));
    return Buffer.concat([d.update(buf.subarray(28)), d.final()]).toString('utf8');
  } catch { return null; }
};

// Label key custom lama ("Custom") ditampilkan sebagai "Apikey".
const displayLabel = (k: ApiKeyRecord) => (k.custom && k.label === 'Custom' ? 'Apikey' : k.label);

export const publicKey = (k: ApiKeyRecord) => ({
  id: k.id, label: displayLabel(k), prefix: k.prefix, last4: k.last4, custom: Boolean(k.custom),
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
  // `key` (isi utuh) hanya ada untuk key custom dan hanya dikirim ke pemilik akunnya.
  return db.keys.filter((k) => k.userId === userId).map((k) => ({ ...publicKey(k), key: unseal(k.enc) }));
};

// Key utuh hanya dikembalikan sekali saat dibuat; yang disimpan hanya hash SHA-256.
export function createKey(user: User, label: string) {
  const db = getDb();
  const { maxKeys: max, plan } = quotaFor(user);
  const active = db.keys.filter((k) => k.userId === user.id && !k.revokedAt).length;
  if (active >= max) throw new AppError(409, 'KEY_LIMIT', `Batas ${max} API key aktif untuk paket ${plan.name} sudah tercapai`);
  const raw = `sk_${randomBytes(21).toString('base64url')}`; // 31 karakter, 168 bit acak
  const rec: ApiKeyRecord = {
    id: randomUUID(), userId: user.id, label, prefix: raw.slice(0, 6), last4: raw.slice(-4),
    hash: sha256(raw), createdAt: new Date().toISOString(), lastUsedAt: null, revokedAt: null, total: 0,
  };
  db.keys.push(rec);
  save();
  return { key: raw, record: publicKey(rec) };
}

export function revokeKey(userId: string, id: string) {
  const db = getDb();
  const index = db.keys.findIndex((x) => x.id === id && x.userId === userId);
  if (index < 0) throw new AppError(404, 'NOT_FOUND', 'API key tidak ditemukan');
  // Hapus record sepenuhnya, bukan menandainya revoked, sehingga tidak tertinggal di daftar key.
  db.keys.splice(index, 1);
  save();
  return { id };
}

export function findActiveByRaw(raw: unknown): ApiKeyRecord | null {
  if (typeof raw !== 'string' || raw.length < MIN_KEY_LEN || raw.length > 200) return null;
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

// Custom API key: khusus Owner. Owner bebas menentukan isi key (misal "Seikaone"), untuk akunnya sendiri
// maupun untuk member. Key langsung aktif dan menggantikan key aktif milik akun tujuan. Hanya hash SHA-256 yang disimpan.
// Isi key: 4-100 karakter (huruf, angka, titik, strip, underscore).
const MIN_KEY_LEN = 4;
const CUSTOM_KEY_RE = /^[A-Za-z0-9_.-]{4,100}$/;
export const isValidCustomKey = (raw: unknown): raw is string => typeof raw === 'string' && CUSTOM_KEY_RE.test(raw);

function assignCustomKey(target: User, raw: string) {
  const db = getDb();
  const hash = sha256(raw);
  if (db.keys.some((k) => k.hash === hash && !k.revokedAt && k.userId !== target.id)) {
    throw new AppError(409, 'KEY_TAKEN', 'API key itu sudah dipakai akun lain, pilih isi yang lain');
  }
  db.keys = db.keys.filter((k) => k.userId !== target.id);
  // Prefix/last4 pendek agar key tidak bocor lewat tampilan ber-mask.
  const rec: ApiKeyRecord = {
    id: randomUUID(), userId: target.id, label: 'Apikey', prefix: raw.slice(0, 2), last4: raw.slice(-2), custom: true, enc: seal(raw),
    hash, createdAt: new Date().toISOString(), lastUsedAt: null, revokedAt: null, total: 0,
  };
  db.keys.push(rec);
  save();
  return { key: raw, record: publicKey(rec) };
}

const CUSTOM_KEY_MSG = 'API key custom 4-100 karakter, hanya huruf, angka, titik (.), strip (-), dan underscore (_)';

export function setCustomKey(user: User, raw: unknown) {
  if (user.role !== 'admin') throw new AppError(403, 'FORBIDDEN', 'Custom API key khusus Owner');
  if (!isValidCustomKey(raw)) throw new AppError(400, 'VALIDATION_ERROR', CUSTOM_KEY_MSG);
  return assignCustomKey(user, raw);
}

// Owner membuatkan API key custom untuk member; otomatis aktif.
export function setCustomKeyForMember(actor: User, memberId: string, raw: unknown) {
  if (actor.role !== 'admin') throw new AppError(403, 'FORBIDDEN', 'Custom API key khusus Owner');
  if (!isValidCustomKey(raw)) throw new AppError(400, 'VALIDATION_ERROR', CUSTOM_KEY_MSG);
  const member = getDb().users.find((u) => u.id === memberId);
  if (!member) throw new AppError(404, 'NOT_FOUND', 'Member tidak ditemukan');
  if (member.banned) throw new AppError(400, 'FORBIDDEN_TARGET', 'Member sedang diblokir');
  return assignCustomKey(member, raw);
}
