import { useCallback, useEffect, useRef, useState } from 'react';
import { useApiSession, startApiSession } from '../../api/session';
import { affects, onResourceChanged } from '../../api/realtime';
import { usePrivacy } from '../PrivacyContext';

/**
 * One API resource for a provider: loaded when signed in and unlocked, refetched when a
 * notice says it changed, and emptied when locked or signed out.
 */
export function useApiResource<T>(resource: string, fetcher: () => Promise<T>, empty: T, enabled = true) {
  const { isLocked } = usePrivacy();
  const session = useApiSession();
  const active = enabled && session.status === 'signed-in' && !isLocked;
  const [value, setValue] = useState<T>(empty);
  const emptyRef = useRef(empty);
  const fetchRef = useRef(fetcher);
  useEffect(() => { fetchRef.current = fetcher; });
  const generation = useRef(0);

  const reload = useCallback(async () => {
    const gen = ++generation.current;
    try {
      const next = await fetchRef.current();
      if (gen === generation.current) setValue(next);
    } catch (error) {
      console.error(`Flowt API (${resource}):`, error);
    }
  }, [resource]);

  useEffect(() => { if (enabled) startApiSession(); }, [enabled]);

  useEffect(() => {
    if (!active) {
      generation.current++;
      setValue(emptyRef.current);
      return;
    }
    void reload();
    return onResourceChanged(event => { if (affects(event, resource)) void reload(); });
  }, [active, reload, resource]);

  return { value, setValue, reload, active, userId: session.user?.id ?? null };
}
