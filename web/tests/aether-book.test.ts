import {describe, expect, it} from 'vitest'
import {apiTransactionId, toBook, type ApiSnapshot} from '../src/data/aether/book'
import type {ApiTransaction, ApiWallet} from '../src/data/aether/types'

const wallet = (id: string, extra: Partial<ApiWallet> = {}): ApiWallet => ({
  id, name: id, currency: 'EUR', wallet_type: 'standard', allocation_type: 'none', fixed_allocation_minor: null,
  allocation_basis_points: null, goal_amount_minor: null, cap_at_goal: false, top_up_source_wallet_id: null,
  top_up_target_minor: null, extra_allocation_minor: null, extra_allocation_months: null, debt: null,
  debt_installment_minor: null, sort_order: 0, is_active: true, balance_minor: 0, created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z', ...extra,
})

const tx = (id: string, extra: Partial<ApiTransaction>): ApiTransaction => ({
  id, kind: 'expense', status: 'posted', concept: id, amount_minor: 1000, currency: 'EUR', compensated_minor: 0,
  net_amount_minor: 1000, compensations: [], occurred_at: '2026-12-10T10:30:00Z', category: null, subscription: null,
  financial_account: null, original_concept: null, notes: null, source: 'manual',
  tax: {kind: null, label: null, source: null, user_mark: null, suggested: null}, entries: [],
  created_at: '2026-12-10T10:30:00Z', updated_at: '2026-12-10T10:30:00Z', voided_at: null, ...extra,
})

const snapshot = (extra: Partial<ApiSnapshot>): ApiSnapshot => ({
  wallets: [], categories: [], transactions: [], banks: [], subscriptions: [], emails: [], reviews: [],
  categoryWallets: {}, settings: null, ...extra,
})

describe('toBook (aether-backend → libro)', () => {
  it('copia saldos y reglas de las carteras sin recalcularlos', () => {
    const book = toBook(snapshot({wallets: [
      wallet('b', {sort_order: 2, allocation_type: 'percentage', allocation_basis_points: 2500, balance_minor: 1234, goal_amount_minor: 50000, cap_at_goal: true}),
      wallet('a', {sort_order: 1, wallet_type: 'primary', allocation_type: 'remainder', balance_minor: 99}),
      wallet('c', {sort_order: 3, wallet_type: 'cash', debt: {lender_wallet_id: 'a', lender_wallet_name: 'a', outstanding_minor: 700}, debt_installment_minor: 100}),
    ]}))
    expect(book.wallets.map(w => w.id)).toEqual(['a', 'b', 'c'])
    expect(book.wallets[0]).toMatchObject({main: true, remainder: true, balance: 99, rule: {type: 'none', value: 0}})
    expect(book.wallets[1]).toMatchObject({balance: 1234, goal: 50000, cap: true, rule: {type: 'percent', value: 2500}})
    expect(book.wallets[2]).toMatchObject({kind: 'cash', debt: {lenderId: 'a', amount: 700, installment: 100}})
  })

  it('una transferencia son dos patas enlazadas y un ingreso repartido conserva sus entradas', () => {
    const wallets = [wallet('bank'), wallet('cash', {wallet_type: 'cash'}), wallet('save')]
    const book = toBook(snapshot({wallets, transactions: [
      tx('t1', {kind: 'transfer', amount_minor: 5000, entries: [{wallet_id: 'bank', wallet_name: null, amount_minor: -5000}, {wallet_id: 'cash', wallet_name: null, amount_minor: 5000}]}),
      tx('n1', {kind: 'income', amount_minor: 200000, entries: [{wallet_id: 'bank', wallet_name: null, amount_minor: 150000}, {wallet_id: 'save', wallet_name: null, amount_minor: 50000}]}),
      tx('v1', {status: 'voided', entries: [{wallet_id: 'bank', wallet_name: null, amount_minor: -1}]}),
    ]}))
    const legs = book.movements.filter(m => apiTransactionId(m.id) === 't1')
    expect(legs).toHaveLength(2)
    expect(legs[0]).toMatchObject({kind: 'expense', walletId: 'bank', internal: 'withdrawal', pairId: legs[1].id})
    expect(legs[1]).toMatchObject({kind: 'income', walletId: 'cash', method: 'cash', pairId: legs[0].id})
    const salary = book.movements.find(m => m.id === 'n1')!
    expect(salary.walletId).toBeUndefined()
    expect(salary.distribution?.allocations).toEqual([
      {walletId: 'bank', amount: 150000, reason: 'explicit'}, {walletId: 'save', amount: 50000, reason: 'explicit'},
    ])
    expect(book.movements.some(m => m.id === 'v1')).toBe(false)
  })

  it('un gasto movido de cartera queda en la cartera que lo soporta', () => {
    const book = toBook(snapshot({wallets: [wallet('a'), wallet('b')], transactions: [
      tx('g1', {entries: [{wallet_id: 'a', wallet_name: null, amount_minor: 0}, {wallet_id: 'b', wallet_name: null, amount_minor: -1000}]}),
    ]}))
    expect(book.movements[0]).toMatchObject({walletId: 'b', kind: 'expense', method: 'bank'})
  })

  it('compensaciones, descartes y propuestas de categoría', () => {
    const book = toBook(snapshot({
      categories: [{id: 'cat-food', code: 'alimentacion', label: 'Alimentación', kind: 'expense', is_system: true}],
      transactions: [
        tx('gasto', {compensations: [{transaction_id: 'bizum', concept: 'Bizum', kind: 'income', amount_minor: 400}], dismissed_duplicate_ids: ['otro'],
          suggested_category: {id: 'cat-food', code: 'alimentacion', label: 'Alimentación', confidence: 'alta'}}),
        tx('bizum', {kind: 'income', amount_minor: 400, dismissed_compensation_ids: ['viejo']}),
      ],
    }))
    expect(book.compensations).toEqual([{id: 'bizum|gasto', incomeId: 'bizum', expenseId: 'gasto', amount: 400}])
    expect(book.dismissedDuplicates).toEqual(['gasto|otro'])
    expect(book.dismissedPairs).toEqual(['bizum|viejo'])
    expect(book.movements[0]).toMatchObject({categoryId: 'cat-food', confirmed: false, suggestion: {confidence: 0.9}})
    expect(book.categories[0]).toMatchObject({icon: 'ShoppingBasket', name: 'Alimentación'})
  })

  it('suscripciones y ajustes', () => {
    const book = toBook(snapshot({
      categories: [{id: 'otros', code: 'otros_gastos', label: 'Otros gastos', kind: 'expense', is_system: true}],
      subscriptions: [{id: 's', name: 'Música', total_amount_minor: 1799, user_amount_minor: 450, currency: 'EUR', frequency: 'quarterly',
        start_date: '2026-01-05', payment_day: 5, category: 'otros', color: '#123456', is_active: true, cancel_effective_date: null,
        effectively_active: true, wallet_id: null, wallet_name: null, monthly_equivalent_minor: 600, next_charge_date: null,
        created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z'}],
      settings: {base_currency: 'EUR', period_start: 'payroll', weekly_hours: 40, small_purchase_threshold_minor: 800, highlighted_figure: null, has_pin: false, pin_locked_until: null},
      theme: 'dark',
    }))
    expect(book.subscriptions[0]).toMatchObject({amount: 1799, own: 450, interval: 3, categoryId: 'otros', active: true})
    expect(book.settings).toMatchObject({period: 'salary', hours: 40, small: 800, theme: 'dark'})
  })
})
