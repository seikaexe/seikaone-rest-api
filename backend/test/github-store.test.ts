import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { createHash } from 'node:crypto';
import express from 'express';
import { createStore } from '../src/services/store.ts';
import { merge3 } from '../src/services/githubDb.ts';

// GitHub Contents API palsu: cukup untuk list/baca/tulis file dengan sha dan ETag.
interface FakeGithub {
  files: Map<string, { text: string; sha: string }>;
  state: { failWrites: boolean; puts: string[]; gets: number; notModified: number };
  url: string;
  close: () => void;
}

function fakeGithub(): Promise<FakeGithub> {
  const files = new Map<string, { text: string; sha: string }>(); // "data/users.json" -> { text, sha }
  const state = { failWrites: false, puts: [] as string[], gets: 0, notModified: 0 };
  const shaOf = (t: string) => createHash('sha1').update(t).digest('hex');
  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const url = new URL(req.url as string, 'http://x');
      const m = /^\/repos\/o\/r\/contents\/(.*)$/.exec(url.pathname);
      const send = (code: number, obj: unknown, headers: Record<string, string> = {}) => { res.writeHead(code, { 'content-type': 'application/json', ...headers }); res.end(JSON.stringify(obj)); };
      if (!m) return send(404, { message: 'nf' });
      const p = decodeURIComponent(m[1] as string);
      if (req.method === 'GET') {
        state.gets++;
        if (p === 'data') {
          const list = [...files].filter(([k]) => k.startsWith('data/')).map(([k, v]) => ({ name: k.slice(5), sha: v.sha }));
          if (!list.length) return send(404, { message: 'Not Found' });
          const body = JSON.stringify(list);
          const etag = `"${shaOf(body)}"`;
          if (req.headers['if-none-match'] === etag) { state.notModified++; res.writeHead(304, { etag }); return res.end(); }
          res.writeHead(200, { 'content-type': 'application/json', etag });
          return res.end(body);
        }
        const f = files.get(p);
        if (!f) return send(404, { message: 'Not Found' });
        return send(200, { sha: f.sha, encoding: 'base64', content: Buffer.from(f.text).toString('base64') });
      }
      if (req.method === 'PUT') {
        if (state.failWrites) return send(500, { message: 'boom' });
        const b = JSON.parse(Buffer.concat(chunks).toString());
        const cur = files.get(p);
        if (cur && b.sha !== cur.sha) return send(409, { message: 'sha mismatch' });
        if (!cur && b.sha) return send(422, { message: 'invalid' });
        const text = Buffer.from(b.content, 'base64').toString();
        const sha = shaOf(text);
        files.set(p, { text, sha });
        state.puts.push(p);
        return send(200, { content: { sha } });
      }
      send(405, {});
    });
  });
  return new Promise<FakeGithub>((resolve) => server.listen(0, '127.0.0.1', () => resolve({
    files, state, url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, close: () => server.close(),
  })));
}

const instance = (url: string, extra: Record<string, unknown> = {}) => createStore({
  mode: 'github',
  github: { repo: 'o/r', token: 't', dir: 'data', apiUrl: url, syncTtlMs: 0, softFlushMs: 3_600_000, ...extra },
});

const readRemote = (gh: FakeGithub, name: string) => JSON.parse(gh.files.get(`data/${name}.json`)!.text);

test('repo kosong: secret sesi dibuat sekali lalu dipakai semua instance', async () => {
  const gh = await fakeGithub();
  try {
    const a = instance(gh.url);
    await a.ensureLoaded();
    const secret = a.getDb().meta.secret;
    assert.equal(readRemote(gh, 'meta').secret, secret);
    const b = instance(gh.url);
    await b.ensureLoaded();
    assert.equal(b.getDb().meta.secret, secret, 'instance kedua memakai secret yang sama (token tidak mati saat pindah instance)');
    assert.ok(!gh.files.has('data/users.json'), 'koleksi kosong tidak ditulis');
  } finally { gh.close(); }
});

test('dua instance membuat secret bersamaan: yang kalah mengikuti yang menang', async () => {
  const gh = await fakeGithub();
  try {
    const [a, b] = [instance(gh.url), instance(gh.url)];
    await Promise.all([a.ensureLoaded(), b.ensureLoaded()]);
    assert.equal(a.getDb().meta.secret, b.getDb().meta.secret);
    assert.equal(readRemote(gh, 'meta').secret, a.getDb().meta.secret);
  } finally { gh.close(); }
});

test('perubahan di satu instance terlihat di instance lain setelah sync', async () => {
  const gh = await fakeGithub();
  try {
    const a = instance(gh.url); const b = instance(gh.url);
    await a.ensureLoaded(); await b.ensureLoaded();
    a.getDb().users.push(({ id: 'u1', email: 'a@x.id', plan: 'free' }) as any);
    a.getDb().keys.push(({ id: 'k1', userId: 'u1', hash: 'h' }) as any);
    a.save();
    await a.flush();
    await b.sync(0);
    assert.equal(b.getDb().users[0]?.email, 'a@x.id');
    assert.equal(b.getDb().keys.length, 1, 'API key tidak hilang di instance lain');
  } finally { gh.close(); }
});

