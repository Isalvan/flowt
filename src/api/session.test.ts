import { afterEach, describe, expect, it } from 'vitest';
import { consumeGoogleReturn, googleRedirectUrl, resetApiSessionForTests, startGoogleLogin, startGoogleReauth, takeGoogleReauthResult } from './session';

const fakeLocation = (search: string) => ({ search, pathname: '/', hash: '' }) as Location;
const fakeHistory = () => {
  const calls: string[] = [];
  return { history: { replaceState: (_s: unknown, _t: string, url: string) => calls.push(url) } as unknown as History, calls };
};

afterEach(() => {
  resetApiSessionForTests();
  sessionStorage.clear();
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
