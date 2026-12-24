// @vitest-environment jsdom
import {beforeEach, describe, expect, it, vi} from 'vitest'

const calls: string[] = []
let failing = false
const listeners = new Set<(event: {resource: string}) => void>()
vi.mock('../src/data/aether/realtime', () => ({connectRealtime: async () => () => {}, onResourceChanged: (l: (event: {resource: string}) => void) => { listeners.add(l); return () => listeners.delete(l) }}))
vi.mock('../src/data/aether/client', async original => {
  const get = async (path: string) => { calls.push(path); if (failing) throw Object.assign(new Error('Too Many Attempts'), {status: 429}); return {data: path.includes('configuration') ? {configuration: {}} : path.includes('questions') ? {items: [], errors: []} : path.includes('history') ? {items: []} : [], user: null} }
  return {...await original<object>(), api: {get, post: async () => ({data: {id: 's'}})}, getAllPages: async (path: string) => { calls.push(path); return [] }}
})
const {loadBook, invalidate, updateBook, watchBook} = await import('../src/data/aether/service')
const account = {id: 'u', name: 'U', email: 'u@example.test', mode: 'password' as const}

describe('lecturas al servidor (límite de 120 por minuto)', () => {
  beforeEach(() => { calls.length = 0 })
  it('tras un aviso solo se relee lo que ha cambiado', async () => {
    await loadBook(account)
    expect(calls.length).toBeGreaterThanOrEqual(13)
    calls.length = 0
    invalidate('transactions')
    await loadBook(account)
    expect(calls.sort()).toEqual(['/api/v1/flowt/banks', '/api/v1/flowt/reviews/history', '/api/v1/flowt/reviews/questions', '/api/v1/flowt/transactions', '/api/v1/flowt/wallets'])
  })
  it('sin aviso, o con uno desconocido, se relee todo', async () => {
    await loadBook(account)
    expect(calls.length).toBeGreaterThanOrEqual(13)
    calls.length = 0
    invalidate('*')
    await loadBook(account)
    expect(calls.length).toBeGreaterThanOrEqual(13)
  })
  it('si el cambio se guarda pero la relectura falla, no se da por fallido (se duplicaría al repetirlo)', async () => {
    const loaded = await loadBook(account)
    failing = true
    const result = await updateBook(account, loaded.version, () => {}, async () => {})
    failing = false
    expect(result.id).toBe('u')
    calls.length = 0
    await loadBook(account)
    expect(calls).toContain('/api/v1/flowt/transactions')
  })
  it('el aviso de un cambio propio se junta y se atiende más tarde', async () => {
    const loaded = await loadBook(account)
    await updateBook(account, loaded.version, () => {}, async () => {})
    vi.useFakeTimers()
    const refresh = vi.fn()
    const stop = watchBook(account, refresh)
    listeners.forEach(l => l({resource: 'transactions'}))
    listeners.forEach(l => l({resource: 'wallets'}))
    vi.advanceTimersByTime(5_000)
    expect(refresh).not.toHaveBeenCalled()
    vi.advanceTimersByTime(11_000)
    expect(refresh).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(20_000)
    listeners.forEach(l => l({resource: 'transactions'}))
    vi.advanceTimersByTime(700)
    expect(refresh).toHaveBeenCalledTimes(2)
    stop(); vi.useRealTimers()
  })
  it('pedir el historial completo justo después de entrar solo relee los movimientos', async () => {
    invalidate('*')
    await loadBook(account)
    calls.length = 0
    await loadBook(account, true)
    expect(calls).toEqual(['/api/v1/flowt/transactions'])
  })
})
