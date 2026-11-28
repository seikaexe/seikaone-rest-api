import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from '../src/services/store.js';
import { createNekoRemote } from '../src/services/nekoDb.js';

// Klien NekoDB palsu (memori bersama) dengan bentuk API yang sama: list/insert/update + ready.
function fakeNeko() {
  const rows = new Map(); let n = 0;
  const client = {
    ready: Promise.resolve(true), clearCache() {},
    async list() { return [...rows].map(([_id, d]) => ({ _id, ...d })); },
    async insert(_c, d) { const id = `id${++n}`; rows.set(id, { ...d }); return id; },
    async delete(_c, id) { rows.delete(id); return 'ok'; },
    async update(_c, id, d) { rows.set(id, { ...rows.get(id), ...d }); return 'ok'; },
  };
  return { rows, client };
}
const inst = (client) => createStore({ mode: 'neko', remote: createNekoRemote({ client }), github: { syncTtlMs: 0, softFlushMs: 3_600_000 } });

test('NekoDB: secret sesi dibagi antar instance dan data tersinkron', async () => {
  const { client, rows } = fakeNeko();
  const a = inst(client), b = inst(client);
  await a.ensureLoaded(); await b.ensureLoaded();
  assert.equal(a.getDb().meta.secret, b.getDb().meta.secret);
  a.getDb().users.push({ id: 'u1', email: 'a@x.id' }); a.save(); await a.flush();
  await b.sync(0);
  assert.equal(b.getDb().users[0]?.email, 'a@x.id');
  assert.ok([...rows.values()].some((d) => d.name === 'users.json'));
});

test('NekoDB: dua instance menulis bersamaan, keduanya selamat (merge)', async () => {
  const { client } = fakeNeko();
  const a = inst(client), b = inst(client);
  await a.ensureLoaded(); await b.ensureLoaded();
  a.getDb().users.push({ id: 'u1' }); a.save();
  b.getDb().users.push({ id: 'u2' }); b.save();
  await a.flush(); await b.flush();
  assert.deepEqual(b.getDb().users.map((u) => u.id).sort(), ['u1', 'u2']);
  await a.sync(0);
  assert.deepEqual(a.getDb().users.map((u) => u.id).sort(), ['u1', 'u2']);
});
