import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Check, Minus, X } from 'lucide-react';
import { api } from '../services/api';
import { useFetch } from '../hooks/useFetch';
import { usePageMeta } from '../hooks/usePageMeta';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { ErrorState, Loading, PageHead, fmtDate } from '../components/ui';
import { FaqList } from '../components/FaqList';
import { VerifiedBadge } from '../components/icons';
import type { Order, Plan, PlanCompareRow, PlanPeriod } from '../types';
import '../styles/plans.css';

// Pembelian sementara belum dibuka: UI tetap tampil, tombol beli diganti Coming Soon. Ubah ke false untuk membuka lagi.
const COMING_SOON = true;

type Tab = 'free' | 'premium' | 'enterprise' | 'addons';

const TABS: { id: Tab; label: string }[] = [
  { id: 'free', label: 'FREE PLAN' },
  { id: 'premium', label: 'PREMIUM PLAN' },
  { id: 'enterprise', label: 'ENTERPRISE PLAN' },
  { id: 'addons', label: 'ADDONS' },
];

const PERIODS: { id: PlanPeriod; label: string; per: string; buy: string }[] = [
  { id: 'harian', label: 'HARIAN', per: 'hari', buy: 'Harian' },
  { id: 'mingguan', label: 'MINGGUAN', per: 'minggu', buy: 'Mingguan' },
  { id: 'bulanan', label: 'BULANAN', per: 'bulan', buy: 'Bulanan' },
  { id: 'custom', label: 'CUSTOM', per: '', buy: 'Custom' },
];

type PricePeriod = 'harian' | 'mingguan' | 'bulanan';
const PRICE_PERIODS: { id: PricePeriod; label: string }[] = [
  { id: 'harian', label: 'Harian' }, { id: 'mingguan', label: 'Mingguan' }, { id: 'bulanan', label: 'Bulanan' },
];
const isPricePeriod = (p: PlanPeriod): p is PricePeriod => p !== 'custom';

