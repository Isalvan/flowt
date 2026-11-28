import { useState } from 'react';
import { Check, CheckSquare, Sparkles, Square, X } from 'lucide-react';
import type { Movimiento, RentaTipo } from '../../types';
import { usePrivacy } from '../../context/PrivacyContext';
import { Modal } from '../common/Modal';
import { rentaLabel, rentaMark, rentaOptions } from '../../utils/renta';

export type RentaSave = (id: string, renta: RentaTipo | 'no' | null) => Promise<void>;

export interface RentaPickerProps {
  movimiento: Movimiento;
  onSave: RentaSave;
}

/**
 * The «Renta» check of a movement. Gemini can tick it (shown as «IA» until you confirm it);
 * you can tick it, change its type or untick it, and your choice always wins.
 */
export function RentaPicker({ movimiento: m, onSave }: RentaPickerProps) {
  const { isLocked } = usePrivacy();
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  if (isLocked || m.es_interno || m.transfer_id) return null;
  const mark = rentaMark(m);

  const save = async (renta: RentaTipo | 'no' | null) => {
    setSaving(true); setError('');
    try { await onSave(m.id, renta); setOpen(false); }
    catch { setError('No se ha guardado. Inténtalo de nuevo.'); }
    finally { setSaving(false); }
  };

  return (
    <div className="mt-2" data-testid={`renta-${m.id}`}>
      <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-bold">
        <button
          type="button"
          role="checkbox"
          aria-checked={Boolean(mark)}
          aria-haspopup="dialog"
          disabled={saving}
          aria-label={mark ? `Renta: ${rentaLabel(mark.tipo)}, ${m.concepto}` : `Marcar ${m.concepto} para la Renta`}
          onClick={() => { setError(''); setOpen(true); }}
          className={`inline-flex max-w-full items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-semibold transition-colors ${
            !mark ? 'border-line bg-transparent text-ink-faint hover:text-ink-soft'
              : mark.origen === 'ia' ? 'border-amber-500/20 bg-amber-500/12 text-amber-700 dark:text-amber-400'
                : 'border-line bg-brand-tint text-brand-ink'
          }`}
        >
          {mark ? <CheckSquare size={12} aria-hidden="true" /> : <Square size={12} aria-hidden="true" />}
          <span className="max-w-[160px] truncate">{mark ? `Renta · ${rentaLabel(mark.tipo)}` : 'Renta'}</span>
        </button>
        {mark?.origen === 'ia' && (
          <>
            <span className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-amber-700 dark:text-amber-400" title="Marcado por la IA">
              <Sparkles size={11} aria-hidden="true" /> IA
            </span>
            <button
              type="button"
              disabled={saving}
              onClick={() => void save(mark.tipo)}
              aria-label={`Confirmar ${m.concepto} para la Renta`}
              className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-emerald-500/20 bg-emerald-500/10 text-emerald-600 transition-colors dark:text-emerald-400"
            >
              <Check size={13} aria-hidden="true" />
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => void save('no')}
              aria-label={`Quitar ${m.concepto} de la Renta`}
              className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-line text-ink-soft transition-colors hover:text-ink"
            >
              <X size={13} aria-hidden="true" />
            </button>
          </>
        )}
        {saving && <span role="status" className="text-[11px] text-ink-faint">Guardando…</span>}
      </div>
      {error && !open && <p role="alert" className="mt-1 text-xs text-rose-500 dark:text-rose-400">{error}</p>}
      {open && (
        <Modal isOpen onClose={() => { if (!saving) setOpen(false); }} title="Para la Renta" size="md">
          <p className="dashboard-subtitle -mt-2 mb-4">{m.concepto}</p>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {rentaOptions(m.tipo).map(t => (
              <button
                key={t.id}
                type="button"
                disabled={saving}
                onClick={() => void save(t.id)}
                aria-pressed={mark?.tipo === t.id}
                className="choice-card w-full flex-row items-center justify-between p-3 text-left text-sm font-semibold"
              >
                <span className="min-w-0">
                  <span className="block">{t.label}</span>
                  <span className="block text-[11px] font-medium text-ink-soft">{t.apartado}</span>
                </span>
                {mark?.tipo === t.id && <Check size={15} aria-hidden="true" className="shrink-0" />}
              </button>
            ))}
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            <button type="button" disabled={saving} onClick={() => void save('no')} className="dashboard-secondary-button">
              No cuenta para la Renta
            </button>
            {m.renta && (
              <button type="button" disabled={saving} onClick={() => void save(null)} className="dashboard-secondary-button">
                Dejar que decida la IA
              </button>
            )}
          </div>
          {error && <div role="alert" className="notice is-danger mt-3">{error}</div>}
        </Modal>
      )}
    </div>
  );
}
