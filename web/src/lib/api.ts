import type { ApiErrorShape, Session } from './types';

let accessToken: string | null = null;

export class ApiError extends Error {
  status: number;
  code: string;
  details?: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function setAccessToken(token: string | null): void {
  accessToken = token;
}

export function getAccessToken(): string | null {
  return accessToken;
}

interface RequestOptions {
  method?: string;
  body?: unknown;
  retryOnUnauthorized?: boolean;
}

async function parseError(response: Response): Promise<ApiError> {
  let payload: ApiErrorShape | null = null;
  try {
    payload = (await response.json()) as ApiErrorShape;
  } catch {
    // non-JSON error response
  }
  return new ApiError(
    response.status,
    payload?.error?.code ?? 'REQUEST_FAILED',
    payload?.error?.message ?? `Request failed with status ${response.status}.`,
    payload?.error?.details,
  );
}

let refreshPromise: Promise<Session | null> | null = null;

export function refreshSession(): Promise<Session | null> {
  if (!refreshPromise) {
    refreshPromise = fetch('/api/auth/refresh', {
      method: 'POST',
      credentials: 'include',
    })
      .then(async (response) => {
        if (!response.ok) return null;
        const session = (await response.json()) as Session;
        setAccessToken(session.accessToken);
        window.dispatchEvent(new CustomEvent<Session>('flowsuite:session', { detail: session }));
        return session;
      })
      .catch(() => null)
      .finally(() => {
        refreshPromise = null;
      });
  }
  return refreshPromise;
}

async function execute(path: string, options: RequestOptions): Promise<Response> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';
  if (accessToken) headers.Authorization = `Bearer ${accessToken}`;

  return fetch(`/api${path}`, {
    method: options.method ?? 'GET',
    headers,
    credentials: 'include',
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
}

export async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  let response = await execute(path, options);

  if (
    response.status === 401 &&
    options.retryOnUnauthorized !== false &&
    !path.startsWith('/auth/')
  ) {
    const session = await refreshSession();
    if (session) {
      response = await execute(path, options);
    } else {
      setAccessToken(null);
      window.dispatchEvent(new Event('flowsuite:logout'));
    }
  }

  if (!response.ok) {
    throw await parseError(response);
  }

  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

export const api = {
  get: <T>(path: string) => apiRequest<T>(path),
  post: <T>(path: string, body?: unknown) => apiRequest<T>(path, { method: 'POST', body }),
  patch: <T>(path: string, body?: unknown) => apiRequest<T>(path, { method: 'PATCH', body }),
  delete: <T>(path: string, body?: unknown) => apiRequest<T>(path, { method: 'DELETE', body }),
};

export function errorMessage(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  if (error instanceof Error) return error.message;
  return 'Something went wrong. Please try again.';
}
