process.env.DATA_DIR = 'memory';
process.env.ADMIN_EMAILS = 'boss@example.com';
process.env.GOOGLE_CLIENT_ID = 'cid-123.apps.googleusercontent.com';
process.env.GOOGLE_CLIENT_SECRET = 'secret-xyz';
process.env.PUBLIC_API_URL = 'https://sakurasoft.my.id';
process.env.FRONTEND_URL = 'https://sakurasoft.my.id';
process.env.CORS_ORIGINS = 'https://sakurasoft.my.id';
// Hermetik: nilai kosong mencegah dotenv memakai redirect URI dari .env lokal pengembang.
process.env.GOOGLE_REDIRECT_URI = '';
process.env.GOOGLE_CALLBACK_URL = '';

import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, sign as cryptoSign } from 'node:crypto';

const g = await import('../src/services/google.ts');
const users = await import('../src/services/users.ts');
const { verifyToken } = await import('../src/services/auth.ts');
const ctrl = await import('../src/controllers/googleAuthController.ts');
const { AppError } = await import('../src/services/errors.ts');

const CLIENT_ID = process.env.GOOGLE_CLIENT_ID;
const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'test-kid', alg: 'RS256', use: 'sig' };
const getKeys = async () => [jwk];
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');

function idToken(over = {}, { kid = 'test-kid', alg = 'RS256', key = privateKey } = {}) {
  const now = Math.floor(Date.now() / 1000);
  const claims = { iss: 'https://accounts.google.com', aud: CLIENT_ID, sub: 'g-1', email: 'User@Example.com', email_verified: true, name: 'User', picture: 'https://x/p.png', iat: now, exp: now + 3600, ...over };
  const head = b64({ alg, kid, typ: 'JWT' });
  const body = b64(claims);
  const sig = cryptoSign('RSA-SHA256', Buffer.from(`${head}.${body}`), key).toString('base64url');
  return `${head}.${body}.${sig}`;
}
const rejects = (p, code) => assert.rejects(p, (e: any) => e instanceof AppError && e.code === code, `harus ditolak: ${code}`);

test('verifyIdToken: token sah diterima, email dinormalkan', async () => {
  const p = await g.verifyIdToken(idToken(), { getKeys });
  assert.deepEqual(p, { sub: 'g-1', email: 'user@example.com', name: 'User', picture: 'https://x/p.png' });
});

test('verifyIdToken: menolak aud salah, iss salah, kedaluwarsa, email belum verifikasi, nonce salah', async () => {
  await rejects(g.verifyIdToken(idToken({ aud: 'orang-lain' }), { getKeys }), 'GOOGLE_TOKEN_INVALID');
  await rejects(g.verifyIdToken(idToken({ iss: 'https://evil.example' }), { getKeys }), 'GOOGLE_TOKEN_INVALID');
  await rejects(g.verifyIdToken(idToken({ exp: Math.floor(Date.now() / 1000) - 600 }), { getKeys }), 'GOOGLE_TOKEN_INVALID');
  await rejects(g.verifyIdToken(idToken({ email_verified: false }), { getKeys }), 'GOOGLE_EMAIL_UNVERIFIED');
  await rejects(g.verifyIdToken(idToken({ nonce: 'a' }), { getKeys, nonce: 'b' }), 'GOOGLE_TOKEN_INVALID');
  assert.equal((await g.verifyIdToken(idToken({ nonce: 'a' }), { getKeys, nonce: 'a' })).sub, 'g-1');
});

test('verifyIdToken: menolak tanda tangan palsu, payload diubah, kid asing, alg bukan RS256', async () => {
  const other = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey;
  await rejects(g.verifyIdToken(idToken({}, { key: other }), { getKeys }), 'GOOGLE_TOKEN_INVALID');
  const [h, , s] = idToken().split('.');
  await rejects(g.verifyIdToken(`${h}.${b64({ iss: 'accounts.google.com', aud: CLIENT_ID, sub: 'x', email: 'boss@example.com', email_verified: true, exp: 9999999999 })}.${s}`, { getKeys }), 'GOOGLE_TOKEN_INVALID');
  await rejects(g.verifyIdToken(idToken({}, { kid: 'tidak-ada' }), { getKeys }), 'GOOGLE_TOKEN_INVALID');
  await rejects(g.verifyIdToken(idToken({}, { alg: 'none' }), { getKeys }), 'GOOGLE_TOKEN_INVALID');
  await rejects(g.verifyIdToken('bukan.jwt', { getKeys }), 'GOOGLE_TOKEN_INVALID');
});

