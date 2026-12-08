# Invariantes del proyecto Remesas

Última actualización: 2026-12-08

Estas reglas protegen datos existentes, cálculos del negocio y la capacidad de instalar actualizaciones. Se deben revisar antes de modificar código funcional, persistencia, navegación, PWA o Android. Si una tarea exige cambiar una de ellas, debe tratarse como una decisión técnica explícita, no como un efecto secundario.

## Datos y compatibilidad

- Los datos del negocio viven en el dispositivo, principalmente en IndexedDB. `js/db.js` conserva compatibilidad con localStorage y realiza las migraciones previstas.
- Nunca borres, reinicies ni sustituyas datos existentes para resolver un defecto. No cambies nombres de campos, IDs o estructuras persistidas sin una migración compatible y reversible.
- Mantén compatibles los respaldos antiguos. Antes de cambiar el esquema o los formatos, revisa exportación/importación y datos ya guardados.
- Los envíos históricos con `tipo: 'precio_especial'` son datos legacy, no una función activa: no crear nuevos ni borrarlos o reescribirlos durante lecturas. Se muestran como envíos normales según `cliente_id`/`trabajador_id`; abrir y cancelar su edición debe conservar las entregas persistidas y la clave de deduplicación de respaldos.
- Las preferencias visuales guardadas por `prefs.js` están separadas del respaldo general; no asumas que se exportan con la base de datos.
- Archivar historial no equivale a eliminar. Los registros archivados siguen participando en cálculos y relaciones.
- Las divisas tienen dos nombres con responsabilidades distintas: `nombre` es la clave interna fija usada en todas las relaciones y `nombre_visible` es la etiqueta que se muestra al usuario. Nunca guardes `nombre_visible` en operaciones, deudas, filtros ni relaciones internas; un renombrado solo cambia `nombre_visible`.
- La pestaña visible «Negocio con» usa internamente la tabla `compradores`; no renombres esa tabla, sus campos de relación ni sus claves en respaldos. En compras, el vínculo es opcional e informativo: guarda snapshots separados de nombre, nombre completo, carnet, teléfono, dirección y nota; no altera saldos ni crea deuda por sí mismo. La deuda de compra sigue dependiendo solo de la opción existente de pago pendiente.
- Las bases locales anteriores sin `nombre_visible` deben migrarse asignando `nombre_visible = nombre`. Los respaldos JSON incluyen ambos campos; al importar archivos antiguos se aplica el mismo valor de respaldo. Un conflicto de etiqueta visible no puede cambiar la clave interna ni sobrescribir una etiqueta local personalizada.

## Integridad funcional

