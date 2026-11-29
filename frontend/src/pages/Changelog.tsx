import { api } from '../services/api';
import { useFetch } from '../hooks/useFetch';
import { usePageMeta } from '../hooks/usePageMeta';
import { ErrorState, Loading, PageHead } from '../components/ui';

// Untuk sementara hanya versi 1.0.0 yang ditampilkan, versi berikutnya Coming Soon
const SHOWN_VERSION = '1.0.0';

export default function Changelog() {
  usePageMeta('Changelog');
  const { data, error, loading, retry } = useFetch((s) => api.changelog(s));
  const entries = data?.changelog.filter((e) => e.version === SHOWN_VERSION) ?? [];
  return (
    <section className="container section narrow">
      <PageHead eyebrow="Pages" title="Changelog" desc="Riwayat perubahan Seika One" />
      {loading && <Loading />}
      {error && <ErrorState message={error.message} onRetry={retry} />}
      {data && (
        <>
          <article className="card block maintenance-bar">
            <h3>Versi berikutnya <span className="badge badge-maintenance">Coming Soon</span></h3>
            <p className="muted small">Catatan perubahan terbaru segera hadir</p>
          </article>
          {entries.map((e) => (
            <article className="card block" key={e.version}>
              <h3>v{e.version} <span className="muted small">{e.date}</span></h3>
              <ul>{e.items.map((i) => <li key={i}>{i}</li>)}</ul>
            </article>
          ))}
        </>
      )}
    </section>
  );
}
