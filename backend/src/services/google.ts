// Google OAuth 2.0 / OpenID Connect: authorization code flow + PKCE + state + nonce.
// Tanpa dependency tambahan: HTTP lewat fetch bawaan Node, verifikasi JWT lewat node:crypto.
import { createHash, createHmac, createPublicKey, randomBytes, timingSafeEqual, verify as cryptoVerify } from 'node:crypto';
import type { JsonWebKey } from 'node:crypto';
import { env } from '../config/env.ts';
import { AppError } from './errors.ts';
import { getDb } from './store.ts';
import type { GoogleProfile } from './users.ts';

type Jwk = JsonWebKey & { kid?: string };
type GetKeys = (force?: boolean) => Promise<Jwk[]>;

const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const JWKS_URL = 'https://www.googleapis.com/oauth2/v3/certs';
const ISSUERS = new Set(['https://accounts.google.com', 'accounts.google.com']);
export const COOKIE_NAME = 'seikaone_oauth';
const COOKIE_PATH = '/api/auth/google';
const COOKIE_TTL_S = 600;
const SKEW_S = 60;

export const googleEnabled = () => Boolean(env.google.clientId && env.google.clientSecret);

const b64u = (buf: Parameters<typeof Buffer.from>[0] & (string | Uint8Array)) => Buffer.from(buf).toString('base64url');
const sha256b64u = (s: string) => createHash('sha256').update(s).digest('base64url');
const sign = (payload: string) => createHmac('sha256', env.sessionSecret || getDb().meta.secret).update(`oauth.${payload}`).digest('base64url');
const safeEqual = (a: unknown, b: unknown) => {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && timingSafeEqual(x, y);
};

// returnTo hanya boleh salah satu origin yang diizinkan (CORS_ORIGINS / FRONTEND_URL): mencegah open redirect.
export function pickReturnTo(candidate: unknown): string {
  const allowed = new Set([env.frontendUrl, ...env.corsOrigins]);
  try {
    const o = new URL(String(candidate)).origin;
    if (allowed.has(o)) return o;
  } catch { /* abaikan */ }
  return env.frontendUrl;
}

function cookieHeader(value: string, maxAge: number) {
  return `${COOKIE_NAME}=${value}; Path=${COOKIE_PATH}; Max-Age=${maxAge}; HttpOnly; SameSite=Lax${env.cookieSecure ? '; Secure' : ''}`;
}
export const clearCookieHeader = () => cookieHeader('', 0);

