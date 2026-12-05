/**
 * `useFinanceData` over aether-backend's REST API.
 *
 * Returns exactly what the Firestore implementation returns, with the API resources
 * mapped to the current screen types (see api/mappers.ts), so screens move without
 * being rewritten. Balances, payroll splits, debts and subscription wallets are
 * computed by the server: this hook never writes a balance.
 *
 * Data is fetched on sign-in and refetched on websocket notices, on window focus and
 * after every write (api/realtime.ts).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import type { Hucha, LoadableResource, Movimiento, ResourceLoadStates, ResourceStatus, Suscripcion, PendingEmail, CorreoHistorico, RentaTipo } from '../types';
import { usePrivacy } from '../context/PrivacyContext';
import { usePreferences } from '../context/PreferencesContext';
import { api, ApiError, getAllPages, type Paginated } from '../api/client';
import { useApiSession, startApiSession } from '../api/session';
import { affects, connectRealtime, onResourceChanged } from '../api/realtime';
import type { ApiBank, ApiBankEmail, ApiCategory, ApiSubscription, ApiTransaction, ApiWallet } from '../api/types';
import { fromMinor, toMinor } from '../api/money';
import {
  apiTransactionId, categoryIdForKey, mappingContext, rentaToApi, sortByDateDesc, subscriptionInput, toApiDateTime,
  toCorreoHistorico, toHucha, toMovimientos, toPendingEmail, toSuscripcion, walletInput,
} from '../api/mappers';
import { explicitIncomeSplit, splitIncome } from '../utils/incomeSplit';
import { sanitizeConcepto } from '../utils/sanitize';
import { isRentaTipo } from '../utils/renta';
import { getNextSubscriptionChargeDate, toLocalDateKey } from '../utils/subscriptions';
import { TicketAttachError } from '../utils/ticketError';
import { useFeedback } from './finance/useFeedback';
import { useFinanceStats } from './finance/useFinanceStats';
import { useMovementWindow } from './finance/useMovementWindow';
import type { useFirestoreFinanceData } from './useFinanceData';

type FinanceData = ReturnType<typeof useFirestoreFinanceData>;
type ConvertRow = { huchaId: string; tipoAportacion: 'flat' | 'porcentaje' | 'resto'; value: number };
type Resource = LoadableResource | 'banks';
type RequestKey = 'wallets' | 'categories' | 'recent' | 'summary' | 'chart' | 'subscriptions' | 'mailPending' | 'mailHistory' | 'older';

const F = '/api/v1/flowt';
const ALL: Resource[] = ['wallets', 'categories', 'recent', 'summary', 'chart', 'subscriptions', 'mail', 'banks'];

const INITIAL_RESOURCE_STATES: ResourceLoadStates = {
  wallets: 'loading',
  categories: 'loading',
  recent: 'loading',
  summary: 'loading',
  chart: 'loading',
  subscriptions: 'loading',
  mail: 'loading',
};

const dayKey = (date: Date) => toLocalDateKey(date);

const isAbortError = (error: unknown) => error instanceof Error && error.name === 'AbortError';

const combineMailStatus = (pending: ResourceStatus, history: ResourceStatus): ResourceStatus =>
  pending === 'error' || history === 'error'
    ? 'error'
    : pending === 'loading' || history === 'loading'
      ? 'loading'
      : 'ready';

const errorMessage = (error: unknown, fallback: string) =>
  error instanceof ApiError ? error.userMessage : error instanceof Error && error.message ? error.message : fallback;

/** Firebase-shaped user, so the header, profile panel and per-user keys keep working. */
const asUser = (user: { id: string; email: string; name: string }): User => ({
  uid: user.id, email: user.email, displayName: user.name, photoURL: null,
} as unknown as User);

