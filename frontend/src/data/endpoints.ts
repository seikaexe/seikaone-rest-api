// Definisi endpoint untuk halaman Docs. Sumber kebenaran tetap routes di backend/src/routes/api.js.
export interface EndpointParam {
  name: string;
  in: 'body' | 'query';
  required?: boolean;
  placeholder?: string;
}

export interface EndpointDoc {
  method: 'GET' | 'POST';
  path: string;
  description: string;
  params: EndpointParam[];
  sample: unknown;
}

export interface EndpointCategory {
  id: string;
  name: string;
  endpoints: EndpointDoc[];
}

const body = (name: string, placeholder: string, required = true): EndpointParam => ({ name, in: 'body', required, placeholder });

const tool = (slug: string, description: string, params: EndpointParam[], result: unknown): EndpointDoc => ({
  method: 'POST',
  path: `/api/v1/tools/${slug}/run`,
  description,
  params,
  sample: { slug, result },
});

export const categories: EndpointCategory[] = [
  {
    id: 'apps-premium',
    name: 'Apps Premium',
    endpoints: [
      {
        method: 'POST',
        path: '/api/v1/alight-motion/send',
        description: 'Alight Motion: minta link verifikasi dikirim ke email. Cooldown per email berlaku.',
        params: [body('email', 'nama@gmail.com')],
        sample: { success: true, message: 'Link verifikasi telah diminta. Periksa email kamu (cek juga folder spam).', email: 'nama@gmail.com' },
      },
      {
        method: 'POST',
        path: '/api/v1/alight-motion/verify',
        description: 'Alight Motion: verifikasi memakai link lengkap dari email.',
        params: [body('email', 'nama@gmail.com'), body('link', 'https://... (link dari email)')],
        sample: { success: true, verified: true, email: 'nama@gmail.com', uid: 'abc123', idToken: '...', refreshToken: '...', isNewUser: false },
      },
    ],
  },
  {
    id: 'downloader',
    name: 'Downloader',
    endpoints: [
      {
        method: 'GET',
        path: '/api/v1/tiktok/downloader',
        description: 'TikTok downloader. Query: url (wajib), hd (0 atau 1, default 1).',
        params: [
          { name: 'url', in: 'query', required: true, placeholder: 'https://www.tiktok.com/@user/video/123' },
          { name: 'hd', in: 'query', placeholder: '1' },
        ],
        sample: { success: true, source: 'https://www.tiktok.com/@user/video/123', type: 'video', title: '...', author: { username: 'user' }, media: { video: 'https://...', videoHd: 'https://...', audio: 'https://...' } },
      },
    ],
  },
  {
    id: 'developer',
    name: 'Developer & Text Tools',
    endpoints: [
      tool('base64', 'Encode teks ke Base64 atau decode kembali.', [body('mode', 'encode atau decode', false), body('text', 'halo dunia')], { output: 'aGFsbyBkdW5pYQ==' }),
      tool('hash', 'Hash teks: sha1, sha256, sha384, sha512.', [body('algorithm', 'sha256', false), body('text', 'abc')], { algorithm: 'sha256', output: 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad' }),
      tool('json-formatter', 'Validasi, format, atau minify JSON.', [body('mode', 'format atau minify', false), body('text', '{"a":1}')], { output: '{\n  "a": 1\n}' }),
      tool('uuid', 'Buat UUID v4 (1-50).', [body('count', '5', false)], { output: '...', items: ['...'] }),
      tool('url-codec', 'Encode atau decode URL component.', [body('mode', 'encode atau decode', false), body('text', 'a b&c')], { output: 'a%20b%26c' }),
      tool('slugify', 'Ubah teks menjadi slug.', [body('text', 'Halo Dunia Baru')], { output: 'halo-dunia-baru' }),
      tool('text-stats', 'Statistik teks: karakter, kata, kalimat, baris.', [body('text', 'Halo dunia.')], { stats: { characters: 11, words: 2 } }),
      tool('case-converter', 'Ubah kapitalisasi: upper, lower, title, camel, snake, kebab.', [body('mode', 'snake', false), body('text', 'Halo Dunia')], { output: 'halo_dunia' }),
      tool('password-generator', 'Buat password acak. symbols: yes atau no.', [body('length', '16', false), body('symbols', 'yes', false)], { output: '...' }),
    ],
  },
  {
    id: 'account',
    name: 'Akun',
    endpoints: [
      {
        method: 'GET',
        path: '/api/v1/me',
        description: 'Info paket, limit harian, dan pemakaian hari ini untuk API key ini.',
        params: [],
        sample: { plan: 'free', unlimited: false, dailyLimit: 100, usedToday: 3, resetsAt: '2026-10-16T00:00:00Z' },
      },
    ],
  },
];
