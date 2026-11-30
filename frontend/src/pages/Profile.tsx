import { useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { Camera, Copy, Eye, EyeOff, ImagePlus, RefreshCw, Shuffle, Trash2 } from 'lucide-react';
import { api, apiKeyStore } from '../services/api';
import { useFetch } from '../hooks/useFetch';
import { usePageMeta } from '../hooks/usePageMeta';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { Modal } from '../components/Modal';
import { VerifiedBadge } from '../components/icons';
import { PageHead, fmt, fmtDate } from '../components/ui';
import '../styles/profile.css';

const AVATAR_SIZE = 256;
const AVATAR_MAX_CHARS = 200_000; // batas server: ~150 KB setelah decode

// Foto dari kamera/album bisa berukuran besar: di-crop persegi dan dikecilkan di browser sebelum diunggah.
async function toAvatarDataUrl(file: File, zoom = 1, offsetX = 0, offsetY = 0): Promise<string> {
  if (!file.type.startsWith('image/')) throw new Error('File yang dipilih bukan gambar');
  if (file.size > 20 * 1024 * 1024) throw new Error('Foto terlalu besar (maks 20 MB)');
  const src = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Foto tidak bisa dibaca, coba format JPG, PNG, atau WebP'));
      el.src = src;
    });
    const baseSide = Math.min(img.naturalWidth, img.naturalHeight);
    if (!baseSide) throw new Error('Foto tidak valid');
    const side = baseSide / Math.max(1, Math.min(3, zoom));
    const maxX = (img.naturalWidth - side) / 2;
    const maxY = (img.naturalHeight - side) / 2;
    const centerX = img.naturalWidth / 2 + maxX * Math.max(-1, Math.min(1, offsetX / 100));
    const centerY = img.naturalHeight / 2 + maxY * Math.max(-1, Math.min(1, offsetY / 100));
    const canvas = document.createElement('canvas');
    canvas.width = AVATAR_SIZE;
    canvas.height = AVATAR_SIZE;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Browser tidak mendukung pemrosesan foto');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, AVATAR_SIZE, AVATAR_SIZE);
    ctx.drawImage(img, centerX - side / 2, centerY - side / 2, side, side, 0, 0, AVATAR_SIZE, AVATAR_SIZE);
    for (const q of [0.85, 0.7, 0.5]) {
      const url = canvas.toDataURL('image/jpeg', q);
      if (url.length <= AVATAR_MAX_CHARS) return url;
    }
    throw new Error('Foto terlalu besar setelah dikompres');
  } finally {
    URL.revokeObjectURL(src);
  }
}

const CUSTOM_KEY_RE = /^[A-Za-z0-9_.-]{16,100}$/;
// Key lengkap yang terakhir dibuat di perangkat ini (server hanya menyimpan hash). Dipakai agar key tetap terlihat setelah halaman dimuat ulang.
const randomKey = () => {
  const b = new Uint8Array(24);
  crypto.getRandomValues(b);
  return `sk_owner_${btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')}`;
};

