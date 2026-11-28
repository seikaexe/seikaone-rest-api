// Tanpa FREE_DAILY_LIMIT: default harus 100/hari untuk user, admin unlimited.
process.env.DATA_DIR = 'memory';
delete process.env.FREE_DAILY_LIMIT;
process.env.ADMIN_EMAILS = 'seikageen@gmail.com';

import test from 'node:test';
import assert from 'node:assert/strict';

const { quotaFor, planOf } = await import('../src/services/plans.js');
const { env } = await import('../src/config/env.js');

test('default: user 100 request/hari', () => {
  assert.equal(env.freeDailyLimit, 100);
  assert.equal(planOf('free').dailyLimit, 100);
  assert.deepEqual({ unlimited: quotaFor({ role: 'user', plan: 'free' }).unlimited, limit: quotaFor({ role: 'user', plan: 'free' }).limit }, { unlimited: false, limit: 100 });
  assert.equal(quotaFor({ role: 'user', plan: 'plan-tidak-dikenal' }).limit, 100);
});

test('default: seikageen@gmail.com adalah admin email, kuota admin tanpa batas', () => {
  assert.deepEqual(env.adminEmails, ['seikageen@gmail.com']);
  const q = quotaFor({ role: 'admin', plan: 'free' });
  assert.equal(q.unlimited, true);
  assert.equal(q.limit, null);
});
