/**
 * The aether-backend session, shared by every provider and hook in API mode.
 * One `/auth/me` request on load; providers read it with `useApiSession()`.
 */
import { useSyncExternalStore } from 'react';
import { isNativeApp } from '../native/platform';
import { api, ApiError, onUnauthorized, setBeforeCsrfRetry } from './client';
import type { ApiApplication, ApiUser } from './types';

export type ApiSessionStatus = 'loading' | 'signed-out' | 'signed-in' | 'no-access' | 'error';
export type RevalidateResult = 'same' | 'changed' | 'signed-out' | 'error';

export const SESSION_CHANNEL_NAME = 'flowt:api-session';
export const SESSION_STORAGE_KEY = 'flowt:api-session-event';

export interface ApiSessionState {
  status: ApiSessionStatus;
  user: ApiUser | null;
  /** Why the last sign-in failed, in Spanish, for the login screen. */
  error: string | null;
  /** Aether Hub address from the backend catalog (application `aether-hub`), if it has one. */
  hubUrl: string | null;
  /** Incremented whenever the active account changes or signs out, so screens can reset local UI state. */
  epoch: number;
}

let state: ApiSessionState = { status: 'loading', user: null, error: null, hubUrl: null, epoch: 0 };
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

type CatalogApplication = ApiApplication & { activated?: boolean };

async function listApplications(): Promise<{ flowt: CatalogApplication | undefined; hubUrl: string | null }> {
  const { data } = await api.get<{ data: CatalogApplication[] }>('/api/v1/applications');
  const hub = data.find(app => app.key === 'aether-hub');
  const hubUrl = typeof hub?.frontend_url === 'string' && hub.frontend_url ? hub.frontend_url : null;
  return { flowt: data.find(app => app.key === 'flowt'), hubUrl };
}

/** Flowt has to be available to the account and activated; activate it once if it is only available. */
async function ensureFlowtActive(): Promise<{ active: boolean; hubUrl: string | null }> {
  const { flowt, hubUrl } = await listApplications();
  if (!flowt) return { active: false, hubUrl };
  if (flowt.activated) return { active: true, hubUrl };
  try {
    await api.post('/api/v1/applications/flowt/activation');
    return { active: true, hubUrl };
  } catch (error) {
    if (error instanceof ApiError && (error.status === 403 || error.status === 409)) return { active: false, hubUrl };
    throw error;
  }
}

let loading: Promise<void> | null = null;
let loadingId = 0;
let revalidating: Promise<RevalidateResult> | null = null;
let revalidatingId = 0;
let resetToken = 0;

let checkingAccess: Promise<void> | null = null;

/** Access may have been removed while Flowt is open: look at the catalog again, without activating anything. */
export function checkApiAccess(): Promise<void> {
  if (checkingAccess) return checkingAccess;
  if (state.status !== 'signed-in') return Promise.resolve();
  const token = resetToken;
  const startEpoch = state.epoch;
  checkingAccess = (async () => {
    try {
      const { flowt, hubUrl } = await listApplications();
      if (flowt || token !== resetToken || state.epoch !== startEpoch || state.status !== 'signed-in') return;
      // The new epoch resets local screens, as when signing out.
      set({ status: 'no-access', error: null, hubUrl, epoch: state.epoch + 1 });
    } catch {
      /* The next rejected request tries again. */
    }
  })().finally(() => { checkingAccess = null; });
  return checkingAccess;
}

export function refreshApiSession(): Promise<void> {
  if (loading) return loading;
  const token = resetToken;
  const id = ++loadingId;
  const previousUserId = state.user?.id ?? null;
  loading = (async () => {
    try {
      const { user } = await api.get<{ user: ApiUser }>('/api/v1/auth/me');
      if (token !== resetToken) return;
      if (previousUserId !== null && previousUserId !== user.id) {
        set({ status: 'signed-out', user: null, error: null, hubUrl: null, epoch: state.epoch + 1 });
        set({ status: 'loading', user: null, error: null, hubUrl: null });
      }
      const { active, hubUrl } = await ensureFlowtActive();
      if (token !== resetToken) return;
      set(active ? { status: 'signed-in', user, error: null, hubUrl } : { status: 'no-access', user, error: null, hubUrl });
    } catch (error) {
      if (token !== resetToken) return;
      if (error instanceof ApiError && (error.status === 401 || error.status === 419)) {
        set({ status: 'signed-out', user: null, hubUrl: null, ...(previousUserId ? { epoch: state.epoch + 1 } : {}) });
      } else {
        set({ status: 'error', user: null, hubUrl: null, error: error instanceof Error ? error.message : 'No se pudo conectar con el servidor.' });
      }
    } finally {
      if (loadingId === id) loading = null;
    }
  })();
  return loading;
}

