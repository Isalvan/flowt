import type { ReactNode } from 'react';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../api/backend', () => ({ isApiBackend: true }));
vi.mock('../utils/biometricUnlock', () => ({
  biometricAvailable: vi.fn().mockResolvedValue(false),
  biometricEnabled: vi.fn().mockReturnValue(false),
  enableBiometric: vi.fn().mockResolvedValue(false),
  disableBiometric: vi.fn(),
  verifyBiometric: vi.fn().mockResolvedValue(false),
}));

import { PrivacyProvider, usePrivacy } from './PrivacyContext';
import { useApiFinanceData } from '../hooks/useApiFinanceData';
import { resetApiSessionForTests } from '../api/session';
import type { ApiUser, ApiWallet } from '../api/types';

const makeUser = (id: string, email: string): ApiUser => ({
  id, name: `Usuario ${id}`, email, status: 'active', role: 'user',
  has_password: true, google_linked: false,
  preferences: { locale: 'es', timezone: 'Europe/Madrid', theme: 'system' },
});

const makeWallet = (id: string, name: string, balanceMinor: number): ApiWallet => ({
  id, name, currency: 'EUR', wallet_type: 'primary', allocation_type: 'remainder',
  fixed_allocation_minor: null, allocation_basis_points: null, goal_amount_minor: null,
  cap_at_goal: false, top_up_source_wallet_id: null, top_up_target_minor: null,
  extra_allocation_minor: null, extra_allocation_months: null, debt: null,
  debt_installment_minor: null, sort_order: 1, is_active: true, balance_minor: balanceMinor,
  created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z',
});

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const userA = makeUser('user-a', 'a@example.com');
const userB = makeUser('user-b', 'b@example.com');
const walletA = makeWallet('w-a', 'Cartera de A', 50000);
const walletB = makeWallet('w-b', 'Cartera de B', 99000);

let currentUser: ApiUser = userA;
let requestedPaths: string[] = [];

beforeEach(() => {
  currentUser = userA;
  requestedPaths = [];
  document.cookie = 'XSRF-TOKEN=tok; path=/';
  resetApiSessionForTests();
  vi.stubGlobal('fetch', vi.fn(async (input: string, init: RequestInit = {}) => {
    const path = String(input).split('?')[0];
    requestedPaths.push(`${init.method ?? 'GET'} ${path}`);
    if (path === '/sanctum/csrf-cookie') return new Response(null, { status: 204 });
    if (path === '/api/v1/auth/me') return json({ user: currentUser });
    if (path === '/api/v1/applications') return json({ data: [{ key: 'flowt', activated: true }] });
    if (path === '/api/v1/flowt/settings') {
      return json({
        data: {
          base_currency: 'EUR', period_start: 1, weekly_hours: null,
          small_purchase_threshold_minor: 500, highlighted_figure: null,
          has_pin: true, pin_locked_until: null,
        },
      });
    }
    if (path === '/api/v1/flowt/settings/pin/verify') return new Response(null, { status: 204 });
    if (path === '/api/v1/flowt/wallets') return json({ data: [currentUser.id === 'user-a' ? walletA : walletB] });
    if (path === '/api/v1/flowt/categories') return json({ data: [] });
    if (path === '/api/v1/flowt/transactions/summary') return json({ data: { totals: [] } });
    if (path === '/api/v1/flowt/transactions') return json({ data: [], meta: { current_page: 1, last_page: 1, per_page: 500, total: 0 } });
    if (path === '/api/v1/flowt/subscriptions') return json({ data: [] });
    if (path === '/api/v1/flowt/mail/emails') return json({ data: [], meta: { current_page: 1, last_page: 1, per_page: 50, total: 0 } });
    return json({ message: 'not mocked' }, 404);
  }));
});

afterEach(() => {
  cleanup();
  resetApiSessionForTests();
  vi.unstubAllGlobals();
  document.cookie = 'XSRF-TOKEN=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/';
});

