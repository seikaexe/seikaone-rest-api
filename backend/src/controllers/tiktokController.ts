import type { Request, Response } from 'express';
import * as tiktok from '../scrape/tiktok.ts';

// GET /api/v1/tiktok/downloader?url=...
export async function downloadHandler(req: Request, res: Response) {
  const data = await tiktok.download((req.query ?? {}).url);
  res.json({ success: true, ...data });
}