- Operaciones de envíos, ventas, compras, gastos e In/Out pueden afectar saldos, deudas, historial, panel y búsqueda. Las transferencias internas restan de la divisa origen y suman a la destino, sin ganancia ni conversión automática. Una edición o eliminación debe revertir exactamente los efectos previos.
- En envíos normales, al agregar un destinatario se precarga la cantidad global menos las cantidades anteriores cuya divisa coincide exactamente con la divisa global; nunca se convierten ni mezclan divisas. Si el remanente es negativo, se muestra tal cual y no se bloquea la incorporación del destinatario. Editar la cantidad o divisa de un destinatario recalcula todos los posteriores con esa regla y no altera los anteriores; el recálculo prevalece sobre ediciones manuales posteriores. Al eliminar, si quedan dos o más se conservan sus valores; si queda uno, se normaliza a cantidad y divisa globales; si quedan cero, se usa la entrega global. Envíos existentes con un único destinatario se muestran normalizados al global al abrir su edición, sin mutar DB hasta guardar.
- La consolidación de `Me deben` es solo visual: no fusiona ni reemplaza los registros individuales. Se agrupa por comprador (nombre normalizado) + divisa + tipo de deuda; nunca se mezclan divisas ni tipos. El cobro de un grupo marca cada registro una vez y aplica su efecto de balance correspondiente.
- Una venta y su deuda conservan un snapshot del nombre y los datos de contacto del comprador. Desactivar/eliminar un comprador de Entregas no puede borrar la referencia histórica.
- La presentación de compradores siempre usa `nombre_completo` si contiene texto; de lo contrario usa `nombre`, sin concatenarlos. Los snapshots `comprador_nombre` y `comprador_nombre_completo` se mantienen separados y las claves de agrupación/relaciones no cambian por esta regla visual.
- El envío a mensajero es una invitación a WhatsApp con texto preparado, no un envío automático. Al notificar un grupo se incluyen todas las divisas pendientes del comprador y se persiste el último mensajero/fecha en las deudas afectadas.
- La importación debe tolerar respaldos antiguos sin `compradores` ni `transferencias`, remapear IDs referenciados y deduplicar operaciones antes de aplicar efectos incrementales al balance. El emparejamiento de fichas con la misma clave visible es uno-a-uno por archivo: no colapses dos IDs fuente en una sola ficha local (en especial compradores homónimos). Al fusionar en una base vacía y sin saldos locales, las divisas adoptan el saldo del snapshot del respaldo y no vuelven a sumar los movimientos incluidos; sobre una base con datos se conserva la fusión incremental. No cambies la clave/formato de cifrado para añadir tablas.
- Clientes, trabajadores, destinatarios y mensajeros pueden tener referencias históricas. Comprueba desactivación y eliminación antes de cambiar su comportamiento.
- El nombre de una deuda de envío en «Pagar a» se genera solo con `personaDeudaEnvio(envio, entrega)`: con 0 o 1 split usa el cliente/trabajador; con 2 o más, el destinatario del split. No construyas ese texto en otro sitio (el normalizador del arranque también lo usa).
- La tarifa de mensajero aplicada se guarda como copia en `deuda.tarifa_mensajero`; balance, historial e importación leen esa copia, nunca la ficha actual del mensajero. Toda vía que elimine o descarte una deuda de «Pagar a» pagada con tarifa aplicada debe llamar a `revertirTarifaMensajero(d)`; en «Me deben» se usa `liberarTarifaMensajero(d, idsEliminados)`, que pasa la tarifa a otro registro cobrado del mismo viaje o la revierte. En «Me deben» la tarifa se cobra una sola vez por viaje (`mensajero_notificado_id` + `mensajero_notificado_fecha`). El recargo dominical es un adicional a la tarifa base, configurable por mensajero (100 por defecto) y desactivado por defecto; solo se calcula si la fecha local de pago/cobro es domingo, la tarifa base es positiva, la divisa es válida, el checkbox está activo y la operación original es posterior o igual a la fecha de corte de esta versión. La fecha de corte se conserva localmente fuera de los respaldos; las operaciones anteriores y las tarifas ya aplicadas no se recalculan. En «Pagar a» se evalúa cada deuda/split, incluidos los registros manuales que notificaron explícitamente un mensajero desde su detalle (una tarifa por deuda manual); en «Me deben» el recargo solo se añade si todas las deudas incluidas en el viaje son posteriores o iguales al corte y se conserva una sola tarifa por notificación. La copia histórica guarda el total y el desglose de tarifa base/recargo.
- No reabras un modal encima de otra copia de sí mismo: los IDs internos se duplican y `getElementById` devuelve el oculto. Cierra el anterior (`closeModal()`) antes de volver a abrirlo.
- `adjustBalance` nunca pierde un movimiento en silencio: si la divisa no existe, avisa en pantalla (`avisarDivisaInexistente`). En «Pagar a» la tarifa es por destinatario (cada destinatario es un viaje); en «Me deben», por aviso al mensajero.
- Mantén `Ajustes` como último elemento del menú principal.
- El menú principal tiene 14 entradas; Compras y Ventas se presentan bajo **Operaciones** en la ruta `#/operaciones`, con `operacionesTab` en memoria (`compra` o `ventas`). Sus tablas, lógica, balances y secciones del buscador siguen separadas. Los enlaces heredados `#/compras` y `#/ventas` deben abrir la pestaña correspondiente.
- Mantén el aviso de actualización como decisión de la persona usuaria. Ni la PWA ni la APK deben reemplazar la interfaz en uso sin la confirmación prevista.
- No amplíes la superficie del puente `AndroidBridge` ni expongas métodos nativos a JavaScript sin revisar el impacto de seguridad del WebView.
- La selección de teléfonos usa `AndroidBridge.pickContact()` y el permiso Android `READ_CONTACTS`, declarado en el Manifest y solicitado en tiempo de ejecución únicamente al pulsar 👤. Si se deniega, la entrada manual debe seguir disponible; si se deniega permanentemente, ofrece acceso a los ajustes de la app.
- Con permiso concedido, el selector consulta `ContactsContract.CommonDataKinds.Phone.CONTENT_URI` y muestra localmente los nombres y números telefónicos de la agenda, un número por fila y con búsqueda. Solo se leen los campos de nombre y teléfono necesarios para elegir; no se consultan otros datos, no se sube la agenda y no se persiste una copia de los contactos.
- Los botones 👤 solo se muestran cuando existe el puente nativo. Todo campo telefónico presente o futuro debe usar `input[type="tel"]` para recibir el control común, incluso cuando se inserte dinámicamente.
- Al recibir un número de un contacto, elimina todos los caracteres que no sean dígitos; con exactamente 8 dígitos antepone `53`; para cualquier otra longitud conserva los dígitos; siempre agrega `+` al inicio. Si no quedan dígitos o se cancela la selección, no modifiques el campo. Esta normalización no se aplica a números escritos manualmente.
- Los mensajes de WhatsApp deben contener saltos de línea reales (`\n` en cadenas JavaScript), nunca la secuencia literal `\\n`; aplica `encodeURIComponent()` una sola vez al mensaje completo al construir la URL. `AndroidBridge.openExternal()` no debe volver a codificarla.

