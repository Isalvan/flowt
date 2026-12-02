import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { apiReviewRequest, categoryWalletsByKey, setCategoryWallet, type ApiReviewConfiguration } from './reviews';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const config: ApiReviewConfiguration = {
  configuration: { revision: 3, category_wallets: { 'c-food': 'w-food', 'c-dog': 'w-dog' } },
  categories: [
    { id: 'c-food', code: 'alimentacion', label: 'Alimentación', kind: 'expense' },
    { id: 'c-dog', code: null, label: 'Perro', kind: 'expense' },
  ],
};
let calls: { method: string; url: string; body: unknown }[] = [];

beforeEach(() => {
  calls = [];
  document.cookie = 'XSRF-TOKEN=t; path=/';
  vi.stubGlobal('fetch', vi.fn(async (input: string, init: RequestInit = {}) => {
    const method = init.method ?? 'GET';
    const url = String(input);
    calls.push({ method, url, body: init.body ? JSON.parse(String(init.body)) : undefined });
    const path = url.split('?')[0];
    if (path === '/api/v1/flowt/reviews/configuration') return json({ data: config });
    if (path === '/api/v1/flowt/reviews/category-wallets/c-food') return json({ data: { category_wallets: { 'c-dog': 'w-dog' }, revision: 4 } });
    if (path === '/api/v1/flowt/reviews/history') return json({ data: { next_cursor: 'r2', items: [{
      id: 'r1', transaction_id: 't1', reason: 'Correo del banco', created_at: '2026-11-29T10:00:00Z', reverted: false,
      effects: { t1: { before: { concept: 'COMPRA 123', category_id: null, wallet_id: 'w-main' }, after: { concept: 'Mercadona', category_id: 'c-food', wallet_id: 'w-food' } } },
    }] } });
    if (path === '/api/v1/flowt/reviews/questions') return json({ data: {
      items: [{ id: 'q1', question: '¿Es la cuota del gimnasio?', transaction_ids: ['t1', 't2'], state: 'open', created_at: '2026-11-29T10:00:00Z' }],
      errors: [{ job_id: 'j1', transaction_id: 't3', last_error: 'Sin evidencia', state: 'needs_user_input' }],
    } });
    if (path === '/api/v1/flowt/reviews/r1/revert') return json({ data: { review_id: 'r1', reverted: true } });
    if (path === '/api/v1/flowt/reviews/questions/answer') return json({ data: { question_id: 'q1', state: 'resolved' } });
    return json({ message: 'no mock' }, 404);
  }));
});
afterEach(() => { vi.unstubAllGlobals(); });

describe('automatic review on aether-backend', () => {
  it('keys category → wallet rules by catalog code, custom ones by id', async () => {
    expect(categoryWalletsByKey(config)).toEqual({ alimentacion: 'w-food', 'c-dog': 'w-dog' });
    expect(await setCategoryWallet('alimentacion', '')).toEqual({ 'c-dog': 'w-dog' });
    expect(calls.find(c => c.method === 'PUT')).toMatchObject({ url: '/api/v1/flowt/reviews/category-wallets/c-food', body: { wallet_id: null } });
    await expect(setCategoryWallet('desconocida', 'w')).rejects.toThrow(/categoría/);
  });

  it('answers history and questions in the review service shapes', async () => {
    const history = await apiReviewRequest('history', { limit: 20, cursor: 'r0' }) as { items: unknown[]; next_cursor: string };
    expect(calls.some(c => c.url === '/api/v1/flowt/reviews/history?limit=20&cursor=r0')).toBe(true);
    expect(history).toEqual({ next_cursor: 'r2', items: [{
      id: 'r1', movement_id: 't1', reason: 'Correo del banco', created_at: '2026-11-29T10:00:00Z', reverted: false,
      effects: { t1: { before: { concepto: 'COMPRA 123', categoria: null, hucha_id: 'w-main' }, after: { concepto: 'Mercadona', categoria: 'alimentacion', hucha_id: 'w-food' } } },
    }] });
    expect(await apiReviewRequest('questions', {})).toEqual({
      items: [{ id: 'q1', question: '¿Es la cuota del gimnasio?', movement_ids: ['t1', 't2'], state: 'open' }],
      errors: [{ id: 'j1', movement_id: 't3', last_error: 'Sin evidencia' }],
    });
  });

  it('reverts and answers through the backend routes', async () => {
    await apiReviewRequest('revert', { review_id: 'r1' });
    await apiReviewRequest('answer', { question_id: 'q1', answer: 'Sí' });
    expect(calls.filter(c => c.method === 'POST').map(c => [c.url, c.body])).toEqual([
      ['/api/v1/flowt/reviews/r1/revert', {}],
      ['/api/v1/flowt/reviews/questions/answer', { question_id: 'q1', answer: 'Sí' }],
    ]);
  });
});
