import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { scrapeEndpoints, scrapeRouteKeys, scrapeCategories } from '../src/scrape/endpoints.js';
import { record, snapshot } from '../src/services/statsService.js';
import { buildOpenApi } from '../src/services/openapi.js';

test('endpoint = hanya modul di folder scrape', () => {
  assert.equal(scrapeEndpoints.length, 3);
  assert.equal(scrapeCategories().length, 2);
  for (const e of scrapeEndpoints) {
    assert.ok(existsSync(fileURLToPath(new URL(`../src/scrape/${e.module}.js`, import.meta.url))), `modul scrape/${e.module}.js ada`);
    assert.ok(scrapeRouteKeys.has(`${e.method} /api${e.path}`));
  }
});

test('stats: successRate null tanpa request; top endpoint hanya scraper', () => {
  assert.equal(snapshot().successRate, null);
  record({ method: 'GET', route: '/api/health', status: 200, ms: 1 });
  record({ method: 'GET', route: '/api/v1/tiktok/downloader', status: 400, ms: 2 });
  const s = snapshot();
  assert.equal(s.totalRequests, 2);
  assert.equal(s.successRate, 50);
  assert.deepEqual(s.topEndpoints.map((t) => t.endpoint), ['GET /api/v1/tiktok/downloader']);
});

test('openapi hanya memuat endpoint scraper', () => {
  const spec = buildOpenApi('https://sakurasoft.my.id');
  assert.deepEqual(Object.keys(spec.paths).sort(), ['/api/v1/alight-motion/send', '/api/v1/alight-motion/verify', '/api/v1/tiktok/downloader']);
  assert.equal(spec.info.version, '1.0.0');
});

test('TikTok: hanya GET /downloader; POST dan /download lama sudah dihapus', () => {
  const tiktok = scrapeEndpoints.filter((e) => e.module === 'tiktok');
  assert.deepEqual(tiktok.map((e) => `${e.method} ${e.path}`).sort(), ['GET /v1/tiktok/downloader']);
  assert.ok(!scrapeRouteKeys.has('GET /api/v1/tiktok/download'));
  assert.ok(!scrapeRouteKeys.has('POST /api/v1/tiktok/download'));
  assert.ok(!scrapeRouteKeys.has('POST /api/v1/tiktok/downloader'));
});
