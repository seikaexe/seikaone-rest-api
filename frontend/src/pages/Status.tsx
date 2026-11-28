import { api } from '../services/api';
import { useFetch } from '../hooks/useFetch';
import { usePageMeta } from '../hooks/usePageMeta';
import { ErrorState, Loading, PageHead } from '../components/ui';

export default function Status() {
  usePageMeta('Status', 'Status layanan dan endpoint SakuraApis.');
  const { data, error, loading, retry } = useFetch(async (s) => {
    const [health, docs] = await Promise.all([api.health(s), api.docs(s)]);
    return { health, endpoints: docs.categories.flatMap((c) => c.endpoints) };
  });
  return (
    <section className="container section narrow">
      <PageHead eyebrow="Legal" title="Status" desc="Kondisi layanan saat halaman ini dimuat." />
      {loading && <Loading />}
      {error && <ErrorState message={error.message} onRetry={retry} />}
      {data && (
        <>
          <div className="card block">
            <span className={`badge ${data.health.status === 'ok' ? 'badge-ok' : 'badge-err'}`}>{data.health.status === 'ok' ? 'Operational' : data.health.status}</span>
            <p className="muted small">Waktu server: {new Date(data.health.time).toLocaleString('id-ID')}</p>
          </div>
          <div className="card block">
            <h3>Endpoint</h3>
            <ul className="activity">
              {data.endpoints.map((e) => <li key={`${e.method} ${e.path}`}><code>{e.method} {e.path}</code></li>)}
            </ul>
          </div>
        </>
      )}
    </section>
  );
}
