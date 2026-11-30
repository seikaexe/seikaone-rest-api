import { useEffect, useState, type FormEvent } from 'react';
import { ShieldCheck, Wrench } from 'lucide-react';
import { api } from '../services/api';
import { useFetch } from '../hooks/useFetch';
import { usePageMeta } from '../hooks/usePageMeta';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { ErrorState, Loading, PageHead, fmtDate } from '../components/ui';

const toLocalInput = (iso?: string | null) => {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
};

export default function Maintenance() {
  usePageMeta('Maintenance', 'Atur mode maintenance Seika One');
  const { user } = useAuth();
  const toast = useToast();
  const { data, error, loading, retry } = useFetch((s) => api.site(s));
  const [enabled, setEnabled] = useState(false);
  const [message, setMessage] = useState('');
  const [eta, setEta] = useState(''); // nilai datetime-local (waktu setempat)
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!data) return;
    setEnabled(data.maintenance.enabled);
    setMessage(data.maintenance.message);
    setEta(toLocalInput(data.maintenance.eta));
  }, [data]);

  if (!user?.isOwner) {
    return (
      <section className="container section narrow">
        <PageHead eyebrow="Owner" title="Maintenance" desc="Halaman ini khusus Owner" />
        <div className="card block"><p className="muted">Akun kamu tidak punya akses ke halaman ini</p></div>
      </section>
    );
  }

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await api.setMaintenance(enabled, message, eta ? new Date(eta).toISOString() : null);
      toast(enabled ? 'Mode maintenance diaktifkan' : 'Mode maintenance dimatikan', 'success');
      retry();
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="container section narrow">
      <PageHead eyebrow="Owner" title="Maintenance" desc="Tutup endpoint scraper untuk user biasa saat sedang perawatan, Owner tetap bisa menguji" />
      {loading && <Loading />}
      {error && <ErrorState message={error.message} onRetry={retry} />}
      {data && (
        <>
          <div className="card block">
            <div className="block-head">
              <h3>Status saat ini</h3>
              <span className={`badge ${data.maintenance.enabled ? 'badge-maintenance' : 'badge-ok'}`}>
                {data.maintenance.enabled ? 'Maintenance' : 'Normal'}
              </span>
            </div>
            <p className="muted small">Diperbarui: {fmtDate(data.maintenance.updatedAt)}</p>
            {data.maintenance.message && <p className="small" style={{ marginTop: 8 }}>{data.maintenance.message}</p>}
          </div>

          <form className="card block form-grid" onSubmit={save}>
            <label style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} style={{ width: 'auto' }} />
              <span><Wrench size={14} /> Aktifkan mode maintenance</span>
            </label>
            <label>Pesan untuk pengguna
              <textarea value={message} onChange={(e) => setMessage(e.target.value)} rows={4} maxLength={1000} placeholder="Contoh: Sedang pemeliharaan, coba lagi 10 menit lagi" />
            </label>
            <label>Perkiraan selesai (opsional)
              <input type="datetime-local" value={eta} onChange={(e) => setEta(e.target.value)} />
              <span className="muted small">Jika diisi, pengunjung melihat hitung mundur di halaman maintenance</span>
            </label>
            <div className="form-actions">
              <button className="btn btn-dark" disabled={busy}><ShieldCheck size={14} /> {busy ? 'Menyimpan…' : 'Simpan'}</button>
              <span className="muted small">Perubahan langsung berlaku tanpa deploy ulang</span>
            </div>
          </form>
        </>
      )}
    </section>
  );
}
