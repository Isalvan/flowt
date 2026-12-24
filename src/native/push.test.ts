// Rule HUB-APP-MOVIL-4, answered by Alvaro (aether-vault, 15 Comportamiento). Not to be changed without him.
import { beforeEach, expect, it, vi } from 'vitest';

let inside = true;
const isInstalled = vi.fn<(options: { packageName: string }) => Promise<{ installed: boolean }>>();
const push = {
  checkPermissions: vi.fn(async () => ({ receive: 'granted' })),
  requestPermissions: vi.fn(),
  createChannel: vi.fn(async () => undefined),
  removeAllListeners: vi.fn(async () => undefined),
  addListener: vi.fn(async () => undefined),
  register: vi.fn(async () => undefined),
  unregister: vi.fn(async () => undefined),
};

vi.mock('./platform', () => ({ insideAether: () => inside }));
vi.mock('@capacitor/core', () => ({ registerPlugin: () => ({ isInstalled }) }));
vi.mock('@capacitor/push-notifications', () => ({ PushNotifications: push }));
vi.mock('firebase/firestore', () => ({ deleteDoc: vi.fn(), doc: vi.fn(), serverTimestamp: vi.fn(), setDoc: vi.fn() }));
vi.mock('../firebase', () => ({ db: {} }));
vi.mock('../api/backend', () => ({ isApiBackend: true }));
vi.mock('../api/client', () => ({ api: { put: vi.fn(), delete: vi.fn() } }));

const { enablePush } = await import('./push');

beforeEach(() => {
  inside = true;
  isInstalled.mockReset();
  Object.values(push).forEach(mock => mock.mockClear());
});

it('HUB-APP-MOVIL-4: dentro de Aether con Flowt suelta instalada, los avisos los da solo la suelta', async () => {
  isInstalled.mockResolvedValue({ installed: true });
  await enablePush('u1');
  expect(isInstalled).toHaveBeenCalledWith({ packageName: 'com.isalvan.flowt' });
  expect(push.register).not.toHaveBeenCalled();
  // Si Aether ya los daba antes de instalar la suelta, deja de darlos.
  expect(push.unregister).toHaveBeenCalledOnce();
});

it('HUB-APP-MOVIL-4: dentro de Aether sin Flowt suelta, los avisos los da Aether', async () => {
  isInstalled.mockResolvedValue({ installed: false });
  await enablePush('u1');
  expect(push.register).toHaveBeenCalledOnce();
});

it('HUB-APP-MOVIL-4: Flowt suelta sigue dando sus avisos', async () => {
  inside = false;
  await enablePush('u1');
  expect(push.register).toHaveBeenCalledOnce();
  expect(isInstalled).not.toHaveBeenCalled();
});

it('si no se puede saber si está instalada, Aether no avisa: mejor de menos que dos veces', async () => {
  isInstalled.mockRejectedValue(new Error('not implemented'));
  await enablePush('u1');
  expect(push.register).not.toHaveBeenCalled();
});
