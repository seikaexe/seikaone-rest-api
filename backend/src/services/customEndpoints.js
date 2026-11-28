// Endpoint kustom yang dibuat Owner lewat dashboard (bukan lewat kode sumber aplikasi).
// Metadata disimpan di store.js (db.customEndpoints) lalu dieksekusi runtime oleh routes/api.js (/api/<path>).
// Mode: static (JSON tetap), fetch (teruskan ke URL), code (kode JavaScript, disimpan sebagai file di folder scrape/custom).
import { randomBytes } from 'node:crypto';
import { getDb, save } from './store.js';
import { AppError } from './errors.js';
import {
  buildFileSource, detectParams, moveCodeFile, readEditableCode, readSource, removeCodeFile, runCode, validateCode, wrapResult, writeCodeFile,
} from './customCode.js';

const METHODS = new Set(['GET', 'POST']);
const MODES = new Set(['static', 'fetch', 'code']);
const SEGMENT_RE = /^[a-z0-9_-]+$/;
// Segment pertama ini dipakai route bawaan, jadi tidak boleh dipakai endpoint kustom.
const RESERVED_FIRST = new Set(['auth', 'me', 'keys', 'admin', 'v1', 'docs', 'faq', 'changelog', 'plans', 'stats', 'leaderboard', 'health', 'feedback', 'status', 'tools']);
const NAME_RE = /^[a-zA-Z_][a-zA-Z0-9_]*$/;

// Endpoint kustom dipanggil di /api/<path>. Path disimpan tanpa prefiks /api.
export function normalizeEndpointPath(value) {
  const clean = String(value ?? '').trim().toLowerCase().replace(/^\/+/, '').replace(/\/+$/, '').replace(/\/{2,}/g, '/');
  if (!clean) throw new AppError(400, 'VALIDATION_ERROR', 'Path wajib diisi.');
  const parts = clean.split('/');
  if (parts.some((p) => !SEGMENT_RE.test(p))) throw new AppError(400, 'VALIDATION_ERROR', 'Path hanya boleh huruf kecil, angka, - , _ dan /.');
  if (RESERVED_FIRST.has(parts[0])) throw new AppError(400, 'VALIDATION_ERROR', `Path /${parts[0]} adalah path cadangan aplikasi.`);
  return `/${clean}`;
}

const genId = () => `ce_${randomBytes(6).toString('hex')}`;
const list = () => getDb().customEndpoints;

function normalizeParams(params) {
  if (!Array.isArray(params)) return [];
  const seen = new Set();
  return params.slice(0, 20).reduce((out, p) => {
    const name = String(p?.name || '').trim();
    if (!NAME_RE.test(name) || seen.has(name)) return out;
    seen.add(name);
    out.push({
      name,
      in: p?.in === 'body' ? 'body' : 'query',
      required: !!p?.required,
      type: String(p?.type || 'string').trim().slice(0, 20) || 'string',
      placeholder: p?.placeholder ? String(p.placeholder).slice(0, 200) : undefined,
    });
    return out;
  }, []);
}

function parseJsonField(value, label) {
  if (value == null || value === '') return {};
  if (typeof value === 'object') return value;
  try {
    const parsed = JSON.parse(String(value));
    if (!parsed || typeof parsed !== 'object') throw new Error('bukan objek');
    return parsed;
  } catch {
    throw new AppError(400, 'VALIDATION_ERROR', `${label} harus berupa JSON object yang valid, mis. {"hasil":"{{teks}}"}.`);
  }
}

