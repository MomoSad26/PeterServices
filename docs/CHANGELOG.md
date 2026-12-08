## 2026-12-08 — Etiqueta «Negocio con», asociación informativa en Compras y acciones de envío en fichas

- Entregas muestra la pestaña «Negocio con» y el título de ficha «Negociante»; los formularios, el selector compartido, Ventas, Deudas y los resultados del Buscador usan la nueva etiqueta visible. La tabla interna `compradores`, sus IDs/relaciones y los nombres usados en respaldos permanecen intactos. El Reporte Excel no se modificó.
- Compra incorpora un campo opcional «Negocio con» que usa la misma lista que Ventas y guarda snapshots históricos de nombre, nombre completo, carnet, teléfono, dirección y nota. El dato se conserva al duplicar/editar y se presenta desde el snapshot; no altera el balance ni genera deuda, y el toggle existente sigue siendo la única causa de la deuda pendiente.
- En las fichas de clientes y trabajadores, «Registrar envío», «Editar» y «Eliminar» aparecen en una fila. El botón se llama «Registrar envío» y mantiene las rutas y el titular preseleccionado.
- Caché PWA: `remesas-v57`. Se añadieron pruebas Playwright para nomenclatura, snapshots, deudas y rutas de las fichas.

## 2026-12-06 — Copiar valor desde tarjetas del Balance general

- Se añadió un botón permanente de copiar en cada tarjeta del Balance general, junto a «Editar divisa». Copia el saldo mostrado, formateado con `fmtMoney()`, seguido de la etiqueta visible de la divisa; no lee el valor editable del modal ni cambia la base de datos.
- Tras copiar correctamente, el icono cambia a ✓ durante 2 segundos; las pulsaciones repetidas vuelven a copiar y reinician ese plazo. No se muestra toast.
- «Editar divisa» ahora es un botón con ancho intrínseco; los espacios fuera de ambos botones no activan la edición. El botón de copiar incluye `aria-label` y tooltip.
- Alcance limitado a las tarjetas del Balance general. Caché PWA: `remesas-v56`. Se añadieron pruebas Playwright con datos ficticios; su ejecución queda pendiente de GitHub Actions.

## 2026-12-06 — Orden estable de listas de movimientos

- Se unificó el orden cronológico de In/Out, Gastos, Ventas, Compras, Transferencias e Historial de envíos: fecha/hora descendente y, en empate, ID descendente. Las fechas ausentes o inválidas quedan al final y el orden se aplica antes de paginar.
- Deudas ordena los registros individuales y los ítems internos de grupos por fecha e ID; los grupos se colocan según su movimiento más reciente. La ordenación cronológica utiliza la fecha visible/editable del registro y el Historial usa la fecha de cierre, con respaldo para datos antiguos sin cierre.
- El Historial por divisa de Balance desempata también por origen/concepto cuando movimientos de tablas distintas comparten fecha e ID de origen, para evitar depender del recorrido de las tablas. No se modifican datos, cálculos, Panel, Excel ni buscador global.
- Caché PWA: `remesas-v55`. Pruebas añadidas; la suite Playwright completa no se ejecutó desde este entorno.

## 2026-12-03 — Fondo de trabajadores y grupos de «Pagar a»

- Se incorporó un fondo separado por trabajador y divisa. Entregar fondo descuenta del balance general; devolverlo lo reintegra. El historial queda trazado y sus movimientos In/Out no se pueden editar, eliminar ni duplicar desde In/Out.
- Los envíos de trabajadores dejan de ofrecer «Descontar ahora»: consumen el fondo por split y generan «Pagar a» por cualquier faltante. La opción de descuento inmediato se conserva en envíos de clientes.
- Los trabajadores con fondo habilitado permanecen con deudas individuales incluso con saldo cero; los trabajadores sin fondo pueden agrupar sus deudas pendientes. Las deudas nacidas con fondo cero pueden pagarse desde una asignación posterior; los faltantes de envíos parcialmente cubiertos no se habilitan retroactivamente.
- Se bloquea la tarifa y el recargo de mensajero para deudas vinculadas a trabajadores. La eliminación de divisas comprueba también los fondos asignados. Al desactivar un trabajador, los fondos pendientes se convierten en «Me deben».
- Se añadieron validaciones y remapeo de fondos en respaldos; una fusión con snapshots de fondo divergentes se cancela para proteger el dinero y el historial. La edición de envíos de trabajadores también oculta el descuento inmediato, conserva el comportamiento de registros históricos y vincula los nuevos splits al trabajador/fondo. Se añadieron pruebas de regresión en la sección 10b.
- Se corrigió un error detectado en la revisión: los faltantes creados con fondo en cero quedaban excluidos de la comprobación temporal y nunca ofrecían pago desde una asignación posterior. También se separó el efecto contable: fondo cero conserva la regla normal sin fondo; cobertura parcial descuenta del balance el resto pendiente. La marca de elegibilidad queda ligada al trabajador y a la divisa originales; si se cambia cualquiera de ellos en una edición, se revoca.
- Caché PWA: `remesas-v54`. Se revisó sintaxis de los scripts modificados; Playwright queda pendiente de ejecución en un entorno con acceso a npm/GitHub. No se compiló APK.

## 2026-12-02 — Revisión de las actualizaciones del 29–30/11

