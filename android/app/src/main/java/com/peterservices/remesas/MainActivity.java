package com.peterservices.remesas;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.MediaStore;
import android.provider.OpenableColumns;
import android.provider.ContactsContract;
import android.provider.Settings;
import android.util.Base64;
import android.text.Editable;
import android.text.InputType;
import android.text.TextWatcher;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.ArrayAdapter;
import android.widget.EditText;
import android.widget.Filter;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ListView;
import android.widget.TextView;
import android.widget.Toast;

import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import androidx.webkit.WebViewAssetLoader;

import java.io.File;
import java.io.FileOutputStream;
import java.io.ByteArrayOutputStream;
import java.io.OutputStream;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Locale;
import org.json.JSONObject;

/**
 * Contenedor nativo de la web de Remesas: la app corre en su propio WebView
 * con los archivos dentro de la APK (sin Chrome y sin internet).
 */
public class MainActivity extends Activity {

  private static final String HOST = "appassets.androidplatform.net";
  private static final String START_URL = "https://" + HOST + "/assets/www/index.html";
  private static final int THEME_COLOR = Color.parseColor("#0F3D3E");
  private static final int REQ_PICK_FILE = 1;
  private static final int REQ_SAVE_FILE = 2;
  private static final int REQ_PERMISO_ALMACENAMIENTO = 3;
  private static final int REQ_PERMISO_CONTACTOS = 4;
  private static final String PREF_CONTACTOS_SOLICITADO = "permiso_lectura_contactos_solicitado";
  // Respaldos automáticos: carpeta pública Descargas/Remesas (sobrevive a
  // desinstalar la app) y cuántos se conservan.
  private static final String CARPETA_RESPALDOS = "Remesas";
  private static final String PREFIJO_AUTO = "respaldo_auto_";
  private static final int MAX_RESPALDOS_AUTO = 8;

  // Los <a download> con URL blob: no funcionan en WebView; este script los
  // intercepta y entrega el archivo a Java para guardarlo con "Guardar como".
  private static final String DOWNLOAD_PATCH =
      "(function(){"
          + "if(window.__apkPatched)return;window.__apkPatched=true;"
          + "var orig=HTMLAnchorElement.prototype.click;"
          + "HTMLAnchorElement.prototype.click=function(){"
          + "var href=this.href||'';"
          + "if(this.hasAttribute('download')&&href.indexOf('blob:')===0){"
          + "var name=this.getAttribute('download')||'archivo';"
          + "fetch(href).then(function(r){return r.blob();}).then(function(b){"
          + "var fr=new FileReader();"
          + "fr.onload=function(){var s=fr.result;"
          + "AndroidBridge.saveFile(name,b.type||'application/octet-stream',s.substring(s.indexOf(',')+1));};"
          + "fr.readAsDataURL(b);});"
          + "return;}"
          + "return orig.apply(this,arguments);};"
          + "})();";

  private WebView webView;
  private FrameLayout root;
  private ValueCallback<Uri[]> pendingFileCallback;
  private byte[] pendingSaveBytes;
  private volatile Uri pendingExternalBackupUri;
  private volatile boolean procesandoBackupExterno = false;
  private volatile boolean paginaPrincipalLista = false;

