import type { Request, Response } from 'express';
import { OmdownScraper } from '../scrape/omdown.ts';
import { AppError } from '../services/errors.ts';

const allowedHosts: Record<string, string[]> = {
  instagram: ['instagram.com'], facebook: ['facebook.com', 'fb.watch'], snackvideo: ['snackvideo.com'],
  pinedrama: ['tiktok.com'], kuaishou: ['kuaishou.com', 'gifshow.com'], rednote: ['xiaohongshu.com', 'xhslink.com'],
  youtube: ['youtube.com', 'youtu.be'], threads: ['threads.net'], capcut: ['capcut.com'],
  spotify: ['spotify.com'], twitter: ['x.com', 'twitter.com'], mangadex: ['mangadex.org'],
  duoyin: ['douyin.com'], tiktok: ['tiktok.com'],
};
const platformNames: Record<string, string> = {
  instagram: 'Instagram', facebook: 'Facebook', snackvideo: 'SnackVideo', pinedrama: 'PineDrama',
  kuaishou: 'Kuaishou', rednote: 'RedNote', youtube: 'YouTube', threads: 'Threads', capcut: 'CapCut',
  spotify: 'Spotify', twitter: 'X', mangadex: 'MangaDex', duoyin: 'Douyin', tiktok: 'TikTok',
};

export async function downloadHandler(req: Request, res: Response) {
  const slug = String(req.path.split('/')[1] || '').toLowerCase();
  const raw = String(req.query.url ?? '').trim();
  if (!raw || raw.length > 2048) throw new AppError(400, 'INVALID_URL', 'Parameter url wajib diisi dan maksimal 2048 karakter');
  let parsed: URL;
  try { parsed = new URL(raw); } catch { throw new AppError(400, 'INVALID_URL', 'URL tidak valid'); }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') throw new AppError(400, 'INVALID_URL', 'URL harus menggunakan HTTP atau HTTPS');
  const hosts = allowedHosts[slug] ?? [];
  if (!hosts.some((host) => parsed.hostname === host || parsed.hostname.endsWith(`.${host}`))) {
    throw new AppError(400, 'PLATFORM_MISMATCH', `URL bukan berasal dari ${platformNames[slug] ?? slug}`);
  }
  try {
    const scraper = new OmdownScraper({ baseUrl: 'https://www.omdown.site', locale: 'id', timeoutMs: 25_000, delayMs: 350 });
    const result = await scraper.resolve(parsed.href, platformNames[slug]);
    res.json({ success: true, ...result, platform: platformNames[slug], source: parsed.href });
  } catch (error) {
    console.error(`[downloader:${slug}]`, error instanceof Error ? error.message : 'unknown provider error');
    throw new AppError(502, 'DOWNLOADER_PROVIDER_ERROR', 'Provider downloader sedang tidak dapat memproses tautan ini, coba lagi nanti');
  }
}
