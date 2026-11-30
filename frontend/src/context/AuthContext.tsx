import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api, ApiError, setUnauthorizedHandler, tokenStore, userCache } from '../services/api';
import { useToast } from './ToastContext';
import type { User } from '../types';

interface AuthState {
  user: User | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<void>;
  register: (email: string, password: string, name?: string, otp?: { token: string; code: string }) => Promise<void>;
  logout: () => void;
  setUser: (u: User) => void;
}

const Ctx = createContext<AuthState | null>(null);

export function useAuth(): AuthState {
  const v = useContext(Ctx);
  if (!v) throw new Error('useAuth harus dipakai di dalam AuthProvider');
  return v;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function AuthProvider({ children }: { children: ReactNode }) {
  const toast = useToast();
  // Ada token + salinan profil: tampil langsung dan diverifikasi di latar belakang, jadi reload tidak "mengedip" ke halaman login.
  const [user, setUserState] = useState<User | null>(() => (tokenStore.get() ? userCache.get() : null));
  const [loading, setLoading] = useState<boolean>(() => !!tokenStore.get() && !userCache.get());

  const setUser = useCallback((u: User) => { userCache.set(u); setUserState(u); }, []);

  // 'ok' | 'invalid' (server menolak token) | 'unreachable' (jaringan/server bermasalah: JANGAN logout).
  const verify = useCallback(async (signal?: AbortSignal): Promise<'ok' | 'invalid' | 'unreachable'> => {
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const r = await api.me(signal);
        setUser(r.user);
        return 'ok';
      } catch (e) {
        if (signal?.aborted) return 'unreachable';
        if (e instanceof ApiError && e.status === 401) {
          if (attempt < 1) { await sleep(700); continue; } // sekali lagi: instance server lain mungkin belum sinkron
          return 'invalid';
        }
        await sleep(500 * (attempt + 1));
      }
    }
    return 'unreachable';
  }, [setUser]);

  const expire = useCallback(() => {
    tokenStore.clear();
    setUserState(null);
    setLoading(false);
    toast('Sesi login berakhir, silakan login lagi', 'info');
  }, [toast]);

  useEffect(() => {
    if (!tokenStore.get()) return;
    let active = true;
    const ctrl = new AbortController();
    (async () => {
      for (;;) {
        const r = await verify(ctrl.signal);
        if (!active || ctrl.signal.aborted) return;
        if (r === 'ok') { setLoading(false); return; }
        if (r === 'invalid') { expire(); return; }
        // Server tidak terjangkau: token dipertahankan, coba lagi. Dengan salinan profil halaman tetap bisa dipakai.
        setLoading(false);
        await sleep(4000);
        if (!active || ctrl.signal.aborted) return;
      }
    })();
    return () => { active = false; ctrl.abort(); };
  }, [verify, expire]);

  // Request lain mendapat 401 berulang: verifikasi sesi. Hanya logout bila server memang menolak token.
  useEffect(() => {
    let checking = false;
    setUnauthorizedHandler(() => {
      if (checking || !tokenStore.get()) return;
      checking = true;
      void verify().then((r) => { if (r === 'invalid') expire(); }).finally(() => { checking = false; });
    });
    return () => setUnauthorizedHandler(null);
  }, [verify, expire]);

  const login = useCallback(async (email: string, password: string) => {
    const r = await api.login({ email, password });
    tokenStore.set(r.token);
    setUser(r.user);
  }, [setUser]);

  const register = useCallback(async (email: string, password: string, name?: string, otp?: { token: string; code: string }) => {
    const r = await api.register({ email, password, ...(name ? { name } : {}), ...(otp ? { otpToken: otp.token, code: otp.code } : {}) });
    tokenStore.set(r.token);
    setUser(r.user);
  }, [setUser]);

  const logout = useCallback(() => { tokenStore.clear(); setUserState(null); }, []);

  const value = useMemo(() => ({ user, loading, login, register, logout, setUser }), [user, loading, login, register, logout, setUser]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
