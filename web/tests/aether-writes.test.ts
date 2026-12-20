import {beforeEach, describe, expect, it, vi} from 'vitest'
import type {Book, Movement, Wallet} from '../src/domain/model'

const calls: [string, string, unknown?][] = []
vi.mock('../src/data/aether/client', () => {
  const record = (method: string) => async (path: string, body?: unknown) => {
    calls.push([method, path, body])
    return {data: method === 'GET' ? [] : {id: 'srv-' + calls.length}}
  }
  return {api: {get: record('GET'), post: record('POST'), put: record('PUT'), patch: record('PATCH'), delete: record('DELETE')}}
})
const {planWrites, runSteps, UnsupportedWrite} = await import('../src/data/aether/writes')

const wallet = (id: string, extra: Partial<Wallet> = {}): Wallet => ({id, name: id, kind: 'bank', active: true, balance: 0, color: '#000', icon: 'Wallet', rule: {type: 'none', value: 0}, priority: 1, ...extra})
const movement = (id: string, extra: Partial<Movement> = {}): Movement => ({id, kind: 'expense', amount: 1000, date: '2026-12-10', createdAt: '', concept: id, method: 'bank', source: 'manual', walletId: 'a', ...extra})
const book = (extra: Partial<Book> = {}): Book => ({
  wallets: [wallet('a', {main: true}), wallet('b', {priority: 2})], categories: [], movements: [], compensations: [], banks: [], subscriptions: [],
  mail: [], connections: [], revisions: [], dismissedPairs: [], dismissedDuplicates: [], dismissedServices: [], ignoredPrices: [],
  settings: {theme: 'light', period: 1, small: 500, horizon: 12, readReports: [], savedFilters: [], recentNames: []}, ...extra,
})
const ctx = {categoryCodes: new Map(), subscriptionCategories: new Map(), receipts: new Set<string>()}
const run = async (before: Book, op: (b: Book) => void) => {
  const after = structuredClone(before); op(after)
  await runSteps(planWrites(before, after, ctx))
  return calls.map(([m, p, b]) => [m, p, b])
}

beforeEach(() => { calls.length = 0 })

describe('planWrites (cambios del libro → API)', () => {
  it('un gasto nuevo se registra con su cartera y sin enviar saldos', async () => {
    const out = await run(book(), b => { b.movements.push(movement('local-1')); b.wallets[0].balance -= 1000 })
    expect(out).toHaveLength(1)
    expect(out[0][0]).toBe('POST'); expect(out[0][1]).toBe('/api/v1/flowt/transactions')
    expect(out[0][2]).toMatchObject({kind: 'expense', amount_minor: 1000, wallet_id: 'a'})
  })

  it('un ingreso con reparto automático va sin cartera para que reparta el servidor', async () => {
    const out = await run(book(), b => { b.movements.push(movement('n', {kind: 'income', walletId: undefined, distribution: {allocations: [{walletId: 'a', amount: 1000, reason: 'remainder'}], repayments: [], extras: [], unassigned: 0}})) })
    expect(out[0][2]).not.toHaveProperty('wallet_id'); expect(out[0][2]).not.toHaveProperty('entries')
  })

  it('borrar una transferencia anula una sola transacción', async () => {
    const legs = [movement('t:out', {internal: 'transfer', pairId: 't:in'}), movement('t:in', {kind: 'income', walletId: 'b', internal: 'transfer', pairId: 't:out'})]
    const out = await run(book({movements: legs}), b => { b.movements = [] })
    expect(out).toEqual([['POST', '/api/v1/flowt/transactions/t/void', undefined]])
  })

  it('una retirada de efectivo usa el endpoint del servidor y no crea la cartera aparte', async () => {
    const out = await run(book(), b => {
      b.wallets.push(wallet('cash-local', {kind: 'cash'}))
      b.movements.push(movement('o', {internal: 'withdrawal', pairId: 'i'}), movement('i', {kind: 'income', walletId: 'cash-local', internal: 'withdrawal', pairId: 'o', method: 'cash'}))
    })
    expect(out.map(c => c[1])).toEqual(['/api/v1/flowt/wallets/a/cash-withdrawal'])
  })

  it('aprobar un correo no registra el movimiento dos veces', async () => {
    const before = book({mail: [{id: 'm1', subject: '', sender: '', at: '', reason: '', body: '', proposal: {kind: 'expense', amount: 1000, date: '2026-12-10', concept: 'x'}, status: 'pending', movementIds: []}]})
    const out = await run(before, b => { b.movements.push(movement('new')); b.mail[0].status = 'approved'; b.mail[0].movementIds = ['new'] })
    expect(out).toHaveLength(1)
    expect(out[0][1]).toBe('/api/v1/flowt/mail/emails/m1/approve')
  })

  it('cambiar la principal quita primero la marca a la anterior', async () => {
    const out = await run(book(), b => { b.wallets[0].main = false; b.wallets[1].main = true })
    expect(out.map(c => [c[1], (c[2] as {wallet_type?: string}).wallet_type])).toEqual([
      ['/api/v1/flowt/wallets/a', 'standard'], ['/api/v1/flowt/wallets/b', 'primary'],
    ])
  })

  it('lo que necesita llamada propia no se deduce del diff', () => {
    const before = book()
    const after = structuredClone(before); after.wallets[1].active = false
    expect(() => planWrites(before, after, ctx)).toThrow(UnsupportedWrite)
  })

  it('una categoría nueva asociada a una cartera usa el id que devuelve el servidor', async () => {
    const out = await run(book(), b => { b.categories.push({id: 'tmp', name: 'Mascotas', kind: 'expense', color: '#000', icon: 'Dog', walletId: 'b'}) })
    expect(out[0]).toEqual(['POST', '/api/v1/flowt/categories', {label: 'Mascotas', kind: 'expense'}])
    expect(out[1]).toEqual(['PUT', '/api/v1/flowt/reviews/category-wallets/srv-1', {wallet_id: 'b'}])
  })
})
