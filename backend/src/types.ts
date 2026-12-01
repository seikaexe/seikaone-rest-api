// Tipe bersama untuk model data (database) dan augmentasi Express.

export type Role = 'user' | 'admin';

export interface DayBucket { n: number; err: number }

export interface UserUsage {
  total: number;
  errors: number;
  daily: Record<string, DayBucket>;
  hourly: Record<string, DayBucket>;
}

export interface User {
  id: string;
  email: string;
  name: string;
  passwordHash: string | null;
  emailVerified: boolean;
  role: Role;
  plan: string;
  planExpiresAt?: string;
  createdAt: string;
  usage: UserUsage;
  googleId?: string;
  avatar?: string | null;
  avatarCustom?: boolean;
  /** Terakhir kali user mengganti nama (batas: 1x per 7 hari, Owner bebas). */
  nameChangedAt?: string;
  /** Diblokir admin: tidak bisa login maupun memakai API key. */
  banned?: boolean;
  bannedAt?: string;
}

export interface ApiKeyRecord {
  id: string;
  userId: string;
  label: string;
  prefix: string;
  last4: string;
  custom?: boolean;
  /** Key custom terenkripsi (AES-256-GCM) agar pemiliknya bisa melihatnya lagi dari perangkat mana pun. Key acak tidak punya ini. */
  enc?: string;
  hash: string;
  createdAt: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
  total?: number;
}

export interface LogEntry {
  id: number;
  userId: string;
  keyId: string;
  keyPrefix: string;
  method: string;
  route: string;
  status: number;
  ms: number;
  at: string;
}

export interface FeedbackItem {
  id: number;
  userId: string;
  name: string;
  message: string;
  rating: number | null;
  at: string;
}

export type OrderStatus = 'pending' | 'paid' | 'expired' | 'cancelled';

export interface Order {
  id: string;
  userId: string;
  planId: string;
  planName: string;
  period: string;
  days: number;
  amount: number;
  status: OrderStatus;
  createdAt: string;
  expiresAt: string;
  paidAt?: string;
  payUrl: string | null;
  gatewayRef: string | null;
  checkedAt: number;
  qrisImage?: string | null;
  fee?: number;
  total?: number;
}

export type EndpointMode = 'static' | 'fetch' | 'code';
export type HttpMethod = 'GET' | 'POST';

export interface EndpointParam {
  name: string;
  in: 'query' | 'body';
  required: boolean;
  type: string;
  placeholder?: string;
}

export interface CustomEndpoint {
  id: string;
  categoryName: string;
  method: HttpMethod;
  path: string;
  description: string;
  params: EndpointParam[];
  mode: EndpointMode;
  response: Record<string, unknown>;
  fetch?: { url: string; method: HttpMethod };
  file?: string;
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
  /** Hanya diisi saat listCustomEndpoints({ withCode: true }). */
  code?: string;
}

export type PeriodPrices = Partial<Record<string, number | null>>;

export interface Settings {
  planPrices: Record<string, PeriodPrices>;
  maintenance: { enabled: boolean; message: string; updatedAt: string | null; eta?: string | null };
  information: { title: string; body: string; updatedAt: string | null };
}

export interface Db {
  meta: { secret: string };
  users: User[];
  keys: ApiKeyRecord[];
  logs: LogEntry[];
  feedback: FeedbackItem[];
  customEndpoints: CustomEndpoint[];
  settings: Settings;
  orders: Order[];
  codeFiles: Record<string, string>;
}

export type Collection = keyof Db;

/* ---- Katalog (shared/catalog.json) ---- */
export interface CatalogPlan {
  id: string;
  name: string;
  dailyLimit?: number | null;
  perMinute?: number | null;
  maxKeys?: number;
  prices?: Record<string, string | null>;
  [k: string]: unknown;
}

declare global {
  namespace Express {
    interface Request {
      user?: User;
      apiKey?: ApiKeyRecord;
    }
    interface Locals {
      dbPatched?: boolean;
      dbBeforeEnd?: Array<() => void>;
    }
  }
}
