import { API_URL } from '../config';
import { useCallback, useState } from 'react';
import { Link } from 'react-router-dom';
import { Activity, BookOpen, Check, Copy, CreditCard, Gauge, KeyRound, Layers, Plus, RefreshCw, ScrollText, Trash2, Code2, Link2, Eye, EyeOff, Clock } from 'lucide-react';
import { api, apiKeyStore } from '../services/api';
import { useFetch } from '../hooks/useFetch';
import { usePageMeta } from '../hooks/usePageMeta';
import { useToast } from '../context/ToastContext';
import { Modal } from '../components/Modal';
import { useConfirm } from '../components/Confirm';
import { TrafficChart } from '../components/TrafficChart';
import { ErrorState, EmptyState, Loading, PageHead, StatCard, fmt, fmtDate } from '../components/ui';
import type { KeyRecord } from '../types';

export default function Dashboard() {
  usePageMeta('Dashboard', 'Ringkasan pemakaian dan manajemen API key');
  const toast = useToast();
  const confirm = useConfirm();
  const dash = useFetch((s) => api.dashboard(s), [], { refreshMs: 5000 });
  const keys = useFetch((s) => api.keys(s));
  const [open, setOpen] = useState(false);
  const [label, setLabel] = useState('');
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [showKeys, setShowKeys] = useState(false);
  const [selId, setSelId] = useState<string | null>(null);
  const [revealSel, setRevealSel] = useState(false);
  const [shown, setShown] = useState<Record<string, boolean>>({});

  const refresh = useCallback(() => { dash.retry(); keys.retry(); }, [dash, keys]);
  const close = useCallback(() => { setOpen(false); setCreated(null); setLabel(''); setCopied(false); }, []);

  const copy = async (text: string, msg = 'Disalin ke clipboard') => {
    try { await navigator.clipboard.writeText(text); toast(msg, 'success'); return true; } catch { toast('Gagal menyalin, salin manual', 'error'); return false; }
  };

  const create = async () => {
    if (!label.trim()) return;
    setBusy(true);
    try {
      const r = await api.createKey(label.trim());
      setCreated(r.key);
      apiKeyStore.set(r.key);
      setShowKeys(true);
      refresh();
    } catch (e) { toast((e as Error).message, 'error'); } finally { setBusy(false); }
  };

  const revoke = async (id: string, name: string, prefix: string, last4: string) => {
    if (!(await confirm({ title: 'Hapus API key?', message: <>API key <b>{name}</b> akan dihapus permanen. Aplikasi yang memakainya akan langsung ditolak.</>, confirmLabel: 'Ya, hapus', danger: true }))) return;
    try {
      const saved = apiKeyStore.get();
      await api.deleteKey(id);
      if (saved.startsWith(prefix) && saved.endsWith(last4)) apiKeyStore.clearIf(saved);
      toast('API key dihapus permanen', 'success');
      setSelId(null);
      refresh();
    } catch (e) { toast((e as Error).message, 'error'); }
  };

  const d = dash.data;
  const list = keys.data?.keys ?? [];
  const activeKeys = list.filter((k) => !k.revokedAt).length;
  const sel: KeyRecord | null = list.find((k) => k.id === selId) ?? null;
  // Key lengkap hanya ada di perangkat yang membuatnya (server cuma menyimpan hash).
  const savedKey = apiKeyStore.get();
  const fullKeyOf = (k: KeyRecord) => k.key || (savedKey.length >= 4 && savedKey.startsWith(k.prefix) && savedKey.endsWith(k.last4) ? savedKey : null);
  const openKey = (k: KeyRecord) => { setRevealSel(false); setSelId(k.id); };
  const toggleRow = (k: KeyRecord) => {
    if (!fullKeyOf(k)) { toast('Key lengkap hanya tersimpan di perangkat yang membuatnya', 'error'); return; }
    setShown((m) => ({ ...m, [k.id]: !m[k.id] }));
  };

  return (
    <section className="container section dashboard-page">
      <PageHead
        eyebrow="Ringkasan, real time"
        title="Dashboard"
        desc="Monitoring pemakaian API, limit harian, dan aktivitas request terkini"
        actions={<><button className="btn btn-line btn-sm" onClick={refresh}><RefreshCw size={13} /> Refresh</button><Link className="btn btn-line btn-sm" to="/docs">Docs</Link></>}
      />

      {dash.loading && !d && <Loading />}
      {dash.error && <ErrorState message={dash.error.message} onRetry={dash.retry} />}

      {d && (
        <>
          <div className="grid-2">
            <StatCard icon={<Layers size={16} />} label="Total Endpoints" value={fmt(d.totalEndpoints)} sub={`${d.categories} kategori`} />
            <StatCard icon={<Activity size={16} />} label="Request hari ini" value={fmt(d.todayRequests)} sub={d.unlimited ? d.plan.name : `limit ${fmt(d.dailyLimit)}/hari · paket ${d.plan.name}`} />
            <StatCard icon={<Gauge size={16} />} label="Request bulanan" value={fmt(d.monthlyRequests)} sub={`${fmt(d.totalRequests)} total lifetime`} />
            <StatCard icon={<Check size={16} />} label="Tingkat keberhasilan" value={d.successRate == null ? '—' : `${d.successRate}%`} sub={d.avgLatencyMs == null ? 'Belum ada request' : `Avg latency ${d.avgLatencyMs} ms`} />
          </div>
          {!d.unlimited && d.dailyLimit != null && <div className="meter" aria-label="Pemakaian harian"><div style={{ width: `${Math.min(100, (d.todayRequests / Math.max(1, d.dailyLimit)) * 100)}%` }} /></div>}

          <div className="card block">
            <div className="block-head"><h3>Traffic, 24 jam terakhir</h3><div className="legend"><span className="dot dot-req" />Requests <span className="dot dot-err" />Errors</div></div>
            <TrafficChart data={d.traffic} />
            <p className="muted small">Jam dalam UTC</p>
          </div>
        </>
      )}

      <div className="card block">
        <div className="block-head"><h3>Aksi cepat</h3></div>
        <div className="grid-3 tiles">
          <button className="tile" onClick={() => setOpen(true)}><span className="tile-icon"><KeyRound size={15} /></span>Buat API key</button>
          <button className="tile" onClick={() => copy(API_URL, 'Base URL disalin')}><span className="tile-icon"><Link2 size={15} /></span>Salin Base URL</button>
          <Link className="tile" to="/docs"><span className="tile-icon"><BookOpen size={15} /></span>Lihat dokumentasi</Link>
          <Link className="tile" to="/code-snippet"><span className="tile-icon"><Code2 size={15} /></span>Contoh kode</Link>
          <Link className="tile" to="/request-log"><span className="tile-icon"><ScrollText size={15} /></span>Log request</Link>
          <Link className="tile" to="/buy-plan"><span className="tile-icon"><CreditCard size={15} /></span>Pilih paket</Link>
        </div>
      </div>

      <div className="card block">
        <div className="block-head">
          <h3>API key <span className="muted small">{activeKeys}/{keys.data?.maxKeys ?? '—'} aktif</span></h3>
          <button className="btn btn-dark btn-sm" onClick={() => setOpen(true)}><Plus size={13} /> Key baru</button>
        </div>
        {keys.error && <ErrorState message={keys.error.message} onRetry={keys.retry} />}
        {keys.data && list.length === 0 && <EmptyState title="Belum ada API key" hint="Buat key pertama untuk mulai memanggil API" />}
        {list.length > 0 && (
          <div className="row-list">
            {list.map((k) => {
              const full = fullKeyOf(k);
              const open = Boolean(full && shown[k.id]);
              const masked = `${k.prefix}••••${k.last4}`;
              return (
                <div key={k.id} className={`key-card${k.revokedAt ? ' is-dim' : ''}`}>
                  <button type="button" className="key-card-head" onClick={() => openKey(k)} aria-label={`Lihat detail API key ${k.label}`}>
                    <span className="key-row-icon"><KeyRound size={16} strokeWidth={2.6} /></span>
                    <span className="key-card-title"><strong>{k.label}</strong><span className="key-meta"><Clock size={11} /> Dibuat {fmtDate(k.createdAt)}</span></span>
                    <span className={`key-tag${k.revokedAt ? ' off' : ''}`}>{k.revokedAt ? 'nonaktif' : 'aktif'}</span>
                  </button>
                  <div className="key-card-code">
                    <code className="key-code" title={open ? 'Key terlihat' : 'Key disembunyikan'}>{open ? full : masked}</code>
                    <button type="button" className={`key-act${full ? '' : ' is-off'}`} onClick={() => (full ? void copy(full, 'API key disalin') : toast('Key lengkap hanya tersimpan di perangkat yang membuatnya', 'error'))} aria-label="Salin API key"><Copy size={16} strokeWidth={2.6} /></button>
                    <button type="button" className={`key-act key-act-eye${full ? '' : ' is-off'}`} onClick={() => toggleRow(k)} aria-label={open ? 'Sembunyikan API key' : 'Tampilkan API key'} aria-pressed={open}>
                      {open ? <EyeOff size={16} strokeWidth={2.6} /> : <Eye size={16} strokeWidth={2.6} />}
                    </button>
                  </div>
                  <div className="key-card-stats">
                    <span><b>{fmt(k.total)}</b> request</span>
                    <span>Terakhir dipakai <b>{fmtDate(k.lastUsedAt)}</b></span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <div className="card block">
        <div className="block-head"><h3>Aktivitas terbaru</h3><Link className="link small" to="/request-log">View all</Link></div>
        {d && d.recent.length === 0 && <EmptyState title="Belum ada request" hint="Kirim request pertamamu untuk melihat aktivitas di sini" />}
        {d && d.recent.length > 0 && (
          <ul className="activity">
            {d.recent.map((r) => (
              <li key={r.id}><span className={`badge ${r.status < 400 ? 'badge-ok' : 'badge-err'}`}>{r.status}</span><code>{r.method} {r.route}</code><span className="muted small">{r.ms} ms · {fmtDate(r.at)}</span></li>
            ))}
          </ul>
        )}
      </div>

      <Modal open={!!sel} onClose={() => setSelId(null)} label={sel ? `Detail API key ${sel.label}` : 'Detail API key'} neo>
        {sel && (() => {
          const full = fullKeyOf(sel);
          return (
            <>
              <div className="row-modal-head">
                <span className="row-icon lg"><KeyRound size={20} /></span>
                <div><strong>{sel.label}</strong><div className="muted small">{sel.revokedAt ? 'Nonaktif' : 'Aktif'}</div></div>
              </div>
              <div className="secret-row">
                <code className="secret">{full && revealSel ? full : `${sel.prefix}••••${sel.last4}`}</code>
                <button type="button" className={`key-eye${full ? '' : ' is-off'}`} onClick={() => (full ? setRevealSel((v) => !v) : toast('Key lengkap hanya tersimpan di perangkat yang membuatnya', 'error'))} aria-label={revealSel ? 'Sembunyikan API key' : 'Tampilkan API key'}>
                  {full && revealSel ? <EyeOff size={18} strokeWidth={2.6} /> : <Eye size={18} strokeWidth={2.6} />}
                </button>
              </div>
              <dl className="kv small">
                <div><dt>Total request</dt><dd>{fmt(sel.total)}</dd></div>
                <div><dt>Terakhir dipakai</dt><dd>{fmtDate(sel.lastUsedAt)}</dd></div>
                <div><dt>Dibuat</dt><dd>{fmtDate(sel.createdAt)}</dd></div>
              </dl>
              {!full && !sel.revokedAt && <p className="muted small">Key lengkap hanya tersimpan di perangkat yang membuatnya. Buat key baru bila ingin menyalinnya di sini.</p>}
              <div className="row-modal-actions">
                {full && <button className="btn btn-line" onClick={() => copy(full, 'API key disalin')}><Copy size={14} /> Salin</button>}
                {!sel.revokedAt && <button className="btn btn-danger" onClick={() => revoke(sel.id, sel.label, sel.prefix, sel.last4)}><Trash2 size={14} /> Hapus</button>}
              </div>
              <div className="modal-actions"><button className="btn btn-dark" onClick={() => setSelId(null)}>Tutup</button></div>
            </>
          );
        })()}
      </Modal>

      <Modal open={open} onClose={close} label="Buat API key" neo>
        {created ? (
          <>
            <h3>API key dibuat</h3>
            <p className="muted small">Salin sekarang, key tersimpan di perangkat ini, kamu bisa melihat atau menyembunyikannya dari Profile dan Dashboard</p>
            <div className="secret-row">
              <code className="secret">{showKeys ? created : '••••••••••••••••'}</code>
              <button className="key-eye" type="button" onClick={() => setShowKeys((v) => !v)} aria-label={showKeys ? 'Sembunyikan API key' : 'Tampilkan API key'}>
                {showKeys ? <EyeOff size={18} strokeWidth={2.6} /> : <Eye size={18} strokeWidth={2.6} />}
              </button>
            </div>
            <div className="modal-actions">
              <button className="btn btn-dark" onClick={async () => setCopied(await copy(created, 'API key disalin'))}><Copy size={14} /> {copied ? 'Tersalin' : 'Copy'}</button>
              <button className="btn btn-line" onClick={close}>Selesai</button>
            </div>
          </>
        ) : (
          <>
            <h3>Buat API key</h3>
            <label className="form"><span>Nama key</span><input value={label} maxLength={40} onChange={(e) => setLabel(e.target.value)} placeholder="misalnya aplikasi-produksi" onKeyDown={(e) => { if (e.key === 'Enter') create(); }} /></label>
            <div className="modal-actions">
              <button className="btn btn-dark" disabled={busy || !label.trim()} onClick={create}>{busy ? 'Membuat…' : 'Buat key'}</button>
              <button className="btn btn-line" onClick={close}>Batal</button>
            </div>
          </>
        )}
      </Modal>
    </section>
  );
}