describe('API mode account switch on focus', () => {
  it('locks the view, clears caches and never loads account B data without B PIN when focus sees a new account', async () => {
    const wrapper = ({ children }: { children: ReactNode }) => <PrivacyProvider>{children}</PrivacyProvider>;
    const { result } = renderHook(() => ({
      privacy: usePrivacy(),
      finance: useApiFinanceData(true),
    }), { wrapper });

    await waitFor(() => expect(result.current.finance.user?.uid).toBe('user-a'));
    await waitFor(() => expect(result.current.privacy.hasPin).toBe(true));
    expect(result.current.privacy.isLocked).toBe(true);

    // Tab 1 unlocks with user A's PIN and loads user A's wallets.
    await act(async () => {
      expect(await result.current.privacy.verifyAndUnlock('1234')).toBe(true);
    });
    await waitFor(() => expect(result.current.finance.huchas.map(h => h.nombre)).toEqual(['Cartera de A']));
    await waitFor(() => expect(result.current.finance.chartMovementsLoading).toBe(false));
    expect(result.current.privacy.isLocked).toBe(false);

    // Tab 2 signs out A and signs in as B (shared browser session cookie).
    requestedPaths = [];
    currentUser = userB;
    window.dispatchEvent(new Event('focus'));

    // Tab 1 revalidates /auth/me, detects user B, locks immediately, wipes A's wallets, and does not fetch B's financial data.
    await waitFor(() => expect(result.current.finance.user?.uid).toBe('user-b'));
    await waitFor(() => expect(result.current.privacy.hasPin).toBe(true));
    expect(result.current.privacy.isLocked).toBe(true);
    expect(result.current.finance.huchas).toEqual([]);
    expect(requestedPaths).toContain('GET /api/v1/auth/me');
    expect(requestedPaths.some(entry => entry.includes('/api/v1/flowt/wallets'))).toBe(false);
    expect(requestedPaths.some(entry => entry.includes('/api/v1/flowt/transactions'))).toBe(false);
  });
});

describe('PIN status before the server answers', () => {
  it('does not claim there is no PIN until /flowt/settings answers, and retries when it fails', async () => {
    const realFetch = globalThis.fetch as unknown as (input: string, init?: RequestInit) => Promise<Response>;
    let settingsCalls = 0;
    vi.stubGlobal('fetch', vi.fn(async (input: string, init: RequestInit = {}) => {
      if (String(input).split('?')[0] === '/api/v1/flowt/settings' && ++settingsCalls === 1) {
        return json({ message: 'Server Error' }, 500);
      }
      return realFetch(input, init);
    }));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const wrapper = ({ children }: { children: ReactNode }) => <PrivacyProvider>{children}</PrivacyProvider>;
    const { result } = renderHook(() => ({
      privacy: usePrivacy(),
      finance: useApiFinanceData(true),
    }), { wrapper });

    await waitFor(() => expect(settingsCalls).toBe(1));
    expect(result.current.privacy.pinStatusKnown).toBe(false);
    expect(result.current.privacy.isLocked).toBe(true);

    await waitFor(() => expect(result.current.privacy.pinStatusKnown).toBe(true), { timeout: 5000 });
    expect(result.current.privacy.hasPin).toBe(true);
    expect(settingsCalls).toBe(2);
  });
});

describe('PrivacyProvider in demo mode', () => {
  it('opens the demo unlocked, shows figures again without a PIN and locks when leaving', async () => {
    let demo = false;
    const wrapper = ({ children }: { children: ReactNode }) => <PrivacyProvider demo={demo}>{children}</PrivacyProvider>;
    const { result, rerender } = renderHook(() => usePrivacy(), { wrapper });
    expect(result.current.isLocked).toBe(true);

    demo = true;
    rerender();
    await waitFor(() => expect(result.current.isLocked).toBe(false));

    act(() => result.current.lock());
    expect(result.current.isLocked).toBe(true);
    const callback = vi.fn();
    act(() => result.current.openUnlockModal(callback));
    expect(result.current.isLocked).toBe(false);
    expect(result.current.isPinModalOpen).toBe(false);
    expect(callback).toHaveBeenCalledWith(true);

    demo = false;
    rerender();
    await waitFor(() => expect(result.current.isLocked).toBe(true));
  });
});
