process.env.DATA_DIR = 'memory';
process.env.ALIGHT_SEND_COOLDOWN_MS = '60000';

import test from 'node:test';
import assert from 'node:assert/strict';

const am = await import('../src/scrape/alightmotion.js');
const ctrl = await import('../src/controllers/alightMotionController.js');

const realFetch = globalThis.fetch;
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
function mockFetch(handler) {
  const calls = [];
  globalThis.fetch = async (url, init) => {
    const c = { url: String(url), headers: init?.headers ?? {}, body: init?.body ? JSON.parse(init.body) : null };
    calls.push(c);
    return handler(c, calls.length);
  };
  return calls;
}
test.afterEach(() => { globalThis.fetch = realFetch; ctrl._resetCooldown(); });

test('code(): link langsung, bersarang, ter-encode ganda, &amp;, dan kode mentah', () => {
  assert.equal(am.code('https://x.firebaseapp.com/__/auth/action?mode=signIn&oobCode=ABC123_xyz-9&apiKey=k'), 'ABC123_xyz-9');
  const inner = 'https://alightcreative.com/?mode=signIn&oobCode=NESTEDcode123&lang=en';
  assert.equal(am.code(`https://alightmotion.page.link/?link=${encodeURIComponent(inner)}`), 'NESTEDcode123');
  assert.equal(am.code(`https://x.app/__/auth/links?link=${encodeURIComponent(encodeURIComponent(inner))}`), 'NESTEDcode123');
  assert.equal(am.code('https://a.app/?mode=signIn&amp;oobCode=AMPcode99'), 'AMPcode99');
  assert.equal(am.code('RAWcode_1234567-ok'), 'RAWcode_1234567-ok');
  assert.equal(am.code('https://alightcreative.com/tanpa-kode'), null);
  assert.equal(am.code(''), null);
  assert.equal(am.code(null), null);
  assert.equal(am.code(12345), null);
});

test('link(): dua panggilan Firebase dengan header app Android; tanpa header IP palsu', async () => {
  const calls = mockFetch(() => json({ kind: 'ok' }));
  const r = await am.link('user@example.com');
  assert.equal(r.ok, true);
  assert.equal(calls.length, 2);
  assert.match(calls[0].url, /\/createAuthUri\?key=/);
  assert.match(calls[1].url, /\/getOobConfirmationCode\?key=/);
  assert.equal(calls[1].body.email, 'user@example.com');
  assert.equal(calls[1].body.androidPackageName, 'com.alightcreative.motion');
  assert.equal(calls[0].headers['x-android-package'], 'com.alightcreative.motion');
  assert.ok(!Object.keys(calls[0].headers).some((h) => /forwarded|real-ip|client-ip/i.test(h)));
});

test('link(): error Firebase dipetakan (rate limit 429), jaringan 502, timeout 504', async () => {
  mockFetch((_c, n) => (n === 1 ? json({}) : json({ error: { code: 400, message: 'TOO_MANY_ATTEMPTS_TRY_LATER : Blocked all requests' } }, 400)));
  let r = await am.link('a@example.com');
  assert.deepEqual([r.ok, r.status, r.code], [false, 429, 'UPSTREAM_RATE_LIMIT']);
  assert.ok(!JSON.stringify(r).includes('Blocked all requests'), 'pesan mentah upstream tidak diteruskan ke klien');
  globalThis.fetch = async () => { throw new TypeError('fetch failed'); };
  r = await am.link('a@example.com');
  assert.deepEqual([r.ok, r.status, r.code], [false, 502, 'UPSTREAM_ERROR']);
  globalThis.fetch = async () => { const e = new Error('t'); e.name = 'TimeoutError'; throw e; };
  r = await am.link('a@example.com');
  assert.deepEqual([r.ok, r.status, r.code], [false, 504, 'UPSTREAM_TIMEOUT']);
});

