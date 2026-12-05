import { afterEach, describe, expect, it, vi } from 'vitest';
import { api, ApiError } from './client';
import {
  consumeGoogleReturn, getApiSession, googleRedirectUrl, loginWithPassword, logoutApi,
  resetApiSessionForTests, SESSION_CHANNEL_NAME, SESSION_STORAGE_KEY, startApiSession,
  startGoogleLogin, startGoogleReauth, subscribeApiSession, takeGoogleReauthResult,
} from './session';
import type { ApiUser } from './types';

const json = (status: number, body: unknown) =>
  new Response(body === null ? null : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const makeUser = (id: string, email: string): ApiUser => ({
  id, name: `Usuario ${id}`, email, status: 'active', role: 'user',
  has_password: true, google_linked: false,
  preferences: { locale: 'es', timezone: 'Europe/Madrid', theme: 'system' },
});

const fakeLocation = (search: string) => ({ search, pathname: '/', hash: '' }) as Location;
const fakeHistory = () => {
  const calls: string[] = [];
  return { history: { replaceState: (_s: unknown, _t: string, url: string) => calls.push(url) } as unknown as History, calls };
};

afterEach(() => {
  resetApiSessionForTests();
  vi.unstubAllGlobals();
  localStorage.clear();
  sessionStorage.clear();
  document.cookie = 'XSRF-TOKEN=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/';
});

describe('googleRedirectUrl', () => {
  it('asks the backend to come back to this app', () => {
    expect(googleRedirectUrl('login', '', 'http://localhost:5173/'))
      .toBe('/api/v1/auth/google/redirect?intent=login&return=http%3A%2F%2Flocalhost%3A5173%2F');
    expect(googleRedirectUrl('reauth', 'https://api.example.test', '')).toBe('https://api.example.test/api/v1/auth/google/redirect?intent=reauth');
  });
});

describe('consumeGoogleReturn', () => {
  it('turns a successful reauthentication into a one-time result and cleans the URL', () => {
    const { history, calls } = fakeHistory();
    expect(consumeGoogleReturn(fakeLocation('?google=ok&action=reauthenticated&tab=1'), history)).toBeNull();
    expect(calls).toEqual(['/?tab=1']);
    expect(takeGoogleReauthResult()).toEqual({ ok: true });
    expect(takeGoogleReauthResult()).toBeNull();
  });

  it('reports any error after a reauth attempt to the PIN screen, not the login screen', () => {
    sessionStorage.setItem('flowt:google-reauth', '1');
    expect(consumeGoogleReturn(fakeLocation('?google=error&code=provider_error'), fakeHistory().history)).toBeNull();
    expect(takeGoogleReauthResult()).toEqual({ ok: false, message: 'No se pudo verificar la identidad.' });
    expect(sessionStorage.getItem('flowt:google-reauth')).toBeNull();
    expect(consumeGoogleReturn(fakeLocation('?google=error&code=reauth_mismatch'), fakeHistory().history)).toBeNull();
    expect(takeGoogleReauthResult()).toMatchObject({ ok: false });
  });

  it('keeps login errors for the login screen', () => {
    expect(consumeGoogleReturn(fakeLocation('?google=error&code=not_allowed'), fakeHistory().history)).toContain('invitación');
    expect(takeGoogleReauthResult()).toBeNull();
  });

  it('marks a reauth attempt before leaving', () => {
    const assign = window.location.assign;
    Object.defineProperty(window, 'location', { configurable: true, value: { ...window.location, origin: 'http://localhost:5173', assign: () => {} } });
    try {
      startGoogleReauth();
      expect(sessionStorage.getItem('flowt:google-reauth')).toBe('1');
    } finally {
      Object.defineProperty(window, 'location', { configurable: true, value: { ...window.location, assign } });
    }
  });

  it('brings an assistant connection request back after signing in with Google', async () => {
    const original = window.location;
    let target = '';
    Object.defineProperty(window, 'location', { configurable: true, value: { ...original, origin: 'http://localhost:5173', pathname: '/conectar', search: '?client_id=x&state=s', assign: (url: string) => { target = url; } } });
    try {
      await startGoogleLogin();
    } finally {
      Object.defineProperty(window, 'location', { configurable: true, value: original });
    }
    expect(target).toContain('return=http%3A%2F%2Flocalhost%3A5173%2F');
    const { history, calls } = fakeHistory();
    expect(consumeGoogleReturn(fakeLocation('?google=ok'), history)).toBeNull();
    expect(calls).toEqual(['/', '/conectar?client_id=x&state=s']);
    expect(sessionStorage.getItem('flowt:google-login-path')).toBeNull();
  });

  it('never restores anything but a same-origin path', () => {
    sessionStorage.setItem('flowt:google-login-path', '//evil.example/x');
    const { history, calls } = fakeHistory();
    consumeGoogleReturn(fakeLocation('?google=ok'), history);
    expect(calls).toEqual(['/']);
  });
});

describe('logoutApi', () => {
  const userA = makeUser('user-a', 'a@example.com');

  it('keeps the session open on network or 500 errors, and signs out on 204, 401 or 419', async () => {
    document.cookie = 'XSRF-TOKEN=tok; path=/';
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    resetApiSessionForTests({ status: 'signed-in', user: userA });
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await expect(logoutApi()).rejects.toBeInstanceOf(ApiError);
    expect(getApiSession()).toMatchObject({ status: 'signed-in', user: userA });

    fetchMock.mockResolvedValueOnce(json(500, { message: 'Error interno.' }));
    await expect(logoutApi()).rejects.toMatchObject({ status: 500 });
    expect(getApiSession()).toMatchObject({ status: 'signed-in', user: userA });

    fetchMock.mockResolvedValueOnce(json(401, { message: 'Unauthenticated.' }));
    await expect(logoutApi()).resolves.toBeUndefined();
    expect(getApiSession()).toMatchObject({ status: 'signed-out', user: null });

    resetApiSessionForTests({ status: 'signed-in', user: userA });
    fetchMock
      .mockResolvedValueOnce(json(419, { message: 'CSRF mismatch.' }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(json(419, { message: 'CSRF mismatch.' }));
    await expect(logoutApi()).resolves.toBeUndefined();
    expect(getApiSession()).toMatchObject({ status: 'signed-out', user: null });

    resetApiSessionForTests({ status: 'signed-in', user: userA });
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }));
    await expect(logoutApi()).resolves.toBeUndefined();
    expect(getApiSession()).toMatchObject({ status: 'signed-out', user: null });
  });
});

