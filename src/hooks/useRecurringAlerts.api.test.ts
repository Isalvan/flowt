import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const post = vi.fn();
vi.mock('../api/backend', () => ({ isApiBackend: true }));
vi.mock('../api/client', () => ({
  api: { post: (...args: unknown[]) => post(...args) },
  ApiError: class ApiError extends Error {},
  onUnauthorized: () => () => {},
  setBeforeCsrfRetry: () => () => {},
}));

import { useRecurringAlerts } from './useRecurringAlerts';
import { resetApiSessionForTests } from '../api/session';
import type { ApiUser } from '../api/types';
import type { Movimiento } from '../types';

const makeUser = (id: string, firebaseUid?: string | null): ApiUser => ({
  id, name: `Usuario ${id}`, email: `${id}@example.com`, status: 'active', role: 'user',
  has_password: true, google_linked: false,
  ...(firebaseUid !== undefined ? { firebase_uid: firebaseUid } : {}),
  preferences: { locale: 'es', timezone: 'Europe/Madrid', theme: 'system' },
});

const recurringMovements = (concept: string): Movimiento[] => [2, 1, 0].map(offset => {
  const date = new Date();
  date.setDate(1);
  date.setMonth(date.getMonth() - offset);
  return { id: `${concept}-${offset}`, tipo: 'gasto', concepto: concept, importe: 19.99, fecha_operacion: date };
});

beforeEach(() => {
  localStorage.clear();
  post.mockReset();
  resetApiSessionForTests();
});

afterEach(() => {
  cleanup();
  resetApiSessionForTests();
});

describe('useRecurringAlerts in API mode', () => {
  it('does not copy dismissals from other accounts when firebase_uid is unknown, and migrates only the linked Firebase UID once known', async () => {
    localStorage.setItem('flowt:recurring-dismissed:fb-a', JSON.stringify(['new:gimnasio a']));
    localStorage.setItem('flowt:recurring-dismissed:fb-b', JSON.stringify(['new:gimnasio b']));
    localStorage.setItem('flowt:recurring-dismissed:demo', JSON.stringify(['new:gimnasio b']));

    const movements = [...recurringMovements('Gimnasio A'), ...recurringMovements('Gimnasio B')];

    // Account without firebase_uid: must not copy fb-a, fb-b, or demo, and leaves migration pending.
    resetApiSessionForTests({ status: 'signed-in', user: makeUser('api-a') });
    const { result } = renderHook(() => useRecurringAlerts(movements, [], 'api-a'));
    await act(async () => {});

    expect(result.current.candidates.map(c => c.key)).toEqual(expect.arrayContaining(['gimnasio a', 'gimnasio b']));
    expect(localStorage.getItem('flowt:recurring-dismissed:api-a')).toBeNull();
    expect(localStorage.getItem('flowt:recurring-dismissed-migrated:api-a')).toBeNull();
    expect(post).not.toHaveBeenCalled();

    // Once the session exposes the linked firebase_uid ('fb-a'), only fb-a's dismissals migrate.
    act(() => {
      resetApiSessionForTests({ status: 'signed-in', user: makeUser('api-a', 'fb-a') });
    });

    await waitFor(() => expect(localStorage.getItem('flowt:recurring-dismissed-migrated:api-a')).toBe('1'));
    expect(JSON.parse(localStorage.getItem('flowt:recurring-dismissed:api-a')!)).toEqual(['new:gimnasio a']);
    expect(result.current.candidates.map(c => c.key)).toEqual(['gimnasio b']);
  });
});
