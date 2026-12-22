import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CorreosBancoView } from './CorreosBancoView';

const http = vi.hoisted(() => ({ get: vi.fn(), put: vi.fn(), post: vi.fn(), delete: vi.fn() }));
vi.mock('../../api/client', () => ({ api: http, ApiError: class extends Error { userMessage = 'error' } }));
vi.mock('../../utils/mailSettings', async importOriginal => ({ ...(await importOriginal<object>()), mailSettingsAvailable: () => true }));
vi.mock('../../context/PrivacyContext', () => ({ usePrivacy: () => ({ isLocked: false, openUnlockModal: vi.fn() }) }));

const settings = (over = {}) => ({ data: { has_gemini_api_key: true, model: 'gemini-3.5-flash', senders: ['avisos@banco.es'], retention_days: 90, confidence_threshold: 90, enabled: true, ...over } });

beforeEach(() => { vi.clearAllMocks(); window.history.replaceState(null, '', '/'); });
afterEach(cleanup);

describe('CorreosBancoView', () => {
  it('never shows the saved key and keeps it when saving without typing a new one', async () => {
    http.get.mockResolvedValue({ ...settings(), connection: { gmail_account: 'yo@gmail.com', status: 'active', last_read_at: null } });
    http.put.mockResolvedValue(settings({ senders: ['avisos@banco.es', 'otro@banco.es'] }));
    render(<CorreosBancoView userId="u1" />);
    expect(await screen.findByText('yo@gmail.com')).toBeInTheDocument();
    expect(screen.getByLabelText('Clave de Gemini')).toHaveValue('');
    fireEvent.change(screen.getByLabelText('Remitentes de tus bancos'), { target: { value: 'Avisos@Banco.es\notro@banco.es, avisos@banco.es' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(http.put).toHaveBeenCalled());
    const body = http.put.mock.calls[0][1];
    expect(body).not.toHaveProperty('gemini_api_key');
    expect(body.senders).toEqual(['avisos@banco.es', 'otro@banco.es']);
  });

  it('sends a new key once and clears the field', async () => {
    http.get.mockResolvedValue({ ...settings({ has_gemini_api_key: false }), connection: null });
    http.put.mockResolvedValue(settings());
    render(<CorreosBancoView userId="u1" />);
    const input = await screen.findByLabelText('Clave de Gemini');
    expect(input).toHaveAttribute('type', 'password');
    fireEvent.change(input, { target: { value: ' clave-secreta ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(http.put.mock.calls[0][1].gemini_api_key).toBe('clave-secreta'));
    await waitFor(() => expect(input).toHaveValue(''));
  });

  it('offers Flash Lite in the model selector and keeps an unknown model as custom', async () => {
    http.get.mockResolvedValue({ ...settings(), connection: null });
    http.put.mockResolvedValue(settings({ model: 'gemini-3.5-flash-lite' }));
    render(<CorreosBancoView userId="u1" />);
    const select = await screen.findByLabelText('Modelo de Gemini');
    await waitFor(() => expect(select).toHaveValue('gemini-3.5-flash'));
    fireEvent.change(select, { target: { value: 'gemini-3.5-flash-lite' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(http.put.mock.calls[0][1].model).toBe('gemini-3.5-flash-lite'));
    cleanup();
    http.get.mockResolvedValue({ ...settings({ model: 'gemini-9-pro' }), connection: null });
    render(<CorreosBancoView userId="u1" />);
    expect(await screen.findByLabelText('Nombre del modelo')).toHaveValue('gemini-9-pro');
  });

  it('starts the Google consent from the backend URL', async () => {
    http.get.mockResolvedValue({ ...settings(), connection: null });
    http.post.mockResolvedValue({ data: { url: 'https://accounts.google.com/o/oauth2/auth?x=1' } });
    const assign = vi.fn();
    vi.stubGlobal('location', { ...window.location, assign, href: window.location.href, search: '' });
    render(<CorreosBancoView userId="u1" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Conectar Gmail' }));
    await waitFor(() => expect(assign).toHaveBeenCalledWith('https://accounts.google.com/o/oauth2/auth?x=1'));
    expect(http.post).toHaveBeenCalledWith('/api/v1/flowt/mail/gmail/connect');
    vi.unstubAllGlobals();
  });

  it('reports the result of the Google consent and removes it from the address', async () => {
    window.history.replaceState(null, '', '/?backend=api&gmail=connected');
    http.get.mockResolvedValue({ ...settings(), connection: { gmail_account: 'yo@gmail.com', status: 'active' } });
    render(<CorreosBancoView userId="u1" />);
    expect(await screen.findByText(/Gmail conectado/)).toBeInTheDocument();
    expect(window.location.search).toBe('?backend=api');
  });
});
