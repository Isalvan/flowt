# Flowt · Comprobación del inventario

Se conserva la numeración de los 148 puntos del archivo adjunto. Cada bloque enlaza los módulos del frontend y, cuando existen, las pruebas automáticas relacionadas. La segunda columna reproduce el criterio original. La última identifica dependencias adicionales para verificar el flujo en producción.

## Alcance de las pruebas

- 100 pruebas de datos y reglas de negocio con Vitest.
- 17 pruebas en Chromium contra la compilación de producción. Incluyen [cambio de tema fotograma a fotograma](../e2e/theme.spec.ts), [separación de cuentas y filtros](../e2e/accounts.spec.ts), [saldo, privacidad, navegación, animaciones, PIN y exportación](../e2e/flowt.spec.ts) y [transiciones, teclado, gráficos y formularios con una conexión lenta o interrumpida](../e2e/polish.spec.ts).
- 25 vistas distintas revisadas en dos rondas. La primera cubrió 17 vistas a 320, 390, 834 y 1440 píxeles. La segunda cubrió 14 a 320, 390, 768 y 1366 píxeles, incluidas las secciones de Análisis, Bandeja y Previsión. No hubo desbordamiento horizontal de la página en las 124 comprobaciones. El análisis automático con axe a 390 y 1440 píxeles en la primera ronda y a 390 y 768 en la segunda no detectó incidencias dentro de las reglas WCAG 2.0 y 2.1 A y AA seleccionadas. La comprobación manual con lectores de pantalla y dispositivos físicos sigue pendiente.
- En la demo se usan cuentas de prueba, operaciones ficticias y un ticket de ejemplo. Las cuentas reales, la entrega de correo, la extracción de datos de una imagen, el conector y los servicios nativos necesitan sus integraciones. Los enlaces a pruebas documentan ejemplos comprobados en cada bloque. Una prueba de un bloque puede cubrir solo parte de sus condiciones.
- La demo nueva reconstruye los saldos con las mismas reglas que se usan al registrar una operación. La diferencia inicial de 4,20 € entre bancos y carteras corresponde al café pendiente de asignar a una entidad. Las demos guardadas conservan su historial.

## Reproducción

Ejecuta `npm ci` y `npm run dev` en la carpeta del proyecto. Para comprobar las reglas y la compilación ejecuta `npm test` y `npm run build`. En PowerShell, con Chromium de Playwright instalado, usa `$env:FLOWT_PREVIEW="1"` y después `npm run test:e2e` para probar la compilación. Consulta la [documentación de la aplicación](../src/pages/Documentation.tsx) para configurar los servicios.

## 1–3 · Acceso y cuentas

[Access.tsx](../src/pages/Access.tsx) · [service.ts](../src/data/service.ts) · [store.ts](../src/store.ts)

Pruebas relacionadas en [accounts.spec.ts](../e2e/accounts.spec.ts).

| Nº | Requisito | Entorno de comprobación |
| --- | --- | --- |
| 1 | Acceder con Google desde la web o la aplicación nativa, recuperar la sesión existente y cerrarla. Rechazar las cuentas sin autorización y comunicar la denegación de acceso. | Google, servicio y aplicación nativa |
| 2 | Permitir el acceso por usuario y contraseña a la cuenta específicamente habilitada y distinguir los fallos de conexión de un exceso de intentos. | Validación del servidor en producción |
| 3 | Consultar la identidad de la cuenta en uso y mantener separados sus movimientos, preferencias y datos de demostración. | Aplicación local |

## 4–8 · Bloqueo y verificación

[Access.tsx](../src/pages/Access.tsx) · [AccountSecurity.tsx](../src/pages/settings/AccountSecurity.tsx) · [security.ts](../src/data/security.ts) · [store.ts](../src/store.ts)

Pruebas relacionadas en [flowt.spec.ts](../e2e/flowt.spec.ts) · [accounts.spec.ts](../e2e/accounts.spec.ts).

| Nº | Requisito | Entorno de comprobación |
| --- | --- | --- |
| 4 | Iniciar Flowt con los datos protegidos, ocultar los importes y la identidad mientras dure el bloqueo y permitir volver a bloquear sin cerrar sesión. | Aplicación local |
| 5 | Crear y confirmar un PIN de cuatro cifras, usarlo para desbloquear, cambiarlo o eliminarlo. Aplicar esperas crecientes tras intentos fallidos hasta un máximo de 30 segundos. | Aplicación local |
| 6 | Recuperar el acceso si se olvida el PIN verificando de nuevo la misma cuenta de Google. | Google y servicio de recuperación |
| 7 | Activar o desactivar el desbloqueo biométrico o mediante la credencial del dispositivo cuando sea compatible y exista un PIN. Ofrecer el PIN si falla la verificación. | Credencial del dispositivo |
| 8 | Retomar la acción protegida tras desbloquear correctamente y mantenerla sin ejecutar si se cancela la verificación. | Aplicación local |

## 9 · Cambios en otras sesiones

[service.ts](../src/data/service.ts) · [store.ts](../src/store.ts)

| Nº | Requisito | Entorno de comprobación |
| --- | --- | --- |
| 9 | Actualizar los datos financieros de la cuenta al recibir cambios, incluidos los movimientos generados a partir de avisos bancarios de Gmail. | Servicio y conexión con Gmail |

## 10–15 · Avisos bancarios

[Inbox.tsx](../src/pages/Inbox.tsx) · [MailDetail.tsx](../src/features/MailDetail.tsx) · [activity.ts](../src/domain/activity.ts)

Pruebas relacionadas en [insights-activity.test.ts](../tests/insights-activity.test.ts).

