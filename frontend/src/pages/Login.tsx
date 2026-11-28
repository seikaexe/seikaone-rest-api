import { useEffect, useState, type FormEvent } from 'react';
import { Navigate, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { usePageMeta } from '../hooks/usePageMeta';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { api } from '../services/api';
import { PageHead } from '../components/ui';

export default function Login() {
  const [params, setParams] = useSearchParams();
  const mode = params.get('mode') === 'register' ? 'register' : 'login';
  usePageMeta(mode === 'register' ? 'Daftar' : 'Login');
  const { user, login, register } = useAuth();
  const [google, setGoogle] = useState<'loading' | 'on' | 'off' | 'down'>('loading');
  const nav = useNavigate();
  const loc = useLocation();
  const toast = useToast();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const oauthError = params.get('error');
  const oauthMessages: Record<string, string> = {
    GOOGLE_NOT_CONFIGURED: 'Login Google belum dikonfigurasi di server. Isi GOOGLE_CLIENT_ID dan GOOGLE_CLIENT_SECRET.',
    GOOGLE_DENIED: 'Login Google dibatalkan.',
    GOOGLE_STATE_INVALID: 'Sesi login Google kedaluwarsa atau cookie diblokir. Silakan coba lagi.',
    GOOGLE_CODE_MISSING: 'Google tidak mengirim kode otorisasi. Silakan coba lagi.',
    GOOGLE_TOKEN_INVALID: 'Token dari Google tidak lolos verifikasi. Silakan coba lagi.',
    GOOGLE_EMAIL_UNVERIFIED: 'Email Google kamu belum terverifikasi.',
    GOOGLE_MISMATCH: 'Email ini sudah terhubung ke akun Google lain.',
    GOOGLE_UNAVAILABLE: 'Google sedang tidak bisa dihubungi. Coba lagi sebentar.',
    GOOGLE_FAILED: 'Login Google gagal. Periksa konfigurasi server lalu coba lagi.',
    GOOGLE_EXCHANGE_FAILED: 'Google menolak proses login. Periksa redirect URI OAuth.',
  };
  const [error, setError] = useState('');
  const from = (loc.state as { from?: string } | null)?.from ?? '/dashboard';

  useEffect(() => {
    let active = true;
    const ctrl = new AbortController();
    const load = async (attempt: number): Promise<void> => {
      try {
        const cfg = await api.authConfig(ctrl.signal);
        if (active && !ctrl.signal.aborted) setGoogle(cfg.google ? 'on' : 'off');
      } catch {
        if (!active || ctrl.signal.aborted) return; // dibatalkan saat unmount != server mati
        if (attempt < 2) {
          await new Promise((resolve) => setTimeout(resolve, 400 * (attempt + 1)));
          if (active && !ctrl.signal.aborted) await load(attempt + 1);
          return;
        }
        setGoogle('down');
      }
    };
    void load(0);
    return () => { active = false; ctrl.abort(); };
  }, []);

  if (user) return <Navigate to={from} replace />;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      if (mode === 'register') await register(email.trim(), password, name.trim() || undefined);
      else await login(email.trim(), password);
      toast(mode === 'register' ? 'Akun dibuat' : 'Berhasil login', 'success');
      nav(from, { replace: true });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="container section narrow auth-page">
      <PageHead title={mode === 'register' ? 'Daftar' : 'Login'} desc={mode === 'register' ? 'Buat akun untuk mendapatkan API key.' : 'Masuk untuk membuka dashboard.'} />
      <form className="card form" onSubmit={submit}>
        {mode === 'register' && (
          <label>Nama (opsional)<input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} autoComplete="nickname" /></label>
        )}
        <label>Email<input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" placeholder="nama@gmail.com" /></label>
        <label>Password<input type="password" required minLength={mode === 'register' ? 8 : 1} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete={mode === 'register' ? 'new-password' : 'current-password'} />
          {mode === 'register' && <span className="muted small">Minimal 8 karakter.</span>}
        </label>
        {error && <p className="form-error" role="alert">{error}</p>}
        <button className="btn btn-dark btn-block" disabled={busy}>{busy ? 'Memproses…' : mode === 'register' ? 'Daftar' : 'Login'}</button>
        <p className="muted small center">
          {mode === 'register' ? 'Sudah punya akun? ' : 'Belum punya akun? '}
          <button type="button" className="link" onClick={() => setParams(mode === 'register' ? {} : { mode: 'register' })}>{mode === 'register' ? 'Login' : 'Daftar'}</button>
        </p>
      </form>
      <div className="divider" role="separator"><span>atau</span></div>
      <div className="card form google-box">
        <button type="button" className="btn btn-line btn-block" disabled={google !== 'on'} onClick={() => { window.location.assign(api.googleStartUrl()); }}>
          <svg aria-hidden="true" width="18" height="18" viewBox="0 0 48 48"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.76 7.18l7.73 6C44.42 37.96 46.98 31.87 46.98 24.55z"/><path fill="#FBBC05" d="M10.53 28.59A14.4 14.4 0 0 1 9.75 24c0-1.59.27-3.13.76-4.59l-7.98-6.19A23.9 23.9 0 0 0 0 24c0 3.87.93 7.52 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.91-5.8l-7.73-6c-2.15 1.45-4.9 2.3-8.18 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg>
          {google === 'loading' ? 'Memeriksa Google…' : google === 'on' ? 'Masuk dengan Google' : google === 'off' ? 'Google belum dikonfigurasi' : 'Server API tidak terjangkau'}
        </button>
        {google === 'down' && <p className="muted small">Frontend tidak bisa menghubungi backend. Pastikan backend berjalan di port 4000 (<code>npm run dev</code>) lalu muat ulang halaman.</p>}
        {google === 'off' && <p className="muted small">Backend aktif, tetapi GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET kosong di .env. Isi lalu restart backend.</p>}
        {oauthError && <p className="form-error" role="alert">{oauthMessages[oauthError] ?? `Login Google gagal (${oauthError}).`}</p>}
      </div>
    </section>
  );
}
