// Daftar endpoint. Hanya modul di folder scrape/ yang dihitung sebagai endpoint; route lain
// (akun, API key, dashboard, aksi tombol di UI) adalah fungsi biasa dan tidak dicantumkan di sini.
// Untuk menambah endpoint: buat modul scraper baru di folder ini, lalu daftarkan di bawah.
// `feature` (opsional): endpoint ikut dihitung ke sub-limit harian paket (mis. 'alight' = Alight Motion).
const URL_EX = 'https://www.tiktok.com/@user/video/1234567890';

export const scrapeEndpoints = [
  {
    category: 'apps-premium', categoryName: 'Apps Premium', module: 'alightmotion', handler: 'alightSend', feature: 'alight',
    method: 'POST', path: '/v1/alight-motion/send',
    description: 'Alight Motion: minta link verifikasi dikirim ke email. Ada cooldown per email.',
    params: [{ name: 'email', in: 'body', required: true, type: 'string', placeholder: 'nama@gmail.com' }],
    sample: { success: true, orderId: 'SAKURA-PREM-48201937', message: 'Link verifikasi telah diminta. Periksa email kamu (cek juga folder spam).', email: 'nama@gmail.com' },
  },
  {
    category: 'apps-premium', categoryName: 'Apps Premium', module: 'alightmotion', handler: 'alightVerify', feature: 'alight',
    method: 'POST', path: '/v1/alight-motion/verify',
    description: 'Alight Motion: verifikasi memakai link lengkap dari email.',
    params: [
      { name: 'email', in: 'body', required: true, type: 'string', placeholder: 'nama@gmail.com' },
      { name: 'link', in: 'body', required: true, type: 'string', placeholder: 'https://... (link dari email)' },
    ],
    sample: { success: true, orderId: 'SAKURA-PREM-48201937', verified: true, email: 'nama@gmail.com', uid: 'abc123', idToken: '...', refreshToken: '...', isNewUser: false },
  },
  {
    category: 'downloader', categoryName: 'Downloader', module: 'tiktok', handler: 'tiktok',
    method: 'GET', path: '/v1/tiktok/downloader',
    description: 'TikTok downloader. Query: url (wajib), hd (0 atau 1, default 1).',
    params: [
      { name: 'url', in: 'query', required: true, type: 'string', placeholder: URL_EX },
      { name: 'hd', in: 'query', type: 'string', placeholder: '1' },
    ],
    sample: { success: true, source: URL_EX, type: 'video', title: '...', author: { username: 'user' }, media: { video: 'https://...', videoHd: 'https://...', audio: 'https://...' } },
  },
];

export const scrapeRouteKeys = new Set(scrapeEndpoints.map((e) => `${e.method} /api${e.path}`));
export const scrapeCategories = () => [...new Map(scrapeEndpoints.map((e) => [e.category, e.categoryName])).entries()].map(([id, name]) => ({ id, name }));
