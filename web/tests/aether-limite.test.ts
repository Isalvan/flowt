// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { apiRequest } from '../src/data/aether/client'

afterEach(() => vi.unstubAllGlobals())

describe('límite de peticiones', () => {
  it('avisa en español y dice cuánto esperar', async () => {
    vi.stubGlobal('fetch', async () => new Response('{"message":"Too Many Attempts."}', {status: 429, headers: {'Retry-After': '35', 'Content-Type': 'application/json'}}))
    await expect(apiRequest('GET', '/api/v1/flowt/wallets')).rejects.toThrow('Espera 35 segundos')
  })
})
