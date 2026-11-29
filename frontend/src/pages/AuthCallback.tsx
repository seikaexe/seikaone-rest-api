import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { api, tokenStore } from '../services/api';
import { usePageMeta } from '../hooks/usePageMeta';

export default function AuthCallback() {
  usePageMeta('Memproses login Google');
  const { setUser } = useAuth();
  const navigate = useNavigate();
  const [message, setMessage] = useState('Memverifikasi akun Google…');

  useEffect(() => {
    let active = true;
    const token = new URLSearchParams(window.location.hash.slice(1)).get('token');
    if (!token) {
      setMessage('Token login tidak ditemukan. Silakan coba lagi.');
      navigate('/login?error=GOOGLE_FAILED', { replace: true });
      return () => { active = false; };
    }
    tokenStore.set(token);
    api.me().then(({ user }) => {
      if (!active) return;
      setUser(user);
      window.history.replaceState(null, '', window.location.pathname);
      navigate('/dashboard', { replace: true });
    }).catch(() => {
      tokenStore.clear();
      if (active) {
        setMessage('Login gagal diverifikasi. Silakan coba lagi.');
        navigate('/login?error=GOOGLE_FAILED', { replace: true });
      }
    });
    return () => { active = false; };
  }, [navigate, setUser]);

  return <section className="container section narrow"><div className="card"><p>{message}</p></div></section>;
}
