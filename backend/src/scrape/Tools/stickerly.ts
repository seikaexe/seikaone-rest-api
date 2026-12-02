// Scraper Sticker.ly: cari sticker pack dan ambil seluruh stiker dari satu pack
const USER_AGENT = 'androidapp.stickerly/2.16.0 (Linux; U; Android 13; en_US; Pixel 7)';
const BASE_URL = 'http://api.sticker.ly';
const URL_REGEX = /sticker\.ly\/s\/([A-Za-z0-9]+)/i;
const ID_REGEX = /^[A-Za-z0-9]{5,10}$/;

export interface StickerPackSummary { packId: string; name: string; authorName: string; count: number; isAnimated: boolean; shareUrl: string; thumbnailUrl: string }
export interface StickerPack { packId: string; name: string; authorName: string; isAnimated: boolean; totalStickers: number; stickers: { fileName: string; url: string; isAnimated: boolean }[] }

export function extractPackId(input: unknown): string | null {
  if (!input) return null;
  const str = String(input).trim();
  const match = str.match(URL_REGEX);
  if (match?.[1]) return match[1];
  return ID_REGEX.test(str) ? str : null;
}

export async function search(keyword: string, { size = 15 }: { size?: number } = {}): Promise<StickerPackSummary[]> {
  const q = String(keyword ?? '').trim();
  if (!q) throw new TypeError('Kata kunci pencarian wajib diisi');

  const res = await fetch(`${BASE_URL}/v2/stickerPack/search`, {
    method: 'POST',
    headers: { 'User-Agent': USER_AGENT, 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ keyword: q, size: Math.min(Math.max(1, size), 50) }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}: gagal menghubungi server Sticker.ly`);

  const data = (await res.json()) as Record<string, any>;
  const packs: any[] | undefined = data?.result?.stickerPacks;
  if (!Array.isArray(packs) || packs.length === 0) return [];

  return packs.map((p) => {
    const firstFile = Array.isArray(p.resourceFiles) && p.resourceFiles[0] ? p.resourceFiles[0] : '';
    const prefix = p.resourceUrlPrefix || '';
    return {
      packId: p.packId,
      name: p.name || 'Sticker Pack',
      authorName: p.authorName || p.owner || '-',
      count: p.resourceFiles?.length || 0,
      isAnimated: Boolean(p.animated || p.isAnimated),
      shareUrl: p.shareUrl || `https://sticker.ly/s/${p.packId}`,
      thumbnailUrl: prefix && firstFile ? `${prefix}${firstFile}` : '',
    };
  });
}

export async function getPack(packIdOrUrl: string): Promise<StickerPack> {
  const packId = extractPackId(packIdOrUrl);
  if (!packId) throw new Error('Pack ID atau URL Sticker.ly tidak valid');

  const res = await fetch(`${BASE_URL}/v3.1/stickerPack/${packId.toUpperCase()}`, {
    headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}: gagal mengambil detail pack`);

  const data = (await res.json()) as Record<string, any>;
  const result = data?.result;
  if (!result || !Array.isArray(result.stickers)) throw new Error(String(data?.error?.errorMessage || 'Pack tidak ditemukan atau kosong'));

  const prefix = result.resourceUrlPrefix || '';
  const stickers = (result.stickers as any[]).map((s) => ({ fileName: s.fileName as string, url: `${prefix}${s.fileName}`, isAnimated: Boolean(s.isAnimated || s.animated) }));
  return { packId, name: result.name || 'Sticker Pack', authorName: result.authorName || '-', isAnimated: Boolean(result.animated || result.isAnimated), totalStickers: stickers.length, stickers };
}

export default { search, getPack, extractPackId };
