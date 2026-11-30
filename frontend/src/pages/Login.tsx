import { useEffect, useState, type FormEvent } from 'react';
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { Activity, AlertCircle, ArrowLeft, BookOpen, Eye, EyeOff, KeyRound, MailCheck } from 'lucide-react';
import { usePageMeta } from '../hooks/usePageMeta';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { api } from '../services/api';
import { Logo } from '../components/icons';
import '../styles/auth.css';

const OAUTH_MESSAGES: Record<string, string> = {
  GOOGLE_NOT_CONFIGURED: 'Login Google belum dikonfigurasi di server',
  GOOGLE_DENIED: 'Login Google dibatalkan',
  GOOGLE_STATE_INVALID: 'Sesi login Google kedaluwarsa atau cookie diblokir, silakan coba lagi',
  GOOGLE_CODE_MISSING: 'Google tidak mengirim kode otorisasi, silakan coba lagi',
  GOOGLE_TOKEN_INVALID: 'Token dari Google tidak lolos verifikasi, silakan coba lagi',
  GOOGLE_EMAIL_UNVERIFIED: 'Email Google kamu belum terverifikasi',
  GOOGLE_MISMATCH: 'Email ini sudah terhubung ke akun Google lain',
  GOOGLE_UNAVAILABLE: 'Google sedang tidak bisa dihubungi, coba lagi sebentar',
  GOOGLE_FAILED: 'Login Google gagal, silakan coba lagi',
  GOOGLE_EXCHANGE_FAILED: 'Google menolak proses login, periksa redirect URI OAuth',
};

const GoogleIcon = () => (
  <svg aria-hidden="true" width="16" height="16" viewBox="0 0 48 48"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.76 7.18l7.73 6C44.42 37.96 46.98 31.87 46.98 24.55z"/><path fill="#FBBC05" d="M10.53 28.59A14.4 14.4 0 0 1 9.75 24c0-1.59.27-3.13.76-4.59l-7.98-6.19A23.9 23.9 0 0 0 0 24c0 3.87.93 7.52 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.91-5.8l-7.73-6c-2.15 1.45-4.9 2.3-8.18 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg>
);

