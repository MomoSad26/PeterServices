# Remesas — APK para Android

Última actualización: 2026-11-26

La APK contiene la aplicación web del repositorio dentro de un Android WebView. La raíz del repositorio es la fuente de los archivos web; `android/sync-web.sh` los copia a los assets de Android antes de compilar.

El uso principal del negocio es local. La app necesita conexión para consultar GitHub Releases y comprobar si existe una APK nueva.

## Selector nativo de contactos

En la APK, los campos `input[type="tel"]` incorporan un botón 👤. Al pulsarlo, `AndroidBridge.pickContact()` comprueba el permiso `READ_CONTACTS` y, si todavía no está concedido, explica el motivo y solicita autorización en tiempo de ejecución. Si se deniega de forma permanente, ofrece abrir los ajustes de la aplicación.

Con el permiso concedido, Android consulta `ContactsContract.CommonDataKinds.Phone.CONTENT_URI` y muestra una lista nativa con búsqueda por nombre o número. Cada fila representa un número, de modo que los contactos con varios teléfonos permiten elegir cualquiera. Solo se leen los nombres y números telefónicos necesarios para seleccionar; no se consultan correos ni direcciones, no se sube la agenda y no se guarda una copia local.

El número elegido se devuelve al campo que abrió el selector y se normaliza al recibirlo: se conservan solo dígitos, se antepone `53` cuando quedan exactamente ocho y siempre se agrega `+`. Los campos escritos manualmente no se modifican. La PWA/navegador no muestra el botón porque no dispone del puente nativo.

## Restauración y apertura de respaldos

En **Ajustes → Respaldos**, **Fusionar** conserva los registros locales e incorpora los que no sean equivalentes; puede recuperar registros borrados después de crear el archivo, pero no revierte ediciones posteriores. **Reemplazar todo** es destructivo: valida el respaldo completo antes de modificar la base, requiere escribir exactamente `REEMPLAZAR` y guardar primero una copia RMB cifrada del estado actual en `Descargas/Remesas`. Android debe confirmar que terminó de guardar esa copia; si falla, no se modifica la base. La modalidad de reemplazo queda deshabilitada en navegador/PWA cuando no se puede verificar un destino nativo.

Al abrir un archivo `.rmb` desde Descargas o un gestor de archivos, Android recibe el URI local mediante `ACTION_VIEW`. **Cancelar** no cambia ningún dato y **Aceptar** continúa por **Fusionar**; la apertura externa nunca ejecuta un reemplazo automático. El puente limita la lectura del archivo a 64 MB.

## Cómo actualizar la app

1. Los cambios de la aplicación llegan a `main` sin iniciar una compilación automática.
2. Cuando se autorice una nueva APK, abre [Build APK en GitHub Actions](https://github.com/MomoSad26/PeterServices/actions/workflows/build-apk.yml) y pulsa **Run workflow** en la rama `main`.
3. Espera a que la ejecución manual termine correctamente.
4. Descarga `Remesas.apk` desde [la última Release](https://github.com/MomoSad26/PeterServices/releases/latest).

Instala la APK encima de la anterior. Los datos locales se conservan siempre que se mantengan el mismo `applicationId` y la misma clave de firma.

## Notas de compatibilidad y seguridad

- El `applicationId` es `com.peterservices.remesas`.
- La firma (`remesas.keystore`) debe ser siempre la misma; si cambia, Android no permite actualizar encima de la instalación anterior.
- El `versionCode` debe aumentar para cada APK publicada.
- El repositorio contiene el keystore y debe permanecer privado. No copies la clave ni sus credenciales a otros archivos, logs o documentación.
- Para pasar datos entre la PWA del navegador y la APK, usa **Respaldos → Exportar** en el origen y **Respaldos → Importar** en el destino.

## Compilar en local

Necesitas JDK 17 y Gradle 8.14.3. Desde la raíz:

```bash
cd android
./sync-web.sh
gradle assembleRelease
```

La APK se genera en `app/build/outputs/apk/release/app-release.apk`.


## Abrir un respaldo .rmb desde Descargas o un gestor de archivos

La APK declara un filtro de Android para archivos de respaldo compartidos como
`application/octet-stream` o `application/x-remesas-backup`. Al tocar un
archivo `.rmb` desde Descargas o un gestor compatible, Android puede ofrecer
**PeterServices — Remesas** en «Abrir con». La actividad recibe el URI de
contenido, lee el archivo localmente (límite de 64 MB) y lo entrega al
importador web dentro de la APK.

La app muestra un diálogo con **Cancelar** a la izquierda y **Aceptar** a la
derecha. Aceptar inicia la lectura/descifrado y propone la modalidad segura
de **Fusionar**; no se reemplaza la base local. Si el archivo usa contraseña,
la aplicación la solicita como en una importación normal. Cancelar no modifica
ningún dato.

Para probarlo en un dispositivo: exporta un respaldo `.rmb`, localízalo en
Descargas, tócalo y elige PeterServices. Comprueba primero Cancelar (sin cambios)
y después repite y elige Aceptar para validar la fusión.
