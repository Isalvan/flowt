// @vitest-environment node
/** The Renta tools: read what counts for the tax return and set the user's own mark. */
import { beforeEach, describe, expect, it } from 'vitest';
import { FinanceService } from '../src/financeService.js';
import { TOOLS } from '../src/tools.js';
import { MemoryDb } from './memoryDb.js';

const NOW = new Date('2026-11-28T12:00:00Z');
let db;
let service;

// Fictitious movements.
beforeEach(() => {
  db = new MemoryDb();
  const put = (id, data) => db.put('movimientos', id, { id_propietario: 'owner', tipo: 'ingreso', concepto: 'Movimiento', importe: 10, ...data });
  put('interest', { concepto: 'Intereses cuenta', importe: 3.1, renta_sugerida: 'intereses', fecha_operacion: new Date('2026-03-01T10:00:00Z') });
  put('interest2', { importe: 2.25, renta: 'intereses', fecha_operacion: new Date('2026-06-01T10:00:00Z') });
  put('donation', { tipo: 'gasto', concepto: 'ONG Ejemplo', importe: 50, renta: 'donativo', fecha_operacion: new Date('2026-05-01T10:00:00Z') });
  put('dropped', { renta_sugerida: 'pension', renta: 'no', fecha_operacion: new Date('2026-05-02T10:00:00Z') });
  put('coffee', { tipo: 'gasto', concepto: 'Cafetería', importe: 2, renta_revisada: true, fecha_operacion: new Date('2026-05-03T10:00:00Z') });
  put('newyear', { renta: 'intereses', fecha_operacion: new Date('2025-12-31T23:30:00Z') }); // 1 Jan 2026 00:30 in Madrid
  put('lastyear', { renta: 'intereses', fecha_operacion: new Date('2025-12-31T10:00:00Z') });
  db.put('movimientos', 'theirs', { id_propietario: 'other', tipo: 'ingreso', concepto: 'Ajeno', importe: 9, renta: 'intereses', fecha_operacion: new Date('2026-02-01T10:00:00Z') });
  service = new FinanceService(db, { now: () => NOW });
});

describe('get_renta', () => {
  it('groups the Madrid calendar year by kind and counts what the AI is waiting on', async () => {
    const report = await service.get_renta('owner', { year: 2026 });
    expect(report.por_confirmar).toBe(1);
    expect(report.grupos.map((g) => [g.tipo, g.ingresos, g.gastos, g.movimientos.map((m) => m.id)])).toEqual([
      ['intereses', 15.35, 0, ['newyear', 'interest', 'interest2']],
      ['donativo', 0, 50, ['donation']],
    ]);
    expect(report.grupos[0]).toMatchObject({ label: 'Intereses de cuentas', apartado: 'Rendimientos del capital mobiliario' });
    expect(report.grupos[0].movimientos[1]).toMatchObject({ fecha: '2026-03-01', origen: 'ia', importe: 3.1 });
  });
});

describe('set_renta', () => {
  it('marks, drops and hands a movement back to the AI', async () => {
    expect(await service.set_renta('owner', { movement_id: 'coffee', renta: 'sindicato' }))
      .toEqual({ movement_id: 'coffee', renta: 'sindicato', renta_cuenta: { tipo: 'sindicato', origen: 'usuario' } });
    expect(db.read('movimientos', 'coffee').renta).toBe('sindicato');
    expect((await service.set_renta('owner', { movement_id: 'interest', renta: 'no' })).renta_cuenta).toBeNull();
    const back = await service.set_renta('owner', { movement_id: 'interest', renta: null });
    expect(back.renta_cuenta).toEqual({ tipo: 'intereses', origen: 'ia' });
    expect(db.read('movimientos', 'interest')).not.toHaveProperty('renta');
  });

  it('never touches another account', async () => {
    await expect(service.set_renta('owner', { movement_id: 'theirs', renta: 'no' })).rejects.toMatchObject({ code: 'not_found' });
    expect(db.read('movimientos', 'theirs').renta).toBe('intereses');
  });

  it('publishes a contract that only accepts catalog kinds, «no» or null', () => {
    const tool = TOOLS.find((t) => t.name === 'set_renta');
    expect(tool.inputSchema.properties.renta.enum).toEqual(expect.arrayContaining(['intereses', 'otro', 'no', null]));
    expect(tool.inputSchema.properties).not.toHaveProperty('operation_id');
    expect(tool.annotations.readOnlyHint).toBe(false);
  });
});

describe('list_movements', () => {
  it('filters by whether a movement counts for the Renta and says why', async () => {
    const page = await service.list_movements('owner', { renta: true });
    expect(page.items.map((m) => m.id).sort()).toEqual(['donation', 'interest', 'interest2', 'lastyear', 'newyear']);
    expect(page.items.find((m) => m.id === 'interest').renta_cuenta).toEqual({ tipo: 'intereses', origen: 'ia' });
    const rest = await service.list_movements('owner', { renta: false });
    expect(rest.items.map((m) => m.id).sort()).toEqual(['coffee', 'dropped']);
  });
});
