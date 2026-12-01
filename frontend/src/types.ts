export interface DocSection { id: string; title: string; body: string }
export interface FaqItem { q: string; a: string }
export interface EndpointParam { name: string; in: 'body' | 'query'; required?: boolean; type: string; placeholder?: string }
export interface EndpointDoc { method: 'GET' | 'POST'; path: string; description: string; params: EndpointParam[]; sample: unknown }
export interface EndpointCategory { id: string; name: string; endpoints: EndpointDoc[] }
export interface DocsPayload { docs: DocSection[]; faq: FaqItem[]; categories: EndpointCategory[] }
export interface MaintenanceState { enabled: boolean; message: string; updatedAt: string | null; eta?: string | null }
export interface InformationState { title: string; body: string; updatedAt: string | null }
export interface SiteSettings { maintenance: MaintenanceState; information: InformationState }
export interface ChangelogEntry { version: string; date: string; items: string[] }

export type PlanPeriod = 'harian' | 'mingguan' | 'bulanan' | 'custom';
export interface PlanFeature { text: string; included: boolean }
export interface Plan {
  id: string;
  name: string;
  tagline?: string;
  /** Harga per periode; null = belum ditetapkan (tampil "Hubungi admin"). */
  prices: Partial<Record<PlanPeriod, string | null>>;
  /** Harga angka (rupiah) per periode yang bisa dibeli otomatis; hanya paket berbayar. null = tidak dijual. */
  priceValues?: Partial<Record<'harian' | 'mingguan' | 'bulanan', number | null>>;
  priceSuffix?: string;
  stats: string[];
  cta: string;
  features: PlanFeature[];
  dailyLimit: number;
  perMinute: number | null;
  maxKeys: number;
  highlighted?: boolean;
}
export interface PlanCompareRow { feature: string; free: string | boolean | null; premium: string | boolean | null; enterprise: string | boolean | null }
export interface Addon { id: string; name: string; description?: string; price?: string | null }
export interface PlansPayload { plans: Plan[]; compare: PlanCompareRow[]; faq: FaqItem[]; addons: Addon[]; buyContactUrl: string | null; note: string }

export interface StatsPayload {
  since: string;
  uptimeSeconds: number;
  totalRequests: number;
  successRate: number | null;
  clientErrors: number;
  serverErrors: number;
  topEndpoints: { endpoint: string; count: number }[];
  recent: { method: string; route: string; status: number; ms: number; at: string }[];
  persistence: string;
  registeredUsers: number;
  activeKeys: number;
  keyedRequestsTotal: number;
  errorsTotal: number;
  endpoints: number;
  categories: number;
}

export interface User {
  id: string;
  email: string;
  name: string;
  role: 'user' | 'admin';
  plan: string;
  planName: string;
  /** ISO waktu paket berbayar berakhir; null = permanen / Free / Owner. */
  planExpiresAt?: string | null;
  /** Owner: request unlimited permanen + centang biru. */
  isOwner: boolean;
  verified: boolean;
  unlimited: boolean;
  dailyLimit: number | null;
  avatar: string | null;
  hasPassword: boolean;
  createdAt: string;
  /** ISO kapan nama boleh diganti lagi; null = boleh sekarang / Owner bebas. */
  nextNameChangeAt?: string | null;
}
export type OrderStatus = 'pending' | 'paid' | 'expired' | 'cancelled';
export interface Order {
  id: string; plan: string; planName: string; period: string; days: number; amount: number; amountText: string;
  /** Biaya gateway dan total yang dibayar pelanggan (amount + fee). */
  fee: number; total: number; totalText: string; qrisImage: string | null;
  status: OrderStatus; payUrl: string | null; createdAt: string; expiresAt: string; paidAt: string | null;
}
export interface AuthResult { token: string; user: User }