- Revisados el reparto automático de entregas, la retirada de Precio especial, el recargo dominical de mensajeros (también en «Pagar a» manual) y la corrección del nombre del comprador. La lógica de la app está bien; los 5 fallos de la suite eran de las propias pruebas:
  - 5a.2 esperaba «90» sin asignar cuando lo correcto es 10 (100 − 80 − 10).
  - 5f reutilizaba el mensajero con tarifa 0 del caso anterior en el caso de grupo.
  - 6c leía la última tarjeta visible de la página (Total por cobrar) en lugar de la del modal.
- Suite: 217 comprobaciones OK. Sin cambios en la app ni en la caché. No se compiló APK.

## 2026-11-30 — Nombre del comprador sin duplicación

- «Cobrar a» ahora escribe el encabezado en una sola línea: `COBRAR A: [nombre]`. Usa `nombre_completo` si tiene contenido; en caso contrario usa `nombre`. Se mantienen teléfono, dirección, importes y divisas.
- La misma regla se aplica a grupos y detalles de «Me deben», resultado de búsqueda, listado/detalle de compradores, y listado/detalle/selector de ventas. «Entregar a» y avisos al cliente/trabajador no requerían cambios.
- El Panel solo muestra conteos y el reporte ejecutivo Excel no incluye nombres de compradores/deudas; se revisaron y no se amplió su contenido.
- Los flujos actuales guardan `comprador_nombre` y `comprador_nombre_completo` por separado. No se reescriben registros históricos: no es posible deducir con seguridad qué parte de un campo completo podría estar mal concatenada. No se cambia el esquema ni las relaciones. Caché PWA: `remesas-v52`.
- Se añadieron pruebas para nombre completo, respaldo, igualdad entre ambos nombres, vistas de ventas/deudas, WhatsApp y deudas sin comprador.

## 2026-11-29 — Recargo dominical en «Pagar a» manual

- Las deudas manuales de «Pagar a» pendientes ahora permiten seleccionar y notificar un mensajero desde su detalle. La deuda guarda el ID, nombre y fecha de notificación; WhatsApp prepara el importe y la divisa.
- Al marcarla como pagada, se descuenta la tarifa base y, si se cumplen las condiciones existentes, el recargo dominical. El total y su desglose quedan en `deuda.tarifa_mensajero`; eliminar la deuda pagada revierte tanto el pago como la tarifa.
- Las deudas automáticas de compras no se habilitan por este cambio. Caché PWA: `remesas-v51`. Se añadió una regresión de extremo a extremo para notificación, cobro dominical y reversión.

## 2026-11-29 — Recargo dominical configurable en tarifas de mensajeros

- La ficha de cada mensajero incorpora «Recargo dominical» (100 por defecto) y «Aplica recargo dominical» (desactivado por defecto para mensajeros nuevos y existentes).
- El recargo solo se suma a la tarifa base si el pago/cobro ocurre en domingo local, la tarifa base es positiva, existe una divisa de descuento válida, el checkbox está activo y la operación original no es anterior a la fecha de corte de esta versión.
- «Pagar a» lo aplica por deuda/split; «Me deben» mantiene una sola tarifa por notificación de viaje y no añade recargo si el grupo incluye operaciones anteriores al corte. La copia histórica registra el total, la tarifa base y el recargo.
- Si falta la divisa de descuento se ofrece Cancelar/Aceptar; Aceptar abre el detalle del mensajero para configurar su ficha. Caché PWA: `remesas-v50`.
- Se añadieron pruebas de regresión para defaults, domingo/lunes, fecha de corte, tarifa cero, checkbox desactivado, divisa ausente y tarifa única por grupo. No se ejecutaron Playwright ni compilación APK en este entorno.

## 2026-11-26 — Retirada de Precio especial y compatibilidad histórica

- Se eliminó el formulario/módulo, la ruta activa y las referencias de interfaz que permitían crear nuevos envíos de Precio especial. Los enlaces antiguos a `#/precio-especial` redirigen al Historial.
- Se unificó el reparto de entregas de los nuevos envíos y se retiraron las excepciones de la funcionalidad eliminada.
- Los registros históricos mantienen intactos su tipo persistido, entregas, ganancias, identificadores y relaciones; se muestran como envíos normales según su cliente/trabajador. Abrir y cancelar su edición no reescribe sus entregas. La duplicación usa el formulario normal.
- Se corrigieron la arquitectura, el mapa de dependencias y el contexto del proyecto; se sustituyó la prueba de la funcionalidad retirada por cobertura de compatibilidad legacy. Caché PWA `remesas-v49`. No se compiló ni publicó APK.

## 2026-11-26 — Reparto automático de cantidades entre destinatarios
- **Nuevos destinatarios:** reciben el remanente de la cantidad global, restando solo los splits anteriores en la misma divisa global; no se realiza conversión entre monedas.
- **Edición en cascada:** cambiar la cantidad o divisa de un split recalcula todos los posteriores. Los splits anteriores no cambian y las ediciones manuales posteriores se reemplazan por el cálculo.
- **Eliminación:** con dos o más destinatarios restantes se preservan sus importes; al quedar uno se normaliza a la cantidad/divisa global; al quedar cero se vuelve a la entrega global.
- **Edición de registros existentes:** al abrir un envío con un solo destinatario, el formulario muestra el importe global. La base solo se modifica al guardar.
- **Avisos:** el formulario y el resumen informan exceso con su diferencia exacta o cantidad sin asignar en la divisa global. Son informativos y no bloquean el guardado; divisas diferentes no se suman.
- **Alcance de aquella revisión:** el reparto nuevo se limitó entonces a envíos normales y el flujo especial conservó su lógica independiente. Esa funcionalidad se retiró posteriormente; ver la entrada siguiente. Caché PWA `remesas-v48`. No se compiló ni publicó APK.

