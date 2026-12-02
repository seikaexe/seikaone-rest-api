/**
 * Client untuk Server Actions OMDown (Next.js RSC).
 * Menggunakan action ID situs dan sesi cookie Cloudflare; tidak memakai endpoint API tebakan.
 */
export const BASE_URL = 'https://www.omdown.site';
export const ACTIONS = {
  resolve: '70516a7ceba440173e417c61be9db79a38ee7b121d',
  stats: '001a264514ae27bf5419eaa279c533d67674bc0cf8',
} as const;

export interface MediaFormat {
  id: string; label: string; description?: string; kind: string; quality?: string;
  ext?: string; hasWatermark?: boolean; fileSize?: number | string; downloadUrl: string;
  slideIndex?: number;
}
export interface MediaResult {
  platform: string; title: string; rawUrl: string; formats: MediaFormat[];
  thumbnailUrl?: string; previewUrl?: string; previewKind?: string; embedUrl?: string;
  author?: string; authorAvatar?: string; [key: string]: unknown;
}
export interface Stats { success: boolean; totalDownloads: number }
export interface ScraperOptions {
  baseUrl?: string; locale?: 'id' | 'en'; userAgent?: string; timeoutMs?: number; delayMs?: number;
}

function balancedEnd(text: string, start: number): number {
  const open = text[start], close = open === '{' ? '}' : ']';
  let depth = 0, inString = false, escape = false;
  for (let i = start; i < text.length; i++) {
    const c = text[i];
    if (inString) {
      if (escape) escape = false;
      else if (c === '\\') escape = true;
      else if (c === '"') inString = false;
      continue;
    }
    if (c === '"') inString = true;
    else if (c === open) depth++;
    else if (c === close && --depth === 0) return i + 1;
  }
  return text.length;
}
function splitFlight(text: string): Map<string, string> {
  const rows = new Map<string, string>();
  let i = 0;
  while (i < text.length) {
    while (i < text.length && (text[i] === '\n' || text[i] === '\r')) i++;
    if (i >= text.length) break;
    const colon = text.indexOf(':', i);
    if (colon < 0) break;
    const id = text.slice(i, colon);
    if (!id || /\s/.test(id)) { const nl = text.indexOf('\n', i); i = nl < 0 ? text.length : nl + 1; continue; }
    i = colon + 1;
    const c = text[i];
    let payload: string;
    if (c === 'T') {
      const comma = text.indexOf(',', i), len = parseInt(text.slice(i + 1, comma), 16);
      if (comma < 0 || !Number.isFinite(len)) { const nl = text.indexOf('\n', i); i = nl < 0 ? text.length : nl + 1; continue; }
      payload = text.slice(comma + 1, comma + 1 + len); i = comma + 1 + len;
    } else if (c === '{' || c === '[') { const end = balancedEnd(text, i); payload = text.slice(i, end); i = end; }
    else {
      const nl = text.indexOf('\n', i), end = nl < 0 ? text.length : nl;
      payload = text.slice(i, end); i = end;
    }
    rows.set(id, payload);
  }
  return rows;
}
function parseFlight(text: string): unknown[] {
  const rows = splitFlight(text), cache = new Map<string, unknown>();
  const resolve = (v: unknown): unknown => {
    if (typeof v === 'string') {
      if (v === '$undefined') return undefined;
      if (/^\$[0-9a-f]+$/.test(v)) return decode(v.slice(1));
      return v;
    }
    if (Array.isArray(v)) return v.map(resolve);
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v as Record<string, unknown>).map(([k, x]) => [k, resolve(x)]));
    return v;
  };
  const decode = (id: string): unknown => {
    if (cache.has(id)) return cache.get(id);
    const raw = rows.get(id); if (raw == null) return undefined;
    let value: unknown;
    if (raw.startsWith('T')) {
      const comma = raw.indexOf(','), len = parseInt(raw.slice(1, comma), 16);
      value = raw.slice(comma + 1, comma + 1 + (Number.isFinite(len) ? len : 0));
    } else if (raw.startsWith('$')) value = resolve(raw);
    else { try { value = JSON.parse(raw); } catch { value = raw; } }
    cache.set(id, value); return value;
  };
  const out: unknown[] = [];
  for (const [id, raw] of rows) if (raw.startsWith('{') && raw.includes('"success"')) out.push(resolve(decode(id)));
  return out;
}
function detectPlatform(input: string): string {
  let host = '';
  try { host = new URL(input).hostname.toLowerCase().replace(/^www\./, ''); } catch { return 'unknown'; }
  const entries: Array<[string, string]> = [
    ['tiktok.com','TikTok'],['youtube.com','YouTube'],['youtu.be','YouTube'],['instagram.com','Instagram'],
    ['facebook.com','Facebook'],['fb.watch','Facebook'],['x.com','X'],['twitter.com','X'],
    ['pinterest.com','Pinterest'],['reddit.com','Reddit'],['threads.net','Threads'],['threads.com','Threads'],
    ['twitch.tv','Twitch'],['soundcloud.com','SoundCloud'],['capcut.com','CapCut'],['snapchat.com','Snapchat'],
    ['mangadex.org','MangaDex'],['douyin.com','Douyin'],['kuaishou.com','Kuaishou'],
    ['xiaohongshu.com','RedNote'],['snackvideo.com','SnackVideo'],
  ];
  return entries.find(([domain]) => host === domain || host.endsWith(`.${domain}`))?.[1] ?? 'unknown';
}

