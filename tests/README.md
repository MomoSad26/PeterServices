# Pruebas automáticas

Abren la web en un navegador real (Chromium, vía Playwright) con una base de
datos vacía y **datos ficticios**, y recorren los flujos principales. No
tocan datos reales ni compilan la APK.

## Ejecutar

```bash
cd tests
npm install
npx playwright install chromium   # solo la primera vez
npm test
```

Termina con `Resultado: N OK, 0 fallos` (código de salida 0) o lista cada
fallo (código 1).

En GitHub: Actions → **Pruebas** → *Run workflow*. Es solo manual
(`workflow_dispatch`), igual que la compilación de la APK.

## Qué cubren

- Coherencia de archivos: cada script de `index.html` está en `sw.js` y existe.
- Todas las rutas del menú abren sin errores de JavaScript; Ajustes es el último menú.
- Envíos: entrega global sin destinatarios; primer split igual al global y
  siguientes con remanente por divisa; recálculo en cascada al editar cantidad
  o divisa; cambio de global sin alterar splits existentes; eliminación 3→2,
  2→1 y 1→0; normalización de un solo destinatario al abrir edición; avisos
  no bloqueantes por exceso o cantidad sin asignar; importes negativos visibles;
  balances, deudas, pagos y WhatsApp independientes por destinatario, también
  para deudas antiguas sin identificador del split. Los envíos históricos del
  antiguo Precio especial conservan sus importes, aparecen como envíos normales
  y se duplican mediante el formulario normal; los enlaces antiguos redirigen al Historial.
- Deudas: edición restringida a registros manuales pendientes en «Me deben» y
  «Pagar a», incluidos los agrupados por comprador; las automáticas y cerradas
  no ofrecen Editar. También se comprueban cobro, eliminación y Deshacer.
- Compradores y «Me deben»: nombre completo como presentación preferida y nombre corto como respaldo en listados, detalles, selector, ventas, buscador y WhatsApp «Cobrar a»; no concatenar los dos campos, conservar snapshots/agrupación y no ofrecer mensajero en deudas sin comprador.
- Fondo de trabajadores: defaults compatibles sin fondo; envíos con saldo cero y saldo parcial; deudas individuales cuando el fondo está habilitado; pago desde una asignación posterior solo para deudas nacidas con saldo cero; reversiones vinculadas a deuda individual; edición de envíos de trabajadores sin descuento inmediato y con vínculo de splits nuevos; grupos para trabajadores sin fondo; exclusión de tarifas de mensajero; descuento inmediato oculto solo en envíos de trabajadores; protección de divisas y validación/fusión de respaldos.
- Tarifas de mensajeros: recargo dominical configurable (100 por defecto,
  desactivado por defecto), corte de actualización, fecha local de pago/cobro,
  exclusión de operaciones anteriores, tarifa cero, checkbox desactivado,
  divisa ausente y una sola tarifa por aviso de grupo. «Pagar a» manual:
  notificar al mensajero, aplicar tarifa + recargo en domingo y revertir ambos
  descuentos al eliminar la deuda pagada.
- Gastos y Ventas: efecto en el balance, eliminar y Deshacer.
- Negocio con y Compras: etiquetas visibles sin renombrar la tabla interna `compradores`; snapshots históricos completos en compras, selección opcional sin efecto contable ni deuda automática, y deuda solo con el interruptor de pago pendiente. También verifica acciones de envío en la fila de Editar/Eliminar de clientes y trabajadores.
- Respaldos: exportar cifrado, fusionar dos veces, abrir externamente solo en modo Fusionar y validar esquemas históricos/IDs duplicados. En una instalación vacía se comparan los saldos de snapshot y se comprueba que compradores homónimos mantienen IDs separados; la segunda fusión no debe duplicar ninguna tabla ni modificar saldos.
- Restauración destructiva: exige la palabra exacta `REEMPLAZAR`, verifica una copia RMBS previa mediante un puente Android simulado y comprueba que los registros locales posteriores desaparecen. El reemplazo real en navegador queda deshabilitado; la comprobación de guardado en Descargas requiere APK.
- Panel (recordatorio de deudas viejas), aviso de código de país y
  «Buscar actualizaciones».

## Al cambiar la app

Si una prueba falla tras un cambio intencionado (un texto, un id), actualiza
la prueba en el mismo commit. Si agregas una función con efecto en saldos o
deudas, agrega su comprobación en `run.js`.


## Escenarios de regresión de seguridad e integridad

- Las deudas legacy de envío sin `origen_detalle_id` no se asocian a la primera entrega: se marcan ambiguas cuando no hay coincidencia única y requieren asignación manual.
- Pago, eliminación, aviso al mensajero y edición del envío deben quedar bloqueados mientras la asociación sea ambigua.
- Compradores distintos con el mismo nombre no se agrupan cuando tienen `comprador_id` distintos; grupos legacy sin ID muestran «Identidad no verificada». La notificación afecta solo las deudas del grupo elegido.
- El ajuste manual de saldo genera una entrada o salida In/Out por la diferencia y modifica el balance filtrado por ese importe.
- Respaldos ofrecen Fusionar y Reemplazar todo; el reemplazo pide escribir `REEMPLAZAR`. La contraseña requiere aceptación expresa de la advertencia de pérdida.
- El callback web de apertura externa presenta Confirmar importación (Cancelar/Aceptar); cancelar no debe cambiar DB y aceptar debe usar Fusionar.
- El envío de un grupo al mensajero incluye todas las divisas pendientes del mismo comprador_id y tipo; los grupos legacy sin ID solo incluyen sus propios registros y requieren confirmación.
- Las pruebas de Playwright no pueden verificar por sí solas el selector Android «Abrir con», el flujo real ACTION_VIEW, los permisos del URI ni la instalación APK. Esos pasos deben probarse en un teléfono Android.
- La usuaria confirmó el 2026-11-26 que instaló la aplicación y que funciona correctamente en su dispositivo; esta comprobación manual no sustituye la ejecución de `npm test` ni la validación automatizada de cada cambio.
