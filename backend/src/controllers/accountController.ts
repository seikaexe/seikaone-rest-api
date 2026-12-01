import type { Request, Response } from 'express';
import { currentUser } from '../middleware/auth.ts';
import { categoryCount, endpointCount } from '../services/endpointCatalog.ts';
import { z } from 'zod';
import { getDb, save } from '../services/store.ts';
import { AppError } from '../services/errors.ts';
import { signToken } from '../services/auth.ts';
import * as users from '../services/users.ts';
import * as otp from '../services/otp.ts';
import { feedbackMail, mailConfigured, sendMail } from '../services/mailer.ts';
import { createKey, listKeys, revokeKey, rotateKey, setCustomKey, setCustomKeyForMember } from '../services/keys.ts';
import { allPlans, quotaFor, setPlanPrices, EDITABLE_PERIODS, MIN_PRICE, MAX_PRICE } from '../services/plans.ts';
import type { FeedbackItem, User } from '../types.ts';
import { dayKey, ensureUsage, last30DaysCount, nextResetAt, todayCount, trafficLast24h } from '../services/usage.ts';
import { env } from '../config/env.ts';

const parse = <S extends z.ZodTypeAny>(schema: S, body: unknown): z.infer<S> => {
  const r = schema.safeParse(body ?? {});
  if (!r.success) throw new AppError(400, 'VALIDATION_ERROR', r.error.issues[0]?.message || 'Input tidak valid', r.error.flatten().fieldErrors);
  return r.data;
};

// ---- Auth ----
// Langkah 1 pendaftaran: kirim kode OTP 6 digit ke email lewat Resend. Respons membawa token bertanda tangan untuk langkah 2.
export const registerOtp = async (req: Request, res: Response) => {
  const { email } = parse(users.otpRequestSchema, req.body);
  if (!otp.otpRequired()) throw new AppError(400, 'OTP_DISABLED', 'Verifikasi OTP tidak diaktifkan');
  users.assertRegistrable(email); // tolak email admin / sudah terdaftar sebelum mengirim email
  res.json(await otp.sendRegisterOtp(email));
};

// Langkah 2: buat akun setelah kode OTP benar. Email yang lolos OTP ditandai terverifikasi.
export const register = async (req: Request, res: Response) => {
  const body = parse(users.registerOtpSchema, req.body);
  const { otpToken, code, ...data } = body;
  const required = otp.otpRequired();
  if (required) otp.verifyRegisterOtp(data.email, otpToken, code);
  const user = await users.register({ ...data, emailVerified: required });
  res.status(201).json({ token: signToken(user.id), user: users.publicUser(user) });
};

export const login = async (req: Request, res: Response) => {
  const user = await users.login(parse(users.loginSchema, req.body));
  res.json({ token: signToken(user.id), user: users.publicUser(user) });
};

export const me = (req: Request, res: Response) => res.json({ user: users.publicUser(currentUser(req)) });

export const updateMe = (req: Request, res: Response) => {
  res.json({ user: users.publicUser(users.updateProfile(currentUser(req), parse(users.profileSchema, req.body))) });
};

export const setAvatar = (req: Request, res: Response) => {
  res.json({ user: users.publicUser(users.setAvatar(currentUser(req), parse(users.avatarSchema, req.body).image)) });
};

export const clearAvatar = (req: Request, res: Response) => res.json({ user: users.publicUser(users.clearAvatar(currentUser(req))) });

export const changePassword = async (req: Request, res: Response) => {
  await users.changePassword(currentUser(req), parse(users.passwordSchema, req.body));
  res.json({ ok: true });
};

// ---- API keys ----
export const keysList = (req: Request, res: Response) => {
  res.json({ keys: listKeys(currentUser(req).id), maxKeys: quotaFor(currentUser(req)).maxKeys });
};

const keySchema = z.object({ label: z.string().trim().min(1, 'Nama key wajib diisi').max(40) }).strict();
export const keysCreate = (req: Request, res: Response) => {
  const { label } = parse(keySchema, req.body);
  res.status(201).json(createKey(currentUser(req), label)); // { key, record } — key hanya tampil sekali
};

