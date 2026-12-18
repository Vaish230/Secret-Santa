import type { ApiResponse } from '@sss/shared';

const localSessionKey = 'sss.local-test.session';
const apiBase = import.meta.env.VITE_API_URL ?? 'http://localhost:3001';

export interface LocalAccountOption { accountId: string; email: string; name: string }
export interface LocalSessionUser { userId: string; username: string; email?: string; name?: string }

const readResponse = async <T>(response: Response): Promise<T> => {
  const body = await response.json() as ApiResponse<T>;
  if (!response.ok || !body.ok) throw new Error(body.ok ? `Request failed (${response.status}).` : body.error.message);
  return body.data;
};

export const localSessionToken = () => window.localStorage.getItem(localSessionKey) ?? undefined;

export const fetchLocalAccounts = async (): Promise<LocalAccountOption[]> => {
  const response = await fetch(`${apiBase}/__local/auth/accounts`, { headers: { accept: 'application/json' } });
  const data = await readResponse<{ accounts: LocalAccountOption[] }>(response);
  return data.accounts;
};

export const signInLocalAccount = async (accountId: string): Promise<void> => {
  const response = await fetch(`${apiBase}/__local/auth/sign-in`, {
    method: 'POST',
    headers: { accept: 'application/json', 'content-type': 'application/json' },
    body: JSON.stringify({ accountId }),
  });
  const data = await readResponse<{ token: string }>(response);
  window.localStorage.setItem(localSessionKey, data.token);
};

export const restoreLocalSession = async (): Promise<LocalSessionUser | null> => {
  const token = localSessionToken();
  if (!token) return null;
  try {
    const response = await fetch(`${apiBase}/__local/auth/session`, {
      headers: { accept: 'application/json', authorization: `Bearer ${token}` },
    });
    const data = await readResponse<{ user: LocalSessionUser }>(response);
    return data.user;
  } catch {
    window.localStorage.removeItem(localSessionKey);
    return null;
  }
};

export const signOutLocalSession = async (): Promise<void> => {
  const token = localSessionToken();
  try {
    if (token) await fetch(`${apiBase}/__local/auth/sign-out`, {
      method: 'POST',
      headers: { accept: 'application/json', authorization: `Bearer ${token}` },
    });
  } catch {
    // Local sign-out must still clear the browser token if the API has stopped.
  } finally {
    window.localStorage.removeItem(localSessionKey);
  }
};