| Nº | Requisito | Entorno de comprobación |
| --- | --- | --- |
| 10 | Consultar cuántos correos requieren revisión, su fecha, un extracto y el motivo por el que necesitan intervención. | Proveedor de correo en producción |
| 11 | Leer el correo pendiente como texto o en su formato original cuando esté disponible, con el contenido externo restringido. | Proveedor de correo en producción |
| 12 | Proponer a partir del correo el tipo de operación, el importe en euros, el comercio o remitente de Bizum, la fecha y la cartera inicial. | Propuesta del servicio en producción |
| 13 | Corregir los datos antes de aprobar el correo. Exigir concepto, importe positivo y fecha. Para gastos, elegir una cartera distinta de la automática de suscripciones. Para ingresos, elegir destino único o reparto automático. | Servicio en producción |
| 14 | Aprobar el correo para crear el movimiento y actualizar saldos, o descartarlo previa confirmación. Retirarlo de pendientes en ambos casos e impedir que se procese dos veces si otra sesión ya lo resolvió. | Conflictos remotos por versión |
| 15 | Consultar hasta 50 correos procesados recientemente, tanto automáticos como aprobados a mano, con fecha, contenido original disponible y referencias a los movimientos generados. | Servicio en producción |

## 16 · Mensaje de origen

[MovementDetail.tsx](../src/features/MovementDetail.tsx)

| Nº | Requisito | Entorno de comprobación |
| --- | --- | --- |
| 16 | Abrir en Gmail el mensaje de origen de un movimiento si conserva un identificador válido. | Gmail con permiso de acceso |

## 17–22 · Movimientos y efectivo

[MovementForm.tsx](../src/features/MovementForm.tsx) · [movements.ts](../src/domain/ledger/movements.ts)

Pruebas relacionadas en [ledger.test.ts](../tests/ledger.test.ts).

| Nº | Requisito | Entorno de comprobación |
| --- | --- | --- |
| 17 | Registrar un gasto o ingreso manual en euros con concepto obligatorio, importe positivo, fecha de operación y medio de pago. | Aplicación local |
| 18 | Elegir un banco para una operación bancaria. Si hay bancos configurados, proponer el primero y permitir cambiarlo. | Aplicación local |
| 19 | Descontar un gasto de la cartera elegida y proponer la principal por defecto. Si no la hay, usar la primera activa disponible. | Aplicación local |
| 20 | Destinar un ingreso bancario íntegro a una cartera o repartirlo automáticamente entre las activas. | Aplicación local |
| 21 | Registrar cobros y pagos en metálico sin asociarles banco y crear la cartera de efectivo si hace falta. | Aplicación local |
| 22 | Registrar una retirada como salida de una cartera bancaria y entrada en efectivo por el mismo importe. Exigir saldo suficiente, vincular ambos apuntes y excluirlos de ingresos y gastos externos. | Aplicación local |

## 23–26 · Actividad y filtros

[Movements.tsx](../src/pages/Movements.tsx) · [ActivityRows.tsx](../src/features/ActivityRows.tsx) · [activity.ts](../src/domain/activity.ts)

Pruebas relacionadas en [insights-activity.test.ts](../tests/insights-activity.test.ts).

| Nº | Requisito | Entorno de comprobación |
| --- | --- | --- |
| 23 | Consultar los diez movimientos más recientes con fecha, concepto, tipo, importe original y neto, categoría, banco, cartera y origen cuando estén disponibles. | Aplicación local |
| 24 | Combinar la búsqueda por concepto con filtros por categoría, revisión pendiente, banco, cartera, tipo, importe mínimo y máximo y fecha. Permitir borrar todos los filtros. | Aplicación local |
| 25 | Acotar la actividad a los últimos siete días, el mes natural actual, los últimos 90 días o un intervalo personalizado. | Aplicación local |
| 26 | Incluir en el filtrado los bancos configurados y los detectados en los movimientos, sin repetir nombres por diferencias de mayúsculas. | Aplicación local |

## 27–28 · Historial y paginación

[History.tsx](../src/features/History.tsx) · [store.ts](../src/store.ts)

| Nº | Requisito | Entorno de comprobación |
| --- | --- | --- |
| 27 | Consultar el historial completo en tandas de 15 movimientos y buscar por concepto o importe, con opción de limitar los resultados a ingresos o a gastos. | Aplicación local |
| 28 | Incorporar operaciones antiguas a la búsqueda aunque aún no se hayan consultado. Si falla la carga, conservar las coincidencias disponibles e informar de que faltan resultados hasta reintentar. | Paginación remota y fallos de red |

## 29–32 · Corrección y clasificación

[MovementDetail.tsx](../src/features/MovementDetail.tsx) · [CategoryForm.tsx](../src/features/CategoryForm.tsx) · [activity.ts](../src/domain/activity.ts)

Pruebas relacionadas en [insights-activity.test.ts](../tests/insights-activity.test.ts).

| Nº | Requisito | Entorno de comprobación |
| --- | --- | --- |
| 29 | Corregir el concepto de un movimiento, impedir que quede vacío y conservar el concepto original cuando exista. | Aplicación local |
| 30 | Asignar o cambiar una categoría compatible con el tipo de operación. Distinguir las categorías confirmadas de las propuestas. | Aplicación local |
| 31 | Crear y aplicar una categoría propia para gastos, ingresos o ambos. Admitir nombres de 1 a 50 caracteres y evitar duplicados cuando coincidan los tipos de operación. | Aplicación local |
| 32 | Proponer una categoría a partir del concepto, el comercio o una clasificación recibida. Indicar el motivo y la confianza y permitir confirmar o corregir la propuesta. | Aplicación local |

## 33–34 · Asociaciones con carteras

[CategoriesTab.tsx](../src/pages/settings/CategoriesTab.tsx) · [WalletDetail.tsx](../src/features/WalletDetail.tsx) · [activity.ts](../src/domain/activity.ts)

Pruebas relacionadas en [insights-activity.test.ts](../tests/insights-activity.test.ts).

| Nº | Requisito | Entorno de comprobación |
| --- | --- | --- |
| 33 | Asociar una categoría de gasto a una cartera bancaria activa para futuras revisiones. Cambiar o quitar la asociación sin mover gastos anteriores. | Aplicación local |
| 34 | Consultar qué categorías corresponden a cada cartera y corregir asociaciones cuando la categoría o la cartera ya no esté disponible. | Aplicación local |

## 35–38 · Reasignación y conversión