test('beginAuth: URL Google memuat PKCE S256 + state + nonce; cookie HttpOnly/Lax/Secure; returnTo di-allowlist', () => {
  const { url, cookie } = g.beginAuth({ returnTo: 'https://sakurasoft.my.id/apa/saja' });
  const u = new URL(url);
  assert.equal(u.origin + u.pathname, 'https://accounts.google.com/o/oauth2/v2/auth');
  const q = Object.fromEntries(u.searchParams);
  assert.equal(q.client_id, CLIENT_ID);
  assert.equal(q.redirect_uri, 'https://sakurasoft.my.id/api/auth/google/callback');
  assert.equal(q.response_type, 'code');
  assert.equal(q.scope, 'openid email profile');
  assert.equal(q.code_challenge_method, 'S256');
  assert.ok(q.state && q.nonce && q.code_challenge);
  assert.match(cookie, /^seikaone_oauth=.+; Path=\/api\/auth\/google; Max-Age=600; HttpOnly; SameSite=Lax; Secure$/);
  assert.equal(g.pickReturnTo('https://sakurasoft.my.id/x'), 'https://sakurasoft.my.id');
  assert.equal(g.pickReturnTo('https://evil.example/x'), 'https://sakurasoft.my.id');
  assert.equal(g.pickReturnTo('https://www.sakurasoft.my.id/x'), 'https://sakurasoft.my.id', 'subdomain lain ditolak');
  assert.equal(g.pickReturnTo('javascript:alert(1)'), 'https://sakurasoft.my.id');
  assert.equal(g.pickReturnTo(undefined), 'https://sakurasoft.my.id');
});

// Menjalankan beginAuth lalu "Google" membalas dengan ID token yang nonce-nya sama.
function flow(tokenOver: Record<string, unknown> = {}, tokenEndpoint?: typeof fetch) {
  const { url, cookie } = g.beginAuth({ returnTo: 'https://sakurasoft.my.id' });
  const q = Object.fromEntries(new URL(url).searchParams);
  const calls: any[] = [];
  const fetchImpl = tokenEndpoint ?? (async (u, init) => {
    calls.push({ u: String(u), init });
    return new Response(JSON.stringify({ id_token: idToken({ nonce: q.nonce, ...tokenOver }) }), { status: 200 });
  });
  return { q, cookie: cookie.split(';')[0], calls, fetchImpl };
}

test('completeAuth: alur penuh — verifier PKCE cocok dengan challenge, secret dikirim, profil dikembalikan', async () => {
  const f = flow();
  const r = await g.completeAuth({ code: 'auth-code-1', state: f.q.state, cookie: f.cookie }, { fetchImpl: f.fetchImpl, getKeys });
  assert.equal(r.returnTo, 'https://sakurasoft.my.id');
  assert.equal(r.profile.email, 'user@example.com');
  const body = new URLSearchParams(f.calls[0].init.body);
  assert.equal(f.calls[0].u, 'https://oauth2.googleapis.com/token');
  assert.equal(body.get('grant_type'), 'authorization_code');
  assert.equal(body.get('code'), 'auth-code-1');
  assert.equal(body.get('client_secret'), 'secret-xyz');
  assert.equal(createHash('sha256').update(body.get('code_verifier')!).digest('base64url'), f.q.code_challenge);
});

test('completeAuth: state/cookie tidak valid ditolak sebelum menghubungi Google', async () => {
  const f = flow();
  let hit = 0;
  const spy = async () => { hit++; return new Response('{}'); };
  await rejects(g.completeAuth({ code: 'c', state: 'state-lain', cookie: f.cookie }, { fetchImpl: spy, getKeys }), 'GOOGLE_STATE_INVALID');
  await rejects(g.completeAuth({ code: 'c', state: f.q.state, cookie: '' }, { fetchImpl: spy, getKeys }), 'GOOGLE_STATE_INVALID');
  await rejects(g.completeAuth({ code: 'c', state: f.q.state, cookie: f.cookie.slice(0, -3) + 'abc' }, { fetchImpl: spy, getKeys }), 'GOOGLE_STATE_INVALID');
  await rejects(g.completeAuth({ code: '', state: f.q.state, cookie: f.cookie }, { fetchImpl: spy, getKeys }), 'GOOGLE_CODE_MISSING');
  assert.equal(hit, 0);
});

