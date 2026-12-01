# Seika One

Platform REST API dengan manajemen API key: login, dashboard pemakaian, request log, leaderboard, feedback, dan dokumentasi.
Frontend React + TypeScript + Vite; backend Node.js + Express + Zod (TypeScript). Tampilan krem + hitam dengan menu drawer kiri (tombol hamburger kanan atas).

## Status jujur
- **Sudah ada dan ditulis lengkap:** register/login, API key (buat/cabut, hash), autentikasi `X-API-Key`, limit harian per paket, dashboard (stat, grafik 24 jam, quick action), request log per akun, leaderboard, profile, feedback, Buy Plan, Code Snippet (12 bahasa), Docs, Changelog, Stats, Status, Privacy/Terms.
- **Teruji:** `npm test` (node:test, tanpa jaringan) mencakup akun, API key, limit/kuota, OAuth, GitHub store, payment, dan endpoint scraper. Backend dan frontend dicek dengan `npm run typecheck` dan `npm run build`.
- **Belum ada:** verifikasi email, reset password. Pembayaran otomatis butuh `PAY_API_KEY`; tanpa itu paket diaktifkan admin.
- **Paket & harga:** semua di `shared/catalog.json` (`plans`, `planCompare`, `planFaq`, `addons`). Free 200 req/hari + 60 req/menit, Premium 600/hari (Rp59.900/bulan, dari halaman referensi), Enterprise 3.000/hari. Harga yang belum ada (Premium harian/mingguan/custom, Enterprise, Addons) tampil "Hubungi admin" sampai diisi di `plans[].prices`.
- **Yang benar-benar dipaksa server:** limit harian (reset 00:00 WIB), limit per menit (Free), mode maintenance, dan Owner tanpa batas. Baris fitur seperti Netflix, IP Whitelist, dan jeda 30s-1m Premium baru tampilan; belum ada endpoint/logikanya.
- Privacy/Terms adalah templat, belum ditinjau secara hukum.

## Menjalankan
```bash
npm install
cp .env.example .env     # isi ADMIN_EMAILS, BUY_CONTACT_URL, dll.
npm run dev              # backend :4000 + frontend :5173
```
Buka http://localhost:5173, daftar akun, lalu buat API key di Dashboard.

```bash
curl -G http://localhost:4000/api/tiktok/downloader \
  -H 'X-API-Key: sk_...' \
  --data-urlencode 'url=https://www.tiktok.com/@user/video/1234567890'
```

## Tambah endpoint (paling gampang)
Cukup **tempel kode**. Tidak perlu edit file, tidak perlu restart.

1. Login sebagai Owner (Google, email ada di `ADMIN_EMAILS`) -> menu **Custom Endpoints** -> **Add Endpoint**.
2. Isi **Kategori**, **Method**, dan **Path** (hasilnya `/api/<path>`, mis. `v2/tiktok/downloader`). Mode sudah **Kode JavaScript**. Segment pertama tidak boleh memakai path bawaan seperti `auth`, `me`, atau `admin`. Endpoint lama `/api/custom/<path>` tetap bisa dipanggil.
3. Tempel kode kamu, atau klik salah satu tombol contoh. Klik **Jalankan tes**: hasilnya langsung tampil, dan parameter yang dipakai kode (`params.nama`) otomatis muncul sebagai kolom isian.
4. Klik **Buat Endpoint**. Selesai: endpoint langsung aktif dan kodenya otomatis tersimpan sebagai file di folder scrape: `backend/src/scrape/custom/get_<path>.js` (file kode buatan Owner, tetap `.js`).

Panggil seperti endpoint lain (tombol **salin cURL** ada di tabel):
```bash
curl -G https://seikaone.my.id/api/github \
  -H 'X-API-Key: sk_...' --data-urlencode 'username=torvalds'
```

### Aturan kode
Tulis **isi fungsinya saja**, akhiri dengan `return`.

| Variabel | Isi |
| --- | --- |
| `params` | gabungan query (GET) dan body (POST), paling praktis dipakai |
| `query`, `body` | query string dan body JSON mentah |
| `fetch` | ambil data dari URL lain (hanya `http`/`https`, otomatis berhenti bila upstream menggantung) |
| `log(...)` | catatan yang tampil di panel tes |

