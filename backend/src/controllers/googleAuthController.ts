import type { Request, Response } from 'express';
import { env } from '../config/env.ts';
import { AppError } from '../services/errors.ts';
import { signToken } from '../services/auth.ts';
import * as users from '../services/users.ts';
import { beginAuth, clearCookieHeader, completeAuth, googleEnabled } from '../services/google.ts';

const toLogin = (res: Response, code: string, base = env.frontendUrl) => res.redirect(302, `${base}/login?error=${encodeURIComponent(code)}`);

// Publik: frontend memakai ini untuk tahu apakah tombol Google ditampilkan.
export const authConfig = (_req: Request, res: Response) => res.json({ google: googleEnabled(), passwordLogin: true, registerOtp: env.otp.required });

// GET /api/auth/google/start?return=https://seikaone.my.id  -> redirect ke Google.
export function start(req: Request, res: Response) {
  if (!googleEnabled()) return toLogin(res, 'GOOGLE_NOT_CONFIGURED');
  const { url, cookie } = beginAuth({ returnTo: req.query.return });
  res.setHeader('Set-Cookie', cookie);
  res.setHeader('Cache-Control', 'no-store');
  res.redirect(302, url);
}

// GET /api/auth/google/callback?code=...&state=...  -> sesi dibuat, redirect ke frontend (/auth/callback#token=...).
export async function callback(req: Request, res: Response) {
  res.setHeader('Set-Cookie', clearCookieHeader());
  res.setHeader('Cache-Control', 'no-store');
  try {
    if (req.query.error) throw new AppError(400, 'GOOGLE_DENIED', 'Login Google dibatalkan');
    const { profile, returnTo } = await completeAuth({ code: req.query.code, state: req.query.state, cookie: req.headers.cookie });
    const user = users.loginWithGoogle(profile);
    res.redirect(302, `${returnTo}/auth/callback#token=${encodeURIComponent(signToken(user.id))}`);
  } catch (e: any) {
    const code = e instanceof AppError ? e.code : 'GOOGLE_FAILED';
    if (!(e instanceof AppError)) console.error('[google] callback gagal:', e?.message);
    toLogin(res, code);
  }
}
