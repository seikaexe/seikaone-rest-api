import { getDb, save } from './store.ts';
import type { Settings } from '../types.ts';

// Pengaturan situs yang diubah Owner dari dashboard: mode maintenance dan halaman Information.
// Disimpan di database (bukan env) supaya bisa diubah tanpa deploy ulang.
const LIMITS = { message: 1000, title: 120, body: 20_000 };
const text = (v: unknown, max: number) => String(v ?? '').trim().slice(0, max);

export const defaultSiteSettings = (): Pick<Settings, 'maintenance' | 'information'> => ({
  maintenance: { enabled: false, message: '', updatedAt: null, eta: null },
  information: { title: '', body: '', updatedAt: null },
});

// Perkiraan selesai (ISO). Hanya dipakai bila valid; tampil sebagai hitung mundur di halaman maintenance.
const validEta = (v: unknown): string | null => { const t = Date.parse(String(v ?? '')); return Number.isFinite(t) ? new Date(t).toISOString() : null; };

export function siteSettings() {
  const s: Partial<Settings> = getDb().settings ?? {};
  const m: Partial<Settings['maintenance']> = s.maintenance ?? {};
  const i: Partial<Settings['information']> = s.information ?? {};
  return {
    maintenance: { enabled: Boolean(m.enabled), message: text(m.message, LIMITS.message), updatedAt: m.updatedAt ?? null, eta: validEta(m.eta) },
    information: { title: text(i.title, LIMITS.title), body: text(i.body, LIMITS.body), updatedAt: i.updatedAt ?? null },
  };
}

export const maintenanceEnabled = () => siteSettings().maintenance.enabled;

export function setMaintenance({ enabled, message, eta }: { enabled: unknown; message: unknown; eta?: unknown }) {
  const db = getDb();
  db.settings.maintenance = {
    enabled: Boolean(enabled),
    message: text(message, LIMITS.message),
    updatedAt: new Date().toISOString(),
    eta: enabled ? validEta(eta) : null,
  };
  save();
  return siteSettings().maintenance;
}

export function setInformation({ title, body }: { title: unknown; body: unknown }) {
  const db = getDb();
  db.settings.information = {
    title: text(title, LIMITS.title),
    body: text(body, LIMITS.body),
    updatedAt: new Date().toISOString(),
  };
  save();
  return siteSettings().information;
}
