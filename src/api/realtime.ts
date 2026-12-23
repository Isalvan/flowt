/**
 * "Something of yours changed": websocket notices from Reverb, plus the fallbacks the
 * guide asks for (window focus, and every write of our own). Listeners refetch from the
 * REST API; notices never carry amounts or concepts.
 */
import { API_BASE_URL, onApiWrite, onForbidden, readXsrfCookie, ensureCsrfCookie } from './client';
import { checkApiAccess, isApiSessionActive, revalidateApiSession } from './session';
import type { ResourceChangedEvent } from './types';

type ChannelAuthCallback = (error: Error | null, data: { auth: string; channel_data?: string } | null) => void;

/** Autoriza un canal privado de Reverb con la sesión de la cuenta (cookies) y el token CSRF del momento. */
export async function authorizeChannel({ socketId, channelName }: { socketId: string; channelName: string }, callback: ChannelAuthCallback, retried = false): Promise<void> {
  try {
    await ensureCsrfCookie(retried);
    const response = await fetch(`${API_BASE_URL}/broadcasting/auth`, {
      method: 'POST',
      credentials: 'include',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json', 'X-XSRF-TOKEN': readXsrfCookie() ?? '' },
      body: JSON.stringify({ socket_id: socketId, channel_name: channelName }),
    });
    if (response.status === 419 && !retried) {
      if (isApiSessionActive() && (await revalidateApiSession({ fromAuthError: true })) !== 'same') {
        throw new Error(`No se pudo autorizar el canal (${response.status}).`);
      }
      return authorizeChannel({ socketId, channelName }, callback, true);
    }
    if ((response.status === 401 || response.status === 419) && isApiSessionActive()) {
      void revalidateApiSession({ fromAuthError: true });
    }
    if (!response.ok) throw new Error(`No se pudo autorizar el canal (${response.status}).`);
    callback(null, await response.json());
  } catch (error) {
    callback(error instanceof Error ? error : new Error(String(error)), null);
  }
}

type Listener = (event: ResourceChangedEvent) => void;
const listeners = new Set<Listener>();

export const onResourceChanged = (listener: Listener): (() => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export const emitResourceChanged = (event: ResourceChangedEvent): void => {
  // Los cambios de acceso no recargan datos: solo se comprueba si sigue teniendo Flowt.
  if (event.resource === 'access') {
    if (event.app === 'flowt') void checkApiAccess();
    return;
  }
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
  const offWrite = onApiWrite(path => {
    if (!path.startsWith('/api/v1/auth/')) emitResourceChanged(ALL_FLOWT);
  });
  // Sin websocket, la primera petición de Flowt rechazada delata que le han quitado el acceso.
  const offForbidden = onForbidden(path => {
    if (path.startsWith('/api/v1/flowt/')) void checkApiAccess();
  });
  const onFocus = () => {
    void revalidateApiSession().then(result => {
      if (!closed && result === 'same') emitResourceChanged(ALL_FLOWT);
    });
  };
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
          // La API está en otro dominio: pusher-js no envía cookies por su cuenta, así que la sesión no llegaba
          // y /broadcasting/auth respondía 419. Se autoriza con fetch y credentials: 'include'.
          channelAuthorization: { endpoint: `${API_BASE_URL}/broadcasting/auth`, transport: 'ajax', customHandler: authorizeChannel },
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
    offForbidden();
    window.removeEventListener('focus', onFocus);
    leave();
    if (disconnect === close) disconnect = null;
  };
  disconnect = close;
  return close;
}
