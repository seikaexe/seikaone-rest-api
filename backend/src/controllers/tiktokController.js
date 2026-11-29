import * as tiktok from '../scrape/tiktok.js';

// GET /api/v1/tiktok/downloader?url=...
export async function downloadHandler(req, res) {
  const data = await tiktok.download((req.query ?? {}).url);
  res.json({ success: true, ...data });
}
