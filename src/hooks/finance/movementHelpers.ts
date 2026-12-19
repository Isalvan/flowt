import type { Hucha, Movimiento, PendingEmail, Suscripcion } from '../../types';

export type UserStats = { total_ingresos: number; total_gastos: number };

export type SaveDemoStateFn = (
  newMovs: Movimiento[],
  newHuchas: Hucha[],
  newSubs: Suscripcion[],
  newStats: UserStats,
  newPending?: PendingEmail[],
) => void;

/** Wallet that gets an expense's money back: its own, or the default one when that is archived or gone. */
export const refundHuchaId = (huchaId: string | null | undefined, wallets: Hucha[]): string | undefined => {
  const own = wallets.find(h => h.id === huchaId);
  if (own && own.activa !== false) return own.id;
  return wallets.find(h => h.es_principal && h.activa !== false)?.id || wallets.find(h => h.activa !== false)?.id;
};

export const linkedMovementIds = (m: Movimiento): string[] => Array.from(new Set(m.tipo === 'gasto'
  ? [...(m.compensado_por || []), ...(m.compensado_por_detalles || []).map(d => d.ingreso_id)]
  : [...(m.compensa_movimiento_id ? [m.compensa_movimiento_id] : []), ...(m.compensaciones_destinos || []).map(d => d.gasto_id)]));

export const needsBank = (mov: Movimiento): boolean => !mov.es_metalico && !mov.es_interno
  && (!mov.banco?.trim() || mov.banco.trim().toLowerCase() === 'banco');
