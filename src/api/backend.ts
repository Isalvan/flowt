/**
 * Where Flowt reads and writes its data.
 *
 * - `firestore` (default): the current Firebase project. The app people use every day.
 * - `api`: aether-backend's REST API (Laravel + Sanctum session cookies).
 *
 * The choice is fixed when the app loads, so hooks and providers can be picked once at
 * module level. Order: `localStorage['flowt:data-backend']` (to try the API in a browser
 * without rebuilding), then `VITE_DATA_BACKEND`, then Firestore.
 * `?backend=api` or `?backend=firestore` in the URL stores the choice and reloads clean.
 */
export type DataBackend = 'firestore' | 'api';

export const DATA_BACKEND_STORAGE_KEY = 'flowt:data-backend';

const isBackend = (value: unknown): value is DataBackend => value === 'firestore' || value === 'api';

export function resolveDataBackend(
  env: string | undefined = import.meta.env.VITE_DATA_BACKEND,
  storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null = typeof localStorage === 'undefined' ? null : localStorage,
  search: string = typeof window === 'undefined' ? '' : window.location.search,
): DataBackend {
  try {
    const requested = new URLSearchParams(search).get('backend');
    if (isBackend(requested)) storage?.setItem(DATA_BACKEND_STORAGE_KEY, requested);
    else if (requested === 'default') storage?.removeItem(DATA_BACKEND_STORAGE_KEY);
    const stored = storage?.getItem(DATA_BACKEND_STORAGE_KEY);
    if (isBackend(stored)) return stored;
  } catch { /* Storage can be unavailable (private mode): fall back to the build setting. */ }
  return isBackend(env) ? env : 'firestore';
}

export const DATA_BACKEND: DataBackend = resolveDataBackend();
export const isApiBackend = DATA_BACKEND === 'api';

/**
 * Aether Hub link from the build (VITE_AETHER_HUB_URL). In API mode the backend's catalog
 * (application `aether-hub`) wins once there is a session; see useApiSession().hubUrl.
 */
export const BUILD_HUB_URL: string | null = (import.meta.env.VITE_AETHER_HUB_URL ?? '').trim() || null;
