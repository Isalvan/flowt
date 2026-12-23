/*
 * AETHER-ACCESO-3 (vault: 15 Comportamiento/Aether/Aether - Acceso.md): si a alguien le quitan Flowt mientras lo
 * tiene abierto, la pantalla se cierra sola, con un aviso y un enlace al Hub. Manda la regla, no el código.
 */
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LoginScreen } from '../components/auth/LoginScreen';
import { api } from './client';
import { connectRealtime, emitResourceChanged } from './realtime';
import { getApiSession, resetApiSessionForTests } from './session';
import type { ApiUser } from './types';

const ana: ApiUser = {
  id: 'ana', name: 'Ana', email: 'ana@example.com', status: 'active', role: 'user', has_password: true, google_linked: false,
  preferences: { locale: 'es', timezone: 'Europe/Madrid', theme: 'system' },
};
const hub = { key: 'aether-hub', frontend_url: 'https://hub.test/', activated: true };
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

let hasFlowt: boolean;
let close: () => void;
beforeEach(async () => {
  hasFlowt = true;
  vi.stubGlobal('fetch', vi.fn(async (input: string) => {
    const path = String(input).split('?')[0];
    if (path === '/sanctum/csrf-cookie') return new Response(null, { status: 204 });
    if (path === '/api/v1/auth/me') return json(200, { user: ana });
    if (path === '/api/v1/applications') return json(200, { data: hasFlowt ? [hub, { key: 'flowt', activated: true }] : [hub] });
    if (path.startsWith('/api/v1/flowt/')) return hasFlowt ? json(200, { data: [] }) : json(403, { message: 'No tienes acceso a esta aplicación.' });
    return json(403, { message: 'Otra cosa.' });
  }));
  resetApiSessionForTests({ status: 'signed-in', user: ana });
  close = await connectRealtime(ana.id);
});
afterEach(() => {
  close();
  cleanup();
  resetApiSessionForTests();
  vi.unstubAllGlobals();
});

describe('AETHER-ACCESO-3: se corta al instante', () => {
  it('se cierra en cuanto llega el aviso del servidor', async () => {
    hasFlowt = false;
    emitResourceChanged({ app: 'flowt', resource: 'access', action: 'revoked', ids: [] });
    await vi.waitFor(() => expect(getApiSession().status).toBe('no-access'));
    expect(getApiSession().hubUrl).toBe('https://hub.test/');
  });

  it('no se cierra porque le quiten otra app', async () => {
    emitResourceChanged({ app: 'zenith', resource: 'access', action: 'revoked', ids: [] });
    await new Promise(resolve => setTimeout(resolve, 20));
    expect(getApiSession().status).toBe('signed-in');
  });

  it('sin websocket se cierra con la primera petición de Flowt rechazada', async () => {
    hasFlowt = false;
    await expect(api.get('/api/v1/flowt/wallets')).rejects.toThrow();
    await vi.waitFor(() => expect(getApiSession().status).toBe('no-access'));
  });

  it('un 403 de otra ruta no le echa', async () => {
    await expect(api.get('/api/v1/account/otra')).rejects.toThrow();
    await new Promise(resolve => setTimeout(resolve, 20));
    expect(getApiSession().status).toBe('signed-in');
  });

  it('un 403 de Flowt no le echa si sigue teniendo Flowt', async () => {
    vi.mocked(fetch).mockImplementationOnce(async () => json(403, { message: 'No puedes tocar esto.' }));
    await expect(api.get('/api/v1/flowt/wallets')).rejects.toThrow();
    await new Promise(resolve => setTimeout(resolve, 20));
    expect(getApiSession().status).toBe('signed-in');
  });

  it('la pantalla dice que no tiene acceso y enlaza al Hub', () => {
    render(<LoginScreen onLogin={vi.fn()} onDemo={vi.fn()} accessDenied hubUrl="https://hub.test/" />);
    expect(screen.getByRole('alert').textContent).toContain('Esta cuenta no tiene acceso');
    expect(screen.getByRole('link', { name: /hub/i }).getAttribute('href')).toBe('https://hub.test/');
  });
});
