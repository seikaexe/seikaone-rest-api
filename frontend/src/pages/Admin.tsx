import { useEffect, useState } from 'react';
import { Activity, Ban, Banknote, CheckCircle2, Clock, Crown, Gauge, MessageSquare, Search, ShieldCheck, Timer, Trash2, TrendingUp, UserCheck, Users, Zap } from 'lucide-react';
import { api } from '../services/api';
import { useFetch } from '../hooks/useFetch';
import { usePageMeta } from '../hooks/usePageMeta';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { Modal } from '../components/Modal';
import { useConfirm } from '../components/Confirm';
import { NeoChoice } from '../components/NeoChoice';
import { NeoSelect } from '../components/NeoSelect';
import { TrafficChart } from '../components/TrafficChart';
import { StarsView } from '../components/Stars';
import { Pagination } from '../components/Pagination';
import { EmptyState, ErrorState, Loading, PageHead, StatCard, fmt, fmtDate, planClass } from '../components/ui';
import type { AdminOrder, AdminOverview, AdminTraffic, AdminUser, OrderStatus } from '../types';
import '../styles/admin.css';

type Tab = 'ringkasan' | 'traffic' | 'member' | 'keuangan' | 'feedback';
const TABS: { id: Tab; label: string; icon: typeof Users }[] = [
  { id: 'ringkasan', label: 'Ringkasan', icon: TrendingUp },
  { id: 'traffic', label: 'Traffic', icon: Activity },
  { id: 'member', label: 'Member', icon: Users },
  { id: 'keuangan', label: 'Keuangan', icon: Banknote },
  { id: 'feedback', label: 'Feedback', icon: MessageSquare },
];

const idr = (n: number | null | undefined) => (n == null ? '—' : `Rp${Math.round(n).toLocaleString('id-ID')}`);
const dayLabel = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
const STATUS_LABEL: Record<OrderStatus, string> = { paid: 'Lunas', pending: 'Menunggu', expired: 'Kedaluwarsa', cancelled: 'Dibatalkan' };
const STATUS_CLASS: Record<OrderStatus, string> = { paid: 'badge-ok', pending: 'badge-maintenance', expired: 'badge-err', cancelled: 'badge-err' };

// Menunda nilai input supaya pencarian tidak memanggil server di setiap ketikan.
function useDebounced<T>(value: T, ms = 350): T {
  const [v, setV] = useState(value);
  useEffect(() => { const t = window.setTimeout(() => setV(value), ms); return () => window.clearTimeout(t); }, [value, ms]);
  return v;
}

function Bars({ rows, color, fmtVal }: { rows: { label: string; value: number }[]; color: string; fmtVal: (n: number) => string }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <div className="ad-bars" role="img" aria-label="Grafik 14 hari terakhir">
      {rows.map((r) => (
        <div className="ad-bar" key={r.label} title={`${r.label}: ${fmtVal(r.value)}`}>
          <span className="ad-bar-val">{r.value > 0 ? fmtVal(r.value) : ''}</span>
          <div className="ad-bar-track"><span style={{ height: `${r.value > 0 ? Math.max(4, (r.value / max) * 100) : 0}%`, background: color }} /></div>
          <i>{r.label}</i>
        </div>
      ))}
    </div>
  );
}

