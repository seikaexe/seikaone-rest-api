import { getDb, save } from './store.js';

// Pengaturan situs yang diubah Owner dari dashboard: mode maintenance dan halaman Information.
// Disimpan di database (bukan env) supaya bisa diubah tanpa deploy ulang.
const LIMITS = { message: 1000, title: 120, body: 20_000 };
const text = (v, max) => String(v ?? '').trim().slice(0, max);

export const defaultSiteSettings = () => ({
  maintenance: { enabled: false, message: '', updatedAt: null },
  information: { title: '', body: '', updatedAt: null },
});

export function siteSettings() {
  const s = getDb().settings ?? {};
  const m = s.maintenance ?? {};
  const i = s.information ?? {};
  return {
    maintenance: { enabled: Boolean(m.enabled), message: text(m.message, LIMITS.message), updatedAt: m.updatedAt ?? null },
    information: { title: text(i.title, LIMITS.title), body: text(i.body, LIMITS.body), updatedAt: i.updatedAt ?? null },
  };
}

export const maintenanceEnabled = () => siteSettings().maintenance.enabled;

export function setMaintenance({ enabled, message }) {
  const db = getDb();
  db.settings.maintenance = {
    enabled: Boolean(enabled),
    message: text(message, LIMITS.message),
    updatedAt: new Date().toISOString(),
  };
  save();
  return siteSettings().maintenance;
}

export function setInformation({ title, body }) {
  const db = getDb();
  db.settings.information = {
    title: text(title, LIMITS.title),
    body: text(body, LIMITS.body),
    updatedAt: new Date().toISOString(),
  };
  save();
  return siteSettings().information;
}
