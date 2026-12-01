import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { scrapeEndpoints, scrapeRouteKeys, scrapeCategories } from '../src/scrape/endpoints.ts';
import { record, snapshot } from '../src/services/statsService.ts';
import { buildOpenApi } from '../src/services/openapi.ts';

test('endpoint = hanya modul di folder scrape', () => {
  assert.equal(scrapeEndpoints.length, 15);
  assert.deepEqual(scrapeCategories().map((c) => c.name), ['Downloader']);
  assert.equal(scrapeEndpoints[0].path, '/aio/downloader');
  assert.equal(scrapeEndpoints[0].handler, 'aioFallback');
  for (const e of scrapeEndpoints) {
    assert.ok(existsSync(fileURLToPath(new URL(`../src/scrape/${e.module}.ts`, import.meta.url))), `modul scrape/${e.module}.ts ada`);
    assert.ok(scrapeRouteKeys.has(`${e.method} /api${e.path}`));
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

test('semua platform downloader memakai satu kategori dan path unik', () => {
  assert.equal(new Set(scrapeEndpoints.map((e) => e.path)).size, scrapeEndpoints.length);
  assert.ok(scrapeEndpoints.every((e) => e.category === 'downloader' && e.categoryName === 'Downloader' && e.method === 'GET'));
  assert.ok(scrapeEndpoints.some((e) => e.path === '/aio/downloader' && e.handler === 'aioFallback'));
  assert.equal(scrapeEndpoints.filter((e) => e.path === '/aio/downloader').length, 1);
  for (const slug of ['instagram', 'facebook', 'snackvideo', 'pinedrama', 'kuaishou', 'rednote', 'youtube', 'threads', 'capcut', 'spotify', 'twitter', 'mangadex', 'duoyin']) {
    assert.ok(scrapeEndpoints.some((e) => e.path === `/${slug}/downloader`), `endpoint ${slug} terdaftar`);
  }
});