## 2026-11-26 — Documentación consolidada en main y validación de instalación

- Se trasladó a la documentación de `main` el estado actual de las mejoras de integridad de deudas legacy, identidad de compradores, trazabilidad de ajustes de saldo y restauración segura.
- Las deudas de envío legacy no se vinculan a una entrega arbitraria: solo se resuelven automáticamente con coincidencia única; los casos ambiguos requieren asignación manual y bloquean las acciones que podrían afectar el split equivocado.
- Los grupos de «Me deben» usan `comprador_id` como identidad principal. Los registros antiguos sin ID se mantienen como «Identidad no verificada» y no toman teléfono/dirección de fichas homónimas. Los avisos a mensajeros se limitan a los registros del comprador verificado y tipo de deuda correspondientes.
- Los ajustes manuales del saldo generan un movimiento In/Out por la diferencia exacta, con `ajuste_saldo: true` y referencia al saldo anterior y nuevo.
- La importación distingue **Fusionar** (conserva datos locales e incorpora registros no equivalentes) y **Reemplazar todo** (restaura el snapshot del archivo). El reemplazo exige escribir exactamente `REEMPLAZAR`, validar antes de tocar la base y guardar primero una copia RMB cifrada en `Descargas/Remesas`, confirmada por Android. Si falla el guardado, no se reemplaza nada; en PWA/navegador no se ofrece esta modalidad sin destino nativo verificable.
- Abrir `.rmb` mediante Android `ACTION_VIEW` pide confirmación: Cancelar no cambia la base y Aceptar abre Fusionar. El puente lee el URI local y limita el tamaño del archivo a 64 MB.
- La escritura de respaldos Android valida nombre, tamaño, firma y versión; usa publicación pendiente con MediaStore en Android 10+ y archivo temporal sincronizado con renombrado en Android 7–9. La restauración espera a que terminen los guardados pendientes y no informa éxito antes de completar la persistencia.
- El workflow de APK sigue siendo manual (`workflow_dispatch`), verifica que `Remesas.apk` exista y no esté vacío, falla si no puede subir el artefacto `Remesas-apk` y publica Release únicamente cuando se ejecuta desde `main`.
- La usuaria confirmó que instaló la aplicación y que funciona correctamente. Es una validación manual de instalación y uso; no se registra aquí como una nueva ejecución de Playwright ni como una compilación adicional.

## 2026-11-25 — «Recibe:» en el mensaje al cliente

- El WhatsApp al cliente (o trabajador) cuando se entrega un envío incluye la línea `Recibe: [nombre completo del destinatario]` (si la ficha no tiene nombre completo, se usa el nombre corto) debajo de la cantidad. Con varios destinatarios, cada `Entrega N` lleva su propio `Recibe:` (sustituye al antiguo « — nombre»). Al pagar una sola entrega en «Pagar a», el mensaje nombra a quien recibe esa entrega. Sin destinatario no se añade la línea.
- Pruebas: sección 6h y comprobación del mensaje en la sección 5; 155 OK. Caché PWA `remesas-v45`. No se compiló APK.

## 2026-11-25 — Protección del balance e informe de tarifas

- **Borrar una entrega pendiente de «Pagar a»:** antes de borrarla se avisa «Esta entrega dejará de descontarse del balance. ¿Prefieres marcarla como pagada?» con tres opciones: marcar como pagada (flujo normal de pago, con tarifa), eliminar de todos modos o cancelar.
- **Divisa inexistente:** si un movimiento no se puede aplicar porque su divisa ya no existe, se muestra «Movimiento no aplicado» con el importe y la divisa (antes solo quedaba en la consola). Los avisos de una misma operación se agrupan y aparecen al terminar, sin cortar el «Deshacer».
- **Borrar una divisa usada por mensajeros:** se listan los mensajeros que descuentan su tarifa en ella y se elige otra divisa (o ninguna). El cambio solo se aplica si finalmente se confirma el borrado.
- **Panel → Tarifas a mensajeros:** fila con lo pagado esta semana y un informe por mensajero (viajes y total por divisa) para esta semana, la pasada, este mes y el pasado. Lee la copia guardada en cada deuda, así que coincide con lo descontado.
- En «Pagar a» la tarifa se sigue cobrando por destinatario: dos destinatarios son dos lugares, dos viajes.
- Pruebas: sección 6g, 152 comprobaciones OK. Caché PWA `remesas-v44`. No se compiló APK.

## 2026-11-25 — Revisión de la rama de respaldos seguros

- La rama `fix/backup-import-safety-android-open` se integró en `main` tras pasar todas las pruebas.
- **Corregido:** el aviso «Identidad no verificada» al enviar al mensajero un grupo legado llamaba a `confirmDialog` con los argumentos desplazados: no mostraba el texto y «Continuar» lanzaba un error, por lo que no se podía avisar al mensajero.
- **Corregido:** si la edición de un envío quedaba bloqueada por deudas ambiguas, se mostraba igualmente «Envío actualizado».
- Prueba 6f nueva; 141 comprobaciones OK. Caché PWA `remesas-v43`. No se compiló APK.

