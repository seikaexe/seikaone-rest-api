import { useEffect, useMemo, useState } from 'react';
import { Activity, BookOpen, CheckCircle, ChevronDown, Layers } from 'lucide-react';
import { Link } from 'react-router-dom';
import { api, apiKeyStore } from '../services/api';
import { useFetch } from '../hooks/useFetch';
import { usePageMeta } from '../hooks/usePageMeta';
import { CodeBlock } from '../components/CodeBlock';
import { ErrorState, Loading, PageHead, StatCard, fmt } from '../components/ui';
import { SITE_URL } from '../config';
import type { EndpointDoc } from '../types';
import '../styles/docs.css';

type Tab = 'test' | 'curl' | 'nodejs' | 'python';
const TABS: Tab[] = ['test', 'curl', 'nodejs', 'python'];

// Parameter kosong dibuang agar default di server berlaku (mis. select/number opsional).
const filled = (ep: EndpointDoc, where: 'body' | 'query', vals: Record<string, string>) =>
  Object.fromEntries(ep.params.filter((p) => p.in === where && (vals[p.name] ?? '').trim() !== '').map((p) => [p.name, vals[p.name].trim()]));

const fullPath = (ep: EndpointDoc, vals: Record<string, string>) => {
  const qs = new URLSearchParams(filled(ep, 'query', vals)).toString();
  return qs ? `${ep.path}?${qs}` : ep.path;
};

function buildSnippet(tab: Exclude<Tab, 'test'>, ep: EndpointDoc, vals: Record<string, string>, key: string) {
  const url = `${SITE_URL}${fullPath(ep, vals)}`;
  const hasBody = ep.method === 'POST';
  const body = JSON.stringify(filled(ep, 'body', vals), null, 2);
  const k = key || 'YOUR_API_KEY';
  if (tab === 'curl') {
    return `curl -X ${ep.method} "${url}" \\\n  -H 'X-API-Key: ${k}'${hasBody ? ` \\\n  -H 'Content-Type: application/json' \\\n  -d '${body.replace(/\n\s*/g, ' ')}'` : ''}`;
  }
  if (tab === 'nodejs') {
    return `const res = await fetch('${url}', {\n  method: '${ep.method}',\n  headers: { 'Content-Type': 'application/json', 'X-API-Key': '${k}' },${hasBody ? `\n  body: JSON.stringify(${body}),` : ''}\n});\nconsole.log(await res.json());`;
  }
  return `import requests\n\nr = requests.${ep.method.toLowerCase()}(\n    '${url}',\n    headers={'X-API-Key': '${k}'},${hasBody ? `\n    json=${body},` : ''}\n)\nprint(r.json())`;
}

