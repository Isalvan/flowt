# Flowt

Finanzas personales. Instrucciones para cualquier agente; lo que pida Alvaro en la tarea manda.

## Lo vigente
- `main` es la versión del VPS (`flowt.aetherhub.es`), en modo API contra aether-backend. **Cada push a `main` publica en producción**, y también publica el APK.
- La versión de Firebase vive en la rama `firebase` y solo recibe arreglos. No hagas `firebase deploy` desde `main`.
- La app que se publica (web y APK) es `web/`, desde el 2026-12-24. `src/` es el front anterior: no se publica, pero `web/` reutiliza parte de `src/utils` y `src/types`.
- Los saldos los calcula el servidor. El cliente nunca envía un saldo.
- La previsión de fin de mes, las suscripciones detectadas y el Wrapped se calculan aquí, no en el backend.
- La marca de Renta que pone Alvaro gana siempre a la que propone Gemini.
- Sin avisos por correo.
- La configuración de cada instalación va solo en `flowt.config.json` (`npm run config:apply`).
- Los errores se avisan a Sentry solo desde la versión publicada, sin importes, correos ni datos de salud (AETHER-ERRORES-1 y 2).

## Cómo se programa aquí
- TypeScript estricto, sin `any` salvo que se justifique. Componentes, hooks y acceso a datos van separados.
- `src/api/` habla con el backend y traduce a los tipos de pantalla. El dinero viaja en céntimos enteros y solo pasa a euros al mostrarlo.
- Los datos usan nombres en español (`movimientos`, `huchas`); las pantallas no llaman a la API directamente.
- El servidor MCP y el de Python (`mcp-worker/`, `tracker-backend/`) se mantienen iguales entre sí.
- El enlace al Hub sale del catálogo del backend, nunca escrito a mano.
- No aumentes `eslint-suppressions.json` para que pase un cambio.

Comprobar en `web/`: `npm run typecheck`, `npm test`, `npm run build`. Si tocas `src/`, también en la raíz: `npm run lint`, `npm test -- --run`, `npm run build`. Si tocas `tracker-backend`, también `python -m pytest tracker-backend`. Más en [CONTRIBUTING.md](CONTRIBUTING.md).

## Antes de programar
- Haz lo que se pide y nada más. Mira cómo está resuelto ya en el repo antes de añadir una dependencia, una capa o una abstracción.
- El porqué de las decisiones está en el repo privado `Isalvan/aether-vault`. Entra por su `INDICE.md`, sigue al índice de este proyecto (`indice/flowt.md`) y abre solo la nota que necesites. En el PC y el VPS está clonado junto a los demás repos; en la nube, añádelo a la sesión.
- En dinero, login o datos, pregunta antes a Alvaro qué tiene que pasar en cada situación, con ejemplos. Sus respuestas se apuntan en el vault y cada una tiene un test con su código en el nombre (`FLOWT-…-1`). Se escribe el test antes que el código, tiene que fallar primero, y no se borra ni se cambia sin que él cambie la regla.

## Al terminar
- Deja una línea `Decisiones:` en tu último mensaje y en la descripción de la PR, con lo que haya decidido Alvaro, o `Decisiones: ninguna`. Sin ella, la PR sale en rojo.
- Una decisión nueva se apunta en el vault (su `AGENTS.md` dice cómo). Si cambia una regla de este archivo, cámbiala también aquí.
- Conversación, documentación, commits y PRs en español. Commits a nombre de Alvaro, sin `Co-Authored-By`.
- Di qué has probado de verdad y qué no.