export function isApiSessionActive(): boolean {
  return started || state.status === 'signed-in';
}

/**
 * Re-checks `/auth/me` before reloading on focus, after 401/419, or after a cross-tab notice.
 * If the signed-in user changed, clears local session state immediately and restarts for the new account.
 */
export function revalidateApiSession(options: { fromAuthError?: boolean } = {}): Promise<RevalidateResult> {
  if (revalidating) return revalidating;
  const token = resetToken;
  const id = ++revalidatingId;
  const startEpoch = state.epoch;
  const previousUserId = state.user?.id ?? null;
  const previousStatus = state.status;

  revalidating = (async (): Promise<RevalidateResult> => {
    if (loading) {
      await loading;
      if (token !== resetToken) return 'error';
      if (state.status === 'signed-in' && previousStatus === 'signed-in' && state.user?.id === previousUserId && state.epoch === startEpoch) {
        return 'same';
      }
      if (state.status === 'signed-out') return 'signed-out';
      if (state.status === 'error') return 'error';
      return 'changed';
    }

    let switched = false;
    try {
      const { user } = await api.get<{ user: ApiUser }>('/api/v1/auth/me');
      if (token !== resetToken) return 'error';
      if (state.epoch !== startEpoch) {
        return state.status === 'signed-out' ? 'signed-out' : 'changed';
      }
      if (previousStatus === 'signed-in' && previousUserId === user.id) {
        const metaChanged = state.user?.name !== user.name
          || state.user?.email !== user.email
          || state.user?.firebase_uid !== user.firebase_uid;
        if (metaChanged) set({ user });
        return 'same';
      }
      switched = previousUserId !== null && previousUserId !== user.id;
      if (switched) {
        // Drop the previous account synchronously so privacy lock and data caches clear immediately.
        set({ status: 'signed-out', user: null, error: null, hubUrl: null, epoch: state.epoch + 1 });
        set({ status: 'loading', user: null, error: null, hubUrl: null });
      }
      const { active, hubUrl } = await ensureFlowtActive();
      if (token !== resetToken) return 'error';
      set(active ? { status: 'signed-in', user, error: null, hubUrl } : { status: 'no-access', user, error: null, hubUrl });
      return 'changed';
    } catch (error) {
      if (token !== resetToken) return 'error';
      if (state.epoch !== startEpoch && !switched) {
        return state.status === 'signed-out' ? 'signed-out' : 'changed';
      }
      if (error instanceof ApiError && (error.status === 401 || error.status === 419)) {
        const message = options.fromAuthError && previousStatus === 'signed-in'
          ? 'Tu sesión ha caducado. Vuelve a iniciar sesión.'
          : null;
        set({
          status: 'signed-out',
          user: null,
          hubUrl: null,
          error: message,
          ...(previousUserId && !switched ? { epoch: state.epoch + 1 } : {}),
        });
        return 'signed-out';
      }
      if (switched) {
        set({
          status: 'error',
          user: null,
          hubUrl: null,
          error: error instanceof Error ? error.message : 'No se pudo conectar con el servidor.',
        });
        return 'error';
      }
      if (options.fromAuthError && previousStatus === 'signed-in') {
        set({
          status: 'signed-out',
          user: null,
          hubUrl: null,
          error: 'Tu sesión ha caducado. Vuelve a iniciar sesión.',
          ...(previousUserId ? { epoch: state.epoch + 1 } : {}),
        });
        return 'signed-out';
      }
      return 'error';
    } finally {
      if (revalidatingId === id) revalidating = null;
    }
  })();
  return revalidating;
}

type SessionSyncKind = 'login' | 'logout';
interface SessionSyncMessage {
  type: SessionSyncKind;
  userId: string | null;
  sender: string;
  at: number;
  nonce: string;
}

const tabId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
let broadcastChannel: BroadcastChannel | null = null;
let lastHandledNonce: string | null = null;

function isSessionSyncMessage(value: unknown): value is SessionSyncMessage {
  if (!value || typeof value !== 'object') return false;
  const data = value as Record<string, unknown>;
  return (data.type === 'login' || data.type === 'logout')
    && (data.userId === null || typeof data.userId === 'string')
    && typeof data.sender === 'string'
    && typeof data.nonce === 'string';
}

function handleCrossTabMessage(raw: unknown): void {
  if (!isSessionSyncMessage(raw) || raw.sender === tabId || raw.nonce === lastHandledNonce) return;
  lastHandledNonce = raw.nonce;
  void revalidateApiSession();
}

