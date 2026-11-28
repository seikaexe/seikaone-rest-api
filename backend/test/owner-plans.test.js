process.env.DATA_DIR = 'memory';
delete process.env.FREE_DAILY_LIMIT;
process.env.ADMIN_EMAILS = 'boss@example.com';

import test from 'node:test';
import assert from 'node:assert/strict';

const users = await import('../src/services/users.js');
const keys = await import('../src/services/keys.js');
const usage = await import('../src/services/usage.js');
const { quotaFor, planOf, allPlans } = await import('../src/services/plans.js');
const { requireApiKey, requireApiKeyFor, hasOwnerKey } = await import('../src/middleware/auth.js');

const google = (email) => users.loginWithGoogle({ sub: `sub-${email}`, email, name: 'Tester', picture: 'https://lh3.example/photo.jpg' });

function call(guard, rawKey) {
  const handlers = {};
  const res = { headers: {}, statusCode: 200, set(k, v) { this.headers[k] = v; }, on(ev, fn) { handlers[ev] = fn; }, off() {} };
  const req = { get: (h) => (h.toLowerCase() === 'x-api-key' ? rawKey : ''), path: '/v1/x', baseUrl: '/api', method: 'POST' };
  let err = null;
  guard(req, res, (e) => { err = e ?? null; });
  return { req, res, err, finish: () => handlers.finish?.() };
}

test('katalog paket: Free 100/hari + 60/menit, Premium 600, Enterprise 3000', () => {
  assert.deepEqual(allPlans().map((p) => p.id), ['free', 'premium', 'enterprise']);
  assert.equal(planOf('free').dailyLimit, 100);
  assert.equal(quotaFor({ role: 'user', plan: 'free' }).perMinute, 60);
  assert.equal(quotaFor({ role: 'user', plan: 'free' }).features.alight, 5);
  assert.equal(quotaFor({ role: 'user', plan: 'premium' }).limit, 600);
  assert.equal(quotaFor({ role: 'user', plan: 'premium' }).perMinute, null);
  assert.equal(quotaFor({ role: 'user', plan: 'premium' }).features.alight, 50);
  assert.equal(quotaFor({ role: 'user', plan: 'enterprise' }).limit, 3000);
  assert.equal(quotaFor({ role: 'user', plan: 'enterprise' }).features.alight, 200);
});

test('Owner: unlimited permanen, plan Owner, centang biru (verified) di publicUser', () => {
  const owner = google('boss@example.com');
  const q = quotaFor(owner);
  assert.deepEqual({ u: q.unlimited, l: q.limit, m: q.perMinute, a: q.features.alight, p: q.plan.id }, { u: true, l: null, m: null, a: null, p: 'owner' });
  const pub = users.publicUser(owner);
  assert.equal(pub.isOwner, true);
  assert.equal(pub.verified, true);
  assert.equal(pub.planName, 'Owner');
  const biasa = users.publicUser(google('biasa@example.com'));
  assert.equal(biasa.verified, false);
  assert.equal(biasa.isOwner, false);
});

test('limit per menit Free (60/menit) menolak request ke-61 dengan RATE_LIMITED + Retry-After', async () => {
  usage._resetMinute();
  const u = await users.register({ email: 'menit@example.com', password: 'rahasia123' });
  const { key } = keys.createKey(u, 'm');
  for (let i = 0; i < 60; i++) {
    const c = call(requireApiKey, key);
    assert.equal(c.err, null, `request ke-${i + 1} lolos`);
    c.finish();
  }
  const blocked = call(requireApiKey, key);
  assert.equal(blocked.err.code, 'RATE_LIMITED');
  assert.equal(blocked.err.status, 429);
  assert.ok(Number(blocked.res.headers['Retry-After']) >= 1);
  assert.equal(usage.todayCount(u), 60, 'request yang ditolak tidak dihitung');
});

test('Premium bebas limit per menit', async () => {
  usage._resetMinute();
  const u = await users.register({ email: 'prem@example.com', password: 'rahasia123' });
  users.setPlan('prem@example.com', 'premium');
  const { key } = keys.createKey(u, 'p');
  for (let i = 0; i < 90; i++) { const c = call(requireApiKey, key); assert.equal(c.err, null); c.finish(); }
});

test('sub-limit Alight Motion: Free 5/hari lalu FEATURE_LIMIT; endpoint lain tidak terpengaruh', async () => {
  usage._resetMinute();
  const u = await users.register({ email: 'alight@example.com', password: 'rahasia123' });
  const { key } = keys.createKey(u, 'a');
  const alight = requireApiKeyFor('alight');
  for (let i = 0; i < 5; i++) { const c = call(alight, key); assert.equal(c.err, null, `alight ke-${i + 1}`); c.finish(); }
  const blocked = call(alight, key);
  assert.equal(blocked.err.code, 'FEATURE_LIMIT');
  assert.equal(blocked.err.status, 429);
  assert.equal(usage.todayCount(u), 5, 'penolakan tidak menambah kuota harian');
  const other = call(requireApiKey, key);
  assert.equal(other.err, null, 'endpoint non-Alight masih jalan');
  other.finish();
});

