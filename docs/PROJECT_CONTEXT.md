# Contexto técnico del proyecto Remesas

Última actualización: 2026-12-06

## Producto y arquitectura

Remesas es una aplicación local de gestión de un negocio de remesas: clientes, trabajadores, envíos, entregas, compradores, historial, ventas, compras, gastos, In/Out, transferencias internas, divisas, balance, deudas, respaldos y ajustes.

- Aplicación web estática en la raíz: HTML, CSS y JavaScript clásico, sin framework ni proceso de empaquetado.
- Los archivos de `js/` comparten ámbito global y se cargan en el orden declarado en `index.html`.
- La PWA usa `sw.js` para precargar recursos y funcionar offline después de la carga inicial.
- La APK contiene una copia de la web en un WebView. `android/sync-web.sh` actualiza los assets empaquetados; la raíz del repositorio es la fuente web.
- El negocio funciona localmente. Android consulta GitHub Releases para detectar nuevas APK, por lo que ese chequeo necesita conexión.

## Datos y reglas funcionales

- La base principal se guarda en IndexedDB; `js/db.js` conserva compatibilidad y migración desde localStorage.
- Las preferencias visuales se guardan aparte mediante `prefs.js` y no forman parte del respaldo general.
- Envíos, ventas, compras, gastos, In/Out y transferencias internas pueden afectar saldos; los cambios se reflejan en balance, historial por divisa y búsqueda.
- Las transferencias internas registran cantidades origen/destino introducidas manualmente, sin tasa automática ni ganancia. Se reflejan como una salida y una entrada, respectivamente.
- Entregas presenta las pestañas Destinatarios, Mensajeros y «Negocio con» (ficha «Negociante»); la tabla local y las claves de respaldo siguen llamándose `compradores`. Ventas y compras pueden guardar `comprador_id` y snapshots históricos independientes. En compras el vínculo es opcional e informativo y no cambia el balance ni crea deuda, salvo la opción existente de pago pendiente.
- La presentación usa solo `nombre_completo` cuando no está vacío y recurre a `nombre` en caso contrario. Los snapshots `comprador_nombre` y `comprador_nombre_completo` permanecen separados; la identidad y agrupación no cambian.
- `js/deudas.js` agrupa virtualmente las deudas pendientes por `comprador_id` (identidad primaria), divisa y tipo. Solo los registros legacy sin ID usan nombre normalizado y el grupo se marca «Identidad no verificada». Las filas individuales siguen en `DB.deudas`; cobrar un grupo cambia sus integrantes y aplica el efecto de balance una sola vez por registro.
- Los envíos admiten entrega global (`cantidad_entrega_global` + `divisa_entrega_global`) cuando no hay destinatarios; si hay splits, solo esos splits representan las entregas efectivas. El primer destinatario recibe la cantidad global; cada nuevo destinatario recibe el remanente después de restar únicamente entregas anteriores en la misma divisa global. Editar cantidad o divisa recalcula en cascada los destinatarios posteriores; cambiar la global no altera los existentes y solo afecta el próximo split. Al eliminar se preservan valores si quedan dos o más; si queda uno, se normaliza al global; con cero se usa la entrega global. El formulario de edición normaliza al global un envío existente con un solo destinatario. Los avisos por exceso o cantidad sin asignar son informativos y no bloquean el guardado; la comparación se hace solo en la divisa global, sin conversión. Balance, deudas e historial consumen la misma lista de entregas efectivas. Los registros históricos del antiguo Precio especial se conservan con su tipo persistido para no alterar la deduplicación de respaldos; se clasifican por su `cliente_id` o `trabajador_id`, se muestran como envíos normales y se duplican mediante los formularios normales. Leerlos o abrir su edición y cancelar no modifica sus entregas guardadas.
- Las deudas nuevas de envío guardan `origen_detalle_id` para relacionar cada deuda con su split. Para deudas antiguas sin ese campo, el vínculo puede recuperarse por destinatario, monto y divisa cuando la coincidencia es única. El WhatsApp al mensajero se construye con el destinatario de ese split; las deudas manuales solo muestran Editar si siguen pendientes y tienen `origen === null`.
- La notificación a un mensajero desde un grupo de cobro prepara un WhatsApp con todas las divisas pendientes del comprador; la persona usuaria confirma el envío desde WhatsApp. Los mensajes de cobro, entrega y aviso de pago deben usar saltos de línea reales y una sola codificación URL.
- El fondo de trabajadores se almacena por divisa interna en `trabajador.fondo`, con trazabilidad en `historial_fondo` y movimientos In/Out protegidos. Los envíos de trabajadores siempre crean «Pagar a» por split cuando no hay fondo suficiente; el descuento inmediato sigue disponible solo para envíos de clientes.
- Los trabajadores con fondo habilitado no se agrupan en «Pagar a», incluso con saldo cero; los trabajadores sin fondo sí pueden agruparse. Las deudas nacidas con fondo cero pueden pagarse posteriormente desde una asignación nueva, con cobertura parcial y saldo restante registrado como otra deuda. Los faltantes de envíos parcialmente cubiertos no se habilitan retroactivamente.
- Las tarifas y recargos de mensajero no se aplican a deudas vinculadas a trabajadores. No se elimina una divisa con dinero asignado a trabajadores. Al desactivar un trabajador, el saldo restante se convierte en «Me deben» por divisa.
- La importación admite respaldos antiguos sin campos de fondo, valida divisas e historial y bloquea la fusión cuando el mismo trabajador tiene snapshots de fondo divergentes. Los IDs de movimientos y relaciones se remapean para conservar trazabilidad.

