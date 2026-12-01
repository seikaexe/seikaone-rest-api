process.env.DATA_DIR = 'memory';

import test from 'node:test';
import assert from 'node:assert/strict';
import * as ce from '../src/services/customEndpoints.ts';
import { run, adminList, publicList } from '../src/controllers/customEndpointController.ts';

const resStub = () => {
  const r: any = { statusCode: 200, body: null };
  r.status = (s) => { r.statusCode = s; return r; };
  r.json = (b) => { r.body = b; return r; };
  r.set = () => r;
  return r;
};

test('validasi path: path cadangan ditolak dan path /api/<nama> diterima', () => {
  assert.throws(() => ce.createCustomEndpoint({ categoryName: 'Tes', method: 'GET', path: '/me/hack', mode: 'static', response: {} }), (e: any) => e.code === 'VALIDATION_ERROR');
  const ok = ce.createCustomEndpoint({ categoryName: 'Tes', method: 'GET', path: '/halo', mode: 'static', response: { pesan: 'hai {{nama}}' } });
  assert.equal(ok.path, '/halo');
});

test('duplikat method+path ditolak', () => {
  ce.createCustomEndpoint({ categoryName: 'A', method: 'GET', path: '/dup', mode: 'static', response: {} });
  assert.throws(() => ce.createCustomEndpoint({ categoryName: 'B', method: 'GET', path: '/dup', mode: 'static', response: {} }), (e: any) => e.code === 'DUPLICATE');
  // Method beda, path sama: boleh.
  ce.createCustomEndpoint({ categoryName: 'B', method: 'POST', path: '/dup', mode: 'static', response: {} });
});

test('mode static: param wajib divalidasi, placeholder {{..}} diganti', async () => {
  const def = ce.createCustomEndpoint({
    categoryName: 'Sapa', method: 'GET', path: '/sapa', mode: 'static',
    params: [{ name: 'nama', in: 'query', required: true }],
    response: { pesan: 'Halo, {{nama}}!' },
  });

  let res = resStub();
  await assert.rejects(run(({ method: 'GET', params: (['sapa'] as any), query: {}, body: {} } as any), res), (e: any) => e.code === 'VALIDATION_ERROR');

  res = resStub();
  await run(({ method: 'GET', params: (['sapa'] as any), query: { nama: 'Dunia' }, body: {} } as any), res);
  assert.deepEqual(res.body, { success: true, pesan: 'Halo, Dunia!' });

  ce.deleteCustomEndpoint(def.id);
});

