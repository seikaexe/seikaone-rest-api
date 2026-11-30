import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { env } from '../config/env.ts';
import { AppError } from './errors.ts';
import { applyInPlace, canon, createGithubRemote, merge3 } from './githubDb.ts';
import type { GithubRemote } from './githubDb.ts';
import type { Collection, Db, Settings } from '../types.ts';
import type { NextFunction, Request, Response } from 'express';

// Penyimpanan data. Tiga mode:
//  - github : repo GitHub privat (GITHUB_DB_TOKEN). Persisten dan dipakai bersama semua instance (Vercel/Docker).
//  - file   : satu file db.json di DATA_DIR (lokal / Docker dengan volume).
//  - memory : tanpa disk (DATA_DIR=memory, dipakai tes).
//
// Mode github, singkatnya:
//  * Tiap koleksi (users, keys, ...) = satu file JSON di repo. Hanya koleksi yang berubah yang ditulis.
//  * Sebelum setiap request, memori dicocokkan dengan GitHub (cek ETag murah, maksimal sekali per DB_SYNC_TTL_MS).
//  * Perubahan penting (akun, key, paket, endpoint) ditulis LANGSUNG sebelum respons dikirim. Kalau gagal, klien
//    mendapat 503, bukan sukses palsu.
//  * Pemakaian (counter + log) hanya "soft": ditulis paling sering sekali per DB_SOFT_FLUSH_MS agar tidak membuat
//    satu commit per request.
//  * Dua instance menulis bersamaan: konflik ditangani merge 3 arah per record/field, bukan saling menimpa.

const defaultSettings = (): Settings => ({
  planPrices: {},
  maintenance: { enabled: false, message: '', updatedAt: null, eta: null },
  information: { title: '', body: '', updatedAt: null },
});
const fresh = (): Db => ({
  meta: { secret: randomBytes(32).toString('hex') },
  users: [], keys: [], logs: [], feedback: [], customEndpoints: [], settings: defaultSettings(), orders: [],
  codeFiles: {}, // isi kode endpoint kustom (nama file -> teks), supaya ikut tersimpan di database
});
const COLLECTIONS = Object.keys(fresh()) as Collection[];
const emptyOf = (key: Collection) => canon(fresh()[key]);

const stderr = (...a: unknown[]) => console.error('[store]', ...a);

export type StorageMode = 'github' | 'file' | 'memory';
export interface StoreConfig {
  mode: StorageMode;
  dir?: string;
  github?: { repo?: string; token?: string; branch?: string; dir?: string; apiUrl?: string; syncTtlMs?: number; softFlushMs?: number };
  /** Klien GitHub buatan sendiri (dipakai tes). */
  remote?: GithubRemote;
}
export interface SaveOptions { soft?: boolean }

