import test from 'node:test';
import assert from 'node:assert/strict';
import * as ce from '../src/services/customEndpoints.ts';
import { run } from '../src/controllers/customEndpointController.ts';

const { normalizeEndpointPath } = ce;

test('nama endpoint bertingkat jadi path /api/<nama>', () => {
  assert.equal(normalizeEndpointPath('v2/tiktok/downloader'), '/v2/tiktok/downloader');
});

test('path dirapikan: huruf kecil, slash ganda, slash tepi', () => {
  assert.equal(normalizeEndpointPath('/V2//TIKTOK/'), '/v2/tiktok');
});

test('path cadangan ditolak', () => {
  assert.throws(() => normalizeEndpointPath('me/private'), /cadangan/);
});

test('path kosong atau segmen ilegal ditolak', () => {
  assert.throws(() => normalizeEndpointPath(''), /wajib/);
  assert.throws(() => normalizeEndpointPath('v2/../rahasia'), /huruf kecil/);
});

test('endpoint bertingkat dieksekusi lewat /api/<path>', async () => {
  ce.createCustomEndpoint({
    categoryName: 'Tes', method: 'GET',
    path: normalizeEndpointPath('v2/tiktok/downloader'), mode: 'static', response: { ok: true },
  });
  const res: any = { statusCode: 200, body: null, status(s) { this.statusCode = s; return this; }, json(b) { this.body = b; return this; }, set() {} };
  await run(({ method: 'GET', params: (['v2/tiktok/downloader'] as any), query: {}, body: {} } as any), res);
  assert.deepEqual(res.body, { success: true, ok: true });
});
