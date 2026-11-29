process.env.DATA_DIR = 'memory';

import test from 'node:test';
import assert from 'node:assert/strict';

const tt = await import('../src/scrape/tiktok.ts');
const ctrl = await import('../src/controllers/tiktokController.ts');

const VIDEO = {
  code: 0, msg: 'success', processed_time: 0.5,
  data: {
    id: '7234567890123456789', region: 'ID', title: 'Judul #sakura', duration: 15, create_time: 1700000000,
    cover: 'https://p16.example/cover.jpeg', play: '/video/media/play/7234.mp4', hdplay: 'https://v.example/hd.mp4', wmplay: 'https://v.example/wm.mp4',
    music: 'https://m.example/music.mp3', music_info: { title: 'Lagu', author: 'Artis', cover: 'https://m.example/c.jpg', play: 'https://m.example/play.mp3' },
    play_count: 1000, digg_count: 50, comment_count: 5, share_count: 2, download_count: 7,
    author: { id: '99', unique_id: 'pengguna', nickname: 'Pengguna', avatar: 'https://a.example/a.jpg' },
  },
};

test('normalizeUrl: menerima URL TikTok (www, vm, vt, m) dan memaksa https', () => {
  assert.equal(tt.normalizeUrl('https://www.tiktok.com/@u/video/123'), 'https://www.tiktok.com/@u/video/123');
  assert.equal(tt.normalizeUrl(' https://vm.tiktok.com/ZMabc123/ '), 'https://vm.tiktok.com/ZMabc123/');
  assert.equal(tt.normalizeUrl('http://vt.tiktok.com/ZSabc/#frag'), 'https://vt.tiktok.com/ZSabc/');
  assert.equal(tt.normalizeUrl('https://m.tiktok.com/v/123.html'), 'https://m.tiktok.com/v/123.html');
  assert.equal(tt.normalizeUrl('https://TIKTOK.com/@u/video/1'), 'https://tiktok.com/@u/video/1');
});

test('normalizeUrl: menolak host lain, trik subdomain/userinfo, skema aneh, port, dan input kosong/panjang', () => {
  const bad = [
    '', '   ', 'bukan url', 'ftp://tiktok.com/x', 'javascript:alert(1)', 'data:text/html,hi', 'file:///etc/passwd',
    'https://evil.com/tiktok.com', 'https://tiktok.com.evil.com/x', 'https://nottiktok.com/x', 'https://eviltiktok.com/x',
    'https://tiktok.com@evil.com/x', 'https://user:pw@tiktok.com/x', 'https://tiktok.com:8080/x',
    'https://127.0.0.1/', 'http://localhost:4000/api/health', 'https://169.254.169.254/latest/meta-data',
    `https://www.tiktok.com/${'a'.repeat(600)}`,
  ];
  for (const u of bad) assert.throws(() => tt.normalizeUrl(u), (e: any) => e.code === 'INVALID_URL' && e.status === 400, `harus ditolak: ${u.slice(0, 50)}`);
  assert.throws(() => tt.normalizeUrl(undefined), (e: any) => e.code === 'INVALID_URL');
});

test('parseProvider: video — field dipetakan, URL relatif jadi absolut, tidak ada field mentah provider', () => {
  const r = tt.parseProvider(VIDEO, 'https://www.tikwm.com/api/');
  assert.equal(r.type, 'video');
  assert.equal(r.id, '7234567890123456789');
  assert.equal(r.title, 'Judul #sakura');
  assert.equal(r.createdAt, '2023-11-14T22:13:20.000Z');
  assert.equal(r.media.video, 'https://v.example/hd.mp4');
  assert.ok(!('videoHd' in r.media), 'opsi HD sudah dihapus');
  assert.equal(r.media.videoWatermark, 'https://v.example/wm.mp4');
  assert.equal(r.media.audio, 'https://m.example/play.mp3');
  assert.deepEqual(r.media.images, []);
  assert.deepEqual(r.author, { id: '99', username: 'pengguna', nickname: 'Pengguna', avatar: 'https://a.example/a.jpg' });
  assert.deepEqual(r.stats, { plays: 1000, likes: 50, comments: 5, shares: 2, downloads: 7 });
  assert.equal(r.music!.title, 'Lagu');
  assert.ok(!('processed_time' in r) && !('code' in r));
});

