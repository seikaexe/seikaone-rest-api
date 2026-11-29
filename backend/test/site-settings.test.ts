process.env.DATA_DIR = 'memory';
process.env.DAY_RESET_OFFSET_MINUTES = '420';
process.env.ADMIN_EMAILS = 'owner@example.com';

import test from 'node:test';
import assert from 'node:assert/strict';

const site = await import('../src/services/siteSettings.ts');
const usage = await import('../src/services/usage.ts');
const users = await import('../src/services/users.ts');
const keys = await import('../src/services/keys.ts');
const { requireApiKey } = await import('../src/middleware/auth.ts');

function call(rawKey) {
  const handlers: Record<string, any> = {};
  const res: any = { headers: {}, statusCode: 200, set(k, v) { this.headers[k] = v; }, on(ev, fn) { handlers[ev] = fn; }, off() {} };
  const req: any = { get: (h) => (h.toLowerCase() === 'x-api-key' ? rawKey : ''), path: '/v1/x', baseUrl: '/api', method: 'GET' };
  let err: any = null;
  requireApiKey((req as any), res, (e: any) => { err = e ?? null; });
  return { err, finish: () => handlers.finish?.() };
}

test('maintenance & information disimpan dan dibaca kembali', () => {
  assert.deepEqual(site.siteSettings().maintenance.enabled, false);
  const m = site.setMaintenance({ enabled: true, message: '  Sedang perawatan.  ' });
  assert.equal(m.enabled, true);
  assert.equal(m.message, 'Sedang perawatan.');
  assert.ok(m.updatedAt);
  const i = site.setInformation({ title: '  Info  ', body: '  Isi informasi.  ' });
  assert.equal(i.title, 'Info');
  assert.equal(i.body, 'Isi informasi.');
  assert.equal(site.siteSettings().information.title, 'Info');
});

test('maintenance menutup endpoint untuk user biasa, Owner tetap lolos', async () => {
  const user = await users.register({ email: 'biasa@example.com', password: 'rahasia123' });
  const { key } = keys.createKey(user, 'x');
  site.setMaintenance({ enabled: true, message: 'Rawat' });
  const blocked = call(key);
  assert.equal(blocked.err.code, 'MAINTENANCE');
  assert.equal(blocked.err.status, 503);
  assert.equal(blocked.err.message, 'Rawat');

  const owner = users.loginWithGoogle({ sub: 'sub-owner', email: 'owner@example.com', name: 'Owner' });
  const ownerKey = keys.createKey(owner, 'o').key;
  const allowed = call(ownerKey);
  assert.equal(allowed.err, null);
  allowed.finish();

  site.setMaintenance({ enabled: false, message: '' });
  const normal = call(key);
  assert.equal(normal.err, null);
  normal.finish();
});

test('kuota reset 00:00 WIB (UTC+7), bukan 00:00 UTC', () => {
  assert.equal(usage.dayKey(new Date('2026-01-01T16:59:00Z')), '2026-01-01');
  assert.equal(usage.dayKey(new Date('2026-01-01T17:00:00Z')), '2026-01-02');
  assert.equal(usage.secondsUntilReset(new Date('2026-01-01T16:59:00Z')), 60);
  assert.equal(usage.secondsUntilReset(new Date('2026-01-01T17:00:00Z')), 86_400);
});
