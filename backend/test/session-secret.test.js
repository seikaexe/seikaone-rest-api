import test from 'node:test';
import assert from 'node:assert/strict';

process.env.SESSION_SECRET = 'test-session-secret';

const { signToken, verifyToken } = await import('../src/services/auth.js');
const { getDb } = await import('../src/services/store.js');

test('token tetap valid saat secret db berubah bila SESSION_SECRET diisi', () => {
  const token = signToken('user-1');
  getDb().meta.secret = 'secret-dari-instance-lain';
  assert.equal(verifyToken(token), 'user-1');
});
