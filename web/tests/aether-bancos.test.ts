import {beforeEach, describe, expect, it, vi} from 'vitest'
import type {Book, Movement, Wallet} from '../src/domain/model'
import type {ApiTransaction} from '../src/data/aether/types'

const calls: [string, string, unknown?][] = []
let server: Record<string, unknown[]> = {}
vi.mock('../src/data/aether/client', () => {
  const record = (method: string) => async (path: string, body?: unknown) => {
    calls.push([method, path, body])
    return {data: method === 'GET' ? server[path] ?? [] : {id: 'srv'}}
  }
  return {
    api: {get: record('GET'), post: record('POST'), put: record('PUT'), patch: record('PATCH'), delete: record('DELETE')},
    getAllPages: async (path: string, query: unknown) => { calls.push(['GET', path, query]); return server[path] ?? [] },
  }
})
const {planWrites, runSteps, remote} = await import('../src/data/aether/writes')
const {toBook} = await import('../src/data/aether/book')

const wallet = (id: string, extra: Partial<Wallet> = {}): Wallet => ({id, name: id, kind: 'bank', active: true, balance: 0, color: '#000', icon: 'Wallet', rule: {type: 'none', value: 0}, priority: 1, ...extra})
const leg = (id: string, extra: Partial<Movement>): Movement => ({id, kind: 'expense', amount: 5000, date: '2026-12-10', createdAt: '', concept: 'Retirada de efectivo', method: 'bank', source: 'transfer', internal: 'withdrawal', ...extra})
const book = (): Book => ({
  wallets: [wallet('a', {main: true}), wallet('c', {kind: 'cash'})], categories: [], movements: [], compensations: [], banks: [{id: 'u', name: 'Unicaja'}], subscriptions: [],
  mail: [], connections: [], revisions: [], dismissedPairs: [], dismissedDuplicates: [], dismissedServices: [], ignoredPrices: [],
  settings: {theme: 'light', period: 1, small: 500, horizon: 12, readReports: [], savedFilters: [], recentNames: []},
})
beforeEach(() => { calls.length = 0; server = {} })

describe('bancos contra la API', () => {
  it('FLOWT-BANCOS-3: la retirada con banco es una transferencia a efectivo que sale de ese banco', async () => {
    const before = book(), after = structuredClone(before)
    after.movements.push(leg('o', {walletId: 'a', bank: 'Unicaja', pairId: 'i'}), leg('i', {kind: 'income', walletId: 'c', method: 'cash', pairId: 'o'}))
    server['/api/v1/flowt/wallets'] = [{id: 'c', wallet_type: 'cash', is_active: true}]
    await runSteps(planWrites(before, after, {categoryCodes: new Map(), subscriptionCategories: new Map(), receipts: new Set()}))
    const sent = calls.filter(c => c[0] !== 'GET')
    expect(sent).toHaveLength(1)
    expect(sent[0][1]).toBe('/api/v1/flowt/transactions')
    expect(sent[0][2]).toMatchObject({kind: 'transfer', amount_minor: 5000, from_wallet_id: 'a', to_wallet_id: 'c', financial_account_id: 'u'})
  })

  it('FLOWT-BANCOS-3: el banco va en la salida de la retirada, no en el efectivo que entra', () => {
    const tx = {id: 'tr', kind: 'transfer', status: 'posted', concept: 'Retirada', amount_minor: 5000, currency: 'EUR', compensated_minor: 0, net_amount_minor: 5000, compensations: [],
      occurred_at: '2026-12-10T10:30:00Z', category: null, subscription: null, financial_account: {id: 'u', name: 'Unicaja'}, original_concept: null, notes: null, source: 'manual',
      tax: {kind: null, label: null, source: null, user_mark: null, suggested: null}, created_at: '2026-12-10T10:30:00Z', updated_at: '2026-12-10T10:30:00Z', voided_at: null,
      entries: [{wallet_id: 'a', wallet_name: null, amount_minor: -5000}, {wallet_id: 'c', wallet_name: null, amount_minor: 5000}]} as ApiTransaction
    const {movements} = toBook({wallets: [{id: 'a', wallet_type: 'primary'}, {id: 'c', wallet_type: 'cash'}] as never, categories: [], transactions: [tx], banks: [], subscriptions: [], emails: [], reviews: [], categoryWallets: {}, settings: null})
    expect(movements.find(m => m.kind === 'expense')?.bank).toBe('Unicaja')
    expect(movements.find(m => m.kind === 'income')?.bank).toBeUndefined()
  })

  it('asignar banco recorre todo el historial sin banco, sin efectivo ni internos', async () => {
    server['/api/v1/flowt/wallets'] = [{id: 'c', wallet_type: 'cash', is_active: true}, {id: 'a', wallet_type: 'primary', is_active: true}]
    server['/api/v1/flowt/transactions'] = [
      {id: 'viejo', kind: 'expense', entries: [{wallet_id: 'a', amount_minor: -1}]},
      {id: 'metalico', kind: 'expense', entries: [{wallet_id: 'c', amount_minor: -1}]},
      {id: 'traspaso', kind: 'transfer', entries: [{wallet_id: 'a', amount_minor: -1}]},
    ]
    await remote.assignAllWithoutBank('u')()
    expect(calls[calls.findIndex(c => c[1].endsWith('/transactions'))][2]).toMatchObject({financial_account_id: 'none'})
    expect(calls.filter(c => c[0] === 'PATCH')).toEqual([['PATCH', '/api/v1/flowt/transactions/viejo', {financial_account_id: 'u'}]])
  })
})
