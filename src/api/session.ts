/**
 * The aether-backend session, shared by every provider and hook in API mode.
 * One `/auth/me` request on load; providers read it with `useApiSession()`.
 */
import { useSyncExternalStore } from 'react';
import { isNativeApp } from '../native/platform';
import { api, ApiError, onUnauthorized } from './client';
import type { ApiApplication, ApiUser } from './types';

export type ApiSessionStatus = 'loading' | 'signed-out' | 'signed-in' | 'no-access' | 'error';

export interface ApiSessionState {
  status: ApiSessionStatus;
  user: ApiUser | null;
  /** Why the last sign-in failed, in Spanish, for the login screen. */
  error: string | null;
  /** Aether Hub address from the backend catalog (application `aether-hub`), if it has one. */
  hubUrl: string | null;
}

let state: ApiSessionState = { status: 'loading', user: null, error: null, hubUrl: null };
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
  const hub = data.find(app => app.key === 'aether-hub');
  set({ hubUrl: typeof hub?.frontend_url === 'string' && hub.frontend_url ? hub.frontend_url : null });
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

/** Where the backend sends the browser back: this app's root, which must be in AETHER_GOOGLE_RETURN_URLS. */
const returnUrl = (): string => (typeof window === 'undefined' ? '' : `${window.location.origin}/`);

/** Google sign-in is a full-page redirect through the backend; it comes back with `?google=ok|error`. */
export const googleRedirectUrl = (
  intent: 'login' | 'reauth' = 'login',
  base = (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/$/, ''),
  back = returnUrl(),
): string => `${base}/api/v1/auth/google/redirect?intent=${intent}${back ? `&return=${encodeURIComponent(back)}` : ''}`;

/** Web: full-page redirect. App: Android hands over an ID token and the session starts in place. */
export async function startGoogleLogin(): Promise<void> {
  if (!isNativeApp()) { rememberLoginPath(); window.location.assign(googleRedirectUrl('login')); return; }
  try {
    const { nativeGoogleIdToken } = await import('../native/googleSignIn');
    const idToken = await nativeGoogleIdToken();
    await api.post('/api/v1/auth/google/id-token', { id_token: idToken, intent: 'login' });
  } catch (error) {
    const code = error instanceof ApiError ? (error.body as { code?: string } | null)?.code : undefined;
    set({ status: 'signed-out', user: null, error: (code && GOOGLE_ERRORS[code]) || 'No se pudo iniciar sesión con Google.' });
    return;
  }
  await refreshApiSession();
}

/** App only: re-enters with the linked Google account in place (no redirect). True when the server confirmed it. */
export async function nativeGoogleReauth(): Promise<boolean> {
  try {
    const { nativeGoogleIdToken } = await import('../native/googleSignIn');
    const idToken = await nativeGoogleIdToken({ selectAccount: true });
    await api.post('/api/v1/auth/google/id-token', { id_token: idToken, intent: 'reauth' });
    return true;
  } catch (error) {
    console.error('Google reauthentication failed:', error);
    return false;
  }
}

/**
 * The backend only returns to the app's root, so a login started elsewhere (an assistant's
 * `/conectar?…` request) keeps its path and query here and gets it back after the redirect.
 */
const LOGIN_PATH_KEY = 'flowt:google-login-path';

function rememberLoginPath(): void {
  const path = `${window.location.pathname}${window.location.search}`;
  try {
    if (path !== '/') sessionStorage.setItem(LOGIN_PATH_KEY, path);
    else sessionStorage.removeItem(LOGIN_PATH_KEY);
  } catch { /* the user lands on the root */ }
}

function takeLoginPath(): string | null {
  try {
    const path = sessionStorage.getItem(LOGIN_PATH_KEY);
    sessionStorage.removeItem(LOGIN_PATH_KEY);
    // Same-origin paths only: never a scheme or a protocol-relative address.
    return path && path.startsWith('/') && !path.startsWith('//') && !path.startsWith('/\\') ? path : null;
  } catch {
    return null;
  }
}

/** Re-enters with the linked Google account to reset a forgotten PIN (the page leaves Flowt). */
const REAUTH_KEY = 'flowt:google-reauth';

export function startGoogleReauth(): void {
  try { sessionStorage.setItem(REAUTH_KEY, '1'); } catch { /* the backend action still identifies it */ }
  window.location.assign(googleRedirectUrl('reauth'));
}

/** Result of a `reauth` round trip, read once by the PIN logic after the redirect. */
let reauthResult: { ok: true } | { ok: false; message: string } | null = null;

export function takeGoogleReauthResult(): typeof reauthResult {
  const result = reauthResult;
  reauthResult = null;
  return result;
}

const GOOGLE_ERRORS: Record<string, string> = {
  not_allowed: 'Esa cuenta de Google no tiene acceso. Las cuentas son por invitación.',
  not_configured: 'El inicio de sesión con Google no está configurado en el servidor.',
  email_not_verified: 'Google no ha verificado ese correo.',
  provider_error: 'Google no ha completado el inicio de sesión. Inténtalo de nuevo.',
  unauthenticated: 'Inicia sesión primero.',
  already_linked: 'Esa cuenta de Google ya está vinculada a otro usuario.',
  reauth_mismatch: 'No se pudo verificar la identidad.',
};

/** Reads and removes `?google=…` from the URL after the backend redirect. Returns an error message, if any. */
export function consumeGoogleReturn(location: Location = window.location, history: History = window.history): string | null {
  const params = new URLSearchParams(location.search);
  const result = params.get('google');
  if (!result) return null;
  const code = params.get('code') ?? '';
  const action = params.get('action');
  for (const key of ['google', 'code', 'action']) params.delete(key);
  const qs = params.toString();
  history.replaceState(null, '', `${location.pathname}${qs ? `?${qs}` : ''}${location.hash}`);
  let wasReauth = false;
  try { wasReauth = sessionStorage.getItem(REAUTH_KEY) === '1'; sessionStorage.removeItem(REAUTH_KEY); } catch { /* ignore */ }
  if (result === 'ok' && action === 'reauthenticated') { reauthResult = { ok: true }; return null; }
  if (wasReauth || code === 'reauth_mismatch') { reauthResult = { ok: false, message: GOOGLE_ERRORS.reauth_mismatch }; return null; }
  const pending = takeLoginPath();
  if (result === 'ok' && pending) history.replaceState(null, '', pending);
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
  reauthResult = null;
  state = { status: 'loading', user: null, error: null, ...next, hubUrl: next.hubUrl ?? null };
  listeners.forEach(listener => listener());
}