export interface KeyRecord {
  id: string;
  label: string;
  prefix: string;
  last4: string;
  custom: boolean;
  /** Isi utuh key custom (hanya dikirim ke pemilik akun); null untuk key acak. */
  key?: string | null;
  createdAt: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
  total: number;
}

export interface LogItem { id: number; keyPrefix: string; method: string; route: string; status: number; ms: number; at: string }

export interface Dashboard {
  totalEndpoints: number;
  categories: number;
  todayRequests: number;
  dailyLimit: number | null; // null = unlimited (Owner)
  unlimited: boolean;
  perMinute: number | null;
  monthlyRequests: number;
  totalRequests: number;
  successRate: number | null;
  avgLatencyMs: number | null;
  activeKeys: number;
  plan: { id: string; name: string };
  traffic: { hour: string; requests: number; errors: number }[];
  recent: LogItem[];
}

export interface LeaderRow { rank: number; name: string; plan: string; owner: boolean; requests: number; avatar: string | null }
export interface FeedbackItem { id: number; message: string; rating: number | null; at: string }

// Endpoint kustom buatan Owner (Custom Endpoints): kategori, path, dan cara merespons dibuat dari dashboard.
export interface CustomCategory { id: string; name: string; builtin: boolean; count: number }
export interface CustomEndpointParam { name: string; in: 'query' | 'body'; required: boolean; type: string; placeholder?: string }
export interface CustomEndpoint {
  id: string;
  categoryName: string;
  method: 'GET' | 'POST';
  path: string;
  description: string;
  params: CustomEndpointParam[];
  mode: 'static' | 'fetch' | 'code';
  response?: Record<string, unknown>;
  fetch?: { url: string; method: 'GET' | 'POST' };
  code?: string; // mode code: isi kode (dibaca dari file di scrape/custom/)
  file?: string; // mode code: nama file di folder scrape/custom/
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
}

// Hasil "Jalankan tes" di form kode (belum disimpan). `detected` = parameter yang ditemukan di dalam kode.
export interface CustomEndpointTestResult {
  ok: boolean;
  ms: number;
  output?: unknown;
  error?: string;
  logs: string[];
  detected: CustomEndpointParam[];
}

// ---- Dashboard admin (khusus Owner) ----
export interface TopMember { id: string; name: string; avatar: string | null; plan: string; planName: string; spent: number; orders: number }
export interface AdminOverview {
  topMembers: TopMember[];
  users: { total: number; verified: number; banned: number; newToday: number; last7: number; activePaid: number; byPlan: Record<string, number> };
  finance: {
    total: number; today: number; last7: number; last30: number; fees: number; paidOrders: number; avgOrder: number;
    pendingOrders: number; pendingAmount: number; expiredOrders: number; byPlan: { plan: string; revenue: number; orders: number }[];
  };
  usage: { requestsToday: number; requestsTotal: number; errorsTotal: number; successRate: number | null; activeKeys: number; feedback: number };
  series: { day: string; revenue: number; orders: number; signups: number }[];
}
export interface AdminUser {
  id: string; email: string; name: string; role: 'user' | 'admin'; plan: string; planName: string; planExpiresAt: string | null;
  emailVerified: boolean; google: boolean; banned: boolean; createdAt: string; avatar: string | null;
  totalRequests: number; todayRequests: number; activeKeys: number; spent: number;
}
export interface AdminUsersPayload { total: number; page: number; pageSize: number; items: AdminUser[]; plans: { id: string; name: string }[] }
export interface AdminOrder {
  id: string; email: string; name: string; plan: string; period: string; amount: number; fee: number; total: number;
  status: OrderStatus; createdAt: string; paidAt: string | null;
}
export interface AdminOrdersPayload { total: number; page: number; pageSize: number; items: AdminOrder[] }
export interface AdminFeedback { id: number; userId: string; email: string; name: string; message: string; rating: number | null; at: string }
export interface OtpRequestResult { token: string; expiresInSec: number; resendInSec: number }
