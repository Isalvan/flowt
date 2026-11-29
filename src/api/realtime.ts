/**
 * "Something of yours changed": websocket notices from Reverb, plus the fallbacks the
 * guide asks for (window focus, and every write of our own). Listeners refetch from the
 * REST API; notices never carry amounts or concepts.
 */
import { API_BASE_URL, onApiWrite, readXsrfCookie, ensureCsrfCookie } from './client';
import type { ResourceChangedEvent } from './types';

type Listener = (event: ResourceChangedEvent) => void;
const listeners = new Set<Listener>();

export const onResourceChanged = (listener: Listener): (() => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export const emitResourceChanged = (event: ResourceChangedEvent): void => {
  listeners.forEach(listener => listener(event));
};

/** Every Flowt resource: what a full reload invalidates. */
export const ALL_FLOWT: ResourceChangedEvent = { app: 'flowt', resource: '*', action: 'refresh', ids: [] };

/** Which local caches an event touches. A transaction also moves wallet and bank balances. */
export function affects(event: ResourceChangedEvent, resource: string): boolean {
  if (event.app !== 'flowt' && event.resource !== 'notifications') return false;
  if (event.resource === '*' || event.resource === resource) return true;
  if (event.resource === 'transactions' && (resource === 'wallets' || resource === 'banks')) return true;
  if (event.resource === 'bank_emails' && resource === 'transactions') return true;
  return false;
}

let disconnect: (() => void) | null = null;

/** Opens the private channel `users.{id}`. Failing to connect is fine: focus and writes still refetch. */
export async function connectRealtime(userId: string): Promise<() => void> {
  disconnect?.();
  let closed = false;
  const offWrite = onApiWrite(() => emitResourceChanged(ALL_FLOWT));
  const onFocus = () => emitResourceChanged(ALL_FLOWT);
  window.addEventListener('focus', onFocus);
  let leave: () => void = () => {};

  const key = import.meta.env.VITE_REVERB_APP_KEY;
  if (key) {
    try {
      const [{ default: Echo }, { default: Pusher }] = await Promise.all([import('laravel-echo'), import('pusher-js')]);
      await ensureCsrfCookie();
      if (!closed) {
        const scheme = import.meta.env.VITE_REVERB_SCHEME ?? (window.location.protocol === 'https:' ? 'https' : 'http');
        const port = Number(import.meta.env.VITE_REVERB_PORT ?? (scheme === 'https' ? 443 : 6001));
        const echo = new Echo({
          broadcaster: 'reverb',
          key,
          Pusher,
          wsHost: import.meta.env.VITE_REVERB_HOST ?? window.location.hostname,
          wsPort: port,
          wssPort: port,
          forceTLS: scheme === 'https',
          enabledTransports: ['ws', 'wss'],
          authEndpoint: `${API_BASE_URL}/broadcasting/auth`,
          auth: { headers: { 'X-XSRF-TOKEN': readXsrfCookie() ?? '', Accept: 'application/json' } },
        });
        echo.private(`users.${userId}`).listen('.resource.changed', (event: ResourceChangedEvent) => emitResourceChanged(event));
        leave = () => { echo.leave(`users.${userId}`); echo.disconnect(); };
      }
    } catch (error) {
      console.warn('Tiempo real no disponible; se recargará al volver a la ventana y tras cada cambio.', error);
    }
  }

  const close = () => {
    closed = true;
    offWrite();
    window.removeEventListener('focus', onFocus);
    leave();
    if (disconnect === close) disconnect = null;
  };
  disconnect = close;
  return close;
}
