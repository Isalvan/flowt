// @vitest-environment jsdom
import { captureException, flush, getCurrentScope } from '@sentry/browser'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { silenceErrors, startErrors } from '../src/utils/errors'

// Reglas AETHER-ERRORES-1 y 2 del vault (15 Comportamiento/Aether/Aether - Errores.md).
const DSN = 'https://0123456789abcdef0123456789abcdef@o1.ingest.de.sentry.io/1'
const sent = vi.fn<(url: string, options: { body: string | Uint8Array }) => Promise<Response>>()

function named(name: string, message: string) {
  return Object.assign(new Error(message), { name })
}

async function report(...errors: unknown[]) {
  for (const error of errors) captureException(error)
  await flush(1000)
  return sent.mock.calls.map(([, { body }]) => (typeof body === 'string' ? body : new TextDecoder().decode(body)))
}

beforeEach(() => {
  sent.mockReset().mockImplementation(async () => new Response('{}'))
  vi.stubGlobal('fetch', sent)
})
afterEach(() => {
  getCurrentScope().setClient(undefined)
  vi.unstubAllGlobals()
  history.replaceState(null, '', '/')
})

test.each(['localhost', 'sandbox-flowt.aetherhub.es', 'otra.example'])('AETHER-ERRORES-1: desde %s no se avisa', async (host) => {
  startErrors(DSN, 'abc1234', host)
  expect(await report(new TypeError('x is not a function'))).toEqual([])
})

test('AETHER-ERRORES-1: sin clave no se avisa', async () => {
  startErrors(undefined, 'abc1234', 'flowt.aetherhub.es')
  expect(await report(new TypeError('x is not a function'))).toEqual([])
})

test('AETHER-ERRORES-1: la demo no avisa', async () => {
  startErrors(DSN, 'abc1234', 'flowt.aetherhub.es')
  silenceErrors(true)
  expect(await report(new TypeError('x is not a function'))).toEqual([])
  silenceErrors(false)
  expect(await report(new TypeError('y is not a function'))).toHaveLength(1)
})

test('AETHER-ERRORES-1: publicada, avisa de dónde está el fallo', async () => {
  startErrors(DSN, 'abc1234', 'flowt.aetherhub.es')
  const [body = ''] = await report(new TypeError("Cannot read properties of undefined (reading 'name')"))
  const event = JSON.parse(body.split('\n')[2] ?? '')
  expect(event).toMatchObject({ release: 'abc1234', environment: 'production' })
  expect(event.exception.values[0]).toMatchObject({
    type: 'TypeError',
    value: "Cannot read properties of undefined (reading 'name')",
  })
  expect(event.exception.values[0].stacktrace.frames.length).toBeGreaterThan(0)
})

test('AETHER-ERRORES-2: no salen importes, correos ni datos de salud', async () => {
  startErrors(DSN, 'abc1234', 'flowt.aetherhub.es')
  getCurrentScope().setUser({ email: 'ana@example.com', id: 'ana-1' })
  getCurrentScope().setExtra('salud', 'Farmacia')
  getCurrentScope().addBreadcrumb({ message: 'Farmacia 1234.56' })
  history.replaceState(null, '', '/movimientos/0190aaaa-1?q=Farmacia#pulso=182')
  const bodies = await report(
    named('ApiError', 'La hucha Farmacia no tiene 1.234,56 €'),
    new RangeError('Invalid value 1234.56 for ana@example.com'),
    new TypeError('"Farmacia" is not a function at 182'),
    new Error('Farmacia', { cause: new Error('Pulso 182') }),
  )
  expect(bodies).toHaveLength(4)
  // Sin comparar el texto entero: si falla, vitest lo imprimiría completo.
  expect(/Farmacia|ana@example|ana-1|0190aaaa/.exec(bodies.join('\n'))?.[0]).toBeUndefined()
  for (const body of bodies) {
    const event = JSON.parse(body.split('\n')[2] ?? '')
    for (const { value } of event.exception.values) expect(value).not.toMatch(/\d/)
    expect(event.sdk.settings.infer_ip).toBe('never')
  }
})

test('no gasta el cupo con cortes de red ni con fallos en bucle', async () => {
  startErrors(DSN, 'abc1234', 'flowt.aetherhub.es')
  expect(await report(new TypeError('Failed to fetch'))).toEqual([])
  const loop = Array.from({ length: 30 }, (_, i) => named('Error' + String.fromCharCode(97 + i), 'x'))
  expect(await report(...loop)).toHaveLength(10)
})
