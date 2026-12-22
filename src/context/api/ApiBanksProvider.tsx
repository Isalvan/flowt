import { type ReactNode } from 'react';
import { api } from '../../api/client';
import type { ApiBank } from '../../api/types';
import { fromMinor, fromMinorOrNull, toMinor } from '../../api/money';
import { BANK_CATALOG, bankNameKey } from '../../utils/banks';
import { BanksContext, type Bank } from '../bankContext';
import { useApiResource } from './useApiResource';

const toBank = (b: ApiBank): Bank => ({
  id: b.id,
  nombre: b.name,
  ...(b.anchor_balance_minor !== null ? { anclaSaldo: fromMinor(b.anchor_balance_minor) } : {}),
  anclaFecha: b.anchored_at ? new Date(b.anchored_at) : null,
  ultimoDesfase: fromMinorOrNull(b.last_offset_minor),
});

const fetchBanks = async (): Promise<Bank[]> => {
  const { data } = await api.get<{ data: ApiBank[] }>('/api/v1/flowt/banks');
  return data.filter(b => b.is_active).map(toBank);
};

/** Bank accounts from aether-backend (`/banks`). */
export function ApiBanksProvider({ children }: { children: ReactNode }) {
  const { value: items, reload, active } = useApiResource<Bank[]>('banks', fetchBanks, []);
  const banks = [...items].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  const requireActive = (what: string) => { if (!active) throw new Error(`Desbloquea Flowt e inicia sesión para ${what}.`); };

  const addBank = async (input: string) => {
    requireActive('añadir bancos');
    const label = input.trim().replace(/\s+/g, ' ');
    const catalogBank = BANK_CATALOG.find(b => b.id === label || bankNameKey(b.nombre) === bankNameKey(label));
    const name = catalogBank?.nombre ?? label;
    if (!name || name.length > 40) throw new Error('Escribe un nombre de entre 1 y 40 caracteres.');
    if (items.some(b => bankNameKey(b.nombre) === bankNameKey(name))) throw new Error('Ya tienes ese banco');
    await api.post('/api/v1/flowt/banks', { name, ...(catalogBank ? { catalog_key: catalogBank.id } : {}) });
    await reload();
  };

  const removeBank = async (id: string) => {
    requireActive('quitar bancos');
    await api.delete(`/api/v1/flowt/banks/${id}`);
    await reload();
  };

  const anchorBank = async (id: string, saldo: number, desfase: number | null) => {
    requireActive('anotar saldos');
    if (!Number.isFinite(saldo) || saldo < -1_000_000 || saldo > 100_000_000 || (desfase !== null && !Number.isFinite(desfase))) throw new Error('Escribe un saldo válido.');
    await api.put(`/api/v1/flowt/banks/${id}/anchor`, { balance_minor: toMinor(saldo), offset_minor: desfase === null ? null : toMinor(desfase) });
    await reload();
  };

  return <BanksContext.Provider value={{ banks, addBank, removeBank, anchorBank }}>{children}</BanksContext.Provider>;
}
