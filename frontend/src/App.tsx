import { lazy, Suspense, useEffect, useState } from 'react';
import { Route, Routes, useLocation } from 'react-router-dom';
import { Shell } from './components/Shell';
import { Footer } from './components/Footer';
import { RequireAuth } from './components/RequireAuth';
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
const CustomEndpoints = lazy(() => import('./pages/CustomEndpoints'));
const Maintenance = lazy(() => import('./pages/Maintenance'));
const Information = lazy(() => import('./pages/Information'));
const Status = lazy(() => import('./pages/Status'));
const Legal = lazy(() => import('./pages/Legal'));
const Login = lazy(() => import('./pages/Login'));
const AuthCallback = lazy(() => import('./pages/AuthCallback'));
const NotFound = lazy(() => import('./pages/NotFound'));

export default function App() {
  const { pathname, hash } = useLocation();
  const { user } = useAuth();
  const [site, setSite] = useState<SiteSettings | null>(null);
  useEffect(() => { if (!hash) window.scrollTo(0, 0); }, [pathname, hash]);
  useEffect(() => {
    const ctrl = new AbortController();
    api.site(ctrl.signal).then(setSite).catch(() => {});
    return () => ctrl.abort();
  }, []);

  return (
    <>
      <a href="#main" className="skip">Lewati ke konten</a>
      <Shell />
      {site?.maintenance.enabled && !user?.isOwner && (
        <div className="container" style={{ paddingTop: 12 }}>
          <div className="card maintenance-bar" role="status">
            <strong>Maintenance.</strong> {site.maintenance.message || 'Sebagian layanan sedang dalam perawatan.'}
          </div>
        </div>
      )}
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
            <Route path="/custom-endpoints" element={<RequireAuth><CustomEndpoints /></RequireAuth>} />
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
