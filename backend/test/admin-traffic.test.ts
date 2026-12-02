process.env.DATA_DIR = 'memory';

import test from 'node:test';
import assert from 'node:assert/strict';

const { getDb } = await import('../src/services/store.ts');
const usage = await import('../src/services/usage.ts');
const admin = await import('../src/services/admin.ts');

test('traffic admin: grafik 24 jam, 14 hari, rincian status, endpoint dan member teratas', () => {
  const db = getDb();
  const user = { id: 'u-traffic', email: 't@example.com', name: 'Tester', role: 'user', plan: 'free', createdAt: new Date().toISOString() } as never;
  db.users.push(user);
  const key = { id: 'k1', userId: 'u-traffic', prefix: 'sk_', last4: 'abcd' } as never;
  for (const status of [200, 200, 404, 500]) {
    const slot = usage.reserveUsage(user);
    usage.completeUsage({ user, key, method: 'GET', route: '/api/tiktok/downloader', status, ms: 10, slot });
  }
  const t = admin.traffic();
  assert.equal(t.hourly.length, 24);
  assert.equal(t.daily.length, 14);
  assert.equal(t.totals.last24h, 4);
  assert.equal(t.totals.errors24h, 2);
  assert.equal(t.totals.errorRate24h, 50);
  assert.equal(t.totals.thisHour, 4);
  assert.deepEqual(t.status, { s2xx: 2, s3xx: 0, s4xx: 1, s5xx: 1, total: 4 });
  assert.equal(t.topEndpoints[0]?.endpoint, 'GET /api/tiktok/downloader');
  assert.equal(t.topEndpoints[0]?.count, 4);
  assert.equal(t.topUsers[0]?.name, 'Tester');
  assert.equal(t.recent.length, 4);
  assert.equal(t.recent[0]?.user, 'Tester');
});
