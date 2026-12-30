import {beforeEach, describe, expect, it} from 'vitest'
import {toBook, type ApiSnapshot} from '../src/data/aether/book'
import {previousDismissals, previousFilters} from '../src/data/aether/previous'
import {looksOf} from '../src/data/aether/writes'
import type {ApiWallet} from '../src/data/aether/types'

const stored = new Map<string, string>()
beforeEach(() => {
  stored.clear()
  globalThis.localStorage = {getItem: (k: string) => stored.get(k) ?? null, setItem: (k: string, v: string) => void stored.set(k, v)} as Storage
})

const wallet = (id: string, extra: Partial<ApiWallet> = {}): ApiWallet => ({
  id, name: id, currency: 'EUR', wallet_type: 'standard', allocation_type: 'none', fixed_allocation_minor: null,
  allocation_basis_points: null, goal_amount_minor: null, cap_at_goal: false, top_up_source_wallet_id: null,
  top_up_target_minor: null, extra_allocation_minor: null, extra_allocation_months: null, debt: null,
  debt_installment_minor: null, sort_order: 0, is_active: true, balance_minor: 0, created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z', ...extra,
})
const snapshot = (wallets: ApiWallet[]): ApiSnapshot => ({
  wallets, categories: [], transactions: [], banks: [], subscriptions: [], emails: [], reviews: [], categoryWallets: {}, settings: null,
})

describe('lo que traía el front anterior', () => {
  it('cada cartera conserva su color (por posición entre las activas) y su icono (por nombre)', () => {
    const book = toBook(snapshot([
      wallet('a', {name: 'Cuenta personal', sort_order: 1}),
      wallet('vieja', {sort_order: 2, is_active: false}),
      wallet('b', {name: 'Intocable', sort_order: 3}),
      wallet('c', {name: 'Viaje', sort_order: 4, goal_amount_minor: 1000}),
      wallet('d', {name: 'Efectivo', sort_order: 5, wallet_type: 'cash'}),
      wallet('e', {name: 'Cuotas', sort_order: 6, wallet_type: 'subscriptions'}),
    ]))
    const look = Object.fromEntries(book.wallets.map(w => [w.id, [w.color, w.icon]]))
    expect(look).toMatchObject({
      a: ['#6366f1', 'User'], b: ['#0ea5e9', 'Lock'], c: ['#ff9f0a', 'PiggyBank'], d: ['#10b981', 'Wallet'], e: ['#f43f5e', 'CreditCard'],
    })
  })

  it('los filtros guardados se traducen a los de ahora', () => {
    stored.set('flowt_export_presets_u1', JSON.stringify([
      {id: '1', name: 'Súper', filters: {startDate: '2026-01-01', endDate: '', type: 'gasto', huchaId: 'all', searchTerm: 'mercadona'}},
      {id: '2', name: 'Nómina', filters: {startDate: '', endDate: '', type: 'ingreso', huchaId: 'w1', searchTerm: ''}},
      {roto: true},
    ]))
    expect(previousFilters('u1')).toEqual([
      {id: 'anterior-1', name: 'Súper', filters: {from: '2026-01-01', to: '', kind: 'expense', walletId: '', search: 'mercadona'}},
      {id: 'anterior-2', name: 'Nómina', filters: {from: '', to: '', kind: 'income', walletId: 'w1', search: ''}},
    ])
    expect(previousFilters('otra')).toEqual([])
  })

  it('las sugerencias descartadas no vuelven a salir', () => {
    stored.set('flowt:recurring-dismissed:u1', JSON.stringify(['new:spotify', 'price:s1:t9']))
    expect(previousDismissals('u1')).toEqual({services: ['spotify'], prices: ['t9']})
  })

  it('solo se guarda el aspecto que se cambia, con el id que pone el servidor', () => {
    const before = toBook(snapshot([wallet('a'), wallet('b', {sort_order: 1})]))
    const after = structuredClone(before)
    after.wallets[1].color = '#000000'
    after.wallets.push({...after.wallets[0], id: 'provisional', icon: 'Plane'})
    const looks = looksOf(before, after, {wallets: {}, categories: {}}, new Map([['provisional', 'real']]))
    expect(Object.keys(looks.wallets)).toEqual(['b', 'real'])
  })
})