test('completeAuth: Google menolak code / tidak merespons / nonce tidak cocok', async () => {
  let f = flow({}, async () => new Response(JSON.stringify({ error: 'invalid_grant' }), { status: 400 }));
  await rejects(g.completeAuth({ code: 'c', state: f.q.state, cookie: f.cookie }, { fetchImpl: f.fetchImpl, getKeys }), 'GOOGLE_EXCHANGE_FAILED');
  f = flow({}, async () => { throw new TypeError('network'); });
  await assert.rejects(g.completeAuth({ code: 'c', state: f.q.state, cookie: f.cookie }, { fetchImpl: f.fetchImpl, getKeys }), (e: any) => e.code === 'GOOGLE_UNAVAILABLE' && e.status === 504);
  f = flow({ nonce: 'nonce-orang-lain' });
  await rejects(g.completeAuth({ code: 'c', state: f.q.state, cookie: f.cookie }, { fetchImpl: f.fetchImpl, getKeys }), 'GOOGLE_TOKEN_INVALID');
});

test('callback controller: sukses -> redirect ke frontend dengan token sesi; admin terdeteksi', async () => {
  const realFetch = globalThis.fetch;
  try {
    const { url, cookie } = g.beginAuth({ returnTo: 'https://sakurasoft.my.id' });
    const q = Object.fromEntries(new URL(url).searchParams);
    g._resetJwksCache();
    globalThis.fetch = async (u) => {
      if (String(u).includes('oauth2.googleapis.com/token')) {
        return new Response(JSON.stringify({ id_token: idToken({ nonce: q.nonce, sub: 'g-boss', email: 'boss@example.com' }) }), { status: 200 });
      }
      if (String(u).includes('/oauth2/v3/certs')) return new Response(JSON.stringify({ keys: [jwk] }), { status: 200 });
      throw new Error(`fetch tak terduga: ${u}`);
    };
    const headers: Record<string, any> = {};
    let location = '';
    const res: any = { setHeader: (k, v) => { headers[k] = v; }, redirect: (code, to) => { assert.equal(code, 302); location = to; } };
    await ctrl.callback(({ query: { code: 'abc', state: q.state }, headers: { cookie: cookie.split(';')[0] } } as any), res);
    assert.match(location, /^https:\/\/sakurasoft\.my\.id\/auth\/callback#token=/);
    const token = decodeURIComponent(location.split('#token=')[1]);
    const id = verifyToken(token);
    assert.ok(id, 'token sesi valid');
    const user = users.findById(id);
    assert.equal(user!.email, 'boss@example.com');
    assert.equal(user!.role, 'admin');
    assert.match(headers['Set-Cookie'], /Max-Age=0/, 'cookie OAuth dihapus');
  } finally { globalThis.fetch = realFetch; }
});

test('callback controller: error -> redirect ke /login?error=KODE (tanpa token)', async () => {
  let location = '';
  const res: any = { setHeader() {}, redirect: (_c, to) => { location = to; } };
  await ctrl.callback(({ query: { error: 'access_denied' }, headers: {} } as any), res);
  assert.equal(location, 'https://sakurasoft.my.id/login?error=GOOGLE_DENIED');
  await ctrl.callback(({ query: { code: 'x', state: 'y' }, headers: {} } as any), res);
  assert.equal(location, 'https://sakurasoft.my.id/login?error=GOOGLE_STATE_INVALID');
  assert.ok(!String(location).includes('token'));
});

test('login Google: user baru = role user/paket free; email terverifikasi; tanpa duplikat', () => {
  const a = users.loginWithGoogle({ sub: 's-a', email: 'Baru@Example.com', name: 'Baru', picture: '' });
  assert.equal(a.email, 'baru@example.com');
  assert.equal(a.role, 'user');
  assert.equal(a.plan, 'free');
  assert.equal(a.emailVerified, true);
  assert.equal(users.loginWithGoogle({ sub: 's-a', email: 'baru@example.com', name: 'Baru' }).id, a.id);
  assert.throws(() => users.loginWithGoogle({ sub: 's-lain', email: 'baru@example.com', name: 'X' }), (e: any) => e.code === 'GOOGLE_MISMATCH');
});

test('pembajakan lewat pendaftaran duluan: password penyerang hangus saat pemilik email login Google', async () => {
  const attacker = await users.register({ email: 'korban@example.com', password: 'milikpenyerang1' });
  assert.ok(attacker.passwordHash);
  const owner = users.loginWithGoogle({ sub: 's-korban', email: 'korban@example.com', name: 'Korban' });
  assert.equal(owner.id, attacker.id);
  assert.equal(owner.passwordHash, null);
  await assert.rejects(() => users.login({ email: 'korban@example.com', password: 'milikpenyerang1' }), (e: any) => e.code === 'INVALID_CREDENTIALS');
});