/** Khusus Owner: ubah harga paket. Kosong = tidak dijual. Tersimpan di server, langsung terlihat semua orang. */
function PriceEditor({ plan, onSaved }: { plan: Plan; onSaved: () => void }) {
  const toast = useToast();
  const initial = () => Object.fromEntries(PRICE_PERIODS.map((p) => [p.id, plan.priceValues?.[p.id] != null ? String(plan.priceValues[p.id]) : ''])) as Record<PricePeriod, string>;
  const [vals, setVals] = useState(initial);
  const [saving, setSaving] = useState(false);
  useEffect(() => { setVals(initial()); }, [plan.id, JSON.stringify(plan.priceValues)]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = async () => {
    const prices: Partial<Record<PricePeriod, number | null>> = {};
    for (const p of PRICE_PERIODS) {
      const raw = vals[p.id].replace(/[.\s]/g, '');
      if (raw === '') { prices[p.id] = null; continue; }
      if (!/^\d+$/.test(raw)) { toast(`Harga ${p.label.toLowerCase()} harus berupa angka`, 'error'); return; }
      prices[p.id] = Number(raw);
    }
    setSaving(true);
    try {
      await api.setPlanPrices(plan.id, prices);
      toast(`Harga paket ${plan.name} diperbarui untuk semua pengguna`, 'success');
      onSaved();
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Gagal menyimpan harga', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="pl-editor">
      <h3>Atur harga (khusus Owner)</h3>
      <p className="muted small">Dalam rupiah, minimal 1.000, kosongkan untuk tidak menjual periode itu, perubahan langsung terlihat semua orang; tagihan yang sudah dibuat tetap memakai harga lamanya</p>
      <div className="pl-editor-grid">
        {PRICE_PERIODS.map((p) => (
          <label key={p.id}>{p.label}
            <input inputMode="numeric" placeholder="misalnya 59900" value={vals[p.id]} onChange={(e) => setVals((v) => ({ ...v, [p.id]: e.target.value }))} />
          </label>
        ))}
      </div>
      <button className="btn btn-dark" onClick={save} disabled={saving}>{saving ? 'Menyimpan…' : 'Simpan harga'}</button>
    </div>
  );
}

/** Banner status pesanan setelah kembali dari halaman pembayaran (?order=ID). Polling sampai selesai. */
function OrderBanner({ id, onPaid }: { id: string; onPaid: () => void }) {
  const [order, setOrder] = useState<Order | null>(null);
  const [failed, setFailed] = useState(false);
  const paidRef = useRef(onPaid);
  paidRef.current = onPaid;
  useEffect(() => {
    let stop = false;
    let timer: ReturnType<typeof setTimeout>;
    const tick = async (n: number) => {
      try {
        const { order: o } = await api.order(id);
        if (stop) return;
        setOrder(o);
        if (o.status === 'paid') { paidRef.current(); return; }
        if (o.status === 'pending' && n < 60) timer = setTimeout(() => tick(n + 1), 4000);
      } catch { if (!stop) setFailed(true); }
    };
    tick(0);
    return () => { stop = true; clearTimeout(timer); };
  }, [id]);

  if (failed) return <div className="pl-order pl-order-bad">Pesanan tidak ditemukan atau gagal dimuat</div>;
  if (!order) return <div className="pl-order">Memeriksa pembayaran…</div>;
  if (order.status === 'paid') return <div className="pl-order pl-order-ok">Pembayaran berhasil. Paket {order.planName} aktif ({order.days} hari).</div>;
  if (order.status === 'pending') return (
    <div className="pl-order">
      Menunggu pembayaran {order.totalText}{order.fee > 0 ? ` (harga ${order.amountText} + biaya ${fmtRp(order.fee)})` : ''} untuk paket {order.planName}. Halaman ini diperbarui otomatis.
      {order.payUrl && <> <a className="link" href={order.payUrl}>Buka halaman pembayaran</a></>}
    </div>
  );
  return <div className="pl-order pl-order-bad">Pesanan {order.status === 'expired' ? 'kedaluwarsa' : 'dibatalkan'}. Silakan buat pesanan baru.</div>;
}

const fmtRp = (n: number) => `Rp${n.toLocaleString('id-ID')}`;

function Cell({ v }: { v: string | boolean | null }) {
  if (v === true) return <Check size={15} className="pl-yes" aria-label="Ya" />;
  if (v === false || v == null) return <Minus size={15} className="pl-no" aria-label="Tidak" />;
  return <>{v}</>;
}

function CompareTable({ rows }: { rows: PlanCompareRow[] }) {
  return (
    <div className="card pl-compare">
      <div className="table-wrap">
        <table>
          <thead><tr><th>Feature</th><th>Free</th><th>Premium <span className="badge">Popular</span></th><th>Enterprise</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.feature}><td>{r.feature}</td><td><Cell v={r.free} /></td><td><Cell v={r.premium} /></td><td><Cell v={r.enterprise} /></td></tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export default function BuyPlan() {
  usePageMeta('Buy Plan', 'Pilih paket API sesuai kebutuhan');
  const { user, setUser } = useAuth();
  const toast = useToast();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const orderId = params.get('order');
  const { data, error, loading, retry } = useFetch((s) => api.plans(s));
  const { data: pay } = useFetch((s) => api.payConfig(s));
  const [buying, setBuying] = useState(false);
  const [tab, setTab] = useState<Tab>('free');
  const [period, setPeriod] = useState<PlanPeriod>('bulanan');
  const per = PERIODS.find((p) => p.id === period)!;

  // Setelah lunas: muat ulang profil (paket baru) dan daftar harga.
  const onPaid = useCallback(() => { api.me().then((r) => setUser(r.user)).catch(() => {}); }, [setUser]);

  const buy = async (planId: string) => {
    if (COMING_SOON) return;
    if (!user) { navigate('/login'); return; }
    setBuying(true);
    try {
      const { order } = await api.createOrder(planId, period);
      if (!order.payUrl) throw new Error('Link pembayaran tidak tersedia');
      window.location.href = order.payUrl;
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Gagal membuat pesanan', 'error');
      setBuying(false);
    }
  };

  const renderPlan = (p: Plan) => {
    const isFree = p.id === 'free';
    const price = p.prices[period] ?? null;
    const current = user?.plan === p.id;
    const contact = data?.buyContactUrl;
    const payable = Boolean(pay?.enabled) && isPricePeriod(period) && Boolean(p.priceValues?.[period]);
    return (
      <div className={`pl-card ${p.highlighted ? 'pl-hl' : ''}`}>
        {p.highlighted && <span className="pl-flag">Most Popular</span>}
        <h2 className="pl-name">{p.name}</h2>
        {p.tagline && <p className="pl-tagline">{p.tagline}</p>}
        <div className="pl-price">
          {price ? <><strong>{price}</strong><span>{isFree ? p.priceSuffix ?? '' : per.per ? `/${per.per}` : ''}</span></>
            : <strong className="pl-price-na">Hubungi admin</strong>}
        </div>
        <div className="pl-stats">{p.stats.map((s) => <span key={s}>{s}</span>)}</div>
        <ul className="pl-list">
          {p.features.map((f) => (
            <li key={f.text} className={f.included ? '' : 'off'}>
              <i className={f.included ? 'ok' : 'no'} aria-hidden="true">{f.included ? <Check size={14} strokeWidth={3} /> : <X size={14} strokeWidth={3} />}</i>
              <span>{f.included ? f.text : <s>{f.text}</s>}</span>
              <span className="sr-only">{f.included ? ' (termasuk)' : ' (tidak termasuk)'}</span>
            </li>
          ))}
        </ul>
        {isFree ? (
          <Link className="pl-cta" to={user ? '/dashboard' : '/login?mode=register'}>{p.cta}</Link>
        ) : COMING_SOON ? (
          <button className="pl-cta pl-cta-soon" disabled aria-disabled="true">Coming Soon</button>
        ) : payable && !user?.isOwner ? (
          <>
            {current && user?.planExpiresAt && <p className="muted small center">Aktif sampai {fmtDate(user.planExpiresAt)}. Beli lagi untuk memperpanjang.</p>}
            <button className="pl-cta pl-cta-dark" onClick={() => buy(p.id)} disabled={buying}>
              {buying ? 'Membuat tagihan…' : `${current ? 'Perpanjang' : p.cta} (${per.buy})`}
            </button>
          </>
        ) : current ? (
          <span className="pl-cta pl-cta-on">Paket kamu saat ini</span>
        ) : contact ? (
          <a className="pl-cta pl-cta-dark" href={contact} target="_blank" rel="noopener noreferrer">{p.cta} ({per.buy})</a>
        ) : (
          <p className="muted small center">Kontak pembelian belum diatur oleh pemilik situs</p>
        )}
      </div>
    );
  };

  return (
    <section className="container section narrow pl-page">
      <PageHead eyebrow="Buy Plan" title="Pilih Paket API Kamu" desc="Semua plan termasuk dokumentasi, monitoring, dan OpenAPI export, upgrade atau downgrade kapan saja" />
      {COMING_SOON && (
        <div className="card maintenance-bar pl-soon" role="status"><strong>Coming Soon</strong> Pembelian paket segera dibuka</div>
      )}
      {loading && <Loading />}
      {error && <ErrorState message={error.message} onRetry={retry} />}
      {data && (
        <>
          {orderId && user && <OrderBanner id={orderId} onPaid={() => { onPaid(); retry(); }} />}
          {user?.isOwner && (
            <div className="pl-owner"><VerifiedBadge size={16} /> Kamu Owner, tidak perlu paket</div>
          )}

          <div className="pl-tabs" role="tablist" aria-label="Pilih plan">
            {TABS.map((t) => (
              <button key={t.id} role="tab" aria-selected={tab === t.id} className={`pl-tab ${tab === t.id ? 'on' : ''}`} onClick={() => setTab(t.id)}>{t.label}</button>
            ))}
          </div>

          <div className="pl-periods" role="group" aria-label="Periode">
            {PERIODS.map((p) => (
              <button key={p.id} aria-pressed={period === p.id} className={`pl-period ${period === p.id ? 'on' : ''}`} onClick={() => setPeriod(p.id)}>{p.label}</button>
            ))}
          </div>

          {tab !== 'addons' && (() => {
            const plan = data.plans.find((p) => p.id === tab);
            return plan ? (
              <>
                {renderPlan(plan)}
                {user?.isOwner && plan.id !== 'free' && <PriceEditor plan={plan} onSaved={retry} />}
              </>
            ) : <p className="muted center">Paket tidak ditemukan</p>;
          })()}

          {tab === 'addons' && (
            data.addons.length === 0
              ? <div className="pl-card"><h2 className="pl-name">Addons</h2><p className="pl-tagline">Belum ada addon yang tersedia, hubungi admin untuk kebutuhan khusus</p></div>
              : data.addons.map((a) => (
                <div className="pl-card" key={a.id}>
                  <h2 className="pl-name">{a.name}</h2>
                  {a.description && <p className="pl-tagline">{a.description}</p>}
                  <div className="pl-price">{a.price ? <strong>{a.price}</strong> : <strong className="pl-price-na">Hubungi admin</strong>}</div>
                </div>
              ))
          )}

          <p className="muted small center pl-note">{data.note} {pay?.enabled ? 'Paket aktif otomatis setelah pembayaran berhasil' : 'Setelah pembayaran, sebutkan email akunmu agar admin mengaktifkan paket'}</p>

          <div className="pl-section">
            <span className="eyebrow">Compare</span>
            <h2 className="pl-h2">Feature comparison</h2>
            <p className="muted small">Detail lengkap dari tiap plan untuk membantumu memilih</p>
            <CompareTable rows={data.compare} />
          </div>

          <div className="pl-section">
            <span className="eyebrow">FAQ</span>
            <h2 className="pl-h2">Frequently asked questions</h2>
            <p className="muted small">Belum menemukan jawabannya? Kirim pertanyaan lewat halaman <Link className="link" to="/feedback">feedback</Link></p>
            <FaqList items={data.faq} />
          </div>

          <div className="card pl-final">
            <h2 className="pl-h2">Ship your first API call in 30 seconds</h2>
            <p className="muted small">Buat akun gratis, generate API key, lalu integrasikan endpoint pertamamu, tanpa kartu kredit, tanpa konfigurasi rumit</p>
            <div className="pl-final-cta">
              <Link className="btn btn-dark" to={user ? '/dashboard' : '/login?mode=register'}>Start Free</Link>
              <Link className="btn btn-line" to="/docs">Read the Docs</Link>
            </div>
          </div>
        </>
      )}
    </section>
  );
}
