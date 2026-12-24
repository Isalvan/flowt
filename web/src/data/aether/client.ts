/**
 * HTTP client for aether-backend: first-party Sanctum session (cookies), not tokens.
 *
 * - Every request goes with `credentials: 'include'` and `Accept: application/json`.
 * - Before the first write it asks for `/sanctum/csrf-cookie` and then sends the
 *   `XSRF-TOKEN` cookie back (URL-decoded) as `X-XSRF-TOKEN`. A 419 (expired token)
 *   refreshes the cookie and retries once.
 * - In development the Vite proxy forwards `/api`, `/sanctum` and `/broadcasting`, so
 *   the base URL stays empty and everything is same-origin. `VITE_API_BASE_URL` points
 *   to another origin (it then has to be in the backend's SANCTUM_STATEFUL_DOMAINS and
 *   CORS_ALLOWED_ORIGINS).
 */
export const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/$/, '');

export class ApiError extends Error {
  readonly status: number;
  readonly errors: Record<string, string[]>;
  readonly body: unknown;

  constructor(status: number, message: string, errors: Record<string, string[]> = {}, body: unknown = null) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.errors = errors;
    this.body = body;
  }

  /** First validation message, or the general one: what the user should read. */
  get userMessage(): string {
    const first = Object.values(this.errors).flat()[0];
    return first || this.message;
  }
}

/** Nombre de la cookie CSRF del backend (SESSION_XSRF_COOKIE): el sandbox usa otro para no pisar la de prod en .aetherhub.es. */
export const XSRF_COOKIE_NAME = import.meta.env.VITE_XSRF_COOKIE_NAME || 'XSRF-TOKEN';

export const readXsrfCookie = (cookies: string = typeof document === 'undefined' ? '' : document.cookie, name: string = XSRF_COOKIE_NAME): string | null => {
  const match = cookies.split(/;\s*/).find(part => part.startsWith(`${name}=`));
  if (!match) return null;
  try { return decodeURIComponent(match.slice(name.length + 1)); }
  catch { return null; }
};

let csrfRequest: Promise<void> | null = null;

export function ensureCsrfCookie(force = false): Promise<void> {
  if (!force && readXsrfCookie()) return Promise.resolve();
  if (!csrfRequest || force) {
    csrfRequest = fetch(`${API_BASE_URL}/sanctum/csrf-cookie`, { credentials: 'include', headers: { Accept: 'application/json' } })
      .then(response => {
        if (!response.ok) throw new ApiError(response.status, 'No se pudo preparar la sesión con el servidor.');
      })
      .finally(() => { csrfRequest = null; });
  }
  return csrfRequest;
}

type Query = Record<string, string | number | boolean | null | undefined>;

export interface RequestOptions {
  query?: Query;
  body?: unknown;
  signal?: AbortSignal;
}

export const buildUrl = (path: string, query?: Query): string => {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query ?? {})) {
    if (value === undefined || value === null || value === '') continue;
    params.set(key, String(value));
  }
  const qs = params.toString();
  return `${API_BASE_URL}${path}${qs ? `?${qs}` : ''}`;
};

/** Listeners for "the session is gone or expired" (401/419), so the app can revalidate `/auth/me`. */
const unauthorizedListeners = new Set<(status: 401 | 419, path: string) => void>();
export const onUnauthorized = (listener: (status: 401 | 419, path: string) => void): (() => void) => {
  unauthorizedListeners.add(listener);
  return () => unauthorizedListeners.delete(listener);
};

/** Listeners for 403 answers: access to the app may have just been removed. */
const forbiddenListeners = new Set<(path: string) => void>();
export const onForbidden = (listener: (path: string) => void): (() => void) => {
  forbiddenListeners.add(listener);
  return () => forbiddenListeners.delete(listener);
};
export const notifyForbidden = (path: string): void => { forbiddenListeners.forEach(listener => listener(path)); };

/** Optional check before retrying a write after a 419: return false to abort the retry (e.g. account switched). */
type BeforeCsrfRetry = (path: string) => Promise<boolean> | boolean;
let beforeCsrfRetry: BeforeCsrfRetry | null = null;
export const setBeforeCsrfRetry = (handler: BeforeCsrfRetry | null): (() => void) => {
  beforeCsrfRetry = handler;
  return () => { if (beforeCsrfRetry === handler) beforeCsrfRetry = null; };
};

/** Listeners for every successful write, so screens can refetch without websockets. */
const writeListeners = new Set<(path: string) => void>();
export const onApiWrite = (listener: (path: string) => void): (() => void) => {
  writeListeners.add(listener);
  return () => writeListeners.delete(listener);
};

async function parse(response: Response): Promise<unknown> {
  if (response.status === 204) return null;
  const text = await response.text();
  if (!text) return null;
  try { return JSON.parse(text); }
  catch { return text; }
}

