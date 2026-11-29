// Diagnosa login Google: cetak konfigurasi efektif (secret disamarkan) dan uji jalur browser -> backend.
// Jalankan: npm run check:oauth   (backend & frontend sebaiknya sedang menyala)
const { env } = await import('../backend/src/config/env.ts');
const mask = (v, n = 6) => (v ? `${v.slice(0, n)}… (${v.length} karakter)` : '(KOSONG)');
const ok = (b) => (b ? 'OK   ' : 'GAGAL');
let bad = 0;
const check = (cond, label, hint) => { if (!cond) bad++; console.log(`${ok(cond)} ${label}${cond || !hint ? '' : `\n       -> ${hint}`}`); };

console.log('--- Konfigurasi efektif ---');
console.log('NODE_ENV        :', env.nodeEnv);
console.log('GOOGLE_CLIENT_ID:', mask(env.google.clientId, 12));
console.log('CLIENT_SECRET   :', mask(env.google.clientSecret, 6));
console.log('Redirect URI    :', env.google.redirectUri);
console.log('PUBLIC_API_URL  :', env.publicApiUrl);
console.log('FRONTEND_URL    :', env.frontendUrl);
console.log('CORS_ORIGINS    :', env.corsOrigins.join(', '));
console.log('\n--- Pemeriksaan ---');
check(env.google.clientId.endsWith('.apps.googleusercontent.com'), 'Client ID berformat Google', 'salin ulang Client ID dari Google Console');
check(Boolean(env.google.clientSecret), 'Client secret terisi', 'isi GOOGLE_CLIENT_SECRET di .env');
check(Boolean(env.sessionSecret) || env.nodeEnv !== 'production', 'SESSION_SECRET terisi (produksi/serverless)', 'isi SESSION_SECRET acak min. 32 karakter');
let cb, api;
try { cb = new URL(env.google.redirectUri); api = new URL(env.publicApiUrl); } catch { check(false, 'URL valid', 'periksa GOOGLE_REDIRECT_URI / PUBLIC_API_URL'); }
if (cb && api) {
  check(cb.host === api.host, 'Host redirect URI = host PUBLIC_API_URL (cookie state per-host)', `samakan: ${cb.host} vs ${api.host}`);
  check(cb.pathname === '/api/auth/google/callback', 'Path redirect URI = /api/auth/google/callback');
  check(env.corsOrigins.includes(env.frontendUrl), 'FRONTEND_URL termasuk CORS_ORIGINS');
}

console.log('\n--- Uji koneksi (jalur yang dipakai browser) ---');
async function probe(label, url) {
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(4000) });
    const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch {}
    check(r.ok && j && typeof j.google === 'boolean', `${label} ${url} -> HTTP ${r.status}${j ? ` google=${j.google}` : ' (bukan JSON)'}`,
      j ? 'backend aktif tapi Google nonaktif: cek client id/secret & restart backend' : 'respons bukan JSON: proxy salah arah?');
  } catch (e) { check(false, `${label} ${url} -> ${e.cause?.code ?? e.message}`, label === 'Backend langsung ' ? 'backend belum jalan: npm run dev' : 'dev server frontend belum jalan / proxy tidak mengarah ke backend'); }
}
await probe('Backend langsung ', `http://127.0.0.1:${env.port}/api/auth/config`);
await probe('Via frontend/proxy', `${env.frontendUrl}/api/auth/config`);

console.log('\n--- Isi di Google Cloud Console (OAuth client tipe Web) ---');
if (cb) {
  console.log('Authorized JavaScript origins :', cb.origin);
  console.log('Authorized redirect URIs      :', env.google.redirectUri, '(harus persis sama)');
}
console.log(bad ? `\n${bad} masalah ditemukan.` : '\nSemua pemeriksaan lolos.');
process.exitCode = bad ? 1 : 0;