[MovementDetail.tsx](../src/features/MovementDetail.tsx) · [Conversion.tsx](../src/features/Conversion.tsx) · [movements.ts](../src/domain/ledger/movements.ts) · [distribution.ts](../src/domain/ledger/distribution.ts)

Pruebas relacionadas en [ledger.test.ts](../tests/ledger.test.ts).

| Nº | Requisito | Entorno de comprobación |
| --- | --- | --- |
| 35 | Reasignar un gasto bancario externo a otra cartera válida, devolver el importe a la anterior y descontarlo de la nueva. Impedir el cambio si se perdería saldo. | Aplicación local |
| 36 | Convertir un ingreso en gasto, revertir el reparto original y elegir la cartera a la que se carga el gasto. | Aplicación local |
| 37 | Convertir un gasto en ingreso, devolver el cargo original y anticipar el reparto automático del ingreso con los límites y las deudas vigentes. | Aplicación local |
| 38 | Personalizar el reparto de una conversión añadiendo o quitando asignaciones fijas, porcentuales o del remanente, incluso varias para la misma cartera. Exigir que la suma cuadre al céntimo y aplicar los importes explícitos sin recalcular topes ni deudas. | Aplicación local |

## 39–45 · Compensaciones y reembolsos

[Inbox.tsx](../src/pages/Inbox.tsx) · [Compensate.tsx](../src/features/Compensate.tsx) · [MovementDetail.tsx](../src/features/MovementDetail.tsx) · [reviews.ts](../src/domain/reviews.ts)

Pruebas relacionadas en [reconcile-reviews.test.ts](../tests/reconcile-reviews.test.ts).

| Nº | Requisito | Entorno de comprobación |
| --- | --- | --- |
| 39 | Contar y reunir las revisiones pendientes de categoría, compensación y posible duplicado. Incluir propuestas de compensación aunque la categoría ya esté confirmada. | Aplicación local |
| 40 | Sugerir posibles reembolsos por afinidad de fecha, importe y concepto. Excluir movimientos internos, importes agotados, parejas ya vinculadas o descartadas e ingresos identificados como nómina. | Aplicación local |
| 41 | Aceptar la pareja y el importe sugeridos, modificar el reparto o descartar la propuesta sin crear una compensación. | Aplicación local |
| 42 | Buscar operaciones de signo contrario y repartir un ingreso entre varios gastos o compensar un gasto con varios ingresos, incluidos pagos por Bizum. | Aplicación local |
| 43 | Admitir compensaciones parciales, indicar el total asignado y el pendiente e impedir que se supere el importe disponible en cualquiera de las operaciones. | Aplicación local |
| 44 | Consultar los movimientos vinculados y deshacer las compensaciones de un gasto o los repartos de un ingreso. Recalcular los importes netos afectados. | Aplicación local |
| 45 | Contabilizar como gasto el importe pendiente tras los reembolsos y como ingreso solo la parte sin asignar. Excluir las transferencias internas de los cálculos de ingresos y gastos. | Aplicación local |

## 46–48 · Duplicados

[Inbox.tsx](../src/pages/Inbox.tsx) · [reviews.ts](../src/domain/reviews.ts)

Pruebas relacionadas en [reconcile-reviews.test.ts](../tests/reconcile-reviews.test.ts).

| Nº | Requisito | Entorno de comprobación |
| --- | --- | --- |
| 46 | Detectar posibles cargos duplicados de los últimos 60 días por banco, concepto normalizado e importe al céntimo. Excluir suscripciones identificadas y apuntes del mismo correo. | Aplicación local |
| 47 | Comparar cargos separados por un máximo de 15 minutos si ambos tienen hora o del mismo día si falta alguna hora. Priorizar las parejas más próximas y contar cada pareja una sola vez. | Aplicación local |
| 48 | Revisar ambos cargos y descartar el aviso de forma persistente sin eliminar ninguno de los movimientos. | Aplicación local |

## 49–50 · Reversión de movimientos

[MovementDetail.tsx](../src/features/MovementDetail.tsx) · [movements.ts](../src/domain/ledger/movements.ts) · [distribution.ts](../src/domain/ledger/distribution.ts)

Pruebas relacionadas en [ledger.test.ts](../tests/ledger.test.ts).

| Nº | Requisito | Entorno de comprobación |
| --- | --- | --- |
| 49 | Eliminar un movimiento previa confirmación, deshacer su efecto sobre los saldos y actualizar las compensaciones relacionadas. Para un ingreso, recuperar el reparto registrado, incluidas deudas amortizadas y aportaciones extra cuando corresponda. | Aplicación local |
| 50 | Revertir juntas las dos operaciones de una retirada interna al eliminarla. Impedir la reversión si falta el apunte vinculado o alguna cartera necesaria. | Aplicación local |

## 51 · Descarga de actividad

[Movements.tsx](../src/pages/Movements.tsx) · [reports.ts](../src/domain/reports.ts)

Pruebas relacionadas en [reconcile-reports.test.ts](../tests/reconcile-reports.test.ts).

| Nº | Requisito | Entorno de comprobación |
| --- | --- | --- |
| 51 | Exportar la actividad filtrada a CSV con identificador, fecha, tipo, concepto, categoría, estado de clasificación, importe bruto, importe neto y cartera. | Aplicación local |

## 52–57 · Carteras y aportaciones

[Wallets.tsx](../src/pages/Wallets.tsx) · [WalletForm.tsx](../src/features/WalletForm.tsx) · [WalletDetail.tsx](../src/features/WalletDetail.tsx) · [distribution.ts](../src/domain/ledger/distribution.ts)

Pruebas relacionadas en [ledger.test.ts](../tests/ledger.test.ts) · [integration.test.ts](../tests/integration.test.ts).