function readCookie(header: unknown, name: string) {
  for (const part of String(header || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return '';
}

// Langkah 1: buat URL otorisasi Google + cookie bertanda tangan (state, verifier PKCE, nonce, returnTo).
export function beginAuth({ returnTo }: { returnTo?: unknown } = {}) {
  if (!googleEnabled()) throw new AppError(503, 'GOOGLE_NOT_CONFIGURED', 'Login Google belum dikonfigurasi di server ini.');
  const state = b64u(randomBytes(16));
  const verifier = b64u(randomBytes(32));
  const nonce = b64u(randomBytes(16));
  const payload = b64u(JSON.stringify({ s: state, v: verifier, n: nonce, r: pickReturnTo(returnTo) }));
  const url = new URL(AUTH_URL);
  url.search = new URLSearchParams({
    client_id: env.google.clientId,
    redirect_uri: env.google.redirectUri,
    response_type: 'code',
    scope: 'openid email profile',
    state,
    nonce,
    code_challenge: sha256b64u(verifier),
    code_challenge_method: 'S256',
    prompt: 'select_account',
    access_type: 'online',
  }).toString();
  return { url: url.toString(), cookie: cookieHeader(`${payload}.${sign(payload)}`, COOKIE_TTL_S) };
}

// ---- Verifikasi ID token (RS256, JWKS Google) ----
let jwksCache: { keys: Jwk[]; at: number } = { keys: [], at: 0 };
async function fetchJwks(force = false, fetchImpl: typeof fetch = fetch): Promise<Jwk[]> {
  if (!force && jwksCache.keys.length && Date.now() - jwksCache.at < 3_600_000) return jwksCache.keys;
  const r = await fetchImpl(JWKS_URL, { signal: AbortSignal.timeout(8000) });
  if (!r.ok) throw new AppError(502, 'GOOGLE_UNAVAILABLE', 'Tidak bisa mengambil kunci verifikasi Google.');
  const { keys } = (await r.json()) as { keys?: Jwk[] };
  jwksCache = { keys: Array.isArray(keys) ? keys : [], at: Date.now() };
  return jwksCache.keys;
}
export const _resetJwksCache = () => { jwksCache = { keys: [], at: 0 }; };

const bad = (msg: string) => new AppError(401, 'GOOGLE_TOKEN_INVALID', msg);

export interface VerifyOptions { clientId?: string; nonce?: string; now?: number; getKeys?: GetKeys }
export async function verifyIdToken(idToken: unknown, { clientId = env.google.clientId, nonce, now = Date.now(), getKeys = fetchJwks }: VerifyOptions = {}): Promise<Required<GoogleProfile>> {
  const parts = String(idToken || '').split('.');
  if (parts.length !== 3) throw bad('ID token Google tidak valid.');
  let header: any; let claims: any;
  try {
    header = JSON.parse(Buffer.from(parts[0] as string, 'base64url').toString('utf8'));
    claims = JSON.parse(Buffer.from(parts[1] as string, 'base64url').toString('utf8'));
  } catch { throw bad('ID token Google tidak valid.'); }
  if (header.alg !== 'RS256' || !header.kid) throw bad('Algoritma ID token tidak didukung.');

  let jwk = (await getKeys(false)).find((k) => k.kid === header.kid);
  if (!jwk) jwk = (await getKeys(true)).find((k) => k.kid === header.kid); // kunci Google bisa dirotasi
  if (!jwk) throw bad('Kunci penanda tangan tidak dikenal.');
  const ok = cryptoVerify('RSA-SHA256', Buffer.from(`${parts[0]}.${parts[1]}`), createPublicKey({ key: jwk as JsonWebKey, format: 'jwk' }), Buffer.from(parts[2] as string, 'base64url'));
  if (!ok) throw bad('Tanda tangan ID token tidak cocok.');

  const nowS = Math.floor(now / 1000);
  const aud = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (!ISSUERS.has(claims.iss)) throw bad('Penerbit token tidak valid.');
  if (!clientId || !aud.includes(clientId)) throw bad('Token bukan untuk aplikasi ini.');
  if (!(Number(claims.exp) > nowS - SKEW_S)) throw bad('ID token sudah kedaluwarsa.');
  if (Number(claims.iat) > nowS + SKEW_S) throw bad('Waktu token tidak valid.');
  if (nonce !== undefined && !safeEqual(claims.nonce ?? '', nonce)) throw bad('Nonce tidak cocok.');
  if (typeof claims.sub !== 'string' || !claims.sub) throw bad('Token tidak memuat sub.');
  if (typeof claims.email !== 'string' || !claims.email) throw bad('Token tidak memuat email.');
  if (!(claims.email_verified === true || claims.email_verified === 'true')) throw new AppError(403, 'GOOGLE_EMAIL_UNVERIFIED', 'Email Google belum terverifikasi.');
  return { sub: claims.sub, email: claims.email.toLowerCase(), name: claims.name || '', picture: claims.picture || '' };
}

// Langkah 2 (callback): validasi state dari cookie, tukar code -> token, verifikasi ID token.
export async function completeAuth({ code, state, cookie }: { code: unknown; state: unknown; cookie: unknown }, { fetchImpl = fetch, getKeys }: { fetchImpl?: typeof fetch; getKeys?: GetKeys } = {}) {
  if (!googleEnabled()) throw new AppError(503, 'GOOGLE_NOT_CONFIGURED', 'Login Google belum dikonfigurasi di server ini.');
  const raw = readCookie(cookie, COOKIE_NAME);
  if (!raw) console.warn('[google] cookie state tidak terkirim ke callback: pastikan /start dan redirect URI memakai host yang sama (cek PUBLIC_API_URL & VITE_API_URL).');
  const [payload, sig] = raw.split('.') as [string | undefined, string | undefined];
  if (!payload || !sig || !safeEqual(sig, sign(payload))) throw new AppError(400, 'GOOGLE_STATE_INVALID', 'Sesi login Google tidak valid atau sudah habis. Coba lagi.');
  let saved: any;
  try { saved = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')); } catch { saved = null; }
  if (!saved || typeof state !== 'string' || !safeEqual(saved.s, state)) throw new AppError(400, 'GOOGLE_STATE_INVALID', 'Sesi login Google tidak valid atau sudah habis. Coba lagi.');
  if (typeof code !== 'string' || !code || code.length > 2048) throw new AppError(400, 'GOOGLE_CODE_MISSING', 'Kode otorisasi Google tidak ada.');

  let res: Response;
  try {
    res = await fetchImpl(TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code, client_id: env.google.clientId, client_secret: env.google.clientSecret,
        redirect_uri: env.google.redirectUri, grant_type: 'authorization_code', code_verifier: saved.v,
      }),
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    throw new AppError(504, 'GOOGLE_UNAVAILABLE', 'Google tidak merespons. Coba lagi sebentar.');
  }
  const data: any = await res.json().catch(() => null);
  if (!res.ok || !data?.id_token) {
    // Alasan dari Google (mis. redirect_uri_mismatch, invalid_client, invalid_grant); tidak memuat secret.
    console.error(`[google] tukar code gagal: HTTP ${res.status} ${data?.error ?? ''} ${data?.error_description ?? ''}`.trim());
  }
  if (!res.ok || !data?.id_token) throw new AppError(401, 'GOOGLE_EXCHANGE_FAILED', 'Google menolak kode otorisasi. Coba login lagi.');
  const profile = await verifyIdToken(data.id_token, { nonce: saved.n, ...(getKeys ? { getKeys } : {}) });
  return { profile, returnTo: pickReturnTo(saved.r) };
}