// `partial`: untuk update, hanya memvalidasi field yang benar-benar dikirim.
function validate(body, { partial = false } = {}) {
  const out = {};
  const has = (k) => Object.prototype.hasOwnProperty.call(body, k);

  if (!partial || has('categoryName')) {
    const categoryName = String(body.categoryName || '').trim();
    if (!categoryName) throw new AppError(400, 'VALIDATION_ERROR', 'Nama kategori wajib diisi.');
    out.categoryName = categoryName.replace(/\s+/g, ' ').slice(0, 60);
  }
  if (!partial || has('method')) {
    const method = String(body.method || '').trim().toUpperCase();
    if (!METHODS.has(method)) throw new AppError(400, 'VALIDATION_ERROR', 'Method harus GET atau POST.');
    out.method = method;
  }
  if (!partial || has('path')) out.path = normalizeEndpointPath(body.path);
  if (!partial || has('description')) {
    out.description = String(body.description || '').trim().slice(0, 300);
  }
  if (!partial || has('params')) {
    out.params = normalizeParams(body.params);
  }
  if (!partial || has('mode')) {
    const mode = String(body.mode || 'static').trim();
    if (!MODES.has(mode)) throw new AppError(400, 'VALIDATION_ERROR', 'Mode harus code (kode JavaScript), static (respons otomatis), atau fetch (scrape URL).');
    out.mode = mode;
  }
  if (out.mode === 'static' || (partial && has('response') && out.mode === undefined)) {
    if (!partial || has('response')) out.response = parseJsonField(body.response, 'Respons otomatis');
  }
  if (out.mode === 'fetch' || (partial && has('fetch') && out.mode === undefined)) {
    if (!partial || has('fetch')) {
      const url = String(body.fetch?.url || '').trim();
      if (!/^https?:\/\//i.test(url)) throw new AppError(400, 'VALIDATION_ERROR', 'URL scrape wajib diawali http:// atau https://.');
      out.fetch = { url: url.slice(0, 2000), method: String(body.fetch?.method || 'GET').toUpperCase() === 'POST' ? 'POST' : 'GET' };
    }
  }
  if (out.mode === 'code' || (partial && has('code') && out.mode === undefined)) {
    if (!partial || has('code')) out.code = validateCode(body.code); // hanya dipakai sementara: isinya disimpan sebagai file, bukan di db
  }
  if (!partial || has('enabled')) out.enabled = body.enabled === undefined ? true : !!body.enabled;
  return out;
}

// `withCode`: sertakan isi kode (dibaca dari file) untuk form edit di dashboard Owner.
export function listCustomEndpoints({ withCode = false } = {}) {
  const items = [...list()].sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  if (!withCode) return items;
  return items.map((e) => {
    if (e.mode !== 'code') return e;
    try { return { ...e, code: readEditableCode(e.file) }; } catch { return { ...e, code: '' }; }
  });
}

// Versi aman untuk ditampilkan publik (dipakai halaman Docs): tanpa isi template response/fetch.
export function publicCustomEndpoints() {
  return listCustomEndpoints()
    .filter((e) => e.enabled)
    .map(({ id, categoryName, method, path, description, params }) => ({ id, categoryName, method, path, description, params }));
}

export function createCustomEndpoint(body) {
  const { code, ...data } = validate(body);
  if (!data.response && data.mode === 'static') data.response = {};
  if (list().some((e) => e.method === data.method && e.path === data.path)) {
    throw new AppError(409, 'DUPLICATE', 'Sudah ada endpoint dengan method dan path yang sama.');
  }
  if (data.mode === 'code' && !data.params.length) data.params = detectParams(code, data.method); // param otomatis dari kode
  const now = new Date().toISOString();
  const record = { id: genId(), params: [], response: {}, createdAt: now, updatedAt: now, ...data };
  if (data.mode === 'code') record.file = writeCodeFile({ method: data.method, path: data.path, code }); // simpan ke folder scrape
  list().push(record);
  save();
  return record;
}

export function updateCustomEndpoint(id, body) {
  const items = list();
  const idx = items.findIndex((e) => e.id === id);
  if (idx === -1) throw new AppError(404, 'NOT_FOUND', 'Endpoint tidak ditemukan.');
  const current = items[idx];
  const { code, ...data } = validate(body, { partial: true });
  const method = data.method || current.method;
  const path = data.path || current.path;
  const mode = data.mode || current.mode;
  if (items.some((e, i) => i !== idx && e.method === method && e.path === path)) {
    throw new AppError(409, 'DUPLICATE', 'Sudah ada endpoint dengan method dan path yang sama.');
  }
  if (code !== undefined && mode !== 'code') throw new AppError(400, 'VALIDATION_ERROR', 'Kode hanya untuk endpoint bermode code.');
  if (mode === 'code' && !current.file && code === undefined) throw new AppError(400, 'VALIDATION_ERROR', 'Kode wajib diisi.');

  const next = { ...current, ...data, updatedAt: new Date().toISOString() };
  let staleFile = null;
  if (mode === 'code') {
    if (code !== undefined) {
      if (!data.params?.length && !current.params.length) next.params = detectParams(code, method);
      next.file = writeCodeFile({ method, path, code });
      if (current.file && current.file !== next.file) staleFile = current.file;
    } else if (method !== current.method || path !== current.path) {
      next.file = moveCodeFile(current.file, { method, path });
    }
  } else if (current.file) {
    staleFile = current.file; // pindah dari mode code ke mode lain
    delete next.file;
  }
  items[idx] = next;
  if (staleFile) removeCodeFile(staleFile);
  save();
  return items[idx];
}

export function deleteCustomEndpoint(id) {
  const items = list();
  const idx = items.findIndex((e) => e.id === id);
  if (idx === -1) throw new AppError(404, 'NOT_FOUND', 'Endpoint tidak ditemukan.');
  const [removed] = items.splice(idx, 1);
  if (removed.file) removeCodeFile(removed.file);
  save();
  return removed;
}

export function findCustomEndpoint(method, path) {
  return list().find((e) => e.enabled && e.method === method && e.path === path) || null;
}

// ---- Eksekusi runtime ----
// Mengganti semua {{nama}} di string (termasuk di dalam object/array bersarang) dengan nilai param.
function substitute(value, vars) {
  if (typeof value === 'string') {
    return value.replace(/\{\{\s*([a-zA-Z_][a-zA-Z0-9_]*)\s*\}\}/g, (_, k) => (vars[k] !== undefined ? String(vars[k]) : ''));
  }
  if (Array.isArray(value)) return value.map((v) => substitute(v, vars));
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, substitute(v, vars)]));
  }
  return value;
}

