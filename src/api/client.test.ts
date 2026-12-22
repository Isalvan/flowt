import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api, ApiError, buildUrl, getAllPages, onApiWrite, onUnauthorized, readXsrfCookie } from './client';

const json = (status: number, body: unknown) => new Response(body === null ? null : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => {
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  document.cookie = 'XSRF-TOKEN=abc%3D%3D; path=/';
});
afterEach(() => {
  vi.unstubAllGlobals();
  document.cookie = 'XSRF-TOKEN=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/';
});

describe('API client', () => {
  it('reads the CSRF cookie URL-decoded', () => {
    expect(readXsrfCookie('a=1; XSRF-TOKEN=x%2By%3D')).toBe('x+y=');
    expect(readXsrfCookie('a=1')).toBeNull();
  });

  it('reads a CSRF cookie with a custom name and ignores the default one', () => {
    expect(readXsrfCookie('XSRF-TOKEN=prod; AETHER-SANDBOX-XSRF=sand%3D', 'AETHER-SANDBOX-XSRF')).toBe('sand=');
  });

  it('builds query strings without empty values', () => {
    expect(buildUrl('/api/v1/flowt/transactions', { per_page: 10, from: undefined, search: '', kind: 'income' }))
      .toBe('/api/v1/flowt/transactions?per_page=10&kind=income');
  });

  it('sends cookies, JSON and the X-XSRF-TOKEN header on writes', async () => {
    fetchMock.mockResolvedValueOnce(json(201, { data: { id: 'w1' } }));
    const writes: string[] = [];
    const off = onApiWrite(path => writes.push(path));
    await expect(api.post('/api/v1/flowt/wallets', { name: 'Ahorro' })).resolves.toEqual({ data: { id: 'w1' } });
    off();
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('/api/v1/flowt/wallets');
    expect(init).toMatchObject({ method: 'POST', credentials: 'include', body: JSON.stringify({ name: 'Ahorro' }) });
    expect(init.headers).toMatchObject({ Accept: 'application/json', 'Content-Type': 'application/json', 'X-XSRF-TOKEN': 'abc==' });
    expect(writes).toEqual(['/api/v1/flowt/wallets']);
  });

  it('does not send the CSRF header on reads', async () => {
    fetchMock.mockResolvedValueOnce(json(200, { data: [] }));
    await api.get('/api/v1/flowt/wallets');
    expect(fetchMock.mock.calls[0][1].headers).not.toHaveProperty('X-XSRF-TOKEN');
  });

  it('refreshes the CSRF cookie and retries once after a 419', async () => {
    fetchMock
      .mockResolvedValueOnce(json(419, { message: 'CSRF token mismatch.' }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(json(200, { data: { ok: true } }));
    await expect(api.patch('/api/v1/flowt/settings', {})).resolves.toEqual({ data: { ok: true } });
    expect(fetchMock.mock.calls.map(c => c[0])).toEqual(['/api/v1/flowt/settings', '/sanctum/csrf-cookie', '/api/v1/flowt/settings']);
  });

  it('turns validation errors into an ApiError with the first message for the user', async () => {
    fetchMock.mockResolvedValueOnce(json(422, { message: 'Los datos no son válidos.', errors: { name: ['El campo es obligatorio.'] } }));
    const error = await api.post('/api/v1/flowt/wallets', {}).catch((e: unknown) => e) as ApiError;
    expect(error).toBeInstanceOf(ApiError);
    expect(error.status).toBe(422);
    expect(error.userMessage).toBe('El campo es obligatorio.');
  });

  it('tells listeners when the session is gone', async () => {
    const lost = vi.fn();
    const off = onUnauthorized(lost);
    fetchMock.mockResolvedValueOnce(json(401, { message: 'Unauthenticated.' }));
    await expect(api.get('/api/v1/auth/me')).rejects.toMatchObject({ status: 401 });
    off();
    expect(lost).toHaveBeenCalledOnce();
  });

  it('reports a network failure in Spanish', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await expect(api.get('/api/v1/flowt/wallets')).rejects.toMatchObject({ status: 0, message: 'No se pudo conectar con el servidor de Flowt.' });
  });

  it('walks every page of a listing', async () => {
    fetchMock
      .mockResolvedValueOnce(json(200, { data: [1, 2], meta: { current_page: 1, last_page: 2, per_page: 2, total: 3 } }))
      .mockResolvedValueOnce(json(200, { data: [3], meta: { current_page: 2, last_page: 2, per_page: 2, total: 3 } }));
    await expect(getAllPages<number>('/api/v1/flowt/transactions', { per_page: 2 })).resolves.toEqual([1, 2, 3]);
    expect(fetchMock.mock.calls[1][0]).toBe('/api/v1/flowt/transactions?per_page=2&page=2');
  });
});
