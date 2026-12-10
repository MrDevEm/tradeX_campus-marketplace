import { ENV, isApiConfigured } from '../../config/env.ts';
import type { AuthUser } from '../../types/marketplace.ts';

const AUTH_TOKEN_STORAGE_KEY = 'tradex_auth_token';
const AUTH_REFRESH_STORAGE_KEY = 'tradex_refresh_token';
const AUTH_USER_STORAGE_KEY = 'tradex_auth_user';

export class ApiError extends Error {
  readonly status: number;
  readonly details?: unknown;

  constructor(message: string, status: number, details?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.details = details;
  }
}

export function getStoredAuthToken(): string | null {
  try {
    return window.localStorage.getItem(AUTH_TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function setStoredAuthToken(token: string | null): void {
  try {
    if (token) {
      window.localStorage.setItem(AUTH_TOKEN_STORAGE_KEY, token);
    } else {
      window.localStorage.removeItem(AUTH_TOKEN_STORAGE_KEY);
    }
  } catch {
    // Storage access may be restricted in sandboxed contexts.
  }
}

export function getStoredRefreshToken(): string | null {
  try {
    return window.localStorage.getItem(AUTH_REFRESH_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function setStoredRefreshToken(token: string | null): void {
  try {
    if (token) {
      window.localStorage.setItem(AUTH_REFRESH_STORAGE_KEY, token);
    } else {
      window.localStorage.removeItem(AUTH_REFRESH_STORAGE_KEY);
    }
  } catch {
    // Storage access may be restricted in sandboxed contexts.
  }
}

export function getStoredAuthUser(): AuthUser | null {
  try {
    const raw = window.localStorage.getItem(AUTH_USER_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as AuthUser) : null;
  } catch {
    return null;
  }
}

export function setStoredAuthUser(user: AuthUser | null): void {
  try {
    if (user) {
      window.localStorage.setItem(AUTH_USER_STORAGE_KEY, JSON.stringify(user));
    } else {
      window.localStorage.removeItem(AUTH_USER_STORAGE_KEY);
    }
  } catch {
    // Storage access may be restricted in sandboxed contexts.
  }
}

let refreshInFlight: Promise<boolean> | null = null;

async function attemptTokenRefresh(): Promise<boolean> {
  if (refreshInFlight) return refreshInFlight;
  const refreshToken = getStoredRefreshToken();
  if (!refreshToken || !isApiConfigured()) return false;

  refreshInFlight = (async () => {
    try {
      const res = await fetch(`${ENV.apiBaseUrl}/auth/refresh`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({ refreshToken }),
      });
      if (!res.ok) {
        setStoredAuthToken(null);
        setStoredRefreshToken(null);
        setStoredAuthUser(null);
        return false;
      }
      const payload = await res.json().catch(() => null);
      const data = payload?.data || payload;
      const nextToken = data?.token || data?.accessToken;
      const nextRefresh = data?.refreshToken;
      const nextUser = data?.user;
      if (nextToken) setStoredAuthToken(nextToken);
      if (nextRefresh) setStoredRefreshToken(nextRefresh);
      if (nextUser) setStoredAuthUser(nextUser);
      if (nextToken && typeof window.dispatchEvent === 'function') window.dispatchEvent(new Event('tradex:token-refreshed'));
      return Boolean(nextToken);
    } catch {
      return false;
    } finally {
      refreshInFlight = null;
    }
  })();

  return refreshInFlight;
}

export interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  headers?: Record<string, string>;
  signal?: AbortSignal;
  timeoutMs?: number;
  skipAuthRefresh?: boolean;
  authFailure?: 'prompt' | 'silent';
}

export async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  if (!isApiConfigured()) {
    throw new ApiError('Backend API base URL (VITE_API_BASE_URL) is not configured.', 0);
  }

  const controller = new AbortController();
  let timedOut = false;
  const timeoutMs = options.timeoutMs ?? ENV.requestTimeoutMs;
  const timeoutId = window.setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  const token = getStoredAuthToken();
  const isFormData = typeof FormData !== 'undefined' && options.body instanceof FormData;

  const headers: Record<string, string> = {
    Accept: 'application/json',
    ...options.headers,
  };

  if (!isFormData && options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  try {
    const response = await fetch(`${ENV.apiBaseUrl}${path}`, {
      method: options.method ?? 'GET',
      headers,
      body:
        options.body === undefined
          ? undefined
          : isFormData
            ? (options.body as FormData)
            : JSON.stringify(options.body),
      signal: options.signal ?? controller.signal,
    });

    const contentType = response.headers.get('content-type') ?? '';
    const payload = contentType.includes('application/json')
      ? await response.json().catch(() => null)
      : await response.text().catch(() => null);

    if (!response.ok) {
      const isAuthEndpoint =
        path.startsWith('/auth/login') ||
        path.startsWith('/auth/register') ||
        path.startsWith('/auth/google') ||
        path.startsWith('/auth/refresh');

      if (response.status === 401 && !options.skipAuthRefresh && !isAuthEndpoint) {
        const refreshed = await attemptTokenRefresh();
        if (refreshed) {
          return apiRequest<T>(path, { ...options, skipAuthRefresh: true });
        }
      }

      if (response.status === 401) {
        if (!isAuthEndpoint) {
          setStoredAuthToken(null);
          setStoredRefreshToken(null);
          setStoredAuthUser(null);
          if (options.authFailure !== 'silent') {
            window.dispatchEvent(new Event('tradex:authentication-required'));
          }
        }
        const message = path.startsWith('/auth/login')
          ? 'Email or password is incorrect. Please try again.'
          : path.startsWith('/auth/google')
            ? 'Google sign-in could not be verified. Please try again.'
            : 'Please sign in to continue.';
        throw new ApiError(message, response.status);
      }

      if (response.status === 403) {
        const code = payload?.error?.code;
        const message = code === 'VERIFICATION_REQUIRED'
          ? 'Your student account needs to be approved before you can do this.'
          : code === 'ACCOUNT_SUSPENDED'
            ? 'Your account is suspended. Please contact campus support.'
            : code === 'EMAIL_NOT_VERIFIED'
              ? 'Please verify your email address with Google, then try again.'
              : code === 'GMAIL_ONLY'
                ? 'Please use a Gmail account to sign in with Google.'
                : 'You do not have permission to do this.';
        throw new ApiError(message, response.status);
      }

      if (isAuthEndpoint && (response.status >= 500 || response.status === 404)) {
        throw new ApiError('Account access is temporarily unavailable. Please try again shortly.', response.status);
      }

      const errorMessage =
        (payload && typeof payload === 'object' && 'message' in payload && String(payload.message)) ||
        (payload &&
          typeof payload === 'object' &&
          'error' in payload &&
          payload.error &&
          typeof payload.error === 'object' &&
          'message' in payload.error &&
          String((payload.error as Record<string, unknown>).message)) ||
        `Request failed with status ${response.status}`;
      throw new ApiError(errorMessage, response.status, payload);
    }

    if (
      payload &&
      typeof payload === 'object' &&
      'data' in payload &&
      'error' in payload &&
      payload.error === null &&
      Array.isArray((payload as Record<string, unknown>).data)
    ) {
      return (payload as Record<string, unknown>).data as T;
    }

    return payload as T;
  } catch (err) {
    if (err instanceof ApiError) throw err;
    if (
      timedOut ||
      controller.signal.aborted ||
      (err instanceof Error && (err.name === 'AbortError' || err.message.toLowerCase().includes('abort')))
    ) {
      throw new ApiError('The server took longer than expected to respond (it may be waking up from idle). Please try again.', 408, err);
    }
    const message = err instanceof Error ? err.message : 'Network request failed';
    throw new ApiError(message, 0, err);
  } finally {
    window.clearTimeout(timeoutId);
  }
}
