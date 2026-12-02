// Scraper MediaFire: membaca halaman file publik lalu mengambil tautan unduhan langsung
const USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

export interface MediafireResult {
  title: string;
  filename: string;
  size: string;
  downloads: { type: 'file'; quality: string; url: string }[];
}

export function normalizeUrl(input: unknown): string {
  if (!input || typeof input !== 'string') return '';
  const found = input.match(/https?:\/\/[^\s]+/i);
  let address = found ? found[0].replace(/[)\]},]+$/, '') : input.trim();
  if (!/^https?:\/\//i.test(address)) address = `https://${address}`;
  return address;
}

const decode = (s: string) => s.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').trim();
const attr = (html: string, re: RegExp) => { const m = html.match(re); return m?.[1] ? decode(m[1]) : undefined; };

export async function mediafire(input: string): Promise<MediafireResult> {
  const pageUrl = normalizeUrl(input);
  if (!pageUrl) throw new Error('URL MediaFire tidak boleh kosong');
  if (!/^https?:\/\/(?:[a-z0-9-]+\.)*mediafire\.com\//i.test(pageUrl)) throw new Error('URL bukan berasal dari MediaFire');

  const res = await fetch(pageUrl, {
    headers: { 'User-Agent': USER_AGENT, Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8', 'Accept-Language': 'en-US,en;q=0.9' },
    redirect: 'follow',
    signal: AbortSignal.timeout(30_000),
  });
  if (res.status === 404) throw new Error('File MediaFire tidak ditemukan atau sudah dihapus');
  if (!res.ok) throw new Error(`HTTP ${res.status}: gagal membuka halaman MediaFire`);
  const html = await res.text();
  if (html.includes('error.php?errno=')) throw new Error('File MediaFire tidak ditemukan atau sudah dihapus');

  const button = attr(html, /id=["']downloadButton["'][^>]*?href=["']([^"']+)["']/i) ?? attr(html, /href=["']([^"']+)["'][^>]*?id=["']downloadButton["']/i);
  const direct = attr(html, /href=["'](https?:\/\/download\d*\.mediafire\.com\/[^"']+)["']/i);
  const ariaTag = html.match(/<a[^>]*aria-label=["']Download file[^"']*["'][^>]*>/i)?.[0] ?? '';
  const ariaLink = attr(ariaTag, /href=["']([^"']+)["']/i);
  const ariaName = attr(ariaTag, /aria-label=["']([^"']+)["']/i)?.replace(/^Download file\s*/i, '').trim();

  const downloadUrl = [button, direct, ariaLink].find((link) => /^https?:\/\//i.test(link ?? ''));
  if (!downloadUrl) throw new Error('Link download tidak ditemukan, halaman mungkin berubah atau memerlukan verifikasi');

  const metaName = attr(html, /<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']*)["']/i);
  const listName = attr(html, /class=["'][^"']*filename[^"']*["'][^>]*>([^<]+)</i);
  const filename = listName || ariaName || metaName || 'MediaFire File';
  const size = attr(html, /File size:\s*<span>([^<]+)<\/span>/i) ?? html.match(/\(([\d.]+\s*(?:MB|GB|KB|B))\)/i)?.[1] ?? 'Unknown';

  return { title: filename, filename, size, downloads: [{ type: 'file', quality: 'Direct Download', url: downloadUrl }] };
}
