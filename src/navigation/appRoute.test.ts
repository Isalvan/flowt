import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { atFirstScreen, ensureRouteHistory, navigateTo, onRouteChange, parseRoute, resetRouteForTests, routePath, type AppRoute } from './appRoute';

const popped = () => new Promise<void>(resolve => window.addEventListener('popstate', () => setTimeout(resolve, 0), { once: true }));
const depth = () => (window.history.state as { flowtDepth?: number } | null)?.flowtDepth;

describe('app routes', () => {
  let stop: () => void;
  let seen: AppRoute[];

  beforeEach(() => {
    resetRouteForTests();
    window.history.replaceState(null, '', '/');
    seen = [];
    stop = onRouteChange(route => seen.push(route));
  });
  afterEach(() => stop());

  it('maps every screen to an address and back', () => {
    expect(parseRoute('/')).toEqual({ tab: 'dashboard', section: null });
    expect(parseRoute('/inicio')).toEqual({ tab: 'dashboard', section: null });
    expect(parseRoute('/calendario/')).toEqual({ tab: 'calendario', section: null });
    expect(parseRoute('/ajustes/carteras-inactivas')).toEqual({ tab: 'ajustes', section: 'carteras_inactivas' });
    expect(parseRoute('/ajustes/nada')).toBeNull();
    expect(parseRoute('/entrar')).toBeNull();
    expect(parseRoute('/conectar')).toBeNull();
    expect(routePath({ tab: 'ajustes', section: 'bancos' })).toBe('/ajustes/bancos');
    expect(routePath({ tab: 'nomina', section: null })).toBe('/nomina');
  });

  it('a tab opened from Inicio is one step back from it; other tabs replace that step', async () => {
    ensureRouteHistory();
    expect(atFirstScreen()).toBe(true);
    navigateTo({ tab: 'calendario', section: null });
    expect(window.location.pathname).toBe('/calendario');
    navigateTo({ tab: 'nomina', section: null });
    expect(window.location.pathname).toBe('/nomina');
    expect(depth()).toBe(1);

    const back = popped();
    window.history.back();
    await back;
    expect(window.location.pathname).toBe('/');
    expect(seen.at(-1)).toEqual({ tab: 'dashboard', section: null });
    expect(atFirstScreen()).toBe(true);
  });

  it('tapping Inicio unwinds instead of adding a step', async () => {
    ensureRouteHistory();
    navigateTo({ tab: 'ajustes', section: null });
    navigateTo({ tab: 'ajustes', section: 'bancos' }, { stacked: true });
    expect(depth()).toBe(2);
    const back = popped();
    navigateTo({ tab: 'dashboard', section: null });
    await back;
    expect(window.location.pathname).toBe('/');
    expect(atFirstScreen()).toBe(true);
    // The app already showed Inicio: the unwind isn't reported as a back press.
    expect(seen).toEqual([]);
  });

  it('a tap while unwinding to Inicio is applied once it lands', async () => {
    ensureRouteHistory();
    navigateTo({ tab: 'calendario', section: null });
    const unwind = popped();
    navigateTo({ tab: 'dashboard', section: null });
    navigateTo({ tab: 'nomina', section: null });
    await unwind;
    expect(window.location.pathname).toBe('/nomina');
    expect(depth()).toBe(1);
  });

  it('a phone section is a step above the Ajustes list', async () => {
    ensureRouteHistory();
    navigateTo({ tab: 'ajustes', section: null });
    navigateTo({ tab: 'ajustes', section: 'correos' }, { stacked: true });
    const back = popped();
    window.history.back();
    await back;
    expect(window.location.pathname).toBe('/ajustes');
    expect(seen.at(-1)).toEqual({ tab: 'ajustes', section: null });
  });

  it('leaving a phone section for another tab keeps Inicio one step back', async () => {
    ensureRouteHistory();
    navigateTo({ tab: 'ajustes', section: null });
    navigateTo({ tab: 'ajustes', section: 'bancos' }, { stacked: true });
    const unwind = popped();
    navigateTo({ tab: 'calendario', section: null });
    await unwind;
    expect(window.location.pathname).toBe('/calendario');
    expect(depth()).toBe(1);
    const back = popped();
    window.history.back();
    await back;
    expect(window.location.pathname).toBe('/');
  });

  it('opening the app on a screen puts Inicio underneath it', async () => {
    window.history.replaceState(null, '', '/ajustes/bancos');
    expect(ensureRouteHistory()).toEqual({ tab: 'ajustes', section: 'bancos' });
    expect(depth()).toBe(2);
    const back = popped();
    window.history.back();
    await back;
    expect(window.location.pathname).toBe('/ajustes');
  });

  it('the return from Gmail consent opens the bank-email settings', () => {
    window.history.replaceState(null, '', '/?gmail=connected');
    expect(ensureRouteHistory()).toEqual({ tab: 'ajustes', section: 'correos' });
    expect(window.location.pathname).toBe('/ajustes/correos');
    expect(window.location.search).toBe('?gmail=connected');
  });

  it('leaves addresses that are not app screens alone', () => {
    window.history.replaceState(null, '', '/conectar?client=x');
    expect(ensureRouteHistory()).toBeNull();
    expect(window.location.pathname).toBe('/conectar');
    expect(depth()).toBeUndefined();
  });
});
