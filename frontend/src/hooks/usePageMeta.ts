import { useEffect } from 'react';

const setMeta = (selector: string, value: string) => document.querySelector(selector)?.setAttribute('content', value);

export function usePageMeta(title: string, description?: string) {
  useEffect(() => {
    const full = `${title}, Seika One`;
    document.title = full;
    setMeta('meta[property="og:title"]', full);
    setMeta('meta[name="twitter:title"]', full);
    setMeta('meta[property="og:url"]', `${window.location.origin}${window.location.pathname}`);
    if (description) {
      setMeta('meta[name="description"]', description);
      setMeta('meta[property="og:description"]', description);
      setMeta('meta[name="twitter:description"]', description);
    }
  }, [title, description]);
}
