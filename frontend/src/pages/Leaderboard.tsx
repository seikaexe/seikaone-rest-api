import { api } from '../services/api';
import { useFetch } from '../hooks/useFetch';
import { usePageMeta } from '../hooks/usePageMeta';
import { VerifiedBadge } from '../components/icons';
import { EmptyState, ErrorState, Loading, PageHead, fmt, planClass } from '../components/ui';

export default function Leaderboard() {
  usePageMeta('Leaderboard', 'Peringkat pengguna berdasarkan jumlah request API');
  const { data, error, loading, retry } = useFetch((s) => api.leaderboard(s));
  return (
    <section className="container section leaderboard-page">
      <PageHead eyebrow="Pages" title="Leaderboard" desc="Peringkat 20 teratas berdasarkan total request API, email tidak ditampilkan" />
      {loading && <Loading />}
      {error && <ErrorState message={error.message} onRetry={retry} />}
      {data && data.leaderboard.length === 0 && <EmptyState title="Belum ada data ranking" hint="Ranking muncul setelah ada request yang memakai API key" />}
      {data && data.leaderboard.length > 0 && (
        <div className="card block">
          <div className="table-wrap">
            <table>
              <thead><tr><th>#</th><th>Pengguna</th><th>Paket</th><th className="num">Request</th></tr></thead>
              <tbody>
                {data.leaderboard.map((r) => (
                  <tr key={r.rank}><td><strong className="lb-rank">{r.rank}</strong></td><td><div className="lb-user"><span className="lb-avatar">{r.avatar ? <img src={r.avatar} alt="" /> : r.name.slice(0, 1).toUpperCase()}</span><span className="name-badge"><span className="name-badge-text">{r.name}</span>{r.owner && <VerifiedBadge size={15} />}</span></div></td><td><span className={`lb-plan ${r.owner ? 'owner' : planClass(r.plan.toLowerCase())}`}>{r.owner ? 'OWNER' : r.plan.toUpperCase()}</span></td><td className="num">{fmt(r.requests)}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
}