function Endpoint({ ep }: { ep: EndpointDoc }) {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<Tab>('test');
  const [key, setKey] = useState(() => apiKeyStore.get());
  useEffect(() => {
    const syncKey = () => setKey(apiKeyStore.get());
    syncKey();
    window.addEventListener('sakuraapis-key-updated', syncKey);
    window.addEventListener('storage', syncKey);
    return () => { window.removeEventListener('sakuraapis-key-updated', syncKey); window.removeEventListener('storage', syncKey); };
  }, []);
  const [vals, setVals] = useState<Record<string, string>>({});
  const [result, setResult] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);

  const run = async () => {
    setBusy(true);
    try {
      const body = filled(ep, 'body', vals);
      const res = await fetch(fullPath(ep, vals), {
        method: ep.method,
        headers: { 'Content-Type': 'application/json', 'X-API-Key': key },
        body: ep.method === 'POST' ? JSON.stringify(body) : undefined,
      });
      setResult(await res.json().catch(() => ({ status: res.status })));
    } catch (e) {
      setResult({ error: e instanceof Error ? e.message : 'Request gagal' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="dx-ep">
      <div className="dx-path"><span className={`badge badge-${ep.method.toLowerCase()}`}>{ep.method}</span>{ep.path}</div>
      <p>{ep.description}</p>
      <button className="btn btn-line btn-sm" onClick={() => setOpen(!open)}>{open ? 'Hide Details' : 'Show Details'}</button>
      {open && (
        <div className="dx-detail">
          <div className="dx-field">
            <label>API Key</label>
            <input type="password" value={key} readOnly placeholder="Belum ada API key" autoComplete="off" />
            {!key && <small className="muted">Belum ada API key, buat di <Link to="/dashboard">Dashboard</Link>; key akan terisi otomatis di sini</small>}
          </div>
          <span className="dx-label">Parameters</span>
          {ep.params.map((p) => (
            <div className="dx-field" key={p.name}>
              <label>{p.name} {p.required && <i>*</i>}</label>
              <input value={vals[p.name] ?? ''} placeholder={p.placeholder} onChange={(e) => setVals({ ...vals, [p.name]: e.target.value })} />
            </div>
          ))}
          <div className="dx-tabs" role="tablist">
            {TABS.map((t) => <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)}>{t.toUpperCase()}</button>)}
          </div>
          {tab === 'test'
            ? <button className="btn btn-dark btn-sm" onClick={run} disabled={busy || !key}>{busy ? 'Menjalankan…' : '▷ Run Test'}</button>
            : <CodeBlock lang={tab === 'curl' ? 'bash' : 'text'} label={tab} code={buildSnippet(tab, ep, vals, key)} />}
          <span className="dx-label">Response Sample</span>
          <CodeBlock lang="json" label="response_sample.json" code={JSON.stringify(result ?? ep.sample, null, 2)} />
        </div>
      )}
    </div>
  );
}

export default function Docs() {
  usePageMeta('Docs', 'Dokumentasi endpoint Seika One');
  const stats = useFetch((s) => api.stats(s), [], { refreshMs: 5000 });
  const docs = useFetch((s) => api.docs(s));
  const categories = useMemo(() => docs.data?.categories ?? [], [docs.data]);
  const data = stats.data;
  const [q, setQ] = useState('');
  const [openCat, setOpenCat] = useState<string | null>(null);

  const total = categories.reduce((n, c) => n + c.endpoints.length, 0);
  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    return categories
      .map((c) => ({ ...c, endpoints: c.endpoints.filter((e) => !s || `${e.path} ${e.description}`.toLowerCase().includes(s)) }))
      .filter((c) => c.endpoints.length > 0);
  }, [q, categories]);

  return (
    <section className="container section">
      <PageHead eyebrow="Overview" title="Docs" desc="Daftar endpoint dan cara memanggilnya dengan API key" />
      <div className="grid-2">
        <StatCard icon={<BookOpen size={16} />} label="Total Endpoints" value={fmt(total)} sub={`${categories.length} kategori`} />
        <StatCard icon={<Activity size={16} />} label="Total Request" value={fmt(data?.totalRequests)} sub="Seluruh request API" />
        <StatCard icon={<CheckCircle size={16} />} label="Success Rate" value={data?.successRate == null ? '—' : `${data.successRate}%`} sub="Tingkat keberhasilan" />
        <StatCard icon={<Layers size={16} />} label="Kategori" value={fmt(categories.length)} sub="Kelompok endpoint" />
      </div>
      <input className="dx-search" type="search" placeholder="Search endpoints..." value={q} onChange={(e) => setQ(e.target.value)} />
      {shown.map((c) => {
        const expanded = openCat === c.id || q.trim() !== '';
        return (
          <div className="dx-cat" key={c.id}>
            <button className="dx-cat-head" aria-expanded={expanded} onClick={() => setOpenCat(openCat === c.id ? null : c.id)}>
              <span>{c.name} ({c.endpoints.length} Endpoints)</span><ChevronDown size={18} />
            </button>
            {expanded && c.endpoints.map((e) => <Endpoint key={`${e.method} ${e.path}`} ep={e} />)}
          </div>
        );
      })}
      {docs.loading && <Loading />}
      {docs.error && <ErrorState message={docs.error.message} onRetry={docs.retry} />}
      {!docs.loading && !docs.error && shown.length === 0 && <p className="muted center">Endpoint tidak ditemukan</p>}
    </section>
  );
}
