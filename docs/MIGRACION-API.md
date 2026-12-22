# Flowt sobre aether-backend (migración en curso)

Flowt puede leer y escribir sus datos en la API de [aether-backend](https://github.com/Isalvan/aether-backend) en lugar de Firestore. **Firestore sigue siendo el origen por defecto**: el modo API solo se activa a propósito y la app de cada día no cambia.

Guía del lado del backend: `aether-backend/docs/frontend/migracion-flowt.md`.

## Cómo probarlo

1. Arranca el backend en el PC (`docker compose up -d` en `aether-backend`). En su `.env`, `AETHER_GOOGLE_RETURN_URLS=http://localhost:5173/` si vas a entrar con Google (Flowt pide volver a su propia dirección; la consola sigue con `AETHER_GOOGLE_RETURN_URL`).
2. En Flowt: `npm run dev` y abre `http://localhost:5173/?backend=api`. La elección se guarda en el navegador; `?backend=firestore` o `?backend=default` vuelven atrás. Para una compilación entera en modo API: `VITE_DATA_BACKEND=api`.
3. Entra con el correo y la contraseña de tu cuenta de Aether, o con Google. Flowt se activa solo para la cuenta si está disponible.

El proxy de Vite manda `/api`, `/sanctum` y `/broadcasting` a `http://localhost:8000` (`AETHER_API_URL` para otro destino), así que todo es del mismo origen y no hace falta CORS. Variables nuevas en `.env.example`.

Para tener datos reales hay que importar antes la exportación de Firebase en el backend (`aether-backend/docs/flowt/importacion.md`).

## Cómo está hecho

| Pieza | Archivo |
|---|---|
| Interruptor Firestore/API | `src/api/backend.ts` |
| Cliente HTTP: cookies de sesión, CSRF (`X-XSRF-TOKEN`), reintento tras 419, errores en español | `src/api/client.ts` |
| Sesión: `/auth/me`, contraseña, Google por redirección (con `return` y `reauth`), activación de Flowt | `src/api/session.ts` |
| Tiempo real: Reverb (`users.{id}`, `resource.changed`) y, sin websocket, recarga al volver a la ventana y tras cada escritura | `src/api/realtime.ts` |
| Traducción API ↔ tipos de pantalla (`Movimiento`, `Hucha`, `Suscripcion`), céntimos ↔ euros | `src/api/mappers.ts`, `src/api/money.ts` |
| Datos y acciones de las pantallas | `src/hooks/useApiFinanceData.ts` (mismo contrato que `useFinanceData`) |
| Categorías y bancos | `src/context/api/` |
| Preferencias y PIN | `PreferencesContext.tsx` y `PrivacyContext.tsx` (rama por modo) |
| Lectura de tickets | `src/utils/ticketApi.ts` (`POST /flowt/receipts/scan`) |
| Correos del banco (Ajustes): clave de Gemini propia (se envía una vez, el backend la guarda cifrada y solo devuelve `has_gemini_api_key`), remitentes, umbral, retención, activar; Gmail por OAuth de solo lectura con la pantalla de Google. Para volver a Flowt tras el permiso, `FLOWT_GMAIL_RETURN_URL=http://localhost:5173/?backend=api` en el backend | `src/components/ajustes/CorreosBancoView.tsx`, `src/utils/mailSettings.ts` |
| Revisión automática: historial, dudas, reglas categoría → cartera; ediciones del usuario por `POST /transactions/{id}/edit` | `src/api/reviews.ts` |

Las pantallas no se han tocado: siguen usando sus tipos y reciben los datos de la API ya traducidos. El dinero viaja en céntimos enteros y solo se pasa a euros al mostrarlo. El cliente nunca escribe un saldo: lo calcula el servidor.

Equivalencias principales:

- Borrar un movimiento es **anularlo** (`POST /transactions/{id}/void`).
- Cambiar de cartera o convertir gasto ↔ ingreso es **corregirlo** (`POST /transactions/{id}/correct`).
- Una transferencia es un solo movimiento en la API y dos patas en pantalla (`{id}:out`, `{id}:in`).
- Un ingreso sin cartera lo reparte el servidor con las reglas de nómina.
- Borrar una cartera con movimientos la **archiva** (la API responde 409 al borrado y se pasa a `is_active=false`).
- El PIN lo guarda el servidor; el navegador ya no guarda ningún hash.

## Acceso manual

La ruta oculta de acceso manual inicia sesión en el backend con `chati@<VITE_FIREBASE_PROJECT_ID>.firebaseapp.com` (o `VITE_MANUAL_ACCOUNT_EMAIL`) y la contraseña escrita. Esa cuenta se crea en el backend como cualquier otra (`php artisan aether:invite`) con Flowt activado; tiene sus propios datos, como en Firebase.

## Qué sigue en Firebase

- Nada de datos. El historial de revisiones automáticas, sus dudas y las reglas categoría → cartera van contra el backend (`src/api/reviews.ts`).
- Conexiones con asistentes y pantalla `/conectar`: en modo API van contra `/api/v1/account/mcp-oauth/*` y `/api/v1/account/mcp-connections` (`src/utils/connectionsApi.ts`). Usan el OAuth del backend (PR #87, fusionado). El backend debe tener `AETHER_MCP_FLOWT_CONSENT_URL` apuntando a `https://<flowt>/conectar`. Si hay que iniciar sesión con Google desde `/conectar`, Flowt guarda la petición y vuelve a ella después.
- El modo demo es local y funciona igual en los dos modos.

## Huecos de la API

Lo que la API todavía no permite. No se ha parcheado en el frontend: la app avisa con «todavía no está disponible con el servidor de Aether» o lo aproxima como se indica.

| # | Pantalla | Qué falta | Por qué importa | Qué hace hoy el modo API |
|---|---|---|---|---|
| 1 | Inicio (saldo actual, ingresos y gastos históricos) | ~~Totales históricos de ingresos y gastos (lo que era `stats/{uid}`), p. ej. en `meta` del listado o `GET /transactions/summary`~~ Cerrado en aether-backend | Sin ellos hay que descargar todo el histórico para la cifra principal de Inicio | `GET /transactions/summary` sin fechas: ingresos y gastos históricos brutos, la misma cifra que `stats/{uid}` |
| 2 | Inicio, aviso de cargos duplicados | ~~Guardar «no es duplicado» (`duplicados_descartados`)~~ Cerrado en aether-backend | El aviso volvería a salir siempre | Guardado en el servidor (`POST /transactions/{id}/duplicates/{other}/dismiss`); el aviso no vuelve a salir |
| 3 | Inicio, propuestas de compensación | ~~Guardar «descartar propuesta» (`compensaciones_descartadas`)~~ Cerrado en aether-backend | La propuesta volvería a salir | Guardado en el servidor (`POST /transactions/{ingreso}/compensation-proposals/{gasto}/dismiss`) |
| 4 | Lista de movimientos | ~~Sugerencia de categoría con confianza (`categoria_sugerida`, `categoria_confianza`) en el recurso~~ Cerrado en aether-backend | La lista ofrece «¿es Alimentación?» para confirmar con un toque | `suggested_category` con confianza; la lista ofrece confirmarla como en Firestore |
| 5 | Lista de movimientos, detalle del ticket y reparto | ~~El ticket dentro de `TransactionResource` (o un `include=receipt`)~~ Cerrado en aether-backend | Hoy haría falta una petición `/receipt` por movimiento | El ticket viene dentro del movimiento (`receipt`) y se ve en la lista, el detalle y el reparto |
| 6 | Lista de movimientos | ~~`code` de la categoría en `TransactionResource.category`~~ Cerrado en aether-backend | Flowt usa los códigos del catálogo | `category.code` en el recurso |
| 7 | Añadir movimiento manual «interno» | ~~Ingreso o gasto que no cuenta en estadísticas (`es_interno`) fuera de transferencias y ajustes~~ Cerrado en aether-backend | Movimientos entre cuentas propias que no son traspasos entre carteras | `is_internal` al crear el ingreso o gasto |
| 8 | Eliminar cartera con deuda | ~~Pasar la deuda de la cartera borrada a otra (modo «deuda» del modal)~~ Cerrado en aether-backend | Hoy se puede en Firestore | `POST /wallets/{id}/close` con modo «deuda»; los modos «automático» y «manual» mandan el mismo reparto que calculaba Firestore |
| 9 | Editar cartera (principal / resto) | ~~Cambiar la cartera principal o la de «resto» en una sola operación~~ Cerrado en aether-backend | La API exige una sola principal activa; el frontend hace dos `PATCH` y, si falla el segundo, quedaría sin principal | El servidor cambia la principal y la de «resto» en la misma operación; Flowt hace un solo `PATCH` |
| 10 | Traspaso entre carteras | ~~Tope de objetivo en la cartera destino (el excedente va a la de «resto», como `cappedWalletCredit`)~~ Cerrado en aether-backend | Una cartera con tope puede pasarse del objetivo | El servidor aplica el tope y manda el excedente a la de «resto», como `cappedWalletCredit` |
| 11 | PIN | ~~Restablecer el PIN volviendo a entrar con Google~~ Cerrado en aether-backend #75 (`intent=reauth`) | | «Restablecer con Google» sale de Flowt a Google y, al volver, quita el PIN y abre «Configura tu PIN», igual que en Firestore. Quitar el PIN desde Ajustes sigue pidiendo haberlo introducido en esta pestaña |
| 12 | Ajustes, categoría → cartera (revisión automática) | ~~Reglas categoría → cartera para gastos~~ Cerrado en aether-backend (PR #80) | La asignación automática de gastos por categoría | `PUT /reviews/category-wallets/{categoría}`; el historial y las dudas de la revisión automática también salen del backend |
| 13 | Bandeja de correos | ~~Cuerpo del correo en el listado (o `include=body`)~~ Cerrado en aether-backend | Hoy se pide el detalle de cada correo pendiente | `?include=body` en el listado; una sola petición |
| 14 | Lectura de tickets | ~~Código de catálogo de la categoría sugerida~~ Cerrado en aether-backend | La API devuelve el id de la cuenta | `category.code` en el escaneo; si no, por etiqueta y si no «Otros gastos» |
| 15 | App Android | ~~Inicio de sesión nativo y registro de tokens push en el backend~~ Cerrado en aether-backend (rama del PR #75) | | En modo API la app manda el ID token de Google a `POST /auth/google/id-token` (entrar y «Restablecer con Google» sin salir de la app) y registra su token en `PUT /account/push-devices`; el backend avisa de los movimientos leídos del banco con el mismo texto. Falta que el móvil llegue al backend (VPS) |

Configuración (no son huecos de código):

- **CSP**: la política de seguridad solo deja hablar con Firebase y los Workers. Para publicar en modo API con el backend en otro origen, define en GitHub (Repository Variables) `VITE_API_BASE_URL` y, con tiempo real, `VITE_REVERB_HOST`/`VITE_REVERB_PORT`/`VITE_REVERB_SCHEME`; `AETHER_CSP_CONNECT_SRC` añade otros orígenes. El build añade esos orígenes al `connect-src` del `index.html` (web y Android) y el despliegue de Hosting los añade a la cabecera de `firebase.json` (`scripts/backend-csp.mjs`). Sin ellas la CSP no cambia.
- **Avisos de suscripción descartados**: siguen guardándose en el navegador, como en Firestore. La primera vez que se entra en modo API se copian los de la cuenta de Firebase de ese navegador y los ids se traducen con `POST /api/v1/flowt/imported-ids` (mapa de la importación).

- App Android en modo API: compilar con `VITE_DATA_BACKEND=api` y `VITE_API_BASE_URL=<URL pública del backend>`. La app se sirve como `https://flowt-63536.web.app`, así que para el backend es otro sitio: ese origen en `SANCTUM_STATEFUL_DOMAINS` y `CORS_ALLOWED_ORIGINS`, y cookies con `SESSION_SAME_SITE=none` y `SESSION_SECURE_COOKIE=true` (o servir la API bajo el mismo dominio).
- En el backend, `GOOGLE_ID_TOKEN_AUDIENCES` = el ID de cliente web del proyecto de Firebase de Flowt (con el que Android firma el ID token) y `FCM_CREDENTIALS` = ruta al JSON de una cuenta de servicio de ese proyecto con permiso de Firebase Cloud Messaging.

- La dirección de Flowt (origen + `/`) tiene que estar en `AETHER_GOOGLE_RETURN_URLS` del backend para entrar con Google y para «Restablecer con Google».
- En producción, el origen de Flowt tiene que estar en `SANCTUM_STATEFUL_DOMAINS` y `CORS_ALLOWED_ORIGINS`, o servirse detrás del mismo dominio que la API.

## Antes de cambiar el interruptor por defecto

1. Importar los datos reales de Firebase en el backend.
2. Comparar cifras pantalla a pantalla en los dos modos sobre los mismos datos.
3. Fusionar el PR #80 del backend (revisión asistida y hueco 12), del que depende Flowt para editar movimientos y las reglas categoría → cartera.
