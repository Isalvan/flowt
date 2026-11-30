import { beforeEach, describe, expect, it, vi } from 'vitest';

const post = vi.fn();
vi.mock('./client', () => ({ api: { post: (...args: unknown[]) => post(...args) } }));

import { migrateRecurringDismissals } from './recurringDismissals';

describe('migrateRecurringDismissals', () => {
  beforeEach(() => { localStorage.clear(); post.mockReset(); });

  it('copies the Firebase user dismissals and translates price ids once', async () => {
    localStorage.setItem('flowt:recurring-dismissed:firebase-uid', JSON.stringify(['new:netflix', 'price:sub1:mov1', 'price:sub2:mov9']));
    post.mockImplementation(async (_path: string, body: { entity: string }) => ({
      data: body.entity === 'suscripciones' ? { sub1: 'uuid-s1', sub2: 'uuid-s2' } : { mov1: 'uuid-m1' },
    }));
    expect(await migrateRecurringDismissals('api-user')).toBe(true);
    expect(JSON.parse(localStorage.getItem('flowt:recurring-dismissed:api-user')!)).toEqual(['new:netflix', 'price:uuid-s1:uuid-m1']);
    expect(await migrateRecurringDismissals('api-user')).toBe(false);
    expect(post).toHaveBeenCalledTimes(2);
  });

  it('marks as done when there is nothing to copy and retries after a failure', async () => {
    expect(await migrateRecurringDismissals('u')).toBe(false);
    localStorage.clear();
    localStorage.setItem('flowt:recurring-dismissed:old', JSON.stringify(['price:a:b']));
    post.mockRejectedValue(new Error('offline'));
    await expect(migrateRecurringDismissals('u')).rejects.toThrow();
    expect(localStorage.getItem('flowt:recurring-dismissed-migrated:u')).toBeNull();
  });
});
