import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { authConfigured } from './config';

export interface AuthUser {
  userId: string;
  username: string;
  email?: string;
  name?: string;
}

type AuthStatus = 'loading' | 'authenticated' | 'unauthenticated';

interface AuthContextValue {
  status: AuthStatus;
  user: AuthUser | null;
  configured: boolean;
  refresh: () => Promise<void>;
  getAccessToken: () => Promise<string | undefined>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider = ({ children }: { children: ReactNode }) => {
  const [status, setStatus] = useState<AuthStatus>(authConfigured ? 'loading' : 'unauthenticated');
  const [user, setUser] = useState<AuthUser | null>(null);

  const refresh = useCallback(async () => {
    if (!authConfigured) {
      return;
    }
    try {
      const { fetchAuthSession, getCurrentUser } = await import('aws-amplify/auth');
      const session = await fetchAuthSession();
      if (!session.tokens?.idToken) throw new Error('No active session.');
      const current = await getCurrentUser();
      const claims = session.tokens?.idToken?.payload;
      const email = typeof claims?.email === 'string' ? claims.email : current.signInDetails?.loginId;
      const name = typeof claims?.name === 'string' ? claims.name : undefined;
      setUser({ userId: current.userId, username: current.username, ...(email ? { email } : {}), ...(name ? { name } : {}) });
      setStatus('authenticated');
    } catch {
      setUser(null);
      setStatus('unauthenticated');
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => { void refresh(); }, 0);
    return () => window.clearTimeout(timer);
  }, [refresh]);

  const getAccessToken = useCallback(async () => {
    if (!authConfigured) return undefined;
    const { fetchAuthSession } = await import('aws-amplify/auth');
    const session = await fetchAuthSession();
    return session.tokens?.accessToken?.toString();
  }, []);

  const logout = useCallback(async () => {
    if (authConfigured) {
      const { signOut } = await import('aws-amplify/auth');
      await signOut();
    }
    setUser(null);
    setStatus('unauthenticated');
  }, []);

  const value = useMemo(() => ({ status, user, configured: authConfigured, refresh, getAccessToken, logout }), [status, user, refresh, getAccessToken, logout]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export const useAuth = () => {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth must be used inside AuthProvider.');
  return value;
};