## Navegación y presentación de divisas

- **Operaciones** es una agrupación visual, no una fusión de datos: Compra y Ventas conservan sus registros, formularios, historiales y efectos contables separados. Al entrar por primera vez se selecciona Compra; al alternar pestañas se conserva el estado en memoria de la sesión. El título superior refleja la pestaña activa.
- El nombre visible de una divisa se puede modificar únicamente desde Balance → Editar divisa. Debe ser obligatorio, tener como máximo 30 caracteres y no duplicar otra etiqueta tras normalizar mayúsculas, tildes y espacios. El cambio requiere confirmación explícita.
- Los valores de los selectores y las comparaciones/filtros internos usan siempre `nombre`; las etiquetas, listados, paneles, historiales, búsqueda y reportes muestran `nombre_visible`.
- En las tarjetas de divisa del Balance general, «Editar divisa» debe ser un botón de ancho propio; pulsar el espacio vacío de su fila no abre el editor. «Copiar valor» copia el saldo vigente formateado con `fmtMoney()` y `nombreDivisaVisible()` sin alterar datos, y confirma con un check temporal de 2 segundos. Este control no aparece dentro del editor ni en otros módulos.

## Fondo de trabajadores y deudas de sus envíos (2026-12-03)

- Los trabajadores antiguos sin campos de fondo se interpretan como `con_fondo: false`, con saldo e historial vacíos. El saldo del fondo se guarda por nombre interno de divisa en `trabajador.fondo`; nunca se mezcla con el saldo general.
- Entregar fondo descuenta el balance general y aumenta el fondo del trabajador; devolverlo hace la operación inversa. Cada movimiento queda identificado en `trabajador.historial_fondo` y en In/Out. Los movimientos In/Out que representan fondo están protegidos: no se editan, eliminan ni duplican desde esa pantalla.
- Los envíos de trabajadores nunca usan «Descontar ahora». Si el fondo está habilitado, cada entrega/split consume solo el saldo de su propia divisa y el faltante crea una deuda «Pagar a»; sin fondo habilitado, el envío conserva la creación normal de deudas. Los envíos de clientes conservan su opción de descuento inmediato.
- Un trabajador con `con_fondo: true` no se agrupa en «Pagar a», incluso si su saldo está en cero. Sus deudas permanecen individuales. Los trabajadores sin fondo pueden agrupar sus deudas pendientes por trabajador; el detalle individual y los grupos no deben duplicar importes.
- Una deuda de trabajador solo puede ofrecer pago desde el fondo si nació cuando el saldo de esa divisa era cero. Una asignación posterior puede cubrirla; si el fondo no alcanza, se registra el importe cubierto y el resto como otra deuda «Pagar a». Un faltante de envío parcialmente cubierto cuando había fondo disponible no se puede pagar retroactivamente con nuevas asignaciones. Cada consumo se vincula a la deuda individual, no al envío completo. Los faltantes automáticos guardan el trabajador y la divisa de referencia del saldo cero; si se cambia cualquiera de ellos al editar el envío, se revoca esa elegibilidad. Si el envío nació con el fondo en cero, su deuda conserva la regla de balance normal de un envío sin fondo; si hubo cobertura parcial, el resto se descuenta al pagarse porque la parte cubierta ya salió del balance al asignar el fondo.
- Las tarifas de mensajero no se aplican a deudas de trabajadores, aunque exista un mensajero notificado. Esta regla específica prevalece sobre reglas generales de tarifas por deuda/grupo. El recargo dominical tampoco se aplica a trabajadores.
- No se puede eliminar una divisa con saldo asignado a trabajadores, aunque su saldo general sea cero. Al desactivar un trabajador, el fondo restante se convierte en «Me deben» por divisa; las reversiones posteriores deben restaurar el fondo, devolver al balance o crear un reintegro según el estado del trabajador, sin duplicar dinero.
- Los respaldos antiguos sin campos de fondo siguen siendo válidos y adoptan el default sin fondo. La validación rechaza importes, divisas o movimientos de historial inválidos. Fusionar no combina ni reemplaza dos snapshots de fondos divergentes del mismo trabajador: cancela la operación para evitar duplicar o perder dinero. Las referencias a trabajadores, envíos, deudas y movimientos se remapean al importar.