  @Override
  protected void onCreate(Bundle savedInstanceState) {
    super.onCreate(savedInstanceState);

    WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
    getWindow().setStatusBarColor(Color.TRANSPARENT);
    getWindow().setNavigationBarColor(Color.TRANSPARENT);

    root = new FrameLayout(this);
    root.setBackgroundColor(THEME_COLOR);
    webView = new WebView(this);
    webView.setBackgroundColor(Color.parseColor("#F7F5F0"));
    root.addView(webView, new FrameLayout.LayoutParams(
        FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
    setContentView(root);

    WindowInsetsControllerCompat bars = new WindowInsetsControllerCompat(getWindow(), root);
    bars.setAppearanceLightStatusBars(false);
    bars.setAppearanceLightNavigationBars(false);

    // Deja la web entre la barra de estado, la de navegación y el teclado.
    ViewCompat.setOnApplyWindowInsetsListener(root, (v, insets) -> {
      Insets sys = insets.getInsets(WindowInsetsCompat.Type.systemBars()
          | WindowInsetsCompat.Type.displayCutout());
      Insets ime = insets.getInsets(WindowInsetsCompat.Type.ime());
      v.setPadding(sys.left, sys.top, sys.right, Math.max(sys.bottom, ime.bottom));
      return WindowInsetsCompat.CONSUMED;
    });

    WebSettings s = webView.getSettings();
    s.setJavaScriptEnabled(true);
    s.setDomStorageEnabled(true);
    s.setDatabaseEnabled(true);
    s.setAllowFileAccess(false);
    s.setAllowContentAccess(false);

    WebViewAssetLoader assetLoader = new WebViewAssetLoader.Builder()
        .setDomain(HOST)
        .addPathHandler("/assets/", new WebViewAssetLoader.AssetsPathHandler(this))
        .build();

    webView.addJavascriptInterface(new Bridge(), "AndroidBridge");

    webView.setWebViewClient(new WebViewClient() {
      @Override
      public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
        return assetLoader.shouldInterceptRequest(request.getUrl());
      }

      @Override
      public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
        Uri uri = request.getUrl();
        if (HOST.equals(uri.getHost())) return false;
        // Enlaces externos (WhatsApp, teléfono, web) se abren en su app.
        try {
          startActivity(new Intent(Intent.ACTION_VIEW, uri));
        } catch (ActivityNotFoundException e) {
          Toast.makeText(MainActivity.this, "No hay app para abrir este enlace", Toast.LENGTH_SHORT).show();
        }
        return true;
      }

      @Override
      public void onPageFinished(WebView view, String url) {
        view.evaluateJavascript(DOWNLOAD_PATCH, null);
        paginaPrincipalLista = true;
        procesarRespaldoExternoPendiente();
      }
    });

    webView.setWebChromeClient(new WebChromeClient() {
      @Override
      public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback,
                                       FileChooserParams params) {
        if (pendingFileCallback != null) pendingFileCallback.onReceiveValue(null);
        pendingFileCallback = callback;
        // "*/*" porque muchos exploradores no marcan los .json como application/json.
        Intent intent = new Intent(Intent.ACTION_GET_CONTENT)
            .addCategory(Intent.CATEGORY_OPENABLE)
            .setType("*/*");
        try {
          startActivityForResult(Intent.createChooser(intent, "Elegir respaldo"), REQ_PICK_FILE);
        } catch (ActivityNotFoundException e) {
          pendingFileCallback = null;
          return false;
        }
        return true;
      }
    });