## 2026-11-25 — Correcciones tras primera ejecución de pruebas de restauración (rama de pruebas)
- «Enviar al mensajero» desde «Me deben» reúne todas las divisas pendientes del mismo `comprador_id` y tipo de deuda. Los grupos legacy sin ID permanecen limitados a sus registros visibles y mantienen confirmación de identidad; no se busca por nombre.
- La fusión usa emparejamiento uno-a-uno para fichas, de modo que dos compradores homónimos de un mismo respaldo no terminen asociados al mismo comprador local. La clave de deudas manuales también incorpora el comprador cuando existe ID.
- Al fusionar en una instalación sin registros ni saldos locales, las divisas toman directamente el saldo snapshot del respaldo, evitando reconstrucciones que no representen saldos iniciales históricos. Sobre una base con datos se conserva el cálculo incremental de registros nuevos.
- Se amplió la regresión para comparar todas las tablas y saldos por nombre de divisa, conservar las dos identidades homónimas, revisar el mensaje con varias divisas y confirmar que la segunda fusión no altera el resultado. Los fallos de respaldo previo simulado se registran como advertencia, ya que son una cancelación segura esperada.

## 2026-11-25 — Restauración segura del estado del respaldo (rama de pruebas)
- Se completó el flujo de «Reemplazar todo»: validación previa de las tablas base, tablas opcionales, IDs únicos y estructuras anidadas; confirmación escrita exacta; bloqueo ante guardados pendientes; copia RMB cifrada obligatoria antes de cambiar la base y persistencia esperada antes de informar éxito.
- La copia previa se guarda en `Descargas/Remesas/antes-de-reemplazar_<fecha>.rmb`. El puente nativo valida nombre, tamaño, firma RMBS y versión; en Android 10+ MediaStore mantiene el archivo pendiente hasta terminar la escritura y en Android 7–9 se escribe a un temporal sincronizado antes de renombrarlo. Si falla, se cancela el reemplazo. En navegador el botón queda deshabilitado porque no se puede verificar una copia previa automática.
- «Fusionar respaldo» explica que conserva los datos actuales, puede recuperar registros borrados después del respaldo, no revierte ediciones posteriores y omite registros equivalentes (con posible relleno de campos vacíos en fichas).
- Se hizo awaitable el guardado de IndexedDB/localStorage para que la restauración espere la persistencia y pueda informar errores; se mantiene el rollback en caso de fallo. La caché PWA queda en `remesas-v42`.
- Pruebas ampliadas para validación de esquema, IDs duplicados, tablas anidadas, confirmación exacta y copia previa cifrada simulada. No se ejecutó Playwright, Gradle ni APK física.

## 2026-11-25 — Seguridad de deudas legacy, restauración explícita y apertura externa de respaldos (rama de pruebas)
- Para grupos legacy de «Me deben» sin `comprador_id`, no se copian teléfono ni dirección desde la primera ficha con el mismo nombre. Los contactos provienen del snapshot de la deuda o de la ficha vinculada por ID; además se solicita confirmación antes de notificar un grupo no verificado.

- **Deudas legacy de envíos:** se elimina la asociación silenciosa a la primera entrega. Las deudas antiguas pueden resolverse por destinatario + importe + divisa cuando la coincidencia es única; si el nombre se perdió, se admite importe + divisa solo si identifica un único split. Si no hay una relación única, queda ambigua y se bloquea pago, eliminación, aviso al mensajero y edición del envío hasta que la persona asigne manualmente la entrega correcta. La asignación guarda `origen_detalle_id`.
- **Identidad de compradores:** los grupos de «Me deben» se identifican por `comprador_id` cuando existe; solo las deudas sin ID usan nombre normalizado como compatibilidad legacy y aparecen marcadas «Identidad no verificada». Notificar un grupo al mensajero afecta únicamente los registros que pertenecen a ese grupo.
- **Ajustes manuales de saldo:** cambiar un saldo desde Balance crea un registro In/Out por la diferencia, con concepto y marca de ajuste, para que el cambio quede en historial y en balance filtrado.
- **Importar respaldos:** se separan «Fusionar» (comportamiento anterior, sin borrar los datos actuales) y «Reemplazar todo» (restaura el estado del archivo y exige escribir exactamente `REEMPLAZAR`). Al configurar una contraseña de respaldo se requiere confirmar que se guardó en un lugar seguro.
- **Abrir un respaldo desde Android:** la APK declara el tipo de archivo para que Android pueda ofrecer PeterServices al abrir un `.rmb` desde Descargas/gestor de archivos. La app presenta «Importar respaldo», con Cancelar a la izquierda y Aceptar a la derecha. La apertura externa siempre usa Fusionar; nunca reemplaza los datos locales automáticamente. El archivo se lee por URI local con límite de 64 MB.
- Caché PWA incrementada a `remesas-v41`. Se añadieron regresiones Playwright para identidad/ambigüedad, asignación manual, ajuste de saldo, importación y apertura externa simulada.
- Trabajo aislado en `fix/backup-import-safety-android-open`; no se modificó `main`, no se publicó Release ni se compiló APK durante esta tarea. Las pruebas deben ejecutarse antes de considerar la rama lista para instalar.

## 2026-11-17 — Tarifa del mensajero también en «Me deben»