export class OmdownScraper {
  readonly baseUrl: string;
  readonly locale: 'id' | 'en';
  private readonly userAgent: string;
  private readonly timeoutMs: number;
  private cookies = new Map<string, string>();
  private warmed = false;

  constructor(opts: ScraperOptions = {}) {
    this.baseUrl = opts.baseUrl ?? BASE_URL;
    this.locale = opts.locale ?? 'id';
    this.userAgent = opts.userAgent ?? 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
    this.timeoutMs = opts.timeoutMs ?? 30_000;
  }
  private cookieHeader(): string { return [...this.cookies].map(([k,v]) => `${k}=${v}`).join('; '); }
  private storeCookies(res: Response): void {
    const getter = (res.headers as Headers & { getSetCookie?: () => string[] }).getSetCookie;
    const list = getter ? getter.call(res.headers) : (res.headers.get('set-cookie') ?? '').split(/,(?=[^;]+=)/);
    for (const raw of list) {
      if (!raw) continue;
      const pair = raw.split(';', 1)[0], at = pair.indexOf('=');
      if (at > 0) this.cookies.set(pair.slice(0, at).trim(), pair.slice(at + 1).trim());
    }
  }
  private async rawRequest(path: string, init: RequestInit = {}, retry = true): Promise<Response> {
    const url = path.startsWith('http') ? path : this.baseUrl + path;
    const headers = new Headers(init.headers);
    headers.set('user-agent', this.userAgent);
    headers.set('accept', headers.get('accept') ?? 'text/html,application/xhtml+xml');
    headers.set('accept-language', this.locale === 'en' ? 'en-US,en;q=0.9' : 'id-ID,id;q=0.9,en;q=0.8');
    if (this.cookies.size) headers.set('cookie', this.cookieHeader());
    const res = await fetch(url, { ...init, headers, redirect: 'follow', signal: AbortSignal.timeout(this.timeoutMs) });
    this.storeCookies(res);
    if (res.status === 403 && retry) {
      const body = await res.text();
      if (/Just a moment|cf-chl|challenge-platform/i.test(body)) {
        this.warmed = false; await this.warmSession(); return this.rawRequest(path, init, false);
      }
      throw new Error(`OMDown HTTP 403`);
    }
    return res;
  }
  async warmSession(): Promise<void> {
    if (this.warmed) return;
    const res = await this.rawRequest(`/${this.locale}`, {}, false);
    await res.text(); this.warmed = true;
  }
  private async callAction<T>(actionId: string, args: unknown[]): Promise<T> {
    await this.warmSession();
    const res = await this.rawRequest(`/${this.locale}`, {
      method: 'POST',
      headers: {
        'next-action': actionId, 'content-type': 'text/plain;charset=UTF-8',
        accept: 'text/x-component', origin: this.baseUrl, referer: `${this.baseUrl}/${this.locale}`,
      },
      body: JSON.stringify(args),
    });
    if (!res.ok) throw new Error(`OMDown action HTTP ${res.status}`);
    const values = parseFlight(await res.text()) as Array<{ success?: boolean; error?: string; data?: T }>;
    const payload = values.find((v) => v && typeof v === 'object' && 'success' in v);
    if (!payload) throw new Error('OMDown tidak mengembalikan hasil yang valid');
    if (!payload.success) throw new Error(payload.error || 'OMDown gagal memproses URL');
    return payload as T;
  }
  async stats(): Promise<Stats> { return this.callAction<Stats>(ACTIONS.stats, []); }
  async resolve(mediaUrl: string, platform?: string): Promise<MediaResult> {
    const name = platform ?? detectPlatform(mediaUrl);
    const response = await this.callAction<{ data: MediaResult }>(ACTIONS.resolve, [mediaUrl, name, this.locale]);
    const data = response.data;
    const abs = (u?: string) => u ? new URL(u, this.baseUrl).href : undefined;
    data.thumbnailUrl = abs(data.thumbnailUrl);
    data.previewUrl = abs(data.previewUrl);
    data.authorAvatar = abs(data.authorAvatar);
    data.formats = (data.formats ?? []).map((f) => ({ ...f, downloadUrl: abs(f.downloadUrl) ?? '' }));
    return data;
  }
}

