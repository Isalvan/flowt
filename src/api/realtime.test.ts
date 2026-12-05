import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ALL_FLOWT, authorizeChannel, connectRealtime, onResourceChanged } from './realtime';
import { getApiSession, resetApiSessionForTests } from './session';
import type { ApiUser } from './types';

const user = (id: string): ApiUser => ({
  id, name: `Usuario ${id}`, email: `${id}@example.com`, status: 'active', role: 'user',
  has_password: true, google_linked: false,
  preferences: { locale: 'es', timezone: 'Europe/Madrid', theme: 'system' },
});

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const authCalls = (mock: ReturnType<typeof vi.fn>) => mock.mock.calls.filter(([url]) => String(url).endsWith('/broadcasting/auth'));

let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => {
  fetchMock = vi.fn((url: string) => Promise.resolve(String(url).endsWith('/sanctum/csrf-cookie') ? new Response(null, { status: 204 }) : json(200, { auth: 'key:firma' })));
  vi.stubGlobal('fetch', fetchMock);
  document.cookie = 'XSRF-TOKEN=abc%3D%3D; path=/';
});
afterEach(() => {
  resetApiSessionForTests();
  vi.unstubAllGlobals();
  document.cookie = 'XSRF-TOKEN=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/';
});

describe('authorizeChannel (Reverb)', () => {
  it('autoriza con las cookies de la sesión y el token CSRF', async () => {
    const callback = vi.fn();
    await authorizeChannel({ socketId: '1.2', channelName: 'private-users.7' }, callback);
    const [[, init]] = authCalls(fetchMock);
    expect(init.credentials).toBe('include');
    expect(init.headers['X-XSRF-TOKEN']).toBe('abc==');
    expect(JSON.parse(init.body)).toEqual({ socket_id: '1.2', channel_name: 'private-users.7' });
    expect(callback).toHaveBeenCalledWith(null, { auth: 'key:firma' });
  });

  it('renueva la cookie CSRF y reintenta una vez ante un 419', async () => {
    fetchMock.mockImplementation((url: string) => Promise.resolve(String(url).endsWith('/sanctum/csrf-cookie')
      ? new Response(null, { status: 204 })
      : authCalls(fetchMock).length === 1 ? json(419, {}) : json(200, { auth: 'key:nueva' })));
    const callback = vi.fn();
    await authorizeChannel({ socketId: '1.2', channelName: 'private-users.7' }, callback);
    expect(authCalls(fetchMock)).toHaveLength(2);
    expect(callback).toHaveBeenCalledWith(null, { auth: 'key:nueva' });
  });

  it('devuelve el error a Pusher si la API lo rechaza', async () => {
    fetchMock.mockImplementation((url: string) => Promise.resolve(String(url).endsWith('/sanctum/csrf-cookie') ? new Response(null, { status: 204 }) : json(403, {})));
    const callback = vi.fn();
    await authorizeChannel({ socketId: '1.2', channelName: 'private-users.7' }, callback);
    expect(callback).toHaveBeenCalledWith(expect.any(Error), null);
    expect(authCalls(fetchMock)).toHaveLength(1);
  });
});

describe('connectRealtime focus revalidation', () => {
  it('revalida /auth/me antes de recargar al volver el foco y evita recargar si cambió la cuenta', async () => {
    const userA = user('user-a');
    const userB = user('user-b');
    let activeUser = userA;

    fetchMock.mockImplementation((url: string) => {
      const path = String(url).split('?')[0];
      if (path === '/api/v1/auth/me') return Promise.resolve(json(200, { user: activeUser }));
      if (path === '/api/v1/applications') return Promise.resolve(json(200, { data: [{ key: 'flowt', activated: true }] }));
      return Promise.resolve(json(404, {}));
    });

    resetApiSessionForTests({ status: 'signed-in', user: userA });
    const changed = vi.fn();
    const off = onResourceChanged(changed);
    const close = await connectRealtime(userA.id);
    try {
      // Mismo usuario: tras confirmar /auth/me, emite la recarga.
      window.dispatchEvent(new Event('focus'));
      await vi.waitFor(() => expect(changed).toHaveBeenCalledWith(ALL_FLOWT));

      changed.mockClear();
      activeUser = userB;
      // Otra cuenta en la cookie: revalida /auth/me, reinicia la sesión a B y NO recarga como A.
      window.dispatchEvent(new Event('focus'));
      await vi.waitFor(() => expect(getApiSession().user?.id).toBe('user-b'));
      expect(changed).not.toHaveBeenCalled();
      expect(getApiSession().epoch).toBe(1);
    } finally {
      off();
      close();
    }
  });
});