| Nº | Requisito | Entorno de comprobación |
| --- | --- | --- |
| 52 | Crear y editar carteras con nombre, regla de aportación y objetivo de ahorro opcional. Elegir una única cartera principal para los gastos generales y una única destinataria del remanente. | Aplicación local |
| 53 | Repartir cada ingreso automático por orden de prioridad. Cubrir primero las cantidades fijas, después los extras de nómina y luego los porcentajes sobre el ingreso original, sin superar el dinero disponible. Destinar el sobrante a la cartera de remanente o, en su defecto, a la principal disponible. | Aplicación local |
| 54 | Impedir repartos automáticos con porcentajes que sumen más del 100 % y redondear las asignaciones a céntimos. | Aplicación local |
| 55 | Fijar un tope en el objetivo de ahorro, desviar el exceso al remanente y avisar del importe que quede sin asignar si se agota la capacidad. | Aplicación local |
| 56 | Configurar una aportación extra positiva para uno o varios meses del año, modificarla o desactivarla. Aplicarla una sola vez por mes de nómina y excluir las carteras de efectivo, internas y de suscripciones. | Aplicación local |
| 57 | Consultar por cartera el saldo actual, la regla de aportación, los extras programados, el progreso hacia el objetivo y si ya se alcanzó. | Aplicación local |

## 58–59 · Traspasos y préstamos

[Transfer.tsx](../src/features/Transfer.tsx) · [wallets.ts](../src/domain/ledger/wallets.ts) · [WalletMoment.tsx](../src/ui/WalletMoment.tsx)

Pruebas relacionadas en [ledger.test.ts](../tests/ledger.test.ts) · [flowt.spec.ts](../e2e/flowt.spec.ts).

| Nº | Requisito | Entorno de comprobación |
| --- | --- | --- |
| 58 | Traspasar dinero entre carteras distintas por un importe positivo que no exceda el saldo de origen. Anticipar los saldos resultantes y el exceso sobre el objetivo. Impedir que todo el importe vuelva al origen por falta de capacidad. | Aplicación local |
| 59 | Prestar dinero entre carteras sin aplicar el tope de ahorro. Excluir el efectivo y las destinatarias con deuda pendiente. Elegir entre 1 y 36 meses y calcular la cuota por nómina al céntimo. | Aplicación local |

## 60–66 · Deudas, mínimos, bajas y restauración

[WalletDetail.tsx](../src/features/WalletDetail.tsx) · [WalletForm.tsx](../src/features/WalletForm.tsx) · [Wallets.tsx](../src/pages/Wallets.tsx) · [wallets.ts](../src/domain/ledger/wallets.ts)

Pruebas relacionadas en [ledger.test.ts](../tests/ledger.test.ts).

| Nº | Requisito | Entorno de comprobación |
| --- | --- | --- |
| 60 | Definir el saldo mínimo que se quiere recuperar en una cartera y de qué otra cartera tomar el dinero. Si no se indica prestamista, recurrir a la de remanente o a la principal disponible. | Aplicación local |
| 61 | Cubrir a petición la diferencia hasta ese saldo y registrar la deuda. Permitir ampliarla con la misma prestamista conservando la cuota e impedir que se contraiga con otra mientras siga pendiente. | Aplicación local |
| 62 | Consultar la deuda y su prestamista, devolverla con futuras aportaciones o por cuotas de nómina y revertir el saldo pendiente entre ambas carteras si la prestamista sigue disponible. | Aplicación local |
| 63 | Impedir la eliminación de la única cartera y de la gestionada automáticamente para las suscripciones. | Aplicación local |
| 64 | Eliminar una cartera con fondos y redistribuirlos automáticamente o asignar cantidades concretas a las restantes hasta cuadrar el saldo. | Aplicación local |
| 65 | Eliminar una cartera endeudada y elegir cuál asume la deuda. Si se elige la prestamista original, cancelar la deuda y advertir de la pérdida. | Aplicación local |
| 66 | Consultar las carteras inactivas y restaurarlas para volver a operar con ellas. | Aplicación local |

## 67–68 · Captura y lectura de tickets

[main.tsx](../src/main.tsx) · [sw.js](../public/sw.js) · [App.tsx](../src/App.tsx) · [TicketEditor.tsx](../src/features/TicketEditor.tsx) · [service.ts](../src/data/service.ts)

| Nº | Requisito | Entorno de comprobación |
| --- | --- | --- |
| 67 | Fotografiar o seleccionar un ticket y, en Android, recibir una imagen compartida desde otra aplicación. Esperar al inicio de sesión y al desbloqueo antes de procesar la imagen compartida. | Cámara y Android |
| 68 | Extraer los datos de la imagen, revisar el resultado y reintentar la lectura o registrar el gasto manualmente si falla. Usar un ticket de ejemplo en la demo o cuando el servicio de lectura no esté configurado. | Servicio de lectura de imágenes |

## 69–76 · Edición, coincidencias y reparto

[TicketEditor.tsx](../src/features/TicketEditor.tsx) · [MovementDetail.tsx](../src/features/MovementDetail.tsx) · [tickets.ts](../src/domain/tickets.ts)

Pruebas relacionadas en [reconcile-tickets.test.ts](../tests/reconcile-tickets.test.ts) · [integration.test.ts](../tests/integration.test.ts).

| Nº | Requisito | Entorno de comprobación |
| --- | --- | --- |
| 69 | Corregir comercio, fecha, total, categoría, descripción e importe de cada línea. Exigir comercio y descripciones de hasta 120 caracteres, fecha no futura y total positivo de hasta 10.000 en la moneda del ticket. | Aplicación local |
| 70 | Detectar un gasto externo sin ticket a un máximo de tres días y un céntimo de diferencia. Priorizar la coincidencia del comercio y después la fecha más cercana. | Aplicación local |
| 71 | Adjuntar únicamente el detalle al gasto coincidente sin volver a descontar dinero. Permitir descartar la coincidencia y registrar un gasto nuevo en efectivo o en una cartera bancaria activa. | Aplicación local |
| 72 | Guardar el ticket sin dividirlo o repartirlo entre un máximo de 12 participantes contando al usuario. Añadir, quitar y reutilizar nombres recientes de hasta 40 caracteres sin duplicados. | Aplicación local |
| 73 | Asignar cada línea a una o varias personas a partes iguales. Repartir entre todas las personas las líneas sin asignación. | Aplicación local |
| 74 | Avisar cuando la suma de las líneas difiera del total en más de cinco céntimos. Distribuir la diferencia proporcionalmente y ajustar el redondeo para que las partes sumen exactamente el total. | Aplicación local |
| 75 | Consultar y compartir o copiar el reparto con comercio, fecha, participantes, importes individuales y total. | Compartir depende del dispositivo |
| 76 | Recuperar el detalle del ticket desde el gasto, consultar qué corresponde a cada persona e identificar pagos ya recibidos mediante las compensaciones vinculadas. | Aplicación local |

