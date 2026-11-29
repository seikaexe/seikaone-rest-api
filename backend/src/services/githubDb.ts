// Klien tipis GitHub Contents API + merge 3 arah, dipakai store.ts bila GITHUB_DB_TOKEN diisi.
// Data disimpan sebagai beberapa file JSON di repo privat (satu file per koleksi), jadi tidak ada file besar
// tunggal dan penulisan hanya menyentuh koleksi yang berubah.

export class ConflictError extends Error {
  conflict = true as const;
  constructor(msg: string) { super(msg); }
}

type Json = unknown;
type JsonRecord = Record<string, any>;
export interface MergeOpts { remoteWins?: boolean }

// JSON dengan urutan key terurut: dua objek yang sama selalu menghasilkan teks yang sama (dipakai deteksi perubahan).
export function canon(value: Json): string {
  return JSON.stringify(value, (_k, v) => (v && typeof v === 'object' && !Array.isArray(v)
    ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, (v as JsonRecord)[k]]))
    : v));
}
const same = (a: Json, b: Json) => canon(a) === canon(b);

/* ---------------- Merge 3 arah ---------------- */

// base = keadaan terakhir yang kita ketahui di remote, local = isi memori sekarang, remote = isi terbaru di remote.
// Per field: yang kita ubah menang, field lain mengikuti remote. `remoteWins` = remote menang bila dua-duanya berubah.
export function mergeRecord(base: JsonRecord | undefined, local: JsonRecord | undefined, remote: JsonRecord, { remoteWins = false }: MergeOpts = {}): JsonRecord {
  const out = { ...remote };
  for (const k of new Set([...Object.keys(local ?? {}), ...Object.keys(base ?? {})])) {
    if (same(base?.[k], local?.[k])) continue; // tidak kita ubah: ikut remote
    if (remoteWins && !same(base?.[k], remote?.[k])) continue; // remote juga berubah: remote menang
    if (local && k in local) out[k] = local[k];
    else delete out[k];
  }
  return out;
}

export function mergeArray(base: JsonRecord[] | undefined, local: JsonRecord[] | undefined, remote: JsonRecord[]): JsonRecord[] {
  const by = (arr: JsonRecord[] | undefined) => new Map<unknown, JsonRecord>((arr ?? []).map((x) => [x.id, x]));
  const b = by(base), l = by(local), r = by(remote);
  const out = new Map(r);
  for (const [id, lv] of l) {
    const bv = b.get(id);
    const rv = r.get(id);
    if (!bv) out.set(id, rv ? mergeRecord(undefined, lv, rv) : lv); // ditambah di sini
    else if (!same(bv, lv) && rv) out.set(id, mergeRecord(bv, lv, rv)); // diubah di sini (kalau sudah dihapus di remote: tetap terhapus)
  }
  for (const [id, bv] of b) {
    if (!l.has(id) && r.has(id) && same(bv, r.get(id))) out.delete(id); // dihapus di sini, remote tidak mengubah
  }
  return [...out.values()];
}

export const merge3 = (base: any, local: any, remote: any, opts?: MergeOpts): any => (Array.isArray(remote)
  ? mergeArray(base, local, remote)
  : mergeRecord(base ?? {}, local ?? {}, remote ?? {}, opts));

// Terapkan hasil merge ke objek/array yang sudah ada TANPA mengganti referensinya, supaya request lain yang
// sedang berjalan (memegang `user`, `key`) tetap menulis ke objek yang sama.
const replaceProps = (target: JsonRecord, src: JsonRecord) => {
  for (const k of Object.keys(target)) if (!(k in src)) delete target[k];
  Object.assign(target, src);
};
export function applyInPlace(target: any, merged: any): void {
  if (Array.isArray(target)) {
    const known = new Map<unknown, JsonRecord>(target.map((x: JsonRecord) => [x.id, x]));
    const next = (merged as JsonRecord[]).map((m) => {
      const t = known.get(m.id);
      if (t && t !== m) { replaceProps(t, m); return t; }
      return m;
    });
    target.splice(0, target.length, ...next);
  } else {
    replaceProps(target, merged);
  }
}

/* ---------------- Klien GitHub ---------------- */

const b64 = (s: string) => Buffer.from(s, 'utf8').toString('base64');

export interface GithubRemoteConfig {
  repo?: string;
  token?: string;
  branch?: string;
  dir?: string;
  apiUrl?: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}
