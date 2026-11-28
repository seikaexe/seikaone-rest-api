import * as tiktok from '../scrape/tiktok.js';

// GET /api/v1/tiktok/downloader?url=...&hd=1
export async function downloadHandler(req, res) {
  const src = req.query ?? {};
  const hdRaw = src.hd;
  const hd = hdRaw === undefined ? true : !['0', 'false', 'no', false, 0].includes(hdRaw);
  const data = await tiktok.download(src.url, { hd });
  res.json({ success: true, ...data });
}
