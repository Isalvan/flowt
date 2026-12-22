import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../firebase', () => ({ auth: { currentUser: null } }));
vi.mock('../api/backend', () => ({ isApiBackend: true }));

const { ConnectionError, connectionsAvailable, decideConnection, listConnections, previewConnection, revokeConnection } = await import('./connectionsApi');

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
let calls: { method: string; url: string; body: unknown }[] = [];
let reply: (method: string, path: string) => Response;

beforeEach(() => {
  calls = [];
  document.cookie = 'XSRF-TOKEN=t; path=/';
  vi.stubGlobal('fetch', vi.fn(async (input: string, init: RequestInit = {}) => {
    const method = init.method ?? 'GET';
    const url = String(input);
    calls.push({ method, url, body: init.body ? JSON.parse(String(init.body)) : undefined });
    return reply(method, url.split('?')[0]);
  }));
});
afterEach(() => { vi.unstubAllGlobals(); });

describe('MCP connections on aether-backend', () => {
  it('is available without the Worker address', () => {
    expect(connectionsAvailable()).toBe(true);
  });

  it('previews and decides through the account API', async () => {
    reply = (_method, path) => path.endsWith('/preview')
      ? json({ data: { application: 'flowt', client_name: 'ChatGPT', scopes: ['flowt:read', 'flowt:write'], redirect_host: 'chatgpt.com', local: false } })
      : json({ data: { redirect_to: 'https://chatgpt.com/cb?code=c&state=s' } });
    const params = { client_id: 'x', state: 's' };
    await expect(previewConnection(params)).resolves.toMatchObject({ client_name: 'ChatGPT', redirect_host: 'chatgpt.com', local: false });
    await expect(decideConnection(params, true, false)).resolves.toBe('https://chatgpt.com/cb?code=c&state=s');
    expect(calls.map(call => `${call.method} ${call.url}`)).toEqual([
      'POST /api/v1/account/mcp-oauth/preview',
      'POST /api/v1/account/mcp-oauth/decision',
    ]);
    expect(calls[1].body).toEqual({ params, approve: true, write: false });
  });

  it('keeps the OAuth message and the address back to the app', async () => {
    reply = () => json({ error: 'invalid_request', error_description: 'La dirección de retorno no coincide con la registrada por la aplicación.', message: 'x', redirect_to: 'https://chatgpt.com/cb?error=invalid_request' }, 400);
    const failure = await previewConnection({}).catch(error => error);
    expect(failure).toBeInstanceOf(ConnectionError);
    expect(failure.message).toBe('La dirección de retorno no coincide con la registrada por la aplicación.');
    expect(failure.redirectTo).toBe('https://chatgpt.com/cb?error=invalid_request');
  });

  it('lists Flowt connections with its MCP address and revokes by id', async () => {
    reply = (method) => method === 'DELETE' ? new Response(null, { status: 204 })
      : json({ data: [{ id: 'g1', application: 'flowt', client_name: 'ChatGPT', scopes: ['flowt:read'], write: false, redirect_host: 'chatgpt.com', created_at: '2026-11-30T10:00:00Z', last_used_at: null }],
        mcp_urls: { flowt: 'https://api.example/mcp/flowt', zenith: 'https://api.example/mcp/zenith' } });
    const page = await listConnections();
    expect(page.mcp_url).toBe('https://api.example/mcp/flowt');
    expect(page.items.map(item => item.client_name)).toEqual(['ChatGPT']);
    await expect(revokeConnection('g1')).resolves.toBe(true);
    expect(calls.map(call => `${call.method} ${call.url}`)).toEqual([
      'GET /api/v1/account/mcp-connections?application=flowt',
      'DELETE /api/v1/account/mcp-connections/g1',
    ]);
  });
});
