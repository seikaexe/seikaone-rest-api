# Security Audit — api.seikaone.my.id

Tanggal: 2026-12-01
Cakupan: uji langsung (unauth) pada `https://api.seikaone.my.id` + review source `/storage/emulated/0/Claude`.
Uji bersifat non-destruktif: tidak ada brute force, tidak ada perubahan data, tidak ada serangan DoS.

---

## 1. KRITIS — API key Owner yang bisa ditebak aktif di produksi

**Bukti (uji langsung):**

```
$ curl -H 'X-API-Key: seikaone' https://api.seikaone.my.id/api/me
{"plan":"owner","unlimited":true,"dailyLimit":null,"usedToday":2,...}
```

Header respons juga mengembalikan `X-RateLimit-Limit: unlimited`.

Isi key adalah nama situs sendiri (`seikaone`), 8 karakter. Key ini:

- memberi kuota **tanpa batas** (plan `owner`),
- **melewati rate limit per-IP** karena `hasOwnerKey()` dipakai sebagai `skip` di limiter global (`backend/src/app.ts`),
- `usedToday: 2` menunjukkan key ini dipakai aktif.

**Dampak:** siapa pun yang menebak nama situs mendapat akses gratis tanpa batas ke semua endpoint scraper. Karena limiter global dilewati, satu penyerang bisa membanjiri fungsi serverless dan provider upstream tanpa batas.

**Perbaikan (segera):**

1. Ganti key sekarang: Dashboard → Profile → Generate ulang, atau `PUT /api/me/apikey/custom` dengan key acak.
2. Naikkan batas minimum key custom dari 4 ke 24+ karakter dan tolak pola umum (`seikaone`, `admin`, `owner`, `test`). Lihat `backend/src/services/keys.ts` (`CUSTOM_KEY_RE`, `MIN_KEY_LEN`).
3. Jangan lewati rate limit per-IP untuk key Owner. Batasi tetap (mis. 1000/menit) agar kebocoran key tidak menjadi DoS.
4. Key yang bocor harus dianggap kompromi: cek `request log` untuk pemakaian asing.

---

## 2. TINGGI — Sandbox endpoint kode bisa di-escape menjadi eksekusi Node penuh

`backend/src/services/customCodeWorker.ts` menjalankan kode Owner di `vm.createContext` dengan `codeGeneration.strings: false`, tetapi objek host (`Buffer`, `fetch`, `setTimeout`, `URL`) tetap berasal dari realm Node. Konstruktor objek host membocorkan `Function` host, dan `process.getBuiltinModule` membuka seluruh modul inti.

**Bukti (reproduksi lokal, setup identik, Node 26.13.1):**

```
Buffer.constructor('return process.getBuiltinModule')()
  .call(null,'fs').readFileSync('/etc/hostname','utf8')   => "debuerreotype"
  .call(null,'child_process').execSync('id')              => "uid=0(root) ..."
```

**Dampak:** kode endpoint (dan kode yang tersimpan di `db.codeFiles` repo database) bisa membaca seluruh environment: `GITHUB_DB_TOKEN`, `SESSION_SECRET`, `SMTP_PASS`, `PAY_API_KEY`, lalu memalsukan sesi Owner atau menulis ke repo database. Artinya satu sesi Owner yang dibajak = pengambilalihan penuh, bukan sekadar akses endpoint.

Catatan: `env: {}` pada Worker membuat `process.env` kosong, tetapi `getBuiltinModule` tetap membuka `fs` dan `child_process`. `vm` bukan batas keamanan.

**Perbaikan:**

- Jalankan kode di proses terpisah dengan izin OS terbatas (`node --permission --allow-fs-read=...`), atau `isolated-vm` / microVM.
- Jangan teruskan objek host ke context. Berikan hanya API berbasis JSON (`fetch` dibungkus lewat bridge `postMessage`, bukan fungsi host langsung).
- Minimal: hapus `Buffer` dari sandbox, dan paksa worker memakai `--permission` tanpa akses fs/child_process.
- Kalau mode kode tidak dipakai, matikan (route-nya masih aktif: `POST /api/admin/custom-endpoints`).