export function renderStaticResponse(def, vars) {
  const body = substitute(def.response ?? {}, vars);
  return { success: true, ...(body && typeof body === 'object' && !Array.isArray(body) ? body : { data: body }) };
}

export function buildFetchUrl(def, vars) {
  const url = substitute(def.fetch?.url ?? '', vars);
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    throw new AppError(502, 'UPSTREAM_ERROR', 'URL upstream (setelah parameter diisi) tidak valid.');
  }
  if (!['http:', 'https:'].includes(parsed.protocol)) {
    throw new AppError(502, 'UPSTREAM_ERROR', 'Protokol URL upstream tidak valid.');
  }
  return parsed.toString();
}

// Mengumpulkan nilai param dari query (GET) atau body (POST) sesuai definisi; melempar jika wajib tapi kosong.
export function collectParams(def, req) {
  const vars = {};
  for (const p of def.params) {
    const src = p.in === 'body' ? (req.body ?? {}) : (req.query ?? {});
    let v = src[p.name];
    if (Array.isArray(v)) v = v[0];
    if (p.required && (v === undefined || v === null || v === '')) {
      throw new AppError(400, 'VALIDATION_ERROR', `Parameter "${p.name}" wajib diisi.`);
    }
    if (v !== undefined && v !== null) vars[p.name] = v;
  }
  return vars;
}

// ---- Mode code ----
// Isi file kode untuk endpoint ini (dibaca ulang setiap request, jadi edit file langsung ikut berlaku).
export const codeSource = (def) => readSource(def.file);

// Tes kode dari form (belum disimpan). Error dari kodenya sendiri dikembalikan sebagai hasil, bukan error HTTP.
export async function testCode({ code, method = 'GET', values } = {}) {
  const clean = validateCode(code);
  const verb = String(method).toUpperCase() === 'POST' ? 'POST' : 'GET';
  const detected = detectParams(clean, verb);
  const vals = {};
  for (const [k, v] of Object.entries(values && typeof values === 'object' ? values : {})) {
    if (typeof v === 'string' && v !== '' && NAME_RE.test(k)) vals[k] = v;
  }
  const source = buildFileSource({ method: verb, path: '/tes', code: clean }).text;
  const t0 = Date.now();
  try {
    const { result, logs } = await runCode(source, { params: vals, query: verb === 'GET' ? vals : {}, body: verb === 'POST' ? vals : {} });
    return { ok: true, ms: Date.now() - t0, output: wrapResult(result), logs, detected };
  } catch (e) {
    if (e instanceof AppError && (e.code === 'CODE_ERROR' || e.code === 'CODE_TIMEOUT')) {
      return { ok: false, ms: Date.now() - t0, error: e.message, logs: e.details?.logs ?? [], detected };
    }
    throw e;
  }
}

export { runCode, wrapResult };
