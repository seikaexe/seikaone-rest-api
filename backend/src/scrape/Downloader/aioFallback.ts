// Resolver endpoint /aio/downloader: aio.ts (Owens AIO) lebih dulu, lalu fallback VideoDownloadTools, GetDL, dan Vidssave
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { webcrypto } from 'node:crypto';
import { AppError } from '../../services/errors.ts';
import { owensAio } from './aio.ts';

type Json = Record<string, any>;
type MediaOption = { quality: string | null; format: string | null; type: string; size: number | null; url: string };
type Resolved = { provider: string; platform: string | null; title: string | null; thumbnail: string | null; media: MediaOption[]; raw?: unknown };

const UA = 'Mozilla/5.0 (Linux; Android 13; Mobile) AppleWebKit/537.36 Chrome/124.0.0.0 Mobile Safari/537.36';
const REQUEST_TIMEOUT = 45_000;

function privateIp(address: string): boolean {
  const v = isIP(address);
  if (v === 4) {
    const p = address.split('.').map(Number);
    return p[0] === 0 || p[0] === 10 || p[0] === 127 || p[0] >= 224 ||
      (p[0] === 169 && p[1] === 254) || (p[0] === 172 && p[1] >= 16 && p[1] <= 31) ||
      (p[0] === 192 && p[1] === 168) || (p[0] === 100 && p[1] >= 64 && p[1] <= 127);
  }
  if (v === 6) {
    const a = address.toLowerCase();
    return a === '::' || a === '::1' || a.startsWith('fc') || a.startsWith('fd') || a.startsWith('fe80:') ||
      a.startsWith('::ffff:127.') || a.startsWith('::ffff:10.') || a.startsWith('::ffff:192.168.');
  }
  return true;
}