## JavaScript y PWA

- Los archivos `js/*.js` son scripts clásicos que comparten ámbito global. Conserva el orden de carga en `index.html`; no conviertas módulos a `import/export` como parte de una mejora localizada.
- Todo script nuevo, eliminado o renombrado debe reflejarse en `index.html` y en la lista `FILES` de `sw.js`. Los módulos nuevos deben cargarse después de sus dependencias o usar funciones globales solo después de que el arranque haya cargado todos los scripts.
- Al cambiar recursos cacheados, revisa si hay que incrementar `CACHE` para que los dispositivos reciban la versión nueva.
- El flujo principal debe seguir funcionando offline después de la carga y caché inicial. La comprobación de nuevas APK en Android sí requiere conexión.

## Android, firma y datos locales

- Conserva el `applicationId` `com.peterservices.remesas` y la clave de firma existente `android/remesas.keystore`.
- El `versionCode` debe avanzar en cada APK publicada. No retrocedas números ni alteres el cálculo de versión sin revisar también la detección de actualizaciones.
- No regeneres, reemplaces, muevas ni expongas el keystore, su alias o sus contraseñas. No copies credenciales a documentación, issues, logs o respuestas.
- El repositorio contiene el keystore y debe permanecer privado. No cambies su visibilidad como parte de una tarea normal.
- La APK nueva debe estar firmada con la misma clave para poder instalarse encima de la anterior y conservar el acceso a sus datos locales.

## Compilación autorizada únicamente

- `.github/workflows/build-apk.yml` debe tener únicamente el evento `workflow_dispatch`.
- `.github/workflows/tests.yml` (pruebas automáticas) también es solo manual y no compila ni publica nada.
- Nunca añadas disparadores automáticos (`push`, `pull_request`, `schedule` u otros) sin autorización expresa.
- No ejecutes el workflow ni compiles/publiques APK si la persona usuaria no lo pidió expresamente.
- Una modificación de documentación o código no funcional no debe generar una APK ni consumir cuota de artefactos.

## Privacidad

No incluyas en documentación, ejemplos, capturas, issues o logs datos identificables de clientes, envíos, destinatarios, saldos, respaldos reales, credenciales ni claves. Usa datos ficticios para ejemplos y pruebas.


## Compradores, deudas y transferencias (2026-11-01)

- Los snapshots de comprador guardados en ventas/deudas prevalecen sobre datos editados posteriormente en la ficha y mantienen una referencia legible aunque el comprador se desactive.
- Las deudas manuales cuyo nombre normalizado coincide con un comprador se incorporan al mismo grupo comprador + divisa + tipo. No se permite que la agrupación mezcle divisas o tipos distintos.
- Al cobrar una deuda agrupada se procesa cada registro una sola vez. Al eliminar, se revierten los efectos netos: un Préstamo ya cobrado no debe generar un segundo descuento porque su débito inicial y su cobro se compensan.
- Una transferencia interna siempre afecta dos divisas diferentes: resta del origen y suma al destino; los cambios y eliminaciones revierten esos mismos efectos. Nunca produce ganancia ni tasa implícita.
- Los respaldos anteriores que no tengan tablas `compradores` o `transferencias` siguen siendo válidos; la fusión no reemplaza los datos locales ni reutiliza IDs.


