import {beforeEach, describe, expect, it, vi} from 'vitest'

const calls: string[] = []
vi.mock('../src/data/aether/client', async original => {
  const get = async (path: string) => { calls.push(path); return {data: path.includes('configuration') ? {configuration: {}} : path.includes('questions') ? {items: [], errors: []} : path.includes('history') ? {items: []} : [], user: null} }
  return {...await original<object>(), api: {get}, getAllPages: async (path: string) => { calls.push(path); return [] }}
})
const {loadBook, invalidate} = await import('../src/data/aether/service')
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
})
