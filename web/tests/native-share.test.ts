import { beforeEach, expect, it, vi } from 'vitest';

const plugin = {
  takePending: vi.fn(async () => ({})),
  addListener: vi.fn(async () => ({ remove: vi.fn() })),
};
const isPluginAvailable = vi.fn<(name: string) => boolean>();

vi.mock('@capacitor/core', () => ({ Capacitor: { isPluginAvailable }, registerPlugin: () => plugin }));

const { onSharedImage } = await import('../src/native/shareTarget');

beforeEach(() => Object.values(plugin).forEach(mock => mock.mockClear()));

it('escucha las fotos compartidas en la app de Flowt', () => {
  isPluginAvailable.mockReturnValue(true);
  onSharedImage(vi.fn());
  expect(plugin.addListener).toHaveBeenCalledOnce();
  expect(plugin.takePending).toHaveBeenCalledOnce();
});

it('dentro de la app Aether, que no recibe fotos compartidas, no pide nada', () => {
  isPluginAvailable.mockReturnValue(false);
  const stop = onSharedImage(vi.fn());
  expect(plugin.addListener).not.toHaveBeenCalled();
  expect(plugin.takePending).not.toHaveBeenCalled();
  expect(stop).not.toThrow();
});