export interface RemoteFile { text: string; sha: string }
export interface RemoteList { changed: boolean; etag: string | null; files: Map<string, string> | null }
export interface GithubRemote {
  readFile(name: string): Promise<RemoteFile | null>;
  list(etag: string | null): Promise<RemoteList>;
  writeFile(name: string, text: string, sha: string | null, message: string): Promise<{ sha: string | undefined }>;
}

export function createGithubRemote({ repo, token, branch = '', dir = 'data', apiUrl = 'https://api.github.com', timeoutMs = 15_000, fetchImpl = fetch }: GithubRemoteConfig): GithubRemote {
  const root = apiUrl.replace(/\/+$/, '');
  const ref = branch ? `?ref=${encodeURIComponent(branch)}` : '';
  const filePath = (name: string) => `${root}/repos/${repo}/contents/${dir ? `${dir}/` : ''}${name}`;

  async function call(method: string, url: string, { body, accept = 'application/vnd.github+json', etag }: { body?: unknown; accept?: string; etag?: string | null } = {}): Promise<Response> {
    let lastErr: any;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const res = await fetchImpl(url, {
          method,
          headers: {
            Authorization: `Bearer ${token}`,
            Accept: accept,
            'X-GitHub-Api-Version': '2022-11-28',
            'User-Agent': 'seikaone-db',
            ...(body ? { 'Content-Type': 'application/json' } : {}),
            ...(etag ? { 'If-None-Match': etag } : {}),
          },
          body: body ? JSON.stringify(body) : undefined,
          signal: AbortSignal.timeout(timeoutMs),
        });
        if (res.status >= 500 || res.status === 429 || (res.status === 403 && res.headers.get('retry-after'))) {
          lastErr = new Error(`GitHub ${res.status}`);
          await new Promise((r) => setTimeout(r, 300 * (attempt + 1)));
          continue;
        }
        return res;
      } catch (e) {
        lastErr = e;
        await new Promise((r) => setTimeout(r, 300 * (attempt + 1)));
      }
    }
    throw new Error(`GitHub tidak dapat dihubungi: ${lastErr?.message ?? 'unknown'}`);
  }

  const fail = async (res: Response, what: string) => {
    const t = await res.text().catch(() => '');
    const hint = res.status === 401 || res.status === 403 || res.status === 404
      ? ' Periksa GITHUB_DB_TOKEN (izin Contents: read & write) dan GITHUB_DB_REPO.' : '';
    return new Error(`GitHub ${what} gagal (${res.status}).${hint} ${t.slice(0, 160)}`.trim());
  };

  return {
    // { text, sha } atau null bila file belum ada.
    async readFile(name: string) {
      const res = await call('GET', `${filePath(name)}${ref}`);
      if (res.status === 404) return null;
      if (!res.ok) throw await fail(res, `baca ${name}`);
      const j: any = await res.json();
      if (j.content && j.encoding === 'base64') return { text: Buffer.from(j.content, 'base64').toString('utf8'), sha: j.sha };
      // File > 1 MB: isi tidak ikut di JSON, ambil versi mentah.
      const raw = await call('GET', `${filePath(name)}${ref}`, { accept: 'application/vnd.github.raw+json' });
      if (!raw.ok) throw await fail(raw, `baca ${name}`);
      return { text: await raw.text(), sha: j.sha };
    },

    // Daftar file di folder data beserta sha-nya. Dengan `etag` dari panggilan sebelumnya, balasan 304 (tidak dihitung
    // rate limit GitHub) berarti tidak ada yang berubah. Folder belum ada = kosong.
    async list(etag: string | null) {
      const res = await call('GET', `${root}/repos/${repo}/contents/${dir}${ref}`, { etag });
      if (res.status === 304) return { changed: false, etag, files: null };
      if (res.status === 404) return { changed: true, etag: null, files: new Map() };
      if (!res.ok) throw await fail(res, 'daftar file');
      const j: any = await res.json();
      return { changed: true, etag: res.headers.get('etag'), files: new Map<string, string>((Array.isArray(j) ? j : []).map((f: any) => [f.name, f.sha])) };
    },

    // sha = null untuk file baru. Melempar ConflictError bila sha sudah usang / file sudah ada.
    async writeFile(name: string, text: string, sha: string | null, message: string) {
      const res = await call('PUT', filePath(name), {
        body: { message, content: b64(text), ...(sha ? { sha } : {}), ...(branch ? { branch } : {}) },
      });
      if (res.status === 409 || res.status === 422) throw new ConflictError(`konflik menulis ${name}`);
      if (!res.ok) throw await fail(res, `tulis ${name}`);
      const j: any = await res.json();
      return { sha: j.content?.sha as string | undefined };
    },
  };
}
