import { describe, expect, it } from 'vitest';
import { DATA_BACKEND_STORAGE_KEY, resolveDataBackend } from './backend';

const storage = (initial: Record<string, string> = {}) => {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => { data.set(key, value); },
    removeItem: (key: string) => { data.delete(key); },
  };
};

describe('resolveDataBackend', () => {
  it('uses Firestore unless something says otherwise', () => {
    expect(resolveDataBackend(undefined, storage(), '')).toBe('firestore');
    expect(resolveDataBackend('nonsense', storage(), '')).toBe('firestore');
  });

  it('follows the build setting', () => {
    expect(resolveDataBackend('api', storage(), '')).toBe('api');
  });

  it('lets the browser override the build, and remembers ?backend=', () => {
    const s = storage();
    expect(resolveDataBackend('firestore', s, '?backend=api')).toBe('api');
    expect(s.data.get(DATA_BACKEND_STORAGE_KEY)).toBe('api');
    expect(resolveDataBackend('firestore', s, '')).toBe('api');
    expect(resolveDataBackend('api', s, '?backend=default')).toBe('api');
    expect(s.data.has(DATA_BACKEND_STORAGE_KEY)).toBe(false);
    expect(resolveDataBackend('firestore', storage({ [DATA_BACKEND_STORAGE_KEY]: 'firestore' }), '')).toBe('firestore');
  });

  it('survives storage that throws', () => {
    const broken = { getItem: () => { throw new Error('denied'); }, setItem: () => { throw new Error('denied'); }, removeItem: () => {} };
    expect(resolveDataBackend('api', broken, '?backend=firestore')).toBe('api');
  });
});