export const apiKeyRotate = (req: Request, res: Response) => res.status(201).json(rotateKey(currentUser(req))); // { key, record } — key hanya tampil sekali

// Khusus Owner: pakai API key buatan sendiri (bebas isi, boleh diganti kapan saja).
const customKeySchema = z.object({ key: z.string().trim().min(1, 'API key wajib diisi').max(200) }).strict();
export const apiKeyCustom = (req: Request, res: Response) => res.status(201).json(setCustomKey(currentUser(req), parse(customKeySchema, req.body).key));

export const apiKeyCustomForMember = (req: Request, res: Response) => {
  const { key } = parse(customKeySchema, req.body);
  const { record } = setCustomKeyForMember(currentUser(req), req.params.id as string, key);
  res.status(201).json({ ok: true, record }); // key tidak dikembalikan: sudah diketahui Owner
};

export const keysRevoke = (req: Request, res: Response) => { revokeKey(currentUser(req).id, req.params.id); res.json({ ok: true, deleted: true }); };

// ---- Dashboard / logs ----
export const dashboard = (req: Request, res: Response) => {
  const u = ensureUsage(currentUser(req));
  const q = quotaFor(currentUser(req));
  const mine = getDb().logs.filter((l) => l.userId === currentUser(req).id);
  const recent = mine.slice(-8).reverse();
  const latencySample = mine.slice(-100);
  res.json({
    totalEndpoints: endpointCount(),
    categories: categoryCount(),
    todayRequests: todayCount(currentUser(req)),
    dailyLimit: q.limit, // null = tanpa batas (admin)
    unlimited: q.unlimited,
    monthlyRequests: last30DaysCount(currentUser(req)),
    totalRequests: u.total,
    successRate: u.total ? Math.round(((u.total - u.errors) / u.total) * 1000) / 10 : null,
    avgLatencyMs: latencySample.length ? Math.round((latencySample.reduce((s, l) => s + l.ms, 0) / latencySample.length) * 10) / 10 : null,
    activeKeys: listKeys(currentUser(req).id).filter((k) => !k.revokedAt).length,
    plan: q.plan,
    perMinute: q.perMinute,
    traffic: trafficLast24h(currentUser(req)),
    recent,
    day: dayKey(),
  });
};

export const requestLog = (req: Request, res: Response) => {
  const page = Math.max(1, Number.parseInt(String(req.query.page), 10) || 1);
  const pageSize = 20;
  const all = getDb().logs.filter((l) => l.userId === currentUser(req).id).reverse();
  res.json({ total: all.length, page, pageSize, items: all.slice((page - 1) * pageSize, page * pageSize), retention: 'maksimal 5000 log terbaru untuk seluruh pengguna' });
};

// ---- Leaderboard (publik; tanpa email) ----
const displayName = (u: User) => u.name || u.email.split('@')[0];
// Nama bawaan = bagian depan email. Di leaderboard publik, samarkan agar email tidak bocor.
const publicName = (u: User) => {
  const local = u.email.split('@')[0];
  const n = displayName(u);
  return n === local || n === local.slice(0, 40) ? `${[...n].slice(0, 2).join('')}***` : n;
};
export const leaderboard = (_req: Request, res: Response) => {
  const rows = getDb().users
    .filter((u) => (u.usage?.total ?? 0) > 0 && !u.banned)
    .sort((a, b) => b.usage.total - a.usage.total)
    .slice(0, 20)
    .map((u, i) => ({ rank: i + 1, name: publicName(u), plan: quotaFor(u).plan.name, owner: u.role === 'admin', requests: u.usage.total, avatar: u.avatar ?? null }));
  res.json({ leaderboard: rows });
};

// ---- Feedback ----
const feedbackSchema = z.object({
  message: z.string().trim().min(5, 'Pesan minimal 5 karakter').max(1000),
  rating: z.coerce.number().int().min(1).max(5).optional(),
}).strict();

