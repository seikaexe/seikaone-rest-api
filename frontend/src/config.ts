const configured = ((import.meta.env.VITE_API_URL as string | undefined) || '/api').replace(/\/+$/, '');
// Absolut tapi beda origin dengan halaman -> pakai '/api' relatif (lihat services/api.ts).
const raw = (() => {
  if (!configured.startsWith('http')) return configured;
  try { return new URL(configured).origin === window.location.origin ? configured : '/api'; } catch { return '/api'; }
})();

export const API_URL = raw.startsWith('http') ? raw : `${window.location.origin}${raw}`;
export const SITE_URL = new URL(API_URL).origin;