- Al marcar cobrada una deuda o un grupo de «Me deben» que se envió a un mensajero con tarifa y divisa de descuento, se descuenta su tarifa (misma confirmación, mismo aviso si falta la divisa y mismo registro «Tarifa mensajero» en el historial por divisa).
- **Una vez por viaje:** un aviso al mensajero (mismo mensajero y misma fecha de aviso) es un viaje, aunque cubra varias divisas o registros. La tarifa se guarda en un solo registro; los demás cobros del mismo viaje no la repiten.
- **Reversión:** al eliminar una deuda cobrada, un grupo o una venta con deuda cobrada, la tarifa pasa a otro registro cobrado del mismo viaje si queda alguno; si no, se devuelve al balance. La importación de respaldos también cuenta la tarifa de deudas cobradas.
- El formulario de mensajero es único en toda la app (Entregas, detalle y «+ nuevo» desde los selectores), así que Tarifa y Divisa de descuento ya estaban disponibles en todos esos sitios. Pruebas: sección 6d, 113 comprobaciones OK. Caché PWA `remesas-v40`. No se compiló APK.

## 2026-11-17 — Nombres en «Pagar a», botón de destinatarios y tarifa de mensajeros

- **Nombre de las deudas de envío:** una sola función (`personaDeudaEnvio`) genera el nombre al crear, al editar el envío y en el normalizador del arranque. Con 0 o 1 destinatario se usa el cliente/trabajador; con 2 o más, el destinatario de cada split (si falta, el cliente). Formato `[nombre] – [cantidad] [divisa]`, con la cantidad y divisa de la entrega. Antes el alta usaba el destinatario y el arranque lo reescribía con el cliente y la cantidad enviada, por eso el nombre cambiaba al recargar.
- **Detalle de la deuda:** muestra siempre cliente/trabajador, destinatario y cantidad.
- **Botón de destinatarios:** «+ Agregar destinatario» sin splits y «+ Agregar otro destinatario» con uno o más; se actualiza al añadir o quitar.
- **Tarifa del mensajero:** los mensajeros tienen `tarifa` y `divisa_descuento` opcionales. La deuda guarda `mensajero_notificado_id` al avisar al mensajero. Al marcar pagada una deuda de envío en «Pagar a» con mensajero notificado, tarifa > 0 y divisa configurada, se resta la tarifa de esa divisa y se guarda una copia en `deuda.tarifa_mensajero` (monto, divisa, mensajero, fecha). Aparece en el historial por divisa como «Tarifa mensajero – Tarifa de [nombre]» y en el balance filtrado. Con tarifa pero sin divisa se muestra el aviso pedido y no se descuenta nada. Eliminar la deuda pagada, eliminar el envío o editarlo de forma que la deuda desaparezca (o pase a descuento inmediato) revierte la tarifa. Editar o borrar el mensajero después no altera tarifas ya aplicadas. La importación suma la tarifa al balance y remapea el ID del mensajero.
- **Errores corregidos:** tras editar una deuda manual, al reenviar un grupo de «Me deben» al mensajero y al desarchivar un registro se apilaba un segundo modal con los mismos IDs encima del anterior; los botones quedaban conectados al oculto y no respondían. Ahora se cierra el modal viejo antes de abrir el nuevo.
- **Pruebas:** dos errores de las propias pruebas corregidos (selección del destinatario en 5b y navegación en 6b) y nueva sección 5e (nombres, botón, tarifa aplicada/sin divisa/0, reversión al eliminar deuda y envío). 103 comprobaciones OK. Caché PWA `remesas-v39`. No se compiló ni publicó APK.

## 2026-11-14 — Deudas manuales editables y entrega global en envíos

- **Deudas manuales:** el detalle permite editar únicamente registros con `origen === null` y estado `pendiente`, tanto en «Me deben» como en «Pagar a». Los registros manuales agrupados por comprador se pueden editar individualmente. Al cambiar un préstamo pendiente se revierte el descuento anterior y se aplica el nuevo importe una sola vez; los cálculos de cobro/pago siguen intactos.
- **WhatsApp al mensajero:** cada deuda nueva de envío conserva `origen_detalle_id`, por lo que el detalle resuelve el split y el destinatario correspondientes. Las deudas anteriores sin ese identificador intentan resolverse por destinatario, monto y divisa; la edición del envío también conserva su estado de pago.
- **Entrega global:** se añadieron `cantidad_entrega_global` y `divisa_entrega_global`. Sin splits, esos campos representan la entrega efectiva para balance y «Pagar a»; con splits, solo los splits cuentan como entregas reales y los campos globales sirven de plantilla para nuevos destinatarios. Los splits nuevos copian los valores globales vigentes y no se modifican al editar después esos valores.
- **Edición de envíos:** conserva la distinción entre entrega global y splits y sincroniza las deudas existentes, incluidos los pagos previos. Se mantienen las fórmulas de conversión y ganancias. Caché PWA actualizada a `remesas-v38`. No se compiló ni publicó APK.

## 2026-11-14 — Reorganización del formulario de envío

- Se reordenaron los campos de alta y edición: fecha/hora, cliente o trabajador, importe enviado, moneda, precio, referencia de entrega, destinatarios, cotización, ganancias y descuento al pagar.
- Se incorporó «Cantidad a entregar» como total de referencia calculado por cantidad enviada × precio, ajustable manualmente y sin divisa. No se suma, valida ni compara con los splits y no se guarda como dato contable.
- El resumen previo al guardado muestra el nuevo orden, todos los destinatarios y las ganancias adicionales. Se actualizó el texto del botón para agregar otra divisa de ganancia.
- Se mantienen las validaciones, fórmulas de ganancia, creación de deudas, switch de descuento y lógica de balance. Caché PWA remesas-v37. No se compiló APK.

## 2026-11-14 — Entregas divididas y ganancias en varias divisas

