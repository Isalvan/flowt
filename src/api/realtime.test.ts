import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { authorizeChannel } from './realtime';

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const authCalls = (mock: ReturnType<typeof vi.fn>) => mock.mock.calls.filter(([url]) => String(url).endsWith('/broadcasting/auth'));

let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => {
  fetchMock = vi.fn((url: string) => Promise.resolve(String(url).endsWith('/sanctum/csrf-cookie') ? new Response(null, { status: 204 }) : json(200, { auth: 'key:firma' })));
  vi.stubGlobal('fetch', fetchMock);
  document.cookie = 'XSRF-TOKEN=abc%3D%3D; path=/';
});
afterEach(() => {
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
