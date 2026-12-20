# Flowt · front nuevo

Rediseño completo de Flowt (React 19 + TypeScript + Vite). Nació como prototipo con datos locales y se está conectando a **aether-backend**.

## Modos

| `VITE_DATA_SOURCE` | Qué usa |
| --- | --- |
| vacío | Demo y cuentas de prueba guardadas en el navegador (IndexedDB). |
| `api` | aether-backend: sesión Sanctum por cookie y `/api/v1/flowt/*`. La demo sigue disponible. |

En desarrollo, Vite reenvía `/api`, `/sanctum` y `/broadcasting` a `AETHER_API_URL` (por defecto `http://localhost:8000`), así que el backend tiene que incluir `localhost:5173` en `SANCTUM_STATEFUL_DOMAINS`.

```bash
npm ci
VITE_DATA_SOURCE=api npm run dev   # contra aether-backend
npm run typecheck && npm test      # tipos y 105 pruebas
```

## Estado de la conexión con aether-backend

**Fase 1 (hecha): lectura.** `src/data/aether/` carga carteras, categorías, movimientos, bancos, suscripciones, correos, revisiones, ajustes y conexiones, y los convierte al `Book` que usan las pantallas (`book.ts`, con pruebas en `tests/aether-book.test.ts`). Los saldos, repartos, deudas y compensaciones vienen calculados por el servidor; el navegador no recalcula ni sube dinero.

- Se guardan en el servidor el tema (preferencias de la cuenta), el inicio del período, el umbral de compras pequeñas y las horas semanales.
- Filtros guardados, horizonte de previsión y avisos leídos se quedan en este dispositivo.
- El resto de operaciones (registrar o editar movimientos, carteras, traspasos, suscripciones, correos, tickets, categorías…) se rechazan con un aviso y no tocan nada.
- El PIN sigue siendo local del dispositivo; el del backend (`/flowt/settings/pin`) aún no se usa.
- Sin tiempo real: se refresca al volver a la pestaña y cada minuto.
- Las suscripciones tienen su propio catálogo en la API (`streaming`, `musica`…); en pantalla se muestran con la categoría de gasto equivalente.

**Fase 2 (pendiente): escrituras.** Cada acción de `store.commit(...)` pasará a llamar a su endpoint REST (`POST /transactions`, `/wallets/{id}/loan`, `/mail/emails/{id}/approve`…) en vez de modificar el libro en el navegador. Después: PIN del backend, Reverb, lector de tickets y pantalla de consentimiento de MCP.