- **Entregas por destinatario:** un envío puede registrar varias entregas, cada una con destinatario, cantidad, divisa e identificador propio. Con descuento inmediato, cada split afecta su divisa; con descuento pendiente, se crea una deuda independiente por entrega.
- **Pagos de entregas:** cada deuda queda vinculada al split correspondiente. Al pagar o eliminar, el ajuste del balance se calcula con la divisa de esa entrega, evitando repetir el descuento cuando ya está representado por la ganancia principal.
- **Ganancias adicionales:** un envío puede registrar ingresos adicionales por importe, divisa y forma de cobro. Se reflejan en balance general y filtrado, historial de movimientos, Panel, buscador y Excel.
- **Edición y avisos:** editar un envío sincroniza sus deudas sin perder los pagos existentes; las notificaciones de mensajero se guardan por entrega y se limpian al duplicar un envío.
- **Importación:** al fusionar respaldos, se traducen los identificadores de cada entrega junto con el ID del envío, para conservar la relación entre las deudas y sus destinatarios.
- **PWA:** caché actualizada a `remesas-v36`. Se ampliaron las pruebas automáticas para cubrir dos destinatarios, ganancias adicionales y pagos por split. No se compiló APK.

# Historial breve y línea base

## 2026-11-13 — Pruebas automáticas, mejoras de uso y limpieza

- **Pruebas:** nueva carpeta `tests/` (Playwright, datos ficticios) y workflow manual `tests.yml`. Cubre archivos/caché, rutas, envíos, deudas, gastos, ventas, respaldos, Panel y Ajustes.
- **Error corregido en la importación de respaldos** (lo detectaron las pruebas): dos operaciones idénticas del mismo minuto —por ejemplo un envío y su duplicado— se importaban como una sola y la deuda de la segunda quedaba enlazada al envío equivocado. Ahora cada registro local solo se empareja con un registro del archivo; reimportar el mismo respaldo sigue sin duplicar.
- **Mensaje al mensajero (Pagar a):** el monto lleva separador de miles y divisa (`💰 8,200 CUP efectivo`), igual que el de cobros.
- **Ajustes → Acerca de la app:** versión instalada y botón «Buscar actualizaciones», que consulta en el momento sin esperar las 6 horas.
- **Teléfonos:** todo campo `type="tel"` avisa si el número no tiene código de país; solo advierte, no modifica ni bloquea.
- **Panel:** fila «Pendientes de más de 7 días» cuando hay deudas viejas.
- **Limpieza:** `js/movimientos.js` se dividió en `ventas.js`, `compras.js`, `gastos.js` e `in-out.js` sin cambiar lógica; se eliminó la copia muerta de `mergeImport` en `js/archivo.js` (la vigente está en `js/importacion.js`).
- **Documentación:** Deshacer dura 5 s en todos los módulos; se reparó la sección «JavaScript y PWA» de `INVARIANTS.md`. Caché PWA `remesas-v35`. No se compiló ni publicó APK.

## 2026-11-06 (tarde) — Causa real: deudas sin comprador en «Me deben» no abrían su detalle

- La corrección anterior (`remesas-v33`) solo cambió cómo se identifican los **grupos**; el fallo reportado seguía ocurriendo. Causa real: `obtenerGruposMeDebenEstado()` envolvía cada deuda **sin comprador** en un objeto `{key, items, monto, divisa…}` que no copiaba `id`, `fecha`, `estado` ni el resto de campos. `deudaRowHtml()` dibujaba la fila con ese envoltorio, así que salía `data-id="undefined"` y el toque no encontraba ninguna deuda.
- Afectaba a las deudas manuales de «Me deben» de los tres tipos (Informativo, Préstamo, Sumar al cobrar), a las ya cobradas en Historial y a cualquier deuda de venta sin comprador. «Pagar a» no agrupa y por eso funcionaba; las ventas con comprador se muestran como grupo, que tiene su propio identificador.
- Solución: el envoltorio individual lleva todos los campos de la deuda (`{...d, key, items:[d], …}`). La agrupación por comprador + divisa + tipo no cambia.
- Comprobado en navegador con datos ficticios: los tres tipos abren el detalle; cobrar (Sumar al cobrar +monto; Préstamo devuelve lo restado), eliminar con Deshacer, abrir desde Historial y grupos por comprador siguen funcionando; sin errores JS en ninguna ruta. Caché PWA `remesas-v34`. No se compiló ni publicó APK.

## 2026-11-06 — Apertura estable del detalle de deudas agrupadas

- Las filas agrupadas de «Me deben» e Historial identifican el grupo mediante el ID de una deuda integrante, en lugar de depender de reconstruir una clave compuesta guardada en el HTML.
- Al pulsar se vuelve a localizar el grupo desde los registros actuales; si ya no existe como grupo, se abre el detalle del registro individual como alternativa. Se conservan la agrupación, el cobro, la eliminación con Deshacer y el envío al mensajero.
- Se incrementó la caché PWA a `remesas-v33`. No se cambió el esquema persistido, los saldos, la firma Android ni el workflow; no se compiló ni publicó APK.

## 2026-11-03 — Corrección de compilación del selector de contactos

- El primer build de Android tras añadir `READ_CONTACTS` detectó que `pickContact()` estaba dentro de la clase interna `Bridge` y la referencia `this::solicitarPermisoYMostrarAgenda` buscaba el método en `Bridge`, aunque pertenece a `MainActivity`.
- Se corrigió la delegación usando `MainActivity.this` explícitamente. La solicitud runtime del permiso y la consulta local de la agenda permanecen sin cambios.
- Se verificó la referencia y la existencia del método en el código fuente; no se ejecutó una nueva compilación Gradle en esta corrección.


