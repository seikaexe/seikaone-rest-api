import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { Camera, Check, Clock, Copy, Eye, EyeOff, ImagePlus, KeyRound, Plus, RefreshCw, Search, Terminal, Trash2, UserRound, X } from 'lucide-react';
import { api, apiKeyStore } from '../services/api';
import { useFetch } from '../hooks/useFetch';
import { usePageMeta } from '../hooks/usePageMeta';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { Modal } from '../components/Modal';
import { useConfirm } from '../components/Confirm';
import { VerifiedBadge } from '../components/icons';
import { AvatarCropper } from '../components/AvatarCropper';
import { EmptyState, Loading, PageHead, fmt, fmtDate, planClass } from '../components/ui';
import type { AdminUser } from '../types';
import '../styles/profile.css';

const CUSTOM_KEY_RE = /^[A-Za-z0-9_.-]{4,100}$/;

// Pemilih member untuk Owner: cari lalu pilih satu member yang akan dibuatkan API key.
function MemberPicker({ onPick, onClose }: { onPick: (u: AdminUser) => void; onClose: () => void }) {
  const [q, setQ] = useState('');
  const [dq, setDq] = useState('');
  useEffect(() => { const t = window.setTimeout(() => setDq(q), 300); return () => window.clearTimeout(t); }, [q]);
  const { data, loading, error } = useFetch((sig) => api.adminUsers({ q: dq, status: 'active' }, sig), [dq]);
  const items = (data?.items ?? []).filter((u) => u.role !== 'admin');
  return (
    <Modal open onClose={onClose} label="Pilih member" neo>
      <h3>Pilih member</h3>
      <div className="neo-search"><Search size={15} aria-hidden="true" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Cari email atau nama…" aria-label="Cari member" autoComplete="off" /></div>
      {loading && !data && <Loading />}
      {error && <p className="form-error">{error.message}</p>}
      {data && items.length === 0 && <EmptyState title="Member tidak ditemukan" hint="Ubah kata kunci pencarian" />}
      <div className="neo-pick-list">
        {items.map((u) => (
          <button type="button" key={u.id} className="neo-pick" onClick={() => onPick(u)}>
            <span className="lb-avatar">{u.avatar ? <img src={u.avatar} alt="" referrerPolicy="no-referrer" /> : u.name.slice(0, 1).toUpperCase()}</span>
            <span className="neo-pick-main"><strong>{u.name}</strong><span className="muted small">{u.email}</span></span>
            <span className={`lb-plan ${planClass(u.plan)}`}>{u.planName.toUpperCase()}</span>
          </button>
        ))}
      </div>
      {data && data.total > items.length && <p className="muted small">Menampilkan {items.length} dari {fmt(data.total)} member, persempit dengan pencarian</p>}
      <div className="modal-actions"><button className="btn btn-line" onClick={onClose}>Batal</button></div>
    </Modal>
  );
}

