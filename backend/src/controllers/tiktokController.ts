import type { Request, Response } from 'express';
import * as tiktok from '../scrape/tiktok.ts';

// GET /api/v1/tiktok/downloader?url=...
export async function downloadHandler(req: Request, res: Response) {
  const result = await tiktok.resolveTikTok(String((req.query ?? {}).url ?? ''));
  const video = result.formats.find((format) => format.type === 'video');
  const audio = result.formats.find((format) => format.type === 'audio');
  const images = result.formats.filter((format) => format.type === 'image').map((format) => format.url);
  // `media` mempertahankan kompatibilitas respons API lama; `formats` menyediakan daftar kualitas baru.
  res.json({
    success: true,
    source: tiktok.normalizeUrl(String((req.query ?? {}).url ?? '')),
    ...result,
    type: images.length ? 'image' : 'video',
    media: {
      video: video?.url ?? null,
      videoWatermark: null,
      images,
      audio: audio?.url ?? null,
    },
  });
}
