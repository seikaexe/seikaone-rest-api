import test from 'node:test';
import assert from 'node:assert/strict';

const tt = await import('../src/scrape/Downloader/tiktok.ts');
const VIDEO_PAGE = `<!doctype html><html><head><title>Video TikTok</title></head><body><script id="__UNIVERSAL_DATA_FOR_REHYDRATION__" type="application/json">${JSON.stringify({__DEFAULT_SCOPE__:{'webapp.video-detail':{itemInfo:{itemStruct:{id:'1234567890123456789',desc:'Contoh video',author:{uniqueId:'seika'},video:{duration:15,cover:{urlList:['https://p16.tiktokcdn.com/cover.jpg']},playAddr:{urlList:['https://v16.tiktokcdn.com/video.mp4'],width:720,height:1280},bitrateInfo:[{Bitrate:1000000,PlayAddr:{UrlList:['https://v16.tiktokcdn.com/video-hd.mp4'],Width:1080,Height:1920}}]},stats:{playCount:1000}}}}}})}</script></body></html>`;

test('normalizeUrl menerima URL TikTok dan memaksa HTTPS', () => {
  assert.equal(tt.normalizeUrl('http://vm.tiktok.com/ZMabc/#frag'), 'https://vm.tiktok.com/ZMabc/');
  assert.equal(tt.normalizeUrl('https://www.tiktok.com/@u/video/123'), 'https://www.tiktok.com/@u/video/123');
});

test('normalizeUrl menolak host non-TikTok, userinfo, skema dan port asing', () => {
  for (const url of ['https://evil.com/tiktok.com', 'https://tiktok.com.evil.com/x', 'https://tiktok.com@evil.com', 'ftp://tiktok.com/x', 'https://tiktok.com:8080/x']) {
    assert.throws(() => tt.normalizeUrl(url), (error: any) => error.code === 'INVALID_URL');
  }
});

test('resolveTikTok membaca halaman TikTok langsung tanpa provider downloader', async () => {
  const originalFetch = globalThis.fetch;
  const requested: string[] = [];
  globalThis.fetch = (async (input: any) => {
    requested.push(String(input));
    return new Response(VIDEO_PAGE, { status: 200, headers: { 'content-type': 'text/html' } });
  }) as typeof fetch;
  try {
    const result = await tt.resolveTikTok('https://www.tiktok.com/@seika/video/1234567890123456789');
    assert.equal(result.platform, 'tiktok');
    assert.equal(result.author, '@seika');
    assert.equal(result.title, 'Contoh video');
    assert.ok(result.formats.some((format) => format.type === 'video'));
    assert.ok(requested[0].startsWith('https://www.tiktok.com/'));
    assert.ok(!requested.some((url) => url.includes('tikwm.com')));
  } finally { globalThis.fetch = originalFetch; }
});

test('resolveTikTok tidak melakukan fetch untuk URL non-TikTok', async () => {
  const originalFetch = globalThis.fetch;
  let hits = 0;
  globalThis.fetch = (async () => { hits++; return new Response(''); }) as typeof fetch;
  try {
    await assert.rejects(tt.resolveTikTok('https://example.com/video'), (error: any) => error.code === 'INVALID_URL');
    assert.equal(hits, 0);
  } finally { globalThis.fetch = originalFetch; }
});