- `return { a: 1 }` menjadi respons `{ "success": true, "a": 1 }`. Array, teks, atau angka dibungkus jadi `{ "success": true, "data": ... }`.
- `throw new Error('pesan')` menjadi respons error 500 `CODE_ERROR` berisi pesan itu.
- **Parameter dibaca otomatis dari kode**: `params.nama`, `params['nama']`, dan `const { a, b = 1 } = params`. Yang punya `??`, `||`, atau nilai default dianggap opsional, sisanya **wajib** (kosong = error 400). Bisa diubah manual di bagian PARAMETER.
- Batas: 15 detik per request (`CODE_TIMEOUT_MS`), kode maks. 50.000 karakter, 4 kode berjalan bersamaan, hasil maks. 1 juta karakter.
- Tidak tersedia: `process`, `require`, `import`, akses file, `eval`, `new Function`.
- Boleh juga menulis fungsi lengkap `async function handler({ params, query, body, fetch, log }) { ... }`; kode seperti itu dipakai apa adanya.

Contoh POST (kirim JSON `{"a":2,"b":3}`):
```js
return { total: Number(params.a) + Number(params.b) };
```

### Edit, nonaktifkan, hapus
- Tombol pensil membuka kode lagi di form. Simpan = file ditimpa dan langsung berlaku.
- File di `scrape/custom/` juga boleh diedit langsung dengan editor: perubahan berlaku di request berikutnya, tanpa restart.
- Ganti path/method memindahkan filenya. Hapus endpoint = file ikut terhapus. **Nonaktifkan** menahan endpoint tanpa menghapus kode.

### Lokasi file
- Lokal: `backend/src/scrape/custom/`. Isinya **tidak ikut git** (bisa memuat rahasia); salin ke repo sendiri bila mau diversi.
- Docker: `/data/scrape/` di volume `seikaone-data`, jadi aman saat rebuild dan ikut backup. Ganti lokasi dengan `SCRAPE_CUSTOM_DIR`.

### Keamanan (penting)
Kode berjalan di server dan hanya Owner yang bisa membuatnya. Kode dijalankan di thread terpisah dengan timeout, batas memori, tanpa `process`/`require`, dan env kosong, supaya salah ketik seperti `while (true) {}` tidak membekukan server. **Itu pagar pengaman dari kecelakaan, bukan sandbox anti kode jahat**: kode yang sengaja dibuat licik tetap bisa keluar dari batas itu. Jadi jangan menempel kode dari orang lain tanpa membacanya, dan jaga akun Owner (Google 2-langkah). Hindari menaruh kunci rahasia di kode bila tidak perlu.

### Masalah umum
| Pesan | Arti dan solusi |
| --- | --- |
| `Kode belum valid (baris N)` | salah sintaks di baris N kode kamu (baris dihitung dari kode yang kamu tempel) |
| `CODE_ERROR ... is not defined` | memakai variabel yang tidak ada (mis. `process`, `require`); pakai variabel di tabel atas |
| `CODE_TIMEOUT` | kode lebih dari 15 detik; percepat, atau naikkan `CODE_TIMEOUT_MS` |
| `BUSY` (503) | sudah ada 4 kode berjalan; coba lagi sebentar |
| `DUPLICATE` (409) | method + path itu sudah dipakai endpoint lain |
| `NOT_FOUND` | path salah atau endpoint sedang nonaktif |
| `Parameter "x" wajib diisi.` | request tidak menyertakan `x`; hilangkan centang "wajib" bila memang opsional |

### Cara lain menambah endpoint
- **Tanpa kode**: di form pilih mode *Teruskan ke URL* (tempel URL, `{{param}}` diganti nilai request) atau *Respons otomatis* (JSON tetap).
- **Modul permanen di kode sumber** (fitur besar, punya sub-limit paket): buat modul di `backend/src/scrape/`, daftarkan di `scrape/endpoints.ts`, dan sambungkan handler di `routes/api.ts`.

## Mengaktifkan paket Premium (admin)
Daftar dengan email yang ada di `ADMIN_EMAILS`, login, lalu panggil `PUT /api/admin/users/plan` dengan header `Authorization: Bearer <token>` dan body `{"email":"user@contoh.com","plan":"premium"}`. Token ada di respons `/api/auth/login`.

## Endpoint
**Endpoint = hanya modul di `backend/src/scrape/`** (daftar di `scrape/endpoints.ts`) ditambah file kode buatan Owner di `backend/src/scrape/custom/` (lihat "Tambah endpoint" di atas): AIO yt-dlp (`GET /api/aio/downloader`, berada paling atas di kategori Downloader) dan downloader per-platform (`GET /api/tiktok/downloader`, dan lainnya). Akun, API key, dashboard, dan aksi tombol di UI adalah fungsi biasa, bukan endpoint. Domain produksi hanya `https://seikaone.my.id` (frontend + API di `/api`).