## 2026-11-03 — Corrección del selector: permiso READ_CONTACTS y agenda local

- Se sustituyó el intento de abrir un proveedor externo con `ACTION_PICK` por una consulta de contactos dentro de la APK. Así la selección ya no depende de que el dispositivo tenga una aplicación que resuelva el intent MIME específico de números.
- Se añadió `READ_CONTACTS` al Manifest y su solicitud en tiempo de ejecución al pulsar 👤. Antes de pedirlo se explica el uso; si se deniega permanentemente, se ofrece abrir Ajustes. Los campos siguen permitiendo entrada manual.
- Con autorización, `MainActivity` consulta de forma asíncrona `Phone.CONTENT_URI` y presenta una lista nativa con búsqueda; muestra cada número en una fila separada. Solo consulta nombres y teléfonos para seleccionar, sin subirlos ni guardarlos como datos de la app.
- Se mantiene la normalización del número seleccionado y el retorno al campo activo. Se incrementó la caché PWA a `remesas-v32`.
- No se modificaron el esquema de negocio, la firma, el `applicationId`, el keystore ni el workflow. No se compiló APK; queda pendiente la prueba en un dispositivo Android real.


## 2026-11-03 (noche) — Selector nativo de contactos y corrección de WhatsApp

- Se agregó el botón 👤 a todos los campos `input[type="tel"]`, incluidos los formularios insertados dinámicamente. Solo aparece en la APK cuando está disponible `AndroidBridge.pickContact()`; en la web/PWA sin puente permanece oculto.
- Android abre el selector del sistema con `ACTION_PICK` y `Phone.CONTENT_TYPE`. Se eligió acceso temporal al número seleccionado en lugar de solicitar `READ_CONTACTS`, para no requerir permiso de lectura de la agenda completa.
- El número seleccionado se devuelve al campo activo y se normaliza: solo dígitos; exactamente 8 dígitos reciben el prefijo `53`; cualquier longitud conserva sus dígitos; siempre se agrega `+`. Los valores vacíos/cancelados y la entrada manual quedan intactos.
- Se corrigió `mensajeCobroParaMensajero()`: el separador literal `\\n` se sustituyó por saltos de línea reales. Los otros flujos revisados ya usaban saltos reales y codificaban una sola vez con `encodeURIComponent()`.
- Se agregó `js/contactos.js` a `index.html` y `sw.js`; la caché PWA cambió a `remesas-v31`. No hubo cambios de esquema, datos persistidos, identidad/firma Android ni workflow.
- No se compiló ni publicó APK. Queda pendiente la validación manual del selector, permisos/retornos y apertura de WhatsApp en un teléfono Android real.


## 2026-11-03 — Operaciones unificadas y nombres visibles de divisas

- Compras y Ventas comparten el menú y la ruta `#/operaciones` con pestañas en memoria; sus tablas, formularios, efectos de balance, historial y secciones del buscador permanecen separados. Se conservan alias para enlaces `#/compras` y `#/ventas`.
- Las divisas distinguen `nombre` interno fijo de `nombre_visible` editable. Los selectores conservan el nombre interno en el valor y presentan el nombre visible; el cambio se confirma desde Balance → Editar divisa.
- Las bases locales anteriores reciben `nombre_visible = nombre` al cargarse. La importación respeta el nombre visible del respaldo si no existe personalización local ni colisión; el respaldo JSON incluye ambos campos sin cambiar su formato.
- Se incrementó la caché PWA a `remesas-v30`. No se modificaron datos de operaciones, identidad/firma Android ni workflow; no se compiló APK.
- Se alinearon `README.md`, `docs/INVARIANTS.md`, `PROJECT_MAP.md`, `docs/DEPENDENCY_MAP.md` y `docs/PROJECT_CONTEXT.md` con la navegación y el modelo de nombres visible/interno.
- Commit funcional publicado en `main`: `afb58505d2c48e8ea6693c1f77e974f90ffa6ab8`.


## 2026-11-01 — Compradores, deudas consolidadas y Transferencias Internas

- Entregas incorpora la pestaña Compradores con ficha, búsqueda y desactivación reversible; Ventas permite asignar/cambiar comprador y conserva una copia histórica de los datos de contacto.
- «Me deben» agrupa visualmente por comprador + divisa + tipo, conserva cada deuda individual y permite cobrar el grupo completo. WhatsApp al mensajero incluye todas las divisas pendientes del comprador y registra la última notificación.
- Se añadió Transferencias Internas con cantidades introducidas manualmente, validación de divisas distintas, paginación, detalle/edición/eliminación con Deshacer de 2 segundos y reflejo en balance, historial por divisa y búsqueda.
- Se implementó `js/importacion.js` para la fusión JSON/RMB, que faltaba en el código previo aunque la pantalla de Respaldos ya la invocaba. Soporta tablas nuevas opcionales, remapeo de IDs y deduplicación sin reemplazar la base local.
- Se incrementó la caché PWA a `remesas-v29`. No se modificaron la firma Android, el identificador de aplicación ni el workflow; no se compiló APK.

Este documento conserva hitos útiles para futuras sesiones; no sustituye el historial Git ni pretende listar cada cambio. Verifica siempre el código actual antes de asumir que una nota histórica sigue vigente.

## Estado de referencia

