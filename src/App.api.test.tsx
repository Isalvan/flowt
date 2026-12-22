import type { ReactNode } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./api/backend', () => ({
  isApiBackend: true,
  BUILD_HUB_URL: null,
  DATA_BACKEND: 'api',
  DATA_BACKEND_STORAGE_KEY: 'flowt:data-backend',
  resolveDataBackend: () => 'api',
}));

vi.mock('firebase/app', () => ({
  initializeApp: vi.fn(() => ({})),
}));

vi.mock('firebase/auth', () => ({
  getAuth: vi.fn(() => ({})),
  onAuthStateChanged: vi.fn((_auth, cb) => {
    cb(null);
    return () => {};
  }),
  signOut: vi.fn(() => Promise.resolve()),
}));

vi.mock('firebase/firestore', () => ({
  getFirestore: vi.fn(() => ({})),
  collection: vi.fn(),
  query: vi.fn(),
  where: vi.fn(),
  orderBy: vi.fn(),
  limit: vi.fn(),
  onSnapshot: vi.fn(),
}));

vi.mock('./context/PrivacyContext', () => ({
  PrivacyProvider: ({ children }: { children: ReactNode }) => <>{children}</>,
  usePrivacy: () => ({
    isLocked: false,
    hasPin: false,
    biometricAvailable: false,
    biometricEnabled: false,
    enableBiometric: vi.fn().mockResolvedValue(false),
    disableBiometric: vi.fn(),
    isPinModalOpen: false,
    pinModalMode: 'enter',
    lock: vi.fn(),
    openUnlockModal: (cb?: (success: boolean) => void) => cb?.(true),
    openCreateModal: vi.fn(),
    closePinModal: vi.fn(),
    setPin: vi.fn(),
    verifyAndUnlock: vi.fn().mockResolvedValue(true),
    resetPinWithGoogle: vi.fn().mockResolvedValue(false),
    recoveryError: null,
    clearRecoveryError: vi.fn(),
    removePin: vi.fn().mockResolvedValue(undefined),
    formatCurrency: (value: number) => new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' }).format(value),
    formatPlainCurrency: (value: number) => new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' }).format(value),
    maskValue: (value: unknown) => String(value),
    pinCallback: null,
    setPinModalMode: vi.fn(),
    tempNewPin: '',
    setTempNewPin: vi.fn(),
  }),
}));

import App from './App';
import { getApiSession, resetApiSessionForTests } from './api/session';
import type { ApiUser } from './api/types';

vi.setConfig({ testTimeout: 20000 });

const user: ApiUser = {
  id: 'u-1', name: 'Alvaro API', email: 'alvaro@example.com', status: 'active', role: 'user',
  has_password: true, google_linked: false,
  preferences: { locale: 'es', timezone: 'Europe/Madrid', theme: 'system' },
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

describe('App API logout error handling', () => {
  beforeEach(() => {
    window.history.replaceState(null, '', '/');
    localStorage.clear();
    document.cookie = 'XSRF-TOKEN=tok; path=/';
    resetApiSessionForTests();
  });

  afterEach(() => {
    cleanup();
    resetApiSessionForTests();
    vi.unstubAllGlobals();
    document.cookie = 'XSRF-TOKEN=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/';
  });

  it('keeps the session open and shows a Spanish retry error when POST /auth/logout fails, then signs out on retry', async () => {
    let logoutAttempts = 0;
    let signedOutOnServer = false;

    vi.stubGlobal('fetch', vi.fn(async (input: string) => {
      const path = String(input).split('?')[0];
      if (path === '/sanctum/csrf-cookie') return new Response(null, { status: 204 });
      if (path === '/api/v1/auth/me') {
        return signedOutOnServer ? json({ message: 'Unauthenticated.' }, 401) : json({ user });
      }
      if (path === '/api/v1/applications') return json({ data: [{ key: 'flowt', activated: true }] });
      if (path === '/api/v1/auth/logout') {
        logoutAttempts += 1;
        if (logoutAttempts === 1) throw new TypeError('Failed to fetch');
        signedOutOnServer = true;
        return new Response(null, { status: 204 });
      }
      if (path === '/api/v1/flowt/settings') {
        return json({
          data: {
            base_currency: 'EUR', period_start: 1, weekly_hours: null,
            small_purchase_threshold_minor: 500, highlighted_figure: null,
            has_pin: false, pin_locked_until: null,
          },
        });
      }
      if (path === '/api/v1/flowt/wallets') return json({ data: [] });
      if (path === '/api/v1/flowt/categories') return json({ data: [] });
      if (path === '/api/v1/flowt/banks') return json({ data: [] });
      if (path === '/api/v1/flowt/transactions/summary') return json({ data: { totals: [] } });
      if (path === '/api/v1/flowt/transactions') return json({ data: [], meta: { current_page: 1, last_page: 1, per_page: 500, total: 0 } });
      if (path === '/api/v1/flowt/subscriptions') return json({ data: [] });
      if (path === '/api/v1/flowt/mail/emails') return json({ data: [], meta: { current_page: 1, last_page: 1, per_page: 50, total: 0 } });
      return json({ message: 'not mocked' }, 404);
    }));

    render(<App />);

    const profileBtn = (await screen.findAllByRole('button', { name: /Abrir perfil/i }))[0];
    fireEvent.click(profileBtn);
    const logoutBtn = await screen.findByRole('button', { name: /Cerrar sesión/i }, { timeout: 15000 });
    fireEvent.click(logoutBtn);

    // Failed network logout: error in Spanish with retry button, and session remains open.
    expect(await screen.findByText('No se pudo cerrar sesión', {}, { timeout: 15000 })).toBeInTheDocument();
    expect(screen.getByText(/Tu sesión sigue abierta/i)).toBeInTheDocument();
    expect(getApiSession().status).toBe('signed-in');
    expect(screen.queryByText(/Acceder con Google/i)).not.toBeInTheDocument();

    // Retry succeeds and shows the login screen.
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByText(/Acceder con Google/i, {}, { timeout: 15000 })).toBeInTheDocument();
    expect(getApiSession().status).toBe('signed-out');
    expect(logoutAttempts).toBe(2);
  });
});