- La tarifa de mensajero puede tener un recargo dominical configurable en su ficha (100 por defecto, checkbox apagado por defecto). Se determina por la fecha local de pago/cobro, no por la notificación; la operación original debe ser posterior o igual a la fecha de corte guardada en `localStorage`. «Pagar a» aplica por deuda/split y, en registros manuales, por deuda después de notificar explícitamente al mensajero desde el detalle; «Me deben» aplica una vez por notificación de viaje; si el grupo contiene operaciones anteriores al corte, no recibe recargo. La copia `deuda.tarifa_mensajero` conserva el total, la tarifa base y el recargo aplicado; no se recalculan registros ya cerrados. La clave de corte es local y no se importa desde respaldos.
- `js/contactos.js` decora automáticamente todos los `input[type="tel"]`, incluso los insertados dinámicamente, con un botón 👤 visible solo cuando existe el puente Android. Conserva el campo activo y recibe `window.onContactoSeleccionado(numero)`. La denegación del permiso no bloquea la entrada manual.
- La normalización aplicada exclusivamente a números seleccionados elimina caracteres no numéricos, convierte exactamente 8 dígitos en `+53` seguido del número, conserva los demás largos y siempre antepone `+`. Una selección vacía o cancelada no cambia el valor; la escritura manual no se normaliza.
- Los registros archivados se mantienen para cálculos y relaciones.
- `js/fecha-previa.js` añade controles ◀/▶ de día a todos los campos editables `date` y `datetime-local`, incluidos los que aparecen dinámicamente en formularios y filtros. Emite eventos `input` y `change`; `datetime-local` conserva su hora y usa aritmética de calendario local.
- El menú lateral contiene 14 entradas. Operaciones ocupa la antigua posición de Compras y usa una sola ruta: `#/operaciones`. `operacionesTab` (`compra`/`ventas`) vive en memoria; Compra abre por defecto y el topbar refleja la pestaña. Los alias `#/compras` y `#/ventas` llevan a la pestaña respectiva. El Panel enlaza cada indicador con su pestaña y el buscador conserva secciones separadas; las tablas y reglas de Compra y Ventas no se fusionan.
- Cada divisa conserva `nombre` como clave interna inmutable y `nombre_visible` como etiqueta editable únicamente desde Balance → Editar divisa. Todas las relaciones, comparaciones y filtros persistidos usan `nombre`; toda presentación usa `nombre_visible`. Las divisas nuevas nacen con ambos nombres iguales y la carga local completa `nombre_visible` ausente con `nombre`.
- Las tarjetas del Balance general ofrecen «Copiar valor»: copia el saldo actual con `fmtMoney()` y la etiqueta visible de la divisa, sin editar ni guardar datos. El check de confirmación dura 2 segundos y reinicia su plazo en pulsaciones repetidas. «Editar divisa» es un botón independiente de ancho propio; el hueco de la fila no activa el editor.
- Los respaldos JSON incluyen ambos campos de la tabla `divisas`. Al importar respaldos antiguos se asigna `nombre_visible = nombre`; una etiqueta personalizada local prevalece sobre una importada para la misma divisa y las colisiones visibles se evitan sin modificar las claves internas.
- Los respaldos cifrados manuales/automáticos se generan en `js/respaldos.js`; `js/importacion.js` valida y aplica Fusionar o Reemplazar todo, remapea IDs y actualiza el balance. Las tablas ausentes en respaldos antiguos se ignoran y los formatos históricos siguen siendo importables.
- **Fusionar** conserva los datos locales, incorpora registros no equivalentes y puede recuperar registros eliminados después de crear el respaldo; no revierte ediciones posteriores. **Reemplazar todo** sustituye la base de negocio por el snapshot y exige confirmación literal `REEMPLAZAR`, validación previa y copia RMB cifrada previa confirmada por Android en `Descargas/Remesas`. El reemplazo queda deshabilitado en navegador/PWA si no existe destino nativo verificable.
- Abrir `.rmb` desde otra aplicación Android usa `ACTION_VIEW`, solicita confirmación y solo permite continuar por Fusionar. Cancelar no modifica DB; MainActivity.java limita la lectura a 64 MB.
- En Android, los guardados de respaldos validan nombre/tamaño/firma/versión y se publican solo tras completar la escritura; la restauración espera las operaciones pendientes antes de informar éxito.