const compact = (n: number) => (n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')}jt` : n >= 1000 ? `${Math.round(n / 1000)}rb` : String(n));

function Overview({ data }: { data: AdminOverview }) {
  const { users, finance, usage, series } = data;
  const top = data.topMembers ?? [];
  return (
    <>
      <div className="grid-2 ad-grid">
        <StatCard icon={<Banknote size={16} />} label="Pemasukan hari ini" value={idr(finance.today)} sub={`7 hari: ${idr(finance.last7)}`} />
        <StatCard icon={<TrendingUp size={16} />} label="Pemasukan 30 hari" value={idr(finance.last30)} sub={`Total: ${idr(finance.total)}`} />
        <StatCard icon={<Users size={16} />} label="Total member" value={fmt(users.total)} sub={`+${fmt(users.newToday)} hari ini · +${fmt(users.last7)} /7 hari`} />
        <StatCard icon={<UserCheck size={16} />} label="Member berbayar aktif" value={fmt(users.activePaid)} sub={`${fmt(users.verified)} email terverifikasi`} />
        <StatCard icon={<CheckCircle2 size={16} />} label="Pesanan lunas" value={fmt(finance.paidOrders)} sub={`Rata-rata ${idr(finance.avgOrder)}`} />
        <StatCard icon={<Clock size={16} />} label="Menunggu bayar" value={fmt(finance.pendingOrders)} sub={idr(finance.pendingAmount)} />
        <StatCard icon={<Zap size={16} />} label="Request hari ini" value={fmt(usage.requestsToday)} sub={`Total ${fmt(usage.requestsTotal)}`} />
        <StatCard icon={<Ban size={16} />} label="Member diblokir" value={fmt(users.banned)} sub={`${fmt(usage.activeKeys)} API key aktif`} />
      </div>

      <div className="card block">
        <div className="block-head"><h3>Pemasukan 14 hari terakhir</h3><span className="muted small">{idr(series.reduce((s, d) => s + d.revenue, 0))}</span></div>
        <Bars rows={series.map((d) => ({ label: dayLabel(d.day), value: d.revenue }))} color="#f79c0d" fmtVal={compact} />
      </div>
      <div className="card block">
        <div className="block-head"><h3>Member baru 14 hari terakhir</h3><span className="muted small">{fmt(series.reduce((s, d) => s + d.signups, 0))} member</span></div>
        <Bars rows={series.map((d) => ({ label: dayLabel(d.day), value: d.signups }))} color="#ee4444" fmtVal={String} />
      </div>

      <div className="ad-two">
        <div className="card block">
          <div className="block-head"><h3><Crown size={14} aria-hidden="true" /> Top member</h3><span className="muted small">nominal transaksi</span></div>
          {top.length === 0 ? <p className="muted small">Belum ada transaksi lunas</p> : (
            <ol className="tm-list">
              {top.map((m, i) => (
                <li key={m.id} className={`tm-item tm-${i + 1}`}>
                  <span className="tm-rank">{i + 1}</span>
                  <span className="lb-avatar">{m.avatar ? <img src={m.avatar} alt="" referrerPolicy="no-referrer" /> : m.name.slice(0, 1).toUpperCase()}</span>
                  <span className="tm-main"><strong>{m.name}</strong><span className="tm-sub"><span className={`lb-plan ${planClass(m.plan)}`}>{m.planName.toUpperCase()}</span><span className="muted small">{fmt(m.orders)} pesanan</span></span></span>
                  <span className="tm-amount">{idr(m.spent)}</span>
                </li>
              ))}
            </ol>
          )}
        </div>
        <div className="card block">
          <div className="block-head"><h3>Pemasukan per paket</h3></div>
          {finance.byPlan.length === 0 ? <p className="muted small">Belum ada pesanan lunas</p> : (
            <ul className="ad-list">
              {finance.byPlan.map((p) => (
                <li key={p.plan}><span><strong>{p.plan}</strong> <span className="muted small">{fmt(p.orders)} pesanan</span></span><span className="ad-list-n">{idr(p.revenue)}</span></li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </>
  );
}

const tzLabel = (min: number) => { const h = min / 60; return `UTC${h >= 0 ? '+' : ''}${Number.isInteger(h) ? h : h.toFixed(1)}`; };
const STATUS_ROWS: { key: 's2xx' | 's3xx' | 's4xx' | 's5xx'; label: string; color: string }[] = [
  { key: 's2xx', label: '2xx Berhasil', color: '#86efac' },
  { key: 's3xx', label: '3xx Alihan', color: '#7dd3fc' },
  { key: 's4xx', label: '4xx Kesalahan klien', color: '#ffd84d' },
  { key: 's5xx', label: '5xx Kesalahan server', color: '#ff6b6b' },
];

function Traffic() {
  const { data, error, loading, retry } = useFetch((s) => api.adminTraffic(s), [], { refreshMs: 10000 });
  if (loading && !data) return <Loading />;
  if (error && !data) return <ErrorState message={error.message} onRetry={retry} />;
  if (!data) return null;
  return <TrafficBoard data={data} />;
}

function TrafficBoard({ data }: { data: AdminTraffic }) {
  const { totals, status } = data;
  const tz = tzLabel(data.tzOffsetMinutes);
  const topMax = Math.max(1, ...data.topEndpoints.map((e) => e.count));
  const userMax = Math.max(1, ...data.topUsers.map((u) => u.count));
  const empty = totals.last24h === 0 && data.recent.length === 0;
  return (
    <>
      <div className="tf-live"><span className="tf-pulse" aria-hidden="true" /> Live <span className="muted small">diperbarui otomatis tiap 10 detik · jam dalam {tz}</span></div>
      <div className="grid-2 ad-grid tf-stats">
        <StatCard icon={<Zap size={16} />} label="Request 24 jam" value={fmt(totals.last24h)} sub={`${fmt(totals.thisHour)} dalam jam ini`} />
        <StatCard icon={<Ban size={16} />} label="Error rate" value={totals.last24h ? `${totals.errorRate24h}%` : '—'} sub={`${fmt(totals.errors24h)} request gagal`} />
        <StatCard icon={<Timer size={16} />} label="Latensi rata-rata" value={totals.avgMs == null ? '—' : `${totals.avgMs} ms`} sub={totals.p95Ms == null ? 'Belum ada data' : `p95 ${totals.p95Ms} ms`} />
        <StatCard icon={<Gauge size={16} />} label="Jam tersibuk" value={totals.last24h ? totals.peakHour : '—'} sub={`${tz}, 24 jam terakhir`} />
      </div>

      {empty && <div className="card block tf-empty"><p className="muted">Belum ada request ber-key dalam 24 jam terakhir, grafik akan terisi begitu API dipakai</p></div>}

      <div className="card block tf-card">
        <div className="block-head"><h3>Traffic 24 jam terakhir</h3><div className="legend"><span className="dot dot-req" />Requests <span className="dot dot-err" />Errors</div></div>
        <TrafficChart data={data.hourly} tz={tz} />
      </div>

      <div className="card block tf-card">
        <div className="block-head"><h3>Request 14 hari terakhir</h3><span className="muted small">{fmt(data.daily.reduce((s, d) => s + d.requests, 0))} request</span></div>
        <Bars rows={data.daily.map((d) => ({ label: dayLabel(d.day), value: d.requests }))} color="#7dd3fc" fmtVal={compact} />
      </div>

      <div className="ad-two">
        <div className="card block tf-card">
          <div className="block-head"><h3>Status respons</h3><span className="muted small">{fmt(status.total)} sampel</span></div>
          {status.total === 0 ? <p className="muted small">Belum ada data</p> : (
            <>
              <div className="tf-stack" role="img" aria-label="Rincian status respons">
                {STATUS_ROWS.map((r) => status[r.key] > 0 && <span key={r.key} style={{ width: `${(status[r.key] / status.total) * 100}%`, background: r.color }} title={`${r.label}: ${fmt(status[r.key])}`} />)}
              </div>
              <ul className="tf-legend">
                {STATUS_ROWS.map((r) => (
                  <li key={r.key}><i style={{ background: r.color }} /><span>{r.label}</span><b>{fmt(status[r.key])}</b><span className="muted small">{Math.round((status[r.key] / status.total) * 1000) / 10}%</span></li>
                ))}
              </ul>
            </>
          )}
        </div>
        <div className="card block tf-card">
          <div className="block-head"><h3><Crown size={14} aria-hidden="true" /> Member teraktif</h3><span className="muted small">24 jam</span></div>
          {data.topUsers.length === 0 ? <p className="muted small">Belum ada data</p> : (
            <ol className="tf-rank">
              {data.topUsers.map((u, i) => (
                <li key={u.id}>
                  <span className="tm-rank">{i + 1}</span>
                  <span className="lb-avatar">{u.avatar ? <img src={u.avatar} alt="" referrerPolicy="no-referrer" /> : u.name.slice(0, 1).toUpperCase()}</span>
                  <span className="tf-rank-main"><strong>{u.name}</strong><span className="tf-meter"><i style={{ width: `${(u.count / userMax) * 100}%` }} /></span></span>
                  <b className="tf-n">{fmt(u.count)}</b>
                </li>
              ))}
            </ol>
          )}
        </div>
      </div>

      <div className="card block tf-card">
        <div className="block-head"><h3>Endpoint terpopuler</h3><span className="muted small">24 jam</span></div>
        {data.topEndpoints.length === 0 ? <p className="muted small">Belum ada data</p> : (
          <ul className="tf-endpoints">
            {data.topEndpoints.map((e) => (
              <li key={e.endpoint}>
                <div className="tf-ep-head"><code>{e.endpoint}</code><b className="tf-n">{fmt(e.count)}</b></div>
                <span className="tf-meter"><i style={{ width: `${(e.count / topMax) * 100}%` }} /></span>
                <span className="muted small">{e.avgMs} ms rata-rata{e.errors > 0 ? ` · ${fmt(e.errors)} gagal` : ''}</span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="card block tf-card">
        <div className="block-head"><h3>Request terbaru</h3><span className="muted small">20 terakhir</span></div>
        {data.recent.length === 0 ? <p className="muted small">Belum ada request</p> : (
          <ul className="tf-recent">
            {data.recent.map((r) => (
              <li key={r.id}>
                <span className={`badge ${r.status < 400 ? 'badge-ok' : 'badge-err'}`}>{r.status}</span>
                <span className="tf-recent-main"><code>{r.method} {r.route}</code><span className="muted small">{r.user} · {r.ms} ms · {fmtDate(r.at)}</span></span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </>
  );
}

function MemberModal({ user, plans, onClose, onChanged }: { user: AdminUser; plans: { id: string; name: string }[]; onClose: () => void; onChanged: () => void }) {
  const toast = useToast();
  const confirm = useConfirm();
  const [plan, setPlan] = useState(user.plan === 'owner' ? 'free' : user.plan);
  const [days, setDays] = useState('');
  const [busy, setBusy] = useState(false);
  const isOwner = user.role === 'admin';

  const run = async (job: () => Promise<unknown>, ok: string) => {
    setBusy(true);
    try { await job(); toast(ok, 'success'); onChanged(); onClose(); }
    catch (e) { toast((e as Error).message, 'error'); }
    finally { setBusy(false); }
  };

  const savePlan = () => {
    const n = days.trim() === '' ? null : Number(days);
    if (n !== null && (!Number.isInteger(n) || n < 1)) { toast('Masa aktif harus angka hari (minimal 1) atau kosong untuk permanen', 'error'); return; }
    void run(() => api.adminUpdateUser(user.id, { plan, days: plan === 'free' ? null : n }), 'Paket member diperbarui');
  };

  return (
    <Modal open onClose={onClose} label={`Kelola ${user.email}`} neo>
      <div className="ad-modal-head">
        <span className="lb-avatar">{user.avatar ? <img src={user.avatar} alt="" referrerPolicy="no-referrer" /> : user.name.slice(0, 1).toUpperCase()}</span>
        <div><strong>{user.name}</strong><div className="muted small ad-mono">{user.email}</div></div>
      </div>
      <dl className="kv small">
        <div><dt>Paket</dt><dd>{user.planName}{user.planExpiresAt ? ` · sampai ${fmtDate(user.planExpiresAt)}` : ''}</dd></div>
        <div><dt>Bergabung</dt><dd>{fmtDate(user.createdAt)}</dd></div>
        <div><dt>Request hari ini / total</dt><dd>{fmt(user.todayRequests)} / {fmt(user.totalRequests)}</dd></div>
        <div><dt>API key aktif</dt><dd>{fmt(user.activeKeys)}</dd></div>
        <div><dt>Total belanja</dt><dd>{idr(user.spent)}</dd></div>
        <div><dt>Login</dt><dd>{user.google ? 'Google' : 'Email'}{user.emailVerified ? ' · terverifikasi' : ' · belum verifikasi'}</dd></div>
      </dl>
      {isOwner ? <p className="muted small">Akun Owner tidak bisa diubah dari dashboard ini.</p> : (
        <>
          <div className="ad-field-stack">
            <div className="ad-field-label">Paket
              <NeoChoice label="Pilih paket" value={plan} onChange={setPlan} options={plans.filter((p) => p.id !== 'owner').map((p) => ({ id: p.id, label: p.name, tone: planClass(p.id) }))} />
            </div>
            <label>Masa aktif (hari)
              <input inputMode="numeric" value={days} onChange={(e) => setDays(e.target.value.replace(/\D/g, ''))} placeholder="Kosong = permanen" disabled={plan === 'free'} />
            </label>
          </div>
          <button className="btn btn-dark" disabled={busy} onClick={savePlan}>Simpan paket</button>
          <div className="ad-danger-row">
            <button className="btn btn-line" disabled={busy} onClick={() => run(() => api.adminUpdateUser(user.id, { banned: !user.banned }), user.banned ? 'Akun diaktifkan kembali' : 'Akun diblokir')}>
              <Ban size={14} /> {user.banned ? 'Aktifkan kembali' : 'Blokir akun'}
            </button>
            <button className="btn btn-danger" disabled={busy} onClick={async () => { if (await confirm({ title: 'Hapus akun member?', message: <><b>{user.email}</b> beserta API key dan lognya akan dihapus permanen. Tindakan ini tidak bisa dibatalkan.</>, confirmLabel: 'Ya, hapus akun', danger: true })) void run(() => api.adminDeleteUser(user.id), 'Member dihapus'); }}>
              <Trash2 size={14} /> Hapus
            </button>
          </div>
        </>
      )}
      <div className="modal-actions"><button className="btn btn-line" onClick={onClose}>Tutup</button></div>
    </Modal>
  );
}

function Members() {
  const [q, setQ] = useState('');
  const [plan, setPlan] = useState('');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [sel, setSel] = useState<AdminUser | null>(null);
  const dq = useDebounced(q);
  useEffect(() => { setPage(1); }, [dq, plan, status]);
  const { data, error, loading, retry } = useFetch((s) => api.adminUsers({ q: dq, plan, status, page }, s), [dq, plan, status, page]);

  return (
    <>
      <div className="ad-filters">
        <div className="ad-search"><Search size={14} aria-hidden="true" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Cari email atau nama…" aria-label="Cari member" /></div>
        <NeoSelect label="Filter paket" value={plan} onChange={setPlan} options={[{ id: '', label: 'Semua paket' }, ...(data?.plans ?? []).map((p) => ({ id: p.id, label: p.name })), { id: 'owner', label: 'Owner' }]} />
        <NeoSelect label="Filter status" value={status} onChange={setStatus} options={[{ id: '', label: 'Semua status' }, { id: 'active', label: 'Aktif' }, { id: 'banned', label: 'Diblokir' }, { id: 'unverified', label: 'Belum verifikasi' }]} />
      </div>
      {loading && !data && <Loading />}
      {error && <ErrorState message={error.message} onRetry={retry} />}
      {data && data.items.length === 0 && <EmptyState title="Member tidak ditemukan" hint="Ubah kata kunci atau filter" />}
      {data && data.items.length > 0 && (
        <div className="ad-member-list">
          {data.items.map((u) => (
            <button type="button" className={`card ad-member-card${u.role === 'admin' ? ' is-owner' : ''}`} key={u.id} onClick={() => setSel(u)} aria-label={`Lihat informasi ${u.name}`}>
              <span className="lb-avatar">{u.avatar ? <img src={u.avatar} alt="" referrerPolicy="no-referrer" /> : u.name.slice(0, 1).toUpperCase()}</span>
              <span className="ad-member-main">
                <span className="ad-member-title"><strong>{u.name}</strong>{u.role === 'admin' && <span className="badge ad-badge-owner"><ShieldCheck size={10} /> Owner</span>}</span>
                <span className="muted small ad-mono ad-member-email">{u.email}</span>
                <span className="ad-member-meta">
                  <span className={`lb-plan ${planClass(u.plan)}`}>{u.planName.toUpperCase()}</span>
                  <span className="muted small">{fmt(u.todayRequests)} request hari ini · total {fmt(u.totalRequests)}</span>
                  {u.banned ? <span className="badge badge-err">Diblokir</span> : <span className="badge badge-ok">Aktif</span>}
                  {!u.emailVerified && <span className="badge badge-maintenance">Belum verifikasi</span>}
                </span>
                {u.planExpiresAt && <span className="muted small">Paket sampai {new Date(u.planExpiresAt).toLocaleDateString('id-ID', { dateStyle: 'medium' })}</span>}
              </span>
              <span className="ad-member-open">Lihat detail</span>
            </button>
          ))}
          <p className="muted small ad-total">{fmt(data.total)} member</p>
          <Pagination page={data.page} pages={Math.max(1, Math.ceil(data.total / data.pageSize))} onChange={setPage} />
        </div>
      )}
      {sel && data && <MemberModal user={sel} plans={data.plans} onClose={() => setSel(null)} onChanged={retry} />}
    </>
  );
}

function Finance({ overview }: { overview: AdminOverview }) {
  const [status, setStatus] = useState('');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const dq = useDebounced(q);
  useEffect(() => { setPage(1); }, [dq, status]);
  const { data, error, loading, retry } = useFetch((s) => api.adminOrders({ status, q: dq, page }, s), [dq, status, page]);
  const f = overview.finance;

  return (
    <>
      <div className="grid-2 ad-grid">
        <StatCard icon={<Banknote size={16} />} label="Pemasukan total" value={idr(f.total)} sub={`${fmt(f.paidOrders)} pesanan lunas`} />
        <StatCard icon={<TrendingUp size={16} />} label="30 hari terakhir" value={idr(f.last30)} sub={`7 hari: ${idr(f.last7)}`} />
        <StatCard icon={<Clock size={16} />} label="Menunggu bayar" value={idr(f.pendingAmount)} sub={`${fmt(f.pendingOrders)} pesanan`} />
        <StatCard icon={<Ban size={16} />} label="Gagal / kedaluwarsa" value={fmt(f.expiredOrders)} sub={`Biaya gateway ${idr(f.fees)}`} />
      </div>
      <div className="ad-filters">
        <div className="ad-search"><Search size={14} aria-hidden="true" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Cari email, ID pesanan, paket…" aria-label="Cari pesanan" /></div>
        <NeoSelect label="Filter status pesanan" value={status} onChange={setStatus} options={[{ id: '', label: 'Semua status' }, { id: 'paid', label: 'Lunas' }, { id: 'pending', label: 'Menunggu' }, { id: 'expired', label: 'Kedaluwarsa' }, { id: 'cancelled', label: 'Dibatalkan' }]} />
      </div>
      {loading && !data && <Loading />}
      {error && <ErrorState message={error.message} onRetry={retry} />}
      {data && data.items.length === 0 && <EmptyState title="Belum ada pesanan" hint="Pesanan muncul setelah member checkout paket" />}
      {data && data.items.length > 0 && (
        <div className="card ad-table">
          <div className="table-wrap">
            <table>
              <thead><tr><th>Pesanan</th><th>Paket</th><th className="num">Nominal</th><th>Status</th></tr></thead>
              <tbody>
                {data.items.map((o: AdminOrder) => (
                  <tr key={o.id}>
                    <td><strong className="ad-mono">{o.id}</strong><div className="muted small ad-mono">{o.email}</div><div className="muted small">{fmtDate(o.paidAt ?? o.createdAt)}</div></td>
                    <td>{o.plan}<div className="muted small">{o.period}</div></td>
                    <td className="num"><strong>{idr(o.amount)}</strong>{o.fee > 0 && <div className="muted small">+fee {idr(o.fee)}</div>}</td>
                    <td><span className={`badge ${STATUS_CLASS[o.status]}`}>{STATUS_LABEL[o.status]}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="muted small ad-total">{fmt(data.total)} pesanan</p>
          <Pagination page={data.page} pages={Math.max(1, Math.ceil(data.total / data.pageSize))} onChange={setPage} />
        </div>
      )}
    </>
  );
}

function FbAvatar({ name, src, large = false }: { name: string; src?: string; large?: boolean }) {
  return <span className={`lb-avatar${large ? ' lg' : ''}`}>{src ? <img src={src} alt="" referrerPolicy="no-referrer" /> : (name.trim().slice(0, 1) || '?').toUpperCase()}</span>;
}

function FeedbackList() {
  const toast = useToast();
  const confirm = useConfirm();
  const { data, error, loading, retry } = useFetch((s) => api.adminFeedback(s), [], { refreshMs: 10000 });
  const [selId, setSelId] = useState<number | null>(null);
  const [removing, setRemoving] = useState(false);
  if (loading && !data) return <Loading />;
  if (error && !data) return <ErrorState message={error.message} onRetry={retry} />;
  if (!data || data.feedback.length === 0) return <EmptyState title="Belum ada feedback" hint="Pesan dari halaman Feedback akan muncul di sini" />;
  const sel = data.feedback.find((f) => f.id === selId) ?? null;
  const remove = async (id: number) => {
    if (!(await confirm({ title: 'Hapus feedback?', message: 'Feedback ini akan dihapus permanen.', confirmLabel: 'Ya, hapus', danger: true }))) return;
    setRemoving(true);
    try { await api.adminDeleteFeedback(id); toast('Feedback dihapus', 'success'); setSelId(null); retry(); }
    catch (e) { toast((e as Error).message, 'error'); }
    finally { setRemoving(false); }
  };
  return (
    <>
      <p className="muted small ad-total">{fmt(data.feedback.length)} feedback · diperbarui otomatis</p>
      <div className="row-list">
        {data.feedback.map((f) => (
          <button type="button" key={f.id} className="row-card" onClick={() => setSelId(f.id)} aria-label={`Buka feedback dari ${f.name}`}>
            <FbAvatar name={f.name} src={data.avatars?.[f.userId]} />
            <span className="row-main">
              <span className="row-title"><strong>{f.name}</strong>{f.rating ? <StarsView value={f.rating} size={14} /> : null}</span>
              <span className="row-clamp">{f.message}</span>
              <span className="muted small">{fmtDate(f.at)}</span>
            </span>
            <span className="row-open">Buka</span>
          </button>
        ))}
      </div>
      <Modal open={!!sel} onClose={() => setSelId(null)} label={sel ? `Feedback dari ${sel.name}` : 'Feedback'}>
        {sel && (
          <>
            <div className="row-modal-head">
              <FbAvatar name={sel.name} src={data.avatars?.[sel.userId]} large />
              <div><strong>{sel.name}</strong><div className="muted small ad-mono">{sel.email}</div></div>
            </div>
            <div className="fb-meta muted small"><span>{fmtDate(sel.at)}</span>{sel.rating ? <span className="fb-stars-full"><StarsView value={sel.rating} size={20} /> {sel.rating}/5</span> : <span>Tanpa rating</span>}</div>
            <p className="fb-full">{sel.message}</p>
            <div className="modal-actions">
              <button className="btn btn-danger" disabled={removing} onClick={() => void remove(sel.id)}><Trash2 size={14} /> Hapus</button>
              <button className="btn btn-dark" onClick={() => setSelId(null)}>Tutup</button>
            </div>
          </>
        )}
      </Modal>
    </>
  );
}

export default function Admin() {
  usePageMeta('Admin', 'Dashboard admin Seika One');
  const { user } = useAuth();
  const [tab, setTab] = useState<Tab>('ringkasan');
  const overview = useFetch((s) => api.adminOverview(s), [], { refreshMs: 15000 });

  if (!user?.isOwner) {
    return (
      <section className="container section narrow">
        <PageHead eyebrow="Owner" title="Admin" desc="Halaman ini khusus Owner" />
        <div className="card block"><p className="muted">Akun kamu tidak punya akses ke halaman ini</p></div>
      </section>
    );
  }

  return (
    <section className="container section admin-page">
      <PageHead eyebrow="Owner" title="Dashboard Admin" desc="Kontrol member, pemasukan, dan aktivitas layanan" />
      <div className="tabs ad-tabs" role="tablist" aria-label="Bagian dashboard admin">
        {TABS.map((t) => (
          <button key={t.id} role="tab" aria-selected={tab === t.id} className={`tab ${tab === t.id ? 'active' : ''}`} onClick={() => setTab(t.id)}><t.icon size={13} aria-hidden="true" /> {t.label}</button>
        ))}
      </div>
      <div className="ad-body" key={tab}>
        {tab === 'traffic' && <Traffic />}
        {tab === 'member' && <Members />}
        {tab === 'feedback' && <FeedbackList />}
        {(tab === 'ringkasan' || tab === 'keuangan') && (
          <>
            {overview.loading && !overview.data && <Loading />}
            {overview.error && !overview.data && <ErrorState message={overview.error.message} onRetry={overview.retry} />}
            {overview.data && (tab === 'ringkasan' ? <Overview data={overview.data} /> : <Finance overview={overview.data} />)}
          </>
        )}
      </div>
    </section>
  );
}