// Notifikasi email ke pengelola bersifat tambahan (opsional): feedback selalu tersimpan dan tampil di Dashboard Admin.
async function notifyFeedback(item: FeedbackItem, email: string): Promise<boolean> {
  if (!mailConfigured() || !env.feedbackEmail) return false;
  try {
    await sendMail({ to: env.feedbackEmail, replyTo: email, ...feedbackMail({ name: item.name, email, message: item.message, rating: item.rating, at: item.at }) });
    return true;
  } catch { return false; }
}

export const feedbackCreate = (req: Request, res: Response) => {
  const body = parse(feedbackSchema, req.body);
  const db = getDb();
  const user = currentUser(req);
  const mine = db.feedback.filter((f) => f.userId === user.id && Date.now() - Date.parse(f.at) < 60_000);
  if (mine.length >= 3) throw new AppError(429, 'RATE_LIMITED', 'Terlalu sering mengirim feedback, coba lagi sebentar');
  // id naik terus (bukan jumlah data) supaya tidak bentrok setelah ada feedback yang dihapus admin.
  const id = db.feedback.reduce((m, f) => Math.max(m, f.id), 0) + 1;
  const item: FeedbackItem = { id, userId: user.id, name: displayName(user), message: body.message, rating: body.rating ?? null, at: new Date().toISOString() };
  db.feedback.push(item);
  save();
  // Balas langsung setelah tersimpan; email ke pengelola dikirim di latar belakang agar user tidak menunggu SMTP.
  void notifyFeedback(item, user.email);
  res.status(201).json({ feedback: item });
};

export const feedbackMine = (req: Request, res: Response) => res.json({ feedback: getDb().feedback.filter((f) => f.userId === currentUser(req).id).reverse() });

// ---- Admin ----
const planSchema = z.object({ email: z.string().trim().email(), plan: z.string().trim().min(1).max(30) }).strict();
export const adminSetPlan = (req: Request, res: Response) => {
  const { email, plan } = parse(planSchema, req.body);
  if (!allPlans().some((p) => p.id === plan)) throw new AppError(400, 'VALIDATION_ERROR', `Paket tidak dikenal: ${plan}`);
  res.json({ user: users.publicUser(users.setPlan(email, plan)) });
};
export const adminFeedback = (_req: Request, res: Response) => res.json({ feedback: [...getDb().feedback].reverse() });
export const adminFeedbackDelete = (req: Request, res: Response) => {
  const db = getDb();
  const id = Number(req.params.id);
  const idx = db.feedback.findIndex((f) => f.id === id);
  if (idx < 0) throw new AppError(404, 'NOT_FOUND', 'Feedback tidak ditemukan');
  db.feedback.splice(idx, 1);
  save();
  res.json({ id });
};

// ---- Akses via API key ----
export const keyInfo = (req: Request, res: Response) => {
  const q = quotaFor(currentUser(req));
  res.json({ plan: q.plan.id, unlimited: q.unlimited, dailyLimit: q.limit, usedToday: todayCount(currentUser(req)), resetsAt: nextResetAt() });
};

// Owner mengatur harga paket. Hanya periode yang dikirim yang berubah; null = tidak dijual. Langsung terlihat semua orang.
const priceField = z.union([z.number().int().min(MIN_PRICE, `Harga minimal Rp${MIN_PRICE}`).max(MAX_PRICE, 'Harga terlalu besar'), z.null()]);
const pricesSchema = z.object({
  prices: z.object(Object.fromEntries(EDITABLE_PERIODS.map((p) => [p, priceField.optional()]))).strict()
    .refine((o) => Object.keys(o).length > 0, 'Isi minimal satu harga'),
}).strict();
export const adminSetPlanPrices = (req: Request, res: Response) => {
  const { prices } = parse(pricesSchema, req.body);
  res.json({ plan: setPlanPrices(req.params.id, prices) });
};
