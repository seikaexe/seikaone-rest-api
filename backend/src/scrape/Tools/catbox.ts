// Unggah berkas publik ke Catbox lewat URL, tanpa membaca file lokal.
import { AppError } from '../../services/errors.ts';
import { publicUrl, UA } from '../lib/fetch.ts';

const UPLOAD_URL = 'https://catbox.moe/user/api.php';

export async function catboxUpload({ url, userhash }: { url: string; userhash?: string }) {
  const source = await publicUrl(url);
  const form = new FormData();
  form.append('reqtype', 'urlupload');
  form.append('userhash', String(userhash ?? '').trim());
  form.append('url', source.toString());
  let res: Response;
  try {
    res = await fetch(UPLOAD_URL, {
      method: 'POST', body: form, signal: AbortSignal.timeout(90_000),
      headers: { 'user-agent': UA, Origin: 'https://catbox.moe', Referer: 'https://catbox.moe/' },
    });
  } catch {
    throw new AppError(502, 'CATBOX_FAILED', 'Catbox tidak bisa dihubungi, coba lagi nanti');
  }
  const text = (await res.text()).trim();
  if (!res.ok || !/^https?:\/\/\S+$/i.test(text)) throw new AppError(502, 'CATBOX_FAILED', text.slice(0, 200) || 'Catbox menolak unggahan');
  return { success: true, url: text, sourceUrl: source.toString() };
}
