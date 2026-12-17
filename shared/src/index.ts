export type ApiResponse<T> =
  { ok: true; data: T } | { ok: false; error: { code: string; message: string } };

export interface Health {
  status: 'ok';
  stage: string;
}

export interface CurrentUser {
  id: string;
  email?: string;
  name?: string;
  groups: string[];
}
