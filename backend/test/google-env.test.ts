// Konfigurasi redirect URI Google: nama variabel yang salah tidak boleh diam-diam diabaikan.
process.env.DATA_DIR = 'memory';
process.env.GOOGLE_CLIENT_ID = 'cid-123.apps.googleusercontent.com';
process.env.GOOGLE_CLIENT_SECRET = 'secret-xyz';
process.env.PUBLIC_API_URL = 'https://sakurasoft.my.id';
process.env.FRONTEND_URL = 'https://sakurasoft.my.id';

import test from 'node:test';
import assert from 'node:assert/strict';

// Query string = instance modul baru, jadi env.ts dievaluasi ulang untuk tiap kasus.
// Nilai kosong (bukan undefined) mencegah dotenv mengisi dari file .env di root repo.
async function loadEnv(tag, { redirect = '', callback = '' } = {}) {
  process.env.GOOGLE_REDIRECT_URI = redirect;
  process.env.GOOGLE_CALLBACK_URL = callback;
  return (await import(`../src/config/env.ts?case=${tag}`)).env;
}

test('redirect URI default = PUBLIC_API_URL + /api/auth/google/callback', async () => {
  const env = await loadEnv('default');
  assert.equal(env.google.redirectUri, 'https://sakurasoft.my.id/api/auth/google/callback');
});

test('GOOGLE_CALLBACK_URL diterima sebagai alias GOOGLE_REDIRECT_URI', async () => {
  const env = await loadEnv('alias', { callback: 'https://sakurasoft.my.id/api/auth/google/callback' });
  assert.equal(env.google.redirectUri, 'https://sakurasoft.my.id/api/auth/google/callback');
});

test('GOOGLE_REDIRECT_URI menang atas GOOGLE_CALLBACK_URL', async () => {
  const env = await loadEnv('priority', { redirect: 'https://a.example/cb', callback: 'https://b.example/cb' });
  assert.equal(env.google.redirectUri, 'https://a.example/cb');
});

test('redirect URI beda host dari PUBLIC_API_URL memicu peringatan saat boot', async (t) => {
  const warn = t.mock.method(console, 'warn', () => {});
  await loadEnv('warn', { redirect: 'https://api.sakurasoft.my.id/api/auth/google/callback' });
  assert.ok(warn.mock.calls.some((c) => String(c.arguments[0]).includes('beda host')), 'harus ada peringatan beda host');
});

test('nilai env dibersihkan: kutip, spasi, dan alias nama variabel', async () => {
  process.env.GOOGLE_CLIENT_ID = '';
  process.env.GOOGLE_CLIENT_SECRET = '';
  process.env.GOOGLE_OAUTH_CLIENT_ID = '  "alias-1.apps.googleusercontent.com"\r';
  process.env.GOOGLE_OAUTH_CLIENT_SECRET = "'alias-secret'";
  const env = await loadEnv('alias-names');
  assert.equal(env.google.clientId, 'alias-1.apps.googleusercontent.com');
  assert.equal(env.google.clientSecret, 'alias-secret');
  delete process.env.GOOGLE_OAUTH_CLIENT_ID;
  delete process.env.GOOGLE_OAUTH_CLIENT_SECRET;
});

test('nilai contoh (your-client-id) dianggap kosong', async () => {
  process.env.GOOGLE_CLIENT_ID = 'your-client-id';
  process.env.GOOGLE_CLIENT_SECRET = 'secret-xyz';
  const env = await loadEnv('placeholder');
  assert.equal(env.google.clientId, '');
  process.env.GOOGLE_CLIENT_ID = 'cid-123.apps.googleusercontent.com';
});
