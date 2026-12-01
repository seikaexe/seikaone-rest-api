import { useEffect, useState, type FormEvent } from 'react';
import { Info, Save, Trash2 } from 'lucide-react';
import { api } from '../services/api';
import { useFetch } from '../hooks/useFetch';
import { usePageMeta } from '../hooks/usePageMeta';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { useConfirm } from '../components/Confirm';
import { ErrorState, Loading, PageHead, fmtDate } from '../components/ui';
import { Reveal } from '../components/Reveal';

export default function Information() {
  usePageMeta('Information', 'Informasi layanan Seika One');
  const { user } = useAuth();
  const toast = useToast();
  const confirm = useConfirm();
  const { data, error, loading, retry } = useFetch((s) => api.site(s));
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!data) return;
    setTitle(data.information.title);
    setBody(data.information.body);
  }, [data]);

  const remove = async () => {
    if (!(await confirm({ title: 'Hapus informasi?', message: 'Informasi yang sedang ditampilkan ke semua pengunjung akan dihapus.', confirmLabel: 'Ya, hapus', danger: true }))) return;
    setBusy(true);
    try { await api.setInformation('', ''); setTitle(''); setBody(''); toast('Informasi dihapus', 'success'); retry(); }
    catch (err) { toast((err as Error).message, 'error'); } finally { setBusy(false); }
  };

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await api.setInformation(title, body);
      toast('Information disimpan', 'success');
      retry();
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="container section narrow">
      <PageHead eyebrow={user?.isOwner ? 'Owner' : 'Pages'} title="Information" desc="Pengumuman dan informasi layanan" />
      {loading && <Loading />}
      {error && <ErrorState message={error.message} onRetry={retry} />}
      {data && (
        <>
          <Reveal key={data.information.updatedAt ?? 'kosong'} className="info-reveal">
            <article className="info-card">
              <div className="info-card-head">
                <span className="info-card-icon" aria-hidden="true"><Info size={16} /></span>
                <div>
                  <h2>{data.information.title || 'Belum ada informasi'}</h2>
                  {data.information.updatedAt && <span className="muted small">Diperbarui {fmtDate(data.information.updatedAt)}</span>}
                </div>
              </div>
              <p className="info-body">{data.information.body || 'Owner belum mengisi informasi'}</p>
            </article>
          </Reveal>

          {user?.isOwner && (
            <form className="card block form-grid" onSubmit={save}>
              <h3>Edit Information</h3>
              <label>Judul
                <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} placeholder="Judul informasi" />
              </label>
              <label>Isi
                <textarea value={body} onChange={(e) => setBody(e.target.value)} rows={8} maxLength={20000} placeholder="Tulis pengumuman untuk pengguna…" />
              </label>
              <div className="form-actions">
                <button className="btn btn-dark" disabled={busy}><Save size={14} /> {busy ? 'Menyimpan…' : 'Simpan informasi'}</button>
                {(data.information.title || data.information.body) && <button type="button" className="btn btn-danger" disabled={busy} onClick={remove}><Trash2 size={14} /> Hapus informasi</button>}
              </div>
            </form>
          )}
        </>
      )}
    </section>
  );
}
