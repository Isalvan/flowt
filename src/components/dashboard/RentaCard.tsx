import { useMemo, useState } from 'react';
import { ChevronDown, Download, FileText, Sparkles } from 'lucide-react';
import type { Movimiento } from '../../types';
import { usePrivacy } from '../../context/PrivacyContext';
import { parseMovimientoDate } from '../../utils/periodStats';
import { defaultRentaYear, rentaCsv, rentaSummary } from '../../utils/renta';
import { RentaPicker, type RentaSave } from './RentaPicker';

export interface RentaCardProps {
  movimientos: Movimiento[];
  onUpdateRenta?: RentaSave;
  /** Movements older than the real-time window load on demand; last year may need them. */
  olderMovementsLoaded?: boolean;
  olderMovementsLoading?: boolean;
  loadOlderMovements?: () => Promise<void>;
  now?: Date;
}

const shortDate = (value: unknown) => parseMovimientoDate(value)?.toLocaleDateString('es-ES', { day: 'numeric', month: 'short' }) ?? '';

async function saveCsv(csv: string, year: number) {
  const name = `flowt_renta_${year}.csv`;
  const blob = new Blob([new Uint8Array([0xEF, 0xBB, 0xBF]), csv], { type: 'text/csv;charset=utf-8;' });
  const file = typeof File === 'function' ? new File([blob], name, { type: blob.type }) : null;
  if (file && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], title: `Renta ${year}` }); return; }
    catch (error) { if ((error as Error)?.name === 'AbortError') return; }
  }
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

/** «Renta»: everything marked for the tax return, by kind, with the section of the return it goes in. */
export function RentaCard({ movimientos, onUpdateRenta, olderMovementsLoaded = true, olderMovementsLoading, loadOlderMovements, now: nowProp }: RentaCardProps) {
  const { isLocked, formatCurrency } = usePrivacy();
  const [now] = useState(() => nowProp ?? new Date());
  const [year, setYear] = useState(() => defaultRentaYear(now));
  const [openGroup, setOpenGroup] = useState<string | null>(null);
  const summary = useMemo(() => rentaSummary(movimientos, year), [movimientos, year]);
  if (isLocked) return null;

  const years = [now.getFullYear(), now.getFullYear() - 1];
  // The real-time window always covers this year; an older year needs the history loaded.
  const needsOlder = year < now.getFullYear() && !olderMovementsLoaded && Boolean(loadOlderMovements);

  return <section className="dashboard-surface p-5" aria-label={`Renta ${year}`}>
    <div className="mb-4 flex flex-wrap items-center gap-3">
      <span className="dashboard-icon bg-brand-tint text-brand-ink"><FileText size={18} /></span>
      <div className="min-w-0 flex-1">
        <h3 className="dashboard-heading">Renta {year}</h3>
        <p className="dashboard-subtitle">Lo que necesitarás para la declaración</p>
      </div>
      <div className="flex gap-1" role="group" aria-label="Año">
        {years.map(y => <button key={y} type="button" aria-pressed={y === year} onClick={() => { setYear(y); setOpenGroup(null); }}
          className={`rounded-lg px-2.5 py-1 text-xs font-bold tabular-nums transition-colors ${y === year ? 'bg-brand-tint text-brand-ink' : 'text-ink-soft hover:text-ink'}`}>
          {y}
        </button>)}
      </div>
    </div>

    {needsOlder && (
      <div className="notice mb-4 flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs">Faltan los primeros meses de {year}.</span>
        <button type="button" className="dashboard-secondary-button" disabled={olderMovementsLoading} onClick={() => void loadOlderMovements?.()}>
          {olderMovementsLoading ? 'Cargando…' : 'Cargar el año entero'}
        </button>
      </div>
    )}

    {summary.porConfirmar > 0 && (
      <p className="mb-4 flex items-center gap-1.5 rounded-xl bg-amber-500/10 px-3 py-2 text-xs font-semibold text-amber-700 dark:text-amber-400">
        <Sparkles size={13} aria-hidden="true" />
        La IA ha marcado {summary.porConfirmar} {summary.porConfirmar === 1 ? 'movimiento' : 'movimientos'}: confírmalos o quítalos.
      </p>
    )}

    {summary.grupos.length === 0 ? (
      <p className="py-4 text-sm text-ink-soft">
        Aún no hay nada marcado en {year}. La IA marca sola intereses, dividendos, compras y ventas de inversiones, planes de pensiones, donativos y cuotas;
        tú puedes marcar cualquier movimiento con la casilla «Renta» de la lista.
      </p>
    ) : (
      <div className="divide-y divide-line">
        {summary.grupos.map(group => {
          const open = openGroup === group.tipo;
          return <div key={group.tipo} className="py-2.5 first:pt-0">
            <button type="button" aria-expanded={open} onClick={() => setOpenGroup(open ? null : group.tipo)}
              className="flex w-full items-center gap-3 text-left">
              <div className="min-w-0 flex-1">
                <p className="truncate text-[13px] font-bold text-ink">{group.label}</p>
                <p className="truncate text-[11px] text-ink-soft">{group.apartado} · {group.movimientos.length} {group.movimientos.length === 1 ? 'movimiento' : 'movimientos'}</p>
              </div>
              <div className="shrink-0 text-right text-xs font-bold tabular-nums">
                {group.ingresos > 0 && <p className="text-emerald-600 dark:text-emerald-400">+{formatCurrency(group.ingresos)}</p>}
                {group.gastos > 0 && <p className="text-ink">−{formatCurrency(group.gastos)}</p>}
              </div>
              <ChevronDown size={14} aria-hidden="true" className={`shrink-0 text-ink-faint transition-transform ${open ? 'rotate-180' : ''}`} />
            </button>
            {open && <ul className="mt-2 space-y-2 border-l-2 border-line pl-3">
              {group.movimientos.map(({ m }) => <li key={m.id}>
                <div className="flex items-center gap-2 text-xs">
                  <span className="w-14 shrink-0 tabular-nums text-ink-soft">{shortDate(m.fecha_operacion)}</span>
                  <span className="min-w-0 flex-1 truncate font-semibold text-ink">{m.concepto}</span>
                  <span className="shrink-0 font-bold tabular-nums">{m.tipo === 'ingreso' ? '+' : '−'}{formatCurrency(m.importe)}</span>
                </div>
                {onUpdateRenta && <RentaPicker movimiento={m} onSave={onUpdateRenta} />}
              </li>)}
            </ul>}
          </div>;
        })}
      </div>
    )}

    <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
      <p className="text-[11px] leading-relaxed text-ink-faint">Una ayuda para preparar la declaración: compruébalo con tus datos fiscales en Renta Web.</p>
      {summary.total > 0 && (
        <button type="button" className="dashboard-secondary-button" onClick={() => void saveCsv(rentaCsv(summary), year)}>
          <Download size={14} aria-hidden="true" /> Descargar CSV
        </button>
      )}
    </div>
  </section>;
}
