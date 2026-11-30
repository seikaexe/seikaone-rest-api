import { lazy, Suspense, useEffect, useState } from 'react';
import { Info as InfoIcon, X, Wrench } from 'lucide-react';
import { Route, Routes, useLocation } from 'react-router-dom';
import { Shell } from './components/Shell';
import { Footer } from './components/Footer';
import { RequireAuth } from './components/RequireAuth';
import { Reveal } from './components/Reveal';
import { useAuth } from './context/AuthContext';
import { api } from './services/api';
import type { SiteSettings } from './types';
import Home from './pages/Home';

const Dashboard = lazy(() => import('./pages/Dashboard'));
const Docs = lazy(() => import('./pages/Docs'));
const Leaderboard = lazy(() => import('./pages/Leaderboard'));
const Profile = lazy(() => import('./pages/Profile'));
const BuyPlan = lazy(() => import('./pages/BuyPlan'));
const CodeSnippet = lazy(() => import('./pages/CodeSnippet'));
const Changelog = lazy(() => import('./pages/Changelog'));
const Feedback = lazy(() => import('./pages/Feedback'));
const RequestLog = lazy(() => import('./pages/RequestLog'));
const Stats = lazy(() => import('./pages/Stats'));
const Maintenance = lazy(() => import('./pages/Maintenance'));
const Information = lazy(() => import('./pages/Information'));
const Status = lazy(() => import('./pages/Status'));
const Legal = lazy(() => import('./pages/Legal'));
const Login = lazy(() => import('./pages/Login'));
const AuthCallback = lazy(() => import('./pages/AuthCallback'));
const Admin = lazy(() => import('./pages/Admin'));
const NotFound = lazy(() => import('./pages/NotFound'));

export default function App() {
  const { pathname, hash } = useLocation();
  const { user } = useAuth();
  const [site, setSite] = useState<SiteSettings | null>(null);
  // Pengumuman yang sudah ditutup diingat per isi (updatedAt) selama sesi, jadi tidak muncul lagi saat pindah halaman / muat ulang.
  const [dismissedAt, setDismissedAt] = useState<string | null>(() => { try { return sessionStorage.getItem('seika-notice-dismissed-at'); } catch { return null; } });
  const [closing, setClosing] = useState(false);
  useEffect(() => { if (!hash) window.scrollTo(0, 0); }, [pathname, hash]);
  const info = site?.information;
  const noticeKey = info?.updatedAt ?? '';
  useEffect(() => {
    let alive = true;
    const load = () => api.site().then((value) => { if (alive) setSite(value); }).catch(() => {});
    load();
    const timer = window.setInterval(load, 15000);
    return () => { alive = false; window.clearInterval(timer); };
  }, []);

  if (site?.maintenance.enabled && !user?.isOwner) {
    return <div className="maintenance-screen"><div className="maintenance-panel"><Wrench size={34} /><span className="eyebrow">SEIKA ONE</span><h1>Sedang dalam pemeliharaan</h1><p>{site.maintenance.message || 'Kami sedang melakukan pemeliharaan layanan agar pengalaman penggunaan tetap optimal'}</p><small>Silakan kembali beberapa saat lagi</small></div></div>;
  }

  const hasNotice = Boolean(info?.title.trim() || info?.body.trim());
  const showNotice = hasNotice && dismissedAt !== noticeKey;
  const closeNotice = () => setClosing(true);
  const finishClose = () => {
    try { sessionStorage.setItem('seika-notice-dismissed-at', noticeKey); } catch { /* storage diblokir */ }
    setDismissedAt(noticeKey);
    setClosing(false);
  };
  return (
    <>
      {showNotice && (
        <Reveal key={noticeKey} className="site-notice" show={!closing} onHidden={finishClose}>
          <div className="site-notice-inner" role="status">
            <span className="site-notice-icon" aria-hidden="true"><InfoIcon size={16} /></span>
            <div className="site-notice-text"><strong>{info?.title || 'Informasi Seika One'}</strong>{info?.body && <p>{info.body}</p>}</div>
            <button type="button" aria-label="Tutup informasi" onClick={closeNotice}><X size={16} /></button>
          </div>
        </Reveal>
      )}
      <a href="#main" className="skip">Lewati ke konten</a>
      <Shell />
      <main id="main">
        <Suspense fallback={<div className="container section"><p className="muted">Memuat…</p></div>}>
          <Routes>
            <Route path="/" element={<Home />} />
            <Route path="/login" element={<Login />} />
            <Route path="/auth/callback" element={<AuthCallback />} />
            <Route path="/dashboard" element={<RequireAuth><Dashboard /></RequireAuth>} />
            <Route path="/profile" element={<RequireAuth><Profile /></RequireAuth>} />
            <Route path="/request-log" element={<RequireAuth><RequestLog /></RequireAuth>} />
            <Route path="/docs" element={<Docs />} />
            <Route path="/leaderboard" element={<Leaderboard />} />
            <Route path="/buy-plan" element={<BuyPlan />} />
            <Route path="/code-snippet" element={<CodeSnippet />} />
            <Route path="/changelog" element={<Changelog />} />
            <Route path="/feedback" element={<Feedback />} />
            <Route path="/stats" element={<Stats />} />
            <Route path="/admin" element={<RequireAuth><Admin /></RequireAuth>} />
            <Route path="/maintenance" element={<RequireAuth><Maintenance /></RequireAuth>} />
            <Route path="/information" element={<Information />} />
            <Route path="/status" element={<Status />} />
            <Route path="/privacy" element={<Legal kind="privacy" />} />
            <Route path="/terms" element={<Legal kind="terms" />} />
            <Route path="*" element={<NotFound />} />
          </Routes>
        </Suspense>
      </main>
      <Footer />
    </>
  );
}
