import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { DeleteHuchaModal } from './DeleteHuchaModal';
import { ApiError } from '../../api/client';
import type { Hucha } from '../../types';

const wallets: Hucha[] = [
  { id: 'w-main', nombre: 'Día a día', saldo_acumulado: 10, objetivo: null, tipo_aportacion: 'resto', orden: 1, activa: true },
  { id: 'w-debt', nombre: 'Viaje', saldo_acumulado: 0, objetivo: null, tipo_aportacion: 'flat', orden: 2, activa: true, deuda_pendiente: 50, deuda_con: 'w-main' },
  { id: 'w-save', nombre: 'Ahorro', saldo_acumulado: 200, objetivo: null, tipo_aportacion: 'porcentaje', orden: 3, activa: true },
];

describe('DeleteHuchaModal', () => {
  it('shows the server 422 message and stays open when closing a zero-balance wallet with debt fails', async () => {
    const onClose = vi.fn();
    const onConfirmDelete = vi.fn().mockRejectedValue(
      new ApiError(422, 'Los datos no son válidos.', {
        debt_assignee_wallet_id: ['La cartera prestamista no tiene saldo suficiente.'],
      }),
    );

    render(
      <DeleteHuchaModal
        isOpen={true}
        onClose={onClose}
        onConfirmDelete={onConfirmDelete}
        huchaToDelete={wallets[1]}
        allHuchas={wallets}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /Confirmar borrado/i }));

    await waitFor(() => expect(onConfirmDelete).toHaveBeenCalledWith(wallets[1], 'debt', {}, 'w-main'));
    expect(await screen.findByRole('alert')).toHaveTextContent('La cartera prestamista no tiene saldo suficiente.');
    expect(onClose).not.toHaveBeenCalled();
  });
});