    capturarIntentRespaldo(getIntent());
    if (savedInstanceState != null) {
      webView.restoreState(savedInstanceState);
    } else {
      webView.loadUrl(START_URL);
    }
  }

  private class Bridge {
    // La web avisa del color de su barra superior (Ajustes → Color principal)
    // para pintar igual la franja de la barra de estado.
    @JavascriptInterface
    public void setThemeColor(String hex) {
      runOnUiThread(() -> {
        try {
          root.setBackgroundColor(Color.parseColor(hex));
        } catch (IllegalArgumentException ignored) {
          // color inválido: se deja el actual
        }
      });
    }

    // Versión instalada (versionCode = número de la release, ej. 104).
    @JavascriptInterface
    @SuppressWarnings("deprecation")
    public int getVersionCode() {
      try {
        android.content.pm.PackageInfo info = getPackageManager().getPackageInfo(getPackageName(), 0);
        return Build.VERSION.SDK_INT >= Build.VERSION_CODES.P ? (int) info.getLongVersionCode() : info.versionCode;
      } catch (Exception e) {
        return 0;
      }
    }

    // Abre un enlace fuera de la app (ej. la descarga de la APK nueva).
    @JavascriptInterface
    public void openExternal(String url) {
      runOnUiThread(() -> {
        try {
          startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)));
        } catch (ActivityNotFoundException e) {
          Toast.makeText(MainActivity.this, "No hay app para abrir el enlace", Toast.LENGTH_SHORT).show();
        }
      });
    }

    // La selección consulta la agenda local después de solicitar autorización.
    @JavascriptInterface
    public void pickContact() {
      runOnUiThread(() -> MainActivity.this.solicitarPermisoYMostrarAgenda());
    }

    // Guarda un respaldo automático en Descargas/Remesas sin preguntar nada.
    // Devuelve "ok" o "error:<motivo>". Se ejecuta en el hilo del puente
    // (no en el de la interfaz), así que puede escribir el archivo directo.
    @JavascriptInterface
    public String saveAutoBackup(String name, String base64) {
      try {
        // Solo se admiten nombres internos generados por la app; nunca rutas
        // recibidas desde contenido externo o desde archivos de respaldo.
        if (name == null || !name.matches("[A-Za-z0-9_-]{1,80}\\.rmb")) return "error:nombre";
        final int maxBytes = 64 * 1024 * 1024;
        final int maxBase64Chars = ((maxBytes + 2) / 3) * 4;
        if (base64 == null || base64.isEmpty() || base64.length() > maxBase64Chars) return "error:tamaño";
        byte[] bytes = Base64.decode(base64, Base64.DEFAULT);
        if (bytes.length == 0 || bytes.length > maxBytes) return "error:tamaño";
        // Solo se guardan respaldos cifrados de Remesas, no contenido arbitrario.
        if (bytes.length <= 33 || bytes[0] != 0x52 || bytes[1] != 0x4D ||
            bytes[2] != 0x42 || bytes[3] != 0x53 ||
            (bytes[4] != 1 && bytes[4] != 2)) return "error:formato";
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
          guardarConMediaStore(name, bytes);
          if (name.startsWith(PREFIJO_AUTO)) limpiarRespaldosMediaStore();
        } else {
          if (checkSelfPermission(Manifest.permission.WRITE_EXTERNAL_STORAGE) != PackageManager.PERMISSION_GRANTED) {
            runOnUiThread(() -> requestPermissions(new String[] {Manifest.permission.WRITE_EXTERNAL_STORAGE}, REQ_PERMISO_ALMACENAMIENTO));
            return "error:permiso";
          }
          guardarEnCarpetaPublica(name, bytes);
        }
        return "ok";
      } catch (Exception e) {
        return "error:" + e.getMessage();
      }
    }

    @JavascriptInterface
    public void saveFile(String name, String mime, String base64) {
      byte[] bytes = Base64.decode(base64, Base64.DEFAULT);
      runOnUiThread(() -> {
        pendingSaveBytes = bytes;
        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT)
            .addCategory(Intent.CATEGORY_OPENABLE)
            .setType(mime)
            .putExtra(Intent.EXTRA_TITLE, name);
        try {
          startActivityForResult(intent, REQ_SAVE_FILE);
        } catch (ActivityNotFoundException e) {
          pendingSaveBytes = null;
          Toast.makeText(MainActivity.this, "No se pudo guardar el archivo", Toast.LENGTH_LONG).show();
        }
      });
    }
  }

  @Override
  protected void onNewIntent(Intent intent) {
    super.onNewIntent(intent);
    setIntent(intent);
    capturarIntentRespaldo(intent);
  }

  private void capturarIntentRespaldo(Intent intent) {
    if (intent == null || !Intent.ACTION_VIEW.equals(intent.getAction())) return;
    Uri uri = intent.getData();
    if (uri == null) return;
    String nombre = nombreArchivoUri(uri);
    String lower = nombre.toLowerCase(Locale.ROOT);
    if (!lower.endsWith(".rmb") && !lower.endsWith(".json")) {
      Toast.makeText(this, "El archivo seleccionado no parece un respaldo de Remesas", Toast.LENGTH_LONG).show();
      return;
    }
    pendingExternalBackupUri = uri;
    procesarRespaldoExternoPendiente();
  }

  private String nombreArchivoUri(Uri uri) {
    String nombre = null;
    try (Cursor c = getContentResolver().query(uri,
        new String[] {OpenableColumns.DISPLAY_NAME}, null, null, null)) {
      if (c != null && c.moveToFirst()) nombre = c.getString(0);
    } catch (Exception ignored) {}
    if (nombre == null || nombre.trim().isEmpty()) {
      nombre = uri.getLastPathSegment();
    }
    return nombre == null ? "respaldo.rmb" : nombre;
  }

  private void procesarRespaldoExternoPendiente() {
    final Uri uri = pendingExternalBackupUri;
    if (uri == null || !paginaPrincipalLista || procesandoBackupExterno || webView == null) return;
    pendingExternalBackupUri = null;
    procesandoBackupExterno = true;
    new Thread(() -> {
      try {
        byte[] bytes;
        try (java.io.InputStream in = getContentResolver().openInputStream(uri);
             ByteArrayOutputStream out = new ByteArrayOutputStream()) {
          if (in == null) throw new Exception("No se pudo abrir el archivo");
          byte[] buffer = new byte[8192];
          int leidos, total = 0;
          final int maxBytes = 64 * 1024 * 1024;
          while ((leidos = in.read(buffer)) != -1) {
            total += leidos;
            if (total > maxBytes) throw new Exception("El respaldo supera el límite de 64 MB");
            out.write(buffer, 0, leidos);
          }
          bytes = out.toByteArray();
        }
        final String base64 = Base64.encodeToString(bytes, Base64.NO_WRAP);
        final String nombre = nombreArchivoUri(uri);
        final String js = "if(typeof window.onBackupFileOpened==='function')window.onBackupFileOpened("
            + JSONObject.quote(base64) + "," + JSONObject.quote(nombre) + ");"
            + "else console.error('El importador de respaldos no está disponible');";
        runOnUiThread(() -> {
          procesandoBackupExterno = false;
          webView.evaluateJavascript(js, null);
        });
      } catch (Exception e) {
        runOnUiThread(() -> {
          procesandoBackupExterno = false;
          Toast.makeText(MainActivity.this, "No se pudo leer el respaldo: " + e.getMessage(), Toast.LENGTH_LONG).show();
        });
      }
    }, "leer-respaldo-externo").start();
  }

  // Android 10+: Descargas/Remesas vía MediaStore (no necesita permisos).
  @android.annotation.TargetApi(Build.VERSION_CODES.Q)
  private void guardarConMediaStore(String name, byte[] bytes) throws Exception {
    ContentValues v = new ContentValues();
    v.put(MediaStore.Downloads.DISPLAY_NAME, name);
    v.put(MediaStore.Downloads.MIME_TYPE, "application/octet-stream");
    v.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/" + CARPETA_RESPALDOS);
    // IS_PENDING evita que el archivo aparezca como respaldo completo si la
    // escritura se interrumpe. Solo se publica tras cerrar y verificar el flujo.
    v.put(MediaStore.MediaColumns.IS_PENDING, 1);
    ContentResolver cr = getContentResolver();
    Uri uri = cr.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, v);
    if (uri == null) throw new Exception("no se pudo crear el archivo");
    try {
      try (OutputStream out = cr.openOutputStream(uri, "w")) {
        if (out == null) throw new Exception("no se pudo abrir el archivo para escribir");
        out.write(bytes);
        out.flush();
      }
      ContentValues publicado = new ContentValues();
      publicado.put(MediaStore.MediaColumns.IS_PENDING, 0);
      if (cr.update(uri, publicado, null, null) != 1) {
        throw new Exception("no se pudo publicar el respaldo guardado");
      }
    } catch (Exception e) {
      cr.delete(uri, null, null);
      throw e;
    }
  }

  // Deja solo los MAX_RESPALDOS_AUTO automáticos más recientes (los manuales no se tocan).
  @android.annotation.TargetApi(Build.VERSION_CODES.Q)
  private void limpiarRespaldosMediaStore() {
    ContentResolver cr = getContentResolver();
    String[] cols = {MediaStore.Downloads._ID};
    String sel = MediaStore.Downloads.RELATIVE_PATH + " LIKE ? AND " + MediaStore.Downloads.DISPLAY_NAME + " LIKE ?";
    String[] args = {Environment.DIRECTORY_DOWNLOADS + "/" + CARPETA_RESPALDOS + "%", PREFIJO_AUTO + "%"};
    try (Cursor c = cr.query(MediaStore.Downloads.EXTERNAL_CONTENT_URI, cols, sel, args, MediaStore.Downloads.DATE_ADDED + " DESC")) {
      if (c == null) return;
      int i = 0;
      while (c.moveToNext()) {
        if (++i <= MAX_RESPALDOS_AUTO) continue;
        long id = c.getLong(0);
        cr.delete(Uri.withAppendedPath(MediaStore.Downloads.EXTERNAL_CONTENT_URI, String.valueOf(id)), null, null);
      }
    } catch (Exception ignored) {
      // limpiar es opcional: si falla, el respaldo ya quedó guardado
    }
  }

  // Android 7–9: carpeta pública con el permiso de almacenamiento.
  @SuppressWarnings("deprecation")
  private void guardarEnCarpetaPublica(String name, byte[] bytes) throws Exception {
    File dir = new File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS), CARPETA_RESPALDOS);
    if (!dir.exists() && !dir.mkdirs()) throw new Exception("no se pudo crear la carpeta");
    File temporal = new File(dir, name + ".tmp");
    File destino = new File(dir, name);
    try {
      try (FileOutputStream out = new FileOutputStream(temporal)) {
        out.write(bytes);
        out.flush();
        out.getFD().sync();
      }
      if (destino.exists() && !destino.delete()) throw new Exception("no se pudo reemplazar el respaldo anterior");
      if (!temporal.renameTo(destino)) throw new Exception("no se pudo finalizar el archivo de respaldo");
    } catch (Exception e) {
      temporal.delete();
      throw e;
    }
    File[] auto = dir.listFiles((d, n) -> n.startsWith(PREFIJO_AUTO));
    if (auto != null && auto.length > MAX_RESPALDOS_AUTO) {
      List<File> lista = new ArrayList<>(Arrays.asList(auto));
      lista.sort((a, b) -> Long.compare(b.lastModified(), a.lastModified()));
      for (int i = MAX_RESPALDOS_AUTO; i < lista.size(); i++) lista.get(i).delete();
    }
  }

  @Override
  public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
    super.onRequestPermissionsResult(requestCode, permissions, grantResults);
    if (requestCode == REQ_PERMISO_ALMACENAMIENTO && grantResults.length > 0
        && grantResults[0] == PackageManager.PERMISSION_GRANTED) {
      // Con el permiso recién concedido, se reintenta el respaldo pendiente.
      webView.evaluateJavascript("typeof hacerRespaldoAutomatico==='function' && hacerRespaldoAutomatico()", null);
      return;
    }
    if (requestCode == REQ_PERMISO_CONTACTOS) {
      if (grantResults.length > 0 && grantResults[0] == PackageManager.PERMISSION_GRANTED) {
        cargarAgendaTelefonos();
      } else if (!shouldShowRequestPermissionRationale(Manifest.permission.READ_CONTACTS)) {
        mostrarDialogoAjustesContactos();
      } else {
        notificarErrorContacto("permiso_denegado");
      }
    }
  }

  private void solicitarPermisoYMostrarAgenda() {
    if (checkSelfPermission(Manifest.permission.READ_CONTACTS) == PackageManager.PERMISSION_GRANTED) {
      cargarAgendaTelefonos();
      return;
    }
    boolean yaSolicitado = getPreferences(MODE_PRIVATE)
        .getBoolean(PREF_CONTACTOS_SOLICITADO, false);
    boolean mostrarExplicacion = shouldShowRequestPermissionRationale(Manifest.permission.READ_CONTACTS);
    if (yaSolicitado && !mostrarExplicacion) {
      mostrarDialogoAjustesContactos();
      return;
    }
    new AlertDialog.Builder(this)
        .setTitle("Acceso a contactos")
        .setMessage("PeterServices necesita permiso para consultar los nombres y números telefónicos de tu agenda y permitirte elegir uno. Esta consulta se realiza localmente para rellenar el campo seleccionado; no se sube ni se guarda una copia de tus contactos.")
        .setNegativeButton("Ahora no", (dialog, which) -> dialog.dismiss())
        .setPositiveButton("Continuar", (dialog, which) -> {
          getPreferences(MODE_PRIVATE).edit().putBoolean(PREF_CONTACTOS_SOLICITADO, true).apply();
          requestPermissions(new String[] {Manifest.permission.READ_CONTACTS}, REQ_PERMISO_CONTACTOS);
        })
        .show();
  }

  private void mostrarDialogoAjustesContactos() {
    new AlertDialog.Builder(this)
        .setTitle("Permiso de contactos necesario")
        .setMessage("El permiso para leer contactos está desactivado. Puedes habilitarlo en los ajustes de la aplicación. Los campos siguen permitiendo escribir números manualmente.")
        .setNegativeButton("Cancelar", (dialog, which) -> dialog.dismiss())
        .setPositiveButton("Abrir ajustes", (dialog, which) -> {
          Intent intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
          intent.setData(Uri.fromParts("package", getPackageName(), null));
          try { startActivity(intent); }
          catch (ActivityNotFoundException e) { notificarErrorContacto("permiso_denegado"); }
        })
        .show();
  }

  private static class NumeroContacto {
    final String nombre;
    final String numero;
    NumeroContacto(String nombre, String numero) {
      this.nombre = nombre;
      this.numero = numero;
    }
    @Override public String toString() { return nombre + " " + numero; }
  }

  private void cargarAgendaTelefonos() {
    // La consulta se realiza en segundo plano para no congelar la interfaz.
    new Thread(() -> {
      ArrayList<NumeroContacto> contactos = new ArrayList<>();
      String error = null;
      String[] columnas = {
          ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME_PRIMARY,
          ContactsContract.CommonDataKinds.Phone.NUMBER
      };
      String filtro = ContactsContract.CommonDataKinds.Phone.NUMBER + " IS NOT NULL AND "
          + ContactsContract.CommonDataKinds.Phone.NUMBER + " != ''";
      String orden = ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME_PRIMARY + " COLLATE LOCALIZED ASC";
      try (Cursor cursor = getContentResolver().query(
          ContactsContract.CommonDataKinds.Phone.CONTENT_URI, columnas, filtro, null, orden)) {
        if (cursor != null) {
          int idxNombre = cursor.getColumnIndex(ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME_PRIMARY);
          int idxNumero = cursor.getColumnIndex(ContactsContract.CommonDataKinds.Phone.NUMBER);
          while (cursor.moveToNext()) {
            String nombre = idxNombre >= 0 ? cursor.getString(idxNombre) : null;
            String numero = idxNumero >= 0 ? cursor.getString(idxNumero) : null;
            if (numero == null || numero.trim().isEmpty()) continue;
            if (nombre == null || nombre.trim().isEmpty()) nombre = "Contacto sin nombre";
            contactos.add(new NumeroContacto(nombre.trim(), numero.trim()));
          }
        }
      } catch (SecurityException e) {
        error = "permiso_denegado";
      } catch (Exception e) {
        error = "error_lectura";
      }
      final String errorFinal = error;
      runOnUiThread(() -> {
        if (isFinishing() || isDestroyed()) return;
        if (errorFinal != null) notificarErrorContacto(errorFinal);
        else if (contactos.isEmpty()) notificarErrorContacto("sin_contactos_telefono");
        else mostrarListaContactos(contactos);
      });
    }, "consulta-agenda-contactos").start();
  }

  private int dp(float valor) {
    return Math.round(valor * getResources().getDisplayMetrics().density);
  }

  private void mostrarListaContactos(ArrayList<NumeroContacto> contactos) {
    EditText buscar = new EditText(this);
    buscar.setSingleLine(true);
    buscar.setInputType(InputType.TYPE_CLASS_TEXT);
    buscar.setHint("Buscar por nombre o número");
    buscar.setPadding(dp(12), dp(8), dp(12), dp(8));

    ListView lista = new ListView(this);
    lista.setDividerHeight(dp(1));
    // Mantener una copia fuente intacta para que varias búsquedas sucesivas
    // puedan volver a mostrar contactos que quedaron fuera de un filtro previo.
    final ArrayList<NumeroContacto> contactosOriginales = new ArrayList<>(contactos);
    ArrayAdapter<NumeroContacto> adaptador = new ArrayAdapter<NumeroContacto>(
        this, android.R.layout.simple_list_item_1, new ArrayList<>(contactosOriginales)) {
      private final Filter filtroContactos = new Filter() {
        @Override
        protected FilterResults performFiltering(CharSequence constraint) {
          String consulta = constraint == null ? "" : constraint.toString().trim().toLowerCase(Locale.ROOT);
          String consultaNumerica = consulta.replaceAll("[^0-9]", "");
          ArrayList<NumeroContacto> encontrados = new ArrayList<>();
          for (NumeroContacto contacto : contactosOriginales) {
            boolean coincide = consulta.isEmpty()
                || contacto.nombre.toLowerCase(Locale.ROOT).contains(consulta)
                || (!consultaNumerica.isEmpty()
                    && contacto.numero.replaceAll("[^0-9]", "").contains(consultaNumerica));
            if (coincide) encontrados.add(contacto);
          }
          FilterResults resultados = new FilterResults();
          resultados.values = encontrados;
          resultados.count = encontrados.size();
          return resultados;
        }

        @Override
        @SuppressWarnings("unchecked")
        protected void publishResults(CharSequence constraint, FilterResults results) {
          clear();
          if (results != null && results.values != null) {
            addAll((ArrayList<NumeroContacto>) results.values);
          }
          notifyDataSetChanged();
        }
      };

      @Override
      public Filter getFilter() {
        return filtroContactos;
      }

      @Override
      public View getView(int position, View convertView, ViewGroup parent) {
        TextView fila = (TextView) super.getView(position, convertView, parent);
        NumeroContacto contacto = getItem(position);
        fila.setText(contacto.nombre + "\n" + contacto.numero);
        fila.setTextSize(15);
        fila.setTextColor(Color.BLACK);
        fila.setPadding(dp(16), dp(11), dp(16), dp(11));
        fila.setMinHeight(dp(58));
        fila.setMaxLines(2);
        return fila;
      }
    };
    lista.setAdapter(adaptador);

    TextView vacio = new TextView(this);
    vacio.setText("No hay coincidencias.");
    vacio.setTextSize(14);
    vacio.setPadding(dp(16), dp(16), dp(16), dp(16));

    LinearLayout contenido = new LinearLayout(this);
    contenido.setOrientation(LinearLayout.VERTICAL);
    contenido.setPadding(dp(18), dp(4), dp(18), 0);
    contenido.addView(buscar, new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, dp(50)));
    contenido.addView(lista, new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, dp(390)));
    contenido.addView(vacio, new LinearLayout.LayoutParams(
        LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));
    lista.setEmptyView(vacio);

    buscar.addTextChangedListener(new TextWatcher() {
      @Override public void beforeTextChanged(CharSequence s, int start, int count, int after) {}
      @Override public void onTextChanged(CharSequence s, int start, int before, int count) {
        adaptador.getFilter().filter(s);
      }
      @Override public void afterTextChanged(Editable s) {}
    });

    AlertDialog dialogo = new AlertDialog.Builder(this)
        .setTitle("Selecciona un número")
        .setView(contenido)
        .setNegativeButton("Cancelar", (dialog, which) -> dialog.dismiss())
        .create();
    lista.setOnItemClickListener((parent, view, position, id) -> {
      NumeroContacto elegido = adaptador.getItem(position);
      if (elegido != null) devolverNumeroContacto(elegido.numero);
      dialogo.dismiss();
    });
    dialogo.show();
  }

  private void devolverNumeroContacto(String numero) {
    String valorSeguro = JSONObject.quote(numero);
    webView.post(() -> webView.evaluateJavascript(
        "if(typeof window.onContactoSeleccionado==='function')window.onContactoSeleccionado(" + valorSeguro + ");",
        null));
  }

  private void notificarErrorContacto(String codigo) {
    String valorSeguro = JSONObject.quote(codigo);
    webView.post(() -> webView.evaluateJavascript(
        "if(typeof window.onContactoError==='function')window.onContactoError(" + valorSeguro + ");",
        null));
  }

  @Override
  protected void onActivityResult(int requestCode, int resultCode, Intent data) {
    super.onActivityResult(requestCode, resultCode, data);
    if (requestCode == REQ_PICK_FILE) {
      if (pendingFileCallback == null) return;
      Uri[] result = null;
      if (resultCode == RESULT_OK && data != null && data.getData() != null) {
        result = new Uri[] {data.getData()};
      }
      pendingFileCallback.onReceiveValue(result);
      pendingFileCallback = null;
    } else if (requestCode == REQ_SAVE_FILE) {
      byte[] bytes = pendingSaveBytes;
      pendingSaveBytes = null;
      if (resultCode != RESULT_OK || data == null || data.getData() == null || bytes == null) return;
      try (OutputStream out = getContentResolver().openOutputStream(data.getData())) {
        out.write(bytes);
        Toast.makeText(this, "Archivo guardado", Toast.LENGTH_SHORT).show();
      } catch (Exception e) {
        Toast.makeText(this, "Error al guardar: " + e.getMessage(), Toast.LENGTH_LONG).show();
      }
    }
  }

  @Override
  public void onBackPressed() {
    // El Atrás del teléfono vuelve a la sección anterior (#/clientes, #/historial...).
    if (webView.canGoBack()) {
      webView.goBack();
    } else {
      super.onBackPressed();
    }
  }

  @Override
  protected void onSaveInstanceState(Bundle outState) {
    super.onSaveInstanceState(outState);
    webView.saveState(outState);
  }
}