describe('cross-tab session sync and 419 revalidation', () => {
  const userA = makeUser('user-a', 'a@example.com');
  const userB = makeUser('user-b', 'b@example.com');

  it('notifies other tabs via BroadcastChannel and revalidates /auth/me when another tab changes account', async () => {
    class FakeBroadcastChannel {
      static readonly channels = new Map<string, Set<FakeBroadcastChannel>>();
      readonly name: string;
      private readonly listeners = new Set<(event: MessageEvent) => void>();
      constructor(name: string) {
        this.name = name;
        let group = FakeBroadcastChannel.channels.get(name);
        if (!group) { group = new Set(); FakeBroadcastChannel.channels.set(name, group); }
        group.add(this);
      }
      addEventListener(type: string, listener: (event: MessageEvent) => void) {
        if (type === 'message') this.listeners.add(listener);
      }
      removeEventListener(type: string, listener: (event: MessageEvent) => void) {
        if (type === 'message') this.listeners.delete(listener);
      }
      postMessage(data: unknown) {
        for (const peer of FakeBroadcastChannel.channels.get(this.name) ?? []) {
          if (peer === this) continue;
          const event = new MessageEvent('message', { data });
          peer.listeners.forEach(fn => fn(event));
        }
      }
      close() {
        FakeBroadcastChannel.channels.get(this.name)?.delete(this);
        this.listeners.clear();
      }
    }

    vi.stubGlobal('BroadcastChannel', FakeBroadcastChannel);
    document.cookie = 'XSRF-TOKEN=tok; path=/';

    let activeUser: ApiUser = userA;
    vi.stubGlobal('fetch', vi.fn(async (input: string) => {
      const path = String(input).split('?')[0];
      if (path === '/api/v1/auth/me') return json(200, { user: activeUser });
      if (path === '/api/v1/applications') return json(200, { data: [{ key: 'flowt', activated: true }] });
      if (path === '/api/v1/auth/login') return new Response(null, { status: 204 });
      return json(404, {});
    }));

    const peer = new FakeBroadcastChannel(SESSION_CHANNEL_NAME);
    const receivedByPeer: unknown[] = [];
    peer.addEventListener('message', event => receivedByPeer.push(event.data));

    startApiSession();
    await vi.waitFor(() => expect(getApiSession().user?.id).toBe('user-a'));
    const initialEpoch = getApiSession().epoch;

    // Another tab signed in as user B and broadcast a login notice.
    activeUser = userB;
    const statuses: string[] = [];
    const seen = new Set<string>();
    const unsubscribe = subscribeApiSession(() => {
      const s = getApiSession();
      statuses.push(`${s.status}:${s.user?.id ?? 'none'}`);
      if (s.status === 'signed-out') seen.add('cleared');
    });
    peer.postMessage({ type: 'login', userId: 'user-b', sender: 'other-tab', at: Date.now(), nonce: 'n-1' });
    await vi.waitFor(() => expect(getApiSession().user?.id).toBe('user-b'));
    unsubscribe();

    expect(seen.has('cleared')).toBe(true);
    expect(getApiSession().epoch).toBeGreaterThan(initialEpoch);
    expect(statuses[0]).toBe('signed-out:none');

    // Logging in from this tab notifies peers over BroadcastChannel.
    await loginWithPassword('b@example.com', 'secret');
    expect(receivedByPeer).toContainEqual(expect.objectContaining({ type: 'login', userId: 'user-b' }));
    peer.close();
  });

  it('falls back to localStorage events when BroadcastChannel is unavailable', async () => {
    vi.stubGlobal('BroadcastChannel', undefined);
    document.cookie = 'XSRF-TOKEN=tok; path=/';

    let activeUser: ApiUser | null = userA;
    vi.stubGlobal('fetch', vi.fn(async (input: string) => {
      const path = String(input).split('?')[0];
      if (path === '/api/v1/auth/me') return activeUser ? json(200, { user: activeUser }) : json(401, { message: 'Unauthenticated.' });
      if (path === '/api/v1/applications') return json(200, { data: [{ key: 'flowt', activated: true }] });
      if (path === '/api/v1/auth/logout') return new Response(null, { status: 204 });
      return json(404, {});
    }));

    startApiSession();
    await vi.waitFor(() => expect(getApiSession().user?.id).toBe('user-a'));

    // Logout writes the storage fallback key when BroadcastChannel does not exist.
    await logoutApi();
    expect(JSON.parse(localStorage.getItem(SESSION_STORAGE_KEY)!)).toMatchObject({ type: 'logout', userId: null });

    // Re-enter as A, then receive a storage event from another tab after B signed in.
    resetApiSessionForTests();
    activeUser = userA;
    startApiSession();
    await vi.waitFor(() => expect(getApiSession().user?.id).toBe('user-a'));

    activeUser = userB;
    window.dispatchEvent(new StorageEvent('storage', {
      key: SESSION_STORAGE_KEY,
      newValue: JSON.stringify({ type: 'login', userId: 'user-b', sender: 'tab-2', at: Date.now(), nonce: 'n-2' }),
    }));
    await vi.waitFor(() => expect(getApiSession().user?.id).toBe('user-b'));
  });

  it('aborts retrying a write on 419 when /auth/me shows the account switched', async () => {
    document.cookie = 'XSRF-TOKEN=tok; path=/';
    let activeUser: ApiUser = userA;
    const walletPosts: unknown[] = [];

    vi.stubGlobal('fetch', vi.fn(async (input: string, init?: RequestInit) => {
      const path = String(input).split('?')[0];
      if (path === '/api/v1/auth/me') return json(200, { user: activeUser });
      if (path === '/api/v1/applications') return json(200, { data: [{ key: 'flowt', activated: true }] });
      if (path === '/api/v1/flowt/wallets' && init?.method === 'POST') {
        walletPosts.push(init.body);
        return json(419, { message: 'CSRF token mismatch.' });
      }
      if (path === '/sanctum/csrf-cookie') return new Response(null, { status: 204 });
      return json(404, {});
    }));

    startApiSession();
    await vi.waitFor(() => expect(getApiSession().user?.id).toBe('user-a'));

    activeUser = userB;
    await expect(api.post('/api/v1/flowt/wallets', { name: 'De A' })).rejects.toMatchObject({ status: 419 });
    // Must not have retried the write against user B's session.
    expect(walletPosts).toHaveLength(1);
    expect(getApiSession().user?.id).toBe('user-b');
  });
});
