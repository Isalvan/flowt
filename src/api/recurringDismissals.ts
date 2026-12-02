/**
 * The «new subscription» and «price change» alerts the user dismissed live in this browser
 * (localStorage, per user), exactly as in Firestore mode. In API mode the user id and the
 * movement and subscription ids are the backend's, so the list saved under the Firebase
 * user would no longer match. The first time API mode runs here, this copies those lists to
 * the backend user, translating the Firestore ids with the import mappings of the backend.
 */
import { api } from './client';

const PREFIX = 'flowt:recurring-dismissed:';
const doneKey = (userId: string) => `flowt:recurring-dismissed-migrated:${userId}`;

const parse = (raw: string | null): string[] => {
  try {
    const value: unknown = JSON.parse(raw ?? '[]');
    return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
  } catch { return []; }
};

async function translate(entity: 'movimientos' | 'suscripciones', ids: string[]): Promise<Record<string, string>> {
  const map: Record<string, string> = {};
  for (let i = 0; i < ids.length; i += 500) {
    const response = await api.post<{ data: Record<string, string> }>('/api/v1/flowt/imported-ids', { entity, ids: ids.slice(i, i + 500) });
    Object.assign(map, response.data);
  }
  return map;
}

/** Returns true when something was copied (the caller re-reads the list). */
export async function migrateRecurringDismissals(userId: string, storage: Storage = localStorage): Promise<boolean> {
  if (!userId || storage.getItem(doneKey(userId))) return false;
  const own = PREFIX + userId;
  const legacy: string[] = [];
  for (let i = 0; i < storage.length; i += 1) {
    const key = storage.key(i);
    if (key && key.startsWith(PREFIX) && key !== own) legacy.push(...parse(storage.getItem(key)));
  }
  if (legacy.length === 0) { storage.setItem(doneKey(userId), '1'); return false; }

  const prices = legacy.map(item => /^price:([^:]+):(.+)$/.exec(item)).filter((m): m is RegExpExecArray => m !== null);
  const [subscriptions, movements] = await Promise.all([
    translate('suscripciones', [...new Set(prices.map(m => m[1]))]),
    translate('movimientos', [...new Set(prices.map(m => m[2]))]),
  ]);
  const translated = legacy.map(item => {
    const price = /^price:([^:]+):(.+)$/.exec(item);
    if (!price) return item; // «new:<service>» is keyed by the service name: valid as it is.
    const subscription = subscriptions[price[1]];
    const movement = movements[price[2]];
    return subscription && movement ? `price:${subscription}:${movement}` : null;
  }).filter((item): item is string => item !== null);

  storage.setItem(own, JSON.stringify([...new Set([...parse(storage.getItem(own)), ...translated])]));
  storage.setItem(doneKey(userId), '1');
  return true;
}
