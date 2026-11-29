process.env.DATA_DIR = 'memory';
process.env.ADMIN_EMAILS = 'boss@example.com';

import test from 'node:test';
import assert from 'node:assert/strict';

const users = await import('../src/services/users.ts');
const { signToken, verifyToken } = await import('../src/services/auth.ts');
const keys = await import('../src/services/keys.ts');
const usage = await import('../src/services/usage.ts');
const { requireApiKey } = await import('../src/middleware/auth.ts');
const { getDb } = await import('../src/services/store.ts');

const google = (email, sub = `sub-${email}`) => users.loginWithGoogle({ sub, email, name: 'Tester', picture: '' });

test('register + login, password di-hash, email unik', async () => {
  const u = await users.register({ email: 'a@example.com', password: 'rahasia123' });
  assert.ok(u.passwordHash!.includes(':') && !u.passwordHash!.includes('rahasia123'));
  assert.equal(u.name, 'a');
  assert.equal(u.role, 'user');
  await assert.rejects(() => users.register({ email: 'a@example.com', password: 'rahasia123' }), /terdaftar/);
  assert.equal((await users.login({ email: 'a@example.com', password: 'rahasia123' })).id, u.id);
  await assert.rejects(() => users.login({ email: 'a@example.com', password: 'salah' }), /salah/);
  await assert.rejects(() => users.login({ email: 'tidak@ada.com', password: 'x' }), /salah/);
});

test('admin hanya lewat Google: register/login password dengan email admin ditolak', async () => {
  await assert.rejects(() => users.register({ email: 'boss@example.com', password: 'rahasia123' }), (e: any) => e.code === 'ADMIN_GOOGLE_ONLY');
  await assert.rejects(() => users.login({ email: 'boss@example.com', password: 'rahasia123' }), (e: any) => e.code === 'ADMIN_GOOGLE_ONLY');
  const admin = google('boss@example.com');
  assert.equal(admin.role, 'admin');
  assert.equal(users.publicUser(admin).unlimited, true);
  assert.equal(users.publicUser(admin).dailyLimit, null);
  assert.equal(google('biasa@example.com').role, 'user');
});

test('akun admin lama (password, belum terverifikasi) tidak lagi admin sampai login Google; password dibuang', () => {
  const legacy = { id: 'legacy-1', email: 'boss@example.com', name: 'Old', passwordHash: 'aa:bb', role: 'admin', plan: 'premium', createdAt: new Date().toISOString(), usage: { total: 0, errors: 0, daily: {}, hourly: {} } };
  getDb().users = getDb().users.filter((u) => u.email !== 'boss@example.com');
  getDb().users.push((legacy as any));
  assert.equal(users.findById('legacy-1')!.role, 'user', 'tanpa verifikasi Google, bukan admin');
  const after = google('boss@example.com', 'google-boss');
  assert.equal(after.id, 'legacy-1', 'akun lama ditautkan, bukan duplikat');
  assert.equal(after.role, 'admin');
  assert.equal(after.passwordHash, null);
});

test('token: valid, dirusak, dan kedaluwarsa', () => {
  const t = signToken('user-1');
  assert.equal(verifyToken(t), 'user-1');
  assert.equal(verifyToken(t.slice(0, -2) + 'xx'), null);
  assert.equal(verifyToken(signToken('user-1', -1000)), null);
  assert.equal(verifyToken('sampah'), null);
});

test('API key: hanya hash yang disimpan, bisa dihapus permanen, ada batas jumlah', async () => {
  const u = await users.register({ email: 'k@example.com', password: 'rahasia123' });
  const { key, record } = keys.createKey(u, 'app');
  assert.ok(key.startsWith('sk_'));
  const stored = getDb().keys.find((k) => k.id === record.id);
  assert.notEqual(stored!.hash, key);
  assert.ok(!JSON.stringify(stored).includes(key));
  assert.equal(keys.findActiveByRaw(key)!.id, record.id);
  assert.equal(keys.findActiveByRaw(key + 'x'), null);
  keys.createKey(u, 'dua');
  keys.createKey(u, 'tiga');
  assert.throws(() => keys.createKey(u, 'empat'), /Batas 3/);
  keys.revokeKey(u.id, record.id);
  assert.equal(keys.findActiveByRaw(key), null);
  assert.equal(getDb().keys.some((k) => k.id === record.id), false, 'record key dihapus permanen');
  assert.equal(keys.createKey(u, 'pengganti').record.label, 'pengganti');
});

function call(rawKey) {
  const handlers: Record<string, any> = {};
  const res: any = { headers: {}, statusCode: 200, set(k, v) { this.headers[k] = v; }, on(ev, fn) { handlers[ev] = fn; }, off() {} };
  const req: any = { get: (h) => (h.toLowerCase() === 'x-api-key' ? rawKey : ''), path: '/v1/x', baseUrl: '/api', method: 'POST' };
  let err: any = null;
  requireApiKey((req as any), res, (e: any) => { err = e ?? null; });
  return { req, res, err, finish: () => handlers.finish?.() };
}

