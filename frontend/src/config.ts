const raw = ((import.meta.env.VITE_API_URL as string | undefined) || '/api').replace(/\/+$/, '');

export const API_URL = raw.startsWith('http') ? raw : `${window.location.origin}${raw}`;
export const SITE_URL = new URL(API_URL).origin;