## Android y publicación

- `MainActivity.java` expone `AndroidBridge.pickContact()`: solicita `READ_CONTACTS` en tiempo de ejecución y, con autorización, consulta `ContactsContract.CommonDataKinds.Phone.CONTENT_URI` para presentar una lista nativa filtrable de nombres y números. Cada número es seleccionable por separado. La consulta se ejecuta localmente y solo lee nombre/teléfono; no guarda copias ni transmite la agenda.
- `applicationId`: `com.peterservices.remesas`.
- Keystore de firma existente: `android/remesas.keystore`. La misma clave debe firmar las actualizaciones; no la reemplaces ni reveles credenciales.
- `versionCode`/`versionName` se derivan del número de ejecución de GitHub Actions; una versión nueva debe poder instalarse encima de la anterior.
- Workflow: `.github/workflows/build-apk.yml`. Tiene únicamente `workflow_dispatch`: no compila por push, pull request ni calendario.
- Al autorizar una compilación manual, el flujo sincroniza la web, usa JDK 17 y Gradle 8.14.3, compila y publica `Remesas.apk` en Releases.
- Descarga directa: `https://github.com/MomoSad26/PeterServices/releases/latest/download/Remesas.apk`.

## Validación manual de instalación (2026-11-26)

La usuaria confirmó que instaló la aplicación y que funciona correctamente en su dispositivo. Este registro describe la comprobación manual reportada; no equivale a una nueva ejecución automatizada de Playwright ni a una compilación de APK.

## Dónde buscar más detalle

- Reglas no negociables y seguridad: `docs/INVARIANTS.md`.
- Archivo inicial por área: `PROJECT_MAP.md`.
- Relaciones, efectos colaterales y comprobaciones manuales: `docs/DEPENDENCY_MAP.md`.
- Instrucciones y procedimiento para agentes: `AGENTS.md`.
- Historial de hitos: `docs/CHANGELOG.md`.

## Validación

El repositorio incluye pruebas automáticas en `tests/` (Playwright, datos ficticios; ver `tests/README.md`). Se ejecutan con `cd tests && npm install && npm test` o desde Actions → **Pruebas** (solo manual). Cubren los flujos principales, no toda la app: lo que no cubran sigue requiriendo comprobación manual. Indica siempre qué se ejecutó realmente. Consulta `docs/DEPENDENCY_MAP.md` para las comprobaciones manuales por área.


## Compradores, deuda virtual y transferencias (2026-11-01)

- La pestaña Compradores se incorpora a Entregas; las ventas y deudas guardan snapshots de nombre, nombre completo, teléfono y dirección para conservar los datos históricos después de desactivar el contacto.
- `Me deben` se agrupa en pantalla por comprador + divisa + tipo, sin convertir los grupos en nuevos registros persistidos. Las deudas manuales se asocian por selección o por coincidencia exacta de nombre normalizado. La notificación a mensajero prepara un único WhatsApp con todas las divisas pendientes del comprador.
- `js/transferencias.js` mantiene movimientos origen/destino como operaciones independientes; el balance filtrado y el historial por divisa reflejan la salida y la entrada con el signo correspondiente. No se calcula tasa ni ganancia.
- `js/importacion.js` es la única implementación de `mergeImport()`. Las tablas nuevas son opcionales para admitir respaldos anteriores; los IDs relacionados se remapean y las operaciones se deduplican antes de aplicar importes. `js/archivo.js` contiene exclusivamente el archivado y la recuperación visual de registros.
