import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { signInWithEmailAndPassword } from 'firebase/auth';
import { ApiError } from '../../api/client';
import { loginWithPassword } from '../../api/session';
import { ManualLogin, MANUAL_LOGIN_PATH } from './ManualLogin';

vi.mock('firebase/auth', () => ({ signInWithEmailAndPassword: vi.fn() }));
vi.mock('../../api/backend', () => ({ isApiBackend: true }));
vi.mock('../../api/session', () => ({ loginWithPassword: vi.fn() }));

describe('Manual login on aether-backend', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    window.history.replaceState(null, '', MANUAL_LOGIN_PATH);
  });

  function submit() {
    fireEvent.change(screen.getByLabelText('Usuario'), { target: { value: 'chati' } });
    fireEvent.change(screen.getByLabelText('Contraseña'), { target: { value: 'test-password' } });
    fireEvent.click(screen.getByRole('button', { name: 'Iniciar sesión' }));
  }

  it('signs in to the backend with the same account email', async () => {
    vi.stubEnv('VITE_FIREBASE_PROJECT_ID', 'flowt-63536');
    vi.mocked(loginWithPassword).mockResolvedValue();
    render(<ManualLogin configured />);
    submit();
    await waitFor(() => expect(window.location.pathname).toBe('/'));
    expect(loginWithPassword).toHaveBeenCalledWith('chati@flowt-63536.firebaseapp.com', 'test-password');
    expect(signInWithEmailAndPassword).not.toHaveBeenCalled();
    vi.unstubAllEnvs();
  });

  it('keeps the same messages for wrong passwords and lockouts', async () => {
    vi.mocked(loginWithPassword).mockRejectedValueOnce(new ApiError(422, 'Credenciales no válidas'));
    render(<ManualLogin configured />);
    submit();
    expect(await screen.findByRole('alert')).toHaveTextContent('Usuario o contraseña incorrectos.');
    expect(window.location.pathname).toBe(MANUAL_LOGIN_PATH);
    vi.mocked(loginWithPassword).mockRejectedValueOnce(new ApiError(429, 'x'));
    submit();
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Demasiados intentos.'));
  });
});