test('requireApiKey: tolak tanpa/palsu, hitung pemakaian, limit harian user', async () => {
  const u = await users.register({ email: 'l@example.com', password: 'rahasia123' });
  const { key } = keys.createKey(u, 'x');
  assert.equal(call(undefined).err.code, 'API_KEY_REQUIRED');
  assert.equal(call('sk_palsu_palsu_palsu').err.code, 'INVALID_API_KEY');
  for (let i = 0; i < 200; i++) {
    if (i && i % 50 === 0) usage._resetMinute(); // Free juga dibatasi 60/menit
    const c = call(key);
    assert.equal(c.err, null);
    assert.equal(c.res.headers['X-RateLimit-Remaining'], String(199 - i));
    c.finish();
  }
  assert.equal(usage.todayCount(u), 200);
  usage._resetMinute();
  const blocked = call(key);
  assert.equal(blocked.err.code, 'DAILY_LIMIT');
  assert.equal(blocked.err.status, 429);
  assert.equal(blocked.res.headers['X-RateLimit-Limit'], '200');
  assert.equal(blocked.res.headers['X-RateLimit-Remaining'], '0');
  assert.ok(Number(blocked.res.headers['Retry-After']) > 0);
  blocked.finish();
  assert.equal(usage.todayCount(u), 200, 'request yang ditolak tidak dihitung');
  assert.equal(u.usage.total, 200);
  assert.equal(usage.trafficLast24h(u).length, 24);
  assert.equal(usage.trafficLast24h(u).at(-1)!.requests, 200);
  assert.ok(getDb().logs.every((l) => !('body' in l) && !('ip' in l)));
});

test('kuota tidak bisa dilampaui oleh request paralel (slot diambil sebelum handler selesai)', async () => {
  const u = await users.register({ email: 'par@example.com', password: 'rahasia123' });
  users.setPlan('par@example.com', 'premium'); // tanpa limit per menit, jadi yang diuji hanya kuota harian
  const { key } = keys.createKey(u, 'par');
  const results = Array.from({ length: 605 }, () => call(key)); // tanpa finish(): semua "sedang berjalan"
  assert.equal(results.filter((r) => r.err === null).length, 600);
  assert.equal(results.filter((r) => r.err?.code === 'DAILY_LIMIT').length, 5);
  assert.equal(usage.todayCount(u), 600);
});

test('admin: kuota tanpa batas, tetap tercatat', () => {
  const admin = google('boss@example.com', 'google-boss');
  const { key } = keys.createKey(admin, 'admin-key');
  for (let i = 0; i < 12; i++) {
    const c = call(key);
    assert.equal(c.err, null, `request ke-${i + 1} harus lolos`);
    assert.equal(c.res.headers['X-RateLimit-Limit'], 'unlimited');
    assert.equal(c.res.headers['X-RateLimit-Remaining'], 'unlimited');
    c.finish();
  }
  assert.equal(usage.todayCount(admin), 12);
});

test('admin setPlan menaikkan limit user', async () => {
  const u = await users.register({ email: 'p@example.com', password: 'rahasia123' });
  users.setPlan('p@example.com', 'premium');
  assert.equal(users.publicUser(u).plan, 'premium');
  assert.equal(users.publicUser(u).dailyLimit, 600);
  assert.throws(() => users.setPlan('x@tidak.ada', 'premium'), /tidak ditemukan/);
});

test('register bersamaan dengan email sama: hanya satu yang berhasil', async () => {
  const results = await Promise.allSettled([
    users.register({ email: 'race@example.com', password: 'rahasia123' }),
    users.register({ email: 'race@example.com', password: 'rahasia123' }),
  ]);
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
  assert.equal(getDb().users.filter((u) => u.email === 'race@example.com').length, 1);
});

test('akun Google tanpa password: login password ditolak, bisa set password pertama', async () => {
  const g = google('gonly@example.com');
  assert.equal(users.publicUser(g).hasPassword, false);
  await assert.rejects(() => users.login({ email: 'gonly@example.com', password: 'apapun123' }), (e: any) => e.code === 'INVALID_CREDENTIALS');
  await users.changePassword(g, { next: 'passwordbaru1' });
  assert.equal((await users.login({ email: 'gonly@example.com', password: 'passwordbaru1' })).id, g.id);
  await assert.rejects(() => users.changePassword(g, { current: 'salah', next: 'passwordbaru2' }), /saat ini salah/);
});

test('leaderboard publik menyamarkan nama bawaan (bagian depan email)', async () => {
  const { leaderboard } = await import('../src/controllers/accountController.ts');
  const u = await users.register({ email: 'rahasiabanget@example.com', password: 'rahasia123' });
  u.usage.total = 5;
  let out: any;
  leaderboard(({} as any), ({ json: (b: any) => { out = b; } } as any));
  const row = out.leaderboard.find((r) => r.requests === 5);
  assert.ok(row && !JSON.stringify(out).includes('rahasiabanget'));
});