## 77–81 · Ciclo de una suscripción

[SubscriptionForm.tsx](../src/features/SubscriptionForm.tsx) · [SubscriptionDetail.tsx](../src/features/SubscriptionDetail.tsx) · [subscriptions.ts](../src/domain/planning/subscriptions.ts)

Pruebas relacionadas en [planning.test.ts](../tests/planning.test.ts).

| Nº | Requisito | Entorno de comprobación |
| --- | --- | --- |
| 77 | Crear y editar suscripciones con nombre, importe positivo, fecha del primer o próximo cobro, categoría, cartera y frecuencia mensual, trimestral, semestral o anual. | Aplicación local |
| 78 | Registrar una suscripción compartida, fijar la parte propia entre cero y el coste total y calcular cuánto corresponde recuperar de las demás personas. | Aplicación local |
| 79 | Activar, pausar, reactivar o eliminar una suscripción. Pedir confirmación antes de eliminar su registro. | Aplicación local |
| 80 | Programar en Flowt la baja para el próximo cobro, consultar la fecha y deshacerla antes de que venza. Retirar el registro al cumplirse la fecha sin tramitar la baja con el proveedor externo. | Aplicación local |
| 81 | Calcular la próxima cuota respetando la frecuencia y el día de inicio. Ajustar el día al final del mes cuando ese día no exista. | Aplicación local |

## 82–84 · Costes y reserva mensual

[Subscriptions.tsx](../src/pages/Subscriptions.tsx) · [subscriptions.ts](../src/domain/planning/subscriptions.ts)

Pruebas relacionadas en [planning.test.ts](../tests/planning.test.ts).

| Nº | Requisito | Entorno de comprobación |
| --- | --- | --- |
| 82 | Filtrar suscripciones por categoría, contar activas e inactivas y ordenar las activas por coste anual. Consultar el coste mensual equivalente, el anual y el peso de cada una sobre el total anual activo. | Aplicación local |
| 83 | Comparar el coste íntegro con el propio, sumar el ahorro por gastos compartidos y calcular qué porcentaje del ingreso mensual habitual representan las cuotas activas cuando haya datos. | Aplicación local |
| 84 | Mantener automáticamente la aportación mensual de la cartera de suscripciones con las cuotas propias activas sin cartera específica o asignadas a ella. Consultar cuánto se reserva al mes y cuánto se ha acumulado. | Aplicación local |

## 85–89 · Servicios detectados, cambios y próximos cargos

[SubscriptionAlerts.tsx](../src/features/SubscriptionAlerts.tsx) · [Subscriptions.tsx](../src/pages/Subscriptions.tsx) · [subscriptions.ts](../src/domain/planning/subscriptions.ts)

Pruebas relacionadas en [planning.test.ts](../tests/planning.test.ts).

| Nº | Requisito | Entorno de comprobación |
| --- | --- | --- |
| 85 | Detectar posibles suscripciones entre gastos bancarios sin vincular con un único cargo mensual durante al menos tres meses consecutivos y el último en los 45 días anteriores. Admitir una desviación respecto a la mediana de hasta el mayor valor entre 1 € y el 15 %. | Aplicación local |
| 86 | Revisar el servicio detectado, el importe y los meses de recurrencia. Descartar la sugerencia o preparar un alta editable con los datos detectados. | Aplicación local |
| 87 | Avisar de subidas de precio cuando el último cargo supere la cuota registrada en más de 0,50 € y más del 2 %. Cuantificar el incremento mensual y anual. | Aplicación local |
| 88 | Ignorar una subida concreta o actualizar la cuota conservando la parte propia y avisando de que conviene revisarla. Permitir nuevos avisos ante cargos posteriores. | Aplicación local |
| 89 | Consultar los próximos cobros con su fecha, importe y días restantes. Calcular el total pendiente del mes y evitar repetir como pendiente un cargo ya registrado hoy. | Aplicación local |

## 90–91 · Calendario

[Calendar.tsx](../src/pages/Calendar.tsx) · [calendar.ts](../src/domain/planning/calendar.ts)

Pruebas relacionadas en [planning.test.ts](../tests/planning.test.ts).

| Nº | Requisito | Entorno de comprobación |
| --- | --- | --- |
| 90 | Consultar meses anteriores, el actual y futuros. Recuperar movimientos antiguos cuando hagan falta y distinguir operaciones realizadas de suscripciones y nóminas previstas. | Historial remoto al conectar una cuenta |
| 91 | Consultar por día ingresos, gastos y operaciones con su concepto, categoría y cartera. Calcular los totales del mes natural, el gasto medio por día transcurrido y el día de mayor gasto. | Aplicación local |

## 92–96 · Nóminas y ciclo salarial

[Salary.tsx](../src/features/Salary.tsx) · [calendar.ts](../src/domain/planning/calendar.ts) · [insights.ts](../src/domain/insights.ts)

Pruebas relacionadas en [planning.test.ts](../tests/planning.test.ts) · [insights-activity.test.ts](../tests/insights-activity.test.ts).