test('konflik tulis: dua instance menambah user berbeda, keduanya selamat', async () => {
  const gh = await fakeGithub();
  try {
    const a = instance(gh.url); const b = instance(gh.url);
    await a.ensureLoaded(); await b.ensureLoaded();
    a.getDb().users.push(({ id: 'u1', email: 'a@x.id' }) as any); a.save();
    b.getDb().users.push(({ id: 'u2', email: 'b@x.id' }) as any); b.save();
    await a.flush();
    await b.flush(); // sha usang -> 409 -> merge -> tulis ulang
    const remote = readRemote(gh, 'users').map((u) => u.id).sort();
    assert.deepEqual(remote, ['u1', 'u2']);
    assert.deepEqual(b.getDb().users.map((u) => u.id).sort(), ['u1', 'u2']);
  } finally { gh.close(); }
});

test('konflik field: ganti paket di A tidak tertimpa counter pemakaian dari B', async () => {
  const gh = await fakeGithub();
  try {
    const a = instance(gh.url); const b = instance(gh.url);
    await a.ensureLoaded(); await b.ensureLoaded();
    a.getDb().users.push(({ id: 'u1', email: 'a@x.id', plan: 'free', usage: { total: 0 } }) as any); a.save(); await a.flush();
    await b.sync(0);
    a.getDb().users[0].plan = 'premium'; a.save(); await a.flush();
    b.getDb().users[0].usage.total = 7; b.save({ soft: true });
    await b.flush();
    const u = readRemote(gh, 'users')[0];
    assert.equal(u.plan, 'premium');
    assert.equal(u.usage.total, 7);
  } finally { gh.close(); }
});

test('merge3: hapus di remote tetap terhapus, hapus lokal tidak membuang perubahan remote', () => {
  const base = [{ id: 1, v: 'a' }, { id: 2, v: 'a' }];
  assert.deepEqual(merge3(base, [{ id: 1, v: 'b' }, { id: 2, v: 'a' }], [{ id: 2, v: 'a' }]).map((x) => x.id), [2]);
  assert.deepEqual(merge3(base, [{ id: 1, v: 'a' }], [{ id: 1, v: 'a' }, { id: 2, v: 'zzz' }]).find((x) => x.id === 2)?.v, 'zzz');
});

test('referensi objek tetap sama setelah sync (request yang sedang jalan tidak menulis ke objek yatim)', async () => {
  const gh = await fakeGithub();
  try {
    const a = instance(gh.url); const b = instance(gh.url);
    await a.ensureLoaded(); await b.ensureLoaded();
    a.getDb().users.push(({ id: 'u1', email: 'a@x.id', plan: 'free' }) as any); a.save(); await a.flush();
    await b.sync(0);
    const held = b.getDb().users[0];
    a.getDb().users[0].plan = 'premium'; a.save(); await a.flush();
    await b.sync(0);
    assert.equal(b.getDb().users[0], held);
    assert.equal(held.plan, 'premium');
  } finally { gh.close(); }
});

test('sync tanpa perubahan memakai ETag (304) dan tidak membaca ulang file', async () => {
  const gh = await fakeGithub();
  try {
    const a = instance(gh.url);
    await a.ensureLoaded();
    a.getDb().users.push(({ id: 'u1' }) as any); a.save(); await a.flush();
    await a.sync(0); // listing pertama dengan etag
    const before = gh.state.notModified;
    await a.sync(0);
    await a.sync(0);
    assert.equal(gh.state.notModified - before, 2);
  } finally { gh.close(); }
});

test('middleware: perubahan penting sudah ada di GitHub saat respons diterima; gagal simpan = 503', async () => {
  const gh = await fakeGithub();
  const s = instance(gh.url);
  const app = express();
  app.use(express.json());
  app.use('/api', s.middleware);
  app.post('/api/akun', (req, res) => { s.getDb().users.push(({ id: 'u9', email: req.body.email }) as any); s.save(); res.status(201).json({ ok: true }); });
  const server = await new Promise<http.Server>((r) => { const sv = app.listen(0, '127.0.0.1', () => r(sv)); });
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/akun`;
  const post = (email: string) => fetch(base, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email }) });
  try {
    const ok = await post('ok@x.id');
    assert.equal(ok.status, 201);
    assert.deepEqual(readRemote(gh, 'users').map((u: any) => u.email), ['ok@x.id'], 'sudah tertulis sebelum respons sampai');

    gh.state.failWrites = true;
    const bad = await post('gagal@x.id');
    assert.equal(bad.status, 503);
    assert.equal(((await bad.json()) as any).error.code, 'STORAGE_UNAVAILABLE');

    gh.state.failWrites = false;
    const again = await post('lagi@x.id');
    assert.equal(again.status, 201);
    const emails = readRemote(gh, 'users').map((u: any) => u.email);
    assert.ok(emails.includes('ok@x.id') && emails.includes('lagi@x.id'));
  } finally { server.close(); gh.close(); }
});
