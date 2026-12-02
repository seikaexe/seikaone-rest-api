const configured = ((import.meta.env.VITE_API_URL as string | undefined) || '/api').replace(/\/+$/, '');
// Absolut tapi beda origin dengan halaman -> pakai '/api' relatif (lihat services/api.ts).
const raw = (() => {
  if (!configured.startsWith('http')) return configured;
  try { return new URL(configured).origin === window.location.origin ? configured : '/api'; } catch { return '/api'; }
})();

export const API_URL = raw.startsWith('http') ? raw : `${window.location.origin}${raw}`;
export const SITE_URL = new URL(API_URL).origin;

// Tautan komunitas untuk popup sambutan. Atur lewat VITE_CHANNEL_URL / VITE_GROUP_URL saat build.
export const CHANNEL_URL = ((import.meta.env.VITE_CHANNEL_URL as string | undefined) || '').trim();
export const GROUP_URL = ((import.meta.env.VITE_GROUP_URL as string | undefined) || '').trim();

// Video di halaman utama (rasio 16:9, tampil di atas judul). Isi dengan link YouTube (watch, youtu.be, atau embed)
// atau link langsung file video (.mp4, .webm, .ogg). Kosongkan untuk menampilkan bingkai kosong.
export const HERO_VIDEO_URL = 'https://files.catbox.moe/kkh3mk.mp4';
