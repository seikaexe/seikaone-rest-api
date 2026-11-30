import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { getDb, save } from './store.ts';
import { hashPassword, verifyPassword } from './auth.ts';
import { AppError } from './errors.ts';
import { env } from '../config/env.ts';
import { planOf, quotaFor } from './plans.ts';
import type { User } from '../types.ts';

export const registerSchema = z.object({
  email: z.string().trim().toLowerCase().email('Email tidak valid').max(120),
  password: z.string().min(8, 'Password minimal 8 karakter').max(128),
  name: z.string().trim().max(40).optional(),
}).strict();

// Pendaftaran dengan verifikasi OTP: `otpToken` + `code` dari POST /auth/register/otp.
export const registerOtpSchema = registerSchema.extend({
  otpToken: z.string().max(200).optional(),
  code: z.string().trim().max(10).optional(),
}).strict();
export const otpRequestSchema = z.object({ email: z.string().trim().toLowerCase().email('Email tidak valid').max(120) }).strict();

export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(120),
  password: z.string().min(1).max(128),
}).strict();

export const profileSchema = z.object({ name: z.string().trim().min(1).max(40) }).strict();

// Foto profil: data URL JPEG/PNG/WebP hasil kompres di browser (maks 150 KB setelah decode).
export const avatarSchema = z.object({ image: z.string().max(220_000) }).strict();
const AVATAR_RE = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$/;
const AVATAR_MAX_BYTES = 150_000;
const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

// `current` boleh kosong hanya untuk akun Google yang belum punya password (dicek di changePassword).
export const passwordSchema = z.object({
  current: z.string().max(128).optional(),
  next: z.string().min(8, 'Password baru minimal 8 karakter').max(128),
}).strict();

const defaultName = (email: string) => email.split('@')[0].slice(0, 40);
const isAdminEmail = (email: unknown) => env.adminEmails.includes(String(email).toLowerCase());

export const publicUser = (u: User) => {
  const q = quotaFor(u);
  return {
    id: u.id, email: u.email, name: u.name, role: u.role,
    plan: q.plan.id, planName: q.plan.name, planExpiresAt: q.plan.id === 'owner' || q.plan.id === 'free' ? null : u.planExpiresAt ?? null,
    unlimited: q.unlimited, dailyLimit: q.limit,
    isOwner: q.plan.id === 'owner', verified: q.plan.id === 'owner',
    avatar: u.avatar ?? null, hasPassword: Boolean(u.passwordHash), createdAt: u.createdAt,
    nextNameChangeAt: nextNameChangeAt(u),
  };
};

// Admin = email ada di ADMIN_EMAILS DAN sudah terverifikasi (login Google). Email yang cuma
// didaftarkan lewat form password tidak pernah menjadi admin, jadi admin tidak bisa direbut
// dengan mendaftar duluan memakai email admin. ADMIN_EMAILS adalah sumber kebenaran: email yang dihapus dari daftar kehilangan peran admin.
function applyAdmin<T extends User | null>(u: T): T {
  if (!u) return u;
  const should = Boolean(u.emailVerified) && isAdminEmail(u.email);
  if ((u.role === 'admin') !== should) {
    u.role = should ? 'admin' : 'user';
    save();
  }
  return u;
}

export const assertNotBanned = (u: User) => {
  if (u.banned) throw new AppError(403, 'ACCOUNT_SUSPENDED', 'Akun ini dinonaktifkan oleh admin, hubungi admin bila ini keliru');
};

export const findById = (id: string): User | null => applyAdmin(getDb().users.find((u) => u.id === id) ?? null);
export const findByEmail = (email: string): User | null => getDb().users.find((u) => u.email === email) ?? null;

// Pemeriksaan awal sebelum OTP dikirim, dipakai juga oleh register().
export function assertRegistrable(email: string) {
  if (isAdminEmail(email)) throw new AppError(403, 'ADMIN_GOOGLE_ONLY', 'Email ini khusus admin dan hanya bisa masuk lewat Google');
  if (findByEmail(email)) throw new AppError(409, 'EMAIL_TAKEN', 'Email sudah terdaftar, silakan login');
}

export async function register({ email, password, name, emailVerified = false }: { email: string; password: string; name?: string; emailVerified?: boolean }): Promise<User> {
  if (isAdminEmail(email)) throw new AppError(403, 'ADMIN_GOOGLE_ONLY', 'Email ini khusus admin dan hanya bisa masuk lewat Google');
  if (findByEmail(email)) throw new AppError(409, 'EMAIL_TAKEN', 'Email sudah terdaftar');
  const passwordHash = await hashPassword(password);
  // Cek ulang setelah await: dua register bersamaan dengan email sama bisa lolos cek pertama.
  if (findByEmail(email)) throw new AppError(409, 'EMAIL_TAKEN', 'Email sudah terdaftar');
  const user: User = {
    id: randomUUID(), email, name: name || defaultName(email), passwordHash, emailVerified,
    role: 'user', plan: 'free', createdAt: new Date().toISOString(),
    usage: { total: 0, errors: 0, daily: {}, hourly: {} },
  };
  getDb().users.push(user);
  save();
  return user;
}

// Hash tiruan agar waktu respons tidak membedakan email terdaftar vs tidak.
const DUMMY = 'aa'.repeat(16) + ':' + 'bb'.repeat(64);

