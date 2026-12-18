import type { ApiResponse } from '@sss/shared';

const base = import.meta.env.VITE_API_URL ?? 'http://localhost:3001';

export async function apiRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const { fetchAuthSession } = await import('aws-amplify/auth');
  const session = await fetchAuthSession();
  const token = session.tokens?.accessToken?.toString();
  const headers = new Headers(init.headers);
  headers.set('accept', 'application/json');
  if (init.body && !headers.has('content-type')) headers.set('content-type', 'application/json');
  if (token) headers.set('authorization', `Bearer ${token}`);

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
}

export const apiGet = <T>(path: string) => apiRequest<T>(path, { method: 'GET' });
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
