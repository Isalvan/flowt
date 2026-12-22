import { useEffect, useState } from 'react';
import { Mail } from 'lucide-react';
import { usePrivacy } from '../../context/PrivacyContext';
import { clearGmailReturn, gmailReturnResult, mailSettingsAvailable } from '../../utils/mailSettings';
import { ApiError, api } from '../../api/client';

/** What the backend returns for GET /api/v1/flowt/mail/settings. */
/** Gemini models offered in the selector; anything else goes through "Otro modelo". */
const GEMINI_MODELS = [
  { id: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash Lite (recomendado)' },
  { id: 'gemini-3.5-flash', label: 'Gemini 3.5 Flash' },
];
const CUSTOM_MODEL = '__custom__';

interface MailSettings {
  has_gemini_api_key: boolean;
  model: string;
  senders: string[];
  retention_days: number;
  confidence_threshold: number;
  enabled: boolean;
}
interface MailConnection { gmail_account: string; status: string; read_from_at?: string | null; last_read_at?: string | null }

const SETTINGS_PATH = '/api/v1/flowt/mail/settings';
const GMAIL_PATH = '/api/v1/flowt/mail/gmail';

const message = (cause: unknown, fallback: string) => cause instanceof ApiError ? cause.userMessage : fallback;

const formatDateTime = (value?: string | null) => !value || Number.isNaN(Date.parse(value))
  ? 'todavía no'
  : new Date(value).toLocaleString('es-ES', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Madrid' });

const parseSenders = (text: string) => [...new Set(text.split(/[\s,;]+/).map(s => s.trim().toLowerCase()).filter(Boolean))];

/**
 * Each person sets up their own bank-email reading: their Gemini key, their banks'
 * addresses, and read-only access to their Gmail, granted on Google's own screen.
 */
export function CorreosBancoView({ userId, demo = false }: { userId?: string; demo?: boolean }) {
  const { isLocked, openUnlockModal } = usePrivacy();
  const enabled = !!userId && !isLocked && !demo && mailSettingsAvailable();
  const [settings, setSettings] = useState<MailSettings | null>(null);
  const [connection, setConnection] = useState<MailConnection | null>(null);
  const [loading, setLoading] = useState(true);
  const [returned] = useState(gmailReturnResult);
  const [error, setError] = useState(() => returned === 'error' ? 'No se pudo conectar Gmail. Vuelve a intentarlo y acepta el permiso en la pantalla de Google.' : '');
  const [notice, setNotice] = useState(() => returned === 'connected' ? 'Gmail conectado. Flowt leerá los correos de tus bancos que lleguen a partir de ahora.' : '');
  const [busy, setBusy] = useState<'' | 'save' | 'connect' | 'disconnect' | 'remove-key'>('');
  const [attempt, setAttempt] = useState(0);

  const [apiKey, setApiKey] = useState('');
  const [sendersText, setSendersText] = useState('');
  const [threshold, setThreshold] = useState(90);
  const [retention, setRetention] = useState(90);
  const [active, setActive] = useState(false);
  const [model, setModel] = useState('');

  useEffect(() => { if (returned) clearGmailReturn(); }, [returned]);

  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    queueMicrotask(() => { if (alive) setLoading(true); });
    api.get<{ data: MailSettings; connection: MailConnection | null }>(SETTINGS_PATH)
      .then(response => {
        if (!alive) return;
        setSettings(response.data);
        setConnection(response.connection);
        setSendersText(response.data.senders.join('\n'));
        setThreshold(response.data.confidence_threshold);
        setRetention(response.data.retention_days);
        setActive(response.data.enabled);
        setModel(response.data.model);
        setLoading(false);
      })
      .catch(cause => { if (alive) { setError(message(cause, 'No se pudieron cargar los ajustes de correo.')); setLoading(false); } });
    return () => { alive = false; };
  }, [enabled, userId, attempt]);

  const save = async () => {
    setBusy('save'); setError(''); setNotice('');
    const senders = parseSenders(sendersText);
    const body: Record<string, unknown> = { senders, confidence_threshold: threshold, retention_days: retention, enabled: active, model: model.trim() };
    if (apiKey.trim()) body.gemini_api_key = apiKey.trim();
    try {
      const response = await api.put<{ data: MailSettings }>(SETTINGS_PATH, body);
      setSettings(response.data);
      setSendersText(response.data.senders.join('\n'));
      setApiKey('');
      setNotice('Ajustes guardados.');
    } catch (cause) {
      setError(message(cause, 'No se pudieron guardar los ajustes.'));
    } finally {
      setBusy('');
    }
  };

  const removeKey = async () => {
    setBusy('remove-key'); setError(''); setNotice('');
    try {
      const response = await api.put<{ data: MailSettings }>(SETTINGS_PATH, { gemini_api_key: null });
      setSettings(response.data);
      setNotice('Clave de Gemini eliminada.');
    } catch (cause) {
      setError(message(cause, 'No se pudo eliminar la clave.'));
    } finally {
      setBusy('');
    }
  };

  const connect = async () => {
    setBusy('connect'); setError(''); setNotice('');
    try {
      const response = await api.post<{ data: { url: string } }>(`${GMAIL_PATH}/connect`);
      window.location.assign(response.data.url);
    } catch (cause) {
      setError(message(cause, 'No se pudo iniciar la conexión con Gmail.'));
      setBusy('');
    }
  };

  const disconnect = async () => {
    setBusy('disconnect'); setError(''); setNotice('');
    try {
      await api.delete(GMAIL_PATH);
      setConnection(previous => previous ? { ...previous, status: 'disconnected' } : previous);
      setNotice('Gmail desconectado. Flowt ya no puede leer tu correo.');
    } catch (cause) {
      setError(message(cause, 'No se pudo desconectar Gmail.'));
    } finally {
      setBusy('');
    }
  };

  const connected = connection?.status === 'active';
  const missing = settings ? [
    !settings.has_gemini_api_key && 'tu clave de Gemini',
    settings.senders.length === 0 && 'al menos un remitente de tu banco',
    !connected && 'conectar Gmail',
    !settings.enabled && 'activar la lectura',
  ].filter(Boolean) as string[] : [];

  return <section className="w-full max-w-4xl mx-auto flex flex-col gap-5">
    <div className="dashboard-surface p-5 sm:p-6">
      <h3 className="dashboard-heading">Correos del banco</h3>
      {isLocked ? <div className="py-6 text-center"><p className="text-sm text-ink-soft mb-3">Desbloquea Flowt para ver estos ajustes.</p><button onClick={() => openUnlockModal()} className="dashboard-primary-button">Desbloquear</button></div>
        : demo ? <p className="mt-4 text-sm text-ink-soft">Con tu cuenta, Flowt puede leer los avisos de tu banco en Gmail y apuntar los movimientos solo. La demo no lo admite.</p>
        : !mailSettingsAvailable() ? <p className="mt-4 text-sm text-ink-soft">La lectura de correos se configura en tu instalación de Flowt.</p>
        : !userId ? <p className="mt-4 text-sm text-ink-soft">Inicia sesión para configurar la lectura de correos.</p>
        : <>
          <p className="dashboard-subtitle mt-2">Flowt lee los avisos que te manda tu banco por correo y apunta los movimientos solo. Usa tu propia clave de Gemini y solo pide permiso para leer: no borra, no marca como leído y no envía nada.</p>
          {error && <p role="alert" className="notice is-danger mt-4">{error}</p>}
          {notice && <p role="status" className="notice is-success mt-4">{notice}</p>}
          {loading && !error && <p role="status" className="mt-4 text-sm text-ink-soft">Cargando…</p>}
          {!loading && error && !settings && <button onClick={() => setAttempt(value => value + 1)} className="dashboard-secondary-button mt-3">Reintentar</button>}
          {!loading && settings && missing.length > 0 && <p className="mt-4 text-sm text-ink-soft">Para empezar falta: {missing.join(', ')}.</p>}
          {!loading && settings && missing.length === 0 && <p className="mt-4 text-sm font-semibold text-ink">Todo listo: Flowt revisa tu correo cada pocos minutos.</p>}
        </>}
    </div>

    {enabled && settings && <>
      <div className="dashboard-surface p-5 sm:p-6">
        <div className="flex items-start gap-3">
          <span className="dashboard-icon !h-9 !w-9 bg-brand-tint text-brand-ink shrink-0"><Mail size={16} /></span>
          <div className="min-w-0 flex-1">
            <h4 className="font-bold text-ink">Gmail</h4>
            {connected
              ? <p className="mt-1 text-sm text-ink-soft break-words">Conectado como <span className="font-semibold text-ink">{connection?.gmail_account}</span> · Última lectura: {formatDateTime(connection?.last_read_at)}</p>
              : <p className="mt-1 text-sm text-ink-soft">Te llevará a Google para que des permiso de solo lectura. Solo se leen los correos que lleguen desde ese momento.</p>}
          </div>
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          <button onClick={() => void connect()} disabled={!!busy} className={connected ? 'dashboard-secondary-button' : 'dashboard-primary-button'}>
            {busy === 'connect' ? 'Abriendo Google…' : connected ? 'Cambiar de cuenta' : 'Conectar Gmail'}
          </button>
          {connected && <button onClick={() => void disconnect()} disabled={!!busy} className="dashboard-danger-button">{busy === 'disconnect' ? 'Desconectando…' : 'Desconectar'}</button>}
        </div>
      </div>

      <form className="dashboard-surface p-5 sm:p-6 flex flex-col gap-5" onSubmit={event => { event.preventDefault(); void save(); }}>
        <div>
          <label htmlFor="mail-gemini-key" className="dashboard-label">Clave de Gemini</label>
          <p className="mt-1 text-xs text-ink-soft">
            {settings.has_gemini_api_key ? 'Ya tienes una guardada (cifrada). Escribe otra solo si quieres cambiarla.' : <>Créala gratis en <a href="https://aistudio.google.com/apikey" target="_blank" rel="noreferrer" className="font-semibold text-brand-ink underline">Google AI Studio</a>. También sirve para leer tickets.</>}
          </p>
          <div className="mt-2 flex flex-col gap-2 sm:flex-row">
            <input id="mail-gemini-key" type="password" autoComplete="off" spellCheck={false} value={apiKey} onChange={event => setApiKey(event.target.value)}
              placeholder={settings.has_gemini_api_key ? '•••••••• guardada' : 'Pega aquí tu clave'} className="field flex-1" />
            {settings.has_gemini_api_key && <button type="button" onClick={() => void removeKey()} disabled={!!busy} className="dashboard-secondary-button shrink-0">{busy === 'remove-key' ? 'Eliminando…' : 'Eliminar clave'}</button>}
          </div>
        </div>

        <div>
          <label htmlFor="mail-senders" className="dashboard-label">Remitentes de tus bancos</label>
          <p className="mt-1 text-xs text-ink-soft">La dirección exacta desde la que te escribe cada banco, una por línea. Solo se leen esos correos.</p>
          <textarea id="mail-senders" rows={3} value={sendersText} onChange={event => setSendersText(event.target.value)}
            placeholder="notificaciones@tubanco.es" className="field mt-2 w-full font-mono text-sm" />
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="mail-threshold" className="dashboard-label">Confianza para apuntar solo (%)</label>
            <p className="mt-1 text-xs text-ink-soft">Por debajo, el movimiento queda en Correos para que lo revises. Nunca baja de 90.</p>
            <input id="mail-threshold" type="number" min={0} max={100} value={threshold} onChange={event => setThreshold(Number(event.target.value))} className="field mt-2 w-full" />
          </div>
          <div>
            <label htmlFor="mail-retention" className="dashboard-label">Guardar el texto del correo (días)</label>
            <p className="mt-1 text-xs text-ink-soft">Después se borra el cuerpo y se queda solo el movimiento.</p>
            <input id="mail-retention" type="number" min={1} max={3650} value={retention} onChange={event => setRetention(Number(event.target.value))} className="field mt-2 w-full" />
          </div>
        </div>

        <div>
          <label htmlFor="mail-model" className="dashboard-label">Modelo de Gemini</label>
          <p className="mt-1 text-xs text-ink-soft">Se usa para leer los correos y escanear tickets. Flash Lite tiene más peticiones gratis al día.</p>
          <select
            id="mail-model"
            value={GEMINI_MODELS.some(option => option.id === model) ? model : CUSTOM_MODEL}
            onChange={event => setModel(event.target.value === CUSTOM_MODEL ? '' : event.target.value)}
            className="field mt-2 w-full"
          >
            {GEMINI_MODELS.map(option => <option key={option.id} value={option.id}>{option.label}</option>)}
            <option value={CUSTOM_MODEL}>Otro modelo…</option>
          </select>
          {!GEMINI_MODELS.some(option => option.id === model) && (
            <input aria-label="Nombre del modelo" placeholder="gemini-…" spellCheck={false} value={model} onChange={event => setModel(event.target.value)} className="field mt-2 w-full font-mono text-sm" />
          )}
        </div>

        <label className="flex items-center gap-3 text-sm font-semibold text-ink">
          <input type="checkbox" checked={active} onChange={event => setActive(event.target.checked)} className="h-4 w-4" />
          Activar la lectura automática
        </label>

        <div><button type="submit" disabled={!!busy} className="dashboard-primary-button">{busy === 'save' ? 'Guardando…' : 'Guardar'}</button></div>
      </form>
    </>}
  </section>;
}