test('Owner bebas semua limit (harian, per menit, Alight) dan kunci Owner dikenali hasOwnerKey', () => {
  usage._resetMinute();
  const owner = google('boss@example.com');
  const { key } = keys.createKey(owner, 'o');
  const alight = requireApiKeyFor('alight');
  for (let i = 0; i < 300; i++) { const c = call(i % 2 ? alight : requireApiKey, key); assert.equal(c.err, null, `request ke-${i + 1}`); c.finish(); }
  const req = { get: (h) => (h.toLowerCase() === 'x-api-key' ? key : '') };
  assert.equal(hasOwnerKey(req), true);
  const u = google('bukanowner@example.com');
  const k2 = keys.createKey(u, 'x').key;
  assert.equal(hasOwnerKey({ get: (h) => (h.toLowerCase() === 'x-api-key' ? k2 : '') }), false);
  assert.equal(hasOwnerKey({ get: () => '' }), false);
});

test('custom API key: hanya Owner, validasi, bisa diganti kapan saja, key lama dicabut, hanya hash disimpan', async () => {
  const owner = google('boss@example.com');
  const a = 'owner-custom-key-0001';
  const r1 = keys.setCustomKey(owner, a);
  assert.equal(r1.key, a);
  assert.equal(r1.record.custom, true);
  assert.equal(r1.record.prefix, 'owne');
  assert.equal(keys.findActiveByRaw(a).id, r1.record.id);
  const b = 'Owner.Custom_Key-0002';
  const r2 = keys.setCustomKey(owner, b);
  assert.equal(keys.findActiveByRaw(a), null, 'key lama dicabut');
  assert.equal(keys.findActiveByRaw(b).id, r2.record.id);
  // mengulang key yang sama tetap berhasil
  assert.equal(keys.setCustomKey(owner, b).key, b);
  assert.equal(keys.findActiveByRaw(b).userId, owner.id);
  for (const bad of ['pendek', 'ada spasi di dalam key ini', 'a'.repeat(101), 'key-dengan-simbol-aneh-!!!', '', null]) {
    assert.throws(() => keys.setCustomKey(owner, bad), (e) => e.code === 'VALIDATION_ERROR', String(bad));
  }
  const biasa = await users.register({ email: 'nonowner@example.com', password: 'rahasia123' });
  assert.throws(() => keys.setCustomKey(biasa, 'custom-key-untuk-biasa-1'), (e) => e.code === 'FORBIDDEN');
});

test('custom API key tidak boleh bentrok dengan key aktif milik akun lain', async () => {
  const biasa = await users.register({ email: 'tabrak@example.com', password: 'rahasia123' });
  const { key } = keys.createKey(biasa, 'x');
  const owner = google('boss@example.com');
  assert.throws(() => keys.setCustomKey(owner, key), (e) => e.code === 'KEY_TAKEN');
});

// ---- Foto profil ----
const tinyJpeg = () => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(400, 1), Buffer.from([0xff, 0xd9])]);
const dataUrl = (type, buf) => `data:image/${type};base64,${buf.toString('base64')}`;

test('avatar: JPEG/PNG/WebP valid disimpan; foto Google tidak menimpa foto unggahan; hapus memulihkan foto Google', async () => {
  const u = google('foto@example.com');
  assert.equal(users.publicUser(u).avatar, 'https://lh3.example/photo.jpg');
  const jpeg = dataUrl('jpeg', tinyJpeg());
  users.setAvatar(u, jpeg);
  assert.equal(users.publicUser(u).avatar, jpeg);
  google('foto@example.com'); // login Google lagi
  assert.equal(users.publicUser(u).avatar, jpeg, 'foto unggahan dipertahankan');
  const png = dataUrl('png', Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(300, 2)]));
  users.setAvatar(u, png);
  assert.equal(u.avatar, png);
  const webp = dataUrl('webp', Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBP'), Buffer.alloc(300, 3)]));
  users.setAvatar(u, webp);
  assert.equal(u.avatar, webp);
  users.clearAvatar(u);
  assert.equal(users.publicUser(u).avatar, null);
  google('foto@example.com');
  assert.equal(users.publicUser(u).avatar, 'https://lh3.example/photo.jpg', 'foto Google kembali setelah hapus');
});

test('avatar: tolak SVG, tipe palsu, terlalu besar, dan data rusak', () => {
  const u = google('foto2@example.com');
  const reject = (img, code) => assert.throws(() => users.setAvatar(u, img), (e) => e.code === code, String(img).slice(0, 40));
  reject('data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=', 'INVALID_IMAGE');
  reject('data:text/html;base64,PGgxPmhpPC9oMT4=', 'INVALID_IMAGE');
  reject('https://evil.example/x.jpg', 'INVALID_IMAGE');
  reject(dataUrl('jpeg', Buffer.alloc(500, 7)), 'INVALID_IMAGE'); // bukan magic bytes JPEG
  reject(dataUrl('png', tinyJpeg()), 'INVALID_IMAGE'); // label PNG, isi JPEG
  reject(dataUrl('jpeg', Buffer.alloc(10)), 'INVALID_IMAGE');
  reject(dataUrl('jpeg', Buffer.concat([Buffer.from([0xff, 0xd8]), Buffer.alloc(160_000)])), 'IMAGE_TOO_LARGE');
  assert.equal(users.publicUser(u).avatar, 'https://lh3.example/photo.jpg', 'avatar tidak berubah saat ditolak');
});

test('leaderboard menandai owner', async () => {
  const { leaderboard } = await import('../src/controllers/accountController.js');
  const owner = google('boss@example.com');
  usage.ensureUsage(owner).total = 9999;
  let out;
  leaderboard({}, { json: (b) => { out = b; } });
  const row = out.leaderboard.find((r) => r.requests === 9999);
  assert.equal(row.owner, true);
  assert.equal(row.plan, 'Owner');
});
