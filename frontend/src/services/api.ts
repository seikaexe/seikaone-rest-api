import type {
  AuthResult, ChangelogEntry, CustomCategory, CustomEndpoint, CustomEndpointTestResult, Dashboard, DocsPayload, FeedbackItem, KeyRecord, LeaderRow, LogItem,
  Order, Plan, PlansPayload, SiteSettings, StatsPayload, User,
  AdminFeedback, AdminOrdersPayload, AdminOverview, AdminUser, AdminUsersPayload, OtpRequestResult,
} from '../types';

// Satu domain: bila VITE_API_URL absolut tapi beda origin dengan halaman (mis. dibangun untuk domain lama), pakai '/api' relatif.
// Origin beda akan diblokir CORS/CSP dan login Google tampak "Server tidak terjangkau".
const rawBase = ((import.meta.env.VITE_API_URL as string | undefined) ?? '/api').replace(/\/+$/, '');
const BASE = (() => {
  if (!/^https?:\/\//.test(rawBase)) return rawBase;
  try { return new URL(rawBase).origin === window.location.origin ? rawBase : '/api'; } catch { return '/api'; }
})();
const TOKEN_KEY = 'sakuraapis_token';
const USER_KEY = 'sakuraapis_user';


const LAST_API_KEY = 'sakuraapis_last_key';
export const apiKeyStore = {
  get: (): string => {
    try { return localStorage.getItem(LAST_API_KEY) || sessionStorage.getItem(LAST_API_KEY) || ''; } catch { return ''; }
  },
  set: (key: string) => {
    try {
      localStorage.setItem(LAST_API_KEY, key);
      sessionStorage.setItem(LAST_API_KEY, key);
      window.dispatchEvent(new Event('sakuraapis-key-updated'));
    } catch { /* penyimpanan browser opsional */ }
  },
  clearIf: (key?: string) => {
    try {
      const current = apiKeyStore.get();
      if (key && current && current !== key) return;
      localStorage.removeItem(LAST_API_KEY);
      sessionStorage.removeItem(LAST_API_KEY);
      window.dispatchEvent(new Event('sakuraapis-key-updated'));
    } catch { /* penyimpanan browser opsional */ }
  },
};

export const tokenStore = {
  get: () => { try { return localStorage.getItem(TOKEN_KEY); } catch { return null; } },
  set: (t: string) => { try { localStorage.setItem(TOKEN_KEY, t); } catch { /* storage diblokir */ } },
  clear: () => { try { localStorage.removeItem(TOKEN_KEY); localStorage.removeItem(USER_KEY); } catch { /* storage diblokir */ } },
};

// Salinan profil terakhir: halaman langsung tampil saat dimuat ulang, tanpa menunggu server (server tetap memverifikasi).
export const userCache = {
  get: (): User | null => { try { const v = localStorage.getItem(USER_KEY); return v ? (JSON.parse(v) as User) : null; } catch { return null; } },
  set: (u: User) => { try { localStorage.setItem(USER_KEY, JSON.stringify(u)); } catch { /* storage diblokir */ } },
};

// Dipanggil bila server menolak sesi (401 UNAUTHORIZED) dan percobaan ulang juga gagal. AuthProvider memutuskan apakah benar-benar logout.
let onUnauthorized: (() => void) | null = null;
export const setUnauthorizedHandler = (fn: (() => void) | null) => { onUnauthorized = fn; };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export class ApiError extends Error {
  status: number;
  code: string;
  details?: unknown;
  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

async function request<T>(path: string, init: RequestInit = {}, signal?: AbortSignal, retried = false): Promise<T> {
  const timeout = new AbortController();
  const timer = setTimeout(() => timeout.abort(), 15_000);
  signal?.addEventListener('abort', () => timeout.abort());
  const token = tokenStore.get();
  try {
    const res = await fetch(`${BASE}${path}`, {
      ...init,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(init.headers ?? {}) },
      signal: timeout.signal,
    });
    const text = await res.text();
    let json: any = null;
    try { json = text ? JSON.parse(text) : null; } catch { /* body bukan JSON */ }
    if (!res.ok) {
      const err = new ApiError(res.status, json?.error?.code ?? 'HTTP_ERROR', json?.error?.message ?? `Permintaan gagal (${res.status})`, json?.error?.details);
      // 401 sesi saat sedang login bisa sementara (instance server baru bangun / data belum sinkron): coba sekali lagi
      // sebelum menganggap sesi habis. /auth/me diverifikasi sendiri oleh AuthProvider.
      if (res.status === 401 && err.code === 'UNAUTHORIZED' && token && path !== '/auth/me') {
        if (!retried && !signal?.aborted) {
          clearTimeout(timer);
          await sleep(700);
          return request<T>(path, init, signal, true);
        }
        onUnauthorized?.();
      }
      throw err;
    }
    return json as T;
  } catch (e) {
    if (e instanceof ApiError) throw e;
    if ((e as Error).name === 'AbortError') throw new ApiError(0, 'ABORTED', 'Permintaan dibatalkan atau melebihi batas waktu');
    throw new ApiError(0, 'NETWORK', 'Tidak dapat terhubung ke server API');
  } finally {
    clearTimeout(timer);
  }
}

const post = <T>(path: string, body: unknown, method = 'POST') => request<T>(path, { method, body: JSON.stringify(body) });

export const api = {
  // publik
  health: (s?: AbortSignal) => request<{ status: string; uptimeSeconds: number; time: string }>('/health', {}, s),
  stats: (s?: AbortSignal) => request<StatsPayload>('/stats', {}, s),
  changelog: (s?: AbortSignal) => request<{ changelog: ChangelogEntry[] }>('/changelog', {}, s),
  plans: (s?: AbortSignal) => request<PlansPayload>('/plans', {}, s),
  docs: (s?: AbortSignal) => request<DocsPayload>('/docs', {}, s),
  leaderboard: (s?: AbortSignal) => request<{ leaderboard: LeaderRow[] }>('/leaderboard', {}, s),
  site: (s?: AbortSignal) => request<SiteSettings>('/site', {}, s),
  setMaintenance: (enabled: boolean, message: string, eta?: string | null) => post<{ maintenance: SiteSettings['maintenance'] }>('/admin/maintenance', { enabled, message, eta: eta ?? null }, 'PUT'),
  setInformation: (title: string, body: string) => post<{ information: SiteSettings['information'] }>('/admin/information', { title, body }, 'PUT'),
  // konfigurasi dan login Google OAuth
  authConfig: (s?: AbortSignal) => request<{ google: boolean; passwordLogin: boolean; registerOtp?: boolean }>('/auth/config', {}, s),
  googleStartUrl: () => `${BASE}/auth/google/start?return=${encodeURIComponent(window.location.origin)}`,
  // akun
  registerOtp: (email: string) => post<OtpRequestResult>('/auth/register/otp', { email }),
  register: (b: { email: string; password: string; name?: string; otpToken?: string; code?: string }) => post<AuthResult>('/auth/register', b),
  login: (b: { email: string; password: string }) => post<AuthResult>('/auth/login', b),
  me: (s?: AbortSignal) => request<{ user: User }>('/auth/me', {}, s),
  updateMe: (name: string) => post<{ user: User }>('/me', { name }, 'PATCH'),
  setAvatar: (image: string) => post<{ user: User }>('/me/avatar', { image }, 'PUT'),
  clearAvatar: () => request<{ user: User }>('/me/avatar', { method: 'DELETE' }),
  changePassword: (current: string, next: string) => post<{ ok: true }>('/me/password', { current, next }),
  dashboard: (s?: AbortSignal) => request<Dashboard>('/me/dashboard', {}, s),
  logs: (page: number, s?: AbortSignal) => request<{ total: number; page: number; pageSize: number; items: LogItem[]; retention: string }>(`/me/logs?page=${page}`, {}, s),
  // API key
  keys: (s?: AbortSignal) => request<{ keys: KeyRecord[]; maxKeys: number }>('/keys', {}, s),
  createKey: (label: string) => post<{ key: string; record: KeyRecord }>('/keys', { label }),
  rotateKey: () => post<{ key: string; record: KeyRecord }>('/me/apikey/rotate', {}),
  setCustomKey: (key: string) => post<{ key: string; record: KeyRecord }>('/me/apikey/custom', { key }, 'PUT'),
  deleteKey: (id: string) => request<{ ok: true; deleted: true }>(`/keys/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  // pembelian paket (payment gateway)
  payConfig: (s?: AbortSignal) => request<{ enabled: boolean }>('/payments/config', {}, s),
  createOrder: (plan: string, period: string) => post<{ order: Order }>('/me/orders', { plan, period }),
  order: (id: string, s?: AbortSignal) => request<{ order: Order }>(`/me/orders/${encodeURIComponent(id)}`, {}, s),
  // Owner: atur harga paket (null = tidak dijual untuk periode itu)
  setPlanPrices: (plan: string, prices: Partial<Record<'harian' | 'mingguan' | 'bulanan', number | null>>) =>
    post<{ plan: Plan }>(`/admin/plans/${encodeURIComponent(plan)}/prices`, { prices }, 'PUT'),
  // dashboard admin (khusus Owner)
  adminOverview: (s?: AbortSignal) => request<AdminOverview>('/admin/overview', {}, s),
  adminUsers: (p: { q?: string; plan?: string; status?: string; page?: number }, s?: AbortSignal) => {
    const qs = new URLSearchParams(Object.entries(p).filter(([, v]) => v !== undefined && v !== '').map(([k, v]) => [k, String(v)])).toString();
    return request<AdminUsersPayload>(`/admin/users${qs ? `?${qs}` : ''}`, {}, s);
  },
  adminUpdateUser: (id: string, patch: { plan?: string; days?: number | null; banned?: boolean }) => post<{ user: AdminUser }>(`/admin/users/${encodeURIComponent(id)}`, patch, 'PATCH'),
  adminDeleteUser: (id: string) => request<{ id: string }>(`/admin/users/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  adminSetMemberKey: (id: string, key: string) => post<{ ok: true; record: KeyRecord }>(`/admin/users/${encodeURIComponent(id)}/apikey`, { key }, 'PUT'),
  adminOrders: (p: { status?: string; q?: string; page?: number }, s?: AbortSignal) => {
    const qs = new URLSearchParams(Object.entries(p).filter(([, v]) => v !== undefined && v !== '').map(([k, v]) => [k, String(v)])).toString();
    return request<AdminOrdersPayload>(`/admin/orders${qs ? `?${qs}` : ''}`, {}, s);
  },
  adminFeedback: (s?: AbortSignal) => request<{ feedback: AdminFeedback[]; avatars: Record<string, string> }>('/admin/feedback-list', {}, s),
  adminDeleteFeedback: (id: number) => request<{ id: number }>(`/admin/feedback/${id}`, { method: 'DELETE' }),
  // feedback
  feedback: (s?: AbortSignal) => request<{ feedback: FeedbackItem[] }>('/feedback', {}, s),
  sendFeedback: (message: string, rating?: number) => post<{ feedback: FeedbackItem }>('/feedback', { message, ...(rating ? { rating } : {}) }),
  // endpoint kustom (khusus Owner)
  customEndpoints: (s?: AbortSignal) => request<{ endpoints: CustomEndpoint[]; categories: CustomCategory[] }>('/admin/custom-endpoints', {}, s),
  createCustomEndpoint: (b: Partial<CustomEndpoint>) => post<{ endpoint: CustomEndpoint }>('/admin/custom-endpoints', b),
  updateCustomEndpoint: (id: string, b: Partial<CustomEndpoint>) => post<{ endpoint: CustomEndpoint }>(`/admin/custom-endpoints/${encodeURIComponent(id)}`, b, 'PUT'),
  testCustomEndpoint: (b: { code: string; method: 'GET' | 'POST'; values: Record<string, string> }) => post<CustomEndpointTestResult>('/admin/custom-endpoints/test', b),
  deleteCustomEndpoint: (id: string) => request<{ endpoint: CustomEndpoint }>(`/admin/custom-endpoints/${encodeURIComponent(id)}`, { method: 'DELETE' }),
};