const defaultMessage = (status: number): string => {
  if (status === 401) return 'Tu sesión ha caducado. Vuelve a iniciar sesión.';
  if (status === 403) return 'Flowt no está activado para tu cuenta.';
  if (status === 404) return 'No se ha encontrado.';
  if (status === 409) return 'No se puede hacer ahora: hay datos que lo impiden.';
  if (status === 419) return 'La sesión ha caducado. Recarga la página.';
  if (status === 423) return 'Bloqueado temporalmente por demasiados intentos.';
  if (status === 429) return 'Demasiadas solicitudes. Espera un momento.';
  if (status >= 500) return 'El servidor ha fallado. Inténtalo de nuevo.';
  return 'No se ha podido completar la operación.';
};

export async function apiRequest<T = unknown>(method: string, path: string, options: RequestOptions = {}, retried = false): Promise<T> {
  const write = method !== 'GET' && method !== 'HEAD';
  if (write) await ensureCsrfCookie();
  const headers: Record<string, string> = { Accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest' };
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';
  const xsrf = write ? readXsrfCookie() : null;
  if (xsrf) headers['X-XSRF-TOKEN'] = xsrf;

  let response: Response;
  try {
    response = await fetch(buildUrl(path, options.query), {
      method,
      credentials: 'include',
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      signal: options.signal,
    });
  } catch (cause) {
    if ((cause as Error)?.name === 'AbortError') throw cause;
    throw new ApiError(0, 'No se pudo conectar con el servidor de Flowt.');
  }

  if (response.status === 419 && write && !retried) {
    if (beforeCsrfRetry && !(await beforeCsrfRetry(path))) {
      const body = await parse(response);
      const data = (body && typeof body === 'object' ? body : {}) as { message?: unknown; errors?: unknown };
      const errors = data.errors && typeof data.errors === 'object' ? data.errors as Record<string, string[]> : {};
      const message = typeof data.message === 'string' && data.message ? data.message : defaultMessage(419);
      throw new ApiError(419, message, errors, body);
    }
    await ensureCsrfCookie(true);
    return apiRequest<T>(method, path, options, true);
  }

  const body = await parse(response);
  if (!response.ok) {
    const data = (body && typeof body === 'object' ? body : {}) as { message?: unknown; errors?: unknown };
    const errors = data.errors && typeof data.errors === 'object' ? data.errors as Record<string, string[]> : {};
    // El 429 de Laravel llega en inglés y sin decir cuánto hay que esperar.
    const wait = Number(response.headers.get('Retry-After'));
    const message = response.status === 429 ? (wait > 0 ? `Demasiadas solicitudes. Espera ${wait} segundos y vuelve a intentarlo.` : defaultMessage(429))
      : typeof data.message === 'string' && data.message ? data.message : defaultMessage(response.status);
    if (response.status === 401 || response.status === 419) {
      unauthorizedListeners.forEach(listener => listener(response.status as 401 | 419, path));
    }
    if (response.status === 403) notifyForbidden(path);
    throw new ApiError(response.status, message, errors, body);
  }
  if (write) writeListeners.forEach(listener => listener(path));
  return body as T;
}

export const api = {
  get: <T>(path: string, query?: Query, signal?: AbortSignal) => apiRequest<T>('GET', path, { query, signal }),
  post: <T>(path: string, body?: unknown) => apiRequest<T>('POST', path, { body: body ?? {} }),
  put: <T>(path: string, body?: unknown) => apiRequest<T>('PUT', path, { body: body ?? {} }),
  patch: <T>(path: string, body?: unknown) => apiRequest<T>('PATCH', path, { body: body ?? {} }),
  delete: <T>(path: string, body?: unknown) => apiRequest<T>('DELETE', path, body === undefined ? {} : { body }),
};

export interface Paginated<T> {
  data: T[];
  meta?: { current_page: number; last_page: number; per_page: number; total: number };
}

/** Walks every page of a paginated listing (bounded, so a bad `meta` cannot loop for ever). */
export async function getAllPages<T>(path: string, query: Query = {}, maxPages = 50, signal?: AbortSignal): Promise<T[]> {
  const items: T[] = [];
  for (let page = 1; page <= maxPages; page++) {
    const result = await api.get<Paginated<T>>(path, { ...query, page }, signal);
    items.push(...result.data);
    if (!result.meta || result.meta.current_page >= result.meta.last_page) break;
  }
  return items;
}

/** Envío multipart (imágenes): misma sesión y CSRF que `apiRequest`, sin Content-Type propio. */
export async function apiUpload<T>(path: string, form: FormData): Promise<T> {
  await ensureCsrfCookie();
  const xsrf = readXsrfCookie();
  let response: Response;
  try {
    response = await fetch(buildUrl(path), {
      method: 'POST', credentials: 'include', body: form,
      headers: { Accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest', ...(xsrf ? { 'X-XSRF-TOKEN': xsrf } : {}) },
    });
  } catch {
    throw new ApiError(0, 'No se pudo conectar con el servidor de Flowt.');
  }
  const body = await parse(response);
  if (!response.ok) {
    const data = (body && typeof body === 'object' ? body : {}) as { message?: unknown; errors?: unknown };
    const errors = data.errors && typeof data.errors === 'object' ? data.errors as Record<string, string[]> : {};
    throw new ApiError(response.status, typeof data.message === 'string' && data.message ? data.message : defaultMessage(response.status), errors, body);
  }
  return body as T;
}
