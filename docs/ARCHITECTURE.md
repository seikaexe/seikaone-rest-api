# Arsitektur SakuraApis

- `shared/catalog.json` — docs, FAQ, changelog, dan paket (`plans`: limit harian/menit, sub-limit Alight, batas key, harga per periode; plus `planCompare`, `planFaq`, `addons`).
- `backend/` — Express.
  - `services/store.js`: penyimpanan satu file JSON (`DATA_DIR/db.json`: users, keys, logs, feedback). Cukup untuk satu instance; ganti modul ini untuk pindah ke database.
  - `services/auth.js`: hash password (scrypt) dan token sesi bertanda tangan HMAC (30 hari).
  - `services/keys.js`: API key `sk_sakura_...`; hanya hash SHA-256 yang disimpan, key utuh tampil sekali.
  - `services/usage.js`: hitungan harian/jam per akun (dipangkas otomatis) + log request (maks. 5000 entri).
  - `middleware/auth.js`: `requireSession` (dashboard), `requireAdmin`, `requireApiKey` (limit harian per akun, header `X-RateLimit-*`).
  - `services/customEndpoints.js` + `customCode.js` + `customCodeWorker.js`: endpoint buatan Owner di dashboard. Mode `code` menyimpan kode sebagai file di `scrape/custom/` (atau `SCRAPE_CUSTOM_DIR`) dan menjalankannya di worker thread (timeout keras, tanpa `process`/`require`); metadata (path, param, status) ada di `db.customEndpoints`. Panduan pemakaian: README bagian "Tambah endpoint".
  - `scrape/`: satu-satunya sumber endpoint. `scrape/endpoints.js` mendaftarkan route scraper (dipakai routes, Docs, OpenAPI, statistik).
- `frontend/` — React + TypeScript + Vite. `components/Shell.tsx` berisi topbar (logo kiri, hamburger kanan) dan drawer menu kiri.

## Alur
1. Register/login -> token disimpan di `localStorage`, dikirim sebagai `Authorization: Bearer`.
2. Dashboard membuat API key -> klien memanggil `/api/v1/*` dengan `X-API-Key`.
3. Setiap request ber-key yang lolos mencatat usage + log; request yang ditolak limit tidak dihitung.

## Batasan sengaja
- Pembayaran: checkout lewat payment gateway (`services/paymentGateway.js` = satu-satunya file spesifik gateway; `services/orders.js` = pesanan, aktivasi, masa aktif). Harga paket diatur Owner (`PUT /api/admin/plans/:id/prices`, disimpan di `db.settings.planPrices`, publik lewat `/api/plans`). Pesanan: `POST /api/me/orders`, `GET /api/me/orders/:id`; gateway (invoice QRIS: `/api/invoice`, `/api/invoice/status`) bisa memanggil `POST /api/payments/webhook?token=...`; status selalu dicek ulang ke gateway dan `amount` harus cocok, dan halaman Buy Plan juga polling status sendiri jadi tidak bergantung pada webhook. Paket berbayar punya `planExpiresAt`; habis = otomatis Free. Aktivasi manual oleh admin tetap ada: `PUT /api/admin/users/plan` (`{ "email": "...", "plan": "premium" }`) memakai token akun admin (email di `ADMIN_EMAILS`).
- Tidak ada verifikasi email atau reset password.
- Hari limit memakai UTC.