Publik: `/api/health`, `/docs`, `/stats`, `/openapi.json`, `/changelog`, `/plans`, `/leaderboard`.
Akun (Bearer token): `/auth/register`, `/auth/login`, `/auth/me`, `/me`, `PUT|DELETE /me/avatar` (foto profil), `/me/password`, `/me/dashboard`, `/me/logs`, `/keys`, `/feedback`, `POST /me/apikey/rotate`, dan khusus Owner `PUT /me/apikey/custom` (API key bebas isi).
API key (`X-API-Key`): `GET /api/me` (info kuota) dan endpoint scraper di bawah. Semua route tidak memakai prefix versi `/v1`.

## Data & keamanan
- Dengan `GITHUB_DB_TOKEN` diisi, database disimpan di repo GitHub privat (lihat bagian "Database GitHub"). Tanpa itu: `DATA_DIR/db.json` (default `backend/data/`, diabaikan git) berisi akun, hash password (scrypt), hash API key (SHA-256), log, feedback. Backup berkala.
- Token sesi disimpan di `localStorage` (rentan bila ada XSS; frontend tidak memakai HTML mentah).
- Log tidak menyimpan body, header, query, atau IP.
- Wajib HTTPS di produksi dan set `CORS_ORIGINS`.

## Build, test, Docker
```bash
npm run build && npm run start
npm test && npm run typecheck   # test memakai penyimpanan in-memory (preload backend/test-setup.mjs), db.json asli tidak tersentuh
docker compose up --build   # UI di :8080, data di volume sakuraapis-data (nama teknis dipertahankan agar data lama tidak hilang) (belum diuji)
```

Struktur singkat ada di atas, konfigurasi ada di `.env.example`.

## Deploy Vercel
Import repo ini di https://vercel.com/new. **Root Directory harus `./` (folder utama repository), bukan `frontend/` atau `backend/`**, karena ini monorepo npm workspaces. Gunakan Framework `Vite`, Install Command `npm ci --include=dev`, Build Command `npm run build`, dan Output Directory `frontend/dist`. Build root menjalankan TypeScript backend ke `backend/dist`, lalu Vite ke `frontend/dist`. `api/index.mjs` menjadi satu entry point serverless untuk `/api/*`; `vercel.json` mengarahkan request API ke sana dan semua rute non-API ke `index.html` untuk SPA. File katalog `shared/catalog.json` disertakan ke Function.

Set environment variables di Vercel (Dashboard -> Project -> Settings -> Environment Variables). Isi dengan domain yang dipakai:

- `PUBLIC_API_URL=https://<domain-anda>`
- `FRONTEND_URL=https://<domain-anda>`
- `CORS_ORIGINS=https://<domain-anda>`
- `SESSION_SECRET=<string-acak-minimal-32-karakter>` — wajib agar token tidak mati saat Vercel memindahkan instance.
- `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI=https://<domain-anda>/api/auth/google/callback`
- `FREE_DAILY_LIMIT=200`, `DAY_RESET_OFFSET_MINUTES=420` (reset 00:00 WIB)
- `GITHUB_DB_TOKEN`, `GITHUB_DB_REPO` (lihat bagian Database GitHub)
- Variabel backend lain dari `.env.example` yang dipakai (misalnya `PAY_API_KEY`, `BUY_CONTACT_URL`).

Jangan mengisi `DATA_DIR` atau `SCRAPE_CUSTOM_DIR` di Vercel (otomatis `/tmp`, hilang saat instance berhenti). Agar akun, API key, sesi login, dan custom endpoint awet, isi `GITHUB_DB_TOKEN` (lihat bagian berikut).

Cek setelah deploy: `GET https://<domain-anda>/api/health` harus balas 200. Rollback: pilih deployment sebelumnya di dashboard Vercel, lalu Promote to Production.

Alternatif CLI:

```bash
npx vercel@latest
npx vercel@latest env pull
npx vercel@latest --prod
```


## Login Google (lokal)

1. Google Cloud Console → OAuth client (tipe Web): tambahkan **Authorized redirect URI** `http://localhost:5173/api/auth/google/callback` dan **JavaScript origin** `http://localhost:5173`.
2. `cp .env.example .env` lalu isi `GOOGLE_CLIENT_ID` dan `GOOGLE_CLIENT_SECRET` (tanpa tanda kutip). `PUBLIC_API_URL=http://localhost:5173` sudah default; `GOOGLE_REDIRECT_URI` boleh dikosongkan (default `http://localhost:5173/api/auth/google/callback`).
3. Jalankan `npm run dev` (backend :4000 + Vite :5173), buka `http://localhost:5173/login`.
4. Bila tombol Google mati: `npm run check:oauth` menunjukkan bagian mana yang putus. Setelah mengubah `.env`, restart backend.
5. Produksi: isi `PUBLIC_API_URL`, `FRONTEND_URL`, `CORS_ORIGINS`, `SESSION_SECRET`, dan redirect URI `https://<domain-anda>/api/auth/google/callback` (lihat bagian Deploy Vercel / `docker-compose.prod.yml`). Di Vercel isi `PUBLIC_API_URL` eksplisit; `VERCEL_URL` berubah tiap deploy.