---

## 3. SEDANG — Source code publik di GitHub

`https://api.github.com/repos/seikaexe/seikaone-rest-api` → **HTTP 200** (repo publik, 182 file).

Sudah diperiksa: tidak ada `.env`, `db.json`, token, atau file kode custom di history. Jadi tidak ada rahasia yang bocor. Namun source publik memudahkan penyerang memetakan endpoint admin, format token, dan perilaku rate limit — termasuk menemukan bahwa key Owner hanya perlu 4 karakter.

**Perbaikan:** jadikan repo private bila tidak sengaja dipublikasikan, atau pastikan tidak ada detail internal yang membantu (default `ADMIN_EMAILS`, dsb.).

---

## 4. SEDANG — Endpoint OTP bisa dipakai untuk spam email

`POST /api/auth/register/otp` mengirim email ke alamat mana pun tanpa captcha. Batas: `authLimiter` 10/menit per IP + cooldown 60 detik per email. Dengan banyak IP, penyerang bisa mengirim email massal dari domain Anda (reputasi SMTP turun, domain bisa masuk blacklist).

**Perbaikan:** tambahkan captcha/Turnstile, batas per-IP harian, dan verifikasi domain penerima bila memungkinkan.

---

## 5. SEDANG — Sesi tidak bisa dicabut dan bertahan 30 hari

- Token sesi ditandatangani HMAC, tanpa penyimpanan server, TTL 30 hari (`backend/src/services/auth.ts`).
- Ganti password tidak membatalkan token lama.
- Frontend menyimpan token di `localStorage` (`frontend/src/services/api.ts`), sehingga XSS apa pun = pencurian sesi 30 hari.

Tidak ditemukan sink XSS (`dangerouslySetInnerHTML`/`innerHTML`/`eval` tidak ada), jadi risikonya saat ini rendah, tetapi tidak ada jaring pengaman.

**Perbaikan:** simpan `tokenVersion` per user dan masukkan ke payload token; naikkan versi saat ganti password/logout semua perangkat. Pertimbangkan cookie `HttpOnly` untuk sesi web.

---

## 6. SEDANG — Dependensi rentan

`npm audit` (lockfile yang di-commit):

| Paket | Severity | Catatan |
|---|---|---|
| `zod` < 4.6.6 | high | memory exhaustion saat validasi koleksi besar. Tidak terpicu di endpoint saat ini (body 300kb, skema objek kecil), tapi naikkan. |
| `vite` | high | hanya build/dev server, tidak terekspos di produksi. |
| `react-router` / `react-router-dom` | moderate | open redirect via backslash. Perlu dicek apakah ada `navigate()`/`<Link>` dengan input pengguna. |

Perbaikan butuh upgrade mayor (`npm audit fix --force`), jadi lakukan bertahap dengan uji regresi.

---

## 7. RENDAH

1. **Enumerasi email admin.** `POST /api/auth/login` membalas `ADMIN_GOOGLE_ONLY` (403) untuk email admin vs `INVALID_CREDENTIALS` (401) untuk email lain. Email admin juga terlihat dari `ADMIN_EMAILS` default. Samakan pesan error.
2. **`GET /api/stats` publik** membocorkan aktivitas internal: `registeredUsers`, `activeKeys`, dan 25 request terakhir berisi route + status + latensi (termasuk `/api/me/dashboard` milik user yang login). Pindahkan detail `recent` ke admin.
3. **`Cache-Control: public, max-age=0, must-revalidate`** pada respons terautentikasi (mis. `/api/keys`). Saat ini Vercel membalas `x-vercel-cache: BYPASS` sehingga tidak bocor, tapi set `private, no-store` untuk route berisi data akun.
4. **Header `Permissions-Policy` tidak ada.** Tambahkan lewat `helmet`.
5. **`https://seikaone.my.id` dan `www` membalas 404.** Frontend yang berjalan ada di `api.seikaone.my.id`. Rapikan domain agar tidak membingungkan dan agar `CORS_ORIGINS`/`PUBLIC_API_URL` konsisten.
6. **Key custom Owner minimal 4 karakter** dan `findActiveByRaw` menerima panjang 4. Selain temuan #1, ini memperbesar ruang brute force.
7. **`api.all('/*')` memasang `requireApiKey` untuk semua path tak dikenal.** Bukan celah, tapi membuat 404 butuh key dan menyulitkan monitoring bot.

