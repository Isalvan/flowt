import { useCallback, useEffect, useRef, useState } from 'react';
import { getApiSession, useApiSession, startApiSession } from '../../api/session';
import { affects, onResourceChanged } from '../../api/realtime';
import { usePrivacy } from '../PrivacyContext';

/**
 * One API resource for a provider: loaded when signed in and unlocked, refetched when a
 * notice says it changed, and emptied when locked, signed out, or switched to another account.
 */
export function useApiResource<T>(resource: string, fetcher: () => Promise<T>, empty: T, enabled = true) {
  const { isLocked } = usePrivacy();
  const session = useApiSession();
  const userId = session.status === 'signed-in' ? session.user?.id ?? null : null;
  const active = enabled && userId !== null && !isLocked;
  const [value, setValue] = useState<T>(empty);
  const emptyRef = useRef(empty);
  const fetchRef = useRef(fetcher);
  useEffect(() => { fetchRef.current = fetcher; });
  const generation = useRef(0);
  const lastUserId = useRef<string | null>(null);

  const reload = useCallback(async () => {
    const gen = ++generation.current;
    const expectedUserId = userId;
    try {
      const next = await fetchRef.current();
      if (
        gen === generation.current
        && expectedUserId !== null
        && getApiSession().status === 'signed-in'
        && getApiSession().user?.id === expectedUserId
      ) {
        setValue(next);
      }
    } catch (error) {
      console.error(`Flowt API (${resource}):`, error);
    }
  }, [resource, userId]);

  useEffect(() => { if (enabled) startApiSession(); }, [enabled]);

  useEffect(() => {
    const userChanged = lastUserId.current !== userId;
    lastUserId.current = userId;
    if (!active || userChanged) {
      generation.current++;
      setValue(emptyRef.current);
    }
    if (!active) return;
    void reload();
    return onResourceChanged(event => {
      if (affects(event, resource) && getApiSession().status === 'signed-in' && getApiSession().user?.id === userId) {
        void reload();
      }
    });
  }, [active, userId, reload, resource]);

  return { value, setValue, reload, active, userId };
}
