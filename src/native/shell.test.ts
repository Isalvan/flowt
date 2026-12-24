import { beforeEach, expect, it, vi } from 'vitest';

let back: (event: { canGoBack: boolean }) => void = () => undefined;
const minimizeApp = vi.fn();
let insideAether = false;
let firstScreen = true;

vi.mock('@capacitor/app', () => ({
  App: { addListener: (_: string, listener: typeof back) => { back = listener; return Promise.resolve(); }, minimizeApp: () => { minimizeApp(); return Promise.resolve(); } },
}));
vi.mock('@capacitor/core', () => ({ SystemBars: { setStyle: () => Promise.resolve() }, SystemBarsStyle: {} }));
vi.mock('./webShare', () => ({ installWebShare: () => undefined }));
vi.mock('./platform', () => ({ insideAether: () => insideAether }));
vi.mock('../navigation/appRoute', () => ({ atFirstScreen: () => firstScreen }));

const { startNativeShell } = await import('./shell');
const historyBack = vi.spyOn(window.history, 'back').mockImplementation(() => undefined);

beforeEach(() => {
  minimizeApp.mockReset();
  historyBack.mockClear();
  insideAether = false;
  firstScreen = true;
  startNativeShell();
});

it('atrás en Inicio deja Flowt en segundo plano en su propia app', () => {
  back({ canGoBack: true });
  expect(minimizeApp).toHaveBeenCalledOnce();
  expect(historyBack).not.toHaveBeenCalled();
});

it('atrás en Inicio vuelve al Hub dentro de Aether', () => {
  insideAether = true;
  back({ canGoBack: true });
  expect(historyBack).toHaveBeenCalledOnce();
  expect(minimizeApp).not.toHaveBeenCalled();
});
