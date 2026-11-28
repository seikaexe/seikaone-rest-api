// Adapter NekoDB (@nekodb/client) dengan antarmuka yang sama seperti createGithubRemote, jadi store.js memakainya
// tanpa perubahan logika (merge 3 arah, tulis-sebelum-respons, sync).
// Tata letak: satu koleksi NekoDB `sakura_store`, satu dokumen per koleksi data: { name: 'users.json', text, sha }.
import { createHash } from 'node:crypto';
import { ConflictError } from './githubDb.js';

const COLLECTION = 'sakura_store';
const shaOf = (t) => createHash('sha1').update(t).digest('hex');

export function createNekoRemote({ host, username, password, collection = COLLECTION, client, timeoutMs = 20_000 }) {
  let db = client ?? null;
  const getClient = async () => {
    if (!db) {
      const { NekoDB } = await import('@nekodb/client');
      db = new NekoDB({ host, username, password, cache: { ttl: 1, maxSize: 1 } });
    }
    await Promise.race([
      db.ready,
      new Promise((_, rej) => setTimeout(() => rej(new Error('NekoDB tidak merespons (periksa NEKODB_HOST/USERNAME/PASSWORD)')), timeoutMs).unref?.()),
    ]);
    db.clearCache?.();
    return db;
  };

  const docs = async () => {
    const c = await getClient();
    let all;
    try { all = await c.list(collection); } catch (e) { if (/not.?found/i.test(e.message)) return []; throw e; }
    if (!Array.isArray(all)) return [];
    // Dokumen bisa berupa { _id, ... } atau dibungkus; ambil bentuk datar.
    // Bila ada duplikat nama (dua instance membuat dokumen pertama bersamaan), yang id-nya terkecil dianggap resmi.
    const flat = all.map((d) => ({ id: d._id ?? d.id ?? d.document_id, ...(d.document ?? d) })).filter((d) => d.name && typeof d.text === 'string');
    return flat.sort((x, y) => String(x.id).localeCompare(String(y.id)));
  };

  return {
    async readFile(name) {
      const d = (await docs()).find((x) => x.name === name);
      return d ? { text: d.text, sha: d.sha ?? shaOf(d.text) } : null;
    },

    async list(etag) {
      const all = await docs();
      const files = new Map(all.map((d) => [d.name, d.sha ?? shaOf(d.text)]));
      const tag = [...files].sort().map(([k, v]) => `${k}:${v}`).join('|');
      if (etag && tag === etag) return { changed: false, etag, files: null };
      return { changed: true, etag: tag, files };
    },

    // Cek-lalu-tulis: sha harus cocok dengan yang tersimpan, kalau tidak ConflictError (store.js lalu merge & ulang).
    async writeFile(name, text, sha) {
      const c = await getClient();
      const cur = (await docs()).find((x) => x.name === name);
      const curSha = cur ? (cur.sha ?? shaOf(cur.text)) : null;
      if ((sha ?? null) !== curSha) throw new ConflictError(`konflik menulis ${name}`);
      const next = shaOf(text);
      const body = { name, text, sha: next };
      if (cur) {
        if (!cur.id) throw new Error('NekoDB: dokumen tanpa id, tidak bisa diperbarui');
        await c.update(collection, cur.id, body);
      } else {
        const myId = await c.insert(collection, body);
        const mine = (await docs()).filter((x) => x.name === name);
        if (mine.length > 1 && mine[0].id !== myId) { // kalah balapan: hapus dokumen sendiri, ikuti yang resmi
          await c.delete(collection, myId).catch(() => {});
          throw new ConflictError(`konflik menulis ${name}`);
        }
      }
      c.clearCache?.();
      return { sha: next };
    },
  };
}
