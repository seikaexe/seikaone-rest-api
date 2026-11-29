import { useEffect } from 'react';

const DESCRIPTION = 'REST API dengan manajemen API key, dashboard, dan request log, free plan 200 request/hari';
const setMeta = (selector: string, value: string) => document.querySelector(selector)?.setAttribute('content', value);

// Judul preview: SEIKA ONE ─ REST API PLATFORM ( halaman ), deskripsi tetap sama di semua halaman
export function usePageMeta(title: string, _description?: string) {
  useEffect(() => {
    const full = `SEIKA ONE ─ REST API PLATFORM ( ${title} )`;
    document.title = full;
    setMeta('meta[property="og:title"]', full);
    setMeta('meta[name="twitter:title"]', full);
    setMeta('meta[property="og:url"]', `${window.location.origin}${window.location.pathname}`);
    setMeta('meta[name="description"]', DESCRIPTION);
    setMeta('meta[property="og:description"]', DESCRIPTION);
    setMeta('meta[name="twitter:description"]', DESCRIPTION);
  }, [title]);
}
