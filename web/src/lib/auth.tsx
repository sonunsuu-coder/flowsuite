import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { api, refreshSession, setAccessToken } from './api';
import type { Session } from './types';

interface AuthContextValue {
  session: Session | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<Session>;
  register: (input: {
    name: string;
    orgName: string;
    email: string;
    password: string;
  }) => Promise<Session>;
  logout: () => Promise<void>;
  setSession: (session: Session) => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [session, setSessionState] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const sessionRef = useRef<Session | null>(null);

  const clearSession = useCallback(() => {
    sessionRef.current = null;
    setAccessToken(null);
    setSessionState(null);
    queryClient.clear();
  }, [queryClient]);

  const setSession = useCallback(
    (next: Session) => {
      const current = sessionRef.current;
      if (
        !current ||
        current.user.id !== next.user.id ||
        current.organization.id !== next.organization.id
      ) {
        // Never let React Query serve one user's cached workspace to another.
        queryClient.clear();
      }
      sessionRef.current = next;
      setAccessToken(next.accessToken);
      setSessionState(next);
    },
    [queryClient],
  );

  useEffect(() => {
    let active = true;

    refreshSession().then((restored) => {
      if (!active) return;
      if (restored) setSession(restored);
      setLoading(false);
    });

    const onSession = (event: Event) => {
      const detail = (event as CustomEvent<Session>).detail;
      if (detail) setSession(detail);
    };
    const onLogout = () => clearSession();

    window.addEventListener('flowsuite:session', onSession);
    window.addEventListener('flowsuite:logout', onLogout);
    return () => {
      active = false;
      window.removeEventListener('flowsuite:session', onSession);
      window.removeEventListener('flowsuite:logout', onLogout);
    };
  }, [clearSession, setSession]);

  const login = useCallback(
    async (email: string, password: string) => {
      const next = await api.post<Session>('/auth/login', { email, password });
      setSession(next);
      return next;
    },
    [setSession],
  );

  const register = useCallback(
    async (input: { name: string; orgName: string; email: string; password: string }) => {
      const next = await api.post<Session>('/auth/register', input);
      setSession(next);
      return next;
    },
    [setSession],
  );

  const logout = useCallback(async () => {
    try {
      await api.post('/auth/logout');
    } catch {
      // Local sign-out should succeed even if the API is unreachable.
    }
    clearSession();
  }, [clearSession]);

  const value = useMemo(
    () => ({ session, loading, login, register, logout, setSession }),
    [session, loading, login, register, logout, setSession],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used inside AuthProvider');
  return context;
}

export function useCurrentSession(): Session {
  const { session } = useAuth();
  if (!session) throw new Error('A session is required for this view');
  return session;
}
