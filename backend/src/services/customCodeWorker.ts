// Worker thread: menjalankan kode endpoint buatan Owner di thread terpisah.
// Dipanggil oleh customCode.ts (runCode). Thread ini bisa dimatikan paksa saat timeout,
// jadi kode yang salah (mis. while(true)) tidak membekukan server utama.
import { parentPort, workerData } from 'node:worker_threads';
import vm from 'node:vm';

export interface WorkerInput {
  source: string;
  params: Record<string, unknown>;
  query: Record<string, string>;
  body: Record<string, unknown>;
  timeoutMs: number;
  fetchTimeoutMs: number;
}

const { source, params, query, body, timeoutMs, fetchTimeoutMs } = workerData as WorkerInput;
const MAX_RESULT_CHARS = 1_000_000;
const logs: string[] = [];

const show = (x: unknown): string => {
  if (typeof x === 'string') return x;
  try { return JSON.stringify(x); } catch { return String(x); }
};
const log = (...args: unknown[]) => {
  if (logs.length < 50) logs.push(args.map(show).join(' ').slice(0, 500));
};

// fetch untuk kode endpoint: hanya http/https, dan otomatis berhenti bila upstream menggantung.
const safeFetch = (input: string | URL | { url?: string }, init: RequestInit = {}): Promise<Response> => {
  const url = String((input as { url?: string })?.url ?? input);
  if (!/^https?:\/\//i.test(url)) return Promise.reject(new Error('fetch hanya mendukung URL http:// atau https://'));
  return fetch(url, { signal: AbortSignal.timeout(fetchTimeoutMs), ...init });
};

// Hanya objek ini yang terlihat oleh kode: tanpa process, require, import, fs, dan eval/new Function.
const sandbox = {
  fetch: safeFetch,
  URL,
  URLSearchParams,
  Buffer,
  TextEncoder,
  TextDecoder,
  AbortController,
  AbortSignal,
  setTimeout,
  clearTimeout,
  console: { log, info: log, warn: log, error: log },
};
const context = vm.createContext(sandbox, { codeGeneration: { strings: false, wasm: false } });

const done = (msg: Record<string, unknown>) => parentPort!.postMessage({ ...msg, logs });

try {
  const handler = new vm.Script(`${source}\n;handler;`, { filename: 'endpoint.js' }).runInContext(context, { timeout: timeoutMs });
  if (typeof handler !== 'function') throw new Error('Fungsi "handler" tidak ditemukan.');

  (context as Record<string, unknown>).__args = { params, query, body, fetch: safeFetch, log };
  // `timeout` membatasi bagian sinkron kode; bagian async dibatasi timer di thread utama.
  const result = await vm.runInContext('handler(__args)', context, { timeout: timeoutMs });

  const json = result === undefined ? '{}' : JSON.stringify(result);
  if (json === undefined) throw new Error('Hasil harus berupa object/array/teks/angka (bukan fungsi).');
  if (json.length > MAX_RESULT_CHARS) throw new Error('Hasil terlalu besar (maks. 1 juta karakter).');
  done({ ok: true, result: JSON.parse(json) });
} catch (e: any) {
  if (e?.code === 'ERR_SCRIPT_EXECUTION_TIMEOUT') done({ ok: false, timeout: true, message: 'Kode berjalan terlalu lama.' });
  else done({ ok: false, message: String(e?.message ?? e).slice(0, 300) });
}
