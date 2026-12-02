import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { scrapeEndpoints, scrapeRouteKeys, scrapeCategories } from '../src/scrape/Route/endpoints.ts';
import { record, snapshot } from '../src/services/statsService.ts';
import { buildOpenApi } from '../src/services/openapi.ts';

test('endpoint = modul di folder scrape, kategori = nama folder', () => {
  assert.equal(scrapeEndpoints.length, 26);
  assert.deepEqual(scrapeCategories().map((c) => c.name), ['Downloader', 'Search', 'Tools']);
  assert.equal(scrapeEndpoints[0].path, '/aio/downloader');
  assert.equal(scrapeEndpoints[0].module, 'Downloader/aio');
  for (const e of scrapeEndpoints) {
    const [folder, file] = e.module.split('/');
    assert.equal(e.categoryName, folder, 'nama kategori sama dengan nama folder');
    assert.ok(existsSync(fileURLToPath(new URL(`../src/scrape/${e.module}.ts`, import.meta.url))), `modul scrape/${e.module}.ts ada`);
    assert.ok(file && scrapeRouteKeys.has(`${e.method} /api${e.path}`));
    assert.equal(typeof e.run, 'function');
  }
});

test('stats: successRate null tanpa request; top endpoint hanya scraper', () => {
  assert.equal(snapshot().successRate, null);
  record({ method: 'GET', route: '/api/health', status: 200, ms: 1 });
  record({ method: 'GET', route: '/api/tiktok/downloader', status: 400, ms: 2 });
  const s = snapshot();
  assert.equal(s.totalRequests, 2);
  assert.equal(s.successRate, 50);
  assert.deepEqual(s.topEndpoints.map((t) => t.endpoint), ['GET /api/tiktok/downloader']);
});

test('openapi memuat endpoint bawaan (Alight Motion sudah dihapus)', () => {
  const spec = buildOpenApi('https://sakurasoft.my.id');
  assert.deepEqual(Object.keys(spec.paths).sort(), scrapeEndpoints.map((e) => `/api${e.path}`).sort());
  assert.equal(spec.info.version, '1.0.0');
});

test('TikTok: hanya GET /downloader; POST dan /download lama sudah dihapus', () => {
  const tiktok = scrapeEndpoints.filter((e: any) => e.path === '/tiktok/downloader');
  assert.deepEqual(tiktok.map((e: any) => `${e.method} ${e.path}`).sort(), ['GET /tiktok/downloader']);
  assert.ok(!scrapeRouteKeys.has('GET /api/tiktok/download'));
  assert.ok(!scrapeRouteKeys.has('POST /api/tiktok/download'));
  assert.ok(!scrapeRouteKeys.has('POST /api/tiktok/downloader'));
});

test('14 endpoint downloader selain aio memakai omdown, aio memakai aio.ts, path unik', () => {
  assert.equal(new Set(scrapeEndpoints.map((e) => e.path)).size, scrapeEndpoints.length);
  assert.ok(scrapeEndpoints.every((e) => e.method === 'GET'));
  assert.equal(scrapeEndpoints.filter((e) => e.module === 'Downloader/omdown').length, 14);
  assert.deepEqual(scrapeEndpoints.filter((e) => e.module === 'Downloader/aio').map((e) => e.path), ['/aio/downloader']);
  for (const slug of ['tiktok', 'instagram', 'facebook', 'snackvideo', 'pinedrama', 'kuaishou', 'rednote', 'youtube', 'threads', 'capcut', 'spotify', 'twitter', 'mangadex', 'duoyin']) {
    const e = scrapeEndpoints.find((x) => x.path === `/${slug}/downloader`);
    assert.ok(e, `endpoint ${slug} terdaftar`);
    assert.equal(e.module, 'Downloader/omdown');
  }
});

test('platform downloader menolak URL dari host lain sebelum memanggil provider', async () => {
  const yt = scrapeEndpoints.find((e) => e.path === '/youtube/downloader');
  assert.ok(yt);
  await assert.rejects(() => yt.run({ url: 'https://evil.example.com/watch?v=1' }), (error: any) => error.code === 'PLATFORM_MISMATCH');
  await assert.rejects(() => yt.run({ url: 'bukan-url' }), (error: any) => error.code === 'INVALID_URL');
});
