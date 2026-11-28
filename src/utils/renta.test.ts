import { describe, expect, it } from 'vitest';
import type { Movimiento } from '../types';
import { defaultRentaYear, rentaCsv, rentaMark, rentaSummary } from './renta';

// Fictitious movements.
const mov = (id: string, extra: Partial<Movimiento> = {}): Movimiento => ({
  id, tipo: 'ingreso', concepto: 'Movimiento', importe: 10, fecha_operacion: new Date(2026, 2, 1), ...extra,
});

describe('rentaMark', () => {
  it('lets the user mark win over the suggestion, «no» included', () => {
    expect(rentaMark(mov('a', { renta_sugerida: 'intereses' }))).toEqual({ tipo: 'intereses', origen: 'ia' });
    expect(rentaMark(mov('b', { renta_sugerida: 'intereses', renta: 'dividendos' }))).toEqual({ tipo: 'dividendos', origen: 'manual' });
    expect(rentaMark(mov('c', { renta_sugerida: 'intereses', renta: 'no' }))).toBeNull();
    expect(rentaMark(mov('d', { renta: 'donativo', es_interno: true }))).toEqual({ tipo: 'donativo', origen: 'manual' });
  });

  it('catches interest until Gemini has looked at the movement, and ignores internal transfers', () => {
    expect(rentaMark(mov('a', { categoria: 'intereses' }))).toEqual({ tipo: 'intereses', origen: 'ia' });
    expect(rentaMark(mov('b', { concepto: 'Dividendo ACME' }))).toEqual({ tipo: 'dividendos', origen: 'ia' });
    expect(rentaMark(mov('c', { categoria: 'intereses', renta_revisada: true }))).toBeNull();
    expect(rentaMark(mov('d', { renta_sugerida: 'intereses', transfer_id: 't' }))).toBeNull();
    expect(rentaMark(mov('e', { tipo: 'gasto', concepto: 'Intereses de demora' }))).toBeNull();
  });
});

describe('rentaSummary', () => {
  const movements = [
    mov('i1', { renta_sugerida: 'intereses', importe: 3.1 }),
    mov('i2', { renta: 'intereses', importe: 2.25, fecha_operacion: new Date(2026, 5, 1) }),
    mov('d1', { tipo: 'gasto', renta: 'donativo', importe: 50, concepto: '=Cruz Roja', banco: 'Unicaja' }),
    mov('old', { renta: 'intereses', fecha_operacion: new Date(2025, 11, 31) }),
    mov('no', { renta_sugerida: 'pension', renta: 'no' }),
  ];

  it('adds up each kind for the year in catalog order and counts what to confirm', () => {
    const summary = rentaSummary([...movements, movements[0]], 2026);
    expect(summary.grupos.map(g => [g.tipo, g.ingresos, g.gastos, g.movimientos.length])).toEqual([
      ['intereses', 5.35, 0, 2],
      ['donativo', 0, 50, 1],
    ]);
    expect(summary.grupos[0].apartado).toBe('Rendimientos del capital mobiliario');
    expect(summary.porConfirmar).toBe(1);
    expect(summary.total).toBe(3);
  });

  it('exports a CSV safe to open in a spreadsheet', () => {
    const csv = rentaCsv(rentaSummary(movements, 2026)).split('\r\n');
    expect(csv[0]).toBe('"Apartado";"Tipo";"Fecha";"Concepto";"Banco";"Ingreso";"Gasto";"Marcado por"');
    expect(csv[1]).toBe('"Rendimientos del capital mobiliario";"Intereses de cuentas";"2026-03-01";"Movimiento";"";"3,10";"";"IA"');
    expect(csv[3]).toContain(`"'=Cruz Roja";"Unicaja";"";"50,00";"Tú"`);
  });
});

it('defaults to last year while the filing season lasts', () => {
  expect(defaultRentaYear(new Date(2027, 3, 10))).toBe(2026);
  expect(defaultRentaYear(new Date(2026, 10, 28))).toBe(2026);
});
