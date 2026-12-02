// Scraper SoundCloud: client_id dinamis dari aset web, resolve track lewat API v2, ambil stream progressive MP3
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';
const FALLBACK_CLIENT_ID = '39AVoiZVrdvJEMFLH8T0c5WGshQaAPRJ';

const get = (url: string, timeout = 20_000) => fetch(url, { headers: { 'User-Agent': UA, Accept: '*/*' }, signal: AbortSignal.timeout(timeout) });

export interface SoundCloudResult {
  id: number;
  title: string;
  artist: string | null;
  artwork: string | null;
  durationMs: number;
  plays: number | null;
  permalink: string;
  audio: { quality: string; format: string; url: string } | null;
}

let cachedClientId: { id: string; at: number } | null = null;

export async function getSoundCloudClientId(): Promise<string> {
  if (cachedClientId && Date.now() - cachedClientId.at < 6 * 3_600_000) return cachedClientId.id;
  try {
    const html = await (await get('https://soundcloud.com')).text();
    const scripts = [...new Set(html.match(/https:\/\/a-v2\.sndcdn\.com\/assets\/[a-zA-Z0-9_-]+\.js/g) ?? [])];
    for (const s of scripts.slice(-6)) {
      const js = await (await get(s)).text();
      const m = js.match(/client_id[:=]["']([a-zA-Z0-9]{32})["']/);
      if (m?.[1]) { cachedClientId = { id: m[1], at: Date.now() }; return m[1]; }
    }
  } catch { /* pakai client_id cadangan */ }
  return FALLBACK_CLIENT_ID;
}

export async function resolveTrack(url: string, clientId: string): Promise<Record<string, any>> {
  const cleanUrl = url.replace('m.soundcloud.com', 'soundcloud.com');
  const res = await get(`https://api-v2.soundcloud.com/resolve?${new URLSearchParams({ url: cleanUrl, client_id: clientId })}`);
  if (!res.ok) throw new Error(`HTTP ${res.status}: track SoundCloud tidak ditemukan`);
  return (await res.json()) as Record<string, any>;
}

export async function soundcloud(url: string): Promise<SoundCloudResult> {
  const clientId = await getSoundCloudClientId();
  const track = await resolveTrack(url, clientId);
  if (track.kind !== 'track') throw new Error('Tautan bukan sebuah track SoundCloud');

  const transcodings: any[] = track.media?.transcodings ?? [];
  const progressive = transcodings.find((t) => t.format?.protocol === 'progressive');
  let audio: SoundCloudResult['audio'] = null;
  if (progressive?.url) {
    const params = new URLSearchParams({ client_id: clientId });
    if (track.track_authorization) params.set('track_authorization', track.track_authorization);
    const res = await get(`${progressive.url}?${params}`);
    const data = (await res.json().catch(() => null)) as { url?: string } | null;
    if (data?.url) audio = { quality: String(progressive.quality || 'sq'), format: 'MP3', url: data.url };
  }
  return {
    id: track.id,
    title: track.title,
    artist: track.user?.username ?? null,
    artwork: track.artwork_url ? String(track.artwork_url).replace('-large', '-t500x500') : null,
    durationMs: Number(track.duration) || 0,
    plays: track.playback_count ?? null,
    permalink: track.permalink_url,
    audio,
  };
}
