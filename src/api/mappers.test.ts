import { describe, expect, it } from 'vitest';
import type { ApiCategory, ApiSubscription, ApiTransaction, ApiWallet } from './types';
import {
  apiTransactionId, categoryIdForKey, mappingContext, rentaToApi, subscriptionInput, toApiDateTime, toHucha, toMovimientos, toSuscripcion, walletInput,
} from './mappers';
import { RENTA_TIPOS } from '../utils/renta';
import { toMinor } from './money';

const wallet = (overrides: Partial<ApiWallet> = {}): ApiWallet => ({
  id: 'w-main', name: 'Día a día', currency: 'EUR', wallet_type: 'primary', allocation_type: 'remainder',
  fixed_allocation_minor: null, allocation_basis_points: null, goal_amount_minor: null, cap_at_goal: false,
  top_up_source_wallet_id: null, top_up_target_minor: null, extra_allocation_minor: null, extra_allocation_months: null,
  debt: null, debt_installment_minor: null, sort_order: 1, is_active: true, balance_minor: 123456,
  created_at: '2026-01-01T00:00:00.000Z', updated_at: '2026-01-01T00:00:00.000Z', ...overrides,
});

const tx = (overrides: Partial<ApiTransaction> = {}): ApiTransaction => ({
  id: 't1', kind: 'expense', status: 'posted', concept: 'Mercadona', amount_minor: 4599, currency: 'EUR',
  compensated_minor: 0, net_amount_minor: 4599, compensations: [], occurred_at: '2026-11-20T10:30:00.000Z',
  category: null, subscription: null, financial_account: null, original_concept: null, notes: null, source: 'manual',
  tax: { kind: null, label: null, source: null, user_mark: null, suggested: null },
  entries: [{ wallet_id: 'w-main', wallet_name: 'Día a día', amount_minor: -4599 }],
  created_at: '2026-11-20T10:30:00.000Z', updated_at: '2026-11-20T10:30:00.000Z', voided_at: null, ...overrides,
});

const categories: ApiCategory[] = [
  { id: 'c-food', code: 'alimentacion', label: 'Alimentación', kind: 'expense', is_system: true },
  { id: 'c-mine', code: null, label: 'Perro', kind: 'expense', is_system: false },
];
const cash = wallet({ id: 'w-cash', name: 'Efectivo', wallet_type: 'cash', allocation_type: 'none', balance_minor: 2000 });
const ctx = mappingContext([wallet(), cash], categories);

describe('money', () => {
  it('converts euros to integer cents without float drift', () => {
    expect(toMinor(45.99)).toBe(4599);
    expect(toMinor(0.1 + 0.2)).toBe(30);
    expect(toMinor(-12.5)).toBe(-1250);
    expect(() => toMinor(Number.NaN)).toThrow();
  });
});

describe('transactions → movements', () => {
  it('maps an expense with category, bank, Renta and wallet', () => {
    const [m] = toMovimientos(tx({
      category: { id: 'c-food', label: 'Alimentación' }, financial_account: { id: 'b1', name: 'Unicaja' },
      tax: { kind: 'donation', label: 'Donativo', source: 'user', user_mark: 'donation', suggested: null },
    }), ctx);
    expect(m).toMatchObject({ id: 't1', tipo: 'gasto', importe: 45.99, concepto: 'Mercadona', hucha_id: 'w-main', categoria: 'alimentacion', banco: 'Unicaja', renta: 'donativo', es_metalico: false });
    expect(m.fecha_operacion).toEqual(new Date('2026-11-20T10:30:00.000Z'));
  });

  it('keeps custom categories by id and maps the "none" Renta mark to «no»', () => {
    const [m] = toMovimientos(tx({ category: { id: 'c-mine', label: 'Perro' }, tax: { kind: null, label: null, source: null, user_mark: 'none', suggested: 'donation' } }), ctx);
    expect(m).toMatchObject({ categoria: 'c-mine', renta: 'no', renta_sugerida: 'donativo', renta_revisada: true });
  });

  it('shows an income split as its distribution', () => {
    const [m] = toMovimientos(tx({ kind: 'income', concept: 'Nómina', amount_minor: 200000, entries: [
      { wallet_id: 'w-main', wallet_name: null, amount_minor: 150000 }, { wallet_id: 'w-save', wallet_name: null, amount_minor: 50000 },
    ] }), ctx);
    expect(m.tipo).toBe('ingreso');
    expect(m.hucha_id).toBeUndefined();
    expect(m.reparto_aplicado?.saldos).toEqual({ 'w-main': 1500, 'w-save': 500 });
  });

  it('turns one transfer into two internal legs that share a transfer id', () => {
    const legs = toMovimientos(tx({ id: 'tr', kind: 'transfer', concept: 'Retirada', amount_minor: 5000, entries: [
      { wallet_id: 'w-main', wallet_name: null, amount_minor: -5000 }, { wallet_id: 'w-cash', wallet_name: null, amount_minor: 5000 },
    ] }), ctx);
    expect(legs).toHaveLength(2);
    expect(legs[0]).toMatchObject({ id: 'tr:out', tipo: 'gasto', hucha_id: 'w-main', es_interno: true, transfer_id: 'tr', importe: 50 });
    expect(legs[1]).toMatchObject({ id: 'tr:in', tipo: 'ingreso', hucha_id: 'w-cash', es_metalico: true, transfer_id: 'tr' });
    expect(legs.map(l => apiTransactionId(l.id))).toEqual(['tr', 'tr']);
  });

  it('FLOWT-BANCOS-3: el banco va en la salida de la retirada, no en el efectivo que entra', () => {
    const [out, into] = toMovimientos(tx({ id: 'tr', kind: 'transfer', financial_account: { id: 'b', name: 'Unicaja' }, amount_minor: 5000, entries: [
      { wallet_id: 'w-main', wallet_name: null, amount_minor: -5000 }, { wallet_id: 'w-cash', wallet_name: null, amount_minor: 5000 },
    ] }), ctx);
    expect(out.banco).toBe('Unicaja');
    expect(into).not.toHaveProperty('banco');
  });

  it('marks a reconciliation adjustment as internal and signs it by its entry', () => {
    const [m] = toMovimientos(tx({ kind: 'adjustment', amount_minor: 300, entries: [{ wallet_id: 'w-main', wallet_name: null, amount_minor: 300 }] }), ctx);
    expect(m).toMatchObject({ tipo: 'ingreso', es_interno: true, importe: 3 });
  });

  it('carries compensations on both sides', () => {
    const [expense] = toMovimientos(tx({ compensated_minor: 2000, net_amount_minor: 2599, compensations: [{ transaction_id: 'i1', concept: 'Bizum', kind: 'income', amount_minor: 2000 }] }), ctx);
    expect(expense).toMatchObject({ importe_neto: 25.99, compensado_por_detalles: [{ ingreso_id: 'i1', importe: 20 }] });
    const [income] = toMovimientos(tx({ id: 'i1', kind: 'income', compensations: [{ transaction_id: 't1', concept: 'Mercadona', kind: 'expense', amount_minor: 2000 }] }), ctx);
    expect(income.compensaciones_destinos).toEqual([{ gasto_id: 't1', importe: 20 }]);
  });
});