export const useApiFinanceData = (enabled = true): FinanceData => {
  const { inicioPeriodo } = usePreferences();
  const { isLocked } = usePrivacy();
  const session = useApiSession();
  const signedIn = enabled && session.status === 'signed-in' && session.user !== null;
  const sessionUser = session.user;
  const user = useMemo(() => (signedIn && sessionUser ? asUser(sessionUser) : null), [signedIn, sessionUser]);
  const active = signedIn && !isLocked;

  const [wallets, setWallets] = useState<ApiWallet[]>([]);
  const [categories, setCategories] = useState<ApiCategory[]>([]);
  const [recent, setRecent] = useState<ApiTransaction[]>([]);
  const [chart, setChart] = useState<ApiTransaction[]>([]);
  const [older, setOlder] = useState<{ status: 'idle' | 'loading' | 'loaded' | 'error'; items: ApiTransaction[] }>({ status: 'idle', items: [] });
  const [subscriptions, setSubscriptions] = useState<ApiSubscription[]>([]);
  const [pending, setPending] = useState<ApiBankEmail[]>([]);
  const [history, setHistory] = useState<ApiBankEmail[]>([]);
  // All-time gross totals (what stats/{uid} held in Firestore), from GET /transactions/summary without dates.
  const [totals, setTotals] = useState<{ income_minor: number; expense_minor: number } | null>(null);
  const [resourceStates, setResourceStates] = useState<ResourceLoadStates>(INITIAL_RESOURCE_STATES);
  const chartMovementsLoading = resourceStates.chart === 'loading';
  const huchasLoading = resourceStates.wallets === 'loading';

  const windowStart = useMovementWindow(inicioPeriodo);
  const { toast, setToast, confirmModal, setConfirmModal, showToast } = useFeedback();

  useEffect(() => { if (enabled) startApiSession(); }, [enabled]);

  // Each load carries the session generation and a per-resource sequence; stale or aborted answers are dropped.
  const generation = useRef(0);
  const requestSeq = useRef<Partial<Record<RequestKey, number>>>({});
  const controllers = useRef<Partial<Record<RequestKey, AbortController>>>({});
  const olderStatusRef = useRef<'idle' | 'loading' | 'loaded' | 'error'>('idle');
  const mailPartStatus = useRef<{ pending: ResourceStatus; history: ResourceStatus }>({ pending: 'loading', history: 'loading' });
  const banksCache = useRef<ApiBank[] | null>(null);

  const abortAllRequests = useCallback(() => {
    for (const controller of Object.values(controllers.current)) controller?.abort();
    controllers.current = {};
  }, []);

  const beginRequest = useCallback((key: RequestKey) => {
    controllers.current[key]?.abort();
    const controller = new AbortController();
    controllers.current[key] = controller;
    const gen = generation.current;
    const seq = (requestSeq.current[key] ?? 0) + 1;
    requestSeq.current[key] = seq;
    const isLatest = () => gen === generation.current && requestSeq.current[key] === seq;
    const finish = () => {
      if (controllers.current[key] === controller) delete controllers.current[key];
    };
    return { signal: controller.signal, isLatest, finish };
  }, []);

  const setStatus = useCallback((resource: LoadableResource, status: ResourceStatus) => {
    setResourceStates(prev => (prev[resource] === status ? prev : { ...prev, [resource]: status }));
  }, []);

  const load = useCallback(async (resources: Resource[], options: { markLoading?: boolean } = {}) => {
    const tasks: Promise<unknown>[] = [];
    const markLoading = Boolean(options.markLoading);
    const run = <T,>(
      key: RequestKey,
      resource: LoadableResource | null,
      fetcher: (signal: AbortSignal) => Promise<T>,
      apply: (value: T) => void,
      onError?: () => void,
    ) => {
      const { signal, isLatest, finish } = beginRequest(key);
      if (markLoading && resource) setStatus(resource, 'loading');
      tasks.push(
        fetcher(signal)
          .then(value => {
            if (!isLatest()) return;
            apply(value);
            if (resource) setStatus(resource, 'ready');
          })
          .catch(error => {
            if (!isLatest() || isAbortError(error)) return;
            console.error('Flowt API:', error);
            onError?.();
            if (resource) setStatus(resource, 'error');
          })
          .finally(finish),
      );
    };

    if (resources.includes('wallets')) {
      run('wallets', 'wallets', signal => api.get<{ data: ApiWallet[] }>(`${F}/wallets`, undefined, signal), r => setWallets(r.data));
    }
    if (resources.includes('categories')) {
      run('categories', 'categories', signal => api.get<{ data: ApiCategory[] }>(`${F}/categories`, undefined, signal), r => setCategories(r.data));
    }
    if (resources.includes('recent')) {
      run('recent', 'recent', signal => api.get<Paginated<ApiTransaction>>(`${F}/transactions`, { per_page: 10 }, signal), r => setRecent(r.data));
    }
    if (resources.includes('summary')) {
      run(
        'summary',
        'summary',
        signal => api.get<{ data: { totals: { currency: string; income_minor: number; expense_minor: number }[] } }>(`${F}/transactions/summary`, undefined, signal),
        r => {
          const eur = r.data.totals.find(t => t.currency === 'EUR') ?? r.data.totals[0];
          setTotals({ income_minor: eur?.income_minor ?? 0, expense_minor: eur?.expense_minor ?? 0 });
        },
      );
    }
    if (resources.includes('chart')) {
      run('chart', 'chart', signal => getAllPages<ApiTransaction>(`${F}/transactions`, { from: dayKey(windowStart), per_page: 500 }, 50, signal), setChart);
    }
    if (resources.includes('banks')) banksCache.current = null;
    if (resources.includes('subscriptions')) {
      run('subscriptions', 'subscriptions', signal => api.get<{ data: ApiSubscription[] }>(`${F}/subscriptions`, undefined, signal), r => setSubscriptions(r.data));
    }
    if (resources.includes('mail')) {
      if (markLoading) {
        mailPartStatus.current = { pending: 'loading', history: 'loading' };
        setStatus('mail', 'loading');
      }
      // The list has no body: the review screen needs it, and there are only a few emails to review.
      run(
        'mailPending',
        null,
        signal => api.get<Paginated<ApiBankEmail>>(`${F}/mail/emails`, { status: 'needs_review', per_page: 50, include: 'body' }, signal).then(r => r.data),
        data => {
          setPending(data);
          mailPartStatus.current.pending = 'ready';
          setStatus('mail', combineMailStatus(mailPartStatus.current.pending, mailPartStatus.current.history));
        },
        () => {
          mailPartStatus.current.pending = 'error';
          setStatus('mail', combineMailStatus(mailPartStatus.current.pending, mailPartStatus.current.history));
        },
      );
      run(
        'mailHistory',
        null,
        signal => api.get<Paginated<ApiBankEmail>>(`${F}/mail/emails`, { status: 'processed', per_page: 50 }, signal).then(r => r.data),
        data => {
          setHistory(data);
          mailPartStatus.current.history = 'ready';
          setStatus('mail', combineMailStatus(mailPartStatus.current.pending, mailPartStatus.current.history));
        },
        () => {
          mailPartStatus.current.history = 'error';
          setStatus('mail', combineMailStatus(mailPartStatus.current.pending, mailPartStatus.current.history));
        },
      );
    }
    await Promise.all(tasks);
  }, [windowStart, beginRequest, setStatus]);

  const fetchOlder = useCallback(async (options: { background?: boolean } = {}) => {
    if (!active) return;
    const { signal, isLatest, finish } = beginRequest('older');
    if (!options.background) {
      olderStatusRef.current = 'loading';
      setOlder(state => ({ ...state, status: 'loading' }));
    }
    try {
      const to = new Date(windowStart.getTime() - 86_400_000);
      const items = await getAllPages<ApiTransaction>(`${F}/transactions`, { to: dayKey(to), per_page: 500 }, 200, signal);
      if (!isLatest()) return;
      olderStatusRef.current = 'loaded';
      setOlder({ status: 'loaded', items });
    } catch (error) {
      if (!isLatest() || isAbortError(error)) return;
      console.error('Flowt API (movimientos antiguos):', error);
      olderStatusRef.current = 'error';
      setOlder(state => ({ ...state, status: 'error' }));
      showToast('No se pudieron cargar los movimientos antiguos.');
    } finally {
      finish();
    }
  }, [active, windowStart, showToast, beginRequest]);

  const retryResources = useCallback(async (resources?: LoadableResource[]) => {
    if (!active) return;
    const errored = (Object.entries(resourceStates) as [LoadableResource, ResourceStatus][])
      .filter(([, status]) => status === 'error')
      .map(([key]) => key);
    const targets: Resource[] = resources?.length ? resources : (errored.length ? errored : ALL);
    await load(targets, { markLoading: true });
  }, [active, resourceStates, load]);

  useEffect(() => {
    generation.current += 1;
    abortAllRequests();
    olderStatusRef.current = 'idle';
    mailPartStatus.current = { pending: 'loading', history: 'loading' };
    /* eslint-disable react-hooks/set-state-in-effect -- the API is the external source being synchronised. */
    setResourceStates(INITIAL_RESOURCE_STATES);
    setOlder({ status: 'idle', items: [] });
    if (!active) {
      // Locked or signed out: nothing financial stays in memory.
      setWallets([]); setCategories([]); setRecent([]); setChart([]); setSubscriptions([]); setPending([]); setHistory([]); setTotals(null);
      return;
    }
    /* eslint-enable react-hooks/set-state-in-effect */
    void load(ALL);
    return () => {
      generation.current += 1;
      abortAllRequests();
    };
  }, [active, load, abortAllRequests]);

  // Websocket notices, focus and our own writes: refetch only what changed.
  useEffect(() => {
    if (!active || !sessionUser) return;
    let queued = new Set<Resource>();
    let refreshOlder = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const off = onResourceChanged(event => {
      if (affects(event, 'wallets')) queued.add('wallets');
      if (affects(event, 'categories')) queued.add('categories');
      if (affects(event, 'transactions')) {
        queued.add('recent');
        queued.add('summary');
        queued.add('chart');
        if (olderStatusRef.current === 'loaded' || olderStatusRef.current === 'loading') refreshOlder = true;
      }
      if (affects(event, 'subscriptions')) queued.add('subscriptions');
      if (affects(event, 'bank_emails')) queued.add('mail');
      if (affects(event, 'banks')) queued.add('banks');
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        const next = [...queued];
        const shouldRefreshOlder = refreshOlder;
        queued = new Set();
        refreshOlder = false;
        if (next.length) void load(next);
        if (shouldRefreshOlder && (olderStatusRef.current === 'loaded' || olderStatusRef.current === 'loading')) {
          void fetchOlder({ background: olderStatusRef.current === 'loaded' });
        }
      }, 150);
    });
    let close: (() => void) | null = null;
    let cancelled = false;
    void connectRealtime(sessionUser.id).then(c => { if (cancelled) c(); else close = c; });
    return () => { cancelled = true; off(); close?.(); if (timer) clearTimeout(timer); };
  }, [active, sessionUser, load, fetchOlder]);

  const ctx = useMemo(() => mappingContext(wallets, categories), [wallets, categories]);
  const huchas: Hucha[] = useMemo(() => wallets.map(toHucha).sort((a, b) => a.orden - b.orden), [wallets]);
  const movimientos = useMemo(() => sortByDateDesc(recent.flatMap(tx => toMovimientos(tx, ctx))).slice(0, 10), [recent, ctx]);
  const chartMovements = useMemo(() => sortByDateDesc(chart.flatMap(tx => toMovimientos(tx, ctx))), [chart, ctx]);
  const olderMovements = useMemo(() => {
    const inWindow = new Set(chart.map(tx => tx.id));
    return sortByDateDesc(older.items.filter(tx => !inWindow.has(tx.id)).flatMap(tx => toMovimientos(tx, ctx)));
  }, [older.items, chart, ctx]);
  const suscripciones: Suscripcion[] = useMemo(() => subscriptions.map(toSuscripcion), [subscriptions]);
  const pendingEmails: PendingEmail[] = useMemo(() => pending.map(toPendingEmail), [pending]);
  const historicoCorreos: CorreoHistorico[] = useMemo(() => history.map(toCorreoHistorico), [history]);

  // Same figures as stats/{uid}: gross all-time income and expenses, without transfers, adjustments or internal movements.
  const userStats = useMemo(() => {
    if (!active || !totals) return null;
    return { total_ingresos: fromMinor(totals.income_minor), total_gastos: fromMinor(totals.expense_minor) };
  }, [active, totals]);

  const loadOlderMovements = useCallback(async () => {
    if (!active || olderStatusRef.current === 'loading' || olderStatusRef.current === 'loaded') return;
    await fetchOlder();
  }, [active, fetchOlder]);

  // ---------------------------------------------------------------------------
  // Helpers shared by the actions
  // ---------------------------------------------------------------------------
  const requireActive = () => {
    if (!user) throw new Error('Inicia sesión para guardar.');
    if (isLocked) throw new Error('Desbloquea Flowt para guardar.');
  };
  const walletById = (id: string | undefined | null) => wallets.find(w => w.id === id);
  const transactionOf = (movementId: string) => {
    const id = apiTransactionId(movementId);
    return [...recent, ...chart, ...older.items].find(tx => tx.id === id);
  };
  const loadBanks = async (): Promise<ApiBank[]> => {
    banksCache.current = (await api.get<{ data: ApiBank[] }>(`${F}/banks`)).data;
    return banksCache.current;
  };
  const bankIdForName = async (name: string | undefined): Promise<string | null | undefined> => {
    if (name === undefined) return undefined;
    const clean = name.trim().toLowerCase();
    if (!clean) return null;
    const banks = banksCache.current ?? await loadBanks();
    const found = banks.find(b => b.name.trim().toLowerCase() === clean) ?? (await loadBanks()).find(b => b.name.trim().toLowerCase() === clean);
    if (!found) throw new Error(`Añade primero el banco «${name}» en Ajustes → Bancos.`);
    return found.id;
  };
  const activeCashWallet = async (): Promise<ApiWallet> => {
    const existing = wallets.find(w => w.wallet_type === 'cash' && w.is_active);
    if (existing) return existing;
    const { data } = await api.post<{ data: ApiWallet }>(`${F}/wallets`, { name: 'Efectivo', wallet_type: 'cash', allocation_type: 'none' });
    return data;
  };
  /** The whole transaction as `POST /transactions/{id}/correct` wants it, with some fields replaced. */
  const correctionBody = (tx: ApiTransaction, changes: Record<string, unknown>) => ({
    concept: tx.concept,
    kind: tx.kind,
    amount_minor: tx.amount_minor,
    occurred_at: tx.occurred_at,
    ...(tx.kind !== 'transfer' ? { category_id: tx.category?.id ?? null } : {}),
    financial_account_id: tx.financial_account?.id ?? null,
    subscription_id: tx.subscription?.id ?? null,
    notes: tx.notes,
    ...changes,
  });
  const transfer = (fromId: string, toId: string, amountMinor: number, concept: string) => api.post(`${F}/transactions`, {
    kind: 'transfer', concept, amount_minor: amountMinor, from_wallet_id: fromId, to_wallet_id: toId, occurred_at: new Date().toISOString(),
  });

  // ---------------------------------------------------------------------------
  // Wallets
  // ---------------------------------------------------------------------------
  const handleCreateOrUpdateHucha = async (newHucha: Omit<Hucha, 'id' | 'saldo_acumulado' | 'orden'>, editingId: string | null) => {
    try {
      requireActive();
      const current = editingId ? walletById(editingId) : undefined;
      const body = walletInput(newHucha, current);
      // The server hands over «principal» and «resto» in the same operation, as Firestore did in one transaction.
      if (editingId) await api.patch(`${F}/wallets/${editingId}`, body);
      else await api.post(`${F}/wallets`, body);
      showToast(editingId ? 'Cartera actualizada' : 'Cartera creada', 'success');
    } catch (error) {
      console.error('Error al guardar la cartera:', error);
      showToast(errorMessage(error, 'Error al guardar la cartera.'));
    }
  };

  /** Closes a wallet on the server: archived when it has history, deleted otherwise. */
  const closeWallet = (id: string, body: { mode: 'auto' | 'manual' | 'debt'; allocations?: { wallet_id: string; amount_minor: number }[]; debt_assignee_wallet_id?: string }) =>
    api.post(`${F}/wallets/${id}/close`, body);

  const handleDeleteHucha = async (hucha: Hucha, deleteMode?: 'auto' | 'manual' | 'debt', manualDistributions?: Record<string, number>, debtAssignedTo?: string) => {
    if (hucha.es_suscripciones) { showToast('Esta cartera es gestionada automáticamente por tus suscripciones.'); return; }
    if (huchas.filter(h => h.activa !== false).length <= 1) { showToast('No puedes eliminar tu única cartera. Crea otra primero.'); return; }

    if (deleteMode === 'debt') {
      try {
        requireActive();
        if (!debtAssignedTo) throw new Error('Elige la cartera que se queda con la deuda.');
        await closeWallet(hucha.id, { mode: 'debt', debt_assignee_wallet_id: debtAssignedTo });
        showToast('Cartera eliminada y deuda transferida', 'success');
        return;
      } catch (error) {
        console.error('Error al eliminar la cartera:', error);
        showToast(errorMessage(error, 'Error al eliminar la cartera.'));
        throw error;
      }
    }

    if (hucha.saldo_acumulado <= 0) {
      setConfirmModal({
        title: 'Eliminar Cartera',
        message: `¿Estás seguro de que quieres eliminar la cartera "${hucha.nombre}"?`,
        onConfirm: async () => {
          try {
            requireActive();
            await closeWallet(hucha.id, { mode: 'auto' });
            showToast('Cartera eliminada', 'success');
          } catch (error) {
            showToast(errorMessage(error, 'Error al eliminar la cartera.'));
          }
          setConfirmModal(null);
        },
      });
      return;
    }
    if (!deleteMode) return;
    try {
      requireActive();
      // The split is computed here, exactly as Firestore did, and sent as the allocation.
      const remaining = huchas.filter(h => h.id !== hucha.id && h.activa !== false);
      const shares = deleteMode === 'auto' ? splitIncome(hucha.saldo_acumulado, remaining, { plain: true }).saldos : manualDistributions ?? {};
      const allocations = Object.entries(shares).map(([wallet_id, euros]) => ({ wallet_id, amount_minor: toMinor(euros) })).filter(a => a.amount_minor > 0);
      await closeWallet(hucha.id, { mode: 'manual', allocations });
      showToast('Cartera eliminada y fondos repartidos', 'success');
    } catch (error) {
      console.error('Error al eliminar la cartera:', error);
      showToast(errorMessage(error, 'Error al eliminar la cartera.'));
      throw error;
    }
  };

  const handleRestoreHucha = async (huchaId: string) => {
    try {
      requireActive();
      await api.patch(`${F}/wallets/${huchaId}`, { is_active: true });
      showToast('Cartera restaurada', 'success');
    } catch (error) {
      showToast(errorMessage(error, 'Error al restaurar la cartera.'));
    }
  };

  const handleTransfer = async (fromHuchaId: string, toHuchaId: string, amount: number) => {
    if (fromHuchaId === toHuchaId) { showToast('Debes seleccionar carteras distintas.'); return; }
    try {
      requireActive();
      const from = walletById(fromHuchaId), to = walletById(toHuchaId);
      await transfer(fromHuchaId, toHuchaId, toMinor(amount), `Traspaso: ${from?.name ?? 'cartera'} → ${to?.name ?? 'cartera'}`);
      showToast('Traspaso realizado', 'success');
    } catch (error) {
      showToast(errorMessage(error, 'Error al realizar el traspaso.'));
    }
  };

  const handlePrestamo = async (fromId: string, toId: string, amount: number, meses: number) => {
    try {
      requireActive();
      await api.post(`${F}/wallets/${toId}/loan`, { lender_wallet_id: fromId, amount_minor: toMinor(amount), months: meses });
      showToast('Préstamo registrado', 'success');
    } catch (error) {
      showToast(errorMessage(error, 'Error al registrar el préstamo.'));
      throw error;
    }
  };

  const handleSubsanarHucha = async (hucha: Hucha) => {
    try {
      requireActive();
      await api.post(`${F}/wallets/${hucha.id}/top-up`);
      showToast(`${hucha.nombre} subsanada`, 'success');
    } catch (error) {
      showToast(errorMessage(error, 'No se pudo subsanar la cartera.'));
    }
  };

  const handleRevertirDeuda = async (hucha: Hucha) => {
    try {
      requireActive();
      await api.post(`${F}/wallets/${hucha.id}/debt/settle`);
      showToast('Deuda saldada', 'success');
    } catch (error) {
      showToast(errorMessage(error, 'No se pudo saldar la deuda.'));
    }
  };

  // ---------------------------------------------------------------------------
  // Movements
  // ---------------------------------------------------------------------------
  /**
   * A user decision on an income or expense goes through POST /transactions/{id}/edit, like the review
   * service's edit in Firestore mode: the automatic review will not overwrite it, and a new expense
   * category moves the expense to that category's wallet. Transfer legs are plain PATCHes.
   */
  const userEdit = async (movId: string, edit: { name?: string; category_id?: string; wallet_id?: string }, patch: Record<string, unknown>) => {
    const tx = transactionOf(movId);
    if (tx && (tx.kind === 'income' || tx.kind === 'expense')) await api.post(`${F}/transactions/${tx.id}/edit`, edit);
    else await api.patch(`${F}/transactions/${apiTransactionId(movId)}`, patch);
  };

  const handleUpdateMovimientoConcepto = async (movId: string, newConcepto: string) => {
    const concept = sanitizeConcepto(newConcepto, 200);
    if (!concept) return;
    try {
      requireActive();
      await userEdit(movId, { name: concept }, { concept });
      showToast('Concepto actualizado', 'success');
    } catch (error) {
      showToast(errorMessage(error, 'Error al actualizar el nombre'));
    }
  };

  const handleConvertMovimiento = async (mov: Movimiento, rows?: ConvertRow[], targetHuchaId?: string) => {
    if (mov.tipo === 'ingreso' && !targetHuchaId) return;
    try {
      requireActive();
      const tx = transactionOf(mov.id);
      if (!tx || (tx.kind !== 'income' && tx.kind !== 'expense')) throw new Error('Movimiento no válido para convertir');
      let changes: Record<string, unknown>;
      if (tx.kind === 'expense') {
        // Explicit rows go as entries; without rows the server splits the income with the payroll rules.
        const split = rows?.length ? explicitIncomeSplit(mov.importe, huchas, rows).saldos : null;
        const entries = split ? Object.entries(split).map(([wallet_id, euros]) => ({ wallet_id, amount_minor: toMinor(euros) })).filter(e => e.amount_minor > 0) : null;
        changes = { kind: 'income', category_id: null, ...(entries?.length ? { entries } : {}) };
      } else {
        changes = { kind: 'expense', category_id: null, wallet_id: targetHuchaId };
      }
      await api.post(`${F}/transactions/${tx.id}/correct`, correctionBody(tx, changes));
      showToast(mov.tipo === 'gasto' ? 'Movimiento convertido a ingreso' : 'Movimiento convertido a gasto', 'success');
    } catch (error) {
      console.error('Error convirtiendo movimiento:', error);
      showToast(errorMessage(error, 'Error al convertir el movimiento'));
    }
  };

  const handleUpdateMovimientoCategoria = async (movId: string, categoria: string) => {
    try {
      requireActive();
      const categoryId = categoryIdForKey(categoria, categories);
      if (!categoryId) throw new Error('Categoría no válida');
      await userEdit(movId, { category_id: categoryId }, { category_id: categoryId });
      showToast('Categoría confirmada', 'success');
    } catch (error) {
      showToast('No se ha podido guardar la categoría', 'error');
      throw error;
    }
  };

  const handleUpdateMovimientoRenta = async (movId: string, renta: RentaTipo | 'no' | null) => {
    try {
      if (renta !== null && renta !== 'no' && !isRentaTipo(renta)) throw new Error('Tipo de Renta no válido');
      requireActive();
      await api.patch(`${F}/transactions/${apiTransactionId(movId)}`, { tax_kind: rentaToApi(renta) });
      showToast(renta === 'no' ? 'Quitado de la Renta' : renta === null ? 'Marca de la Renta quitada' : 'Marcado para la Renta', 'success');
    } catch (error) {
      showToast('No se ha podido guardar la marca de la Renta', 'error');
      throw error;
    }
  };

  const dismissDuplicate = async (aId: string, bId: string) => {
    if (aId === bId) throw new Error('Selecciona dos movimientos distintos');
    requireActive();
    // Symmetric on the server: both movements stop warning about each other.
    await api.post(`${F}/transactions/${apiTransactionId(aId)}/duplicates/${apiTransactionId(bId)}/dismiss`);
  };

  const handleDismissCompensation = async (ingresoId: string, gastoId: string) => {
    requireActive();
    try {
      await api.post(`${F}/transactions/${apiTransactionId(ingresoId)}/compensation-proposals/${apiTransactionId(gastoId)}/dismiss`);
    } catch (error) {
      throw new Error(errorMessage(error, 'No se ha podido descartar la propuesta.'));
    }
  };

  const handleLinkMovimiento = async (baseMov: Movimiento, allocations: { mov: Movimiento; importe: number }[]) => {
    try {
      requireActive();
      await api.post(`${F}/transactions/${apiTransactionId(baseMov.id)}/compensations`, {
        allocations: allocations.map(a => ({ transaction_id: apiTransactionId(a.mov.id), amount_minor: toMinor(a.importe) })),
      });
      showToast('Compensación registrada correctamente', 'success');
    } catch (error) {
      showToast(errorMessage(error, 'Error al vincular'), 'error');
      throw error;
    }
  };

  const handleUnlinkMovimiento = async (base: Movimiento, target?: Movimiento) => {
    try {
      requireActive();
      const baseId = apiTransactionId(base.id);
      const others = target ? [apiTransactionId(target.id)] : (transactionOf(base.id)?.compensations ?? []).map(c => c.transaction_id);
      for (const other of others) await api.delete(`${F}/transactions/${baseId}/compensations/${other}`);
      showToast('Compensación deshecha', 'success');
    } catch (error) {
      showToast(errorMessage(error, 'Error al desvincular'), 'error');
    }
  };

  const handleChangeMovimientoHucha = async (mov: Movimiento, newHuchaId: string) => {
    if (!newHuchaId || mov.hucha_id === newHuchaId) return;
    try {
      requireActive();
      const tx = transactionOf(mov.id);
      if (!tx || (tx.kind !== 'income' && tx.kind !== 'expense')) throw new Error('Este movimiento no admite cambiar de cartera.');
      if (tx.kind === 'expense') {
        // The server moves the money back with the capped credit and the remainder overflow, as Firestore did.
        await api.post(`${F}/transactions/${tx.id}/edit`, { wallet_id: newHuchaId });
        showToast('Gasto reasignado', 'success');
        return;
      }
      await api.post(`${F}/transactions/${tx.id}/correct`, correctionBody(tx, { wallet_id: newHuchaId }));
      showToast('Cartera del movimiento actualizada', 'success');
    } catch (error) {
      showToast(errorMessage(error, 'Error al cambiar la cartera del movimiento.'));
    }
  };

  // ---------------------------------------------------------------------------
  // Subscriptions (the server keeps the subscriptions wallet in sync)
  // ---------------------------------------------------------------------------
  const handleCreateOrUpdateSuscripcion = async (newSub: Omit<Suscripcion, 'id' | 'created_at'>, editingSubId: string | null) => {
    try {
      requireActive();
      const body = subscriptionInput(newSub);
      if (editingSubId) await api.patch(`${F}/subscriptions/${editingSubId}`, body);
      else await api.post(`${F}/subscriptions`, body);
      showToast(editingSubId ? 'Suscripción actualizada' : 'Suscripción añadida', 'success');
    } catch (error) {
      showToast(errorMessage(error, 'Error al guardar la suscripción'));
    }
  };

  const handleDeleteSuscripcion = async (s: Suscripcion) => {
    setConfirmModal({
      title: 'Eliminar Suscripción',
      message: `¿Eliminar "${s.nombre}"? Esta acción no se puede deshacer.`,
      onConfirm: async () => {
        try {
          requireActive();
          await api.delete(`${F}/subscriptions/${s.id}`);
          showToast('Suscripción eliminada', 'success');
        } catch (error) {
          showToast(errorMessage(error, 'Error al eliminar la suscripción'));
        }
        setConfirmModal(null);
      },
    });
  };

  const handleToggleSuscripcion = async (s: Suscripcion) => {
    try {
      requireActive();
      await api.patch(`${F}/subscriptions/${s.id}`, { is_active: !s.activa });
    } catch (error) {
      showToast(errorMessage(error, 'Error al actualizar la suscripción'));
    }
  };

  const handleCancelSuscripcion = (s: Suscripcion) => {
    const nextDate = getNextSubscriptionChargeDate(s, new Date(), false);
    const cancelAt = toLocalDateKey(nextDate);
    const label = nextDate.toLocaleDateString('es-ES', { day: 'numeric', month: 'long' });
    setConfirmModal({
      title: 'Cancelar Suscripción',
      confirmLabel: 'Cancelar',
      message: `"${s.nombre}" se eliminará automáticamente el ${label} (próximo cobro). Hasta entonces sigue activa.`,
      onConfirm: async () => {
        try {
          requireActive();
          await api.patch(`${F}/subscriptions/${s.id}`, { cancel_effective_date: cancelAt });
          showToast(`${s.nombre} se cancelará el ${label}`, 'success');
        } catch (error) {
          showToast(errorMessage(error, 'Error al cancelar la suscripción'));
        }
        setConfirmModal(null);
      },
    });
  };

  const handleUndoCancelSuscripcion = async (s: Suscripcion) => {
    try {
      requireActive();
      await api.patch(`${F}/subscriptions/${s.id}`, { cancel_effective_date: null });
      showToast(`${s.nombre} reactivada`, 'success');
    } catch (error) {
      showToast(errorMessage(error, 'Error al reactivar la suscripción'));
    }
  };

  // ---------------------------------------------------------------------------
  // Bank emails
  // ---------------------------------------------------------------------------
  const handleApprovePendingEmail = async (
    emailId: string,
    movData: { tipo: 'ingreso' | 'gasto'; concepto: string; importe: number; fecha_operacion: string; hucha_id?: string },
  ) => {
    try {
      requireActive();
      await api.post(`${F}/mail/emails/${emailId}/approve`, {
        movements: [{
          kind: movData.tipo === 'ingreso' ? 'income' : 'expense',
          concept: sanitizeConcepto(movData.concepto, 100) || 'Movimiento',
          amount_minor: toMinor(Number(movData.importe)),
          currency: 'EUR',
          occurred_at: toApiDateTime(movData.fecha_operacion),
          ...(movData.hucha_id ? { wallet_id: movData.hucha_id } : {}),
        }],
      });
      showToast('Movimiento aprobado', 'success');
    } catch (error) {
      showToast(errorMessage(error, 'Error al aprobar el correo.'));
    }
  };

  const handleDiscardPendingEmail = async (emailId: string) => {
    try {
      requireActive();
      await api.post(`${F}/mail/emails/${emailId}/discard`);
      showToast('Correo descartado', 'success');
    } catch (error) {
      if (error instanceof ApiError && (error.status === 409 || error.status === 422)) showToast('Este correo ya fue procesado o descartado en otra sesión.');
      else showToast('Error al descartar el correo.');
    }
  };

  // ---------------------------------------------------------------------------
  // Banks on movements
  // ---------------------------------------------------------------------------
  const withoutBank = useCallback(async (): Promise<ApiTransaction[]> => {
    const items = await getAllPages<ApiTransaction>(`${F}/transactions`, { financial_account_id: 'none', per_page: 500 });
    const cash = new Set(wallets.filter(w => w.wallet_type === 'cash' || w.wallet_type === 'internal').map(w => w.id));
    // Cash and internal movements never have a bank (same rule as Firestore's needsBank).
    return items.filter(tx => (tx.kind === 'income' || tx.kind === 'expense') && !tx.entries.every(e => cash.has(e.wallet_id)));
  }, [wallets]);

  const countMovimientosWithoutBank = useCallback(async (): Promise<number> => {
    if (!active) return 0;
    return (await withoutBank()).length;
  }, [active, withoutBank]);

  const assignMovimientosWithoutBank = async (banco: string): Promise<void> => {
    requireActive();
    const bankId = await bankIdForName(banco);
    if (!bankId) throw new Error('Elige un banco.');
    for (const tx of await withoutBank()) await api.patch(`${F}/transactions/${tx.id}`, { financial_account_id: bankId });
  };

  const handleAttachTicket = async (id: string, ticket: NonNullable<Movimiento['ticket']>) => {
    requireActive();
    await api.put(`${F}/transactions/${apiTransactionId(id)}/receipt`, {
      merchant: ticket.comercio,
      scanned: true,
      lines: ticket.lineas.map(l => ({ description: l.d, amount_minor: toMinor(l.i), ...(l.p?.length ? { people: l.p } : {}) })),
      ...(ticket.personas?.length ? { people: ticket.personas.map(p => ({ name: p.nombre, is_me: Boolean(p.yo) })) } : {}),
    });
    showToast('Detalle del ticket añadido al gasto', 'success');
  };

  const handleCreateManualMovimiento = async (movData: {
    tipo: 'gasto' | 'ingreso';
    concepto: string;
    importe: number;
    fecha_operacion: string;
    hucha_id?: string;
    es_metalico?: boolean;
    es_interno?: boolean;
    es_retirada_efectivo?: boolean;
    hucha_origen_id?: string;
    banco?: string;
    categoria?: string;
    ticket?: Movimiento['ticket'];
  }) => {
    const isCashWithdrawal = Boolean(movData.es_retirada_efectivo);
    if (isCashWithdrawal && (movData.tipo !== 'ingreso' || !movData.hucha_origen_id)) {
      showToast('Selecciona la cartera bancaria de origen para la retirada.');
      return;
    }
    try {
      requireActive();
      const concept = sanitizeConcepto(movData.concepto, 200) || 'Movimiento';
      const amount_minor = toMinor(Number(movData.importe));
      const occurred_at = toApiDateTime(movData.fecha_operacion);
      if (isCashWithdrawal) {
        const cash = await activeCashWallet();
        await api.post(`${F}/transactions`, { kind: 'transfer', concept: `Retirada de efectivo: ${concept}`, amount_minor, occurred_at, from_wallet_id: movData.hucha_origen_id, to_wallet_id: cash.id });
        showToast('Movimiento registrado correctamente', 'success');
        return;
      }
      const walletId = movData.es_metalico ? (await activeCashWallet()).id : movData.hucha_id;
      const categoryId = categoryIdForKey(movData.categoria, categories);
      const bankId = movData.es_metalico ? undefined : await bankIdForName(movData.banco);
      const { data } = await api.post<{ data: ApiTransaction }>(`${F}/transactions`, {
        kind: movData.tipo === 'ingreso' ? 'income' : 'expense',
        concept, amount_minor, occurred_at,
        // Without a wallet the server applies the payroll split (income) or the default wallet (expense).
        ...(walletId ? { wallet_id: walletId } : {}),
        ...(categoryId ? { category_id: categoryId } : {}),
        ...(bankId ? { financial_account_id: bankId } : {}),
        ...(movData.es_interno ? { is_internal: true } : {}),
      });
      if (movData.ticket) {
        try {
          await handleAttachTicket(data.id, movData.ticket);
        } catch (attachError) {
          console.error('Error al adjuntar el ticket al movimiento:', attachError);
          const reason = errorMessage(attachError, 'No se pudo guardar el detalle del ticket.');
          const msg = `El gasto se ha guardado, pero no se pudo añadir el detalle del ticket: ${reason}`;
          showToast(msg);
          throw new TicketAttachError(data.id, msg, { cause: attachError });
        }
      }
      showToast('Movimiento registrado correctamente', 'success');
    } catch (error) {
      if (error instanceof TicketAttachError) throw error;
      console.error('Error al registrar el movimiento:', error);
      const msg = errorMessage(error, 'Error al registrar el movimiento.');
      showToast(msg);
      if (movData.ticket) throw new Error(msg);
    }
  };

  const handleReconcileBankBalance = async (huchaId: string, amount: number): Promise<void> => {
    if (isLocked || !Number.isFinite(amount) || toMinor(amount) === 0) throw new Error('Ajuste no válido');
    requireActive();
    await api.post(`${F}/wallets/${huchaId}/reconcile`, { delta_minor: toMinor(amount) });
  };

  /** Deleting is voiding in the API: the movement stays, marked as voided, and balances go back. */
  const handleDeleteMovimiento = async (mov: Movimiento) => {
    try {
      requireActive();
      await api.post(`${F}/transactions/${apiTransactionId(mov.id)}/void`);
      showToast('Movimiento eliminado', 'success');
    } catch (error) {
      console.error('Error deleting movement:', error);
      showToast(errorMessage(error, 'Error al eliminar el movimiento.'));
    }
  };

  const injectDemoMovement = () => { /* Demo only. */ };

  const {
    totalIngresos, mediaIngresos, totalGastos, balance, totalMensualSuscripciones, huchaMonthlyBudgets, principalHucha, chartData,
  } = useFinanceStats({ chartMovements, huchas, suscripciones, userStats, inicioPeriodo });

  const loading = enabled && session.status === 'loading';

  return {
    user,
    accessDenied: session.status === 'no-access',
    loading,
    isFirebaseConfigured: true,
    movimientos,
    chartMovements,
    chartMovementsLoading,
    huchasLoading,
    resourceStates,
    retryResources,
    olderMovements,
    olderMovementsLoading: older.status === 'loading',
    olderMovementsLoaded: older.status === 'loaded',
    olderMovementsError: older.status === 'error',
    loadOlderMovements,
    huchas,
    suscripciones,
    pendingEmails,
    historicoCorreos,
    userStats,
    totalIngresos,
    mediaIngresos,
    totalGastos,
    balance,
    totalMensualSuscripciones,
    huchaMonthlyBudgets,
    principalHucha,
    chartData,
    toast,
    setToast,
    confirmModal,
    setConfirmModal,
    showToast,
    handleCreateOrUpdateHucha,
    handleDeleteHucha,
    handleRestoreHucha,
    handleTransfer,
    handlePrestamo,
    handleUpdateMovimientoConcepto,
    handleUpdateMovimientoCategoria,
    handleUpdateMovimientoRenta,
    handleDismissCompensation,
    dismissDuplicate,
    handleConvertMovimiento,
    handleLinkMovimiento,
    handleUnlinkMovimiento,
    handleCreateOrUpdateSuscripcion,
    handleDeleteSuscripcion,
    handleToggleSuscripcion,
    handleCancelSuscripcion,
    handleUndoCancelSuscripcion,
    handleChangeMovimientoHucha,
    handleApprovePendingEmail,
    handleDiscardPendingEmail,
    handleCreateManualMovimiento,
    handleAttachTicket,
    countMovimientosWithoutBank,
    assignMovimientosWithoutBank,
    handleDeleteMovimiento,
    handleReconcileBankBalance,
    handleSubsanarHucha,
    handleRevertirDeuda,
    injectDemoMovement,
  };
};
