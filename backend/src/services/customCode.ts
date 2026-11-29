// Endpoint berbasis KODE. Owner menempel kode JavaScript di dashboard (Custom Endpoints -> Add Endpoint -> Kode),
// lalu kode disimpan sebagai file di folder scrape (backend/src/scrape/custom/) dan langsung aktif tanpa restart.
// Folder bisa diganti lewat env SCRAPE_CUSTOM_DIR (di Docker: /data/scrape supaya ikut volume dan tidak hilang).
import { existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { Worker } from 'node:worker_threads';
import { AppError } from './errors.ts';
import { getDb, storageMode } from './store.ts';
import type { EndpointParam } from '../types.ts';
import type { Request } from 'express';

const here = path.dirname(fileURLToPath(import.meta.url));
// Worker dimuat dengan ekstensi yang sama dengan modul ini: .ts saat jalan langsung dari src/, .js saat memakai hasil build (dist/).
// Dua literal terpisah (bukan template) supaya bundler Vercel (nft) bisa menelusuri file worker.
const WORKER_URL = import.meta.url.endsWith('.ts')
  ? new URL('./customCodeWorker.ts', import.meta.url)
  : new URL('./customCodeWorker.js', import.meta.url);

export const MAX_CODE_CHARS = 50_000;
const MAX_CONCURRENT = 4;
const FILE_RE = /^(get|post)_[a-z0-9_.-]+\.js$/;
// Kode yang sudah berbentuk `async function handler(...) { ... }` dipakai apa adanya; selain itu dianggap isi fungsi.
const FULL_FN_RE = /(^|\n)\s*(async\s+)?function\s+handler\s*\(/;
const WRAP_OPEN = 'async function handler({ params, query, body, fetch, log }) {\n';

// Di Vercel folder repo read-only; /tmp dipakai sementara (custom endpoint tidak persisten).
export const customDir = () => path.resolve(process.env.SCRAPE_CUSTOM_DIR || (process.env.VERCEL ? '/tmp/seikaone-custom' : path.join(here, '../../src/scrape/custom')));
const timeoutMs = () => Number(process.env.CODE_TIMEOUT_MS) > 0 ? Number(process.env.CODE_TIMEOUT_MS) : 15_000;

let active = 0;

/* ---------- Nama file & isi file ---------- */

// /v2/tools/ping + GET -> get_v2.tools.ping.js. Path /custom lama tetap didukung.
export function fileNameFor(method: string, endpointPath: string): string {
  const base = endpointPath.replace(/^\/custom\//, '').replace(/^\/+/, '');
  const name = `${String(method).toLowerCase()}_${base.replace(/\//g, '.')}.js`;
  if (!FILE_RE.test(name)) throw new AppError(400, 'VALIDATION_ERROR', 'Path tidak bisa dijadikan nama file.');
  return name;
}

const filePath = (file: string) => {
  if (!FILE_RE.test(file)) throw new AppError(500, 'CODE_MISSING', 'Nama file kode tidak valid.');
  return path.join(customDir(), file);
};

export function buildFileSource({ method, path: endpointPath, code }: { method: string; path: string; code: string }) {
  const head = [
    `// Seika One endpoint kode: ${method} /api${endpointPath}`,
    '// Dibuat dari dashboard (Custom Endpoints). Boleh diedit langsung; perubahan aktif otomatis tanpa restart.',
    '// Tersedia: params, query, body, fetch, log(). Kembalikan object -> jadi respons JSON { success: true, ... }.',
    '',
  ];
  const full = FULL_FN_RE.test(code);
  const text = head.join('\n') + '\n' + (full ? `${code.trimEnd()}\n` : `${WRAP_OPEN}${code}\n}\n`);
  return { text, codeLine: head.length + 1 + (full ? 0 : 1) };
}

// Kode yang ditampilkan lagi di form edit (tanpa pembungkus buatan kita).
export function readEditableCode(file: string): string {
  const text = readSource(file);
  const rest = text.replace(/^(?:\/\/[^\n]*\n)+\n?/, '');
  if (rest.startsWith(WRAP_OPEN) && rest.endsWith('\n}\n')) return rest.slice(WRAP_OPEN.length, -3);
  return rest.trimEnd();
}

// Salinan kode juga disimpan di database (db.codeFiles), karena di Vercel folder lokal hilang saat instance berganti.
// Mode GitHub: database yang jadi sumber. Mode lain: file lokal (boleh diedit langsung), database sebagai cadangan.
const dbCopy = (file: string) => getDb().codeFiles?.[file];
const setDbCopy = (file: string, text: string) => { (getDb().codeFiles ??= {})[file] = text; };
const dropDbCopy = (file: string) => { if (getDb().codeFiles) delete getDb().codeFiles[file]; };

export const readSource = (file: string): string => {
  const stored = dbCopy(file);
  if (storageMode === 'github' && typeof stored === 'string') return stored;
  try {
    return readFileSync(filePath(file), 'utf8');
  } catch (e) {
    if (e instanceof AppError) throw e;
    if (typeof stored === 'string') return stored;
    throw new AppError(500, 'CODE_MISSING', `File kode tidak ditemukan: scrape/custom/${file}`);
  }
};

// Tulis file lokal sebisanya (bisa gagal di filesystem read-only); database tetap menyimpan salinannya.
function writeLocal(file: string, text: string) {
  try {
    mkdirSync(customDir(), { recursive: true });
    const target = filePath(file);
    const tmp = `${target}.tmp`;
    writeFileSync(tmp, text, { mode: 0o600 });
    renameSync(tmp, target);
  } catch (e) {
    if (storageMode !== 'github') throw e;
  }
}

export function writeCodeFile({ method, path: endpointPath, code }: { method: string; path: string; code: string }): string {
  const file = fileNameFor(method, endpointPath);
  const text = buildFileSource({ method, path: endpointPath, code }).text;
  writeLocal(file, text);
  setDbCopy(file, text);
  return file;
}

// Method/path berubah tanpa kode baru: pindahkan file dan perbarui komentar baris pertama.
export function moveCodeFile(oldFile: string, { method, path: endpointPath }: { method: string; path: string }): string {
  const file = fileNameFor(method, endpointPath);
  if (file === oldFile) return file;
  const text = readSource(oldFile).replace(/^\/\/ Seika One endpoint kode:[^\n]*/, `// Seika One endpoint kode: ${method} /api${endpointPath}`);
  writeLocal(file, text);
  setDbCopy(file, text);
  removeCodeFile(oldFile);
  return file;
}

export function removeCodeFile(file: string | undefined) {
  if (!file) return;
  dropDbCopy(file);
  try {
    if (file && existsSync(filePath(file))) unlinkSync(filePath(file));
  } catch { /* file sudah tidak ada: abaikan */ }
}

/* ---------- Validasi kode ---------- */

// Hanya mengompilasi (tidak menjalankan) agar salah ketik ketahuan saat disimpan, lengkap dengan nomor baris.
export function validateCode(raw: unknown): string {
  const code = String(raw ?? '').replace(/\r\n/g, '\n');
  if (!code.trim()) throw new AppError(400, 'VALIDATION_ERROR', 'Kode wajib diisi.');
  if (code.length > MAX_CODE_CHARS) throw new AppError(400, 'VALIDATION_ERROR', `Kode terlalu panjang (maks. ${MAX_CODE_CHARS} karakter).`);
  const { text, codeLine } = buildFileSource({ method: 'GET', path: '/x', code });
  try {
    new vm.Script(`${text}\n;handler;`, { filename: 'endpoint.js' });
  } catch (e: any) {
    const m = /endpoint\.js:(\d+)/.exec(String(e.stack));
    const line = m ? Math.max(1, Number(m[1]) - codeLine + 1) : null;
    throw new AppError(400, 'VALIDATION_ERROR', `Kode belum valid${line ? ` (baris ${line})` : ''}: ${e.message}`);
  }
  return code;
}

/* ---------- Deteksi parameter otomatis ---------- */

const stripComments = (code: string) => code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:\\'"`])\/\/[^\n]*/g, '$1');

// Mencari `params.nama`, `params['nama']`, dan `const { a, b = 1 } = params`. Yang punya `??`, `||`, atau default = opsional.
export function detectParams(code: unknown, method: string = 'GET'): EndpointParam[] {
  const clean = stripComments(String(code));
  const found = new Map<string, boolean>(); // nama -> opsional?
  const mark = (name: string, optional: boolean) => found.set(name, found.has(name) ? Boolean(found.get(name)) && optional : optional);

  for (const m of clean.matchAll(/\bparams\s*(?:\.\s*([A-Za-z_]\w*)|\[\s*['"]([A-Za-z_]\w*)['"]\s*\])(\s*(?:\?\?|\|\|))?/g)) {
    mark((m[1] || m[2]) as string, !!m[3]);
  }
  for (const m of clean.matchAll(/(?:const|let|var)\s*\{([^}]*)\}\s*=\s*params\b/g)) {
    for (const part of (m[1] as string).split(',')) {
      const name = part.trim().split(/[\s:=]/)[0] as string;
      if (/^[A-Za-z_]\w*$/.test(name)) mark(name, part.includes('='));
    }
  }
  const where: 'body' | 'query' = String(method).toUpperCase() === 'POST' ? 'body' : 'query';
  return [...found].slice(0, 20).map(([name, optional]) => ({ name, in: where, required: !optional, type: 'string' }));
}

// Param dari query (GET) + body (POST) sebagai objek biasa; dikirim ke kode sebagai `params`.
export function plainParams(req: Pick<Request, 'query' | 'method' | 'body'>, vars: Record<string, unknown> = {}) {
  const query: Record<string, string> = {};
  for (const [k, v] of Object.entries(req.query ?? {})) {
    const val = Array.isArray(v) ? v[0] : v;
    if (typeof val === 'string') query[k] = val;
  }
  const body = req.method === 'POST' && req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
  return { query, body, params: { ...query, ...body, ...vars } };
}

/* ---------- Eksekusi ---------- */

export const wrapResult = (result: unknown) => ({
  success: true,
  ...(result && typeof result === 'object' && !Array.isArray(result) ? result : { data: result ?? null }),
});

// Menjalankan kode di worker thread terpisah: timeout keras, batas memori, tanpa process/require/fs.
export interface RunInput { params?: Record<string, unknown>; query?: Record<string, string>; body?: Record<string, unknown> }
export interface RunOutput { result: unknown; logs: string[] }
export function runCode(source: string, { params = {}, query = {}, body = {} }: RunInput = {}): Promise<RunOutput> {
  if (active >= MAX_CONCURRENT) {
    return Promise.reject(new AppError(503, 'BUSY', 'Server sedang menjalankan banyak endpoint kode. Coba lagi sebentar.'));
  }
  active += 1;
  const limit = timeoutMs();

  return new Promise<RunOutput>((resolve, reject) => {
    let finished = false;
    let timer: NodeJS.Timeout;
    const worker = new Worker(WORKER_URL, {
      workerData: { source, params, query, body, timeoutMs: limit, fetchTimeoutMs: Math.min(limit, 10_000) },
      resourceLimits: { maxOldGenerationSizeMb: 96, maxYoungGenerationSizeMb: 16 },
      env: {},
      stdout: false,
      stderr: false,
    });
    const finish = (settle: (v: any) => void, value: unknown) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      active -= 1;
      worker.terminate();
      settle(value);
    };
    const timeoutError = () => new AppError(504, 'CODE_TIMEOUT', `Kode berjalan lebih dari ${Math.round(limit / 1000)} detik dan dihentikan.`);

    timer = setTimeout(() => finish(reject, timeoutError()), limit + 500);
    worker.once('message', (m: any) => {
      if (m.ok) return finish(resolve, { result: m.result, logs: m.logs });
      if (m.timeout) return finish(reject, timeoutError());
      finish(reject, new AppError(500, 'CODE_ERROR', `Kode endpoint error: ${m.message}`, { logs: m.logs }));
    });
    worker.once('error', (e: any) => finish(reject, new AppError(500, 'CODE_ERROR', `Kode endpoint error: ${String(e?.message ?? e).slice(0, 300)}`)));
    worker.once('exit', () => finish(reject, new AppError(500, 'CODE_ERROR', 'Kode berhenti tak terduga (mungkin kehabisan memori).')));
  });
}