export default function Profile() {
  usePageMeta('Profile');
  const { user, setUser } = useAuth();
  const toast = useToast();
  const confirm = useConfirm();
  const [name, setName] = useState(user?.name ?? '');
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const passwordChecks = [next.length >= 8, /[a-z]/.test(next) && /[A-Z]/.test(next), /\d/.test(next), /[^A-Za-z0-9]/.test(next)];
  const passwordStrength = next ? passwordChecks.filter(Boolean).length : 0;
  const passwordStrengthLabel = ['Sangat lemah', 'Lemah', 'Cukup', 'Kuat', 'Sangat kuat'][passwordStrength];
  const [busy, setBusy] = useState(false);
  const [fresh, setFresh] = useState<string | null>(null); // key utuh, hanya ada tepat setelah generate/rotate/custom
  const [show, setShow] = useState(false);
  const [custom, setCustom] = useState('');
  const [target, setTarget] = useState<AdminUser | null>(null); // null = akun Owner sendiri
  const [picking, setPicking] = useState(false);
  const [sheet, setSheet] = useState(false);
  const [cropFile, setCropFile] = useState<File | null>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const albumRef = useRef<HTMLInputElement>(null);
  const { data, retry } = useFetch(async (s) => {
    const [dash, keys] = await Promise.all([api.dashboard(s), api.keys(s)]);
    return { dash, active: keys.keys.find((k) => !k.revokedAt) ?? null };
  });
  if (!user) return null;

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    try { await fn(); } catch (err) { toast((err as Error).message, 'error'); } finally { setBusy(false); }
  };
  const saveName = async (e: FormEvent) => {
    e.preventDefault();
    const next = name.trim();
    const warn = user.isOwner ? '' : ' Nama hanya bisa diganti lagi setelah 7 hari.';
    if (!(await confirm({ title: 'Ganti nama tampilan?', message: <>Nama akan diganti dari <b>{user.name}</b> menjadi <b>{next}</b>.{warn}</>, confirmLabel: 'Ya, ganti nama' }))) return;
    void run(async () => { setUser((await api.updateMe(next)).user); toast('Profil disimpan', 'success'); });
  };
  const savePassword = (e: FormEvent) => { e.preventDefault(); void run(async () => { await api.changePassword(current, next); setCurrent(''); setNext(''); toast('Password diganti', 'success'); }); };

  const remember = (key: string) => {
    setFresh(key);
    setShow(true);
    apiKeyStore.set(key);
  };
  const rotate = async () => {
    if (data?.active && !(await confirm({ title: 'Buat ulang API key?', message: 'Key lama akan dihapus permanen dan aplikasi yang memakainya akan ditolak.', confirmLabel: 'Ya, buat ulang', danger: true }))) return;
    void run(async () => { const r = await api.rotateKey(); remember(r.key); toast('API key baru dibuat, salin sekarang', 'success'); retry(); });
  };
  const createFirst = () => void run(async () => { const r = await api.createKey('Key utama'); remember(r.key); toast('API key dibuat, salin sekarang', 'success'); retry(); });
  const saveCustom = async (e: FormEvent) => {
    e.preventDefault();
    const key = custom.trim();
    if (!CUSTOM_KEY_RE.test(key)) { toast('API key custom 4-100 karakter: huruf, angka, titik, strip, underscore', 'error'); return; }
    if (target) {
      if (!(await confirm({ title: 'Buat API key member?', message: <>API key <b>{key}</b> akan langsung aktif untuk <b>{target.name}</b>. Key aktif sebelumnya milik member ini diganti.</>, confirmLabel: 'Buat & aktifkan' }))) return;
      void run(async () => { await api.adminSetMemberKey(target.id, key); toast(`API key custom aktif untuk ${target.name}`, 'success'); setCustom(''); setTarget(null); });
      return;
    }
    if (data?.active && !(await confirm({ title: 'Ganti API key?', message: 'Key aktif sebelumnya akan dihapus permanen, lanjut?', confirmLabel: 'Ya, ganti', danger: true }))) return;
    void run(async () => { const r = await api.setCustomKey(key); remember(r.key); setCustom(''); toast('API key custom dipakai', 'success'); retry(); });
  };
  const copy = async () => {
    if (!fullKey) { toast('Key lengkap hanya tersedia di perangkat ini setelah dibuat, generate ulang untuk membuat key baru', 'error'); return; }
    try { await navigator.clipboard.writeText(fullKey); toast('Disalin ke clipboard', 'success'); } catch { toast('Gagal menyalin, salin manual', 'error'); }
  };

  const pickPhoto = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = ''; // izinkan memilih file yang sama lagi
    if (!file) return;
    if (!file.type.startsWith('image/')) { toast('File yang dipilih bukan gambar', 'error'); return; }
    if (file.size > 20 * 1024 * 1024) { toast('Foto terlalu besar (maks 20 MB)', 'error'); return; }
    setSheet(false);
    setCropFile(file);
  };
  const removePhoto = () => { setSheet(false); void run(async () => { setUser((await api.clearAvatar()).user); toast('Foto profil dihapus', 'success'); }); };
  const cancelCrop = () => setCropFile(null);
  const saveCrop = async (image: string) => {
    setBusy(true);
    try { setUser((await api.setAvatar(image)).user); toast('Foto profil diperbarui', 'success'); setCropFile(null); }
    catch (err) { toast((err as Error).message, 'error'); }
    finally { setBusy(false); }
  };

  const nameLocked = !user.isOwner && Boolean(user.nextNameChangeAt) && Date.parse(user.nextNameChangeAt as string) > Date.now();
  const d = data?.dash;
  const unlimited = user.unlimited;
  const pct = d && !unlimited && d.dailyLimit ? Math.min(100, Math.round((d.todayRequests / Math.max(1, d.dailyLimit)) * 100)) : 0;
  const a = data?.active;
  const masked = a ? `${a.prefix}••••${a.last4}` : 'Belum ada API key';
  // Key lengkap: yang baru dibuat, atau yang tersimpan di perangkat ini bila cocok dengan key aktif (awalan + 4 akhir).
  const saved = apiKeyStore.get();
  const fullKey = fresh ?? a?.key ?? (a && saved.length >= 4 && saved.startsWith(a.prefix) && saved.endsWith(a.last4) ? saved : null);

  return (
    <section className="container section narrow pf-page">
      <PageHead eyebrow="Account" title="Profile" desc="Kelola identitas, keamanan, dan penggunaan API" />
      <div className="card pf-card">
        <div className="pf-avatar-wrap">
          <div className="pf-avatar">{user.avatar ? <img src={user.avatar} alt={`Foto profil ${user.name}`} referrerPolicy="no-referrer" /> : user.name.slice(0, 1).toUpperCase()}</div>
          <button type="button" className="pf-cam" onClick={() => setSheet(true)} disabled={busy} aria-label="Ubah foto profil"><Camera size={15} /></button>
        </div>
        <div className="pf-name"><span className="pf-name-text">{user.name}</span>{user.verified && <VerifiedBadge size={20} />}</div>
        <div className="muted small">{user.email}</div>
        <div className="pf-badges">
          <span className="badge">{user.isOwner ? 'Owner' : `${user.planName} Plan`}</span>
        </div>
        <div className="pf-since">Terdaftar sejak {fmtDate(user.createdAt)}</div>
        <input ref={cameraRef} type="file" accept="image/*" capture="user" hidden onChange={pickPhoto} />
        <input ref={albumRef} type="file" accept="image/*" hidden onChange={pickPhoto} />
      </div>

      {picking && <MemberPicker onClose={() => setPicking(false)} onPick={(u) => { setTarget(u); setPicking(false); }} />}

      <Modal open={sheet} onClose={() => setSheet(false)} label="Foto profil">
        <h3>Foto profil</h3>
        <div className="pf-sheet">
          <button type="button" className="btn btn-line" onClick={() => cameraRef.current?.click()}><Camera size={16} /> Ambil dari kamera</button>
          <button type="button" className="btn btn-line" onClick={() => albumRef.current?.click()}><ImagePlus size={16} /> Pilih dari foto / album</button>
          {user.avatar && <button type="button" className="btn btn-danger" onClick={removePhoto}><Trash2 size={16} /> Hapus foto</button>}
        </div>
        <p className="muted small">Foto dipotong persegi dan dikecilkan otomatis, format JPG, PNG, atau WebP</p>
        <div className="modal-actions"><button type="button" className="btn btn-dark btn-sm" onClick={() => setSheet(false)}>Batal</button></div>
      </Modal>

      <Modal open={!!cropFile} onClose={cancelCrop} label="Atur crop foto profil" closeOnBackdrop={false}>
        {cropFile && <AvatarCropper file={cropFile} busy={busy} onCancel={cancelCrop} onSave={saveCrop} onError={(m) => toast(m, 'error')} />}
      </Modal>

      <div className="card block">
        <div className="pf-head"><h3>Penggunaan &amp; Kuota</h3>{!unlimited && <Link className="btn btn-dark btn-sm" to="/buy-plan">Upgrade</Link>}</div>
        <div className="pf-row"><span>Kuota harian (API)</span><span>{d ? (unlimited ? `${fmt(d.todayRequests)} request hari ini` : `${fmt(d.todayRequests)} / ${fmt(d.dailyLimit)} req`) : '—'}</span></div>
        {!unlimited && <div className="pf-bar"><i style={{ width: `${pct}%` }} /></div>}
        <div className="pf-row"><span>Total request</span><span>{fmt(d?.totalRequests)}</span></div>
      </div>

      <div className="card block pf-keycard">
        <div className="pf-head">
          <h3><span className="pf-title-icon"><KeyRound size={14} strokeWidth={3} /></span> API Key Management</h3>
          <div className="row-actions">{a && <button className="btn btn-line btn-sm" onClick={rotate} disabled={busy}><RefreshCw size={13} /> Rotate</button>}</div>
        </div>

        {a ? (
          <>
            <div className="pf-key-top"><span className="pf-label">Kunci akses utama</span><span className="key-tag">aktif</span></div>
            <div className="pf-key">
              <span>{fullKey && show ? fullKey : masked}</span>
              <button type="button" className="pf-key-btn" onClick={copy} aria-label="Copy API key"><Copy size={16} strokeWidth={2.6} /></button>
              <button type="button" className={`pf-key-btn pf-key-eye${fullKey ? '' : ' is-off'}`} onClick={() => (fullKey ? setShow(!show) : toast('Key lengkap hanya tersedia di perangkat yang membuatnya, buat ulang untuk melihatnya', 'error'))} aria-label={show ? 'Sembunyikan API key' : 'Tampilkan API key'} aria-pressed={show}>
                {fullKey && show ? <EyeOff size={16} strokeWidth={2.6} /> : <Eye size={16} strokeWidth={2.6} />}
              </button>
            </div>
            <div className="pf-key-stats">
              <span><Clock size={12} /> Dibuat <b>{fmtDate(a.createdAt)}</b></span>
              <span><Check size={12} strokeWidth={3} /> Dipakai <b>{fmt(a.total)}</b> kali</span>
            </div>
          </>
        ) : (
          <div className="pf-key-empty">
            <span className="pf-key-empty-icon"><KeyRound size={22} strokeWidth={2.6} /></span>
            <strong>Belum ada API key</strong>
            <p className="muted small">Buat key pertamamu untuk mulai memanggil API, key utuh hanya tampil sekali dan tersimpan di perangkat ini</p>
            <button type="button" className="btn btn-dark pf-create" onClick={createFirst} disabled={busy}><Plus size={14} strokeWidth={3} /> Buat API key</button>
          </div>
        )}

        <ol className="pf-steps">
          <li><i>1</i><span>Buat atau salin key di atas</span></li>
          <li><i>2</i><span>Kirim lewat header <code>X-API-Key</code></span></li>
          <li><i>3</i><span>Pantau pemakaian di <Link to="/dashboard">Dashboard</Link></span></li>
        </ol>
        <p className="pf-hint"><Terminal size={12} /> Key tambahan bisa dibuat dari <Link to="/dashboard">Dashboard</Link></p>

        {user.isOwner && (
          <form className="form pf-custom" onSubmit={(e) => void saveCustom(e)}>
            <label>
              <span className="pf-custom-title"><span className="pf-title-icon is-blue"><Plus size={13} strokeWidth={3} /></span> Custom API Key</span>
              <div className="neo-choice pf-target" role="radiogroup" aria-label="Untuk siapa">
                <button type="button" role="radio" aria-checked={!target} className={`neo-chip tone-owner${!target ? ' on' : ''}`} onClick={() => setTarget(null)}><UserRound size={13} /> Akun saya</button>
                <button type="button" role="radio" aria-checked={Boolean(target)} className={`neo-chip tone-premium${target ? ' on' : ''}`} onClick={() => setPicking(true)}>Member…</button>
              </div>
              {target && (
                <span className="pf-target-chip">
                  <span className="lb-avatar">{target.avatar ? <img src={target.avatar} alt="" referrerPolicy="no-referrer" /> : target.name.slice(0, 1).toUpperCase()}</span>
                  <span className="pf-target-name"><strong>{target.name}</strong><span className="muted small">{target.email}</span></span>
                  <button type="button" className="pf-key-btn" onClick={() => setTarget(null)} aria-label="Batalkan pilihan member"><X size={15} strokeWidth={2.8} /></button>
                </span>
              )}
              <input value={custom} onChange={(e) => setCustom(e.target.value)} placeholder="contoh: Seikaone" maxLength={100} autoComplete="off" spellCheck={false} />
            </label>
            <ul className="pf-rules">
              <li className={custom.trim().length >= 4 ? 'ok' : ''}><Check size={12} strokeWidth={3.4} /> 4 sampai 100 karakter</li>
              <li className={custom.trim() === '' || CUSTOM_KEY_RE.test(custom.trim()) ? 'ok' : 'bad'}><Check size={12} strokeWidth={3.4} /> huruf, angka, titik, strip, underscore</li>
            </ul>
            <p className="muted small">{target ? 'Key langsung aktif untuk member terpilih dan menggantikan key aktifnya' : 'Key aktif sebelumnya langsung diganti'}</p>
            <button className="btn btn-dark" disabled={busy || !CUSTOM_KEY_RE.test(custom.trim())}>{target ? `Aktifkan untuk ${target.name}` : 'Pakai API key ini'}</button>
          </form>
        )}
      </div>

      <form className="card block form" onSubmit={(e) => void saveName(e)}>
        <h3>Nama tampilan</h3>
        <label>Nama (tampil di leaderboard)<input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} required disabled={nameLocked} /></label>
        <p className="muted small">{user.isOwner ? 'Owner bebas mengganti nama kapan saja.' : nameLocked ? `Nama bisa diganti lagi pada ${fmtDate(user.nextNameChangeAt ?? null)}.` : 'Nama bisa diganti 7 hari sekali.'}</p>
        <button className="btn btn-dark" disabled={busy || nameLocked || !name.trim() || name.trim() === user.name}>Simpan</button>
      </form>
      <form className="card block form" onSubmit={savePassword}>
        <h3>Ganti password</h3>
        <label>Password saat ini<input type="password" value={current} onChange={(e) => setCurrent(e.target.value)} autoComplete="current-password" required /></label>
        <label>Password baru<input type="password" value={next} onChange={(e) => setNext(e.target.value)} autoComplete="new-password" minLength={8} required /></label>
        <div className="pf-password-strength" aria-live="polite">
          <div className="pf-strength-track" role="meter" aria-label="Tingkat keamanan password" aria-valuemin={0} aria-valuemax={4} aria-valuenow={passwordStrength}>
            <span style={{ width: `${passwordStrength * 25}%` }} data-level={passwordStrength} />
          </div>
          <div className="pf-strength-meta"><span>Kekuatan password</span><strong data-level={passwordStrength}>{next ? passwordStrengthLabel : 'Belum diisi'}</strong></div>
          <p className="muted small">Gunakan minimal 8 karakter, huruf besar dan kecil, angka, serta simbol.</p>
        </div>
        <button className="btn btn-dark" disabled={busy || !current || next.length < 8}>Ganti password</button>
      </form>
    </section>
  );
}
