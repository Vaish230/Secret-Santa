import type { ApiResponse } from '@sss/shared';
import { getCurrentAccessToken } from '../auth/token';

const base = import.meta.env.VITE_API_URL ?? 'http://localhost:3001';

const sendApiRequest = async <T>(path: string, init: RequestInit): Promise<T> => {
  const headers = new Headers(init.headers);
  headers.set('accept', 'application/json');
  if (init.body && !headers.has('content-type')) headers.set('content-type', 'application/json');

  const response = await fetch(`${base}${path}`, {
    ...init,
    headers,
    signal: init.signal ?? AbortSignal.timeout(10_000),
  });
  const body = (await response.json()) as ApiResponse<T>;
  if (!response.ok || !body.ok) {
    throw new Error(body.ok ? `Request failed (${response.status}).` : body.error.message);
  }
  return body.data;
};

/** Use only for API routes that are intentionally public, such as GET /health. */
export const publicApiRequest = <T>(path: string, init: RequestInit = {}): Promise<T> => {
  const headers = new Headers(init.headers);
  headers.delete('authorization');
  return sendApiRequest<T>(path, { ...init, headers });
};

/** Use for protected API routes. A valid Cognito access token is required. */
export async function apiRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = await getCurrentAccessToken();
  if (!token) {
    throw new Error('You are not signed in or your session has expired. Sign in again to continue.');
  }
  const headers = new Headers(init.headers);
  headers.set('authorization', `Bearer ${token}`);
  return sendApiRequest<T>(path, { ...init, headers });
}

export const apiGet = <T>(path: string) => apiRequest<T>(path, { method: 'GET' });
export const publicApiGet = <T>(path: string) => publicApiRequest<T>(path, { method: 'GET' });
export const apiPost = <T>(path: string, data: unknown) =>
  apiRequest<T>(path, {
    method: 'POST',
    body: JSON.stringify(data),
  });
export const apiPatch = <T>(path: string, data: unknown) =>
  apiRequest<T>(path, {
    method: 'PATCH',
    body: JSON.stringify(data),
  });
export const apiPut = <T>(path: string, data: unknown) =>
  apiRequest<T>(path, {
    method: 'PUT',
    body: JSON.stringify(data),
  });
export const apiDelete = <T>(path: string) => apiRequest<T>(path, { method: 'DELETE' });