export default function Login() {
  const [params, setParams] = useSearchParams();
  const mode = params.get('mode') === 'register' ? 'register' : 'login';
  const isRegister = mode === 'register';
  usePageMeta(isRegister ? 'Daftar' : 'Login');
  const { user, login, register } = useAuth();
  const [google, setGoogle] = useState<'loading' | 'on' | 'off' | 'down'>('loading');
  const [downWhy, setDownWhy] = useState('');
  const nav = useNavigate();
  const loc = useLocation();
  const toast = useToast();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // Pendaftaran: langkah 1 = isi data, langkah 2 = masukkan kode OTP yang dikirim ke email (Resend).
  const [otpOn, setOtpOn] = useState(true);
  const [step, setStep] = useState<'form' | 'code'>('form');
  const [otpToken, setOtpToken] = useState('');
  const [code, setCode] = useState('');
  const [cooldown, setCooldown] = useState(0);
  const oauthError = params.get('error');
  const from = (loc.state as { from?: string } | null)?.from ?? '/dashboard';

  useEffect(() => {
    let active = true;
    const ctrl = new AbortController();
    const load = async (attempt: number): Promise<void> => {
      try {
        const cfg = await api.authConfig(ctrl.signal);
        if (active && !ctrl.signal.aborted) { setGoogle(cfg.google ? 'on' : 'off'); setOtpOn(cfg.registerOtp !== false); }
      } catch (e) {
        if (!active || ctrl.signal.aborted) return; // dibatalkan saat unmount != server mati
        if (attempt < 2) {
          await new Promise((resolve) => setTimeout(resolve, 400 * (attempt + 1)));
          if (active && !ctrl.signal.aborted) await load(attempt + 1);
          return;
        }
        setDownWhy(e instanceof Error && 'code' in e ? ` (${String((e as { code: unknown }).code)})` : '');
        setGoogle('down');
      }
    };
    void load(0);
    return () => { active = false; ctrl.abort(); };
  }, []);

  // Hitung mundur tombol "Kirim ulang kode".
  useEffect(() => {
    if (cooldown <= 0) return;
    const t = window.setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => window.clearTimeout(t);
  }, [cooldown]);

  if (user) return <Navigate to={from} replace />;

  const sendCode = async () => {
    const r = await api.registerOtp(email.trim());
    setOtpToken(r.token);
    setCode('');
    setCooldown(r.resendInSec);
    setStep('code');
  };

  const resend = async () => {
    setBusy(true);
    setError('');
    try { await sendCode(); toast('Kode baru dikirim ke email kamu', 'success'); }
    catch (err) { setError((err as Error).message); } finally { setBusy(false); }
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      if (isRegister && otpOn && step === 'form') {
        await sendCode();
        toast('Kode verifikasi dikirim ke email kamu', 'success');
        return;
      }
      if (isRegister) await register(email.trim(), password, name.trim() || undefined, otpOn ? { token: otpToken, code: code.trim() } : undefined);
      else await login(email.trim(), password);
      toast(isRegister ? 'Akun dibuat' : 'Berhasil login', 'success');
      nav(from, { replace: true });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const switchMode = (m: 'login' | 'register') => { setError(''); setStep('form'); setCode(''); setParams(m === 'register' ? { mode: 'register' } : {}); };
  const verifying = isRegister && otpOn && step === 'code';
  const googleNote = google === 'off' ? 'Login Google belum diaktifkan' : google === 'down' ? `Server tidak terjangkau${downWhy}, muat ulang halaman sebentar lagi` : '';
  const shownError = error || (oauthError ? (OAUTH_MESSAGES[oauthError] ?? `Login Google gagal (${oauthError})`) : '');

  return (
    <section className="au-wrap">
      <div className="au-shell">
        <aside className="au-side" aria-hidden="true">
          <div>
            <span className="au-brand"><Logo size={26} /> Seika One</span>
            <h2>REST API dengan manajemen API key</h2>
            <p>Satu akun untuk membuat key, memantau pemakaian, dan memanggil endpoint</p>
          </div>
          <ul className="au-points">
            <li><i><KeyRound size={13} /></i> API key siap pakai dalam hitungan detik</li>
            <li><i><Activity size={13} /></i> Pantau request, kuota, dan log</li>
            <li><i><BookOpen size={13} /></i> Dokumentasi dan contoh kode lengkap</li>
          </ul>
        </aside>

        <div className="au-main">
          <div className="au-mobile-brand"><Logo size={24} /> Seika One</div>
          <h1>{verifying ? 'Verifikasi email' : isRegister ? 'Buat akun baru' : 'Selamat datang kembali'}</h1>
          <p className="au-sub">{verifying ? 'Masukkan kode 6 digit yang kami kirim' : isRegister ? 'Daftar untuk mendapatkan API key' : 'Masuk untuk membuka dashboard'}</p>

          <div className="au-tabs" role="tablist" aria-label="Masuk atau daftar">
            <button type="button" role="tab" className="au-tab" aria-selected={!isRegister} onClick={() => switchMode('login')}>Login</button>
            <button type="button" role="tab" className="au-tab" aria-selected={isRegister} onClick={() => switchMode('register')}>Daftar</button>
          </div>

          {!verifying && (<>
            <button type="button" className="btn btn-line au-google" disabled={google !== 'on'} onClick={() => { window.location.assign(api.googleStartUrl()); }}>
              <GoogleIcon />
              {google === 'loading' ? 'Memeriksa Google…' : 'Lanjutkan dengan Google'}
            </button>
            {googleNote && <p className="au-note">{googleNote}</p>}

            <div className="au-or" role="separator">atau email</div>
          </>)}

          {verifying ? (
            <form className="au-form au-otp" onSubmit={submit}>
              <div className="au-otp-info" role="status">
                <MailCheck size={16} aria-hidden="true" />
                <span>Kode dikirim ke <strong>{email.trim()}</strong>. Cek folder Inbox atau Spam, kode berlaku 10 menit.</span>
              </div>
              <label>Kode verifikasi
                <input className="au-code" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} required autoFocus autoComplete="one-time-code" placeholder="••••••" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} />
              </label>
              {shownError && <p className="au-error" role="alert"><AlertCircle size={13} /> <span>{shownError}</span></p>}
              <button className="btn btn-dark au-submit" disabled={busy || code.length !== 6}>{busy ? 'Memproses…' : 'Verifikasi & buat akun'}</button>
              <div className="au-otp-actions">
                <button type="button" className="au-linkbtn" onClick={() => { setStep('form'); setError(''); }}><ArrowLeft size={12} /> Ganti email</button>
                <button type="button" className="au-linkbtn" disabled={busy || cooldown > 0} onClick={resend}>{cooldown > 0 ? `Kirim ulang (${cooldown}d)` : 'Kirim ulang kode'}</button>
              </div>
            </form>
          ) : (
            <form className="au-form" onSubmit={submit}>
              {isRegister && (
                <label>Nama <span className="au-hint">(opsional)</span>
                  <input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} autoComplete="nickname" placeholder="Nama tampilan" />
                </label>
              )}
              <label>Email
                <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" placeholder="nama@gmail.com" />
              </label>
              <label>Password
                <span className="au-pass">
                  <input type={showPass ? 'text' : 'password'} required minLength={isRegister ? 8 : 1} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete={isRegister ? 'new-password' : 'current-password'} placeholder={isRegister ? 'Minimal 8 karakter' : 'Password kamu'} />
                  <button type="button" className="au-eye" onClick={() => setShowPass((v) => !v)} aria-label={showPass ? 'Sembunyikan password' : 'Tampilkan password'}>{showPass ? <EyeOff size={14} /> : <Eye size={14} />}</button>
                </span>
              </label>
              {shownError && <p className="au-error" role="alert"><AlertCircle size={13} /> <span>{shownError}</span></p>}
              <button className="btn btn-dark au-submit" disabled={busy}>{busy ? 'Memproses…' : isRegister ? (otpOn ? 'Kirim kode verifikasi' : 'Buat akun') : 'Login'}</button>
            </form>
          )}

          <p className="au-foot">Dengan melanjutkan kamu menyetujui <Link to="/terms">Syarat</Link> dan <Link to="/privacy">Kebijakan Privasi</Link></p>
        </div>
      </div>
    </section>
  );
}