| Nº | Requisito | Entorno de comprobación |
| --- | --- | --- |
| 92 | Reconocer nóminas por categoría o concepto. Para estimar el día habitual de cobro, utilizar la mediana de hasta seis nóminas de los últimos 190 días y evitar duplicar una nómina ya recibida ese mes. | Aplicación local |
| 93 | Consultar fecha e importe de la última nómina, diferencia con la anterior, próxima fecha estimada y días restantes hasta el cobro. | Aplicación local |
| 94 | Consultar cuánto se destinó a ahorro, suscripciones y dinero libre, con el reparto por cartera. Distinguir el reparto registrado del reconstruido con reglas actuales para nóminas antiguas. | Aplicación local |
| 95 | Calcular cuánto se ha gastado de la parte libre desde el cobro, cuánto queda y qué importe diario está disponible hasta la siguiente nómina. Avisar si se supera esa parte libre. | Aplicación local |
| 96 | Consultar las suscripciones que vencen hasta la siguiente nómina con fechas, importes y suma, y comparar ingresos, gastos y excedente o déficit del ciclo salarial anterior. | Aplicación local |

## 97–102 · Resúmenes mensuales y anuales

[Reports.tsx](../src/pages/Reports.tsx) · [RecapsSection.tsx](../src/pages/reports/RecapsSection.tsx) · [RecapDetail.tsx](../src/pages/reports/RecapDetail.tsx) · [insights.ts](../src/domain/insights.ts)

Pruebas relacionadas en [insights-activity.test.ts](../tests/insights-activity.test.ts) · [flowt.spec.ts](../e2e/flowt.spec.ts).

| Nº | Requisito | Entorno de comprobación |
| --- | --- | --- |
| 97 | Generar resúmenes de los últimos 11 períodos mensuales cerrados según el inicio configurado, siempre que cada período tenga al menos cinco gastos computables. | Aplicación local |
| 98 | Generar en diciembre el resumen parcial del año hasta la fecha y en enero el resumen completo del año anterior, con el mismo mínimo de gastos. | Aplicación local |
| 99 | Identificar los resúmenes nuevos y recordar por usuario cuáles se han consultado. Permitir volver a consultar los que sigan disponibles. | Aplicación local |
| 100 | Resumir ingresos, gastos, ahorro, categorías predominantes, comercios frecuentes, días de mayor gasto, rachas sin compras y perfil de consumo. | Aplicación local |
| 101 | Seleccionar los hábitos más destacados de cada período y evitar repetir los del anterior cuando haya alternativas. Comparar cambios de categoría, comercios nuevos o abandonados, compras pequeñas y suscripciones. | Aplicación local |
| 102 | Compartir o copiar un resumen en texto con gasto total, número de compras, ahorro, categoría principal, comercio favorito y perfil de consumo según los datos disponibles. | Compartir depende del dispositivo |

## 103–105 · Entidades y asignación masiva

[Banks.tsx](../src/pages/Banks.tsx) · [BankForms.tsx](../src/features/BankForms.tsx) · [bankIdentity.ts](../src/data/bankIdentity.ts) · [banking.ts](../src/domain/banking.ts)

Pruebas relacionadas en [reconcile-banking.test.ts](../tests/reconcile-banking.test.ts).

| Nº | Requisito | Entorno de comprobación |
| --- | --- | --- |
| 103 | Añadir bancos desde el catálogo, los detectados en los movimientos o un nombre propio de 1 a 40 caracteres. Evitar duplicados aunque cambien las mayúsculas o los acentos. | Aplicación local |
| 104 | Consultar cuántas operaciones se asocian a cada banco y quitar una entidad previa confirmación sin borrar sus movimientos. | Aplicación local |
| 105 | Contar los movimientos sin banco, excluidos los internos y en efectivo, y asociarlos en bloque a una entidad elegida. | Aplicación local |

## 106–110 · Saldos, estimaciones y conciliación

[BankCard.tsx](../src/features/BankCard.tsx) · [BankForms.tsx](../src/features/BankForms.tsx) · [banking.ts](../src/domain/banking.ts)

Pruebas relacionadas en [reconcile-banking.test.ts](../tests/reconcile-banking.test.ts) · [demo-consistency.test.ts](../tests/demo-consistency.test.ts).

| Nº | Requisito | Entorno de comprobación |
| --- | --- | --- |
| 106 | Anotar el saldo real de cada banco entre −1.000.000 y 100.000.000 €. Al renovarlo, calcular y guardar la diferencia con la estimación anterior. | Aplicación local |
| 107 | Estimar el saldo bancario sumando los ingresos y restando los cargos posteriores a la última anotación. Para operaciones sin hora del mismo día, tener en cuenta cuándo se registraron. | Aplicación local |
| 108 | Consultar la antigüedad de cada anotación y cuántos movimientos se han registrado desde entonces. Avisar si supera los 30 días e identificar las entidades sin saldo de referencia. | Aplicación local |
| 109 | Comparar la suma de los saldos bancarios con las carteras activas excluyendo el efectivo. Calcular la diferencia global solo cuando todos los bancos tengan una referencia. | Aplicación local |
| 110 | Cuadrar una diferencia distinta de cero con una cartera activa que no sea de efectivo. Anticipar su nuevo saldo y registrar el ajuste como movimiento interno al confirmarlo. | Aplicación local |

## 111–112 · Período financiero

[PreferencesTab.tsx](../src/pages/settings/PreferencesTab.tsx) · [calendar.ts](../src/domain/planning/calendar.ts)

Pruebas relacionadas en [planning.test.ts](../tests/planning.test.ts).

| Nº | Requisito | Entorno de comprobación |
| --- | --- | --- |
| 111 | Configurar el inicio del período financiero en un día del 1 al 28 o en la fecha de nómina. Conservar la preferencia por usuario. | Aplicación local |
| 112 | Delimitar los períodos de nómina desde un cobro incluido hasta el siguiente excluido. Si aún no hay siguiente cobro, estimar el cierre un mes después. Usar el mes natural cuando falte una nómina anterior. | Aplicación local |

## 113–117 · Saldo, evolución y categorías

[Overview.tsx](../src/pages/Overview.tsx) · [Analysis.tsx](../src/pages/Analysis.tsx) · [charts.tsx](../src/ui/charts.tsx) · [insights.ts](../src/domain/insights.ts) · [store.ts](../src/store.ts)

Pruebas relacionadas en [insights-activity.test.ts](../tests/insights-activity.test.ts) · [flowt.spec.ts](../e2e/flowt.spec.ts).

