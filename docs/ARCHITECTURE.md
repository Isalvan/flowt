# Arquitectura

## Visión general

Flowt separa la experiencia web del proceso que transforma correos bancarios en datos financieros.

```text
┌──────────┐   OAuth   ┌────────────────────┐
│  Gmail   │ ────────→ │ Sincronizador Python│
└──────────┘            └─────────┬──────────┘
                                  │
                                  ├──→ Gemini
                                  │
                                  ▼
┌──────────┐  Firebase SDK  ┌────────────┐
│ React PWA│ ←────────────→ │ Firestore  │
└────┬─────┘                └────────────┘
     │
     └── Firebase Authentication
```

## Frontend

El frontend se encuentra en `src/` y utiliza React, TypeScript y Vite.

### Capas principales

- `src/components/`: vistas y componentes de interfaz organizados por dominio.
- `src/hooks/useFinanceData.ts`: suscripciones a Firestore y operaciones financieras.
- `src/context/PrivacyContext.tsx`: estado de privacidad visual.
- `src/utils/`: reglas reutilizables para movimientos y suscripciones.
- `src/utils/monthEndForecast.ts`: previsión del saldo por cartera a fin de mes con ritmo de gasto, suscripciones pendientes y reparto de nómina.
- `src/types/`: contratos TypeScript compartidos.
- `src/firebase.ts`: inicialización del SDK web de Firebase.

### Origen de datos

`src/api/backend.ts` elige al cargar entre Firestore (por defecto) y la API de aether-backend. En modo API, `useFinanceData` delega en `useApiFinanceData` y los proveedores de categorías, bancos, preferencias y PIN usan la API, con las mismas formas de datos para las pantallas. Detalles y huecos pendientes en [MIGRACION-API.md](MIGRACION-API.md).

Firebase Authentication establece la identidad del usuario. Las consultas y escrituras incluyen el UID propietario y las reglas de Firestore aplican el aislamiento en el servidor.

## Sincronizador

El backend se encuentra en `tracker-backend/`.

- `main.py`: orquestación del ciclo de sincronización y persistencia.
- `gmail_client.py`: autenticación OAuth, búsqueda y lectura de mensajes.
- `ai_parser.py`: extracción estructurada mediante Gemini.
- `fallback_logic.py`: tratamiento alternativo cuando la extracción principal no produce un resultado utilizable.
- `manual/`: utilidades de migración o mantenimiento.
- `tests/`: pruebas del backend.

El proceso utiliza el permiso OAuth `gmail.modify` para leer notificaciones y actualizar sus etiquetas tras procesarlas. Los mensajes se filtran, normalizan y convierten en movimientos. Los resultados que requieren confirmación se guardan para revisión manual.

## Conector MCP y servicio de revisión

Flowt expone un conector compatible con el protocolo Model Context Protocol (MCP) y una API HTTP para la revisión de movimientos bancarios y la gestión de conexiones:

- **Conector MCP**: permite a asistentes de IA externos (como Claude o ChatGPT) consultar y operar datos financieros mediante autorización OAuth 2.1 con PKCE (ámbitos `flowt:read` y `flowt:write`), o ejecutar revisiones automáticas desatendidas con un token de larga duración (`flowt:review`).
- **API web de revisión**: permite a la aplicación web consultar el historial de revisiones, revertir revisiones automáticas y realizar ediciones de movimientos con reasignación coherente de saldos y carteras, autenticándose con Firebase ID tokens.
- **Escaneo de tickets** (`POST /api/tickets/scan`): recibe la foto de un ticket, la envía a Gemini y devuelve comercio, fecha, total y líneas validados. No guarda la imagen. Ver [tickets.md](tickets.md).

El repositorio cuenta con dos implementaciones independientes del servicio:

- **Python / Flask (`tracker-backend/mcp_server.py`)**: basada en Flask y el SDK de Firebase Admin, diseñada para ejecución local o en Google Cloud Run mediante contenedor (`tracker-backend/Dockerfile.review`).
- **Cloudflare Worker (`mcp-worker/`, configurado mediante `wrangler.json`)**: orientada a ejecución serverless en Cloudflare Workers, utilizando Web Crypto y la API REST directa de Firestore sin dependencias del SDK de Node ni de Firebase Admin.