## Owner
Akun dengan email di `ADMIN_EMAILS` yang login lewat Google adalah **Owner**: centang biru di profil, menu, dan leaderboard; request unlimited permanen (tanpa limit harian, per menit, maupun limit per-IP saat memakai API key Owner); dan boleh memakai **API key custom** (Profile -> API Key Management, 4-100 karakter, misalnya `Seikaone`, bisa diganti kapan saja, key lama otomatis dicabut). Owner juga bisa memilih member dan membuatkan API key custom yang langsung aktif. Karena key Owner bebas kuota, pakai isi yang sulit ditebak.

Menu **OWNER** di drawer hanya muncul untuk Owner:

- **Maintenance**: aktifkan mode perawatan. Saat aktif, endpoint scraper membalas `503 MAINTENANCE` untuk user biasa; Owner tetap bisa menguji. Pesan maintenance tampil sebagai banner di frontend.
- **Information**: tulis pengumuman (judul + isi). Halaman `/information` bisa dibaca semua orang; hanya Owner yang melihat form edit.

## Foto profil
Profile -> tombol "Tambah foto profil": kamera (`capture`) atau foto/album. Foto dipotong persegi 256x256 dan dikompres JPEG di browser, lalu disimpan sebagai data URL di `db.json` (maks 150 KB, hanya JPEG/PNG/WebP, SVG ditolak). Foto unggahan tidak ditimpa foto Google; "Hapus foto" memulihkan foto Google.


## Logo & pratinjau tautan
Aset di `frontend/public/`: `og.png` (1200x630, dipakai WhatsApp/Facebook/X/LinkedIn), `icon-192.png`, `icon-512.png`, `apple-touch-icon.png`, `favicon.svg`, `favicon.png`, dan `manifest.webmanifest`. Meta OG/Twitter ada di `frontend/index.html`; `usePageMeta` memperbarui judul/deskripsi per halaman. Bila domain berubah, ganti URL absolut di `index.html`.

## Database GitHub (repo privat)

Akun, API key, log, paket, order, custom endpoint (termasuk kodenya) disimpan sebagai file JSON di repo privat, satu file per koleksi (`data/users.json`, `data/keys.json`, dst). Ini yang mencegah error "Silakan login terlebih dahulu", logout sendiri saat reload, dan API key hilang di Vercel.

1. Buat fine-grained token di GitHub (Settings -> Developer settings -> Fine-grained tokens): repository hanya `seikaexe/seikaone-database`, izin **Contents: Read and write**.
2. Isi env backend/Vercel:
   - `GITHUB_DB_TOKEN=<token>` (wajib; ini yang mengaktifkan mode GitHub)
   - `GITHUB_DB_REPO=seikaexe/seikaone-database` (default sudah ini)
   - opsional: `GITHUB_DB_BRANCH` (default branch repo), `GITHUB_DB_DIR` (default `data`), `DB_SYNC_TTL_MS` (4000), `DB_SOFT_FLUSH_MS` (20000)
3. Repo boleh kosong. File dibuat otomatis saat pertama jalan. Jangan mengedit file `data/*.json` dengan tangan saat server berjalan.
4. Cek koneksi sebelum deploy: `npm run check:db` (memeriksa token, repo privat, izin tulis, dan folder data).

Cara kerjanya: sebelum tiap request data dicocokkan dengan GitHub (cek ETag, murah); perubahan penting (daftar, API key, paket, endpoint) ditulis ke GitHub sebelum respons dikirim, dan klien menerima 503 `STORAGE_UNAVAILABLE` bila gagal menyimpan. Counter pemakaian dan log hanya ditulis tiap `DB_SOFT_FLUSH_MS`, jadi kuota bisa meleset sedikit bila server mati mendadak. Dua instance yang menulis bersamaan digabung per record/field, bukan saling menimpa. Batas GitHub: sekitar 5.000 request API/jam (304 tidak dihitung) dan penulisan konten 500/jam; pemakaian normal jauh di bawahnya.

