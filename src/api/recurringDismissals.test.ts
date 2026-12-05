import { beforeEach, describe, expect, it, vi } from 'vitest';

const post = vi.fn();
vi.mock('./client', () => ({ api: { post: (...args: unknown[]) => post(...args) } }));

import { migrateRecurringDismissals } from './recurringDismissals';

describe('migrateRecurringDismissals', () => {
  beforeEach(() => { localStorage.clear(); post.mockReset(); });

  it('copies only the linked Firebase user dismissals and translates price ids once', async () => {
    localStorage.setItem('flowt:recurring-dismissed:firebase-uid', JSON.stringify(['new:netflix', 'price:sub1:mov1', 'price:sub2:mov9']));
    localStorage.setItem('flowt:recurring-dismissed:other-firebase-uid', JSON.stringify(['new:spotify', 'price:sub3:mov3']));
    localStorage.setItem('flowt:recurring-dismissed:other-api-user', JSON.stringify(['new:hbo']));
    localStorage.setItem('flowt:recurring-dismissed:demo', JSON.stringify(['new:prime']));
    post.mockImplementation(async (_path: string, body: { entity: string }) => ({
      data: body.entity === 'suscripciones' ? { sub1: 'uuid-s1', sub2: 'uuid-s2' } : { mov1: 'uuid-m1' },
    }));
    expect(await migrateRecurringDismissals('api-user', 'firebase-uid')).toBe(true);
    expect(JSON.parse(localStorage.getItem('flowt:recurring-dismissed:api-user')!)).toEqual(['new:netflix', 'price:uuid-s1:uuid-m1']);
    expect(post).toHaveBeenCalledWith('/api/v1/flowt/imported-ids', { entity: 'suscripciones', ids: ['sub1', 'sub2'] });
    expect(post).toHaveBeenCalledWith('/api/v1/flowt/imported-ids', { entity: 'movimientos', ids: ['mov1', 'mov9'] });
    expect(await migrateRecurringDismissals('api-user', 'firebase-uid')).toBe(false);
    expect(post).toHaveBeenCalledTimes(2);
  });

  it('does not migrate and leaves migration pending when the linked Firebase UID is unknown', async () => {
    localStorage.setItem('flowt:recurring-dismissed:firebase-uid', JSON.stringify(['new:netflix']));
    expect(await migrateRecurringDismissals('api-user')).toBe(false);
    expect(await migrateRecurringDismissals('api-user', null)).toBe(false);
    expect(await migrateRecurringDismissals('api-user', '   ')).toBe(false);
    expect(localStorage.getItem('flowt:recurring-dismissed:api-user')).toBeNull();
    expect(localStorage.getItem('flowt:recurring-dismissed-migrated:api-user')).toBeNull();
    expect(post).not.toHaveBeenCalled();

    // Once the linked Firebase UID is known, the pending migration runs.
    expect(await migrateRecurringDismissals('api-user', 'firebase-uid')).toBe(true);
    expect(JSON.parse(localStorage.getItem('flowt:recurring-dismissed:api-user')!)).toEqual(['new:netflix']);
    expect(localStorage.getItem('flowt:recurring-dismissed-migrated:api-user')).toBe('1');
  });

  it('marks as done when there is nothing to copy and retries after a failure', async () => {
    expect(await migrateRecurringDismissals('u', 'old')).toBe(false);
    expect(localStorage.getItem('flowt:recurring-dismissed-migrated:u')).toBe('1');
    localStorage.clear();
    localStorage.setItem('flowt:recurring-dismissed:old', JSON.stringify(['price:a:b']));
    post.mockRejectedValue(new Error('offline'));
    await expect(migrateRecurringDismissals('u', 'old')).rejects.toThrow();
    expect(localStorage.getItem('flowt:recurring-dismissed-migrated:u')).toBeNull();
  });
});
