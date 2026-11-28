import { mkdtempSync, existsSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

process.env.DATA_DIR = 'memory';
const dir = mkdtempSync(path.join(tmpdir(), 'sakura-scrape-'));
process.env.SCRAPE_CUSTOM_DIR = dir;
process.env.CODE_TIMEOUT_MS = '1500';

import http from 'node:http';
import test, { after } from 'node:test';
import assert from 'node:assert/strict';

// Import dinamis: env di atas harus terpasang sebelum modul aplikasi (store/env) dimuat.
const ce = await import('../src/services/customEndpoints.js');
const { detectParams, readEditableCode } = await import('../src/services/customCode.js');
const { run, adminList, adminTest } = await import('../src/controllers/customEndpointController.js');

after(() => rmSync(dir, { recursive: true, force: true }));

const resStub = () => {
  const r = { statusCode: 200, body: null };
  r.status = (s) => { r.statusCode = s; return r; };
  r.json = (b) => { r.body = b; return r; };
  r.set = () => r;
  return r;
};
const call = async (def, { query = {}, body = {}, method = 'GET' } = {}) => {
  const res = resStub();
  await run({ method, params: [def.path.replace('/custom/', '')], query, body }, res);
  return res.body;
};
const make = (over) => ce.createCustomEndpoint({ categoryName: 'Kode', method: 'GET', mode: 'code', ...over });

test('kode ditempel -> disimpan sebagai file di folder scrape, langsung bisa dipanggil', async () => {
  const def = make({ path: '/custom/sapa', code: 'return { pesan: `Halo ${params.nama}!` };' });
  assert.equal(def.file, 'get_sapa.js');
  assert.ok(existsSync(path.join(dir, 'get_sapa.js')), 'file harus ada di folder scrape');
  assert.equal(def.code, undefined, 'isi kode tidak disimpan di db');
  assert.deepEqual(await call(def, { query: { nama: 'Dunia' } }), { success: true, pesan: 'Halo Dunia!' });
});

test('parameter terdeteksi otomatis dari kode (wajib vs opsional)', async () => {
  const found = detectParams("const { q, hd = '1' } = params; return { a: params.url, b: params.lang ?? 'id', c: params['kota'] }; // params.abaikan");
  const byName = Object.fromEntries(found.map((p) => [p.name, p.required]));
  assert.deepEqual(byName, { q: true, hd: false, url: true, lang: false, kota: true });

  const def = make({ path: '/custom/auto', code: 'return { x: params.alamat };' });
  assert.deepEqual(def.params.map((p) => [p.name, p.required, p.in]), [['alamat', true, 'query']]);
  await assert.rejects(call(def), (e) => e.code === 'VALIDATION_ERROR'); // param wajib kosong ditolak
});

test('kode bisa fetch ke URL lain, dan melempar error jadi CODE_ERROR', async () => {
  const server = http.createServer((_req, res) => { res.setHeader('content-type', 'application/json'); res.end('{"nilai":42}'); });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${server.address().port}/`;
  try {
    const def = make({ path: '/custom/ambil', code: `const r = await fetch('${url}'); const d = await r.json(); log('ok'); return { dua: d.nilai * 2 };` });
    assert.deepEqual(await call(def), { success: true, dua: 84 });

    const bad = make({ path: '/custom/gagal', code: "throw new Error('upstream rusak');" });
    await assert.rejects(call(bad), (e) => e.code === 'CODE_ERROR' && e.message.includes('upstream rusak'));
  } finally {
    server.close();
  }
});

test('sandbox: process/require tidak ada, eval ditolak, hasil array dibungkus data', async () => {
  const def = make({ path: '/custom/cek', code: 'return { p: typeof process, r: typeof require, i: typeof import_meta };' });
  const out = await call(def);
  assert.equal(out.p, 'undefined');
  assert.equal(out.r, 'undefined');
  await assert.rejects(call(make({ path: '/custom/ev', code: "return eval('1+1');" })), (e) => e.code === 'CODE_ERROR');
  assert.deepEqual(await call(make({ path: '/custom/arr', code: 'return [1, 2, 3];' })), { success: true, data: [1, 2, 3] });
});

test('loop tak berujung dihentikan (server tidak membeku)', async () => {
  const sync = make({ path: '/custom/loop', code: 'while (true) {}' });
  await assert.rejects(call(sync), (e) => e.code === 'CODE_TIMEOUT');
  const async_ = make({ path: '/custom/tunggu', code: 'await new Promise((r) => setTimeout(r, 60000)); return {};' });
  await assert.rejects(call(async_), (e) => e.code === 'CODE_TIMEOUT');
});

test('salah ketik ditolak saat simpan, lengkap dengan nomor baris kode', () => {
  const code = 'const a = 1;\nconst b = ;\nreturn { a };';
  assert.throws(() => make({ path: '/custom/salah', code }), (e) => e.code === 'VALIDATION_ERROR' && /baris 2/.test(e.message));
  assert.throws(() => make({ path: '/custom/kosong', code: '   ' }), (e) => e.code === 'VALIDATION_ERROR');
});

test('edit: ubah kode menimpa file; ganti path memindahkan file; hapus menghapus file', async () => {
  const def = make({ path: '/custom/ubah', code: 'return { v: 1 };' });
  const code2 = '// komentar\nreturn { v: 2 };';
  ce.updateCustomEndpoint(def.id, { code: code2 });
  assert.deepEqual(await call(def), { success: true, v: 2 });
  assert.equal(readEditableCode('get_ubah.js'), code2, 'form edit menampilkan kode apa adanya');

  const moved = ce.updateCustomEndpoint(def.id, { path: '/custom/baru/ubah' });
  assert.equal(moved.file, 'get_baru.ubah.js');
  assert.ok(!existsSync(path.join(dir, 'get_ubah.js')));
  assert.match(readFileSync(path.join(dir, 'get_baru.ubah.js'), 'utf8'), /GET \/api\/custom\/baru\/ubah/);

  ce.deleteCustomEndpoint(def.id);
  assert.ok(!existsSync(path.join(dir, 'get_baru.ubah.js')));
});

test('file diedit langsung di folder scrape -> langsung berlaku tanpa restart', async () => {
  const def = make({ path: '/custom/manual', code: 'return { v: 1 };' });
  const file = path.join(dir, def.file);
  writeFileSync(file, `${readFileSync(file, 'utf8').replace('v: 1', 'v: 99')}`);
  assert.deepEqual(await call(def), { success: true, v: 99 });
});

test('kode berbentuk fungsi lengkap `async function handler` dipakai apa adanya', async () => {
  const code = 'async function handler({ params }) {\n  return { eko: params.x };\n}';
  const def = make({ path: '/custom/lengkap', params: [{ name: 'x', in: 'query' }], code });
  assert.deepEqual(await call(def, { query: { x: 'hai' } }), { success: true, eko: 'hai' });
  assert.equal(readEditableCode(def.file), code);
});

test('POST: body JSON masuk ke params, admin list memuat kode, tes kode memberi hasil + deteksi param', async () => {
  const def = make({ path: '/custom/kirim', method: 'POST', code: 'return { total: Number(params.a) + Number(params.b) };' });
  assert.deepEqual(def.params.map((p) => p.in), ['body', 'body']);
  assert.deepEqual(await call(def, { method: 'POST', body: { a: 2, b: 3 } }), { success: true, total: 5 });

  const listed = resStub();
  adminList({}, listed);
  assert.match(listed.body.endpoints.find((e) => e.id === def.id).code, /params\.a/);

  const res = resStub();
  await adminTest({ body: { code: 'return { n: params.n };', method: 'GET', values: { n: '7' } } }, res);
  assert.equal(res.body.ok, true);
  assert.deepEqual(res.body.output, { success: true, n: '7' });
  assert.deepEqual(res.body.detected.map((p) => p.name), ['n']);

  const err = resStub();
  await adminTest({ body: { code: 'throw new Error("oops");' } }, err);
  assert.equal(err.body.ok, false);
  assert.match(err.body.error, /oops/);
});

test('endpoint nonaktif tidak bisa dipanggil', async () => {
  const def = make({ path: '/custom/mati', code: 'return {};' });
  ce.updateCustomEndpoint(def.id, { enabled: false });
  await assert.rejects(call(def), (e) => e.code === 'NOT_FOUND');
});
