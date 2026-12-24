// Regla HUB-APP-MOVIL-4, respondida por Alvaro (aether-vault, 15 Comportamiento). No se cambia sin él.
import {beforeEach, expect, it, vi} from 'vitest'

let inside = true
const isInstalled = vi.fn<(options: {packageName: string}) => Promise<{installed: boolean}>>()
const push = {
  checkPermissions: vi.fn(async () => ({receive: 'granted'})), requestPermissions: vi.fn(),
  createChannel: vi.fn(async () => undefined), removeAllListeners: vi.fn(async () => undefined),
  addListener: vi.fn(async () => undefined), register: vi.fn(async () => undefined), unregister: vi.fn(async () => undefined),
}
vi.mock('../src/native/platform', () => ({insideAether: () => inside}))
vi.mock('@capacitor/core', () => ({registerPlugin: () => ({isInstalled})}))
vi.mock('@capacitor/push-notifications', () => ({PushNotifications: push}))
vi.mock('../src/data/aether/client', () => ({api: {put: vi.fn(), delete: vi.fn()}}))
const {enablePush} = await import('../src/native/push')

beforeEach(() => { inside = true; isInstalled.mockReset(); Object.values(push).forEach(mock => mock.mockClear()) })

it('HUB-APP-MOVIL-4: dentro de Aether con Flowt suelta instalada, los avisos los da solo la suelta', async () => {
  isInstalled.mockResolvedValue({installed: true})
  await enablePush()
  expect(isInstalled).toHaveBeenCalledWith({packageName: 'com.isalvan.flowt'})
  expect(push.register).not.toHaveBeenCalled()
  expect(push.unregister).toHaveBeenCalledOnce()
})
it('HUB-APP-MOVIL-4: dentro de Aether sin Flowt suelta, los avisos los da Aether', async () => {
  isInstalled.mockResolvedValue({installed: false})
  await enablePush()
  expect(push.register).toHaveBeenCalledOnce()
})
it('HUB-APP-MOVIL-4: Flowt suelta sigue dando sus avisos', async () => {
  inside = false
  await enablePush()
  expect(push.register).toHaveBeenCalledOnce()
  expect(isInstalled).not.toHaveBeenCalled()
})
it('si no se puede saber si está instalada, Aether no avisa: mejor de menos que dos veces', async () => {
  isInstalled.mockRejectedValue(new Error('not implemented'))
  await enablePush()
  expect(push.register).not.toHaveBeenCalled()
})