| Nº | Requisito | Entorno de comprobación |
| --- | --- | --- |
| 113 | Consultar ingresos, gastos, diferencia neta, porcentaje de ingresos consumido y evolución acumulada del período actual, del anterior o de todo el historial sin alterar el saldo actual. | Aplicación local |
| 114 | Esperar a disponer del historial completo antes de presentar totales históricos. Comunicar los fallos de carga y permitir reintentar sin dar cifras parciales por definitivas. | Historial remoto y reintentos |
| 115 | Elegir como saldo de referencia el balance global o el de una cartera activa y alternar entre ambos conservando la preferencia. | Aplicación local |
| 116 | Comparar la evolución mensual de ingresos y gastos y consultar por separado el balance del período en curso. | Aplicación local |
| 117 | Desglosar el gasto por categoría, importe y porcentaje. Conservar las seis principales y reunir las demás en «Otras». | Aplicación local |

## 118–119 · Recorrido del dinero y exportación privada

[MoneyFlow.tsx](../src/features/MoneyFlow.tsx) · [flowDrawing.ts](../src/features/flowDrawing.ts) · [flow.ts](../src/domain/flow.ts)

Pruebas relacionadas en [insights-activity.test.ts](../tests/insights-activity.test.ts).

| Nº | Requisito | Entorno de comprobación |
| --- | --- | --- |
| 118 | Reconstruir el destino del dinero desde la nómina y los demás ingresos hasta cada categoría de gasto. Cuantificar lo que queda sin gastar o lo que se ha cubierto con ahorros previos. | Aplicación local |
| 119 | Revisar el flujo de dinero antes de descargarlo como PNG o compartirlo desde un dispositivo compatible. Incluir porcentajes y ocultar los importes monetarios en el archivo. | Compartir depende del dispositivo |

## 120–124 · Compras pequeñas, presupuestos y jornada

[Analysis.tsx](../src/pages/Analysis.tsx) · [PreferencesTab.tsx](../src/pages/settings/PreferencesTab.tsx) · [MovementDetail.tsx](../src/features/MovementDetail.tsx) · [insights.ts](../src/domain/insights.ts)

Pruebas relacionadas en [insights-activity.test.ts](../tests/insights-activity.test.ts).

| Nº | Requisito | Entorno de comprobación |
| --- | --- | --- |
| 120 | Definir el umbral de compra pequeña entre 1 y 100 €, con 5 € por defecto. Contar solo gastos netos positivos inferiores al umbral y excluir las suscripciones identificadas. | Aplicación local |
| 121 | Consultar cuántas compras pequeñas se hicieron, cuánto suman y qué porcentaje del gasto representan. Comparar el número y el total por comercio, incluidos los menos frecuentes. | Aplicación local |
| 122 | Indicar qué proporción del presupuesto mensual de una cartera representa cada gasto que consuma al menos un 5 % de ese presupuesto. | Aplicación local |
| 123 | Configurar entre 1 y 80 horas de trabajo semanales o retirar el dato. Calcular el valor de una hora dividiendo la última nómina entre las horas semanales multiplicadas por 52 y divididas entre 12. | Aplicación local |
| 124 | Expresar el gasto neto en tiempo de trabajo cuando equivalga al menos a media hora y se conozcan la nómina y la jornada. | Aplicación local |

## 125–126 · Cierre del mes

[MonthClose.tsx](../src/features/MonthClose.tsx) · [projections.ts](../src/domain/planning/projections.ts)

Pruebas relacionadas en [planning.test.ts](../tests/planning.test.ts).

| Nº | Requisito | Entorno de comprobación |
| --- | --- | --- |
| 125 | Estimar el saldo de cada cartera al cierre del mes natural y desglosar los días restantes, el gasto variable esperado, los cargos pendientes y el reparto de la nómina prevista si aún no se ha cobrado. | Aplicación local |
| 126 | Calcular el gasto variable diario con hasta 90 días de historial, sin duplicar suscripciones. Con menos de 14 días, advertir de la falta de datos y omitir esa estimación. | Aplicación local |

## 127–131 · Proyección y escenarios

[Forecast.tsx](../src/pages/Forecast.tsx) · [Scenarios.tsx](../src/features/Scenarios.tsx) · [projections.ts](../src/domain/planning/projections.ts)

Pruebas relacionadas en [planning.test.ts](../tests/planning.test.ts).

| Nº | Requisito | Entorno de comprobación |
| --- | --- | --- |
| 127 | Proyectar la evolución del saldo entre 1 y 60 meses y recordar el plazo elegido. Usar hasta tres meses recientes de actividad y exigir al menos un mes de historial e ingresos positivos. | Aplicación local |
| 128 | Separar el gasto variable de las cuotas programadas en la proyección y respetar sus fechas de cobro y baja. Consultar el saldo final, la variación, los extremos previstos y los momentos de saldo muy bajo. | Aplicación local |
| 129 | Estimar escenarios prudente y optimista con la variación del balance de los últimos tres a seis períodos completos. Si hay menos de tres, conservar la previsión central sin intervalo. | Aplicación local |
| 130 | Simular ingresos o gastos puntuales, cambios mensuales desde una fecha y la cancelación de suscripciones activas. Validar las fechas desde hoy hasta un máximo de 60 meses. | Aplicación local |
| 131 | Combinar supuestos, comparar el resultado con la proyección original y retirar uno o todos. Descartar las simulaciones al salir sin modificar saldos, movimientos ni suscripciones reales. | Aplicación local |

## 132–133 · Filtros locales de informes

[ExportSection.tsx](../src/pages/reports/ExportSection.tsx) · [useSavedFilters.ts](../src/pages/reports/useSavedFilters.ts) · [reports.ts](../src/domain/reports.ts)

Pruebas relacionadas en [reconcile-reports.test.ts](../tests/reconcile-reports.test.ts) · [accounts.spec.ts](../e2e/accounts.spec.ts).