export async function login({ email, password }: { email: string; password: string }): Promise<User> {
  const user = findByEmail(email);
  const ok = await verifyPassword(password, user?.passwordHash ? user.passwordHash : DUMMY);
  if (isAdminEmail(email)) throw new AppError(403, 'ADMIN_GOOGLE_ONLY', 'Email admin hanya bisa masuk lewat Google');
  if (!user || !user.passwordHash || !ok) {
    throw new AppError(401, 'INVALID_CREDENTIALS', 'Email atau password salah, jika akunmu dibuat lewat Google, pakai tombol Masuk dengan Google');
  }
  assertNotBanned(user);
  return user;
}

// Login Google. `profile` harus berasal dari ID token Google yang sudah diverifikasi (email_verified = true).
export interface GoogleProfile { sub: string; email: string; name?: string; picture?: string }
export function loginWithGoogle({ sub, email, name, picture }: GoogleProfile): User {
  if (!sub || !email) throw new AppError(400, 'GOOGLE_PROFILE_INVALID', 'Profil Google tidak lengkap');
  email = String(email).trim().toLowerCase();
  const db = getDb();
  let user: User | null = db.users.find((u) => u.googleId === sub) ?? findByEmail(email);
  if (!user) {
    user = {
      id: randomUUID(), email, name: (name || defaultName(email)).slice(0, 40), passwordHash: null,
      googleId: sub, avatar: picture || null, emailVerified: true,
      role: 'user', plan: 'free', createdAt: new Date().toISOString(),
      usage: { total: 0, errors: 0, daily: {}, hourly: {} },
    };
    db.users.push(user);
  } else {
    if (user.googleId && user.googleId !== sub) throw new AppError(409, 'GOOGLE_MISMATCH', 'Email ini sudah terhubung ke akun Google lain');
    // Akun lama yang dibuat lewat password tanpa verifikasi email: password-nya dibuang saat email
    // terbukti milik pemegang akun Google (mencegah pembajakan lewat pendaftaran duluan).
    if (!user.emailVerified) { user.passwordHash = null; user.emailVerified = true; }
    user.googleId = sub;
    // Foto yang diunggah sendiri tidak ditimpa foto Google.
    if (picture && !user.avatarCustom) user.avatar = picture;
  }
  applyAdmin(user);
  assertNotBanned(user);
  save();
  return user;
}

export async function changePassword(user: User, { current, next }: { current?: string; next: string }) {
  if (isAdminEmail(user.email)) throw new AppError(403, 'ADMIN_GOOGLE_ONLY', 'Akun admin hanya memakai login Google');
  if (user.passwordHash) {
    if (!current || !(await verifyPassword(current, user.passwordHash))) throw new AppError(401, 'INVALID_CREDENTIALS', 'Password saat ini salah');
  }
  user.passwordHash = await hashPassword(next);
  save();
}

// Ganti nama: 1x per 7 hari untuk user biasa; Owner tanpa batas.
export const NAME_COOLDOWN_MS = 7 * 86_400_000;
const isOwnerUser = (u: User) => quotaFor(u).plan.id === 'owner';
export const nextNameChangeAt = (u: User): string | null => {
  if (isOwnerUser(u) || !u.nameChangedAt) return null;
  const at = Date.parse(u.nameChangedAt) + NAME_COOLDOWN_MS;
  return Number.isFinite(at) && at > Date.now() ? new Date(at).toISOString() : null;
};

export function updateProfile(user: User, { name }: { name: string }) {
  if (name === user.name) return user;
  const next = nextNameChangeAt(user);
  if (next) {
    const days = Math.max(1, Math.ceil((Date.parse(next) - Date.now()) / 86_400_000));
    throw new AppError(429, 'NAME_COOLDOWN', `Nama hanya bisa diganti 7 hari sekali, coba lagi ${days} hari lagi`);
  }
  user.name = name;
  if (!isOwnerUser(user)) user.nameChangedAt = new Date().toISOString();
  save();
  return user;
}

export function setPlan(email: string, planId: string) {
  const user = findByEmail(email.toLowerCase());
  if (!user) throw new AppError(404, 'NOT_FOUND', 'User tidak ditemukan');
  user.plan = planOf(planId).id;
  delete user.planExpiresAt; // diatur admin = permanen sampai diubah lagi
  save();
  return user;
}

// Simpan foto profil yang diunggah (kamera / foto / album). Validasi tipe, ukuran, dan magic bytes.
export function setAvatar(user: User, image: string) {
  const m = AVATAR_RE.exec(image);
  if (!m) throw new AppError(400, 'INVALID_IMAGE', 'Format foto tidak didukung, pakai JPEG, PNG, atau WebP');
  const buf = Buffer.from(m[2] as string, 'base64');
  if (buf.length < 100) throw new AppError(400, 'INVALID_IMAGE', 'File foto rusak atau terlalu kecil');
  if (buf.length > AVATAR_MAX_BYTES) throw new AppError(413, 'IMAGE_TOO_LARGE', 'Foto terlalu besar (maks 150 KB setelah dikompres)');
  const type = m[1];
  const ok = type === 'jpeg' ? buf[0] === 0xff && buf[1] === 0xd8
    : type === 'png' ? buf.subarray(0, 8).equals(PNG_MAGIC)
    : buf.subarray(0, 4).toString('latin1') === 'RIFF' && buf.subarray(8, 12).toString('latin1') === 'WEBP';
  if (!ok) throw new AppError(400, 'INVALID_IMAGE', 'Isi file tidak cocok dengan tipe gambar');
  user.avatar = image;
  user.avatarCustom = true;
  save();
  return user;
}

export function clearAvatar(user: User) {
  user.avatar = null;
  user.avatarCustom = false; // login Google berikutnya memulihkan foto Google
  save();
  return user;
}