---

## 8. Yang sudah baik (terverifikasi)

- Header keamanan lengkap dari `helmet`: CSP, HSTS, `X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy`, COOP/CORP. `x-powered-by` dimatikan.
- CORS memakai allowlist; `Origin` asing tidak mendapat `Access-Control-Allow-Origin`. Tidak ada wildcard + credentials.
- Password di-hash `scrypt` (salt 16 byte, 64 byte hash) dan verifikasi `timingSafeEqual`; hash tiruan dipakai agar waktu respons tidak membocorkan keberadaan email.
- OAuth Google: authorization code + PKCE (S256) + `state` + `nonce`, verifikasi RS256 terhadap JWKS, cek `aud`/`iss`/`exp`/`email_verified`, cookie `HttpOnly; SameSite=Lax; Secure`.
- Token OTP ditandatangani HMAC dan terikat email + expiry; kode tidak disimpan; batas 5 percobaan.
- API key disimpan sebagai SHA-256; key custom dienkripsi AES-256-GCM.
- Validasi input Zod `.strict()` di semua body (mass assignment ditolak), batas body 300kb, body bukan JSON ditolak rapi.
- Tidak ada SQL/NoSQL (data di JSON/GitHub), tidak ada `eval`, tidak ada `innerHTML`; avatar dibatasi regex `data:image/(jpeg|png|webp)` sehingga tidak bisa SVG/HTML.
- Path traversal ditolak: `normalizeEndpointPath` + `FILE_RE` membatasi nama file; `%2e%2e` → 400.
- SSRF di endpoint scraper bawaan dijaga allowlist host per platform; tidak ada `process`/`require`/`fs` yang diekspos ke kode endpoint (selain celah #2).
- Rate limit global 120/menit + auth 10/menit, header `draft-7`, kuota harian dan per menit ditegakkan sebelum slot diambil.
- Repo database (`seikaexe/seikaone-database`) tidak publik (404). Tidak ada rahasia di git history.

---

## 9. Uji langsung yang dijalankan

| Uji | Hasil |
|---|---|
| Header keamanan / TLS | Lolos. Sertifikat Let's Encrypt valid. |
| CORS origin asing + preflight | Ditolak (tanpa `ACAO`). |
| Endpoint admin tanpa sesi | 401. |
| API key salah / kosong | 401. |
| Path traversal (`..`, `%2e%2e`) | Ditolak (400/401). |
| Body JSON rusak / 400KB | 400 / 413, tanpa stack trace. |
| Prototype pollution (`__proto__`) | Ditolak Zod. |
| Rate limit: XFF & CF-Connecting-IP spoof | Tidak mem-bypass (counter tetap jalan). |
| Rate limit auth | 429 setelah 10 percobaan. |
| Webhook pembayaran tanpa token | 401. |
| Google OAuth start | Redirect valid, cookie `HttpOnly; Secure; SameSite=Lax`, `return` ke origin asing diabaikan. |
| `/.env`, `/.git/config`, `/data/db.json` | Hanya fallback `index.html` (tidak bocor). |
| `npm audit` | 5 temuan (2 high, 3 moderate). |
| Sandbox escape (repro lokal) | **Berhasil** (lihat #2). |
| Key Owner `seikaone` | **Diterima, unlimited** (lihat #1). |

Belum diuji (butuh sesi member/owner): IDOR antar akun, eskalasi role, kuota race condition, endpoint kode live.

---

## 10. Prioritas perbaikan

1. Rotasi key `seikaone` dan batasi key Owner (hari ini).
2. Tutup escape sandbox endpoint kode, atau matikan fitur itu.
3. Tambah `tokenVersion` + captcha OTP + `Cache-Control: private, no-store`.
4. Upgrade `zod`, `vite`, `react-router`.
5. Kecilkan `GET /api/stats`, samakan pesan error login, tambah `Permissions-Policy`.