export function notifyOtherTabs(type: SessionSyncKind, userId: string | null): void {
  const message: SessionSyncMessage = {
    type,
    userId,
    sender: tabId,
    at: Date.now(),
    nonce: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`,
  };
  let sentByChannel = false;
  if (typeof BroadcastChannel === 'function') {
    try {
      broadcastChannel ??= new BroadcastChannel(SESSION_CHANNEL_NAME);
      broadcastChannel.postMessage(message);
      sentByChannel = true;
    } catch { /* fall back to localStorage below */ }
  }
  if (!sentByChannel && typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(message));
    } catch { /* storage unavailable (e.g. private browsing) */ }
  }
}

function listenOtherTabs(): () => void {
  const cleanups: (() => void)[] = [];
  if (typeof BroadcastChannel === 'function') {
    try {
      const channel = broadcastChannel ?? new BroadcastChannel(SESSION_CHANNEL_NAME);
      broadcastChannel = channel;
      const onMessage = (event: MessageEvent) => handleCrossTabMessage(event.data);
      channel.addEventListener('message', onMessage);
      cleanups.push(() => {
        channel.removeEventListener('message', onMessage);
        channel.close();
        if (broadcastChannel === channel) broadcastChannel = null;
      });
    } catch { /* rely on storage event fallback */ }
  }
  if (typeof window !== 'undefined') {
    const onStorage = (event: StorageEvent) => {
      if (event.key !== SESSION_STORAGE_KEY || !event.newValue) return;
      try { handleCrossTabMessage(JSON.parse(event.newValue)); }
      catch { /* ignore malformed storage payload */ }
    };
    window.addEventListener('storage', onStorage);
    cleanups.push(() => window.removeEventListener('storage', onStorage));
  }
  return () => { cleanups.forEach(fn => fn()); };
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
  if (state.status === 'signed-in' && state.user) notifyOtherTabs('login', state.user.id);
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
  if (state.status === 'signed-in' && state.user) notifyOtherTabs('login', state.user.id);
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
let googleLoginCompleted = false;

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
  if (result === 'ok') {
    googleLoginCompleted = true;
    if (pending) history.replaceState(null, '', pending);
    return null;
  }
  return GOOGLE_ERRORS[code] ?? 'No se pudo iniciar sesión con Google.';
}

export async function logoutApi(): Promise<void> {
  try {
    await api.post('/api/v1/auth/logout');
  } catch (error) {
    // 401/419 means the session is already gone on the server; anything else leaves the session open.
    if (!(error instanceof ApiError && (error.status === 401 || error.status === 419))) {
      throw error;
    }
  }
  const hadUser = state.user !== null;
  set({
    status: 'signed-out',
    user: null,
    error: null,
    hubUrl: null,
    ...(hadUser ? { epoch: state.epoch + 1 } : {}),
  });
  notifyOtherTabs('logout', null);
}

let started = false;
let stopListeners: (() => void) | null = null;

/** Starts the session once (idempotent): reads a Google return, then asks who is signed in. */
export function startApiSession(): void {
  if (started) return;
  started = true;
  const googleError = typeof window === 'undefined' ? null : consumeGoogleReturn();
  if (googleError) set({ error: googleError });
  const offUnauthorized = onUnauthorized((_status, path) => {
    if (path === '/api/v1/auth/me' || path === '/api/v1/auth/logout') return;
    if (state.status === 'signed-in') void revalidateApiSession({ fromAuthError: true });
  });
  const offCsrfRetry = setBeforeCsrfRetry(async path => {
    if (path.startsWith('/api/v1/auth/')) return true;
    if (state.status !== 'signed-in') return true;
    return (await revalidateApiSession({ fromAuthError: true })) === 'same';
  });
  const offTabs = listenOtherTabs();
  stopListeners = () => { offUnauthorized(); offCsrfRetry(); offTabs(); };
  void refreshApiSession().then(() => {
    if (googleLoginCompleted) {
      googleLoginCompleted = false;
      if (state.status === 'signed-in' && state.user) notifyOtherTabs('login', state.user.id);
    }
  });
}

/** Tests only. */
export function resetApiSessionForTests(next: Partial<ApiSessionState> = {}): void {
  resetToken += 1;
  stopListeners?.();
  stopListeners = null;
  if (broadcastChannel) {
    try { broadcastChannel.close(); } catch { /* ignore */ }
    broadcastChannel = null;
  }
  started = false;
  loadingId += 1;
  revalidatingId += 1;
  loading = null;
  revalidating = null;
  checkingAccess = null;
  reauthResult = null;
  googleLoginCompleted = false;
  lastHandledNonce = null;
  state = { status: 'loading', user: null, error: null, hubUrl: null, epoch: 0, ...next };
  listeners.forEach(listener => listener());
}
