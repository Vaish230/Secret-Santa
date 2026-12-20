import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { UserProfile } from '@sss/shared';
import { apiGet, apiPatch } from '../api/client';
import { authConfigError, authConfigured, localTestMode, requireAuthConfiguration } from './config';
import { restoreLocalSession, signOutLocalSession } from './local-session';
import { getCurrentAccessToken } from './token';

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
  authError: string | null;
  refresh: () => Promise<AuthUser | null>;
  getAccessToken: () => Promise<string | undefined>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider = ({ children }: { children: ReactNode }) => {
  const [status, setStatus] = useState<AuthStatus>(localTestMode || authConfigured ? 'loading' : 'unauthenticated');
  const [user, setUser] = useState<AuthUser | null>(null);
  const [authError, setAuthError] = useState<string | null>(localTestMode ? null : authConfigError ?? null);
  const syncedCognitoUsersRef = useRef<Set<string>>(new Set());

  const ensureCognitoProfileName = useCallback(async (userId: string, name: string) => {
    const trimmed = name.trim();
    if (!trimmed || syncedCognitoUsersRef.current.has(userId)) return;
    syncedCognitoUsersRef.current.add(userId);
    try {
      const profile = await apiGet<UserProfile>('/me/profile');
      if (!profile.name?.trim()) {
        await apiPatch<UserProfile>('/me/profile', { name: trimmed });
      }
    } catch {
      syncedCognitoUsersRef.current.delete(userId);
    }
  }, []);

  const refresh = useCallback(async () => {
    if (localTestMode) {
      const localUser = await restoreLocalSession();
      if (!localUser) {
        setUser(null);
        setStatus('unauthenticated');
        setAuthError(null);
        return null;
      }
      const restoredUser = { ...localUser };
      setUser(restoredUser);
      setStatus('authenticated');
      setAuthError(null);
      return restoredUser;
    }
    if (!authConfigured) {
      setUser(null);
      setStatus('unauthenticated');
      setAuthError(authConfigError ?? 'Authentication is not configured.');
      return null;
    }
    try {
      requireAuthConfiguration();
      const { fetchAuthSession, getCurrentUser } = await import('aws-amplify/auth');
      const session = await fetchAuthSession();
      const idToken = session.tokens?.idToken;
      const accessToken = session.tokens?.accessToken;
      const accessTokenValue = accessToken?.toString();
      const accessTokenExpiresAt = accessToken?.payload.exp;
      const hasValidAccessToken =
        Boolean(accessTokenValue) &&
        typeof accessTokenExpiresAt === 'number' &&
        accessTokenExpiresAt > Date.now() / 1000;
      if (!idToken || !hasValidAccessToken) {
        setUser(null);
        setStatus('unauthenticated');
        setAuthError(
          idToken || accessToken
            ? 'Your session does not have a valid access token. Please sign in again.'
            : null,
        );
        return null;
      }
      const current = await getCurrentUser();
      const claims = idToken.payload;
      const email = typeof claims?.email === 'string' ? claims.email : current.signInDetails?.loginId;
      const name = typeof claims?.name === 'string' ? claims.name : undefined;
      const restoredUser = {
        userId: current.userId,
        username: current.username,
        ...(email ? { email } : {}),
        ...(name ? { name } : {}),
      };
      setUser(restoredUser);
      setStatus('authenticated');
      setAuthError(null);
      if (name) {
        void ensureCognitoProfileName(current.userId, name);
      }
      return restoredUser;
    } catch (error) {
      setUser(null);
      setStatus('unauthenticated');
      setAuthError(error instanceof Error ? error.message : 'Could not restore your sign-in session.');
      return null;
    }
  }, [ensureCognitoProfileName]);

  useEffect(() => {
    const timer = window.setTimeout(() => { void refresh(); }, 0);
    return () => window.clearTimeout(timer);
  }, [refresh]);

  const getAccessToken = useCallback(async () => {
    return getCurrentAccessToken();
  }, []);

  const logout = useCallback(async () => {
    if (localTestMode) {
      await signOutLocalSession();
    } else if (authConfigured) {
      requireAuthConfiguration();
      const { signOut } = await import('aws-amplify/auth');
      await signOut();
    }
    setUser(null);
    setStatus('unauthenticated');
    setAuthError(null);
  }, []);

  const value = useMemo(() => ({
    status,
    user,
    configured: localTestMode || authConfigured,
    authError,
    refresh,
    getAccessToken,
    logout,
  }), [status, user, authError, refresh, getAccessToken, logout]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export const useAuth = () => {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth must be used inside AuthProvider.');
  return value;
};