async function validateUrl(raw: string): Promise<URL> {
  if (!raw || raw.length > 2048) throw new AppError(400, 'INVALID_URL', 'Parameter url wajib diisi dan maksimal 2048 karakter');
  let u: URL;
  try { u = new URL(raw); } catch { throw new AppError(400, 'INVALID_URL', 'URL tidak valid'); }
  if (!['http:', 'https:'].includes(u.protocol) || u.username || u.password) throw new AppError(400, 'INVALID_URL', 'URL harus HTTP/HTTPS tanpa kredensial');
  const host = u.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (!host || host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local')) throw new AppError(400, 'INVALID_URL', 'Host lokal tidak diizinkan');
  if (isIP(host)) {
    if (privateIp(host)) throw new AppError(400, 'INVALID_URL', 'Alamat IP privat tidak diizinkan');
  } else {
    let addresses: { address: string }[];
    try { addresses = await lookup(host, { all: true, verbatim: true }); }
    catch { throw new AppError(400, 'INVALID_URL', 'Host URL tidak dapat ditemukan'); }
    if (!addresses.length || addresses.some(x => privateIp(x.address))) throw new AppError(400, 'INVALID_URL', 'Host URL mengarah ke jaringan privat');
  }
  u.hash = '';
  return u;
}

async function request(url: string, init: RequestInit = {}, timeout = REQUEST_TIMEOUT): Promise<Response> {
  return fetch(url, { ...init, redirect: 'follow', headers: { 'user-agent': UA, accept: 'application/json,text/plain,*/*', ...(init.headers || {}) }, signal: AbortSignal.timeout(timeout) });
}
function platformName(url: string): string | null {
  const h = new URL(url).hostname.toLowerCase().replace(/^www\./, '');
  const map: Record<string, string> = {
    'youtube.com': 'YouTube', 'youtu.be': 'YouTube', 'instagram.com': 'Instagram', 'tiktok.com': 'TikTok',
    'facebook.com': 'Facebook', 'fb.watch': 'Facebook', 'x.com': 'Twitter/X', 'twitter.com': 'Twitter/X',
    'vimeo.com': 'Vimeo', 'dailymotion.com': 'Dailymotion', 'dai.ly': 'Dailymotion', 'pinterest.com': 'Pinterest',
    'reddit.com': 'Reddit', 'redd.it': 'Reddit', 'threads.net': 'Threads', 'threads.com': 'Threads', 'twitch.tv': 'Twitch',
    'soundcloud.com': 'SoundCloud', 'bilibili.com': 'Bilibili', 'b23.tv': 'Bilibili', 'snapchat.com': 'Snapchat',
  };
  for (const [domain, name] of Object.entries(map)) if (h === domain || h.endsWith(`.${domain}`)) return name;
  return null;
}
function toMedia(items: any[]): MediaOption[] {
  return items.map((m: any) => {
    const url = String(m?.url || m?.link || m?.download_url || m?.download_url || '');
    const ext = String(m?.extension || m?.ext || m?.format || (() => { try { return new URL(url).pathname.split('.').pop(); } catch { return ''; } })()).toLowerCase();
    const raw = String(m?.type || m?.mediaType || '').toLowerCase();
    const type = /^(mp3|m4a|aac|opus|ogg|wav|flac)$/.test(ext) || raw.includes('audio') ? 'audio' : /^(jpg|jpeg|png|webp|bmp|heic|avif)$/.test(ext) ? 'image' : ext === 'gif' ? 'gif' : 'video';
    return { quality: String(m?.quality || m?.label || m?.resolution || m?.height || '') || null, format: ext.toUpperCase() || null, type, size: Number(m?.size || m?.filesize || m?.fileSize) || null, url };
  }).filter(x => /^https?:\/\//i.test(x.url));
}
function jsonFromText(text: string): Json | null {
  try { return JSON.parse(text) as Json; } catch {
    const match = text.match(/\{[\s\S]*\}/);
    if (match) { try { return JSON.parse(match[0]) as Json; } catch { /* ignore */ } }
    return null;
  }
}

// Provider 1: VideoDownloadTools
async function videoDownloadTools(url: string): Promise<Resolved> {
  const home = await request('https://www.videodownloadertools.com/', { headers: { accept: 'text/html' } });
  if (!home.ok) throw new Error(`VideoDownloadTools homepage HTTP ${home.status}`);
  const body = new URLSearchParams({ url });
  const res = await request('https://www.videodownloadertools.com/fetch_api.php', {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded; charset=UTF-8', referer: 'https://www.videodownloadertools.com/', origin: 'https://www.videodownloadertools.com/', 'x-requested-with': 'XMLHttpRequest' }, body,
  });
  const data = jsonFromText(await res.text());
  if (!res.ok || !data) throw new Error(`VideoDownloadTools API HTTP ${res.status} atau respons bukan JSON`);
  const raw = data.medias || data.links || data.data || [];
  const media = toMedia(Array.isArray(raw) ? raw : []);
  if (!media.length) throw new Error(String(data.message || data.error || 'VideoDownloadTools tidak menemukan media'));
  return { provider: 'VideoDownloadTools', platform: platformName(url), title: data.title || null, thumbnail: data.thumbnail || data.picture || data.cover || null, media, raw: data };
}

// Provider 2: GetDL
async function getDl(url: string): Promise<Resolved> {
  const site = 'https://getdl.space';
  const sessionRes = await request(`${site}/api/session`, { headers: { referer: `${site}/en`, origin: site } }, 15_000);
  const session = jsonFromText(await sessionRes.text());
  const cookieHeader = sessionRes.headers.get('set-cookie') || '';
  const cookie = cookieHeader.split(/,(?=[^;]+=)/).map(v => v.trim()).find(v => /^getdl_sid=/i.test(v))?.split(';')[0];
  if (!sessionRes.ok || !session?.success || !session.sessionId || !cookie) throw new Error('GetDL gagal membuat sesi');
  const res = await request(`${site}/api/download`, {
    method: 'POST', headers: { 'content-type': 'application/json', origin: site, referer: `${site}/en`, cookie },
    body: JSON.stringify({ url, sessionId: session.sessionId }),
  });
  const payload = jsonFromText(await res.text());
  if (!res.ok || !payload?.success || !payload.data) throw new Error(String(payload?.error || payload?.code || `GetDL HTTP ${res.status}`));
  const d = payload.data;
  const downloads = Array.isArray(d.downloads) ? d.downloads : [];
  const media = toMedia(downloads.map((x: any) => ({ url: x.url, label: x.label, quality: x.quality, ext: x.ext, size: x.size })));
  if (!media.length) throw new Error('GetDL tidak mengembalikan tautan media');
  return { provider: 'GetDL', platform: d.platform || platformName(url), title: d.title || null, thumbnail: d.thumbnail || null, media, raw: d };
}

// Provider 3: Vidssave
const VS = { api: 'https://api.vidssave.com/api/downloader-api', auth: '4c9b7d21', svs: '20014', requestKey: '3VIw1f6wsq4IWzs_8FBDGD8hnVHABHrqU5XsAAic6Dw', responseKey: 'k4hksOfg-Hl7qzJ1EX34d7kQ6_K5A_tClP7jzqOGbVM', salt: '0fa23048626976c42dce53a8', saltField: 'sb630e8b3', timeField: 't37ae8b1a', payloadField: 'p011d8cb6' };
const enc = new TextEncoder(); const dec = new TextDecoder();
const b64 = (v: Uint8Array | string) => Buffer.from(v).toString('base64url');
const unb64 = (v: string) => new Uint8Array(Buffer.from(v, 'base64url'));
function aad(id: string, path: string, kind: string, counter = 0): Uint8Array {
  const raw = JSON.stringify(['svs2', VS.auth, VS.svs, id, path, kind, counter]);
  return enc.encode(raw.replace(/[<>&\u2028\u2029]/g, c => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`));
}
async function importAes(key: string) { return webcrypto.subtle.importKey('raw', unb64(key), 'AES-GCM', false, ['encrypt', 'decrypt']); }
async function vidssavePost(path: string, params: Json): Promise<{ json: Json; id: string; text: string; contentType: string }> {
  const idBytes = webcrypto.getRandomValues(new Uint8Array(16)); const id = b64(idBytes);
  const iv = webcrypto.getRandomValues(new Uint8Array(12));
  const inner = JSON.stringify({ [VS.payloadField]: b64(enc.encode(JSON.stringify({ domain: 'vidssave.com', siteDomain: 'my.vidssave.com', ...params }))), [VS.timeField]: Math.floor(Date.now() / 1000), [VS.saltField]: VS.salt });
  const key = await importAes(VS.requestKey);
  const cipher = new Uint8Array(await webcrypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: aad(id, path, 'request'), tagLength: 128 }, key, enc.encode(inner)));
  const packet = new Uint8Array(28 + cipher.length); packet.set(idBytes); packet.set(iv, 16); packet.set(cipher, 28);
  const response = await request(`${VS.api}${path}`, { method: 'POST', headers: { origin: 'https://mm.vidssave.com', referer: 'https://mm.vidssave.com/', 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ auth: VS.auth, svs: VS.svs, request: b64(packet) }) }, 30_000);
  const text = await response.text(); const contentType = response.headers.get('content-type') || ''; const json = jsonFromText(text);
  if (!response.ok || (!json && !contentType.includes('text/event-stream'))) throw new Error(`Vidssave ${path} HTTP ${response.status}`);
  return { json: json || {}, id, text, contentType };
}
async function vidssaveDecode(json: Json, id: string, path: string, counter = 0): Promise<Json> {
  if (typeof json.data !== 'string') return json;
  const raw = unb64(json.data); const key = await importAes(VS.responseKey);
  const plain = await webcrypto.subtle.decrypt({ name: 'AES-GCM', iv: raw.subarray(0, 12), additionalData: aad(id, path, 'response', counter), tagLength: 128 }, key, raw.subarray(12));
  const outer = JSON.parse(dec.decode(plain)) as Json;
  return JSON.parse(dec.decode(unb64(outer[VS.payloadField]))) as Json;
}
async function vidssaveCall(path: string, params: Json): Promise<Json> {
  const r = await vidssavePost(path, params); return vidssaveDecode(r.json, r.id, path);
}
async function resolveVidssaveResource(content: string): Promise<string | null> {
  const created = await vidssaveCall('/download/create', { request: content });
  if (created.status !== undefined && created.status !== 1) throw new Error(String(created.msg || 'Vidssave create gagal'));
  const data = created.data || created;
  if (data.download_link) return String(data.download_link);
  if (!data.task_id) throw new Error('Vidssave tidak mengembalikan task');
  for (let i = 0; i < 20; i++) {
    await new Promise(r => setTimeout(r, 1000));
    const p = await vidssavePost('/download/progress', { task_id: data.task_id });
    if (p.contentType.includes('text/event-stream')) {
      const events = p.text.split(/\r?\n\r?\n/).flatMap(block => block.split(/\r?\n/).filter(line => line.startsWith('data:')).map(line => line.slice(5).trim()).filter(Boolean));
      for (let j = 0; j < events.length; j++) {
        if (events[j] === '[DONE]') continue;
        const event = await vidssaveDecode(JSON.parse(events[j]) as Json, p.id, '/download/progress', j + 1);
        if (event.download_link) return String(event.download_link);
        if (event.status === 'failed') throw new Error(String(event.msg || 'Vidssave download gagal'));
      }
    } else {
      const event = await vidssaveDecode(p.json, p.id, '/download/progress');
      if (event.download_link) return String(event.download_link);
      if (event.status === 'failed') throw new Error(String(event.msg || 'Vidssave download gagal'));
    }
  }
  throw new Error('Vidssave progress timeout');
}
async function vidssave(url: string): Promise<Resolved> {
  const parsed = await vidssaveCall('/parse/link', { origin: 'source', link: url });
  if (parsed.status !== undefined && parsed.status !== 1) throw new Error(String(parsed.msg || 'Vidssave parse gagal'));
  if (!parsed.data) throw new Error('Vidssave tidak mengembalikan data');
  const d = parsed.data as Json; const resources: any[] = [];
  for (const r of Array.isArray(d.resources) ? d.resources : []) resources.push(r);
  for (const group of Array.isArray(d.media) ? d.media : []) for (const r of Array.isArray(group.resources) ? group.resources : []) resources.push(r);
  const media: MediaOption[] = [];
  for (const r of resources) {
    let link = r.download_url || null;
    if (!link && r.resource_content) link = await resolveVidssaveResource(String(r.resource_content));
    if (typeof link === 'string' && /^https?:\/\//i.test(link)) {
      const ext = String(r.format || '').toLowerCase(); const kind = String(r.type || '').toLowerCase();
      media.push({ quality: r.quality || null, format: ext.toUpperCase() || null, type: kind === 'audio' ? 'audio' : /^(jpg|jpeg|png|webp|gif|avif)$/.test(ext) || kind === 'picture' || kind === 'image' ? 'image' : 'video', size: Number(r.size) || null, url: link });
    }
  }
  if (!media.length) throw new Error('Vidssave tidak menemukan tautan media');
  return { provider: 'Vidssave', platform: d.platform || platformName(url), title: d.title || null, thumbnail: d.thumbnail || null, media, raw: d };
}

// Provider utama: aio.ts (Owens AIO)
async function owens(url: string): Promise<Resolved> {
  const r = await owensAio(url);
  const media: MediaOption[] = r.medias.filter((m) => /^https?:\/\//i.test(m.url)).map((m) => ({ quality: m.quality || null, format: String(m.ext || '').toUpperCase() || null, type: String(m.type || 'video').toLowerCase(), size: Number(m.size) || null, url: m.url }));
  if (!media.length) throw new Error('Owens AIO tidak mengembalikan tautan media');
  return { provider: 'OwensAIO', platform: platformName(url) ?? r.source, title: r.title, thumbnail: r.thumbnail, media };
}

export async function resolveAio(rawUrl: string): Promise<Record<string, unknown>> {
  const url = await validateUrl(rawUrl.trim());
  const providers: Array<[string, (value: string) => Promise<Resolved>]> = [
    ['OwensAIO', owens], ['VideoDownloadTools', videoDownloadTools], ['GetDL', getDl], ['Vidssave', vidssave],
  ];
  const failures: { provider: string; message: string }[] = [];
  for (const [name, resolve] of providers) {
    try {
      const result = await resolve(url.href);
      return {
        success: true, provider: result.provider, platform: result.platform, title: result.title, thumbnail: result.thumbnail,
        formats: result.media.map((m, i) => ({ index: i + 1, quality: m.quality, format: m.format, type: m.type, size: m.size, url: m.url })),
        fallbackUsed: failures.length > 0, attemptedProviders: [...failures.map((x) => x.provider), name],
      };
    } catch (error) {
      failures.push({ provider: name, message: error instanceof Error ? error.message : 'Provider error' });
    }
  }
  console.error('[aio:providers-failed]', failures.map((x) => `${x.provider}: ${x.message}`).join(' | '));
  throw new AppError(502, 'ALL_DOWNLOADER_PROVIDERS_FAILED', 'Semua provider downloader sedang gagal atau tidak mendukung tautan ini, coba lagi nanti');
}