## Seguridad de entregas legacy, identidad y restauración (2026-11-25)

- Una deuda de envío con `origen_detalle_id` válido se asocia exclusivamente a ese split. Si no tiene ID, solo se puede resolver automáticamente por destinatario + importe + divisa cuando la coincidencia es única; si el nombre se perdió, importe + divisa solo se acepta cuando identifica un único split. Nunca se elige la primera entrega como fallback.
- Una deuda de envío con relación ambigua no se puede pagar, eliminar ni enviar a un mensajero; tampoco se puede editar el envío que la contiene. El detalle de deuda debe ofrecer «Asignar entrega correcta», guardar el ID estable y después habilitar el flujo normal. Si se modifica esta protección, conservar bloqueo tanto en la interfaz como en los handlers.
- Para agrupar «Me deben», usa `comprador_id` como identidad primaria. Solo los registros legacy sin ID pueden agruparse por nombre normalizado, y el grupo debe marcarse «Identidad no verificada». Cobro y eliminación de un grupo actúan sobre `g.items`; al preparar un mensaje al mensajero, un comprador verificado puede incluir sus deudas pendientes de todas las divisas, pero solo con el mismo `comprador_id` y tipo de deuda. Un grupo legacy sin ID solo incluye `g.items` y exige confirmación; nunca se amplía por nombre.
- Un ajuste de saldo hecho manualmente desde Balance crea un movimiento In/Out de entrada/salida por la diferencia exacta, con `ajuste_saldo: true` y una nota que contiene saldo anterior y nuevo. No registrar el saldo completo como movimiento, solo la diferencia.
- Respaldos tienen dos modos explícitos: Fusionar conserva los datos locales, incorpora registros no equivalentes y puede recuperar registros borrados después del respaldo; no revierte las ediciones posteriores. Reemplazar todo restaura la base de negocio al snapshot del archivo y es destructivo: exige escribir exactamente `REEMPLAZAR`, validar las tablas/IDs/estructuras antes de tocar la base y guardar primero una copia RMB cifrada del estado actual en `Descargas/Remesas/antes-de-reemplazar_<fecha>.rmb`. El puente Android debe confirmar que la copia terminó de guardarse; si falla, no se reemplaza nada. Bloquea la operación si hay escrituras pendientes o un respaldo automático en curso. En navegador/PWA sin un destino nativo verificable, deshabilita el reemplazo. Las preferencias locales y la contraseña almacenada del dispositivo no forman parte de la base de negocio restaurada. No usar el modo de reemplazo para abrir archivos externos ni iniciar una restauración sin confirmación.
- Abrir un `.rmb` mediante Android `ACTION_VIEW` siempre muestra confirmación previa con Cancelar a la izquierda y Aceptar a la derecha. Aceptar abre el flujo Fusionar; Cancelar no cambia DB. El puente nativo solo entrega el contenido de un URI de archivo legible localmente y limita tamaño; no debe aceptar código, rutas arbitrarias ni ejecutar contenido del backup.
- Configurar/cambiar contraseña de respaldo requiere una confirmación no premarcada de que la persona la guardó de forma segura; la contraseña no tiene recuperación.
- La escritura de respaldos nativos debe validar nombre, tamaño, firma y versión antes de guardar. En Android 10+ publica mediante MediaStore solo después de completar la escritura; en Android 7–9 escribe y sincroniza un temporal antes de renombrarlo. No confirmes una copia previa ni permitas Reemplazar todo hasta que Android confirme el guardado completo.
- Mantén el ámbito global y el orden de scripts actuales. No modularizar/refactorizar la arquitectura global como parte de estas correcciones de seguridad; cualquier migración a módulos ES debe ser una tarea separada con plan de regresión.

- En deudas legacy sin `comprador_id`, el nombre normalizado solo puede usarse como llave de compatibilidad. No se debe buscar por nombre y copiar teléfono/dirección de una ficha arbitraria: podría corresponder a un homónimo. Los datos de contacto se toman del snapshot de la deuda o de la ficha vinculada por `comprador_id`. Antes de notificar un grupo legacy no verificado, pide confirmación explícita.