export async function omdown(platform: string, input: unknown): Promise<MediaResult> {
  const raw = String(input ?? '').trim();
  if (!raw) throw Object.assign(new Error('Parameter "url" wajib diisi'), { status: 400, code: 'INVALID_URL' });
  let url: URL;
  try { url = new URL(raw); } catch { throw Object.assign(new Error('URL tidak valid'), { status: 400, code: 'INVALID_URL' }); }
  const allowed: Record<string, string[]> = {
    tiktok: ['tiktok.com'], instagram: ['instagram.com'], facebook: ['facebook.com','fb.watch'],
    snackvideo: ['snackvideo.com'], pinedrama: ['tiktok.com'], kuaishou: ['kuaishou.com','gifshow.com'],
    rednote: ['xiaohongshu.com','xhslink.com'], youtube: ['youtube.com','youtu.be'],
    threads: ['threads.net','threads.com'], capcut: ['capcut.com'], spotify: ['spotify.com'],
    twitter: ['x.com','twitter.com'], mangadex: ['mangadex.org'], duoyin: ['douyin.com'],
  };
  if (!['http:','https:'].includes(url.protocol) || !allowed[platform]?.some((h) => url.hostname === h || url.hostname.endsWith(`.${h}`))) {
    throw Object.assign(new Error(`URL bukan berasal dari ${platform}`), { status: 400, code: 'PLATFORM_MISMATCH' });
  }
  const labels: Record<string, string> = {
    tiktok: 'TikTok', instagram: 'Instagram', facebook: 'Facebook', snackvideo: 'SnackVideo',
    pinedrama: 'PineDrama', kuaishou: 'Kuaishou', rednote: 'RedNote', youtube: 'YouTube',
    threads: 'Threads', capcut: 'CapCut', spotify: 'Spotify', twitter: 'X',
    mangadex: 'MangaDex', duoyin: 'Douyin',
  };
  return new OmdownScraper({ locale: 'id', timeoutMs: 25_000 }).resolve(url.href, labels[platform] ?? platform);
}
export default OmdownScraper;