test('auth(): sukses mengembalikan token & uid; kode hilang/kedaluwarsa/dipakai ditolak', async () => {
  const calls = mockFetch((c) => (c.url.includes('emailLinkSignin')
    ? json({ idToken: 'ID', refreshToken: 'REF', localId: 'UID', isNewUser: true })
    : json({ users: [{ localId: 'UID', email: 'user@example.com' }] })));
  let r = await am.auth('user@example.com', 'https://alightcreative.com/?oobCode=GOODcode12345');
  assert.deepEqual([r.ok, r.id, r.ref, r.uid, r.baru], [true, 'ID', 'REF', 'UID', true]);
  assert.equal(calls[0].body.oobCode, 'GOODcode12345');
  assert.equal(calls[1].body.idToken, 'ID');
  r = await am.auth('user@example.com', 'https://alightcreative.com/tanpa-kode');
  assert.deepEqual([r.ok, r.status, r.code], [false, 400, 'INVALID_LINK']);
  mockFetch(() => json({ error: { message: 'EXPIRED_OOB_CODE' } }, 400));
  r = await am.auth('user@example.com', 'https://a.app/?oobCode=EXPIREDcode123');
  assert.deepEqual([r.ok, r.status, r.code], [false, 400, 'VERIFY_FAILED']);
  assert.match(r.why, /kedaluwarsa/);
  mockFetch(() => json({ error: { message: 'INVALID_OOB_CODE' } }, 400));
  r = await am.auth('user@example.com', 'https://a.app/?oobCode=USEDcode1234567');
  assert.match(r.why, /tidak valid|sudah dipakai/);
});

const fakeRes = () => { const r = { code: 200, body: null, headers: {}, status(c) { r.code = c; return r; }, json(b) { r.body = b; return r; }, set(k, v) { r.headers[k] = v; } }; return r; };

test('controller /send: validasi email, sukses, cooldown per email, gagal tidak memicu cooldown', async () => {
  let res = fakeRes();
  await ctrl.send({ body: { email: 'bukan-email' } }, res);
  assert.deepEqual([res.code, res.body.error.code], [400, 'INVALID_EMAIL']);

  mockFetch(() => json({ ok: 1 }));
  res = fakeRes();
  await ctrl.send({ body: { email: ' User@Example.com ' } }, res);
  assert.equal(res.body.success, true);
  assert.match(res.body.orderId, /^SAKURA-PREM-\d{8}$/);
  assert.equal(res.body.email, 'user@example.com');

  res = fakeRes();
  await ctrl.send({ body: { email: 'user@example.com' } }, res);
  assert.deepEqual([res.code, res.body.error.code], [429, 'COOLDOWN']);
  assert.ok(Number(res.headers['Retry-After']) > 0);

  mockFetch(() => json({ error: { message: 'INVALID_EMAIL' } }, 400));
  res = fakeRes();
  await ctrl.send({ body: { email: 'lain@example.com' } }, res);
  assert.equal(res.code, 400);
  mockFetch(() => json({ ok: 1 }));
  res = fakeRes();
  await ctrl.send({ body: { email: 'lain@example.com' } }, res);
  assert.equal(res.body.success, true, 'setelah gagal, boleh coba lagi segera');
});

test('controller /verify: validasi link, protokol, dan hasil sukses', async () => {
  let res = fakeRes();
  await ctrl.verify({ body: { email: 'user@example.com' } }, res);
  assert.deepEqual([res.code, res.body.error.code], [400, 'INVALID_LINK']);
  res = fakeRes();
  await ctrl.verify({ body: { email: 'user@example.com', link: 'ftp://x/?oobCode=ABCDEFGHIJKL' } }, res);
  assert.equal(res.body.error.code, 'INVALID_LINK');
  res = fakeRes();
  await ctrl.verify({ body: { email: 'user@example.com', link: 'tidak-url' } }, res);
  assert.equal(res.body.error.code, 'INVALID_LINK');
  mockFetch((c) => (c.url.includes('emailLinkSignin') ? json({ idToken: 'ID', refreshToken: 'REF', localId: 'UID', isNewUser: false }) : json({ users: [] })));
  res = fakeRes();
  await ctrl.verify({ body: { email: 'user@example.com', link: 'https://alightcreative.com/?oobCode=GOODcode12345' } }, res);
  assert.match(res.body.orderId, /^SAKURA-PREM-\d{8}$/);
  delete res.body.orderId;
  assert.deepEqual(res.body, { success: true, verified: true, email: 'user@example.com', uid: 'UID', idToken: 'ID', refreshToken: 'REF', isNewUser: false });
});