test('parseProvider: foto slideshow bertipe image; field kosong jadi null, bukan error', () => {
  const r = tt.parseProvider({ code: 0, data: { id: 5, title: 'Foto', images: ['https://i.example/1.jpg', '/rel/2.jpg', 42], author: {} } }, 'https://www.tikwm.com/api/');
  assert.equal(r.type, 'image');
  assert.deepEqual(r.media.images, ['https://i.example/1.jpg', 'https://www.tikwm.com/rel/2.jpg'], 'entri non-string dibuang');
  assert.equal(r.media.video, null);
  assert.equal(r.music, null);
  assert.equal(r.stats.plays, null);
});

test('parseProvider: pemetaan error provider', () => {
  const err = (j) => { try { tt.parseProvider(j); } catch (e) { return [e.status, e.code]; } return null; };
  assert.deepEqual(err({ code: -1, msg: 'Url parsing is failed! Please check url.' }), [404, 'VIDEO_NOT_FOUND']);
  assert.deepEqual(err({ code: -1, msg: 'Free Api Limit: 1 request/second.' }), [429, 'UPSTREAM_RATE_LIMIT']);
  assert.deepEqual(err({ code: -1, msg: 'sesuatu yang aneh' }), [502, 'UPSTREAM_ERROR']);
  assert.deepEqual(err({ code: 0 }), [502, 'UPSTREAM_ERROR']);
  assert.deepEqual(err(null), [502, 'UPSTREAM_ERROR']);
});

test('download(): request ke provider berisi url yang dinormalkan; URL non-TikTok tidak pernah memicu fetch', async () => {
  let seen: any = null;
  let request: any;
  const fetchImpl = async (u, init) => { seen = new URL(u); request = init; return new Response(JSON.stringify(VIDEO), { status: 200 }); };
  const r = await tt.download('http://vm.tiktok.com/ZMabc/', { fetchImpl, minGap: 0 });
  assert.equal(seen.origin + seen.pathname, 'https://www.tikwm.com/api/');
  assert.equal(request.method, 'POST');
  assert.equal(request.headers['content-type'], 'application/x-www-form-urlencoded;charset=UTF-8');
  const body = new URLSearchParams(request.body);
  assert.equal(body.get('url'), 'https://vm.tiktok.com/ZMabc/');
  assert.equal(body.get('hd'), '1');
  assert.equal(body.get('web'), '1');
  assert.equal(r.source, 'https://vm.tiktok.com/ZMabc/');
  assert.ok(!('videoHd' in r.media));

  let hits = 0;
  const spy = async () => { hits++; return new Response('{}'); };
  await assert.rejects(tt.download('https://evil.com/x', { fetchImpl: spy, minGap: 0 }), (e: any) => e.code === 'INVALID_URL');
  assert.equal(hits, 0, 'SSRF: tidak ada request keluar untuk host non-TikTok');
});

test('download(): HTTP 429, timeout, jaringan putus', async () => {
  const u = 'https://www.tiktok.com/@u/video/1';
  await assert.rejects(tt.download(u, { fetchImpl: async () => new Response('', { status: 429 }), minGap: 0 }), (e: any) => e.status === 429 && e.code === 'UPSTREAM_RATE_LIMIT');
  await assert.rejects(tt.download(u, { fetchImpl: async () => { const e = new Error('t'); e.name = 'TimeoutError'; throw e; }, minGap: 0 }), (e: any) => e.status === 504 && e.code === 'UPSTREAM_TIMEOUT');
  await assert.rejects(tt.download(u, { fetchImpl: async () => { throw new TypeError('fetch failed'); }, minGap: 0 }), (e: any) => e.status === 502 && e.code === 'UPSTREAM_ERROR');
  await assert.rejects(tt.download(u, { fetchImpl: async () => new Response('<html>', { status: 500 }), minGap: 0 }), (e: any) => e.status === 502);
});

test('controller: GET (query) menghasilkan { success: true, ... }; parameter hd diabaikan', async () => {
  const realFetch = globalThis.fetch;
  const urls: any[] = [];
  globalThis.fetch = async (u) => { urls.push(new URL(u)); return new Response(JSON.stringify(VIDEO), { status: 200 }); };
  try {
    tt._resetGate();
    let out: any;
    await ctrl.downloadHandler(({ method: 'GET', query: { url: 'https://www.tiktok.com/@u/video/1', hd: '1' } } as any), ({ json: (b: any) => { out = b; } } as any));
    assert.equal(out.success, true);
    assert.equal(out.type, 'video');
    assert.equal(urls[0].searchParams.get('hd'), null);
    assert.ok(!('videoHd' in out.media));
    await assert.rejects(ctrl.downloadHandler(({ method: 'GET', query: {} } as any), ({ json() {} } as any)), (e: any) => e.code === 'INVALID_URL');
  } finally { globalThis.fetch = realFetch; }
});
