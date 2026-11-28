import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { Movimiento } from '../../types';
import { RentaCard } from './RentaCard';
import { RentaPicker } from './RentaPicker';

vi.mock('../../context/PrivacyContext', () => ({
  usePrivacy: () => ({ isLocked: false, formatCurrency: (value: number) => `${value.toFixed(2).replace('.', ',')} €` }),
}));

// Fictitious movements.
const now = new Date(2026, 10, 28, 12);
const interest: Movimiento = { id: 'i', tipo: 'ingreso', concepto: 'Intereses cuenta', importe: 4.2, fecha_operacion: new Date(2026, 9, 1), renta_sugerida: 'intereses' };
const donation: Movimiento = { id: 'd', tipo: 'gasto', concepto: 'ONG Ejemplo', importe: 30, fecha_operacion: new Date(2026, 4, 1), renta: 'donativo' };
const coffee: Movimiento = { id: 'c', tipo: 'gasto', concepto: 'Cafetería', importe: 2, fecha_operacion: new Date(2026, 4, 2) };

describe('RentaPicker', () => {
  it('lets you confirm or drop what the AI marked', async () => {
    const onSave = vi.fn().mockResolvedValue(undefined);
    render(<RentaPicker movimiento={interest} onSave={onSave} />);
    expect(screen.getByRole('checkbox', { name: 'Renta: Intereses de cuentas, Intereses cuenta' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByText('IA')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar Intereses cuenta para la Renta' }));
    await waitFor(() => expect(onSave).toHaveBeenCalledWith('i', 'intereses'));
    fireEvent.click(screen.getByRole('button', { name: 'Quitar Intereses cuenta de la Renta' }));
    await waitFor(() => expect(onSave).toHaveBeenCalledWith('i', 'no'));
  });

  it('lets you tick any movement and pick its kind', async () => {
    const onSave = vi.fn().mockResolvedValue(undefined);
    render(<RentaPicker movimiento={coffee} onSave={onSave} />);
    const box = screen.getByRole('checkbox', { name: 'Marcar Cafetería para la Renta' });
    expect(box).toHaveAttribute('aria-checked', 'false');
    fireEvent.click(box);
    expect(screen.queryByRole('button', { name: 'Dejar que decida la IA' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Cuota sindical/ }));
    await waitFor(() => expect(onSave).toHaveBeenCalledWith('c', 'sindicato'));
  });

  it('offers to hand a manual mark back to the AI', async () => {
    const onSave = vi.fn().mockResolvedValue(undefined);
    render(<RentaPicker movimiento={donation} onSave={onSave} />);
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(screen.getByRole('button', { name: 'Dejar que decida la IA' }));
    await waitFor(() => expect(onSave).toHaveBeenCalledWith('d', null));
  });
});

describe('RentaCard', () => {
  it('groups the year by kind and says what the AI is waiting on', () => {
    render(<RentaCard now={now} movimientos={[interest, donation, coffee]} onUpdateRenta={vi.fn()} />);
    expect(screen.getByRole('heading', { name: 'Renta 2026' })).toBeInTheDocument();
    expect(screen.getByText('La IA ha marcado 1 movimiento: confírmalos o quítalos.')).toBeInTheDocument();
    expect(screen.getByText('+4,20 €')).toBeInTheDocument();
    expect(screen.getByText('−30,00 €')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Donativo a ONG o fundación/ }));
    expect(screen.getByText('ONG Ejemplo')).toBeInTheDocument();
    expect(screen.queryByText('Cafetería')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Descargar CSV/ })).toBeInTheDocument();
  });

  it('asks for the older movements when last year is not loaded', () => {
    const load = vi.fn().mockResolvedValue(undefined);
    render(<RentaCard now={now} movimientos={[]} olderMovementsLoaded={false} loadOlderMovements={load} />);
    expect(screen.queryByText(/Faltan los primeros meses/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '2025' }));
    expect(screen.getByText(/Aún no hay nada marcado en 2025/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Cargar el año entero' }));
    expect(load).toHaveBeenCalled();
  });
});