export default function Profile() {
  usePageMeta('Profile');
  const { user, setUser } = useAuth();
  const toast = useToast();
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
  const [sheet, setSheet] = useState(false);
  const [cropFile, setCropFile] = useState<File | null>(null);
  const [cropUrl, setCropUrl] = useState<string | null>(null);
  const [cropZoom, setCropZoom] = useState(1);
  const [cropX, setCropX] = useState(0);
  const [cropY, setCropY] = useState(0);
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
  const saveName = (e: FormEvent) => { e.preventDefault(); void run(async () => { setUser((await api.updateMe(name.trim())).user); toast('Profil disimpan', 'success'); }); };
  const savePassword = (e: FormEvent) => { e.preventDefault(); void run(async () => { await api.changePassword(current, next); setCurrent(''); setNext(''); toast('Password diganti', 'success'); }); };

  const remember = (key: string) => {
    setFresh(key);
    setShow(true);
    apiKeyStore.set(key);
  };
  const rotate = () => {
    if (data?.active && !window.confirm('Key lama akan dihapus permanen, lanjut?')) return;
    void run(async () => { const r = await api.rotateKey(); remember(r.key); toast('API key baru dibuat, salin sekarang', 'success'); retry(); });
  };
  const saveCustom = (e: FormEvent) => {
    e.preventDefault();
    const key = custom.trim();
    if (!CUSTOM_KEY_RE.test(key)) { toast('API key custom 16-100 karakter: huruf, angka, titik, strip, underscore', 'error'); return; }
    if (data?.active && !window.confirm('Key aktif sebelumnya akan dihapus permanen, lanjut?')) return;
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
    setSheet(false);
    setCropFile(file); setCropUrl(URL.createObjectURL(file)); setCropZoom(1); setCropX(0); setCropY(0);
  };
  const removePhoto = () => { setSheet(false); void run(async () => { setUser((await api.clearAvatar()).user); toast('Foto profil dihapus', 'success'); }); };
  const cancelCrop = () => { if (cropUrl) URL.revokeObjectURL(cropUrl); setCropUrl(null); setCropFile(null); };
  const applyCrop = () => {
    if (!cropFile) return;
    const file = cropFile;
    void run(async () => { const image = await toAvatarDataUrl(file, cropZoom, cropX, cropY); setUser((await api.setAvatar(image)).user); toast('Foto profil diperbarui', 'success'); cancelCrop(); });
  };

  const d = data?.dash;
  const unlimited = user.unlimited;
  const pct = d && !unlimited && d.dailyLimit ? Math.min(100, Math.round((d.todayRequests / Math.max(1, d.dailyLimit)) * 100)) : 0;
  const a = data?.active;
  const masked = a ? `${a.prefix}••••••••${a.last4}` : 'Belum ada API key';
  // Key lengkap: yang baru dibuat, atau yang tersimpan di perangkat ini bila cocok dengan key aktif (awalan + 4 akhir).
  const saved = apiKeyStore.get();
  const fullKey = fresh ?? (a && saved.length >= 16 && saved.startsWith(a.prefix) && saved.endsWith(a.last4) ? saved : null);

  return (
    <section className="container section narrow pf-page">
      <PageHead eyebrow="Account" title="Profile" desc="Kelola identitas, keamanan, dan penggunaan API" />
      <div className="card pf-card">
        <div className="pf-avatar-wrap">
          <div className="pf-avatar">{user.avatar ? <img src={user.avatar} alt={`Foto profil ${user.name}`} referrerPolicy="no-referrer" /> : user.name.slice(0, 1).toUpperCase()}</div>
          <button type="button" className="pf-cam" onClick={() => setSheet(true)} disabled={busy} aria-label="Ubah foto profil"><Camera size={15} /></button>
        </div>
        <div className="pf-name">{user.name}{user.verified && <VerifiedBadge size={20} />}</div>
        <div className="muted small">{user.email}</div>
        <div className="pf-badges">
          <span className="badge">{user.isOwner ? 'Owner' : `${user.planName} Plan`}</span>
        </div>
        <div className="pf-since">Terdaftar sejak {fmtDate(user.createdAt)}</div>
        <input ref={cameraRef} type="file" accept="image/*" capture="user" hidden onChange={pickPhoto} />
        <input ref={albumRef} type="file" accept="image/*" hidden onChange={pickPhoto} />
      </div>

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

      <Modal open={!!cropFile} onClose={cancelCrop} label="Atur crop foto profil">
        <h3>Atur foto profil</h3>
        {cropUrl && <div className="pf-crop-frame"><img src={cropUrl} alt="Pratinjau crop foto profil" style={{ transform: `scale(${cropZoom})`, objectPosition: `${50 + cropX / 2}% ${50 + cropY / 2}%` }} /></div>}
        <div className="pf-crop-controls">
          <label>Zoom <input type="range" min="1" max="3" step="0.05" value={cropZoom} onChange={(e) => setCropZoom(Number(e.target.value))} /></label>
          <label>Geser horizontal <input type="range" min="-100" max="100" value={cropX} onChange={(e) => setCropX(Number(e.target.value))} /></label>
          <label>Geser vertikal <input type="range" min="-100" max="100" value={cropY} onChange={(e) => setCropY(Number(e.target.value))} /></label>
        </div>
        <div className="modal-actions"><button type="button" className="btn btn-line" onClick={cancelCrop}>Batal</button><button type="button" className="btn btn-dark" disabled={busy} onClick={applyCrop}>{busy ? 'Menyimpan…' : 'Gunakan foto'}</button></div>
      </Modal>

      <div className="card block">
        <div className="pf-head"><h3>Penggunaan &amp; Kuota</h3>{!unlimited && <Link className="btn btn-dark btn-sm" to="/buy-plan">Upgrade</Link>}</div>
        <div className="pf-row"><span>Kuota harian (API)</span><span>{d ? (unlimited ? `${fmt(d.todayRequests)} request hari ini` : `${fmt(d.todayRequests)} / ${fmt(d.dailyLimit)} req`) : '—'}</span></div>
        {!unlimited && <div className="pf-bar"><i style={{ width: `${pct}%` }} /></div>}
        <div className="pf-row"><span>Total request</span><span>{fmt(d?.totalRequests)}</span></div>
      </div>

      <div className="card block">
        <div className="pf-head"><h3>API Key Management</h3><div className="row-actions">{a && <button className="btn btn-line btn-sm" onClick={rotate} disabled={busy}><RefreshCw size={13} /> Rotate</button>}</div></div>
        <span className="pf-label">Kunci akses utama{a?.custom ? ' · custom' : ''}</span>
        <div className="pf-key">
          <span>{fullKey && show ? fullKey : masked}</span>
          {fullKey && <button onClick={() => setShow(!show)} aria-label="Tampilkan atau sembunyikan key">{show ? <EyeOff size={15} /> : <Eye size={15} />}</button>}
          <button onClick={copy} aria-label="Copy API key"><Copy size={15} /></button>
        </div>
        <p className="muted small pf-note">{a ? '' : <>Belum ada API key, buat di <Link to="/dashboard">Dashboard</Link> · </>}Status: {a ? 'Aktif' : 'Belum dibuat'} · Total digunakan: {fmt(a?.total)} · Pakai lewat header <code>X-API-Key</code></p>

        {user.isOwner && a && (
          <form className="form pf-custom" onSubmit={saveCustom}>
            <label>
              Custom API Key (khusus Owner)
              <div className="pf-custom-row">
                <input value={custom} onChange={(e) => setCustom(e.target.value)} placeholder="isi bebas, 16-100 karakter" maxLength={100} autoComplete="off" spellCheck={false} />
                <button type="button" className="btn btn-line btn-sm" onClick={() => setCustom(randomKey())} aria-label="Isi dengan key acak"><Shuffle size={14} /> Acak</button>
              </div>
            </label>
            <p className="muted small">Huruf, angka, titik (.), strip (-), dan underscore (_), bisa diganti kapan saja; key aktif sebelumnya langsung dihapus, key Owner tanpa batas request, jadi pakai isi yang panjang dan sulit ditebak</p>
            <button className="btn btn-dark" disabled={busy || !CUSTOM_KEY_RE.test(custom.trim())}>Pakai API key ini</button>
          </form>
        )}
      </div>

      <form className="card block form" onSubmit={saveName}>
        <h3>Nama tampilan</h3>
        <label>Nama (tampil di leaderboard)<input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} required /></label>
        <button className="btn btn-dark" disabled={busy || !name.trim() || name.trim() === user.name}>Simpan</button>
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
