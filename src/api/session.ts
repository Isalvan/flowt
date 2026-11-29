/**
 * The aether-backend session, shared by every provider and hook in API mode.
 * One `/auth/me` request on load; providers read it with `useApiSession()`.
 */
import { useSyncExternalStore } from 'react';
import { api, ApiError, onUnauthorized } from './client';
import type { ApiApplication, ApiUser } from './types';

export type ApiSessionStatus = 'loading' | 'signed-out' | 'signed-in' | 'no-access' | 'error';

export interface ApiSessionState {
  status: ApiSessionStatus;
  user: ApiUser | null;
  /** Why the last sign-in failed, in Spanish, for the login screen. */
  error: string | null;
}

let state: ApiSessionState = { status: 'loading', user: null, error: null };
const listeners = new Set<() => void>();

const set = (next: Partial<ApiSessionState>) => {
  state = { ...state, ...next };
  listeners.forEach(listener => listener());
};

export const getApiSession = (): ApiSessionState => state;

export const subscribeApiSession = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export const useApiSession = (): ApiSessionState => useSyncExternalStore(subscribeApiSession, getApiSession, getApiSession);

/** Flowt has to be available to the account and activated; activate it once if it is only available. */
async function ensureFlowtActive(): Promise<boolean> {
  const { data } = await api.get<{ data: (ApiApplication & { activated?: boolean })[] }>('/api/v1/applications');
  const flowt = data.find(app => app.key === 'flowt');
  if (!flowt) return false;
  if (flowt.activated) return true;
  try {
    await api.post('/api/v1/applications/flowt/activation');
    return true;
  } catch (error) {
    if (error instanceof ApiError && (error.status === 403 || error.status === 409)) return false;
    throw error;
  }
}

let loading: Promise<void> | null = null;

export function refreshApiSession(): Promise<void> {
  if (loading) return loading;
  loading = (async () => {
    try {
      const { user } = await api.get<{ user: ApiUser }>('/api/v1/auth/me');
      const active = await ensureFlowtActive();
      set(active ? { status: 'signed-in', user, error: null } : { status: 'no-access', user, error: null });
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) set({ status: 'signed-out', user: null });
      else set({ status: 'error', user: null, error: error instanceof Error ? error.message : 'No se pudo conectar con el servidor.' });
    } finally {
      loading = null;
    }
  })();
  return loading;
}

export async function loginWithPassword(email: string, password: string): Promise<void> {
  try {
    await api.post('/api/v1/auth/login', { email: email.trim(), password });
  } catch (error) {
    const message = error instanceof ApiError ? error.userMessage : 'No se pudo iniciar sesión.';
    set({ status: 'signed-out', user: null, error: message });
    throw error;
  }
  await refreshApiSession();
}

/** Google sign-in is a full-page redirect through the backend; it comes back with `?google=ok|error`. */
export const googleRedirectUrl = (base = (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/$/, '')): string =>
  `${base}/api/v1/auth/google/redirect?intent=login`;

export function startGoogleLogin(): void {
  window.location.assign(googleRedirectUrl());
}

const GOOGLE_ERRORS: Record<string, string> = {
  not_allowed: 'Esa cuenta de Google no tiene acceso. Las cuentas son por invitación.',
  not_configured: 'El inicio de sesión con Google no está configurado en el servidor.',
  email_not_verified: 'Google no ha verificado ese correo.',
  provider_error: 'Google no ha completado el inicio de sesión. Inténtalo de nuevo.',
  unauthenticated: 'Inicia sesión primero.',
  already_linked: 'Esa cuenta de Google ya está vinculada a otro usuario.',
};

/** Reads and removes `?google=…` from the URL after the backend redirect. Returns an error message, if any. */
export function consumeGoogleReturn(location: Location = window.location, history: History = window.history): string | null {
  const params = new URLSearchParams(location.search);
  const result = params.get('google');
  if (!result) return null;
  const code = params.get('code') ?? '';
  for (const key of ['google', 'code', 'action']) params.delete(key);
  const qs = params.toString();
  history.replaceState(null, '', `${location.pathname}${qs ? `?${qs}` : ''}${location.hash}`);
  return result === 'ok' ? null : GOOGLE_ERRORS[code] ?? 'No se pudo iniciar sesión con Google.';
}

export async function logoutApi(): Promise<void> {
  try { await api.post('/api/v1/auth/logout'); }
  finally { set({ status: 'signed-out', user: null, error: null }); }
}

let started = false;

/** Starts the session once (idempotent): reads a Google return, then asks who is signed in. */
export function startApiSession(): void {
  if (started) return;
  started = true;
  const googleError = typeof window === 'undefined' ? null : consumeGoogleReturn();
  if (googleError) set({ error: googleError });
  onUnauthorized(() => {
    if (state.status === 'signed-in') set({ status: 'signed-out', user: null, error: 'Tu sesión ha caducado. Vuelve a iniciar sesión.' });
  });
  void refreshApiSession();
}

/** Tests only. */
export function resetApiSessionForTests(next: Partial<ApiSessionState> = {}): void {
  started = false;
  loading = null;
  state = { status: 'loading', user: null, error: null, ...next };
  listeners.forEach(listener => listener());
}