Cualquiera de las dos implementaciones puede respaldar la aplicación web y atender a los clientes MCP.

## Modelo de datos

Las colecciones principales de Firestore son:

| Colección | Propósito |
|---|---|
| `movimientos` | Ingresos, gastos y transferencias |
| `huchas` | Carteras, objetivos y reglas de reparto |
| `suscripciones` | Gastos recurrentes |
| `correos_pendientes` | Mensajes pendientes de revisión |
| `correos_historico` | Resultado e historial de procesamiento |
| `stats` | Agregados por UID de usuario |

Los documentos de dominio incluyen `id_propietario` o utilizan el UID como identificador cuando corresponde.

Un gasto puede llevar el campo opcional `ticket` (`comercio`, `lineas` con `d`, `i` y `p`, `personas` y `escaneado_at`) con el detalle del ticket escaneado y, si se repartió, la parte de cada persona. El importe del movimiento sigue siendo el total y el reparto no modifica saldos.

### Préstamos entre carteras

Desde Traspaso se puede activar «Es un préstamo», elegir un importe y devolverlo en 1–36 meses. La operación transfiere el saldo completo entre dos carteras activas que no sean de metálico, exige saldo suficiente y una receptora sin deuda pendiente. Crea dos movimientos internos con el mismo `transfer_id`, sin alterar las estadísticas de ingresos y gastos.

La receptora guarda `deuda_pendiente`, `deuda_con` y `deuda_cuota` (euros). La cuota se calcula redondeando hacia arriba el importe en céntimos dividido por los meses. Con cada nómina se devuelve como máximo esa cuota, limitada por la deuda restante y por lo que reciba la cartera en ese ingreso. Si varias reglas le asignan dinero, comparten el límite de cuota; otros ingresos no devuelven préstamos con cuota. Se asume una nómina al mes y no se guarda el mes pagado.

Las deudas sin cuota positiva mantienen la subsanación anterior: se devuelve todo lo posible con cualquier ingreso repartido. Los motores JS y Python comparten casos de prueba en `tracker-backend/finance/distribution_cases.json`. La web y los servicios pasan la cartera completa al motor, incluido `deuda_cuota`; el sincronizador conserva ese campo al superponer los saldos y deudas del correo actual.

El registro `reparto_aplicado.deudas` conserva su formato para permitir la reversión. Los aplicadores no modifican la cuota al saldar una deuda; cada préstamo nuevo la fija y una subsanación desde cero la borra. Ampliar una subsanación con la misma prestamista conserva la cuota, y cambiar de prestamista exige resolver primero la deuda. Revertir una deuda elimina también su cuota; al transferir una deuda por borrado de cartera se hereda la cuota si la asignada no tenía deuda propia.

## Flujo de sincronización

1. GitHub Actions o una ejecución local inicia `main.py`.
2. El cliente OAuth consulta Gmail con el filtro configurado.
3. El contenido se normaliza y se entrega al parser.
4. El parser produce datos estructurados.
5. La aplicación valida el resultado y decide entre persistencia automática y revisión manual.
6. Firestore actualiza movimientos, carteras, estadísticas e historial.
7. El frontend recibe los cambios mediante listeners en tiempo real.

## Límites de confianza

- Gmail, el HTML del correo y su remitente son entradas externas.
- La respuesta del modelo es una entrada no confiable hasta ser validada.
- Firebase Admin opera con IAM y no con las reglas del SDK cliente.
- El frontend no conserva secretos administrativos.
- GitHub Actions reconstruye credenciales efímeras desde su almacén de secretos.

## Decisiones de diseño

- Frontend y sincronizador pueden desplegarse de forma independiente.
- La configuración se suministra mediante variables de entorno.
- Los archivos de credenciales locales no forman parte del repositorio.
- La revisión manual conserva los casos ambiguos fuera del flujo automático.
- Las operaciones financieras reutilizan utilidades de dominio para mantener reglas coherentes.
