import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useApiFinanceData } from './useApiFinanceData';
import { resetApiSessionForTests } from '../api/session';
import { emitResourceChanged, ALL_FLOWT } from '../api/realtime';
import { TicketAttachError } from '../utils/ticketError';

vi.mock('../context/PrivacyContext', () => ({ usePrivacy: () => ({ isLocked: false }) }));

const user = { id: 'u1', name: 'Alvaro Prueba', email: 'alvaro@example.com', status: 'active', role: 'user', has_password: true, google_linked: false, preferences: { locale: 'es', timezone: 'Europe/Madrid', theme: 'system' } };
const wallets = [
  { id: 'w-main', name: 'Día a día', currency: 'EUR', wallet_type: 'primary', allocation_type: 'remainder', fixed_allocation_minor: null, allocation_basis_points: null, goal_amount_minor: null, cap_at_goal: false, top_up_source_wallet_id: null, top_up_target_minor: null, extra_allocation_minor: null, extra_allocation_months: null, debt: null, debt_installment_minor: null, sort_order: 2, is_active: true, balance_minor: 50000, created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z' },
  { id: 'w-save', name: 'Ahorro', currency: 'EUR', wallet_type: 'standard', allocation_type: 'percentage', fixed_allocation_minor: null, allocation_basis_points: 2000, goal_amount_minor: null, cap_at_goal: false, top_up_source_wallet_id: null, top_up_target_minor: null, extra_allocation_minor: null, extra_allocation_months: null, debt: null, debt_installment_minor: null, sort_order: 1, is_active: true, balance_minor: 12000, created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z' },
];
const expense = {
  id: 't1', kind: 'expense', status: 'posted', concept: 'Mercadona', amount_minor: 4599, currency: 'EUR', compensated_minor: 0, net_amount_minor: 4599, compensations: [],
  occurred_at: new Date().toISOString(), category: { id: 'c-food', label: 'Alimentación' }, subscription: null, financial_account: null, original_concept: null, notes: null, source: 'manual',
  tax: { kind: null, label: null, source: null, user_mark: null, suggested: null }, entries: [{ wallet_id: 'w-main', wallet_name: 'Día a día', amount_minor: -4599 }],
  created_at: new Date().toISOString(), updated_at: new Date().toISOString(), voided_at: null,
};
const categories = [{ id: 'c-food', code: 'alimentacion', label: 'Alimentación', kind: 'expense', is_system: true }];

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
let calls: { method: string; url: string; body: unknown }[] = [];

const defaultFetch = async (input: string, init: RequestInit = {}): Promise<Response> => {
  const method = init.method ?? 'GET';
  const url = String(input);
  calls.push({ method, url, body: init.body ? JSON.parse(String(init.body)) : undefined });
  const path = url.split('?')[0];
  if (path === '/api/v1/auth/me') return json({ user });
  if (path === '/api/v1/applications') return json({ data: [{ key: 'flowt', activated: true }] });
  if (path === '/api/v1/flowt/wallets') return json({ data: wallets });
  if (path === '/api/v1/flowt/categories') return json({ data: categories });
  if (path === '/api/v1/flowt/transactions/summary') return json({ data: { from: null, to: null, group_by: null, totals: [{ currency: 'EUR', income_minor: 250000, expense_minor: 123456, balance_minor: 126544, income_count: 2, expense_count: 30 }], groups: [] } });
  if (path.endsWith('/close')) return json({ data: { wallet: {}, archived: true, transaction: null } });
  if (path === '/api/v1/flowt/transactions' && method === 'GET') return json({ data: [expense], meta: { current_page: 1, last_page: 1, per_page: 500, total: 1 } });
  if (path === '/api/v1/flowt/transactions' && method === 'POST') return json({ data: { ...expense, id: 't2' } }, 201);
  if (path === '/api/v1/flowt/subscriptions') return json({ data: [], meta: {} });
  if (path === '/api/v1/flowt/mail/emails') return json({ data: [], meta: { current_page: 1, last_page: 1, per_page: 50, total: 0 } });
  if (path.endsWith('/void')) return json({ data: { ...expense, status: 'voided' } });
  if (path.endsWith('/dismiss')) return new Response(null, { status: 204 });
  if (path.endsWith('/edit')) return json({ data: { transaction_id: 't1', changes: {} } });
  if (path.endsWith('/receipt') && method === 'PUT') return json({ data: { transaction_id: 't2' } });
  return json({ message: 'no mock' }, 404);
};

beforeEach(() => {
  calls = [];
  document.cookie = 'XSRF-TOKEN=t; path=/';
  resetApiSessionForTests();
  vi.stubGlobal('fetch', vi.fn(defaultFetch));
});
afterEach(() => { vi.unstubAllGlobals(); });

const open = async () => {
  const hook = renderHook(() => useApiFinanceData(true));
  await waitFor(() => expect(hook.result.current.user).not.toBeNull());
  await waitFor(() => expect(hook.result.current.huchasLoading).toBe(false));
  await waitFor(() => expect(hook.result.current.chartMovementsLoading).toBe(false));
  return hook;
};

describe('useApiFinanceData', () => {
  it('loads the session and shows API data in the current screen shapes', async () => {
    const { result } = await open();
    expect(result.current.user).toMatchObject({ uid: 'u1', email: 'alvaro@example.com', displayName: 'Alvaro Prueba' });
    expect(result.current.huchas.map(h => [h.nombre, h.saldo_acumulado, h.tipo_aportacion])).toEqual([['Ahorro', 120, 'porcentaje'], ['Día a día', 500, 'resto']]);
    expect(result.current.movimientos[0]).toMatchObject({ id: 't1', tipo: 'gasto', importe: 45.99, categoria: 'alimentacion', hucha_id: 'w-main' });
    expect(result.current.chartMovements).toHaveLength(1);
    // All-time gross totals from the server, as stats/{uid} held them.
    await waitFor(() => expect(result.current.userStats).toEqual({ total_ingresos: 2500, total_gastos: 1234.56 }));
  });

  it('creates a movement in cents with the category id and lets the server split income', async () => {
    const { result } = await open();
    await act(() => result.current.handleCreateManualMovimiento({ tipo: 'gasto', concepto: 'Pan', importe: 1.2, fecha_operacion: '2026-11-20T09:00', categoria: 'alimentacion', hucha_id: 'w-main' }));
    expect(calls.find(c => c.method === 'POST' && c.url === '/api/v1/flowt/transactions')?.body).toEqual({
      kind: 'expense', concept: 'Pan', amount_minor: 120, occurred_at: new Date('2026-11-20T09:00').toISOString(), wallet_id: 'w-main', category_id: 'c-food',
    });
    await act(() => result.current.handleCreateManualMovimiento({ tipo: 'ingreso', concepto: 'Nómina', importe: 2000, fecha_operacion: '2026-11-28' }));
    const income = calls.filter(c => c.method === 'POST' && c.url === '/api/v1/flowt/transactions').at(-1)?.body as Record<string, unknown>;
    expect(income).toMatchObject({ kind: 'income', amount_minor: 200000 });
    expect(income).not.toHaveProperty('wallet_id');
  });

  it('voids instead of deleting', async () => {
    const { result } = await open();
    await act(() => result.current.handleDeleteMovimiento(result.current.movimientos[0]));
    expect(calls.some(c => c.method === 'POST' && c.url === '/api/v1/flowt/transactions/t1/void')).toBe(true);
    expect(calls.some(c => c.method === 'DELETE')).toBe(false);
  });

  it('closes a wallet on the server: debt to another wallet, or the same split Firestore made', async () => {
    const { result } = await open();
    const savings = result.current.huchas.find(h => h.nombre === 'Ahorro')!;
    await act(() => result.current.handleDeleteHucha(savings, 'debt', undefined, 'w-main'));
    await act(() => result.current.handleDeleteHucha(savings, 'manual', { 'w-main': 120 }));
    const closes = calls.filter(c => c.method === 'POST' && c.url.endsWith('/close'));
    expect(closes.map(c => c.body)).toEqual([
      { mode: 'debt', debt_assignee_wallet_id: 'w-main' },
      { mode: 'manual', allocations: [{ wallet_id: 'w-main', amount_minor: 12000 }] },
    ]);
    expect(closes[0].url).toBe(`/api/v1/flowt/wallets/${savings.id}/close`);
  });

  it('saves the user\'s name, category and wallet decisions so the automatic review respects them', async () => {
    const { result } = await open();
    const expense = result.current.movimientos[0];
    await act(() => result.current.handleUpdateMovimientoConcepto('t1', 'Pan del día'));
    await act(() => result.current.handleUpdateMovimientoCategoria('t1', 'alimentacion'));
    await act(() => result.current.handleChangeMovimientoHucha(expense, 'w-save'));
    expect(calls.filter(c => c.url === '/api/v1/flowt/transactions/t1/edit').map(c => c.body)).toEqual([
      { name: 'Pan del día' }, { category_id: 'c-food' }, { wallet_id: 'w-save' },
    ]);
  });

  it('saves dismissed duplicates and compensation proposals on the server', async () => {
    const { result } = await open();
    await act(() => result.current.dismissDuplicate('t1', 't9'));
    await act(() => result.current.handleDismissCompensation('t5', 't1'));
    expect(calls.filter(c => c.method === 'POST').map(c => c.url)).toEqual(expect.arrayContaining([
      '/api/v1/flowt/transactions/t1/duplicates/t9/dismiss',
      '/api/v1/flowt/transactions/t5/compensation-proposals/t1/dismiss',
    ]));
    await expect(result.current.dismissDuplicate('t1', 't1')).rejects.toThrow(/distintos/);
  });

  it('keeps an internal manual movement out of the statistics and reads pending emails with their body', async () => {
    const { result } = await open();
    await act(() => result.current.handleCreateManualMovimiento({ tipo: 'gasto', concepto: 'A mi otra cuenta', importe: 50, fecha_operacion: '2026-11-20', hucha_id: 'w-main', es_interno: true }));
    expect(calls.filter(c => c.method === 'POST' && c.url === '/api/v1/flowt/transactions').at(-1)?.body).toMatchObject({ is_internal: true });
    expect(calls.some(c => c.url.startsWith('/api/v1/flowt/mail/emails?') && c.url.includes('status=needs_review') && c.url.includes('include=body'))).toBe(true);
    expect(calls.some(c => /\/mail\/emails\/[^?]+$/.test(c.url))).toBe(false);
  });

  it('closes a zero- or negative-balance wallet with debt using the chosen assignee and surfaces 422 server errors', async () => {
    const debtWallets = [
      ...wallets,
      { ...wallets[1], id: 'w-debt-zero', name: 'Viaje', balance_minor: 0, debt: { lender_wallet_id: 'w-main', lender_wallet_name: 'Día a día', outstanding_minor: 10000 } },
      { ...wallets[1], id: 'w-debt-neg', name: 'Ocio', balance_minor: -2500, debt: { lender_wallet_id: 'w-main', lender_wallet_name: 'Día a día', outstanding_minor: 5000 } },
    ];
    let rejectNextClose = false;
    vi.stubGlobal('fetch', vi.fn(async (input: string, init: RequestInit = {}) => {
      const url = String(input);
      const path = url.split('?')[0];
      if (path === '/api/v1/flowt/wallets') {
        calls.push({ method: init.method ?? 'GET', url, body: undefined });
        return json({ data: debtWallets });
      }
      if (path.endsWith('/close') && rejectNextClose) {
        calls.push({ method: init.method ?? 'POST', url, body: init.body ? JSON.parse(String(init.body)) : undefined });
        return json({
          message: 'Datos no válidos.',
          errors: { debt_assignee_wallet_id: ['La prestamista no tiene saldo suficiente para asumir la pérdida.'] },
        }, 422);
      }
      return defaultFetch(input, init);
    }));

    const { result } = await open();
    const zeroWallet = result.current.huchas.find(h => h.id === 'w-debt-zero')!;
    const negWallet = result.current.huchas.find(h => h.id === 'w-debt-neg')!;

    await act(() => result.current.handleDeleteHucha(zeroWallet, 'debt', undefined, 'w-save'));
    expect(result.current.confirmModal).toBeNull();
    expect(calls.find(c => c.url === '/api/v1/flowt/wallets/w-debt-zero/close')?.body).toEqual({
      mode: 'debt',
      debt_assignee_wallet_id: 'w-save',
    });

    rejectNextClose = true;
    await act(async () => {
      await expect(result.current.handleDeleteHucha(negWallet, 'debt', undefined, 'w-main')).rejects.toThrow();
    });
    expect(calls.find(c => c.url === '/api/v1/flowt/wallets/w-debt-neg/close')?.body).toEqual({
      mode: 'debt',
      debt_assignee_wallet_id: 'w-main',
    });
    expect(result.current.toast?.message).toBe('La prestamista no tiene saldo suficiente para asumir la pérdida.');
  });

  it('propagates TicketAttachError with the created movement id when receipt PUT fails so retrying does not duplicate the expense', async () => {
    let receiptAttempts = 0;
    vi.stubGlobal('fetch', vi.fn(async (input: string, init: RequestInit = {}) => {
      const url = String(input);
      const method = init.method ?? 'GET';
      if (url === '/api/v1/flowt/transactions/t2/receipt' && method === 'PUT') {
        calls.push({ method, url, body: init.body ? JSON.parse(String(init.body)) : undefined });
        receiptAttempts += 1;
        if (receiptAttempts === 1) return json({ message: 'Error al guardar el ticket.' }, 500);
        return json({ data: { transaction_id: 't2' } });
      }
      return defaultFetch(input, init);
    }));

    const { result } = await open();
    const ticket = { comercio: 'Mercadona', lineas: [{ d: 'Leche', i: 23.45 }] };
    let caught: unknown;
    await act(async () => {
      try {
        await result.current.handleCreateManualMovimiento({
          tipo: 'gasto',
          concepto: 'Mercadona',
          importe: 23.45,
          fecha_operacion: '2026-11-20',
          hucha_id: 'w-main',
          ticket,
        });
      } catch (err) {
        caught = err;
      }
    });

    expect(caught).toBeInstanceOf(TicketAttachError);
    expect((caught as TicketAttachError).movementId).toBe('t2');
    expect(calls.filter(c => c.method === 'POST' && c.url === '/api/v1/flowt/transactions')).toHaveLength(1);
    expect(calls.filter(c => c.method === 'PUT' && c.url === '/api/v1/flowt/transactions/t2/receipt')).toHaveLength(1);

    await act(() => result.current.handleAttachTicket((caught as TicketAttachError).movementId, ticket));
    expect(calls.filter(c => c.method === 'POST' && c.url === '/api/v1/flowt/transactions')).toHaveLength(1);
    expect(calls.filter(c => c.method === 'PUT' && c.url === '/api/v1/flowt/transactions/t2/receipt')).toHaveLength(2);
  });

  it('drops stale responses when a newer request for the same resource resolves first', async () => {
    let walletRequests = 0;
    let firstSignal: AbortSignal | undefined;
    let resolveFirst!: (res: Response) => void;
    let resolveSecond!: (res: Response) => void;

    vi.stubGlobal('fetch', vi.fn(async (input: string, init: RequestInit = {}) => {
      const url = String(input);
      if (url.split('?')[0] === '/api/v1/flowt/wallets') {
        walletRequests += 1;
        if (walletRequests === 1) {
          firstSignal = init.signal ?? undefined;
          return new Promise<Response>(resolve => { resolveFirst = resolve; });
        }
        if (walletRequests === 2) {
          return new Promise<Response>(resolve => { resolveSecond = resolve; });
        }
      }
      return defaultFetch(input, init);
    }));

    const { result } = renderHook(() => useApiFinanceData(true));
    await waitFor(() => expect(walletRequests).toBe(1));

    act(() => {
      emitResourceChanged({ app: 'flowt', resource: 'wallets', action: 'updated', ids: ['w-main'] });
    });
    await waitFor(() => expect(walletRequests).toBe(2));
    expect(firstSignal?.aborted).toBe(true);

    const newerWallets = wallets.map(w => (w.id === 'w-main' ? { ...w, balance_minor: 99900 } : w));
    await act(async () => {
      resolveSecond(json({ data: newerWallets }));
    });
    await waitFor(() => expect(result.current.huchas.find(h => h.id === 'w-main')?.saldo_acumulado).toBe(999));

    await act(async () => {
      resolveFirst(json({ data: wallets }));
      await new Promise(resolve => setTimeout(resolve, 0));
    });
    expect(result.current.huchas.find(h => h.id === 'w-main')?.saldo_acumulado).toBe(999);
  });

  it('reloads older movements when transactions change after older history was loaded', async () => {
    const oldExpense = { ...expense, id: 't-old', concept: 'Cena antigua', occurred_at: '2024-01-15T12:00:00Z' };
    let olderFetchCount = 0;
    let voided = false;

    vi.stubGlobal('fetch', vi.fn(async (input: string, init: RequestInit = {}) => {
      const url = String(input);
      const method = init.method ?? 'GET';
      if (url.startsWith('/api/v1/flowt/transactions?') && url.includes('to=') && method === 'GET') {
        olderFetchCount += 1;
        calls.push({ method, url, body: undefined });
        return json({ data: voided ? [] : [oldExpense], meta: { current_page: 1, last_page: 1, per_page: 500, total: voided ? 0 : 1 } });
      }
      if (url === '/api/v1/flowt/transactions/t-old/void' && method === 'POST') {
        voided = true;
        return defaultFetch(input, init);
      }
      return defaultFetch(input, init);
    }));

    const { result } = await open();
    expect(olderFetchCount).toBe(0);

    await act(() => result.current.loadOlderMovements());
    await waitFor(() => expect(result.current.olderMovements.map(m => m.concepto)).toEqual(['Cena antigua']));
    expect(olderFetchCount).toBe(1);

    await act(() => result.current.handleDeleteMovimiento(result.current.olderMovements[0]));
    await waitFor(() => expect(olderFetchCount).toBe(2));
    await waitFor(() => expect(result.current.olderMovements).toEqual([]));
  });

  it('tracks per-resource error states instead of hiding load failures and recovers on retryResources', async () => {
    let failSummary = true;
    let failChart = true;

    vi.stubGlobal('fetch', vi.fn(async (input: string, init: RequestInit = {}) => {
      const url = String(input);
      const path = url.split('?')[0];
      if (path === '/api/v1/flowt/transactions/summary' && failSummary) return json({ message: 'Error interno' }, 500);
      if (path === '/api/v1/flowt/transactions' && url.includes('from=') && failChart) return json({ message: 'Error interno' }, 500);
      return defaultFetch(input, init);
    }));

    const { result } = renderHook(() => useApiFinanceData(true));
    await waitFor(() => expect(result.current.resourceStates?.wallets).toBe('ready'));
    await waitFor(() => expect(result.current.resourceStates?.summary).toBe('error'));
    await waitFor(() => expect(result.current.resourceStates?.chart).toBe('error'));
    expect(result.current.userStats).toBeNull();
    expect(result.current.chartMovementsLoading).toBe(false);

    failSummary = false;
    failChart = false;
    await act(() => result.current.retryResources?.());
    await waitFor(() => expect(result.current.resourceStates?.summary).toBe('ready'));
    await waitFor(() => expect(result.current.resourceStates?.chart).toBe('ready'));
    expect(result.current.userStats).toEqual({ total_ingresos: 2500, total_gastos: 1234.56 });
    expect(result.current.chartMovements).toHaveLength(1);
  });

  it('does not loop infinitely on persistent 500 for older movements and only retries on user action', async () => {
    let olderFetchCount = 0;
    let failOlder = true;

    vi.stubGlobal('fetch', vi.fn(async (input: string, init: RequestInit = {}) => {
      const url = String(input);
      if (url.startsWith('/api/v1/flowt/transactions?') && url.includes('to=')) {
        olderFetchCount += 1;
        if (failOlder) return json({ message: 'Fallo temporal' }, 500);
        return json({ data: [{ ...expense, id: 't-old', occurred_at: '2024-01-15T12:00:00Z' }], meta: { current_page: 1, last_page: 1, per_page: 500, total: 1 } });
      }
      return defaultFetch(input, init);
    }));

    const { result } = await open();
    const initialLoaderRef = result.current.loadOlderMovements;

    await act(() => result.current.loadOlderMovements());
    await waitFor(() => expect(result.current.olderMovementsError).toBe(true));
    expect(olderFetchCount).toBe(1);
    // Reference stays stable across idle -> loading -> error so effects depending on it never loop.
    expect(result.current.loadOlderMovements).toBe(initialLoaderRef);

    // Realtime/focus notices must not auto-retry older movements while in error state.
    act(() => { emitResourceChanged(ALL_FLOWT); });
    await new Promise(resolve => setTimeout(resolve, 220));
    expect(olderFetchCount).toBe(1);

    // Explicit user retry recovers once the server responds.
    failOlder = false;
    await act(() => result.current.loadOlderMovements());
    await waitFor(() => expect(result.current.olderMovementsLoaded).toBe(true));
    expect(result.current.olderMovementsError).toBe(false);
    expect(olderFetchCount).toBe(2);
  });
});