export function createStore(cfg: StoreConfig) {
  const { mode } = cfg;
  const persistent = mode !== 'memory';
  const file = path.join(cfg.dir ?? '', 'db.json');

  /* ---------------- mode file / memory ---------------- */
  function loadFile(): Db {
    if (mode !== 'file' || !existsSync(file)) return fresh();
    const parsed = JSON.parse(readFileSync(file, 'utf8'));
    const f = fresh();
    return { ...f, ...parsed, meta: { ...f.meta, ...(parsed.meta ?? {}) }, settings: { ...defaultSettings(), ...(parsed.settings ?? {}) } };
  }

  const db = mode === 'github' ? fresh() : loadFile();
  let timer: NodeJS.Timeout | null = null;

  function flushFileNow() {
    if (mode !== 'file') return;
    if (timer) { clearTimeout(timer); timer = null; }
    mkdirSync(cfg.dir ?? '', { recursive: true });
    const tmp = `${file}.tmp`;
    writeFileSync(tmp, JSON.stringify(db), { mode: 0o600 });
    renameSync(tmp, file);
  }

  /* ---------------- mode github ---------------- */
  const gh = cfg.github ?? {};
  const remote = (mode === 'github' ? (cfg.remote ?? createGithubRemote(gh)) : null) as GithubRemote;
  const ttl = gh.syncTtlMs ?? 4000;
  const softMs = gh.softFlushMs ?? 20_000;
  const fileOf = (key: Collection) => `${key}.json`;

  const base: Partial<Record<Collection, string | undefined>> = {}; // key -> teks kanonik versi remote terakhir yang kita ketahui
  const shas: Partial<Record<Collection, string | null | undefined>> = {}; // key -> sha file di remote (null = belum ada)
  let loadedPromise: Promise<void> | null = null;
  let loaded = mode !== 'github';
  let listEtag: string | null = null;
  let lastSyncAt = 0;
  let syncing: Promise<void> | null = null;
  let tail = Promise.resolve();
  let hard = false;
  let soft = false;
  let lastFlushAt = 0;

  // Semua operasi baca-tulis ke GitHub berjalan satu per satu.
  const exclusive = <T>(fn: () => Promise<T> | T): Promise<T> => { const p: Promise<T> = tail.then(() => fn(), () => fn()); tail = p.then(() => {}, () => {}); return p; };

  const parse = (text: string) => JSON.parse(text);

  // Satukan versi remote ke memori: remote menjadi dasar, perubahan lokal yang belum tertulis ikut dipertahankan.
  function adopt(key: Collection, text: string, sha: string) {
    const remoteVal = parse(text);
    const baseVal = base[key] != null ? parse(base[key] as string) : fresh()[key];
    const merged = merge3(baseVal, db[key], remoteVal, key === 'meta' ? { remoteWins: true } : undefined);
    applyInPlace(db[key], merged);
    base[key] = canon(remoteVal);
    shas[key] = sha;
  }

  async function loadAll() {
    const files = (await remote.list(null)).files as Map<string, string>;
    await Promise.all(COLLECTIONS.map(async (key) => {
      const sha = files.get(fileOf(key));
      if (!sha) { base[key] = key === 'meta' ? undefined : emptyOf(key); shas[key] = null; return; }
      const f = await remote.readFile(fileOf(key));
      if (!f) { base[key] = key === 'meta' ? undefined : emptyOf(key); shas[key] = null; return; }
      const val = parse(f.text);
      applyInPlace(db[key], Array.isArray(db[key]) ? val : { ...(fresh()[key] as object), ...val });
      base[key] = canon(val);
      shas[key] = f.sha;
    }));
    // Secret sesi harus langsung ada di remote (semua instance wajib memakai yang sama); koleksi lain kosong tidak ditulis.
    loaded = true;
    await writeAll();
    listEtag = null; // sinkronisasi pertama membandingkan sha file, lalu mulai memakai ETag
    lastSyncAt = Date.now();
  }

  function ensureLoaded() {
    if (loaded) return Promise.resolve();
    loadedPromise ??= exclusive(loadAll).catch((e) => { loadedPromise = null; loaded = false; throw e; });
    return loadedPromise;
  }

  async function writeKey(key: Collection) {
    for (let attempt = 0; attempt < 4; attempt++) {
      const text = canon(db[key]);
      if (text === base[key]) return;
      try {
        const r = await remote.writeFile(fileOf(key), text, shas[key] ?? null, `db: update ${key}`);
        shas[key] = r.sha;
        base[key] = text;
        return;
      } catch (e: any) {
        if (!e.conflict) throw e;
        const f = await remote.readFile(fileOf(key)); // konflik: ambil versi terbaru, merge, coba lagi
        if (f) adopt(key, f.text, f.sha);
        else shas[key] = null;
      }
    }
    throw new Error(`gagal menulis ${key} setelah beberapa percobaan (konflik)`);
  }

  // Tulis semua koleksi yang berubah (berurutan, karena GitHub menolak banyak commit paralel ke branch yang sama).
  async function writeAll() {
    const failed: string[] = [];
    for (const key of COLLECTIONS) {
      try { await writeKey(key); } catch (e: any) { failed.push(`${key}: ${e.message}`); }
    }
    if (failed.length) throw new Error(failed.join('; '));
  }

  function flushGithub() {
    return exclusive(async () => {
      if (!loaded) throw new Error('data belum dimuat dari GitHub');
      const wasHard = hard, wasSoft = soft;
      hard = false; soft = false; // perubahan yang masuk selama penulisan menyalakan flag lagi
      try {
        await writeAll();
        lastFlushAt = Date.now();
      } catch (e) {
        hard ||= wasHard; soft ||= wasSoft;
        throw e;
      }
    });
  }

  // Cocokkan memori dengan GitHub. `minAgeMs` = lewati bila baru saja dicek.
  function syncGithub(minAgeMs = ttl): Promise<void> {
    if (Date.now() - lastSyncAt < minAgeMs) return Promise.resolve();
    syncing ??= exclusive(async () => {
      try {
        const l = await remote.list(listEtag);
        lastSyncAt = Date.now();
        if (!l.changed) return;
        for (const key of COLLECTIONS) {
          const sha = (l.files as Map<string, string>).get(fileOf(key));
          if (!sha || sha === shas[key]) continue;
          const f = await remote.readFile(fileOf(key));
          if (f) adopt(key, f.text, f.sha);
        }
        listEtag = l.etag;
      } catch (e: any) {
        lastSyncAt = Date.now();
        stderr('sinkronisasi GitHub gagal, memakai data terakhir di memori:', e.message);
      }
    }).finally(() => { syncing = null; });
    return syncing;
  }

  /* ---------------- API publik ---------------- */

  // `soft`: perubahan pemakaian (counter/log) yang boleh ditunda; selain itu langsung ditulis.
  function save({ soft: isSoft = false }: SaveOptions = {}) {
    if (!persistent) return;
    if (mode === 'github') { if (isSoft) soft = true; else hard = true; return; }
    if (timer) return;
    // Tulis ditunda 250ms agar banyak request tidak menulis disk berkali-kali.
    timer = setTimeout(() => { timer = null; try { flushFileNow(); } catch (e: any) { stderr('gagal menulis:', e.message); } }, 250);
    timer.unref?.();
  }

  const flush = () => (mode === 'github' ? flushGithub() : Promise.resolve(flushFileNow()));
  const sync = (minAgeMs?: number) => (mode === 'github' ? ensureLoaded().then(() => syncGithub(minAgeMs)) : Promise.resolve());
  // Dipanggil saat kunci/token tidak ditemukan: mungkin dibuat instance lain beberapa detik lalu.
  const refresh = () => sync(1000);

  // Jalankan `fn` tepat sebelum respons dikirim (dengan begitu perubahannya ikut ditulis ke GitHub sebelum klien menerima balasan).
  function beforeEnd(res: Response, fn: () => void) {
    if (res.locals?.dbPatched) res.locals.dbBeforeEnd?.push(fn);
    else res.on('finish', fn);
  }

  function middleware(req: Request, res: Response, next: NextFunction) {
    if (mode !== 'github' || req.method === 'OPTIONS' || req.path === '/health') return next();
    ensureLoaded().then(() => syncGithub()).then(() => {
      const end = res.end;
      res.locals.dbPatched = true;
      res.locals.dbBeforeEnd = [];
      res.end = function patchedEnd(this: Response, ...args: any[]) {
        res.end = end;
        (async () => {
          for (const fn of res.locals.dbBeforeEnd ?? []) { try { fn(); } catch (e: any) { stderr(e.message); } }
          if (hard) await flushGithub();
        })().then(
          () => end.apply(res, args as any),
          (e: any) => {
            stderr('gagal menyimpan ke GitHub:', e.message);
            if (res.statusCode < 400 && !res.headersSent) {
              res.statusCode = 503;
              res.removeHeader('Content-Length');
              res.removeHeader('ETag');
              res.setHeader('Content-Type', 'application/json; charset=utf-8');
              return end.apply(res, [JSON.stringify({ error: { code: 'STORAGE_UNAVAILABLE', message: 'Penyimpanan data (GitHub) bermasalah, perubahan belum tersimpan, coba lagi sebentar' } })] as any);
            }
            end.apply(res, args as any);
          },
        );
        return res;
      };
      res.on('finish', () => {
        if ((soft || hard) && Date.now() - lastFlushAt >= softMs) flushGithub().catch((e) => stderr('flush tertunda gagal:', e.message));
      });
      next();
    }, (e) => {
      stderr('tidak bisa memuat data dari GitHub:', e.message);
      next(new AppError(503, 'STORAGE_UNAVAILABLE', 'Penyimpanan data (GitHub) tidak bisa dihubungi, periksa GITHUB_DB_TOKEN dan GITHUB_DB_REPO, lalu coba lagi'));
    });
  }

  if (mode === 'github') {
    ensureLoaded().then(
      () => console.log(`[store] GitHub aktif: ${gh.repo}/${gh.dir || '.'}`),
      (e) => stderr('gagal memuat data awal dari GitHub:', e.message),
    );
    // Server yang hidup terus: tulis perubahan pemakaian yang tertunda.
    const t = setInterval(() => { if (loaded && (soft || hard)) flushGithub().catch((e) => stderr('flush berkala gagal:', e.message)); }, softMs);
    t.unref?.();
  } else if (persistent) {
    flushFileNow(); // pastikan secret sesi tersimpan sejak awal
  }

  const flushNow = flushFileNow;
  return { mode, getDb: () => db, save, flush, flushNow, sync, refresh, ensureLoaded, middleware, beforeEnd, _internals: { base, shas } };
}

const mode = env.dataDir === 'memory' ? 'memory' : env.githubDb.token ? 'github' : 'file';
if (mode === 'file' && process.env.VERCEL) {
  console.warn('[store] PERINGATAN: GITHUB_DB_TOKEN belum diisi, di Vercel data hanya di /tmp dan HILANG saat instance berganti (akun, API key, sesi login), isi GITHUB_DB_TOKEN');
}

const store = createStore({ mode, dir: env.dataDir, github: env.githubDb });

export const storageMode = store.mode;
export const getDb = store.getDb;
export const save = store.save;
export const flush = store.flush;
export const flushNow = store.flushNow;
export const syncStore = store.sync;
export const refreshStore = store.refresh;
export const storeMiddleware = store.middleware;
export const beforeEnd = store.beforeEnd;
