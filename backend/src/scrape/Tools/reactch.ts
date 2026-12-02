// Kirim reaksi ke postingan saluran WhatsApp lewat API publik, tanpa library bot.
import { AppError } from '../../services/errors.ts';

const API_URL = 'https://apis.davidcyriltech.my.id/tools/wareact';
const UA = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 Chrome/154.0.0.0 Mobile Safari/537.36';

export function normalizePostLink(raw: unknown): string {
  let url: URL;
  try { url = new URL(String(raw ?? '').trim()); } catch { throw new AppError(400, 'INVALID_URL', 'URL postingan WhatsApp tidak valid'); }
  const host = url.hostname.replace(/^www\./i, '').toLowerCase();
  if (host !== 'whatsapp.com') throw new AppError(400, 'INVALID_URL', 'Domain harus whatsapp.com');
  const match = url.pathname.match(/^\/channel\/([^/]+)\/(\d+)\/?$/);
  if (!match) throw new AppError(400, 'INVALID_URL', 'Format link harus https://whatsapp.com/channel/<channelId>/<postId>');
  return `https://whatsapp.com/channel/${match[1]}/${match[2]}`;
}

export async function sendReaction({ url, emoji }: { url: string; emoji?: string }) {
  const target = normalizePostLink(url);
  const params = new URLSearchParams({ url: target, emoji: String(emoji ?? '').trim() || '❤️' });
  let res: Response;
  try {
    res = await fetch(`${API_URL}?${params}`, {
      headers: { 'user-agent': UA, Referer: 'https://wa.dclabs.my.id/', Accept: 'application/json' },
      signal: AbortSignal.timeout(30_000),
    });
  } catch {
    throw new AppError(502, 'REACT_FAILED', 'Layanan reaksi WhatsApp tidak bisa dihubungi, coba lagi nanti');
  }
  const data = await res.json().catch(() => null) as Record<string, unknown> | null;
  if (!res.ok || !data || data.success !== true) {
    const message = data && typeof data.message === 'string' ? data.message : 'Layanan reaksi WhatsApp menolak permintaan';
    throw new AppError(502, 'REACT_FAILED', message);
  }
  return data;
}
