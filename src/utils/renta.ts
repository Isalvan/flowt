import catalog from '../../tracker-backend/prompts/renta.json';
import type { Movimiento, RentaTipo } from '../types';
import { escapeCsvCell } from './csv';
import { parseMovimientoDate } from './periodStats';

export interface RentaCatalogItem { id: RentaTipo; label: string; apartado: string; tipo: 'gasto' | 'ingreso' | 'ambos' }
export const RENTA_TIPOS = catalog as RentaCatalogItem[];
export const RENTA_IDS = RENTA_TIPOS.map(t => t.id);

export const rentaLabel = (id: RentaTipo) => RENTA_TIPOS.find(t => t.id === id)?.label ?? 'Renta';
export const rentaApartado = (id: RentaTipo) => RENTA_TIPOS.find(t => t.id === id)?.apartado ?? '';
/** Types offered first for a movement: those that match its direction, then the rest. */
export const rentaOptions = (tipo: Movimiento['tipo']) => [
  ...RENTA_TIPOS.filter(t => t.tipo === tipo || t.tipo === 'ambos'),
  ...RENTA_TIPOS.filter(t => t.tipo !== tipo && t.tipo !== 'ambos'),
];
export const isRentaTipo = (value: unknown): value is RentaTipo => RENTA_IDS.includes(value as RentaTipo);

/** Until June you are filing last year's return; from July on, this year's is the one building up. */
export const defaultRentaYear = (now: Date) => now.getMonth() < 6 ? now.getFullYear() - 1 : now.getFullYear();

export type RentaOrigen = 'manual' | 'ia';
export interface RentaMark { tipo: RentaTipo; origen: RentaOrigen }

const normalize = (text: string) => text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/**
 * What the movement counts as for the Renta. The user's own mark always wins, «no» included;
 * then Gemini's suggestion; until Gemini has looked at it, a plain rule catches interest.
 */
export function rentaMark(m: Movimiento): RentaMark | null {
  if (m.renta === 'no') return null;
  if (isRentaTipo(m.renta)) return { tipo: m.renta, origen: 'manual' };
  if (m.es_interno || m.transfer_id) return null;
  if (isRentaTipo(m.renta_sugerida)) return { tipo: m.renta_sugerida, origen: 'ia' };
  if (m.renta_revisada || m.tipo !== 'ingreso') return null;
  const concept = normalize(m.concepto ?? '');
  if (/\bdividendo/.test(concept)) return { tipo: 'dividendos', origen: 'ia' };
  if ((m.categoria ?? m.categoria_sugerida) === 'intereses' || /\bintereses\b/.test(concept)) return { tipo: 'intereses', origen: 'ia' };
  return null;
}

export interface RentaGroup {
  tipo: RentaTipo;
  label: string;
  apartado: string;
  ingresos: number;
  gastos: number;
  movimientos: { m: Movimiento; origen: RentaOrigen }[];
}

export interface RentaSummary {
  year: number;
  grupos: RentaGroup[];
  /** Marks Gemini made that the user has not confirmed yet. */
  porConfirmar: number;
  total: number;
}

const round = (value: number) => Math.round(value * 100) / 100;

export function rentaSummary(movimientos: readonly Movimiento[], year: number): RentaSummary {
  const groups = new Map<RentaTipo, RentaGroup>();
  let porConfirmar = 0;
  let total = 0;
  const seen = new Set<string>();
  for (const m of movimientos) {
    if (seen.has(m.id)) continue;
    seen.add(m.id);
    const date = parseMovimientoDate(m.fecha_operacion);
    if (!date || date.getFullYear() !== year) continue;
    const mark = rentaMark(m);
    if (!mark) continue;
    let group = groups.get(mark.tipo);
    if (!group) {
      group = { tipo: mark.tipo, label: rentaLabel(mark.tipo), apartado: rentaApartado(mark.tipo), ingresos: 0, gastos: 0, movimientos: [] };
      groups.set(mark.tipo, group);
    }
    if (m.tipo === 'ingreso') group.ingresos = round(group.ingresos + m.importe);
    else group.gastos = round(group.gastos + m.importe);
    group.movimientos.push({ m, origen: mark.origen });
    if (mark.origen === 'ia') porConfirmar += 1;
    total += 1;
  }
  const order = new Map(RENTA_IDS.map((id, i) => [id, i]));
  const grupos = [...groups.values()].sort((a, b) => (order.get(a.tipo) ?? 99) - (order.get(b.tipo) ?? 99));
  for (const group of grupos) {
    group.movimientos.sort((a, b) => (parseMovimientoDate(a.m.fecha_operacion)?.getTime() ?? 0) - (parseMovimientoDate(b.m.fecha_operacion)?.getTime() ?? 0));
  }
  return { year, grupos, porConfirmar, total };
}

const isoDay = (value: unknown) => {
  const date = parseMovimientoDate(value);
  if (!date) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
};

/** One row per movement, ready to open in a spreadsheet when doing the Renta. */
export function rentaCsv(summary: RentaSummary): string {
  const header = ['Apartado', 'Tipo', 'Fecha', 'Concepto', 'Banco', 'Ingreso', 'Gasto', 'Marcado por'];
  const rows = summary.grupos.flatMap(group => group.movimientos.map(({ m, origen }) => [
    group.apartado, group.label, isoDay(m.fecha_operacion), m.concepto, m.banco ?? '',
    m.tipo === 'ingreso' ? m.importe.toFixed(2).replace('.', ',') : '',
    m.tipo === 'gasto' ? m.importe.toFixed(2).replace('.', ',') : '',
    origen === 'manual' ? 'Tú' : 'IA',
  ]));
  return [header, ...rows].map(row => row.map(escapeCsvCell).join(';')).join('\r\n');
}
