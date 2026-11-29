// Diagnosa koneksi database GitHub: token, repo, izin tulis, dan folder data.
// Jalankan: npm run check:db
const { env } = await import('../backend/src/config/env.ts');

const mask = (v) => (v ? `${v.slice(0, 6)}… (${v.length} karakter)` : '(KOSONG)');
const api = (env.githubDb.apiUrl || 'https://api.github.com').replace(/\/+$/, '');
const repo = env.githubDb.repo;
const dir = env.githubDb.dir;
let bad = 0;
const check = (ok, label, hint) => {
  if (!ok) bad++;
  console.log(`${ok ? 'OK   ' : 'GAGAL'} ${label}${ok || !hint ? '' : `\n       -> ${hint}`}`);
};

console.log('--- Konfigurasi database ---');
console.log('Mode penyimpanan :', env.githubDb.token ? 'github' : 'file lokal');
console.log('Token            :', mask(env.githubDb.token));
console.log('Repo             :', repo || '(KOSONG)');
console.log('Folder           :', dir || '.');

if (!env.githubDb.token) {
  bad++;
  console.log('\nGAGAL Token kosong. Backend memakai file lokal (DATA_DIR).');
  console.log('       -> Di Vercel data akan hilang saat instance berganti. Ikuti langkah di bawah untuk mengaktifkan GitHub.');
}

const headers = { Authorization: `Bearer ${env.githubDb.token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'seikaone-check-db' };

async function get(url) {
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(10_000) });
  let json = null;
  try { json = await res.json(); } catch { /* bukan JSON */ }
  return { status: res.status, json };
}

if (env.githubDb.token) {
  const me = await get(`${api}/user`);
  check(me.status === 200, `Token valid (HTTP ${me.status})`, 'Token salah/kedaluwarsa. Buat token baru.');

  const r = await get(`${api}/repos/${repo}`);
  const exists = r.status === 200;
  check(exists, `Repo ${repo} bisa diakses (HTTP ${r.status})`, r.status === 404
    ? 'Repo tidak ada atau token tidak diberi akses ke repo itu. Buat repo PRIVAT bernama ' + repo + ' lalu beri token izin Contents: Read and write.'
    : 'Periksa nama repo dan izin token.');

  if (exists) {
    const perms = r.json?.permissions ?? {};
    check(Boolean(perms.push), 'Token boleh menulis (Contents: write)', 'Buat ulang token fine-grained dengan izin Contents: Read and write pada repo ini.');
    check(r.json?.private === true, 'Repo privat', 'JANGAN simpan data akun/API key di repo publik. Ubah repo menjadi privat.');
    const l = await get(`${api}/repos/${repo}/contents/${dir}`);
    check(l.status === 200 || l.status === 404, `Folder ${dir || '.'} bisa dibaca (HTTP ${l.status})`, 'Folder dibuat otomatis saat backend pertama kali jalan.');
  }
}

console.log('\n--- Langkah bila gagal ---');
console.log(`1. Buat repo privat: https://github.com/new (nama: ${repo})`);
console.log('2. Buat fine-grained token: https://github.com/settings/tokens?type=beta');
console.log(`   Repository access: hanya ${repo} | Permissions: Contents = Read and write`);
console.log('3. Isi GITHUB_DB_TOKEN dan GITHUB_DB_REPO di .env / Vercel, lalu restart backend.');
console.log('\n' + (bad ? `${bad} masalah ditemukan.` : 'Database GitHub siap dipakai.'));
process.exitCode = bad ? 1 : 0;