- Repositorio principal: `MomoSad26/PeterServices`, rama `main`.
- Última APK publicada verificada durante esta actualización: `v1.0.129`.
- Último cambio funcional verificado: commit `5f96f2d` (27-10-2026), ajuste del gesto y controles para reordenar divisas en Balance.
- Commit posterior de configuración CI: `e1951c7` (29-10-2026). El workflow conserva únicamente `workflow_dispatch`.

## 2026-10-30 — Adelantar un día en todos los campos de fecha

- Se añadió el botón `▶` a la derecha de cada campo `date` y `datetime-local`, manteniendo `◀` a la izquierda.
- El controlador universal también cubre campos insertados dinámicamente, como formularios y filtros personalizados de Historial y Balance.
- Ambos sentidos usan `Date.setDate()` en calendario local, sin sumar milisegundos; `datetime-local` conserva la hora y los botones notifican mediante eventos `input` y `change`.
- Los campos vacíos parten de la fecha/hora local actual; no se aplican límites para avanzar ni retroceder.
- Se actualizó el estilo táctil común y la caché PWA a `remesas-v27`.
- Archivos: `js/fecha-previa.js`, `styles.css`, `sw.js` y mapas/contexto de documentación.

## 2026-10-29 — Mejora de documentación y guía de validación

- Se añadió un README principal en la raíz con descripción del producto, ejecución local, descarga de APK, conservación de datos y enlaces a la documentación.
- Se extrajeron las reglas no negociables a `docs/INVARIANTS.md` para reducir la densidad de `AGENTS.md` y mantener una única referencia para esas reglas.
- Se amplió `PROJECT_MAP.md` con niveles de impacto potencial (no prioridades arbitrarias).
- Se amplió `docs/DEPENDENCY_MAP.md` con comprobaciones manuales sugeridas por área y efectos colaterales que deben contrastarse.
- Se resumió `docs/PROJECT_CONTEXT.md` y se actualizaron las instrucciones de `android/README.md`, que todavía describían la compilación automática por push.
- Se incorporó fecha de última actualización en los documentos de orientación principales.
- No se modificó código de la aplicación, datos, firma, identificador Android ni workflow; no se compiló ni publicó APK.

## Preparación multiagente — 29-10-2026

- Se estableció `AGENTS.md` como fuente común de instrucciones para agentes compatibles.
- Se añadieron entradas específicas para Claude Code (`CLAUDE.md`), GitHub Copilot (`.github/copilot-instructions.md` y reglas por ruta) y Cursor (`.cursor/rules/`).
- Se creó `docs/DEPENDENCY_MAP.md` para identificar módulos relacionados y efectos colaterales antes de editar.
- Para ChatGPT con conector GitHub, el procedimiento es recuperar expresamente el contexto; no hay garantía universal de inyección automática.
- Se amplió `paths-ignore` del workflow para que archivos de instrucciones y mapas de IA no generen compilaciones; después el workflow quedó manual-only. No se modificó la app ni se generó APK en esa tarea.

## Nota de automatización histórica

- Antes de establecer el workflow manual-only, algunas subidas de reglas Cursor y cambios de código dispararon ejecuciones automáticas y publicaron versiones `v1.0.125` a `v1.0.128`. No confundas esas publicaciones históricas con el comportamiento actual: el workflow actual solo se inicia con `workflow_dispatch`.

## 29-10-2026 — Eliminar envío desde el detalle

- Al confirmar la eliminación desde `renderEnvioDetalle`, se vuelve a la lista normal de Historial mediante una nueva entrada de ruta; el scroll se restaura con `scrollMemory` del router.
- El toast de Deshacer se estableció en 5 segundos para todas las eliminaciones que usan el helper compartido.
- La instantánea anterior a la eliminación restaura el envío, la deuda asociada y todos los saldos. El botón sigue funcionando aunque se navegue a otro menú.
- Archivos: `js/historial.js`, `js/utilidades.js`. No se cambió el modelo persistido.

## 29-10-2026 — Deshacer global y compilación APK bajo autorización

- Todas las eliminaciones que utilizan `eliminarConDeshacer()` muestran el toast durante 5 segundos.
- El workflow `.github/workflows/build-apk.yml` quedó únicamente con `workflow_dispatch`. Los pushes/commits ya no disparan compilaciones ni publicaciones de APK.
- La APK solo se compila/publica cuando la persona usuaria lo solicita expresamente y se lanza el workflow manualmente.
- Archivos principales: `js/utilidades.js`, `js/historial.js`, workflow y documentación de contexto/dependencias.

## Hitos funcionales confirmados

- **27-10-2026 — Balance:** se añadió reordenamiento táctil de divisas; después se ajustaron los controles y el gesto de pulsación larga de 400 ms.
- **24-10-2026 — Entregas:** menú de destinatarios y mensajeros, selección de destinatario en envíos y opción de avisar al mensajero por WhatsApp desde el flujo de deudas.
- **23-10-2026 — Panel y fechas:** selección Hoy/Ayer en el panel y controles para retroceder un día en campos de fecha.
- **20-10-2026 — WhatsApp:** avisos a cliente o trabajador en flujos de entrega inmediata y precio especial.

## Cómo mantener esta memoria

- Añade una entrada cuando se complete una función relevante, se cambie una regla de negocio o se tome una decisión técnica duradera.
- Incluye fecha, breve efecto visible, archivos principales y commit cuando esté disponible.
- No copies solicitudes completas, conversaciones, datos de clientes, contraseñas ni secretos. Mantén el documento breve; el código y Git siguen siendo la fuente de verdad.