describe('transactions → movements: review and receipt fields', () => {
  it('maps dismissals, an internal flag, the server suggestion and the embedded receipt', () => {
    const [m] = toMovimientos(tx({
      is_internal: true,
      dismissed_duplicate_ids: ['t7'], dismissed_compensation_ids: ['t8'],
      suggested_category: { id: 'c-food', code: 'alimentacion', label: 'Alimentación', confidence: 'media' },
      receipt: { transaction_id: 't1', merchant: 'Mercadona', total_minor: 4599, scanned_at: null,
        lines: [{ description: 'Pan', quantity: 1, amount_minor: 120, people: [0, 1] }, { description: 'Leche', quantity: 2, amount_minor: 4479, people: [] }],
        people: [{ name: 'Yo', is_me: true, amount_minor: 60, paid: false }, { name: 'Ana', amount_minor: 60, is_me: false, paid: true }] },
    }), ctx);
    expect(m).toMatchObject({
      es_interno: true, duplicados_descartados: ['t7'], compensaciones_descartadas: ['t8'],
      categoria_sugerida: 'alimentacion', categoria_confianza: 'media',
      ticket: { comercio: 'Mercadona', lineas: [{ d: 'Pan', i: 1.2, p: [0, 1] }, { d: 'Leche', i: 44.79 }],
        personas: [{ nombre: 'Yo', importe: 0.6, yo: true }, { nombre: 'Ana', importe: 0.6 }] },
    });
    expect(m.ticket?.lineas[1]).not.toHaveProperty('p');
  });

  it('never shows a suggestion over a chosen category', () => {
    const [m] = toMovimientos(tx({ category: { id: 'c-mine', code: null, label: 'Perro' }, suggested_category: { id: 'c-food', code: 'alimentacion', label: 'Alimentación', confidence: 'alta' } }), ctx);
    expect(m.categoria).toBe('c-mine');
    expect(m).not.toHaveProperty('categoria_sugerida');
  });
});

