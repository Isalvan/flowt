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
npm run typecheck && npm test      # tipos y pruebas
```

## Estado de la conexión con aether-backend

**Lectura.** `src/data/aether/` carga carteras, categorías, movimientos, bancos, suscripciones, correos, revisiones, ajustes y conexiones, y los convierte al `Book` que usan las pantallas (`book.ts`, pruebas en `tests/aether-book.test.ts`). Los saldos, repartos, deudas y compensaciones vienen calculados por el servidor.

**Escrituras.** Las pantallas siguen describiendo cada cambio como `commit(op)`. En modo API, `updateBook` aplica la operación sobre una copia (para validar con las reglas de la pantalla) y `writes.ts` traduce la diferencia a llamadas REST: movimientos nuevos, editados o anulados, retiradas de efectivo, ajustes, compensaciones, avisos descartados, carteras (crear, editar, orden, principal y remanente, reactivar), categorías y su cartera, suscripciones, bancos y saldo de referencia, correos aprobados o descartados, revisiones deshechas y accesos revocados. Los saldos nunca se envían: después de cada cambio se vuelve a leer todo. Pruebas en `tests/aether-writes.test.ts`.

Las operaciones que el servidor calcula con reglas propias pasan su llamada explícita (`remote` en `writes.ts`): traspasos, préstamos, retirar una cartera, cubrir el saldo mínimo, devolver una deuda, reasignar un gasto y convertir un movimiento.

- Solo en este dispositivo: color e icono de carteras y categorías, filtros guardados, horizonte de previsión y avisos leídos.
- Del front anterior (`data/aether/previous.ts`): el color de cada cartera (por posición) y su icono (por nombre), los filtros guardados, las sugerencias descartadas, las personas de los tickets y los Wrapped ya vistos.
- El Wrapped en historias (`features/wrapped/`) usa los cálculos de `../src/utils/wrapped`. `utilities.css` son las clases de Tailwind que necesita, generadas una vez.
- El lector de tickets usa `POST /receipts/scan` (Gemini en el servidor; las fotos de más de 2 MB se reducen antes).
- PIN, sesión y tiempo real son los del backend (`pin.ts`, `session.ts`, `realtime.ts`).
- Permisos de asistentes (`connections.ts`), correos del banco (Ajustes → Correos), Renta (Informes) y retiradas con banco (FLOWT-BANCOS) van como en la app actual.
- Los hábitos (Análisis → Hábitos) reutilizan los cálculos de `../src/utils` a través de `domain/legacy.ts`.
- Android: `src/native/` solo se carga dentro de Capacitor. Sentry solo avisa desde la versión publicada.
- Se publica desde aquí: `deploy-vps.yml` y el APK construyen `web/`. Para volver al front anterior, se revierte ese cambio en los workflows.
- Publicado bajo una subruta (`vite build --base=/nuevo/`) no registra el service worker, para no pisar el de otra app en la raíz.
