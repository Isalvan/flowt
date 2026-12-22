/**
 * Automatic review (revisión asistida) on aether-backend, answered in the same shapes the
 * Flowt review Worker used, so ReviewHistoryView and the category → wallet settings stay as they are.
 */
import { api } from './client';
import { categoryKey } from './mappers';
import type { ApiCategory } from './types';

const F = '/api/v1/flowt';

export interface ApiReviewConfiguration {
  configuration: { revision: number; category_wallets: Record<string, string> };
  categories: Pick<ApiCategory, 'id' | 'code' | 'label' | 'kind'>[];
}

export async function getReviewConfiguration(): Promise<ApiReviewConfiguration> {
  const { data } = await api.get<{ data: ApiReviewConfiguration }>(`${F}/reviews/configuration`);
  return data;
}

/** category_wallets is keyed by category id; the screens key categories by catalog code (custom ones by id). */
export function categoryWalletsByKey(config: ApiReviewConfiguration): Record<string, string> {
  const byId = new Map(config.categories.map(c => [c.id, c]));
  return Object.fromEntries(Object.entries(config.configuration.category_wallets ?? {}).map(([id, wallet]) => {
    const category = byId.get(id);
    return [category ? categoryKey(category as ApiCategory) : id, wallet];
  }));
}

export async function setCategoryWallet(categoryKeyOrId: string, walletId: string): Promise<Record<string, string>> {
  const config = await getReviewConfiguration();
  const category = config.categories.find(c => c.id === categoryKeyOrId || c.code === categoryKeyOrId);
  if (!category) throw new Error('Elige una categoría de gasto válida.');
  const { data } = await api.put<{ data: { category_wallets: Record<string, string>; revision: number } }>(
    `${F}/reviews/category-wallets/${category.id}`, { wallet_id: walletId || null });
  return categoryWalletsByKey({ ...config, configuration: { revision: data.revision, category_wallets: data.category_wallets } });
}

/** Backend field names → the Firestore names the history screen labels. */
const FIELD_NAMES: Record<string, string> = { concept: 'concepto', category_id: 'categoria', wallet_id: 'hucha_id', subscription_id: 'suscripcion_id' };

type Effects = Record<string, { before: Record<string, unknown>; after: Record<string, unknown> }>;

function renameEffects(effects: Effects, categoryKeys: Map<string, string>): Effects {
  const rename = (values: Record<string, unknown>) => Object.fromEntries(Object.entries(values ?? {}).map(([field, value]) => {
    const name = FIELD_NAMES[field] ?? field;
    return [name, name === 'categoria' && typeof value === 'string' ? categoryKeys.get(value) ?? value : value];
  }));
  return Object.fromEntries(Object.entries(effects ?? {}).map(([id, effect]) => [id, { before: rename(effect.before), after: rename(effect.after) }]));
}

interface ApiHistoryItem { id: string; transaction_id: string; reason: string; created_at: string; reverted: boolean; effects: Effects }
interface ApiQuestion { id: string; question: string; transaction_ids: string[]; state: string }
interface ApiJob { job_id: string; transaction_id: string; last_error: string | null }

/** Same paths and bodies as the Worker's POST /api/reviews/{path}. */
export async function apiReviewRequest(path: string, body: Record<string, unknown>): Promise<unknown> {
  switch (path) {
    case 'history': {
      const [{ data }, config] = await Promise.all([
        api.get<{ data: { items: ApiHistoryItem[]; next_cursor: string | null } }>(`${F}/reviews/history`, {
          limit: Number(body.limit ?? 20), ...(typeof body.cursor === 'string' ? { cursor: body.cursor } : {}),
        }),
        getReviewConfiguration(),
      ]);
      const keys = new Map(config.categories.map(c => [c.id, categoryKey(c as ApiCategory)]));
      return {
        items: data.items.map(item => ({
          id: item.id, movement_id: item.transaction_id, reason: item.reason, created_at: item.created_at,
          reverted: item.reverted, effects: renameEffects(item.effects, keys),
        })),
        next_cursor: data.next_cursor,
      };
    }
    case 'questions': {
      const { data } = await api.get<{ data: { items: ApiQuestion[]; errors: ApiJob[] } }>(`${F}/reviews/questions`);
      return {
        items: data.items.map(q => ({ id: q.id, question: q.question, movement_ids: q.transaction_ids, state: q.state })),
        errors: data.errors.map(job => ({ id: job.job_id, movement_id: job.transaction_id, last_error: job.last_error ?? 'No se pudo completar una revisión.' })),
      };
    }
    case 'revert': {
      const { data } = await api.post<{ data: unknown }>(`${F}/reviews/${String(body.review_id)}/revert`);
      return data;
    }
    case 'answer': {
      const { data } = await api.post<{ data: unknown }>(`${F}/reviews/questions/answer`, { question_id: body.question_id, answer: body.answer });
      return data;
    }
    default:
      throw new Error('Operación de revisión desconocida.');
  }
}