describe('wallets', () => {
  it('maps balances, rules and debts into a hucha', () => {
    const h = toHucha(wallet({
      id: 'w-save', wallet_type: 'standard', allocation_type: 'percentage', allocation_basis_points: 2000, goal_amount_minor: 300000, cap_at_goal: true,
      debt: { lender_wallet_id: 'w-main', lender_wallet_name: 'Día a día', outstanding_minor: 1050 }, debt_installment_minor: 350,
      top_up_source_wallet_id: 'w-main', top_up_target_minor: 10000, extra_allocation_minor: 5000, extra_allocation_months: [6, 12],
    }));
    expect(h).toMatchObject({
      saldo_acumulado: 1234.56, tipo_aportacion: 'porcentaje', valor_aportacion: 20, objetivo: 3000, tope_objetivo: true,
      deuda_pendiente: 10.5, deuda_con: 'w-main', deuda_cuota: 3.5, subsanar_con: 'w-main', subsanar_hasta: 100,
      extra_importe: 50, extra_meses: [6, 12], es_principal: false, activa: true,
    });
    expect(toHucha(cash)).toMatchObject({ es_metalico: true, tipo_aportacion: 'flat', valor_aportacion: 0 });
  });

  it('builds the wallet body in cents and basis points', () => {
    expect(walletInput({ nombre: ' Viaje ', objetivo: 1500, tipo_aportacion: 'porcentaje', valor_aportacion: 12.5, tope_objetivo: true, extra_meses: [12, 6, 6] })).toEqual({
      name: 'Viaje', wallet_type: 'standard', allocation_type: 'percentage', fixed_allocation_minor: null, allocation_basis_points: 1250,
      goal_amount_minor: 150000, cap_at_goal: true, extra_allocation_months: [6, 12],
    });
    expect(walletInput({ nombre: 'Fijo', objetivo: null, tipo_aportacion: 'flat', valor_aportacion: 80 })).toMatchObject({ allocation_type: 'fixed', fixed_allocation_minor: 8000, goal_amount_minor: null });
  });

  it('only changes the type of an existing wallet through «principal»', () => {
    expect(walletInput({ nombre: 'Efectivo', objetivo: null, tipo_aportacion: 'flat', valor_aportacion: 0 }, cash).wallet_type).toBe('cash');
    expect(walletInput({ nombre: 'Día a día', objetivo: null, tipo_aportacion: 'resto', es_principal: false }, wallet()).wallet_type).toBe('standard');
    expect(walletInput({ nombre: 'X', objetivo: null, tipo_aportacion: 'resto', es_principal: true }, cash).wallet_type).toBe('primary');
  });
});

describe('subscriptions', () => {
  const sub: ApiSubscription = {
    id: 's1', name: 'Netflix', total_amount_minor: 1799, user_amount_minor: 600, currency: 'EUR', frequency: 'monthly', start_date: '2026-01-05',
    payment_day: 5, category: 'streaming', color: '#ef4444', is_active: true, cancel_effective_date: '2026-12-05', effectively_active: true,
    wallet_id: 'w-subs', wallet_name: 'Suscripciones', monthly_equivalent_minor: 600, next_charge_date: '2026-12-05',
    created_at: '2026-01-01T00:00:00.000Z', updated_at: '2026-01-01T00:00:00.000Z',
  };

  it('maps both ways', () => {
    const s = toSuscripcion(sub);
    expect(s).toMatchObject({ nombre: 'Netflix', importe: 17.99, mi_parte: 6, frecuencia: 'mensual', dia_pago: 5, cancelando: true, cancel_at: '2026-12-05', hucha_id: 'w-subs' });
    expect(subscriptionInput(s)).toEqual({
      name: 'Netflix', total_amount_minor: 1799, user_amount_minor: 600, frequency: 'monthly', start_date: '2026-01-05', payment_day: 5,
      category: 'streaming', color: '#ef4444', is_active: true, wallet_id: 'w-subs',
    });
  });

  it('drops a share that is not smaller than the total', () => {
    expect(subscriptionInput({ ...toSuscripcion(sub), mi_parte: 17.99 }).user_amount_minor).toBeNull();
  });
});

describe('small conversions', () => {
  it('resolves catalog codes and custom ids to API category ids', () => {
    expect(categoryIdForKey('alimentacion', categories)).toBe('c-food');
    expect(categoryIdForKey('c-mine', categories)).toBe('c-mine');
    expect(categoryIdForKey('', categories)).toBeNull();
    expect(categoryIdForKey(undefined, categories)).toBeUndefined();
    expect(categoryIdForKey('desconocida', categories)).toBeUndefined();
  });

  it('maps the Renta mark', () => {
    expect(rentaToApi('no')).toBe('none');
    expect(rentaToApi(null)).toBeNull();
    expect(rentaToApi('dividendos')).toBe('dividends');
  });

  // El backend (Flowt\Transactions\TaxKind) usa identificadores en inglés; las pantallas, los de renta.json.
  it('cada tipo de Renta va al backend con su nombre en inglés y vuelve igual', () => {
    const api = ['interest', 'dividends', 'investment_sale', 'investment_purchase', 'pension', 'donation', 'union_fee', 'professional_fee', 'rent', 'other'];
    expect(RENTA_TIPOS.map(t => rentaToApi(t.id)).sort()).toEqual([...api].sort());
    for (const t of RENTA_TIPOS) {
      const [m] = toMovimientos(tx({ tax: { kind: null, label: null, source: null, user_mark: rentaToApi(t.id), suggested: rentaToApi(t.id) } }), ctx);
      expect(m).toMatchObject({ renta: t.id, renta_sugerida: t.id });
    }
  });

  it('sends dates with their zone', () => {
    expect(toApiDateTime(new Date('2026-11-20T10:30:00.000Z'))).toBe('2026-11-20T10:30:00.000Z');
    expect(toApiDateTime('2026-11-20')).toMatch(/^2026-11-20T\d{2}:00:00\.000Z$/);
    expect(() => toApiDateTime('mañana')).toThrow();
  });
});
