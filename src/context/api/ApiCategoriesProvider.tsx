import { type ReactNode } from 'react';
import { api } from '../../api/client';
import type { ApiCategory } from '../../api/types';
import { CategoriesContext } from '../categoryContext';
import { MOVEMENT_CATEGORIES, type MovementCategory } from '../../utils/movementSuggestions';
import { useApiResource } from './useApiResource';

const kindToTipo: Record<ApiCategory['kind'], MovementCategory['tipo']> = { expense: 'gasto', income: 'ingreso', both: 'ambos' };
const tipoToKind: Record<MovementCategory['tipo'], ApiCategory['kind']> = { gasto: 'expense', ingreso: 'income', ambos: 'both' };
const nameKey = (label: string) => label.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

const fetchCustom = async (): Promise<MovementCategory[]> => {
  const { data } = await api.get<{ data: ApiCategory[] }>('/api/v1/flowt/categories');
  // System categories are Flowt's own catalog (same codes); only the user's own ones are "custom".
  return data.filter(c => !c.is_system).map(c => ({ id: c.id, label: c.label, tipo: kindToTipo[c.kind] }));
};

/** Custom categories from aether-backend. Their id is the API UUID, used as the movement's `categoria`. */
export function ApiCategoriesProvider({ children }: { children: ReactNode }) {
  const { value: custom, setValue, active } = useApiResource<MovementCategory[]>('categories', fetchCustom, []);

  const createCategory = async (input: string, tipo: MovementCategory['tipo']) => {
    if (!active) throw new Error('Desbloquea Flowt e inicia sesión para crear categorías.');
    const label = input.trim().replace(/\s+/g, ' ');
    if (!label || label.length > 50 || !(tipo in tipoToKind)) throw new Error('Escribe un nombre de entre 1 y 50 caracteres.');
    if ([...MOVEMENT_CATEGORIES, ...custom].some(c => nameKey(c.label) === nameKey(label) && (c.tipo === tipo || c.tipo === 'ambos' || tipo === 'ambos'))) {
      throw new Error('Ya tienes una categoría con ese nombre para este tipo de movimiento.');
    }
    const { data } = await api.post<{ data: ApiCategory }>('/api/v1/flowt/categories', { label, kind: tipoToKind[tipo] });
    const category: MovementCategory = { id: data.id, label: data.label, tipo: kindToTipo[data.kind] };
    setValue(previous => [...previous.filter(c => c.id !== category.id), category]);
    return category;
  };

  return <CategoriesContext.Provider value={{ custom, createCategory }}>{children}</CategoriesContext.Provider>;
}
