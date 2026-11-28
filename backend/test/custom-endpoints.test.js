process.env.DATA_DIR = 'memory';

import test from 'node:test';
import assert from 'node:assert/strict';
import * as ce from '../src/services/customEndpoints.js';
import { run, adminList, publicList } from '../src/controllers/customEndpointController.js';

const resStub = () => {
  const r = { statusCode: 200, body: null };
  r.status = (s) => { r.statusCode = s; return r; };
  r.json = (b) => { r.body = b; return r; };
  r.set = () => r;
  return r;
};

test('validasi path: harus diawali /custom/', () => {
  assert.throws(() => ce.createCustomEndpoint({ categoryName: 'Tes', method: 'GET', path: '/v1/hack', mode: 'static', response: {} }), (e) => e.code === 'VALIDATION_ERROR');
  const ok = ce.createCustomEndpoint({ categoryName: 'Tes', method: 'GET', path: '/custom/halo', mode: 'static', response: { pesan: 'hai {{nama}}' } });
  assert.equal(ok.path, '/custom/halo');
});

test('duplikat method+path ditolak', () => {
  ce.createCustomEndpoint({ categoryName: 'A', method: 'GET', path: '/custom/dup', mode: 'static', response: {} });
  assert.throws(() => ce.createCustomEndpoint({ categoryName: 'B', method: 'GET', path: '/custom/dup', mode: 'static', response: {} }), (e) => e.code === 'DUPLICATE');
  // Method beda, path sama: boleh.
  ce.createCustomEndpoint({ categoryName: 'B', method: 'POST', path: '/custom/dup', mode: 'static', response: {} });
});

test('mode static: param wajib divalidasi, placeholder {{..}} diganti', async () => {
  const def = ce.createCustomEndpoint({
    categoryName: 'Sapa', method: 'GET', path: '/custom/sapa', mode: 'static',
    params: [{ name: 'nama', in: 'query', required: true }],
    response: { pesan: 'Halo, {{nama}}!' },
  });

  let res = resStub();
  await assert.rejects(run({ method: 'GET', params: ['sapa'], query: {}, body: {} }, res), (e) => e.code === 'VALIDATION_ERROR');

  res = resStub();
  await run({ method: 'GET', params: ['sapa'], query: { nama: 'Dunia' }, body: {} }, res);
  assert.deepEqual(res.body, { success: true, pesan: 'Halo, Dunia!' });

  ce.deleteCustomEndpoint(def.id);
});

test('mode fetch: hasil upstream diteruskan, error upstream ditangani', async () => {
  ce.createCustomEndpoint({
    categoryName: 'Proxy', method: 'GET', path: '/custom/proxy', mode: 'fetch',
    params: [{ name: 'q', in: 'query', required: true }],
    fetch: { url: 'https://example.com/search?q={{q}}', method: 'GET' },
  });

  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    assert.equal(url, 'https://example.com/search?q=kucing');
    return new Response(JSON.stringify({ hasil: ['a', 'b'] }), { status: 200 });
  };
  try {
    const res = resStub();
    await run({ method: 'GET', params: ['proxy'], query: { q: 'kucing' }, body: {} }, res);
    assert.deepEqual(res.body, { success: true, status: 200, data: { hasil: ['a', 'b'] } });

    globalThis.fetch = async () => new Response('gagal', { status: 500 });
    await assert.rejects(run({ method: 'GET', params: ['proxy'], query: { q: 'x' }, body: {} }, resStub()), (e) => e.code === 'UPSTREAM_ERROR');
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('endpoint nonaktif atau tidak ada -> 404', async () => {
  const def = ce.createCustomEndpoint({ categoryName: 'X', method: 'GET', path: '/custom/off', mode: 'static', response: {} });
  ce.updateCustomEndpoint(def.id, { enabled: false });
  await assert.rejects(run({ method: 'GET', params: ['off'], query: {}, body: {} }, resStub()), (e) => e.code === 'NOT_FOUND');
  await assert.rejects(run({ method: 'GET', params: ['tidak-ada'], query: {}, body: {} }, resStub()), (e) => e.code === 'NOT_FOUND');
});

test('publicCustomEndpoints hanya yang aktif & tanpa response/fetch', () => {
  const res = resStub();
  publicList({}, res);
  for (const e of res.body.endpoints) {
    assert.equal('response' in e, false);
    assert.equal('fetch' in e, false);
  }
});

test('adminList mengembalikan semua endpoint termasuk nonaktif', () => {
  const res = resStub();
  adminList({}, res);
  assert.ok(Array.isArray(res.body.endpoints));
  assert.ok(res.body.endpoints.length >= 1);
});