test('mode fetch: hasil upstream diteruskan, error upstream ditangani', async () => {
  ce.createCustomEndpoint({
    categoryName: 'Proxy', method: 'GET', path: '/proxy', mode: 'fetch',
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
    await run(({ method: 'GET', params: (['proxy'] as any), query: { q: 'kucing' }, body: {} } as any), res);
    assert.deepEqual(res.body, { success: true, status: 200, data: { hasil: ['a', 'b'] } });

    globalThis.fetch = async () => new Response('gagal', { status: 500 });
    await assert.rejects(run(({ method: 'GET', params: (['proxy'] as any), query: { q: 'x' }, body: {} } as any), resStub()), (e: any) => e.code === 'UPSTREAM_ERROR');
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('endpoint nonaktif atau tidak ada -> 404', async () => {
  const def = ce.createCustomEndpoint({ categoryName: 'X', method: 'GET', path: '/off', mode: 'static', response: {} });
  ce.updateCustomEndpoint(def.id, { enabled: false });
  await assert.rejects(run(({ method: 'GET', params: (['off'] as any), query: {}, body: {} } as any), resStub()), (e: any) => e.code === 'NOT_FOUND');
  await assert.rejects(run(({ method: 'GET', params: (['tidak-ada'] as any), query: {}, body: {} } as any), resStub()), (e: any) => e.code === 'NOT_FOUND');
});

test('publicCustomEndpoints hanya yang aktif & tanpa response/fetch', () => {
  const res = resStub();
  publicList(({} as any), res);
  for (const e of res.body.endpoints) {
    assert.equal('response' in e, false);
    assert.equal('fetch' in e, false);
  }
});

test('adminList mengembalikan semua endpoint termasuk nonaktif', () => {
  const res = resStub();
  adminList(({} as any), res);
  assert.ok(Array.isArray(res.body.endpoints));
  assert.ok(res.body.endpoints.length >= 1);
});

/* ---------- Kategori otomatis di Docs ---------- */
import { endpointCategories, endpointCount, categoryCount, categoryChoices } from '../src/services/endpointCatalog.ts';
import { adminCreate, adminUpdate } from '../src/controllers/customEndpointController.ts';
import { getDocs } from '../src/controllers/apiController.ts';
import { buildOpenApi } from '../src/services/openapi.ts';

test('endpoint baru otomatis muncul di Docs dalam kategori barunya (juga OpenAPI dan hitungan)', () => {
  const before = { e: endpointCount(), c: categoryCount() };
  const res = resStub();
  adminCreate(({ body: { categoryName: 'Cuaca Harian', method: 'GET', path: '/cuaca/kota', mode: 'static', params: [{ name: 'kota', in: 'query', required: true }], response: { suhu: 30 } } } as any), res);
  assert.equal(res.statusCode, 201);
  assert.equal(endpointCount(), before.e + 1);
  assert.equal(categoryCount(), before.c + 1);

  const docs = resStub();
  getDocs(({} as any), docs);
  const cat = docs.body.categories.find((c) => c.name === 'Cuaca Harian');
  assert.ok(cat, 'kategori baru ada di Docs');
  assert.deepEqual(cat.endpoints.map((e: any) => `${e.method} ${e.path}`), ['GET /api/cuaca/kota']);
  assert.equal(cat.endpoints[0].params[0].name, 'kota');
  assert.ok(buildOpenApi().paths['/api/cuaca/kota']?.get);
});

test('kategori sudah ada (beda huruf besar/kecil): digabung ke kategori itu, termasuk kategori bawaan', () => {
  const builtin = endpointCategories().find((c) => c.builtin);
  assert.ok(builtin, 'ada kategori bawaan (Downloader)');
  const res = resStub();
  adminCreate(({ body: { categoryName: builtin.name.toUpperCase(), method: 'GET', path: '/gabung/satu', mode: 'static', response: {} } } as any), res);
  assert.equal(res.body.endpoint.categoryName, builtin.name, 'memakai nama kategori yang sudah ada');
  const after = endpointCategories().find((c) => c.name === builtin.name);
  assert.ok(after!.endpoints.some((e: any) => e.path === '/api/gabung/satu'));
  assert.equal(endpointCategories().filter((c) => c.name.toLowerCase() === builtin.name.toLowerCase()).length, 1, 'tidak ada kategori ganda');

  // Memindahkan endpoint ke kategori kustom lain lewat update
  const moved = resStub();
  adminUpdate(({ params: { id: res.body.endpoint.id }, body: { categoryName: 'cuaca  harian' } } as any), moved);
  assert.equal(moved.body.endpoint.categoryName, 'Cuaca Harian');
});

test('pilihan kategori untuk form Owner mencantumkan kategori bawaan dan kustom', () => {
  const names = categoryChoices().map((c) => c.name);
  assert.ok(names.includes('Downloader') && names.includes('Cuaca Harian'));
  const res = resStub();
  adminList(({} as any), res);
  assert.ok(res.body.categories.length >= 2);
});

test('endpoint nonaktif tidak tampil di Docs', () => {
  const res = resStub();
  adminCreate(({ body: { categoryName: 'Hanya Nonaktif', method: 'GET', path: '/nonaktif/x', mode: 'static', response: {}, enabled: false } } as any), res);
  const docs = resStub();
  getDocs(({} as any), docs);
  assert.ok(!docs.body.categories.some((c) => c.name === 'Hanya Nonaktif'));
});