## Email (OTP pendaftaran dan notifikasi feedback)

Email dikirim langsung oleh backend lewat **SMTP** (nodemailer), tanpa API pihak ketiga. Isi variabel berikut di environment backend lalu redeploy:

- `SMTP_HOST`, `SMTP_PORT` (default 465), `SMTP_SECURE` (kosong = otomatis), `SMTP_USER`, `SMTP_PASS`: kredensial SMTP dari penyedia email domain kamu (hosting cPanel, Zoho Mail, atau Gmail dengan App Password)
- `SMTP_FROM`: alamat pengirim yang tampil di inbox, default `Seika One <noreply@seikaone.my.id>`
- `FEEDBACK_EMAIL`: tujuan notifikasi feedback baru (opsional), kosong = email Owner pertama di `ADMIN_EMAILS`

Kode OTP pendaftaran memakai template email hitam-emas. Feedback selalu tersimpan dan tampil di **Dashboard Admin > Feedback** (bisa dihapus dari sana); email notifikasi hanya tambahan. Tanpa SMTP di mode development, kode OTP dicetak ke log server.

## Endpoint Downloader

Kategori **Downloader** menampilkan endpoint universal **AIO berbasis `yt-dlp` di urutan paling atas**: `GET /api/aio/downloader?url=<URL>`. Setelah itu tampil endpoint downloader khusus platform seperti TikTok, Instagram, dan lainnya. AIO mendeteksi extractor/platform secara otomatis dan mengembalikan metadata serta pilihan format media. Endpoint ini hanya mengambil metadata/URL format; file media tidak disimpan di server. Gunakan hanya untuk konten yang boleh kamu akses dan unduh.

Kategori **Downloader** tetap menyediakan endpoint khusus platform melalui provider Omdown: TikTok, Instagram, Facebook, SnackVideo, PineDrama, Kuaishou, RedNote, YouTube, Threads, CapCut, Spotify, Twitter/X, MangaDex, dan Douyin.

Semua endpoint memakai method `GET`, parameter `url`, dan autentikasi header `X-API-Key`. Prefix `/v1` sudah dihapus dari seluruh route API.

### Instalasi yt-dlp

AIO membutuhkan executable `yt-dlp` terpasang **di mesin/container yang menjalankan backend**. Instalasi di laptop pengguna API atau di mesin lain tidak akan membuatnya tersedia di server.

#### Debian / Ubuntu VPS (Linux x86_64)
Jalankan melalui SSH:
```bash
sudo apt-get update
sudo apt-get install -y curl
sudo curl -L https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp_linux -o /usr/local/bin/yt-dlp
sudo chmod a+rx /usr/local/bin/yt-dlp
yt-dlp --version
```
Jika perintah terakhir menampilkan nomor versi, instalasi berhasil. Untuk arsitektur selain x86_64, pilih binary yang sesuai dari halaman rilis resmi yt-dlp.

#### Atur lokasi binary (bila diperlukan)
Jika `yt-dlp` tidak berada di PATH, tambahkan ke environment backend:
```env
YTDLP_PATH=/usr/local/bin/yt-dlp
```
Setelah mengubah environment variable, restart backend. Jika `yt-dlp` sudah bisa dipanggil dari PATH, `YTDLP_PATH` boleh dikosongkan.

#### Docker
Pasang binary di dalam image/container backend. Tambahkan langkah berikut pada Dockerfile berbasis Debian/Ubuntu:
```dockerfile
RUN apt-get update && apt-get install -y --no-install-recommends curl \
    && curl -L https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp_linux -o /usr/local/bin/yt-dlp \
    && chmod a+rx /usr/local/bin/yt-dlp \
    && rm -rf /var/lib/apt/lists/*
```

#### Catatan Vercel
Build Vercel standar tidak otomatis menyediakan executable `yt-dlp`. Jika backend berjalan sebagai Vercel Function, binary Linux yang cocok harus ikut dibundel dan bisa dieksekusi di runtime function. Memasang yt-dlp di VPS terpisah tidak membuat binary itu tersedia di Vercel. Opsi paling sederhana adalah menjalankan backend AIO pada VPS/container yang sudah memasang yt-dlp dan mengarahkan request AIO ke backend tersebut.

Dokumentasi instalasi resmi: https://github.com/yt-dlp/yt-dlp#installation
Base URL API: `https://api.seikaone.my.id`

Contoh: `curl -G https://api.seikaone.my.id/api/aio/downloader -H 'X-API-Key: sk_...' --data-urlencode 'url=https://youtu.be/VIDEO_ID'`.