| Nº | Requisito | Entorno de comprobación |
| --- | --- | --- |
| 132 | Preparar un informe del historial completo sin duplicar movimientos y acotarlo por fecha inicial y final, tipo, cartera y texto del concepto. Permitir restablecer los filtros. | Aplicación local |
| 133 | Guardar combinaciones de filtros con nombre, reutilizarlas y eliminarlas. Conservarlas localmente por usuario identificado. | Aplicación local |

## 134–137 · Totales, vista previa y formatos de informe

[ExportSection.tsx](../src/pages/reports/ExportSection.tsx) · [reports.ts](../src/domain/reports.ts) · [store.ts](../src/store.ts)

Pruebas relacionadas en [reconcile-reports.test.ts](../tests/reconcile-reports.test.ts) · [flowt.spec.ts](../e2e/flowt.spec.ts).

| Nº | Requisito | Entorno de comprobación |
| --- | --- | --- |
| 134 | Consultar antes de exportar el número de movimientos, el balance externo y los ajustes internos. Separar las devoluciones de los ingresos ordinarios y contrastar el balance histórico con los saldos de las carteras. | Aplicación local |
| 135 | Copiar el informe en JSON o Markdown con los movimientos seleccionados, las compensaciones, las carteras y las suscripciones activas según el formato elegido. | Aplicación local |
| 136 | Descargar el informe en CSV con importes brutos y netos, origen o destino y notas de compensación. Proteger los textos que una hoja de cálculo podría interpretar como fórmulas. | Aplicación local |
| 137 | Impedir la exportación del informe mientras los datos estén bloqueados, falte historial o no haya resultados. Permitir reintentar si falla la recuperación de movimientos antiguos. | Historial remoto y reintentos |

## 138–140 · Conector y consentimiento

[ConnectionsTab.tsx](../src/pages/settings/ConnectionsTab.tsx) · [Consent.tsx](../src/pages/Consent.tsx) · [service.ts](../src/data/service.ts)

| Nº | Requisito | Entorno de comprobación |
| --- | --- | --- |
| 138 | Consultar y copiar la dirección del conector para asistentes cuando el servicio esté configurado y la cuenta real esté desbloqueada. | Conector configurado y cuenta real |
| 139 | Revisar la aplicación solicitante, la cuenta, el destino y los permisos antes de autorizar una conexión. Permitir solo lectura o añadir escritura si se solicita, cambiar de cuenta o rechazar la solicitud. | Solicitud real de autorización |
| 140 | Consultar las aplicaciones conectadas, sus permisos, destino y fechas de actividad. Revocar cada acceso por separado y reintentar si falla la consulta. | Servicio de conexiones |

## 141–142 · Revisiones automáticas

[Inbox.tsx](../src/pages/Inbox.tsx) · [Revisions.tsx](../src/features/Revisions.tsx) · [activity.ts](../src/domain/activity.ts)

Pruebas relacionadas en [insights-activity.test.ts](../tests/insights-activity.test.ts).

| Nº | Requisito | Entorno de comprobación |
| --- | --- | --- |
| 141 | Consultar por páginas el historial de revisiones automáticas de la cuenta cuando el servicio esté habilitado. Comparar valores anteriores y nuevos de concepto, categoría, cartera y suscripción y deshacer revisiones que lo permitan. | Servicio de revisiones |
| 142 | Consultar incidencias y dudas pendientes de las revisiones, enviar respuestas de hasta 3.000 caracteres con contenido y comprobar que la duda queda resuelta. Permitir reintentar si falla el envío. | Servicio de revisiones |

## 143 · Avisos nativos

[AccountSecurity.tsx](../src/pages/settings/AccountSecurity.tsx) · [service.ts](../src/data/service.ts) · [store.ts](../src/store.ts)

| Nº | Requisito | Entorno de comprobación |
| --- | --- | --- |
| 143 | Autorizar notificaciones de movimientos en la aplicación nativa y desvincular el dispositivo de los avisos de la cuenta al cerrar sesión. | Aplicación nativa y servicio de avisos |

## 144 · Teclado

[App.tsx](../src/App.tsx)

Pruebas relacionadas en [flowt.spec.ts](../e2e/flowt.spec.ts).

| Nº | Requisito | Entorno de comprobación |
| --- | --- | --- |
| 144 | Usar atajos de teclado para crear una cartera (N), registrar un movimiento (M), traspasar dinero (T), consultar el historial (H), bloquear o desbloquear (P) y consultar los atajos (?). Ignorarlos mientras se escribe. | Aplicación local |

## 145–146 · Demo local y simulación

[seed.ts](../src/data/seed.ts) · [service.ts](../src/data/service.ts) · [Simulator.tsx](../src/features/Simulator.tsx)

Pruebas relacionadas en [demo-consistency.test.ts](../tests/demo-consistency.test.ts) · [accounts.spec.ts](../e2e/accounts.spec.ts).

| Nº | Requisito | Entorno de comprobación |
| --- | --- | --- |
| 145 | Probar Flowt sin iniciar sesión con movimientos, carteras, bancos, suscripciones y correos ficticios. Conservar los cambios de la demo en el dispositivo y permitir salir sin afectar a la cuenta real. | Aplicación local |
| 146 | Simular operaciones predefinidas o crear otras con tipo, concepto e importe positivo. Elegir la cartera para gastos y repartir los ingresos de prueba según las reglas vigentes. | Aplicación local |

## 147 · Calculadora pública

[Access.tsx](../src/pages/Access.tsx)

| Nº | Requisito | Entorno de comprobación |
| --- | --- | --- |
| 147 | Calcular sin iniciar sesión el tiempo de trabajo equivalente al precio de una compra a partir del sueldo mensual y una referencia de 160 horas mensuales. Admitir precios de ejemplo y cantidades propias. | Aplicación local |

## 148 · Ayuda pública

[Documentation.tsx](../src/pages/Documentation.tsx)

| Nº | Requisito | Entorno de comprobación |
| --- | --- | --- |
| 148 | Consultar la documentación pública de Flowt sobre funcionamiento, arquitectura, despliegue y configuración del servicio. | Aplicación local |
