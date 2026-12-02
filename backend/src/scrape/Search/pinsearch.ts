// Scraper pencarian Pinterest (tanpa API key): sesi cookie lalu BaseSearchResource
import https from 'node:https';
import type { IncomingHttpHeaders } from 'node:http';

const CONFIG = Object.freeze({
  host: 'www.pinterest.com',
  origin: 'https://www.pinterest.com',
  timeout: 30_000,
  pageSize: 25,
  userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/154.0.0.0 Safari/537.36',
});

const HEADERS = {
  base: { 'user-agent': CONFIG.userAgent, 'accept-language': 'en-US,en;q=0.9' },
  html: { accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8' },
  api: {
    accept: 'application/json, text/javascript, */*, q=0.01',
    'x-requested-with': 'XMLHttpRequest',
    'x-pinterest-appstate': 'active',
    'x-pinterest-pws-handler': 'www/search/[scope].js',
  },
} as const;

type Cookies = Record<string, string>;
interface PinterestResponse { status: number; headers: IncomingHttpHeaders; body: string }
export interface Pin { id: string | null; title: string | null; description: string | null; url: string | null; image: string | null }
export interface PinSearchResult { success: true; query: string; total: number; data: Pin[] }

function requestPinterest(path: string, headers: Record<string, string> = {}): Promise<PinterestResponse> {
  return new Promise((resolve, reject) => {
    const request = https.request({ hostname: CONFIG.host, path, method: 'GET', timeout: CONFIG.timeout, headers: { ...HEADERS.base, ...headers } }, (response) => {
      let body = '';
      response.setEncoding('utf8');
      response.on('data', (chunk: string) => { body += chunk; });
      response.on('end', () => resolve({ status: response.statusCode ?? 0, headers: response.headers, body }));
    });
    request.on('error', reject);
    request.on('timeout', () => request.destroy(new Error('Request timeout')));
    request.end();
  });
}

function extractCookies(header: string | string[] | undefined): Cookies {
  const list = Array.isArray(header) ? header : header ? [header] : [];
  const result: Cookies = {};
  for (const cookie of list) {
    const entry = String(cookie).split(';', 1)[0] ?? '';
    const separator = entry.indexOf('=');
    if (separator < 1) continue;
    const name = entry.slice(0, separator).trim();
    if (name) result[name] = entry.slice(separator + 1).trim();
  }
  return result;
}

const formatCookies = (cookies: Cookies) => Object.entries(cookies).map(([name, value]) => `${name}=${value}`).join('; ');

function assertResponse(response: PinterestResponse, label: string, accepted = 400): void {
  if (response.status < 200 || response.status >= accepted) throw new Error(`${label}: HTTP ${response.status}`);
}

const createSearchPath = (keyword: string) => `/search/pins/?q=${encodeURIComponent(keyword)}&rs=typed`;

function createApiPath(keyword: string, sourcePath: string): string {
  const payload = { options: { query: keyword, scope: 'pins', page_size: CONFIG.pageSize, rs: 'typed', appliedProductFilters: '---' }, context: {} };
  const params = new URLSearchParams({ source_url: sourcePath, data: JSON.stringify(payload), _: String(Date.now()) });
  return `/resource/BaseSearchResource/get/?${params}`;
}

async function initializeSession(): Promise<Cookies> {
  const response = await requestPinterest('/', { ...HEADERS.html });
  assertResponse(response, 'Pinterest homepage error');
  return extractCookies(response.headers['set-cookie']);
}

async function loadSearchPage(sourcePath: string, cookies: Cookies): Promise<Cookies> {
  const response = await requestPinterest(sourcePath, { ...HEADERS.html, referer: `${CONFIG.origin}/`, cookie: formatCookies(cookies) });
  assertResponse(response, 'Pinterest search page error');
  return { ...cookies, ...extractCookies(response.headers['set-cookie']) };
}

function parsePin(pin: Record<string, any>): Pin {
  const id: string | null = pin.id ?? null;
  return {
    id,
    title: pin.title || pin.grid_title || null,
    description: pin.description || null,
    url: id ? `${CONFIG.origin}/pin/${id}/` : null,
    image: pin.images?.['474x']?.url ?? pin.images?.['236x']?.url ?? null,
  };
}

function parseSearchResponse(body: string): Record<string, any>[] {
  let response: any;
  try { response = JSON.parse(body); } catch { throw new Error('Pinterest mengembalikan respons JSON yang tidak valid'); }
  const pins = response?.resource_response?.data?.results;
  if (!Array.isArray(pins)) throw new Error('Respons Pinterest tidak memiliki data pin yang valid');
  return pins as Record<string, any>[];
}

export async function searchPins(keyword: string, limit = 25): Promise<PinSearchResult> {
  if (typeof keyword !== 'string' || !keyword.trim()) throw new Error('Kata kunci pencarian tidak boleh kosong');
  if (!Number.isInteger(limit) || limit < 1) throw new Error('Limit harus berupa angka minimal 1');

  const query = keyword.trim();
  const sourcePath = createSearchPath(query);
  const cookies = await loadSearchPage(sourcePath, await initializeSession());
  const response = await requestPinterest(createApiPath(query, sourcePath), {
    ...HEADERS.api,
    referer: `${CONFIG.origin}${sourcePath}`,
    cookie: formatCookies(cookies),
    'x-csrftoken': cookies.csrftoken || '',
    'x-pinterest-source-url': sourcePath,
  });
  if (response.status !== 200) throw new Error(`Pinterest API error: HTTP ${response.status}`);

  const data = parseSearchResponse(response.body).slice(0, limit).map(parsePin);
  return { success: true, query, total: data.length, data };
}

export default searchPins;
