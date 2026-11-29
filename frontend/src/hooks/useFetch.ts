import { useCallback, useEffect, useRef, useState } from 'react';

interface State<T> { data: T | null; error: Error | null; loading: boolean }
interface Options { /** Ambil ulang data tiap N milidetik (realtime), tanpa menampilkan loading lagi */ refreshMs?: number }

export function useFetch<T>(fn: (signal: AbortSignal) => Promise<T>, deps: unknown[] = [], opts: Options = {}) {
  const [state, setState] = useState<State<T>>({ data: null, error: null, loading: true });
  const [tick, setTick] = useState(0);
  const fnRef = useRef(fn);
  fnRef.current = fn;

  useEffect(() => {
    const ctrl = new AbortController();
    setState((s) => ({ ...s, loading: true, error: null }));
    fn(ctrl.signal)
      .then((data) => !ctrl.signal.aborted && setState({ data, error: null, loading: false }))
      .catch((error: Error) => !ctrl.signal.aborted && setState({ data: null, error, loading: false }));
    return () => ctrl.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick]);

  // Refresh senyap: data lama tetap tampil, gagal sesaat tidak menghapus data
  useEffect(() => {
    if (!opts.refreshMs) return;
    let ctrl: AbortController | null = null;
    const id = setInterval(() => {
      if (document.hidden) return;
      ctrl?.abort();
      ctrl = new AbortController();
      const c = ctrl;
      fnRef.current(c.signal)
        .then((data) => !c.signal.aborted && setState({ data, error: null, loading: false }))
        .catch(() => {});
    }, opts.refreshMs);
    return () => { clearInterval(id); ctrl?.abort(); };
  }, [opts.refreshMs]);

  const retry = useCallback(() => setTick((t) => t + 1), []);
  return { ...state, retry };
}
