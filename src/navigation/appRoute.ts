import { gmailReturnResult } from '../utils/mailSettings';

/**
 * Each screen of the app has its own address (/, /calendario, /ajustes/bancos…), so the
 * browser's back button, Android's back gesture and a reload all keep you where you were.
 *
 * History follows the usual phone pattern: a tab opened from Inicio adds one step, moving
 * between the other tabs replaces it, and going back to Inicio unwinds to the first step,
 * so back from any tab lands on Inicio and back from Inicio leaves the app. On a phone,
 * a section opened from the Ajustes list adds one more step so back returns to the list.
 */

export type AppTab = 'dashboard' | 'calendario' | 'nomina' | 'correos' | 'ajustes';
export type AjustesSection = 'suscripciones' | 'bancos' | 'exportar' | 'carteras_inactivas' | 'categorias' | 'revisiones' | 'conexiones' | 'correos';

export interface AppRoute {
  tab: AppTab;
  section: AjustesSection | null;
}

const TAB_PATHS: Record<AppTab, string> = {
  dashboard: '/',
  calendario: '/calendario',
  nomina: '/nomina',
  correos: '/correos',
  ajustes: '/ajustes',
};

const SECTION_SLUGS: Record<AjustesSection, string> = {
  suscripciones: 'suscripciones',
  bancos: 'bancos',
  exportar: 'exportar',
  carteras_inactivas: 'carteras-inactivas',
  categorias: 'categorias',
  revisiones: 'revisiones',
  conexiones: 'conexiones',
  correos: 'correos',
};

const HOME: AppRoute = { tab: 'dashboard', section: null };

/** The screen an address points to, or null when it isn't one of the app's screens (/entrar, /conectar…). */
export function parseRoute(pathname: string): AppRoute | null {
  const path = pathname.replace(/\/+$/, '') || '/';
  if (path === '/' || path === '/inicio') return HOME;
  for (const [tab, tabPath] of Object.entries(TAB_PATHS) as [AppTab, string][]) {
    if (tab === 'dashboard') continue;
    if (path === tabPath) return { tab, section: null };
    if (tab === 'ajustes' && path.startsWith(`${tabPath}/`)) {
      const slug = path.slice(tabPath.length + 1);
      const section = (Object.entries(SECTION_SLUGS) as [AjustesSection, string][]).find(([, s]) => s === slug)?.[0];
      return section ? { tab, section } : null;
    }
  }
  return null;
}

export function routePath(route: AppRoute): string {
  const base = TAB_PATHS[route.tab];
  return route.tab === 'ajustes' && route.section ? `${base}/${SECTION_SLUGS[route.section]}` : base;
}

/** The screen to open now. Coming back from Google's Gmail consent (?gmail=…) opens the bank-email settings. */
export function currentRoute(location: Location = window.location): AppRoute | null {
  if (gmailReturnResult(location.search)) return { tab: 'ajustes', section: 'correos' };
  return parseRoute(location.pathname);
}

/** Steps above Inicio: 0 on Inicio, 1 on a tab, 2 on a section opened from the Ajustes list. */
function depthOf(route: AppRoute, stacked: boolean): number {
  if (route.tab === 'dashboard') return 0;
  return route.section && stacked ? 2 : 1;
}

interface RouteState { flowtDepth?: number }

function stateDepth(): number | undefined {
  const depth = (window.history.state as RouteState | null)?.flowtDepth;
  return typeof depth === 'number' ? depth : undefined;
}

/** True when there is no earlier app screen to go back to (Android leaves the app there). */
export function atFirstScreen(): boolean {
  return stateDepth() === 0;
}

/** The query and hash, without one-off return markers such as ?gmail=… (for steps added underneath). */
function suffix(keepAll: boolean): string {
  const { search, hash } = window.location;
  if (keepAll) return `${search}${hash}`;
  const params = new URLSearchParams(search);
  params.delete('gmail');
  const qs = params.toString();
  return qs ? `?${qs}` : '';
}

function write(path: string, depth: number, mode: 'push' | 'replace', tail = suffix(true)): void {
  const state: RouteState = { ...(window.history.state as object | null ?? {}), flowtDepth: depth };
  const url = `${path}${tail}`;
  if (mode === 'push') window.history.pushState(state, '', url);
  else window.history.replaceState(state, '', url);
}

/**
 * Builds the steps under the current screen when the app opens on one directly (a reload,
 * a link, the return from Google), so back still goes to Inicio first. Returns that screen.
 */
export function ensureRouteHistory(): AppRoute | null {
  const route = currentRoute();
  if (!route || stateDepth() !== undefined) return route;
  const target = depthOf(route, true);
  const final = routePath(route);
  if (target === 0) {
    write(final, 0, 'replace');
    return route;
  }
  const full = suffix(true);
  const below = suffix(false);
  write(routePath(HOME), 0, 'replace', below);
  if (target === 2) write(routePath({ tab: route.tab, section: null }), 1, 'push', below);
  write(final, target, 'push', full);
  return route;
}

let pendingReplace: { path: string; depth: number } | null = null;
let pendingTimer: ReturnType<typeof setTimeout> | undefined;
// A screen asked for while unwinding (two quick taps): applied once the unwind lands.
let queued: { route: AppRoute; stacked: boolean } | null = null;
const listeners = new Set<(route: AppRoute) => void>();

function finishUnwind(): void {
  // We stepped back on purpose to unwind; now land on the screen that was asked for.
  const { path, depth } = pendingReplace!;
  pendingReplace = null;
  clearTimeout(pendingTimer);
  if (window.location.pathname !== path || stateDepth() !== depth) write(path, depth, 'replace');
  if (queued) {
    const { route, stacked } = queued;
    queued = null;
    navigateTo(route, { stacked });
  }
}

function onPopState(): void {
  if (pendingReplace) {
    finishUnwind();
    return;
  }
  const route = currentRoute();
  if (route) listeners.forEach(listener => listener(route));
}

// Always listening, so an unwind finishes even if the screen that asked for it is gone.
if (typeof window !== 'undefined') window.addEventListener('popstate', onPopState);

/** Calls `listener` when back/forward moves to another app screen. Returns the unsubscribe. */
export function onRouteChange(listener: (route: AppRoute) => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/**
 * Points the address bar at `route` after the app has shown it. `stacked` makes an Ajustes
 * section a step of its own (the phone's list → section); otherwise it replaces the tab's step.
 */
export function navigateTo(route: AppRoute, { stacked = false }: { stacked?: boolean } = {}): void {
  if (pendingReplace) {
    queued = { route, stacked };
    return;
  }
  const path = routePath(route);
  const target = depthOf(route, stacked);
  const depth = stateDepth() ?? 0;
  if (path === (window.location.pathname.replace(/\/+$/, '') || '/')) {
    if (stateDepth() === undefined) write(path, target, 'replace');
    return;
  }
  if (target < depth) {
    pendingReplace = { path, depth: target };
    // If the browser never steps back, the address is still corrected.
    pendingTimer = setTimeout(() => { if (pendingReplace) finishUnwind(); }, 1000);
    window.history.go(target - depth);
  } else if (target === depth) {
    write(path, target, 'replace');
  } else {
    if (target === 2 && depth === 0) write(routePath({ tab: route.tab, section: null }), 1, 'push', suffix(false));
    write(path, target, 'push');
  }
}

/** Test hook: forget a pending unwind. */
export function resetRouteForTests(): void {
  pendingReplace = null;
  queued = null;
  clearTimeout(pendingTimer);
}
