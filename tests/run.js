/* Pruebas automáticas de Remesas. Ver tests/README.md.
   Sirve la web desde la raíz del repo en un puerto local, la abre en
   Chromium con una base de datos vacía y usa solo datos ficticios. */
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { chromium } = require('playwright');

const RAIZ = path.resolve(__dirname, '..');
const TIPOS = {'.html':'text/html', '.js':'text/javascript', '.css':'text/css', '.json':'application/json', '.png':'image/png'};
let ok = 0, fallos = 0;
function check(cond, msg){ if(cond){ ok++; console.log('  ✔', msg); } else { fallos++; console.log('  ✘ FALLO:', msg); } }
function seccion(t){ console.log('\n' + t); }

function servidor(){
  return new Promise(resolve=>{
    const srv = http.createServer((req, res)=>{
      let rel = decodeURIComponent(req.url.split('?')[0]);
      if(rel === '/') rel = '/index.html';
      const archivo = path.join(RAIZ, rel);
      if(!archivo.startsWith(RAIZ) || !fs.existsSync(archivo) || fs.statSync(archivo).isDirectory()){ res.writeHead(404); res.end(); return; }
      res.writeHead(200, {'Content-Type': TIPOS[path.extname(archivo)] || 'application/octet-stream', 'Cache-Control':'no-store'});
      fs.createReadStream(archivo).pipe(res);
    });
    srv.listen(0, '127.0.0.1', ()=>resolve(srv));
  });
}

// ---- Comprobaciones estáticas (sin navegador) ----
function pruebasEstaticas(){
  seccion('0. Archivos: index.html, sw.js y workflows');
  const index = fs.readFileSync(path.join(RAIZ, 'index.html'), 'utf8');
  const sw = fs.readFileSync(path.join(RAIZ, 'sw.js'), 'utf8');
  const scripts = [...index.matchAll(/<script src="([^"]+)"/g)].map(m=>m[1]);
  const faltanEnDisco = scripts.filter(s=>!fs.existsSync(path.join(RAIZ, s)));
  const faltanEnSw = scripts.filter(s=>!sw.includes(`'./${s}'`));
  const enSw = [...sw.matchAll(/'\.\/(js\/[^']+)'/g)].map(m=>m[1]);
  const sobranEnSw = enSw.filter(s=>!scripts.includes(s));
  check(faltanEnDisco.length===0, 'todos los scripts de index.html existen ' + faltanEnDisco.join(','));
  check(faltanEnSw.length===0, 'todos los scripts están en la caché offline (sw.js) ' + faltanEnSw.join(','));
  check(sobranEnSw.length===0, 'sw.js no lista scripts que index.html no carga ' + sobranEnSw.join(','));
  check(!scripts.includes('js/precio-especial.js') && !fs.existsSync(path.join(RAIZ,'js/precio-especial.js')), 'el módulo retirado no se carga ni existe en el repositorio');
  const manifestAndroid=fs.readFileSync(path.join(RAIZ,'android/app/src/main/AndroidManifest.xml'),'utf8');
  const actividadAndroid=fs.readFileSync(path.join(RAIZ,'android/app/src/main/java/com/peterservices/remesas/MainActivity.java'),'utf8');
  check(manifestAndroid.includes('android.intent.action.VIEW') && manifestAndroid.includes('application/octet-stream'),
    'Android declara apertura externa de respaldos');
  check(actividadAndroid.includes('onNewIntent') && actividadAndroid.includes('onBackupFileOpened'),
    'Android entrega el respaldo abierto externamente a la interfaz');
  const dir = path.join(RAIZ, '.github', 'workflows');
  for(const f of fs.readdirSync(dir)){
    const y = fs.readFileSync(path.join(dir, f), 'utf8');
    const bloqueOn = (y.split(/^on:\s*$/m)[1] || '').split(/^\S/m)[0];
    const eventos = [...bloqueOn.matchAll(/^  (\w+):/gm)].map(m=>m[1]);
    check(eventos.length===1 && eventos[0]==='workflow_dispatch', `${f}: solo se ejecuta manualmente (${eventos.join(',')})`);
  }
}

(async ()=>{
  pruebasEstaticas();
  const srv = await servidor();
  const BASE = `http://127.0.0.1:${srv.address().port}/index.html`;
  const browser = await chromium.launch();
  const errores = [];

  async function nuevaApp({puente=false} = {}){
    const ctx = await browser.newContext({viewport:{width:390, height:844}, serviceWorkers:'block', acceptDownloads:true});
    await ctx.addInitScript((puente)=>{
      window.__abiertos = [];
      window.open = (u)=>{ window.__abiertos.push(u); };
      if(puente){
        window.__version = 104;
        window.AndroidBridge = {
          getVersionCode: ()=>window.__version,
          openExternal: (u)=>{ window.__abiertos.push(u); },
          setThemeColor: ()=>{},
        };
      }
    }, puente);
    const p = await ctx.newPage();
    p.on('pageerror', e=>errores.push('pageerror: ' + e.message));
    p.on('console', m=>{ if(m.type()==='error' && !m.text().includes('Failed to load resource')) errores.push('console: ' + m.text()); });
    await p.goto(BASE + '#/panel');
    await p.waitForFunction(()=>typeof DB!=='undefined' && DB && DB.divisas);
    // Sin recordatorio de respaldo tapando la pantalla.
    await p.evaluate(()=>{ DB.meta.ultimo_respaldo = Date.now(); save(); });
    return {ctx, p};
  }

  // Ayudantes que actúan sobre el ÚLTIMO elemento visible que coincide (los
  // carteles se apilan y los de debajo quedan ocultos con los mismos ids).
  function ayudantes(p){
    const espera = (ms=250)=>p.waitForTimeout(ms);
    const ir = async (h)=>{ await p.evaluate(h=>{ location.hash = h; }, h); await espera(); };
    const clic = async (sel, ms)=>{
      const hecho = await p.evaluate(sel=>{ const v=[...document.querySelectorAll(sel)].filter(e=>e.getClientRects().length>0); const el=v[v.length-1]; if(!el) return false; el.click(); return true; }, sel);
      if(!hecho) throw new Error('No hay elemento visible para: ' + sel);
      await espera(ms);
    };
    const escribir = async (sel, valor)=>{
      const hecho = await p.evaluate(([sel, valor])=>{ const v=[...document.querySelectorAll(sel)].filter(e=>e.getClientRects().length>0); const el=v[v.length-1]; if(!el) return false; el.value = valor; el.dispatchEvent(new Event('input',{bubbles:true})); el.dispatchEvent(new Event('change',{bubbles:true})); return true; }, [sel, valor]);
      if(!hecho) throw new Error('No hay campo visible para: ' + sel);
    };
    const visible = (sel)=>p.evaluate(sel=>[...document.querySelectorAll(sel)].some(e=>e.getClientRects().length>0), sel);
    const texto = (sel)=>p.evaluate(sel=>{ const v=[...document.querySelectorAll(sel)].filter(e=>e.getClientRects().length>0); const el=v[v.length-1]; return el ? el.textContent : ''; }, sel);
    const clicFila = async (lista, contiene)=>{
      const hecho = await p.evaluate(([lista, contiene])=>{ const el=[...document.querySelectorAll(lista+' .list-item')].find(e=>e.textContent.includes(contiene)); if(!el) return false; el.click(); return true; }, [lista, contiene]);
      if(!hecho) throw new Error(`No hay fila con "${contiene}" en ${lista}`);
      await espera(350);
    };
    const saldo = (nombre)=>p.evaluate(n=>findDivisa(n).saldo, nombre);
    const ultimoEnlace = ()=>p.evaluate(()=>window.__abiertos[window.__abiertos.length-1] || '');
    const mensajeDe = (u)=>decodeURIComponent((u||'').split('?text=')[1] || '');
    return {espera, ir, clic, escribir, visible, texto, clicFila, saldo, ultimoEnlace, mensajeDe};
  }

  try{
    const {ctx, p} = await nuevaApp();
    const {espera, ir, clic, escribir, visible, texto, clicFila, saldo, ultimoEnlace, mensajeDe} = ayudantes(p);
    const [D1, D2] = await p.evaluate(()=>DB.divisas.slice(0,2).map(d=>d.nombre)); // divisas de entrega y de ganancia

    seccion('1. Menú y rutas');
    const rutas = await p.evaluate(()=>[...document.querySelectorAll('.menu-list a')].map(a=>a.getAttribute('href')));
    check(rutas[rutas.length-1]==='#/ajustes', 'Ajustes es el último menú');
    for(const h of [...rutas, '#/deudas/pagar_a', '#/deudas/me_deben', '#/entregas/destinatarios', '#/entregas/mensajeros', '#/entregas/compradores', '#/compras', '#/ventas', '#/busqueda']) await ir(h);
    await ir('#/precio-especial');
    const aliasEspecialRedirige=await p.evaluate(()=>location.hash==='#/historial' && !!document.getElementById('h-list'));
    check(aliasEspecialRedirige, 'los enlaces antiguos de Precio especial redirigen al historial sin abrir un formulario retirado');
    check(errores.length===0, `las ${rutas.length} rutas del menú y sus variantes abren sin errores ` + errores.join(' | '));

    seccion('2. Cliente y aviso de código de país');
    await ir('#/clientes');
    await clic('#fab-add-cliente');
    await escribir('#cf-nombre', 'Carlos Prueba');
    await p.evaluate(()=>{ const s=document.getElementById('cf-pais'); s.value = s.options[0].value; });
    await escribir('#cf-tel', '59200851');
    check(await visible('.telefono-aviso-pais'), 'número sin código de país: aparece el aviso');
    await escribir('#cf-tel', '+53 5920-0851');
    check(!(await visible('.telefono-aviso-pais')), 'con +53 el aviso desaparece');
    await clic('#cf-save', 350);
    const cid = await p.evaluate(()=>(DB.clientes.find(c=>c.nombre==='Carlos Prueba')||{}).id);
    check(!!cid, 'cliente guardado');

    seccion('3. Entregas: destinatario y mensajero');
    await ir('#/entregas/destinatarios');
    await clic('#fab-add-entrega');
    await escribir('#dsf-nombre', 'Dami'); await escribir('#dsf-completo', 'Damicela Prueba'); await escribir('#dsf-tel', '+53 5 2135359'); await escribir('#dsf-dir', 'Calle 12 #53');
    await clic('#dsf-save', 350);
    await ir('#/entregas/mensajeros');
    await clic('#fab-add-entrega');
    await escribir('#msf-nombre', 'Yoel Moto'); await escribir('#msf-tel', '+53 5 1112222');
    await clic('#msf-save', 350);
    check(await p.evaluate(()=>DB.destinatarios.length===1 && DB.mensajeros.length===1), 'destinatario y mensajero guardados');

    async function nuevoEnvio({descuenta, destinatario}){
      await ir('#/envio/cliente/' + cid);
      await escribir('#ef-cantidad', '100'); await escribir('#ef-precio', '82'); await escribir('#ef-ganancia', '5');
      await escribir('#ef-divisa-entrega', D1);
      await clic('#ef-add-entrega', 250);
      if(destinatario){ await clic('#ef-entregas-list [data-pick-split="0"]'); await clic('#sel-ent-list [data-pick]', 350); }
      await escribir('#ef-entregas-list [data-cant-split="0"]', '8200');
      await escribir('#ef-entregas-list [data-div-split="0"]', D1);
      await escribir('#ef-divisa-ganancia', D2);
      await clic(`#ef-descuenta .pill[data-v="${descuenta}"]`);
      await clic('#ef-revisar', 300);
      await clic('#es-confirmar', 450);
    }

    seccion('4. Envío con «Descontar ahora: Sí»');
    let a1 = await saldo(D1), a2 = await saldo(D2);
    await nuevoEnvio({descuenta:1});
    check(await saldo(D1)===a1-8200 && await saldo(D2)===a2+5, `balance: ${D1} −8,200 y ${D2} +5`);
    check(await visible('#wa-si') && (await texto('.modal-msg')).includes('Carlos Prueba'), 'se ofrece avisar al cliente por WhatsApp');
    await clic('#wa-si', 300);
    const hoy = new Date(); const fecha = `${String(hoy.getDate()).padStart(2,'0')}/${String(hoy.getMonth()+1).padStart(2,'0')}/${hoy.getFullYear()}`;
    check((await ultimoEnlace()).startsWith('https://wa.me/5359200851?text='), 'enlace de WhatsApp con el número limpio');
    check(mensajeDe(await ultimoEnlace())===`Hola Carlos Prueba,\nSu envío de 100 USD fue entregado.\nCantidad: 8,200 ${D1}\nFecha ${fecha}\nMuchas gracias por confiar en nosotros.`, 'mensaje al cliente exacto');

    seccion('5. Envío con «No»: deuda en Pagar a, mensajero y pago');
    a1 = await saldo(D1); a2 = await saldo(D2);
    await nuevoEnvio({descuenta:0, destinatario:true});
    check(await saldo(D1)===a1 && await saldo(D2)===a2+5, 'solo entra la ganancia; la entrega queda pendiente');
    check(!(await visible('#wa-si')), 'no se ofrece WhatsApp al guardar (aún no se entregó)');
    const idDeuda = await p.evaluate(()=>(DB.deudas.find(d=>d.origen==='envio' && d.estado==='pendiente')||{}).id);
    check(!!idDeuda, 'se creó la deuda en Pagar a');
    await ir('#/deudas/pagar_a');
    await clic(`#deudas-list .list-item[data-id="${idDeuda}"]`, 350);
    check(!(await visible('#dd-edit')), 'una deuda automática de envío no ofrece Editar');
    await clic('#dd-mensajero-btn', 300);
    await clic('#sel-ent-list [data-pick]', 400);
    check((await ultimoEnlace()).startsWith('https://wa.me/5351112222?text='), 'abre WhatsApp del mensajero');
    check(mensajeDe(await ultimoEnlace())===`👤 Damicela Prueba\n📱 +53 5 2135359\n🧭 Calle 12 #53\n💰 8,200 ${D1}`, 'mensaje al mensajero con monto y divisa:\n' + mensajeDe(await ultimoEnlace()));
    check(await p.evaluate(()=>DB.envios.some(e=>(e.entregas||[]).some(x=>x.mensajero_notificado_nombre==='Yoel Moto'&&x.mensajero_notificado_fecha>0))), 'se guarda el mensajero notificado en la entrega correspondiente');
    await clic('#dd-cerrar', 300); await clic('#cd-ok', 450);
    check(await saldo(D1)===a1-8200, `al marcar pagado se resta la entrega de ${D1}`);
    check(await visible('#wa-no'), 'tras pagar se ofrece avisar al cliente');
    await clic('#wa-si', 300);
    check(mensajeDe(await ultimoEnlace())===`Hola Carlos Prueba,\nSu envío de 100 USD fue entregado.\nCantidad: 8,200 ${D1}\nRecibe: Damicela Prueba\nFecha ${fecha}\nMuchas gracias por confiar en nosotros.`,
      'el mensaje al cliente incluye «Recibe:» con el destinatario: '+JSON.stringify(mensajeDe(await ultimoEnlace())));

    seccion('5a. Reparto automático, cascada, divisas y eliminación');
    await ir('#/envio/cliente/' + cid);
    await escribir('#ef-cantidad-entregar','200'); await escribir('#ef-divisa-entrega',D1);
    await clic('#ef-add-entrega',200);
    check(await p.locator('#ef-entregas-list [data-cant-split="0"]').inputValue()==='200',
      'el primer destinatario recibe la cantidad global completa');
    await escribir('#ef-entregas-list [data-cant-split="0"]','50');
    await clic('#ef-add-entrega',200);
    check(await p.locator('#ef-entregas-list [data-cant-split="1"]').inputValue()==='150',
      'el segundo destinatario recibe el remanente: 200 − 50 = 150');
    await escribir('#ef-entregas-list [data-div-split="1"]',D2);
    await clic('#ef-add-entrega',200);
    check(await p.locator('#ef-entregas-list [data-cant-split="2"]').inputValue()==='150',
      'una entrega anterior en otra divisa no se resta del remanente global');
    await escribir('#ef-entregas-list [data-cant-split="0"]','100');
    check(await p.locator('#ef-entregas-list [data-cant-split="1"]').inputValue()==='100' &&
      await p.locator('#ef-entregas-list [data-cant-split="2"]').inputValue()==='100',
      'editar una cantidad recalcula todos los destinatarios posteriores, sin mezclar divisas');
    await escribir('#ef-entregas-list [data-div-split="0"]',D2);
    check(await p.locator('#ef-entregas-list [data-cant-split="1"]').inputValue()==='200' &&
      await p.locator('#ef-entregas-list [data-cant-split="2"]').inputValue()==='200',
      'cambiar solo la divisa también dispara la cascada');
    await clic('#ef-entregas-list [data-remove-split="1"]',200);
    check(await p.locator('#ef-entregas-list .card').count()===2 &&
      await p.locator('#ef-entregas-list [data-cant-split="0"]').inputValue()==='100' &&
      await p.locator('#ef-entregas-list [data-cant-split="1"]').inputValue()==='200',
      'al eliminar un destinatario y quedar dos, los restantes conservan sus valores');
    await clic('#ef-entregas-list [data-remove-split="1"]',200);
    check(await p.locator('#ef-entregas-list .card').count()===1 &&
      await p.locator('#ef-entregas-list [data-cant-split="0"]').inputValue()==='200' &&
      await p.locator('#ef-entregas-list [data-div-split="0"]').inputValue()===D1,
      'al quedar un solo destinatario tras eliminar, toma cantidad y divisa globales');
    await clic('#ef-entregas-list [data-remove-split="0"]',200);
    check(await p.locator('#ef-entregas-list .card').count()===0,
      'al eliminar el último destinatario se vuelve a entrega global');

    seccion('5a.1 Recalcular sobreescribe valores posteriores y respeta cambios globales');
    await ir('#/envio/cliente/' + cid);
    await escribir('#ef-cantidad-entregar','200'); await escribir('#ef-divisa-entrega',D1);
    await clic('#ef-add-entrega',150); await escribir('#ef-entregas-list [data-cant-split="0"]','50');
    await clic('#ef-add-entrega',150); await escribir('#ef-entregas-list [data-cant-split="1"]','30');
    await clic('#ef-add-entrega',150);
    check(await p.locator('#ef-entregas-list [data-cant-split="2"]').inputValue()==='120',
      'el tercer destinatario se calcula con las dos entregas anteriores');
    await escribir('#ef-entregas-list [data-cant-split="0"]','120');
    check(await p.locator('#ef-entregas-list [data-cant-split="1"]').inputValue()==='80' &&
      await p.locator('#ef-entregas-list [data-cant-split="2"]').inputValue()==='0',
      'editar el primero reemplaza los valores manuales de todos los posteriores');
    await escribir('#ef-cantidad-entregar','300');
    check(await p.locator('#ef-entregas-list [data-cant-split="0"]').inputValue()==='120' &&
      await p.locator('#ef-entregas-list [data-cant-split="1"]').inputValue()==='80' &&
      await p.locator('#ef-entregas-list [data-cant-split="2"]').inputValue()==='0',
      'cambiar la cantidad global no altera destinatarios ya creados');
    await clic('#ef-add-entrega',150);
    check(await p.locator('#ef-entregas-list [data-cant-split="3"]').inputValue()==='100',
      'el siguiente destinatario utiliza la nueva global de 300 y las cantidades existentes');
    await clic('#ef-entregas-list [data-remove-split="1"]',150);
    check(await p.locator('#ef-entregas-list .card').count()===3 &&
      await p.locator('#ef-entregas-list [data-cant-split="0"]').inputValue()==='120' &&
      await p.locator('#ef-entregas-list [data-cant-split="1"]').inputValue()==='0' &&
      await p.locator('#ef-entregas-list [data-cant-split="2"]').inputValue()==='100',
      'eliminar un destinatario intermedio con tres restantes no recalcula los valores');
    await clic('#ef-entregas-list [data-remove-split="1"]',150);
    await clic('#ef-entregas-list [data-remove-split="1"]',150);
    check(await p.locator('#ef-entregas-list .card').count()===1 &&
      await p.locator('#ef-entregas-list [data-cant-split="0"]').inputValue()==='300' &&
      await p.locator('#ef-entregas-list [data-div-split="0"]').inputValue()===D1,
      'al pasar de dos destinatarios a uno, el único restante se normaliza al global actualizado');
    await clic('#ef-entregas-list [data-remove-split="0"]',150);

    seccion('5a.2 Avisos no bloqueantes y resultado negativo visible');
    await ir('#/envio/cliente/' + cid);
    await escribir('#ef-cantidad-entregar','100'); await escribir('#ef-divisa-entrega',D1);
    await escribir('#ef-cantidad','10'); await escribir('#ef-precio','1'); await escribir('#ef-ganancia','1'); await escribir('#ef-divisa-ganancia',D2);
    await clic('#ef-add-entrega',150); await escribir('#ef-entregas-list [data-cant-split="0"]','80');
    await clic('#ef-add-entrega',150);
    check(await p.locator('#ef-entregas-list [data-cant-split="1"]').inputValue()==='20',
      'el remanente positivo se muestra al agregar el segundo destinatario');
    await escribir('#ef-entregas-list [data-cant-split="1"]','50');
    check((await texto('#ef-reparto-notice')).includes('supera') &&
      (await texto('#ef-reparto-notice')).includes('30') && !(await p.locator('#ef-revisar').isDisabled()),
      'la suma que supera el global muestra la diferencia exacta y no bloquea revisar/guardar');
    await clic('#ef-revisar',250);
    check((await texto('.modal-backdrop .card')).includes('supera') &&
      await visible('#es-confirmar'),
      'la advertencia de exceso también aparece en el resumen y permite confirmar');
    await clic('#es-volver',200);
    await escribir('#ef-entregas-list [data-cant-split="1"]','10');
    // 100 global − (80 + 10) = 10 sin asignar.
    check((await texto('#ef-reparto-notice')).includes('Quedan 10') &&
      (await texto('#ef-reparto-notice')).includes('sin asignar') &&
      !(await p.locator('#ef-revisar').isDisabled()),
      'la suma inferior muestra el monto exacto sin asignar y no bloquea guardar');
    await clic('#ef-entregas-list [data-remove-split="1"]',150);
    check(await p.locator('#ef-entregas-list [data-cant-split="0"]').inputValue()==='100',
      'al quitar el segundo split, el único restante vuelve al global antes de continuar');
    await escribir('#ef-entregas-list [data-cant-split="0"]','150');
    await clic('#ef-add-entrega',150);
    check(await p.locator('#ef-entregas-list [data-cant-split="1"]').inputValue()==='-50',
      'si el remanente es negativo, se muestra el valor negativo sin bloquear la creación del destinatario');
    await ir('#/panel');

    seccion('5a.3 Un envío existente con un destinatario se normaliza al abrir edición');
    const envioUnicoNormalizar=await p.evaluate(({clienteId,globalDivisa,otraDivisa})=>{
      const e={id:nextId('envios'),tipo:'cliente_directo',cliente_id:clienteId,trabajador_id:null,
        cantidad_enviada:10,moneda:'USD',precio:1,cotizado_a:null,ganancia:1,divisa_ganancia:otraDivisa,
        forma_ganancia:'Efectivo',fecha_hora:Date.now(),nota:'Prueba normalización un split',descuenta_ahora:0,
        cantidad_entrega_global:200,divisa_entrega_global:globalDivisa,
        entregas:[{id:'split-normalizar-unico',destinatario_id:null,destinatario_nombre:'Destino único',
          cantidad:75,divisa:otraDivisa}],cantidad_pagada:75,divisa_entrega:otraDivisa,
        destinatario_id:null,destinatario_nombre:'',ganancias_adicionales:[]};
      DB.envios.push(e);return {id:e.id};
    },{clienteId:cid,globalDivisa:D1,otraDivisa:D2});
    await p.evaluate(id=>openEnvioEditModal(id),envioUnicoNormalizar.id); await espera(300);
    check(await p.locator('#ee-entregas-list [data-cant-split="0"]').inputValue()==='200' &&
      await p.locator('#ee-entregas-list [data-div-split="0"]').inputValue()===D1,
      'al abrir edición, un único destinatario muestra el global aunque el valor guardado fuera distinto');
    await clic('#ee-cancel',200);
    const normalizacionSinMutar=await p.evaluate(id=>{
      const e=DB.envios.find(x=>x.id===id);
      return !!e&&e.entregas[0].cantidad===75&&e.entregas[0].divisa!==e.divisa_entrega_global;
    },envioUnicoNormalizar.id);
    check(normalizacionSinMutar,'cancelar la edición no modifica el envío guardado durante la normalización visual');
    await p.evaluate(id=>{DB.envios=DB.envios.filter(e=>e.id!==id);save();route();},envioUnicoNormalizar.id);
    await espera(250);

    seccion('5a.4 Los envíos históricos conservan sus datos y usan los flujos normales');
    const envioEspecialLegacyId=await p.evaluate(({clienteId,d1,d2})=>{
      const e={id:nextId('envios'),tipo:'precio_especial',cliente_id:clienteId,trabajador_id:null,
        cantidad_enviada:10,moneda:'USD',precio:1,cotizado_a:1.5,ganancia:5,divisa_ganancia:d2,
        forma_ganancia:'Efectivo',fecha_hora:Date.now(),nota:'Registro histórico legado',descuenta_ahora:1,
        cantidad_entrega_global:100,divisa_entrega_global:d1,
        entregas:[
          {id:'legacy-especial-1',destinatario_id:null,destinatario_nombre:'Destino legado 1',cantidad:60,divisa:d1},
          {id:'legacy-especial-2',destinatario_id:null,destinatario_nombre:'Destino legado 2',cantidad:40,divisa:d2}
        ],
        cantidad_pagada:60,divisa_entrega:d1,destinatario_id:null,destinatario_nombre:'',ganancias_adicionales:[]};
      DB.envios.push(e);save();return e.id;
    },{clienteId:cid,d1:D1,d2:D2});
    await ir('#/historial');
    const legacyFilaNormal=await p.evaluate(id=>{
      const el=document.querySelector('#h-list .list-item[data-id="'+id+'"]');
      return !!el&&!el.textContent.includes('Precio especial')&&!el.textContent.includes('⭐');
    },envioEspecialLegacyId);
    check(legacyFilaNormal,'un envío histórico se muestra en el historial como envío normal');
    await p.locator('#h-list .list-item[data-id="'+envioEspecialLegacyId+'"]').click(); await espera(300);
    const legacyDetalleNormal=await p.evaluate(()=>{
      const t=document.getElementById('app-content').innerText;
      return t.includes('Cliente')&&t.includes('60')&&t.includes('40')&&!t.includes('Precio especial');
    });
    check(legacyDetalleNormal,'el detalle conserva las cantidades/divisas históricas sin mostrar la función retirada');
    await clic('#ed-edit',300);
    check(await p.locator('#ee-entregas-list [data-cant-split="0"]').inputValue()==='60' &&
      await p.locator('#ee-entregas-list [data-cant-split="1"]').inputValue()==='40',
      'abrir la edición de un registro histórico no normaliza ni altera sus entregas guardadas');
    check(await p.locator('#ee-save').isEnabled(),'un registro histórico con cotización antigua puede guardarse sin cambiar ese dato');
    await clic('#ee-cancel',200);
    await clic('#ed-duplicar',300);
    const duplicadoNormal=await p.evaluate(()=>location.hash==='#/envio'&&!!document.getElementById('ef-cantidad'));
    check(duplicadoNormal,'duplicar un registro histórico abre el formulario normal de envío');
    check(await p.locator('#ef-entregas-list .card').count()===2 &&
      await p.locator('#ef-entregas-list [data-cant-split="0"]').inputValue()==='60' &&
      await p.locator('#ef-entregas-list [data-cant-split="1"]').inputValue()==='40',
      'la duplicación conserva los valores históricos como datos iniciales del formulario normal');
    await p.evaluate(id=>{DB.envios=DB.envios.filter(e=>e.id!==id);save();location.hash='#/panel';},envioEspecialLegacyId);
    await espera(250);

    const legacyTrabajador=await p.evaluate(({d1,d2})=>{
      const t={id:nextId('trabajadores'),nombre:'Trabajador legado de prueba',telefono:'',fecha_registro:Date.now(),activo:1};
      DB.trabajadores.push(t);
      const e={id:nextId('envios'),tipo:'precio_especial',cliente_id:null,trabajador_id:t.id,
        cantidad_enviada:8,moneda:'USD',precio:1,cotizado_a:1.5,ganancia:4,divisa_ganancia:d2,
        forma_ganancia:'Efectivo',fecha_hora:Date.now(),nota:'Registro histórico de trabajador',descuenta_ahora:1,
        cantidad_entrega_global:80,divisa_entrega_global:d1,
        entregas:[{id:'legacy-worker-split-1',cantidad:80,divisa:d1,destinatario_id:null,destinatario_nombre:''}],
        cantidad_pagada:80,divisa_entrega:d1,ganancias_adicionales:[]};
      DB.envios.push(e);save();return {trabajadorId:t.id,envioId:e.id};
    },{d1:D1,d2:D2});
    await ir('#/trabajador-detalle/'+legacyTrabajador.trabajadorId);
    const legacyTrabajadorVisible=await p.evaluate(id=>!!document.querySelector('#td-envios .list-item[data-eid="'+id+'"]'),legacyTrabajador.envioId);
    check(legacyTrabajadorVisible,'la ficha de trabajador incluye sus envíos históricos del flujo retirado');
    await p.locator('#td-envios .list-item[data-eid="'+legacyTrabajador.envioId+'"]').click(); await espera(300);
    const duplicadoTrabajadorNormal=async()=>{
      await clic('#ed-duplicar',300);
      return p.evaluate(id=>location.hash==='#/envio-trabajador/'+id&&!!document.getElementById('ef-cantidad'),legacyTrabajador.trabajadorId);
    };
    check(await duplicadoTrabajadorNormal(),'duplicar un envío histórico de trabajador abre el formulario normal de trabajador');
    await p.evaluate(({envioId,trabajadorId})=>{
      DB.envios=DB.envios.filter(e=>e.id!==envioId);
      DB.trabajadores=DB.trabajadores.filter(t=>t.id!==trabajadorId);
      save();location.hash='#/panel';
    },legacyTrabajador);
    await espera(250);

    seccion('5b. Envío con dos destinatarios y ganancia adicional');
    const extra = await p.evaluate(()=>{
      const d={id:nextId('destinatarios'),nombre:'Lia Destino',nombre_completo:'Lia Destino Prueba',
        telefono:'+53 50000000',direccion:'Calle B',activo:1};
      DB.destinatarios.push(d);
      const div=addDivisa('EUR prueba');
      save();
      return {destId:d.id,divisa:div.nombre};
    });
    const splitBase1=await saldo(D1), splitBase2=await saldo(D2), splitBase3=await saldo(extra.divisa);
    await ir('#/envio/cliente/' + cid);
    const ordenNuevo = await p.evaluate(selectores=>{
      const els=selectores.map(sel=>document.querySelector(sel));
      return els.every((el,i)=>!!el&&(!i||(els[i-1].compareDocumentPosition(el)&Node.DOCUMENT_POSITION_FOLLOWING)));
    },['#ef-fecha','#ef-entity-picker','#ef-cantidad','#ef-moneda','#ef-precio','#ef-cantidad-entregar','#ef-divisa-entrega','#ef-entregas-list','#ef-cotizado','#ef-ganancia','#ef-divisa-ganancia','#ef-forma','#ef-ganancias-extra','#ef-descuenta','#ef-nota','#ef-revisar']);
    check(ordenNuevo,'el formulario nuevo respeta el orden solicitado de fecha a botón guardar');
    await escribir('#ef-cantidad','10'); await escribir('#ef-precio','1'); await escribir('#ef-cotizado','1.5');
    check(await p.locator('#ef-cantidad-entregar').inputValue()==='10','la cantidad de referencia se calcula como cantidad enviada por precio');
    await escribir('#ef-cantidad-entregar','15');
    await escribir('#ef-cantidad','20'); await escribir('#ef-cantidad','10');
    check(await p.locator('#ef-cantidad-entregar').inputValue()==='15','la cantidad global conserva el ajuste manual aunque cambie la cantidad enviada');
    await escribir('#ef-divisa-entrega',D1);
    await clic('#ef-add-entrega',250);
    check(await p.locator('#ef-entregas-list [data-cant-split="0"]').inputValue()==='15' &&
      await p.locator('#ef-entregas-list [data-div-split="0"]').inputValue()===D1,
      'el primer split copia la cantidad y divisa globales actuales');
    await escribir('#ef-entregas-list [data-cant-split="0"]','100');
    await escribir('#ef-entregas-list [data-div-split="0"]',D1);
    // `clic` pulsa el ÚLTIMO elemento visible: se elige a Dami por su id para
    // no tomar por error el último destinatario de la lista (Lia).
    const idDami=await p.evaluate(()=>DB.destinatarios.find(d=>d.nombre==='Dami').id);
    await clic('#ef-entregas-list [data-pick-split="0"]'); await clic(`#sel-ent-list [data-pick="${idDami}"]`,350);
    await clic('#ef-add-entrega',250);
    check(await p.locator('#ef-entregas-list [data-cant-split="1"]').inputValue()==='-85' &&
      await p.locator('#ef-entregas-list [data-div-split="1"]').inputValue()===D1,
      'el segundo split muestra el remanente negativo (15 − 100) y conserva la divisa global');
    await escribir('#ef-entregas-list [data-cant-split="1"]','200');
    await escribir('#ef-entregas-list [data-div-split="1"]',D2);
    await clic('#ef-entregas-list [data-pick-split="1"]');
    await clic(`#sel-ent-list [data-pick="${extra.destId}"]`,350);
    await escribir('#ef-divisa-ganancia',D1);
    await clic('#ef-add-ganancia',250);
    await escribir('#ef-ganancias-extra [data-cant-extra="0"]','3');
    await escribir('#ef-ganancias-extra [data-div-extra="0"]',extra.divisa);
    await clic('#ef-ganancias-extra [data-forma-extra="0"] .pill[data-v="Transferencia"]',200);
    await clic('#ef-descuenta .pill[data-v="0"]');
    await clic('#ef-revisar',300);
    const clavesResumen=await p.locator('.modal-backdrop .card .sumrow .k').allTextContents();
    const resumenVisual=await p.locator('.modal-backdrop .card').innerText();
    check(clavesResumen[0]==='Fecha y hora' && clavesResumen[1]==='Cliente' && clavesResumen[2]==='Cantidad enviada' &&
      clavesResumen[3]==='Moneda' && clavesResumen[4]==='Precio' && clavesResumen[5]==='Cantidad a entregar (plantilla)',
      'el resumen distingue la cantidad global como plantilla cuando hay splits');
    check(resumenVisual.includes('Cantidad a entregar (plantilla)')&&resumenVisual.includes('15'),
      'el resumen muestra la cantidad global y su divisa como plantilla');
    await clic('#es-confirmar',450);
    const envioSplitId=await p.evaluate(()=>DB.envios[DB.envios.length-1].id);
    const deudasSplit=await p.evaluate(id=>DB.deudas.filter(d=>d.origen==='envio'&&d.origen_id===id&&d.estado==='pendiente').map(d=>({id:d.id,detalle:d.origen_detalle_id,divisa:d.divisa,monto:d.monto})),envioSplitId);
    check(deudasSplit.length===2 && new Set(deudasSplit.map(x=>x.detalle)).size===2,'se crean dos deudas independientes, cada una vinculada a su entrega');
    check(await saldo(D1)===splitBase1+5 && await saldo(D2)===splitBase2 && await saldo(extra.divisa)===splitBase3+3,
      'ganancia principal y ganancia adicional entran en sus respectivas divisas');
    await ir('#/deudas/pagar_a');
    const deudaD1=deudasSplit.find(x=>x.divisa===D1), deudaD2=deudasSplit.find(x=>x.divisa===D2);
    // Simula una deuda histórica que se creó antes de persistir origen_detalle_id.
    await p.evaluate(({envioId,deudaId})=>{
      const d=DB.deudas.find(x=>x.id===deudaId&&x.origen_id===envioId);
      if(d)delete d.origen_detalle_id;
      save();
    },{envioId:envioSplitId,deudaId:deudaD2.id});
    await clic(`#deudas-list .list-item[data-id="${deudaD1.id}"]`,300);
    check(!(await visible('#dd-edit')), 'las deudas de los splits siguen siendo automáticas y no editables');
    await clic('#dd-mensajero-btn',250); await clic('#sel-ent-list [data-pick]',350);
    check(mensajeDe(await ultimoEnlace())===`👤 Damicela Prueba\n📱 +53 5 2135359\n🧭 Calle 12 #53\n💰 100 ${D1}`,
      'el primer split genera un mensaje para su propio destinatario: '+JSON.stringify(mensajeDe(await ultimoEnlace())));
    await clic('#dd-cerrar',250); await clic('#cd-ok',350); await clic('#wa-no',250);
    check(await saldo(D1)===splitBase1+5,'pagar split en la misma divisa que la ganancia principal no duplica el descuento');
    await clic(`#deudas-list .list-item[data-id="${deudaD2.id}"]`,300);
    await clic('#dd-mensajero-btn',250); await clic('#sel-ent-list [data-pick]',350);
    check(mensajeDe(await ultimoEnlace())===`👤 Lia Destino Prueba\n📱 +53 50000000\n🧭 Calle B\n💰 200 ${D2}`,
      'el segundo split genera un mensaje independiente con los datos del segundo destinatario');
    await clic('#dd-cerrar',250); await clic('#cd-ok',350); await clic('#wa-no',250);
    check(await saldo(D2)===splitBase2-200,'pagar el otro split descuenta solo su propia cantidad y divisa');
    await ir('#/envio-detalle/' + envioSplitId);
    check((await texto('.card')).includes('Ganancia adicional') && (await texto('.card')).includes('Lia Destino'),
      'el detalle muestra destinatarios, entregas y ganancias adicionales');
    await clic('#ed-edit',350);
    const ordenEdicion = await p.evaluate(selectores=>{
      const els=selectores.map(sel=>document.querySelector(sel));
      return els.every((el,i)=>!!el&&(!i||(els[i-1].compareDocumentPosition(el)&Node.DOCUMENT_POSITION_FOLLOWING)));
    },['#ee-fecha','#ee-entity-picker','#ee-cantidad','#ee-moneda','#ee-precio','#ee-cantidad-entregar','#ee-divisa-entrega','#ee-entregas-list','#ee-cotizado','#ee-ganancia','#ee-divisa-ganancia','#ee-forma','#ee-ganancias-extra','#ee-descuenta','#ee-nota','#ee-save']);
    check(ordenEdicion,'el formulario de edición respeta el nuevo orden con divisa global');
    check(await p.locator('#ee-cantidad-entregar').inputValue()==='15','la edición conserva la cantidad global usada como plantilla');
    check(await p.locator('#ee-entregas-list .card').count()===2 &&
      await p.locator('#ee-entregas-list [data-cant-split="0"]').inputValue()==='100' &&
      await p.locator('#ee-entregas-list [data-cant-split="1"]').inputValue()==='200',
      'al abrir edición, dos o más destinatarios conservan sus cantidades guardadas');
    await escribir('#ee-entregas-list [data-cant-split="1"]','210');
    await clic('#ee-save',250); await clic('#cd-ok',450);
    const deudaEditada=await p.evaluate(id=>{const d=DB.deudas.find(x=>x.id===id);return d?{monto:d.monto,estado:d.estado}:null;},deudaD2.id);
    check(deudaEditada && deudaEditada.monto===210 && deudaEditada.estado==='pagado',
      'editar un split actualiza su deuda sin perder el estado de pago');
    check(await saldo(D2)===splitBase2-210,
      'editar una entrega ya pagada revierte el importe anterior y aplica el nuevo exactamente una vez');
    await ir('#/panel');

    seccion('5c. Envío sin destinatarios: entrega global');
    const globalBase1=await saldo(D1), globalBase2=await saldo(D2);
    await ir('#/envio/cliente/' + cid);
    await escribir('#ef-cantidad','12'); await escribir('#ef-precio','2');
    await escribir('#ef-ganancia','3'); await escribir('#ef-divisa-entrega',D1);
    await escribir('#ef-divisa-ganancia',D2);
    await clic('#ef-descuenta .pill[data-v="0"]');
    check(await p.locator('#ef-entregas-list .card').count()===0,'el formulario permite mantener cero destinatarios');
    await clic('#ef-revisar',300);
    check((await p.locator('.modal-backdrop .card').innerText()).includes('Entrega') &&
      (await p.locator('.modal-backdrop .card').innerText()).includes(`24 ${D1}`),
      'el resumen muestra la entrega global cuando no hay splits');
    await clic('#es-confirmar',450);
    const globalEnvio=await p.evaluate(()=>DB.envios[DB.envios.length-1]);
    const deudaGlobal=await p.evaluate(id=>DB.deudas.find(d=>d.origen==='envio'&&d.origen_id===id),globalEnvio.id);
    check(globalEnvio.entregas.length===0 && globalEnvio.cantidad_entrega_global===24 && globalEnvio.divisa_entrega_global===D1,
      'el envío guarda cantidad y divisa globales sin crear splits');
    check(deudaGlobal && deudaGlobal.monto===24 && deudaGlobal.divisa===D1 && deudaGlobal.origen_detalle_id==null,
      'sin splits se crea una única deuda con la entrega global');
    check(await saldo(D1)===globalBase1 && await saldo(D2)===globalBase2+3,
      'sin splits el balance no descuenta entrega pendiente y registra la ganancia habitual');
    await ir('#/deudas/pagar_a');
    await clic(`#deudas-list .list-item[data-id="${deudaGlobal.id}"]`,300);
    check(!(await visible('#dd-edit')),'la deuda automática global tampoco ofrece Editar');
    await clic('#dd-cerrar',250); await clic('#cd-ok',350);
    check(await saldo(D1)===globalBase1-24,'al pagar la deuda global se descuenta su importe de la divisa de entrega');
    if(await visible('#wa-no'))await clic('#wa-no',250);
    await ir('#/envio-detalle/' + globalEnvio.id); await clic('#ed-edit',300);
    check(await p.locator('#ee-entregas-list .card').count()===0,'la edición mantiene el modo global sin destinatarios');
    check(await p.locator('#ee-cantidad-entregar').inputValue()==='24' &&
      await p.locator('#ee-divisa-entrega').inputValue()===D1,
      'la edición precarga cantidad y divisa globales');
    await escribir('#ee-cantidad-entregar','30');
    await clic('#ee-save',250); await clic('#cd-ok',450);
    const globalDeudaEditada=await p.evaluate(id=>DB.deudas.find(d=>d.origen==='envio'&&d.origen_id===id),globalEnvio.id);
    check(globalDeudaEditada?.monto===30 && globalDeudaEditada?.estado==='pagado',
      'editar la entrega global actualiza la deuda sin perder su estado pagado');
    check(await saldo(D1)===globalBase1-30 && await saldo(D2)===globalBase2+3,
      'editar una entrega global ya pagada revierte el importe anterior y aplica el nuevo una sola vez');

    seccion('5d. Envío global con descuento inmediato');
    const inmediatoBase1=await saldo(D1), inmediatoBase2=await saldo(D2);
    await ir('#/envio/cliente/' + cid);
    await escribir('#ef-cantidad','5'); await escribir('#ef-precio','3');
    await escribir('#ef-ganancia','2'); await escribir('#ef-divisa-entrega',D1);
    await escribir('#ef-divisa-ganancia',D2);
    await clic('#ef-descuenta .pill[data-v="1"]');
    await clic('#ef-revisar',300); await clic('#es-confirmar',450);
    const envioGlobalInmediato=await p.evaluate(()=>DB.envios[DB.envios.length-1]);
    check(envioGlobalInmediato.entregas.length===0 &&
      !(await p.evaluate(id=>DB.deudas.some(d=>d.origen==='envio'&&d.origen_id===id),envioGlobalInmediato.id)),
      'el envío global con descuento inmediato no crea splits ni deudas');
    check(await saldo(D1)===inmediatoBase1-15 && await saldo(D2)===inmediatoBase2+2,
      'el descuento inmediato usa la cantidad y divisa globales sin cambiar la fórmula de ganancia');
    if(await visible('#wa-no'))await clic('#wa-no',250);

    seccion('5e. «Pagar a»: nombres, botón de destinatario y tarifa del mensajero');
    // Botón: sin destinatarios «+ Agregar destinatario»; con uno o más «+ Agregar otro destinatario».
    await ir('#/envio/cliente/' + cid);
    check((await texto('#ef-add-entrega')).trim()==='+ Agregar destinatario','sin destinatarios el botón dice «+ Agregar destinatario»');
    await clic('#ef-add-entrega',250);
    check((await texto('#ef-add-entrega')).trim()==='+ Agregar otro destinatario','con un destinatario el botón cambia a «+ Agregar otro destinatario»');
    await clic('#ef-entregas-list [data-remove-split="0"]',250);
    check((await texto('#ef-add-entrega')).trim()==='+ Agregar destinatario',
      'al eliminar el único split se restaura el texto «+ Agregar destinatario»');
    await ir('#/panel');
    // Nombres: 0 o 1 destinatario → cliente; 2 o más → cada destinatario.
    const nombresPagarA=()=>p.evaluate(()=>DB.deudas.filter(d=>d.origen==='envio').map(d=>d.persona));
    const antesNorm=await nombresPagarA();
    check(antesNorm.includes(`Carlos Prueba – 8,200 ${D1}`),'con un destinatario la deuda lleva el nombre del cliente: '+JSON.stringify(antesNorm));
    check(antesNorm.includes(`Dami – 100 ${D1}`) && antesNorm.includes(`Lia Destino – 210 ${D2}`),'con dos destinatarios cada deuda lleva el nombre de su destinatario');
    check(antesNorm.includes(`Carlos Prueba – 30 ${D1}`),'sin destinatarios la deuda lleva el nombre del cliente');
    await p.evaluate(()=>{normalizarNombresDeudasAutomaticas();save();});
    check(JSON.stringify(await nombresPagarA())===JSON.stringify(antesNorm),'el normalizador del arranque no cambia los nombres (consistentes tras recargar)');
    // Mensajero con tarifa y divisa de descuento desde el formulario.
    await ir('#/entregas/mensajeros');
    await clic('#fab-add-entrega');
    check(await p.locator('#msf-recargo-dominical').inputValue()==='100' &&
      !(await p.locator('#msf-aplica-recargo-dominical').isChecked()),
      'mensajero nuevo: recargo 100 y checkbox dominical desactivado por defecto');
    await escribir('#msf-nombre','Tito Tarifa'); await escribir('#msf-tel','+53 5 3334444');
    await escribir('#msf-tarifa','50'); await p.selectOption('#msf-divisa',D1);
    await clic('#msf-save',350);
    const tito=await p.evaluate(()=>{const m=DB.mensajeros.find(x=>x.nombre==='Tito Tarifa');return m?{id:m.id,tarifa:m.tarifa,divisa:m.divisa_descuento,recargo:m.recargo_dominical,aplica:m.aplica_recargo_dominical}:null;});
    check(tito && tito.tarifa===50 && tito.divisa===D1 && tito.recargo===100 && tito.aplica===false,
      'el mensajero guarda tarifa, divisa, recargo 100 y checkbox desactivado: '+JSON.stringify(tito));
    await p.evaluate(id=>{const m=DB.mensajeros.find(x=>x.id===id);delete m.recargo_dominical;delete m.aplica_recargo_dominical;save();openMensajeroFormModal(id);},tito.id);
    check(await p.locator('#msf-recargo-dominical').inputValue()==='100' &&
      !(await p.locator('#msf-aplica-recargo-dominical').isChecked()),
      'mensajero existente sin los campos nuevos: muestra 100 y checkbox desactivado');
    await clic('#msf-save',350);
    async function pagarConTito(){
      await nuevoEnvio({descuenta:0, destinatario:true});
      const id=await p.evaluate(()=>{const e=DB.envios[DB.envios.length-1];return DB.deudas.find(d=>d.origen==='envio'&&d.origen_id===e.id).id;});
      await ir('#/deudas/pagar_a');
      await clic(`#deudas-list .list-item[data-id="${id}"]`,350);
      await clic('#dd-mensajero-btn',300); await clic(`#sel-ent-list [data-pick="${tito.id}"]`,400);
      check(await p.evaluate(id=>DB.deudas.find(d=>d.id===id).mensajero_notificado_id,id)===tito.id,'la deuda guarda el mensajero notificado');
      await clic('#dd-cerrar',300); await clic('#cd-ok',450);
      return id;
    }
    let t1=await saldo(D1);
    const deudaTarifa=await pagarConTito();
    check(await saldo(D1)===t1-8200-50,'al pagar se descuentan la entrega y la tarifa del mensajero');
    check(await p.evaluate(({n,id})=>movimientosDeDivisa(n).some(m=>m.tipo==='Tarifa mensajero'&&m.concepto==='Tarifa de Tito Tarifa'&&m.monto===-50&&m.origenId===id),{n:D1,id:deudaTarifa}),
      'el historial por divisa registra «Tarifa mensajero – Tarifa de Tito Tarifa»');
    if(await visible('#wa-no'))await clic('#wa-no',250);
    await clic('#deudas-tabs .tab[data-v="historial"]',350);
    await clic(`#deudas-list .list-item[data-id="${deudaTarifa}"]`,350);
    await clic('#dd-del',300); await clic('#cd-ok',450);
    check(await saldo(D1)===t1,'eliminar la deuda pagada revierte la entrega y la tarifa');
    // Tarifa sin divisa: aviso y sin descuento.
    await p.evaluate(id=>{DB.mensajeros.find(m=>m.id===id).divisa_descuento=null;save();},tito.id);
    t1=await saldo(D1);
    await pagarConTito();
    check(await visible('#tm-cancel') && await visible('#tm-aceptar') &&
      (await texto('.modal-msg')).includes('Este mensajero no tiene tarifa configurada. ¿Deseas configurarla ahora?'),
      'tarifa sin divisa: muestra el mensaje con Cancelar y Aceptar');
    await clic('#tm-cancel',300);
    check(await saldo(D1)===t1-8200,'tarifa sin divisa: Cancelar deja solo el descuento de la entrega');
    if(await visible('#wa-no'))await clic('#wa-no',250);
    await p.evaluate(id=>avisarTarifaSinDivisa(DB.mensajeros.find(m=>m.id===id)),tito.id);
    await clic('#tm-aceptar',300);
    check(await visible('#ent-cerrar') && (await texto('.modal-title')).includes('Tito Tarifa'),
      'Aceptar abre el detalle del mensajero para configurar la divisa');
    await clic('#ent-cerrar',300);
    // Tarifa en 0: no se descuenta nada extra. Y eliminar el envío revierte la tarifa aplicada.
    await p.evaluate(({id,d})=>{const m=DB.mensajeros.find(x=>x.id===id);m.divisa_descuento=d;m.tarifa=0;save();},{id:tito.id,d:D1});
    t1=await saldo(D1);
    await pagarConTito();
    check(await saldo(D1)===t1-8200,'tarifa 0: no se descuenta tarifa');
    if(await visible('#wa-no'))await clic('#wa-no',250);
    await p.evaluate(id=>{DB.mensajeros.find(x=>x.id===id).tarifa=50;save();},tito.id);
    t1=await saldo(D1);
    await pagarConTito();
    const envioTarifa=await p.evaluate(()=>DB.envios[DB.envios.length-1].id);
    check(await saldo(D1)===t1-8250,'con tarifa restaurada se descuenta de nuevo');
    if(await visible('#wa-no'))await clic('#wa-no',250);
    await ir('#/envio-detalle/' + envioTarifa);
    await clic('#ed-del',300); await clic('#cd-ok',450);
    check(await saldo(D1)===t1,'eliminar el envío pagado revierte también la tarifa del mensajero');

    seccion('5f. Recargo dominical: fecha de pago, fecha de corte y grupos');
    const recargoCasos=await p.evaluate(({id,divisa})=>{
      const key='remesas_recargo_dominical_fecha_corte_v1';
      const corteAnterior=localStorage.getItem(key);
      localStorage.setItem(key,String(new Date(2026,10,28,0,0,0,0).getTime()));
      const m=DB.mensajeros.find(x=>x.id===id);
      const original={tarifa:m.tarifa,divisa_descuento:m.divisa_descuento,recargo_dominical:m.recargo_dominical,aplica_recargo_dominical:m.aplica_recargo_dominical};
      m.tarifa=50;m.divisa_descuento=divisa;m.recargo_dominical=100;m.aplica_recargo_dominical=true;
      const domingo=new Date(2026,10,29,12,0,0,0).getTime(), lunes=new Date(2026,10,30,12,0,0,0).getTime();
      function caso(fechaOrigen,fechaPago,activo=true,base=50){
        m.tarifa=base;m.aplica_recargo_dominical=activo;
        const d={id:-7001,tipo:'pagar_a',origen:'envio',origen_id:-7001,mensajero_notificado_id:id,fecha_cierre:fechaPago};
        const r=aplicarTarifaMensajeroAlPagar(d,{fecha_hora:fechaOrigen}), copia=d.tarifa_mensajero?{...d.tarifa_mensajero}:null;
        if(copia)revertirTarifaMensajero(d);
        return {estado:r.estado,total:copia?.monto??null,base:copia?.tarifa_base??null,recargo:copia?.recargo_domingo??null,domingo:copia?.es_domingo??false};
      }
      const resultados={
        domingo:caso(new Date(2026,10,28,12).getTime(),domingo),
        lunes:caso(new Date(2026,10,28,12).getTime(),lunes),
        anterior:caso(new Date(2026,10,27,12).getTime(),domingo),
        desactivado:caso(new Date(2026,10,28,12).getTime(),domingo,false),
        cero:caso(new Date(2026,10,28,12).getTime(),domingo,true,0)
      };
      // El caso «cero» deja la tarifa en 0: se restaura antes del grupo.
      m.tarifa=50;m.aplica_recargo_dominical=true;
      const aviso=new Date(2026,10,29,10).getTime();
      const nuevo={id:-7002,tipo:'me_deben',origen:null,creado_en:new Date(2026,10,28,12).getTime(),mensajero_notificado_id:id,mensajero_notificado_fecha:aviso,fecha_cierre:domingo};
      const viejo={id:-7003,tipo:'me_deben',origen:null,creado_en:new Date(2026,10,28,13).getTime(),mensajero_notificado_id:id,mensajero_notificado_fecha:aviso,fecha_cierre:domingo};
      DB.deudas.push(nuevo,viejo);
      aplicarTarifaMensajeroAlPagar(nuevo);
      const segundo=aplicarTarifaMensajeroAlPagar(viejo);
      resultados.grupo={total:nuevo.tarifa_mensajero?.monto??null,recargo:nuevo.tarifa_mensajero?.recargo_domingo??null,segunda:segundo.estado};
      if(nuevo.tarifa_mensajero)revertirTarifaMensajero(nuevo);
      DB.deudas=DB.deudas.filter(x=>x.id!==nuevo.id&&x.id!==viejo.id);
      Object.assign(m,original);save();
      if(corteAnterior===null)localStorage.removeItem(key);else localStorage.setItem(key,corteAnterior);
      return resultados;
    },{id:tito.id,divisa:D1});
    check(recargoCasos.domingo.total===150 && recargoCasos.domingo.base===50 && recargoCasos.domingo.recargo===100 && recargoCasos.domingo.domingo,
      'domingo con checkbox activo y operación posterior al corte: tarifa 50 + recargo 100');
    check(recargoCasos.lunes.total===50 && recargoCasos.lunes.recargo===0,'pago en lunes: solo tarifa normal');
    check(recargoCasos.anterior.total===50 && recargoCasos.anterior.recargo===0,'operación anterior al corte: sin recargo aunque se pague domingo');
    check(recargoCasos.desactivado.total===50 && recargoCasos.desactivado.recargo===0,'checkbox desactivado: solo tarifa normal');
    check(recargoCasos.cero.estado==='no_aplica' && recargoCasos.cero.total===null,'tarifa base cero: no se descuenta tarifa ni recargo');
    check(recargoCasos.grupo.total===150 && recargoCasos.grupo.recargo===100 && recargoCasos.grupo.segunda==='ya_cobrada',
      'Me deben: una sola tarifa dominical por notificación aunque haya varias deudas');

    seccion('5g. Recargo dominical en «Pagar a» manual');
    const manualDominicalSetup=await p.evaluate(({mensajeroId,divisa})=>{
      const key='remesas_recargo_dominical_fecha_corte_v1';
      const corteAnterior=localStorage.getItem(key);
      const m=DB.mensajeros.find(x=>x.id===mensajeroId);
      const original=m?{tarifa:m.tarifa,divisa_descuento:m.divisa_descuento,recargo_dominical:m.recargo_dominical,aplica_recargo_dominical:m.aplica_recargo_dominical}:null;
      localStorage.setItem(key,String(new Date(2026,10,28,0,0,0,0).getTime()));
      Object.assign(m,{tarifa:50,divisa_descuento:divisa,recargo_dominical:100,aplica_recargo_dominical:true});
      const fechaOperacion=new Date(2026,10,29,10,0,0,0).getTime();
      const d={id:nextId('deudas'),tipo:'pagar_a',persona:'Deuda manual domingo',monto:25,divisa,
        fecha:fechaOperacion,creado_en:fechaOperacion,afecta_balance:1,estado:'pendiente',fecha_cierre:null,
        nota:'Prueba manual',origen:null,origen_id:null};
      DB.deudas.push(d);save();route();
      return {id:d.id,corteAnterior,original};
    },{mensajeroId:tito.id,divisa:D1});
    const saldoAntesPagarManual=await saldo(D1);
    await ir('#/deudas/pagar_a');
    await clic('#deudas-list .list-item[data-id="' + manualDominicalSetup.id + '"]',350);
    check(await visible('#dd-mensajero-btn'),'Pagar a manual permite asignar/notificar un mensajero');
    await clic('#dd-mensajero-btn',300);
    await clic('#sel-ent-list [data-pick="' + tito.id + '"]',400);
    const mensajeManualPagar=mensajeDe(await ultimoEnlace());
    check(mensajeManualPagar.includes('PAGAR A:') && mensajeManualPagar.includes('Deuda manual domingo') && mensajeManualPagar.includes('25 '),
      'WhatsApp de Pagar a manual contiene la persona, el importe y la divisa');
    check(await p.evaluate(({deudaId,mensajeroId})=>{const d=DB.deudas.find(x=>x.id===deudaId);return d?.mensajero_notificado_id===mensajeroId;},{deudaId:manualDominicalSetup.id,mensajeroId:tito.id}),
      'Pagar a manual conserva el mensajero notificado en la deuda');
    await p.evaluate(()=>{window.__fechaNowAntesPago=Date.now;Date.now=()=>new Date(2026,10,29,12,0,0,0).getTime();});
    await clic('#dd-cerrar',300);
    const confirmacionManualDominical=await texto('.modal-msg');
    check(confirmacionManualDominical.includes('50 + 100') && confirmacionManualDominical.includes('150'),
      'la confirmación de Pagar a manual muestra tarifa base + recargo dominical');
    await clic('#cd-ok',450);
    await p.evaluate(()=>{if(window.__fechaNowAntesPago)Date.now=window.__fechaNowAntesPago;delete window.__fechaNowAntesPago;});
    const pagoManualDominical=await p.evaluate(id=>{
      const d=DB.deudas.find(x=>x.id===id),t=d?.tarifa_mensajero;
      return {estado:d?.estado,total:t?.monto,base:t?.tarifa_base,recargo:t?.recargo_domingo,domingo:t?.es_domingo};
    },manualDominicalSetup.id);
    check(pagoManualDominical.estado==='pagado' && pagoManualDominical.total===150 &&
      pagoManualDominical.base===50 && pagoManualDominical.recargo===100 && pagoManualDominical.domingo,
      'al pagar el registro manual se descuentan y guardan 50 de tarifa + 100 de recargo');
    check(await saldo(D1)===saldoAntesPagarManual-175,
      'el pago manual descuenta el importe de la deuda y los 150 de tarifa total');
    await clic('#deudas-tabs .tab[data-v="historial"]',350);
    await clic('#deudas-list .list-item[data-id="' + manualDominicalSetup.id + '"]',350);
    await clic('#dd-del',300); await clic('#cd-ok',450);
    check(await saldo(D1)===saldoAntesPagarManual,
      'eliminar la deuda manual pagada revierte tanto el importe como la tarifa y el recargo');
    const tarifaCompraNoAplica=await p.evaluate(id=>{
      const m=DB.mensajeros.find(x=>x.id===id);
      return tarifaMensajeroAplicable({tipo:'pagar_a',origen:'compra',mensajero_notificado_id:id}).estado;
    },tito.id);
    check(tarifaCompraNoAplica==='no_aplica','el cambio manual no habilita por accidente las deudas automáticas de compras');
    await p.evaluate(({id,original,corteAnterior})=>{
      const m=DB.mensajeros.find(x=>x.id===id);
      if(m&&original)Object.assign(m,original);
      const key='remesas_recargo_dominical_fecha_corte_v1';
      if(corteAnterior===null)localStorage.removeItem(key);else localStorage.setItem(key,corteAnterior);
      save();
    },{id:tito.id,original:manualDominicalSetup.original,corteAnterior:manualDominicalSetup.corteAnterior});
    await ir('#/panel');

    seccion('5h. Deudas legacy sin split_id: bloqueo y asignación manual');
    const legacySplitCaso=await p.evaluate(({cid,d1,d2})=>{
      const e={id:nextId('envios'),tipo:'cliente_directo',cliente_id:cid,trabajador_id:null,
        cantidad_enviada:10,moneda:'USD',precio:1,cotizado_a:null,ganancia:2,divisa_ganancia:d2,
        forma_ganancia:'Efectivo',fecha_hora:Date.now(),nota:'Prueba legacy',descuenta_ahora:false,
        cantidad_entrega_global:200,divisa_entrega_global:d1,
        entregas:[
          {id:'legacy-split-a',destinatario_id:null,destinatario_nombre:'Destino A',cantidad:100,divisa:d1},
          {id:'legacy-split-b',destinatario_id:null,destinatario_nombre:'Destino B',cantidad:100,divisa:d1}
        ],ganancias_adicionales:[]};
      DB.envios.push(e);
      const d={id:nextId('deudas'),tipo:'pagar_a',persona:'Carlos Prueba – 200 '+d1,monto:200,divisa:d1,
        fecha:Date.now(),creado_en:Date.now(),afecta_balance:0,estado:'pendiente',fecha_cierre:null,nota:'legacy',
        origen:'envio',origen_id:e.id};
      DB.deudas.push(d);save();return {envioId:e.id,deudaId:d.id};
    },{cid,d1:D1,d2:D2});
    const legacyResolucion=await p.evaluate(({e,d})=>{
      const envio=DB.envios.find(x=>x.id===e),deuda=DB.deudas.find(x=>x.id===d);
      const r=resolverEntregaEnvioDeDeuda(deuda,envio);
      return {estado:r.estado,entrega:r.entrega,ambigua:deudaEnvioEntregaAmbigua(deuda,envio),
        descuentaria:deudaEnvioDescuentaBalance(deuda,envio)};
    },{e:legacySplitCaso.envioId,d:legacySplitCaso.deudaId});
    check(legacyResolucion.estado==='ambigua' && legacyResolucion.entrega===null && legacyResolucion.ambigua && !legacyResolucion.descuentaria,
      'una deuda legacy sin coincidencia única queda ambigua; no se asigna al primer split');
    await ir('#/deudas/pagar_a');
    await clic(`#deudas-list .list-item[data-id="${legacySplitCaso.deudaId}"]`,350);
    check(await visible('#dd-asignar-split') && !(await visible('#dd-mensajero-btn')) && !(await visible('#dd-cerrar')),
      'la deuda ambigua bloquea mensajero y pago, y ofrece asignación manual');
    await clic('#dd-asignar-split',250);
    await clic('[data-asignar-split="legacy-split-b"]',250);
    await clic('#cd-ok',350);
    const legacyAsignada=await p.evaluate(id=>{
      const d=DB.deudas.find(x=>x.id===id),e=DB.envios.find(x=>x.id===d.origen_id);
      return {split:d.origen_detalle_id,resultado:resolverEntregaEnvioDeDeuda(d,e).estado,
        ambiguas:deudasEnvioConEntregaAmbigua(e).length};
    },legacySplitCaso.deudaId);
    check(legacyAsignada.split==='legacy-split-b' && legacyAsignada.resultado==='identificada' && legacyAsignada.ambiguas===0,
      'la asignación manual guarda el ID estable del split y desbloquea el envío');
    await p.evaluate(()=>closeModal()); await espera(300);
    await ir('#/panel');

    seccion('6. Me deben: deudas manuales (tres tipos)');
    await ir('#/deudas/me_deben');
    const s0 = await saldo(D1);
    for(const [v, persona] of [['0','Ana Uno'], ['1','Beto Dos'], ['2','Ceci Tres']]){
      await clic('#fab-add-deuda');
      await escribir('#df-persona', persona); await escribir('#df-monto', '50');
      await p.evaluate(d=>{ document.getElementById('df-divisa').value = d; }, D1);
      await clic(`#df-afecta .pill[data-v="${v}"]`);
      await clic('#df-save', 350);
    }
    check(await saldo(D1)===s0-50, 'el Préstamo resta al crearse; los otros dos no');
    for(const persona of ['Ana Uno','Beto Dos','Ceci Tres']){
      await clicFila('#deudas-list', persona);
      check((await texto('.modal-title')).includes(persona) && await visible('#dd-cerrar') && await visible('#dd-del') && await visible('#dd-edit'), `${persona}: abre el detalle con Cobrar, Eliminar y Editar`);
      await p.evaluate(()=>closeModal()); await espera(350);
    }
    await clicFila('#deudas-list','Beto Dos'); await clic('#dd-edit',250);
    await escribir('#de-monto','60'); await clic('#de-save',350);
    check(await p.evaluate(()=>DB.deudas.some(d=>d.persona==='Beto Dos'&&d.monto===60)) && await saldo(D1)===s0-60,
      'editar un Préstamo pendiente revierte el monto anterior y aplica el nuevo una sola vez');
    await p.evaluate(()=>closeModal()); await espera(350);
    for(const persona of ['Beto Dos','Ceci Tres']){ await clicFila('#deudas-list', persona); await clic('#dd-cerrar', 300); await clic('#cd-ok', 450); }
    check(await saldo(D1)===s0+50, 'cobrar: Préstamo devuelve 50 y Sumar al cobrar suma 50');
    await clicFila('#deudas-list', 'Ana Uno'); await clic('#dd-del', 300); await clic('#cd-ok', 450);
    check(!(await p.evaluate(()=>DB.deudas.some(d=>d.persona==='Ana Uno'))), 'eliminar quita la deuda');
    await clic('.toast-undo-btn', 450);
    check(await p.evaluate(()=>DB.deudas.some(d=>d.persona==='Ana Uno')), 'Deshacer la restaura');
    await clic('#deudas-tabs .tab[data-v="historial"]', 350);
    await clicFila('#deudas-list', 'Beto Dos');
    check((await texto('.modal-title')).includes('Beto Dos') && !(await visible('#dd-edit')), 'las cobradas abren su detalle desde Historial sin ofrecer Editar');
    await p.evaluate(()=>closeModal()); await espera(350);

    seccion('6b. Nombre único del comprador en toda la interfaz y WhatsApp');
    const presentacionComprador=await p.evaluate(()=>{
      const c={nombre:'Pedrito',nombre_completo:'Pedrito Pérez',telefono:'+53 50000001',direccion:'Calle Prueba'};
      const venta={id:1,comprador_nombre:'Pedrito',comprador_nombre_completo:'Pedrito Pérez',
        cantidad_vendida:10,divisa_vendida:'USD',cantidad_recibida:20,divisa_recibida:'CUP',
        fecha_hora:Date.now(),registra_deuda:false};
      const mensaje=mensajeCobroParaMensajero(c,[{monto:25,divisa:'USD'}]);
      const filaVenta=ventaRowHtml(venta);
      const tituloDeuda=busquedaTituloRegistro('deudas',{comprador_nombre:'Pedrito',
        comprador_nombre_completo:'Pedrito Pérez',persona:'Deuda de prueba'});
      return {
        completo:nombreCompradorParaMostrar(c),
        fallback:nombreCompradorParaMostrar({nombre:'Pedrito',nombre_completo:'  '}),
        iguales:nombreCompradorParaMostrar({nombre:'Pedrito',nombre_completo:'Pedrito'}),
        filaComprador:entregaRowHtml('compradores',c),
        filaVenta,
        pickerVenta:ventaCompradorCampoHtml('test',c),
        tituloDeuda,
        grupo:nombreGrupoMeDeben({esGrupoVirtual:true,comprador_nombre:'Pedrito',comprador:c}),
        snapshot:compradorSnapshot(c),
        snapshotVenta:ventaCompradorSnapshot(c),
        mensaje:mensaje.split('\n')
      };
    });
    check(presentacionComprador.completo==='Pedrito Pérez' && presentacionComprador.fallback==='Pedrito' &&
      presentacionComprador.iguales==='Pedrito',
      'el nombre completo tiene prioridad, con respaldo al nombre y sin duplicar valores iguales');
    check(presentacionComprador.filaComprador.includes('Pedrito Pérez') &&
      !presentacionComprador.filaComprador.includes('Pedrito</div>'),
      'el listado de compradores muestra un solo nombre');
    check(presentacionComprador.filaVenta.includes('Pedrito Pérez') &&
      !presentacionComprador.filaVenta.includes('Pedrito · Pedrito Pérez') &&
      presentacionComprador.pickerVenta.includes('Pedrito Pérez'),
      'el listado y el selector de ventas muestran el nombre completo una sola vez');
    check(presentacionComprador.tituloDeuda==='Negocio con: Pedrito Pérez' && presentacionComprador.grupo==='Pedrito Pérez',
      'el buscador muestra «Negocio con» y Me deben conserva el nombre completo');
    check(presentacionComprador.snapshot.comprador_nombre==='Pedrito' &&
      presentacionComprador.snapshot.comprador_nombre_completo==='Pedrito Pérez' &&
      presentacionComprador.snapshotVenta.comprador_nombre==='Pedrito' &&
      presentacionComprador.snapshotVenta.comprador_nombre_completo==='Pedrito Pérez',
      'los snapshots de comprador en deudas y ventas conservan nombre corto y completo en campos separados');
    check(presentacionComprador.mensaje[0]==='COBRAR A: Pedrito Pérez' &&
      presentacionComprador.mensaje.includes('📱 +53 50000001') &&
      presentacionComprador.mensaje.includes('🧭 Calle Prueba') &&
      presentacionComprador.mensaje.includes('💰 25 USD'),
      'WhatsApp coloca el nombre completo en el encabezado y conserva teléfono, dirección, monto y divisa');

    seccion('6c. Deuda manual agrupada con comprador');
    const grupoDeudaId=await p.evaluate(divisa=>{
      const c={id:nextId('compradores'),nombre:'Grupo Manual Prueba',nombre_completo:'Grupo Manual Nombre Completo',telefono:'',direccion:'',activo:1};
      DB.compradores.push(c);
      const d={id:nextId('deudas'),tipo:'me_deben',persona:c.nombre,monto:25,divisa,fecha:Date.now(),creado_en:Date.now(),
        afecta_balance:0,estado:'pendiente',fecha_cierre:null,nota:'',origen:null,origen_id:null,tipo_me_deben:0,
        comprador_id:c.id,comprador_nombre:c.nombre,comprador_nombre_completo:c.nombre_completo,comprador_telefono:'',comprador_direccion:''};
      DB.deudas.push(d);save();return d.id;
    },D1);
    // Se viene de la pestaña Historial con el mismo hash: se vuelve a «Me deben» con su pestaña.
    await ir('#/deudas/me_deben'); await clic('#deudas-tabs .tab[data-v="me_deben"]',350);
    check((await texto('#deudas-list')).includes('Grupo Manual Nombre Completo') &&
      !(await texto('#deudas-list')).includes('Grupo Manual Prueba</div>'),
      'el listado agrupado de Me deben muestra solo nombre completo');
    await clicFila('#deudas-list','Grupo Manual Nombre Completo');
    const tituloGrupoCompleto=await texto('.modal-title'), detalleGrupoCompleto=await p.evaluate(()=>{const v=[...document.querySelectorAll('.modal-backdrop .card')].filter(e=>e.getClientRects().length);return v.map(e=>e.textContent).join(' ');});
    check(tituloGrupoCompleto.includes('Grupo Manual Nombre Completo') &&
      detalleGrupoCompleto.includes('Grupo Manual Nombre Completo') &&
      !detalleGrupoCompleto.includes('Grupo Manual Prueba Grupo Manual Nombre Completo'),
      'el detalle de grupo muestra el nombre completo una sola vez');
    await p.evaluate(()=>closeModal()); await espera(250);
    await p.evaluate(id=>openDeudaDetalle(id,()=>route()),grupoDeudaId); await espera(300);
    check((await texto('.modal-title')).includes('Grupo Manual Nombre Completo') &&
      (await texto('.modal-backdrop .card')).includes('Grupo Manual Nombre Completo'),
      'el detalle individual de deuda muestra el nombre completo como comprador');
    await p.evaluate(()=>closeModal()); await espera(250);
    const compradorGrupoId=await p.evaluate(id=>DB.deudas.find(d=>d.id===id)?.comprador_id,grupoDeudaId);
    await p.evaluate(id=>openEntregaDetalle('compradores',id,()=>route()),compradorGrupoId); await espera(300);
    check((await texto('.modal-title')).includes('Grupo Manual Nombre Completo') &&
      (await texto('.modal-backdrop .card')).includes('Grupo Manual Nombre Completo') &&
      !(await texto('.modal-backdrop .card')).includes('Grupo Manual Prueba Grupo Manual Nombre Completo'),
      'el detalle de la ficha de comprador muestra un solo nombre');
    await p.evaluate(()=>closeModal()); await espera(250);
    await ir('#/deudas/me_deben'); await clic('#deudas-tabs .tab[data-v="me_deben"]',350); await clicFila('#deudas-list','Grupo Manual Nombre Completo');
    check(await visible('[data-edit-deuda]'),'el detalle de un grupo ofrece editar los registros manuales pendientes');
    await clic(`[data-edit-deuda="${grupoDeudaId}"]`,250);
    await escribir('#de-monto','30'); await clic('#de-save',350);
    check(await p.evaluate(id=>DB.deudas.find(d=>d.id===id)?.monto,grupoDeudaId)===30,
      'la edición desde un grupo actualiza únicamente su registro manual');
    await p.evaluate(()=>closeModal()); await espera(350);

    const deudaMeDebenSinComprador=await p.evaluate(divisa=>{
      const d={id:nextId('deudas'),tipo:'me_deben',persona:'Registro sin comprador',monto:4,divisa,
        fecha:Date.now(),creado_en:Date.now(),afecta_balance:0,estado:'pendiente',fecha_cierre:null,
        nota:'',origen:null,origen_id:null,tipo_me_deben:MEDEBEN_INFORMATIVO};
      DB.deudas.push(d);save();return d.id;
    },D1);
    await p.evaluate(id=>openDeudaDetalle(id,()=>route()),deudaMeDebenSinComprador); await espera(300);
    check(!(await visible('#dd-mensajero-btn')) && !(await visible('#ddg-mensajero')),
      'una deuda de Me deben sin comprador no ofrece enviar al mensajero');
    await p.evaluate(()=>closeModal()); await espera(300);

    seccion('6d. Deuda manual pendiente en «Pagar a»');
    await ir('#/deudas/pagar_a'); await clic('#fab-add-deuda');
    await escribir('#df-persona','Deuda Manual Pagar'); await escribir('#df-monto','35');
    await p.evaluate(d=>{document.getElementById('df-divisa').value=d;},D1);
    await clic('#df-save',350);
    await clicFila('#deudas-list','Deuda Manual Pagar');
    check(await visible('#dd-edit'),'«Pagar a» muestra Editar en deuda manual pendiente');
    await clic('#dd-edit',250); await escribir('#de-monto','40');
    await clic('#de-afecta .pill[data-v="1"]'); await clic('#de-save',350);
    const deudaPagarEditada=await p.evaluate(()=>DB.deudas.find(d=>d.persona==='Deuda Manual Pagar'));
    check(deudaPagarEditada?.monto===40 && deudaPagarEditada?.afecta_balance===1,
      'editar «Pagar a» permite modificar monto y descuento al pagar');
    await p.evaluate(()=>closeModal()); await espera(350);

    seccion('6e. Tarifa del mensajero en «Me deben» (una vez por viaje)');
    const viaje=await p.evaluate(({d1,d2})=>{
      const c={id:nextId('compradores'),nombre:'Viaje Prueba',nombre_completo:'Viaje Prueba Nombre Completo',telefono:'+53 5 7778888',direccion:'Calle V',activo:1};
      DB.compradores.push(c);
      const m=DB.mensajeros.find(x=>x.nombre==='Tito Tarifa'); m.tarifa=50; m.divisa_descuento=d1;
      const nueva=(monto,divisa)=>{const d={id:nextId('deudas'),tipo:'me_deben',persona:c.nombre,monto,divisa,fecha:Date.now(),creado_en:Date.now(),
        afecta_balance:0,estado:'pendiente',fecha_cierre:null,nota:'',origen:null,origen_id:null,tipo_me_deben:MEDEBEN_SUMAR_AL_COBRAR,
        comprador_id:c.id,comprador_nombre:c.nombre,comprador_nombre_completo:c.nombre_completo,comprador_telefono:c.telefono,comprador_direccion:c.direccion};
        DB.deudas.push(d);return d.id;};
      const ids=[nueva(100,d1),nueva(20,d1),nueva(7,d2)];
      save();return {ids,tito:m.id};
    },{d1:D1,d2:D2});
    await ir('#/deudas/me_deben'); await clic('#deudas-tabs .tab[data-v="me_deben"]',350);
    await clicFila('#deudas-list','Viaje Prueba Nombre Completo');
    await clic('#ddg-mensajero',300); await clic(`#sel-ent-list [data-pick="${viaje.tito}"]`,400);
    check(await p.evaluate(ids=>ids.every(id=>DB.deudas.find(d=>d.id===id).mensajero_notificado_id!=null),viaje.ids),
      'el aviso al mensajero marca todas las divisas pendientes del comprador verificado');
    const mensajeCobroGrupo=await mensajeDe(await ultimoEnlace());
    check(mensajeCobroGrupo.split('\n')[0]==='COBRAR A: Viaje Prueba Nombre Completo' &&
      !mensajeCobroGrupo.includes('Viaje Prueba Viaje Prueba Nombre Completo'),
      'el WhatsApp de grupo usa solo nombre completo en «Cobrar a»');
    check(mensajeCobroGrupo.includes('📱 +53 5 7778888') && mensajeCobroGrupo.includes('🧭 Calle V') &&
      mensajeCobroGrupo.includes(`💰 120 ${D1}`) && mensajeCobroGrupo.includes(`💰 7 ${D2}`),
      'el mensaje conserva teléfono, dirección e importes consolidados de todas las divisas');
    await p.evaluate(()=>closeModal()); await espera(350);
    let vj1=await saldo(D1), vj2=await saldo(D2);
    // Cobro del grupo en D1 (dos deudas): +120 y −50 de tarifa, una sola vez.
    await p.evaluate(id=>{location.hash='#/deudas/me_deben';},null); await espera(200);
    await p.evaluate(id=>openDeudaGrupoDetallePorId(id,()=>route()),viaje.ids[0]); await espera(350);
    await clic('#ddg-cobrar',300);
    check((await texto('.modal-msg')).includes('Además se descontará la tarifa de Tito Tarifa'),'la confirmación avisa de la tarifa');
    await clic('#cd-ok',450);
    check(await saldo(D1)===vj1+120-50,'cobrar el grupo suma lo cobrado y descuenta la tarifa una sola vez');
    check(await p.evaluate(ids=>DB.deudas.filter(d=>ids.includes(d.id)&&d.tarifa_mensajero).length,viaje.ids)===1,'la tarifa queda guardada en un solo registro del viaje');
    // Cobro del grupo en D2 del mismo viaje: no se cobra otra tarifa.
    await p.evaluate(id=>openDeudaGrupoDetallePorId(id,()=>route()),viaje.ids[2]); await espera(350);
    await clic('#ddg-cobrar',300);
    check(!(await texto('.modal-msg')).includes('tarifa'),'el mismo viaje en otra divisa no vuelve a anunciar tarifa');
    await clic('#cd-ok',450);
    check(await saldo(D2)===vj2+7 && await saldo(D1)===vj1+70,'el mismo viaje en otra divisa no descuenta otra tarifa');
    check(await p.evaluate(n=>movimientosDeDivisa(n).some(m=>m.tipo==='Tarifa mensajero'&&m.concepto==='Tarifa de Tito Tarifa'&&m.monto===-50),D1),'«Me deben» registra la tarifa en el historial por divisa');
    // Eliminar el grupo cobrado de D1: el viaje sigue en D2, la tarifa pasa a ese registro.
    await p.evaluate(id=>openDeudaGrupoDetallePorId(id,()=>route(),'cobrado'),viaje.ids[0]); await espera(350);
    await clic('#ddg-eliminar',300); await clic('#cd-ok',450);
    check(await saldo(D1)===vj1-50,'eliminar parte del viaje revierte esos cobros pero conserva la tarifa del viaje');
    check(await p.evaluate(id=>!!DB.deudas.find(d=>d.id===id).tarifa_mensajero,viaje.ids[2]),'la tarifa pasa al registro que queda del viaje');
    // Eliminar el último registro del viaje revierte la tarifa.
    await p.evaluate(id=>openDeudaDetalle(id,()=>route()),viaje.ids[2]); await espera(350);
    await clic('#dd-del',300); await clic('#cd-ok',450);
    check(await saldo(D1)===vj1 && await saldo(D2)===vj2,'eliminar el último registro del viaje revierte la tarifa');
    await ir('#/panel');

    seccion('6f. Compradores con nombres iguales y grupos no verificados');
    const identidadComprador=await p.evaluate(divisa=>{
      const crearComprador=()=>{const c={id:nextId('compradores'),nombre:'José Pérez',nombre_completo:'',telefono:'',direccion:'',activo:1};DB.compradores.push(c);return c;};
      const c1=crearComprador(),c2=crearComprador();
      const crearDeuda=(comprador,conId=true)=>{
        const d={id:nextId('deudas'),tipo:'me_deben',persona:'José Pérez',monto:10,divisa,fecha:Date.now(),creado_en:Date.now(),
          afecta_balance:0,estado:'pendiente',fecha_cierre:null,nota:'identidad',origen:null,origen_id:null,tipo_me_deben:MEDEBEN_INFORMATIVO,
          comprador_nombre:'José Pérez'};
        if(conId)d.comprador_id=comprador.id;
        DB.deudas.push(d);return d.id;
      };
      const ids=[crearDeuda(c1),crearDeuda(c2),crearDeuda(null,false)];save();
      const grupos=obtenerGruposMeDebenPendientes().filter(g=>g.comprador_nombre==='José Pérez');
      return {ids,grupos:grupos.map(g=>({id:g.comprador_id,unverified:!!g.identidad_no_verificada,items:g.items.length,key:g.key}))};
    },D1);
    check(identidadComprador.grupos.length===3 &&
      identidadComprador.grupos.filter(g=>g.id!==null).length===2 &&
      identidadComprador.grupos.filter(g=>g.unverified).length===1,
      'dos comprador_id diferentes no se fusionan; el grupo legacy queda marcado no verificado');
    const notificacionPorIdentidad=await p.evaluate(ids=>{
      const grupo=obtenerGruposMeDebenPendientes().find(g=>g.items.some(x=>x.id===ids[0]));
      const mensajero=DB.mensajeros.find(m=>m.nombre==='Tito Tarifa');
      const original=window.openSelectorEntrega;
      window.openSelectorEntrega=(tipo,onPick)=>onPick(mensajero);
      try{enviarGrupoMeDebenAlMensajero(grupo,()=>{});}finally{window.openSelectorEntrega=original;}
      return ids.map(id=>!!DB.deudas.find(d=>d.id===id).mensajero_notificado_id);
    },identidadComprador.ids);
    check(notificacionPorIdentidad[0] && !notificacionPorIdentidad[1] && !notificacionPorIdentidad[2],
      'notificar un grupo al mensajero solo marca las deudas que pertenecen a ese grupo');

    seccion('6g. Grupo con identidad no verificada: avisar al mensajero');
    const idLegacy=await p.evaluate(d1=>{
      const nueva=()=>{const d={id:nextId('deudas'),tipo:'me_deben',persona:'Legado Sin Id',monto:5,divisa:d1,fecha:Date.now(),creado_en:Date.now(),
        afecta_balance:0,estado:'pendiente',fecha_cierre:null,nota:'',origen:null,origen_id:null,tipo_me_deben:MEDEBEN_INFORMATIVO,comprador_nombre:'Legado Sin Id'};
        DB.deudas.push(d);return d.id;};
      const id=nueva();nueva();save();return id;
    },D1);
    await ir('#/deudas/me_deben'); await clic('#deudas-tabs .tab[data-v="me_deben"]',350);
    await p.evaluate(id=>openDeudaGrupoDetallePorId(id,()=>route()),idLegacy); await espera(350);
    await clic('#ddg-mensajero',300);
    check((await texto('.modal-msg')).includes('Identidad no verificada'),'el aviso de identidad muestra su texto');
    await clic('#cd-ok',350);
    check(await visible('#sel-ent-list'),'«Continuar» abre el selector de mensajeros (antes lanzaba un error)');
    await p.evaluate(()=>{closeModal();}); await espera(300); await p.evaluate(()=>{closeModal();}); await espera(300);
    await ir('#/panel');

    seccion('6h. Borrar entrega pendiente, divisa inexistente, divisa de mensajeros e informe de tarifas');
    const titoId=await p.evaluate(d1=>{const m=DB.mensajeros.find(x=>x.nombre==='Tito Tarifa');m.tarifa=50;m.divisa_descuento=d1;save();return m.id;},D1);
    async function deudaPendienteNueva(){
      await nuevoEnvio({descuenta:0, destinatario:true});
      return p.evaluate(()=>{const e=DB.envios[DB.envios.length-1];return DB.deudas.find(d=>d.origen==='envio'&&d.origen_id===e.id).id;});
    }
    // Eliminar de todos modos: se pregunta antes y el saldo no cambia.
    let g1=await saldo(D1);
    const pend1=await deudaPendienteNueva();
    await ir('#/deudas/pagar_a'); await clic('#deudas-tabs .tab[data-v="pagar_a"]',300);
    await clic(`#deudas-list .list-item[data-id="${pend1}"]`,350);
    await clic('#dd-del',300);
    check((await texto('.modal-msg')).includes('dejará de descontarse del balance. ¿Prefieres marcarla como pagada?'),'borrar una entrega pendiente pregunta si se prefiere marcarla como pagada');
    await clic('#dde-cancelar',300);
    check(await p.evaluate(id=>DB.deudas.some(d=>d.id===id),pend1),'Cancelar no borra nada');
    await clic('#dd-del',300); await clic('#dde-eliminar',300); await clic('#cd-ok',450);
    check(!(await p.evaluate(id=>DB.deudas.some(d=>d.id===id),pend1)),'«Eliminar de todos modos» borra la deuda');
    check(await saldo(D1)===g1,'borrar la entrega pendiente no toca el balance');
    // Marcar como pagada desde el aviso: descuenta entrega y tarifa.
    g1=await saldo(D1);
    const pend2=await deudaPendienteNueva();
    await ir('#/deudas/pagar_a'); await clic('#deudas-tabs .tab[data-v="pagar_a"]',300);
    await clic(`#deudas-list .list-item[data-id="${pend2}"]`,350);
    await clic('#dd-mensajero-btn',300); await clic(`#sel-ent-list [data-pick="${titoId}"]`,400);
    await clic('#dd-del',300); await clic('#dde-pagar',300); await clic('#cd-ok',450);
    check(await p.evaluate(id=>DB.deudas.find(d=>d.id===id)?.estado,pend2)==='pagado' && await saldo(D1)===g1-8200-50,
      '«Marcar como pagada» desde el aviso paga la entrega y descuenta la tarifa');
    if(await visible('#wa-no'))await clic('#wa-no',250);
    // Informe de tarifas en el Panel.
    await ir('#/panel');
    check((await texto('.panel-rows')).includes('Tarifas a mensajeros'),'el Panel muestra la fila de tarifas a mensajeros');
    await clic('[data-panel-action="tarifas"]',350);
    const informe=await texto('#itm-cuerpo');
    check(informe.includes('Tito Tarifa') && informe.includes('1 viaje') && informe.includes('50'),'el informe lista lo pagado a cada mensajero esta semana: '+informe.replace(/\s+/g,' '));
    await clic('[data-itm-periodo="Mes pasado"]',250);
    check((await texto('#itm-cuerpo')).includes('No se pagaron tarifas'),'el informe cambia de periodo');
    await clic('#itm-cerrar',300);
    // Divisa inexistente: aviso en pantalla.
    await p.evaluate(()=>adjustBalance('Divisa Borrada Prueba',-12));
    await espera(1000);
    check((await texto('.modal-title')).includes('Movimiento no aplicado') && (await texto('.modal-msg')).includes('Divisa Borrada Prueba'),'mover dinero a una divisa inexistente avisa en pantalla');
    await clic('#ad-ok',300);
    // Borrar una divisa usada como divisa de descuento por un mensajero.
    await p.evaluate(()=>{addDivisa('Temp Tarifa');DB.mensajeros.find(m=>m.nombre==='Tito Tarifa').divisa_descuento='Temp Tarifa';save();});
    await ir('#/balance');
    await clic('#b-del-divisa',300);
    await clic('#ed-list .list-item[data-nombre="Temp Tarifa"]',350);
    check((await texto('.modal-msg')).includes('Tito Tarifa'),'al borrar la divisa avisa de los mensajeros que la usan');
    await p.selectOption('#rdm-divisa',D1); await clic('#rdm-ok',300);
    await clic('#cd-ok',400);
    check(await p.evaluate(d1=>!findDivisa('Temp Tarifa') && DB.mensajeros.find(m=>m.nombre==='Tito Tarifa').divisa_descuento===d1,D1),
      'la divisa se borra y el mensajero pasa a la divisa elegida');
    await ir('#/panel');

    seccion('6i. Mensaje al cliente con «Recibe:» en envíos de dos destinatarios');
    const msgDos=await p.evaluate(()=>{
      const dest={rol:'cliente',persona:{nombre:'Cliente Ficticio',telefono:'+53 50000001'}};
      const envio={cantidad_enviada:50,moneda:'USD',entregas:[
        {id:'a',cantidad:100,divisa:DB.divisas[0].nombre,destinatario_nombre:'Ana Recibe'},
        {id:'b',cantidad:200,divisa:DB.divisas[0].nombre,destinatario_nombre:'Beto Recibe'}]};
      const fecha=new Date(2026,10,25).getTime();
      return {
        ambos:mensajeWhatsAppEnvioEntregado(dest,envio,fecha),
        uno:mensajeWhatsAppEnvioEntregado(dest,{...envio,split_id:'b',cantidad_pagada:200,divisa_entrega:DB.divisas[0].nombre,destinatario_nombre:'Beto Recibe'},fecha)
      };
    });
    check(msgDos.ambos===`Hola Cliente Ficticio,\nSu envío de 50 USD fue entregado.\nEntrega 1: 100 ${D1}\nRecibe: Ana Recibe\nEntrega 2: 200 ${D1}\nRecibe: Beto Recibe\nFecha 25/11/2026\nMuchas gracias por confiar en nosotros.`,
      'con dos destinatarios el mensaje pone «Recibe:» bajo cada entrega: '+JSON.stringify(msgDos.ambos));
    check(msgDos.uno.includes('Cantidad: 200') && msgDos.uno.includes('Recibe: Beto Recibe') && !msgDos.uno.includes('Ana Recibe'),
      'al pagar una de las entregas el mensaje nombra a quien recibe esa entrega');

    seccion('7. Gastos: balance, eliminar y Deshacer');
    await ir('#/gastos');
    const g0 = await saldo(D1);
    await clic('#g-nuevo');
    await escribir('#gf-concepto', 'Alquiler prueba'); await escribir('#gf-cantidad', '30');
    await p.evaluate(d=>{ document.getElementById('gf-divisa').value = d; }, D1);
    await clic('#gf-save', 400);
    check(await saldo(D1)===g0-30, 'el gasto resta del balance');
    await clicFila('#g-list', 'Alquiler prueba'); await clic('#gd-del', 300); await clic('#cd-ok', 450);
    check(await saldo(D1)===g0, 'eliminar el gasto devuelve el saldo');
    await clic('.toast-undo-btn', 450);
    check(await saldo(D1)===g0-30 && await p.evaluate(()=>DB.gastos.length===1), 'Deshacer restaura gasto y saldo');
    seccion('7b. Ajuste manual del saldo con rastro en In/Out');
    const saldoManualAntes=await saldo(D1);
    const balanceFiltradoAntes=await p.evaluate(n=>computeFilteredBalance('Hoy')[n]||0,D1);
    await p.evaluate(n=>editarDivisa(n,()=>route()),D1);
    await escribir('#edv-saldo',String(saldoManualAntes+12.5));
    await clic('#edv-save',450);
    const ajusteManual=await p.evaluate(n=>{
      const a=DB.in_out.filter(x=>x.ajuste_saldo&&x.divisa===n).slice(-1)[0];
      return a?{tipo:a.tipo,cantidad:a.cantidad,nota:a.nota}:null;
    },D1);
    const balanceFiltradoDespues=await p.evaluate(n=>computeFilteredBalance('Hoy')[n]||0,D1);
    check(await saldo(D1)===saldoManualAntes+12.5 && ajusteManual?.tipo==='entrada' && ajusteManual.cantidad===12.5,
      'editar el saldo crea una entrada In/Out por la diferencia exacta');
    check(Math.abs((balanceFiltradoDespues-balanceFiltradoAntes)-12.5)<0.001,
      'el balance filtrado del día incorpora el ajuste manual como movimiento');

    seccion('8. Ventas');
    await ir('#/ventas');
    const v1 = await saldo(D1), v2 = await saldo(D2);
    await clic('#v-nuevo');
    await escribir('#vf-cvendida', '10'); await escribir('#vf-crecibida', '4000');
    await p.evaluate(([a,b])=>{ document.getElementById('vf-dvendida').value=a; document.getElementById('vf-drecibida').value=b; }, [D1, D2]);
    await clic('#vf-save', 450);
    check(await saldo(D1)===v1-10 && await saldo(D2)===v2+4000, 'la venta resta lo vendido y suma lo recibido');

    seccion('9. Panel: recordatorio de deudas viejas');
    await ir('#/panel');
    check(!(await texto('.panel-rows')).includes('Pendientes de más de'), 'sin deudas viejas no hay recordatorio');
    await p.evaluate(()=>{ const d = DB.deudas.find(d=>d.persona==='Ana Uno'); d.creado_en = d.fecha = Date.now() - 9*86400000; save(); route(); });
    await espera();
    check(/Pendientes de más de 7 días\s*1 me deben/.test(await texto('.panel-rows')), 'con una deuda de 9 días aparece "1 me deben"');

    seccion('10. Respaldo cifrado: exportar e importar en otra instalación');
    await ir('#/respaldos');
    await clic('#rp-import');
    check(await visible('#rp-import-merge') && await visible('#rp-import-replace') &&
      await p.locator('#rp-import-replace').isDisabled(),
      'Respaldos ofrece Fusionar y mantiene Reemplazar deshabilitado en navegador sin copia previa nativa');
    const validacionRespaldo=await p.evaluate(()=>{
      const base={divisas:[],clientes:[],trabajadores:[],envios:[],ventas:[],compras:[],gastos:[],in_out:[],deudas:[]};
      let falta=false,duplicado=false,sinId=false,divisaDuplicada=false,tablaInvalida=false,splitDuplicado=false,seqInvalida=false,legacy=false;
      try{validarRespaldoImportable({clientes:[]});}catch(e){falta=true;}
      try{validarRespaldoImportable({...base,clientes:[{id:1,nombre:'A'},{id:1,nombre:'B'}]});}catch(e){duplicado=true;}
      try{validarRespaldoImportable({...base,clientes:[{nombre:'Sin ID'}]});}catch(e){sinId=true;}
      try{validarRespaldoImportable({...base,divisas:[{id:1,nombre:'USD'},{id:2,nombre:'usd'}]});}catch(e){divisaDuplicada=true;}
      try{validarRespaldoImportable({...base,envios:[{id:1,entregas:{}}]});}catch(e){tablaInvalida=true;}
      try{validarRespaldoImportable({...base,envios:[{id:1,entregas:[{id:'split-1'},{id:'split-1'}]}]});}catch(e){splitDuplicado=true;}
      try{validarRespaldoImportable({...base,seq:{clientes:'incorrecto'}});}catch(e){seqInvalida=true;}
      try{legacy=validarRespaldoImportable(base)===true;}catch(e){}
      return {falta,duplicado,sinId,divisaDuplicada,tablaInvalida,splitDuplicado,seqInvalida,legacy};
    });
    check(validacionRespaldo.falta&&validacionRespaldo.duplicado&&validacionRespaldo.sinId&&validacionRespaldo.divisaDuplicada&&validacionRespaldo.tablaInvalida&&validacionRespaldo.splitDuplicado&&validacionRespaldo.seqInvalida&&validacionRespaldo.legacy,
      'la validación rechaza tablas faltantes, IDs ausentes/repetidos, divisas repetidas, splits mal formados y secuencias inválidas, y admite respaldos antiguos sin tablas opcionales');
    await clic('#rp-import-cancel',250);
    await clic('#rp-pwd-poner',250);
    check(await p.locator('#pc-ok').isDisabled(),
      'no se puede guardar una contraseña de respaldo sin confirmar que se guardó en un lugar seguro');
    await p.evaluate(()=>closeModal()); await espera(250);
    const [descarga] = await Promise.all([p.waitForEvent('download'), clic('#rp-export')]);
    const rmb = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'remesas-')), 'prueba.rmb');
    await descarga.saveAs(rmb);
    const bytes = fs.readFileSync(rmb);
    check(bytes.slice(0,4).toString()==='RMBS' && !bytes.toString('latin1').includes('Carlos Prueba'), 'el archivo está cifrado (no se lee el contenido)');
    const otra = await nuevaApp();
    await ayudantes(otra.p).ir('#/respaldos');
    await otra.p.setInputFiles('#rp-file', rmb);
    await otra.p.waitForTimeout(2000);
    const tablasRespaldo=['divisas','paises','monedas','clientes','trabajadores','envios','ventas','compras','gastos','in_out','deudas','destinatarios','mensajeros','compradores','transferencias'];
    const cuenta = (pg)=>pg.evaluate(tablas=>Object.fromEntries(tablas.map(k=>[k,Array.isArray(DB[k])?DB[k].length:0])),tablasRespaldo);
    const cuentaOrigen=await cuenta(p),cuentaDestino=await cuenta(otra.p);
    check(JSON.stringify(cuentaDestino)===JSON.stringify(cuentaOrigen),
      'la otra instalación recibe la misma cantidad de registros en todas las tablas: '+JSON.stringify({origen:cuentaOrigen,destino:cuentaDestino}));
    const saldos = (pg)=>pg.evaluate(()=>Object.fromEntries(DB.divisas.map(d=>[d.nombre,Number(d.saldo||0)])));
    const saldosOrigen=await saldos(p),saldosDestino=await saldos(otra.p);
    check(JSON.stringify(saldosDestino)===JSON.stringify(saldosOrigen),
      'la instalación vacía adopta los saldos exactos del respaldo: '+JSON.stringify({origen:saldosOrigen,destino:saldosDestino}));
    const identidadRespaldo=await otra.p.evaluate(()=>{
      const compradores=DB.compradores.filter(c=>c.nombre==='José Pérez');
      const deudas=DB.deudas.filter(d=>d.persona==='José Pérez'&&d.comprador_id!=null);
      return {compradores:compradores.length,idsComprador:new Set(deudas.map(d=>String(d.comprador_id))).size};
    });
    check(identidadRespaldo.compradores===2&&identidadRespaldo.idsComprador===2,
      'la importación conserva dos compradores homónimos como identidades separadas y sus deudas enlazadas');
    await otra.p.evaluate(()=>closeModal()); await otra.p.waitForTimeout(300);
    await otra.p.setInputFiles('#rp-file', rmb);
    await otra.p.waitForTimeout(2000);
    const cuentaTrasSegundaFusion=await cuenta(otra.p),saldosTrasSegundaFusion=await saldos(otra.p);
    check(JSON.stringify(cuentaTrasSegundaFusion)===JSON.stringify(cuentaOrigen),
      'fusionar el mismo respaldo otra vez no duplica ningún tipo de registro');
    check(JSON.stringify(saldosTrasSegundaFusion)===JSON.stringify(saldosOrigen),
      'repetir la fusión no modifica los saldos que ya fueron importados');
    // La apertura externa se comprueba en una instalación realmente vacía:
    // así Cancelar debe dejarla intacta y Aceptar debe incorporar el respaldo.
    const externa=await nuevaApp();
    const E=ayudantes(externa.p);
    await E.ir('#/respaldos');
    await externa.p.evaluate(([b64,n])=>window.onBackupFileOpened(b64,n),[bytes.toString('base64'),'prueba.rmb']);
    check(await E.visible('#rp-external-cancel') && await E.visible('#rp-external-accept'),
      'abrir un .rmb desde fuera presenta confirmación con Cancelar y Aceptar');
    const antesCancelar=await externa.p.evaluate(()=>JSON.stringify(DB));
    await E.clic('#rp-external-cancel',250);
    check(await externa.p.evaluate(()=>JSON.stringify(DB))===antesCancelar,
      'Cancelar la apertura externa no modifica la base de datos');
    await externa.p.evaluate(([b64,n])=>window.onBackupFileOpened(b64,n),[bytes.toString('base64'),'prueba.rmb']);
    await E.clic('#rp-external-accept',250);
    await externa.p.waitForTimeout(2000);
    await externa.p.evaluate(()=>closeModal()); await externa.p.waitForTimeout(250);
    const cuentaExterna=await cuenta(externa.p),saldosExterna=await saldos(externa.p);
    check(JSON.stringify(cuentaExterna)===JSON.stringify(cuentaOrigen),
      'Aceptar la apertura externa fusiona los registros del respaldo en una instalación vacía');
    check(JSON.stringify(saldosExterna)===JSON.stringify(saldosOrigen),
      'la apertura externa conserva los saldos de las divisas del respaldo');
    await externa.ctx.close();
    const O=ayudantes(otra.p);
    await otra.p.evaluate(async()=>{
      DB.clientes.push({id:nextId('clientes'),nombre:'SOLO LOCAL PRUEBA',pais:'Prueba',telefono:'',notas:'',fecha_registro:Date.now(),activo:1});
      await save();
      localStorage.setItem(PWD_RESPALDO_KEY,'clave-local-de-prueba');
      window.__copiasPreviasReemplazo=[];
      window.__fallarCopiaPrevia=true;
      // Simula la respuesta del puente Android: solo devuelve OK si recibe
      // un archivo RMBS cifrado y un nombre interno válido.
      window.AndroidBridge={
        saveAutoBackup:(nombre,base64)=>{
          const bytes=atob(base64);
          const valido=/^antes-de-reemplazar_[A-Za-z0-9_]+\.rmb$/.test(nombre) && bytes.slice(0,4)==='RMBS' && bytes.length>33;
          const localAntes=DB.clientes.some(c=>c.nombre==='SOLO LOCAL PRUEBA');
          window.__copiasPreviasReemplazo.push({nombre,longitud:bytes.length,marca:bytes.slice(0,4),valido,localAntes});
          return valido&&!window.__fallarCopiaPrevia?'ok':'error:respaldo_invalido';
        }
      };
      route();
    });
    await O.clic('#rp-import',250); await O.clic('#rp-import-replace',250);
    await otra.p.setInputFiles('#rp-file',rmb);
    await otra.p.waitForTimeout(600);
    check(await O.visible('#rp-replace-word') && await O.visible('#rp-replace-confirm') &&
      await otra.p.locator('#rp-replace-confirm').isDisabled(),
      'Reemplazar todo exige escribir la palabra exacta y empieza deshabilitado');
    await O.escribir('#rp-replace-word','reemplazar');
    check(await otra.p.locator('#rp-replace-confirm').isDisabled(),
      'la confirmación distingue mayúsculas y no acepta una palabra aproximada');
    await O.escribir('#rp-replace-word','REEMPLAZAR');
    await O.clic('#rp-replace-confirm',250);
    await otra.p.waitForSelector('#ad-ok',{timeout:10000});
    check(await otra.p.evaluate(()=>DB.clientes.some(c=>c.nombre==='SOLO LOCAL PRUEBA')),
      'si Android no confirma el guardado de la copia previa, los datos actuales permanecen intactos');
    await otra.p.evaluate(()=>{window.__fallarCopiaPrevia=false;closeModal();});
    await otra.p.waitForTimeout(300);
    await O.clic('#rp-import',250); await O.clic('#rp-import-replace',250);
    await otra.p.setInputFiles('#rp-file',rmb);
    await otra.p.waitForTimeout(600);
    await O.escribir('#rp-replace-word','REEMPLAZAR');
    await O.clic('#rp-replace-confirm',250);
    await otra.p.waitForSelector('#ad-ok',{timeout:10000});
    const copiaPrevia=await otra.p.evaluate(()=>window.__copiasPreviasReemplazo[window.__copiasPreviasReemplazo.length-1]||null);
    check(!!copiaPrevia && copiaPrevia.valido && copiaPrevia.localAntes &&
      copiaPrevia.nombre.startsWith('antes-de-reemplazar_'),
      'antes de reemplazar se guarda un RMB cifrado que todavía contiene el registro local que luego será sustituido');
    check(!(await otra.p.evaluate(()=>DB.clientes.some(c=>c.nombre==='SOLO LOCAL PRUEBA'))) &&
      JSON.stringify(await cuenta(otra.p))===JSON.stringify(await cuenta(p)),
      'Reemplazar todo restaura el respaldo y elimina registros locales ausentes del archivo');
    check(await otra.p.evaluate(()=>localStorage.getItem(PWD_RESPALDO_KEY)==='clave-local-de-prueba'),
      'Reemplazar todo conserva la contraseña local del dispositivo, porque no forma parte de la base de negocio');
    await otra.ctx.close();
    fs.rmSync(path.dirname(rmb), {recursive:true, force:true});
    await ctx.close();

    seccion('10b. Fondo de trabajadores: saldo, deudas, grupos y respaldos');
    const fondoApp=await nuevaApp();
    const F=ayudantes(fondoApp.p);
    const fondoBase=await fondoApp.p.evaluate(([divisa,otraDivisa])=>{
      const t={id:nextId('trabajadores'),nombre:'Trabajador Fondo Cero',telefono:'5550001',fecha_registro:Date.now(),activo:1,con_fondo:true,fondo:{},historial_fondo:[]};
      DB.trabajadores.push(t);
      const envio={id:nextId('envios'),tipo:'trabajador',trabajador_id:t.id,fecha_hora:Date.now(),cantidad_enviada:20,moneda:'USD',precio:1,ganancia:0,divisa_ganancia:divisa,descuenta_ahora:0,
        entregas:[{id:'split-saldo-cero',cantidad:20,divisa}]};
      DB.envios.push(envio);
      aplicarFondoAEnvioTrabajador(envio,[{id:'split-saldo-cero',cantidad:20,divisa}]);
      const deuda=DB.deudas.find(d=>d.origen==='envio'&&d.origen_id===envio.id);
      // Simula deudas históricas normales del trabajador: deben seguir individuales
      // aunque posteriormente se habilite su fondo, incluso cuando queda en cero.
      const deudaPreviaA={id:nextId('deudas'),tipo:'pagar_a',persona:t.nombre,monto:3,divisa,fecha:Date.now()-2000,
        creado_en:Date.now()-2000,afecta_balance:1,estado:'pendiente',origen:null,trabajador_id:t.id};
      const deudaPreviaB={id:nextId('deudas'),tipo:'pagar_a',persona:t.nombre,monto:4,divisa,fecha:Date.now()-1000,
        creado_en:Date.now()-1000,afecta_balance:1,estado:'pendiente',origen:null,trabajador_id:t.id};
      DB.deudas.push(deudaPreviaA,deudaPreviaB);
      const gruposCero=obtenerGruposPagarATrabajadores();
      const itemsPagarA=obtenerItemsPagarA();
      const grupoTrabajadorConFondo=gruposCero.some(g=>String(g.trabajador_id)===String(t.id));
      const deudasPreviasIndividuales=[deudaPreviaA,deudaPreviaB].every(d=>
        itemsPagarA.some(item=>String(item.id)===String(d.id)&&!item.esGrupoPagarA));
      const deudaGeneradaIndividual=itemsPagarA.some(item=>String(item.id)===String(deuda.id)&&!item.esGrupoPagarA);
      const saldoAntes=findDivisa(divisa).saldo;
      t.fondo[divisa]=30;
      t.historial_fondo.push({fecha:Number(deuda.creado_en||deuda.fecha)+1000,tipo:'dar_fondo',divisa,importe:30,nota:'Fondo posterior de prueba',id_operacion:null});
      const elegible=deudaPuedeDescontarseDeFondo(deuda,t);
      const descuentaBalanceAntes=deudaEnvioDescuentaBalance(deuda,envio);
      t.fondo[otraDivisa]=5;deuda.divisa=otraDivisa;deuda.fondo_sin_saldo_al_crear=false;deuda.fondo_sin_saldo_divisa=otraDivisa;
      const elegibleDivisaCambiada=deudaPuedeDescontarseDeFondo(deuda,t);
      deuda.divisa=divisa;deuda.fondo_sin_saldo_al_crear=true;deuda.fondo_sin_saldo_divisa=divisa;delete t.fondo[otraDivisa];
      if(elegible)procesarPagoDesdeFondoTrabajador(deuda,t,()=>{});
      return {trabajadorId:t.id,deudaId:deuda.id,monto:deuda.monto,esExceso:deuda.fondo_exceso_trabajador,
        saldoCeroAlCrear:deuda.fondo_sin_saldo_al_crear,grupos:gruposCero.length,grupoTrabajadorConFondo,
        deudasPreviasIndividuales,deudaGeneradaIndividual,elegible,
        descuentaBalance:descuentaBalanceAntes,
        estado:deuda.estado,fondoRestante:t.fondo[divisa],balanceAntes:saldoAntes,balanceDespues:findDivisa(divisa).saldo,
        movimientoPago:t.historial_fondo.some(m=>m.tipo==='pagar_deuda_antigua'&&String(m.id_operacion)===String(deuda.id)),
        elegibleDivisaCambiada};
    },[D1,D2]);
    const defaultsFondo=await fondoApp.p.evaluate(()=>{
      const t={id:nextId('trabajadores'),nombre:'Trabajador Antiguo'};
      asegurarFondoTrabajador(t);
      return {conFondo:t.con_fondo,saldo:Object.keys(t.fondo).length,historial:Array.isArray(t.historial_fondo)};
    });
    check(defaultsFondo.conFondo===false&&defaultsFondo.saldo===0&&defaultsFondo.historial,
      'los trabajadores históricos sin campos nuevos conservan compatibilidad y se interpretan sin fondo');

    check(fondoBase.esExceso&&fondoBase.saldoCeroAlCrear&&fondoBase.grupos===0&&
      !fondoBase.grupoTrabajadorConFondo&&fondoBase.deudasPreviasIndividuales&&fondoBase.deudaGeneradaIndividual&&
      !fondoBase.descuentaBalance,
      'un trabajador con fondo habilitado y saldo cero mantiene individuales sus deudas nuevas e históricas, sin agruparlas ni descontar dos veces el balance');
    check(fondoBase.elegible&&!fondoBase.elegibleDivisaCambiada&&fondoBase.estado==='pagado'&&fondoBase.fondoRestante===10&&
      fondoBase.balanceAntes===fondoBase.balanceDespues&&fondoBase.movimientoPago,
      'una deuda nacida con fondo cero puede pagarse con una asignación posterior sin volver a descontar el balance general');

    const excesoParcial=await fondoApp.p.evaluate((divisa)=>{
      const t={id:nextId('trabajadores'),nombre:'Trabajador Fondo Parcial',telefono:'5550002',activo:1,con_fondo:true,
        fondo:{[divisa]:5},historial_fondo:[{fecha:Date.now()-5000,tipo:'dar_fondo',divisa,importe:5,nota:'Fondo previo',id_operacion:null}]};
      DB.trabajadores.push(t);
      const envio={id:nextId('envios'),tipo:'trabajador',trabajador_id:t.id,fecha_hora:Date.now(),cantidad_enviada:20,moneda:'USD',precio:1,ganancia:0,divisa_ganancia:divisa,descuenta_ahora:0,
        entregas:[{id:'split-fondo-parcial',cantidad:20,divisa}]};
      DB.envios.push(envio);
      aplicarFondoAEnvioTrabajador(envio,[{id:'split-fondo-parcial',cantidad:20,divisa}]);
      const deuda=DB.deudas.find(d=>d.origen==='envio'&&d.origen_id===envio.id);
      t.fondo[divisa]=25;
      t.historial_fondo.push({fecha:Date.now()+1000,tipo:'dar_fondo',divisa,importe:25,nota:'Nueva asignación',id_operacion:null});
      return {monto:deuda.monto,marcadaCero:deuda.fondo_sin_saldo_al_crear,
        elegible:deudaPuedeDescontarseDeFondo(deuda,t),descuentaBalance:deudaEnvioDescuentaBalance(deuda,envio),cubierto:5};
    },D1);
    check(excesoParcial.monto===15&&!excesoParcial.marcadaCero&&!excesoParcial.elegible&&excesoParcial.descuentaBalance,
      'el faltante de un envío parcialmente cubierto no puede pagarse retroactivamente con fondos nuevos');

    const gruposTrabajador=await fondoApp.p.evaluate((divisa)=>{
      const t={id:nextId('trabajadores'),nombre:'Trabajador Sin Fondo',telefono:'5550003',activo:1,con_fondo:false,fondo:{},historial_fondo:[]};
      DB.trabajadores.push(t);
      const a={id:nextId('deudas'),tipo:'pagar_a',persona:t.nombre,monto:7,divisa,fecha:Date.now(),creado_en:Date.now(),afecta_balance:1,estado:'pendiente',origen:null,trabajador_id:t.id};
      const b={id:nextId('deudas'),tipo:'pagar_a',persona:t.nombre,monto:8,divisa,fecha:Date.now()+1,creado_en:Date.now()+1,afecta_balance:1,estado:'pendiente',origen:null,trabajador_id:t.id};
      DB.deudas.push(a,b);
      const g=obtenerGruposPagarATrabajadores().find(x=>x.trabajador_id===t.id);
      const antes=findDivisa(divisa).saldo;
      pagarGrupoPagarATrabajador(t.id,()=>{});
      return {items:g?.items.length||0,total:g?.porDivisa[divisa]||0,estadoA:a.estado,estadoB:b.estado,delta:round2(findDivisa(divisa).saldo-antes)};
    },D1);
    check(gruposTrabajador.items===2&&gruposTrabajador.total===15&&gruposTrabajador.estadoA==='pagado'&&
      gruposTrabajador.estadoB==='pagado'&&gruposTrabajador.delta===-15,
      'las deudas de trabajadores sin fondo se agrupan por trabajador y se liquidan una sola vez');

    const tarifaTrabajador=await fondoApp.p.evaluate((divisa)=>{
      const t=DB.trabajadores.find(x=>x.nombre==='Trabajador Sin Fondo');
      const m={id:nextId('mensajeros'),nombre:'Mensajero Prueba',tarifa:4,divisa_descuento:divisa};
      DB.mensajeros.push(m);
      const d={id:nextId('deudas'),tipo:'pagar_a',persona:t.nombre,monto:5,divisa,estado:'pendiente',trabajador_id:t.id,
        mensajero_notificado_id:m.id,mensajero_notificado_fecha:Date.now(),origen:null};
      return tarifaMensajeroAplicable(d,null).estado;
    },D1);
    check(tarifaTrabajador==='no_aplica',
      'una deuda vinculada a un trabajador no genera tarifa de mensajero aunque exista una notificación');

    await fondoApp.p.evaluate(([divisa,id])=>{
      const t=DB.trabajadores.find(x=>x.id===id);
      renderEnvioTrabajadorForm(document.getElementById('app-content'),t.id);
    },[D1,fondoBase.trabajadorId]);
    check(!(await F.visible('#ef-descuenta'))&&
      await fondoApp.p.evaluate(()=>envioFormHtml({titulo:'Prueba cliente',entityLabel:'Cliente',entityName:'',showEntityPicker:false}).includes('id="ef-descuenta"')),
      'el descuento inmediato se oculta en envíos de trabajadores y se conserva para envíos de clientes');

    const edicionTrabajador=await fondoApp.p.evaluate((divisa)=>{
      const t={id:nextId('trabajadores'),nombre:'Trabajador Edicion',telefono:'5550004',activo:1,con_fondo:false,fondo:{},historial_fondo:[]};
      const tNuevo={id:nextId('trabajadores'),nombre:'Trabajador Edicion Nuevo',telefono:'5550005',activo:1,con_fondo:false,fondo:{},historial_fondo:[]};
      DB.trabajadores.push(t,tNuevo);
      const e={id:nextId('envios'),tipo:'trabajador',trabajador_id:t.id,fecha_hora:Date.now(),cantidad_enviada:10,moneda:'USD',
        precio:1,ganancia:0,divisa_ganancia:divisa,forma_ganancia:'Efectivo',cotizado_a:null,nota:'',
        cantidad_entrega_global:5,divisa_entrega_global:divisa,cantidad_pagada:5,divisa_entrega:divisa,
        descuenta_ahora:0,entregas:[{id:'split-edicion-1',cantidad:5,divisa}],ganancias_adicionales:[]};
      DB.envios.push(e);
      openEnvioEditModal(e.id,()=>{});
      const campoOculto=!document.getElementById('ee-descuenta');
      closeModal();
      const nuevo={entity:tNuevo,entityTipo:'trabajador',cantidad_enviada:10,moneda:'USD',precio:1,cotizado_a:null,
        ganancia:0,divisa_ganancia:divisa,forma_ganancia:'Efectivo',fecha_hora:e.fecha_hora,nota:'',
        cantidad_entrega_global:9,divisa_entrega_global:divisa,
        entregas:[{id:'split-edicion-1',cantidad:5,divisa},{id:'split-edicion-2',cantidad:4,divisa}],
        ganancias_adicionales:[],descuenta_ahora:0};
      guardarEdicionEnvio(e,nuevo);
      const deudas=DB.deudas.filter(d=>d.origen==='envio'&&d.origen_id===e.id);
      const grupo=obtenerGruposPagarATrabajadores().find(g=>g.trabajador_id===tNuevo.id);
      return {campoOculto,descuento:e.descuenta_ahora,deudas:deudas.length,vinculadas:deudas.every(d=>d.trabajador_id===tNuevo.id),trabajadorActualizado:e.trabajador_id===tNuevo.id,grupo:grupo?.items.length||0};
    },D1);
    check(edicionTrabajador.campoOculto&&edicionTrabajador.descuento===0&&edicionTrabajador.deudas===2&&
      edicionTrabajador.vinculadas&&edicionTrabajador.trabajadorActualizado&&edicionTrabajador.grupo===2,
      'editar envíos de trabajadores no permite descuento inmediato y vincula nuevos splits al trabajador y su grupo');

    const cambioTrabajadorDeuda=await fondoApp.p.evaluate((divisa)=>{
      const anterior={id:nextId('trabajadores'),nombre:'Trabajador Deuda Anterior',activo:1,con_fondo:true,fondo:{},historial_fondo:[]};
      const nuevo={id:nextId('trabajadores'),nombre:'Trabajador Deuda Nuevo',activo:1,con_fondo:true,fondo:{[divisa]:10},historial_fondo:[]};
      DB.trabajadores.push(anterior,nuevo);
      const e={id:nextId('envios'),tipo:'trabajador',trabajador_id:anterior.id,fecha_hora:Date.now(),cantidad_enviada:5,moneda:'USD',
        precio:1,ganancia:0,divisa_ganancia:divisa,forma_ganancia:'Efectivo',cotizado_a:null,nota:'',
        cantidad_entrega_global:5,divisa_entrega_global:divisa,cantidad_pagada:5,divisa_entrega:divisa,
        descuenta_ahora:0,entregas:[{id:'split-cambio-trabajador',cantidad:5,divisa}],ganancias_adicionales:[]};
      const d={id:nextId('deudas'),tipo:'pagar_a',persona:anterior.nombre,monto:5,divisa,fecha:e.fecha_hora,creado_en:Date.now(),
        estado:'pendiente',afecta_balance:1,origen:'envio',origen_id:e.id,origen_detalle_id:'split-cambio-trabajador',
        trabajador_id:anterior.id,fondo_exceso_trabajador:true,fondo_sin_saldo_al_crear:true,
        fondo_sin_saldo_divisa:divisa,fondo_cubierto_al_crear:0,fondo_sin_saldo_trabajador_id:anterior.id};
      DB.envios.push(e);DB.deudas.push(d);
      const nuevoEnvio={entity:nuevo,entityTipo:'trabajador',cantidad_enviada:5,moneda:'USD',precio:1,cotizado_a:null,
        ganancia:0,divisa_ganancia:divisa,forma_ganancia:'Efectivo',fecha_hora:e.fecha_hora,nota:'',
        cantidad_entrega_global:5,divisa_entrega_global:divisa,
        entregas:[{id:'split-cambio-trabajador',cantidad:5,divisa}],ganancias_adicionales:[],descuenta_ahora:0};
      guardarEdicionEnvio(e,nuevoEnvio);
      return {trabajadorActual:d.trabajador_id===nuevo.id,marcaRevocada:d.fondo_sin_saldo_al_crear===false,
        referenciaActualizada:d.fondo_sin_saldo_trabajador_id===nuevo.id,
        elegible:deudaPuedeDescontarseDeFondo(d,nuevo)};
    },D1);
    check(cambioTrabajadorDeuda.trabajadorActual&&cambioTrabajadorDeuda.marcaRevocada&&
      cambioTrabajadorDeuda.referenciaActualizada&&!cambioTrabajadorDeuda.elegible,
      'cambiar el trabajador de un envío remapea la deuda y revoca la elegibilidad del fondo anterior');

    const fondoEnEdicion=await fondoApp.p.evaluate((divisa)=>{
      const t={id:nextId('trabajadores'),nombre:'Trabajador Edicion Fondo',telefono:'5550006',activo:1,con_fondo:true,
        fondo:{[divisa]:6},historial_fondo:[{fecha:Date.now()-5000,tipo:'dar_fondo',divisa,importe:6,nota:'Fondo inicial',id_operacion:null}]};
      DB.trabajadores.push(t);
      const e={id:nextId('envios'),tipo:'trabajador',trabajador_id:t.id,fecha_hora:Date.now(),cantidad_enviada:6,moneda:'USD',
        precio:1,ganancia:0,divisa_ganancia:divisa,forma_ganancia:'Efectivo',cotizado_a:null,nota:'',
        cantidad_entrega_global:6,divisa_entrega_global:divisa,cantidad_pagada:0,divisa_entrega:divisa,
        descuenta_ahora:0,entregas:[],ganancias_adicionales:[]};
      DB.envios.push(e);
      const nuevo={entity:t,entityTipo:'trabajador',cantidad_enviada:6,moneda:'USD',precio:1,cotizado_a:null,
        ganancia:0,divisa_ganancia:divisa,forma_ganancia:'Efectivo',fecha_hora:e.fecha_hora,nota:'',
        cantidad_entrega_global:6,divisa_entrega_global:divisa,
        entregas:[{id:'split-edicion-fondo',cantidad:6,divisa}],ganancias_adicionales:[],descuenta_ahora:0};
      guardarEdicionEnvio(e,nuevo);
      return {saldo:t.fondo[divisa],consumo:t.historial_fondo.some(m=>m.tipo==='descontar_envio'&&String(m.id_operacion)===String(e.id)),
        deudas:DB.deudas.filter(d=>d.origen==='envio'&&d.origen_id===e.id).length};
    },D1);
    check(fondoEnEdicion.saldo===0&&fondoEnEdicion.consumo&&fondoEnEdicion.deudas===0,
      'al añadir un split nuevo durante la edición, el fondo disponible se aplica una sola vez');

    const bloqueoAmbigua=await fondoApp.p.evaluate((divisa)=>{
      const t={id:nextId('trabajadores'),nombre:'Trabajador Split Ambiguo',activo:1,con_fondo:true,
        fondo:{[divisa]:10},historial_fondo:[]};
      DB.trabajadores.push(t);
      const e={id:nextId('envios'),tipo:'trabajador',trabajador_id:t.id,fecha_hora:Date.now(),divisa_ganancia:divisa,
        entregas:[{id:'ambigua-1',cantidad:5,divisa},{id:'ambigua-2',cantidad:5,divisa}]};
      DB.envios.push(e);
      const d={id:nextId('deudas'),tipo:'pagar_a',persona:t.nombre,monto:5,divisa,fecha:Date.now(),creado_en:Date.now(),
        estado:'pendiente',origen:'envio',origen_id:e.id,trabajador_id:t.id,fondo_exceso_trabajador:true,fondo_sin_saldo_al_crear:true};
      DB.deudas.push(d);
      const ambigua=deudaEnvioEntregaAmbigua(d,e);
      procesarPagoDesdeFondoTrabajador(d,t,()=>{});
      return {ambigua,estado:d.estado,fondo:t.fondo[divisa]};
    },D1);
    check(bloqueoAmbigua.ambigua&&bloqueoAmbigua.estado==='pendiente'&&bloqueoAmbigua.fondo===10,
      'una deuda con split ambiguo no puede pagarse desde el fondo ni consumir saldo');
    await F.clic('#ad-ok',200);

    const inOutProtegido=await fondoApp.p.evaluate(([divisa,workerId])=>{
      const io={id:nextId('in_out'),tipo:'salida',cantidad:1,divisa,fecha_hora:Date.now(),nota:'Fondo protegido',
        es_movimiento_fondo_trabajador:true,fondo_trabajador_id:workerId};
      DB.in_out.push(io);openInOutDetalle(io.id,()=>{});
      return {cerrar:!!document.getElementById('iod-close'),editar:!!document.getElementById('iod-edit'),
        eliminar:!!document.getElementById('iod-del'),duplicar:!!document.getElementById('iod-duplicar')};
    },[D1,fondoBase.trabajadorId]);
    check(inOutProtegido.cerrar&&!inOutProtegido.editar&&!inOutProtegido.eliminar&&!inOutProtegido.duplicar,
      'el movimiento In/Out de fondo está protegido y su detalle conserva un botón para cerrar');
    await F.clic('#iod-close',200);

    await fondoApp.p.evaluate(([divisa,id])=>{
      const t=DB.trabajadores.find(x=>x.id===id);t.fondo[divisa]=10;
      openEliminarDivisaModal(()=>{});
    },[D2,fondoBase.trabajadorId]);
    await F.clic('#ed-list .list-item[data-nombre="'+D2+'"]',250);
    check((await F.texto('#modal-root')).includes('fondos')&&(await F.texto('#modal-root')).includes('asignados'),
      'no permite eliminar una divisa con saldo asignado al fondo de un trabajador');
    await F.clic('#ad-ok',200);

    const respaldoFondo=await fondoApp.p.evaluate(divisa=>{
      const base={divisas:[{id:1,nombre:divisa}],clientes:[],trabajadores:[],envios:[],ventas:[],compras:[],gastos:[],in_out:[],deudas:[]};
      let divisaInvalida=false,historialInvalido=false,fondoInconsistente=false,trabajadorMarcaInvalido=false,marcaValida=false,conflictoFusion=false,estadoIgual=false;
      try{validarRespaldoImportable({...base,trabajadores:[{id:1,nombre:'A',con_fondo:true,fondo:{OTRA:3}}]});}catch(e){divisaInvalida=true;}
      try{validarRespaldoImportable({...base,trabajadores:[{id:1,nombre:'A',historial_fondo:[{tipo:'desconocido',divisa,fecha:Date.now(),importe:1}]}]});}catch(e){historialInvalido=true;}
      try{validarRespaldoImportable({...base,trabajadores:[{id:1,nombre:'A',con_fondo:false,fondo:{[divisa]:2}}]});}catch(e){fondoInconsistente=true;}
      const trabajadorRespaldo={id:2,nombre:'Trabajador',con_fondo:true,fondo:{},historial_fondo:[]};
      const deudaMarcada={id:1,tipo:'pagar_a',trabajador_id:2,divisa,monto:5,estado:'pendiente',
        fondo_exceso_trabajador:true,fondo_sin_saldo_al_crear:true,fondo_sin_saldo_divisa:divisa,
        fondo_cubierto_al_crear:0,fondo_sin_saldo_trabajador_id:2};
      try{validarRespaldoImportable({...base,trabajadores:[trabajadorRespaldo],deudas:[{...deudaMarcada,fondo_sin_saldo_trabajador_id:3}]});}catch(e){trabajadorMarcaInvalido=true;}
      try{validarRespaldoImportable({...base,trabajadores:[trabajadorRespaldo],deudas:[deudaMarcada]});marcaValida=true;}catch(e){}
      // La regresión de fusión usa una ficha local creada aquí mismo; no depende
      // de que otra prueba haya conservado un trabajador ni de sus IDs.
      const trabajadorLocal={id:nextId('trabajadores'),nombre:'Trabajador Respaldo Local',telefono:'5550099',
        fecha_registro:Date.now(),activo:1,con_fondo:true,fondo:{[divisa]:12},
        historial_fondo:[{fecha:Date.now()-1000,tipo:'dar_fondo',divisa,importe:12,nota:'Fondo local de prueba',id_operacion:null}]};
      DB.trabajadores.push(trabajadorLocal);
      const local=DB.trabajadores.find(t=>String(t.id)===String(trabajadorLocal.id));
      if(!local)throw new Error('No se pudo preparar el trabajador local para la prueba de fusión.');
      const copia=JSON.parse(JSON.stringify(local));
      const copiaDivergente={...copia,fondo:{...copia.fondo,[divisa]:99}};
      try{validarFusionFondosTrabajadores({trabajadores:[copiaDivergente]});}catch(e){conflictoFusion=true;}
      try{validarFusionFondosTrabajadores({trabajadores:[copia]});estadoIgual=true;}catch(e){}
      return {divisaInvalida,historialInvalido,fondoInconsistente,trabajadorMarcaInvalido,marcaValida,conflictoFusion,estadoIgual,
        trabajadorLocalEncontrado:!!local};
    },D1);
    check(respaldoFondo.divisaInvalida&&respaldoFondo.historialInvalido&&respaldoFondo.fondoInconsistente&&respaldoFondo.trabajadorMarcaInvalido&&respaldoFondo.marcaValida&&respaldoFondo.conflictoFusion&&respaldoFondo.estadoIgual&&respaldoFondo.trabajadorLocalEncontrado,
      'los respaldos rechazan divisas e historiales inválidos y bloquean fusiones con fondos divergentes, pero aceptan snapshots iguales');
    await fondoApp.ctx.close();


    seccion('10c. Orden cronológico estable en listas y agrupaciones');
    const ordenAppTest = await nuevaApp();
    const ordenControllerTest = ayudantes(ordenAppTest.p);
    const ordenDatosTest = await ordenAppTest.p.evaluate(()=>{
      const base=Date.now()+3600000, divisa=DB.divisas[0].nombre;
      const registros=()=>[
        {id:1001,fecha_hora:base,divisa,cantidad:1,nota:'Igual A',tipo:'entrada'},
        {id:1002,fecha_hora:base,divisa,cantidad:1,nota:'Igual B',tipo:'entrada'},
        {id:1003,fecha_hora:base,divisa,cantidad:1,nota:'Igual C',tipo:'entrada'},
        {id:1004,fecha_hora:base+1000,divisa,cantidad:1,nota:'Segundo posterior',tipo:'entrada'},
        {id:1099,fecha_hora:null,divisa,cantidad:1,nota:'Sin fecha',tipo:'entrada'}
      ];
      DB.in_out=registros();
      DB.gastos=registros().map(r=>({id:r.id,fecha_hora:r.fecha_hora,divisa:r.divisa,cantidad:r.cantidad,concepto:'Gasto '+r.id}));
      DB.ventas=registros().map(r=>({id:r.id,fecha_hora:r.fecha_hora,cantidad_vendida:1,divisa_vendida:divisa,cantidad_recibida:1,divisa_recibida:divisa,registra_deuda:false,comprador_id:null}));
      DB.compras=registros().map(r=>({id:r.id,fecha_hora:r.fecha_hora,cantidad_comprada:1,divisa_comprada:divisa,cantidad_pagada:1,divisa_pagada:divisa,registra_deuda:false}));
      DB.transferencias=registros().map(r=>({id:r.id,fecha_hora:r.fecha_hora,divisa_origen:divisa,cantidad_origen:1,divisa_destino:DB.divisas[1].nombre,cantidad_destino:1,nota:'Transferencia '+r.id}));
      DB.envios=registros().map(r=>({id:r.id,fecha_hora:r.fecha_hora,cantidad_enviada:1,moneda:divisa,precio:1,ganancia:1,divisa_ganancia:divisa,cliente_id:null,forma_ganancia:'Efectivo'}));
      DB.deudas=[];
      save();
      return {base,divisa};
    });
    await ordenControllerTest.ir('#/in-out');
    const idsInOutTest = await ordenAppTest.p.locator('#io-list .list-item').evaluateAll(es=>es.map(e=>Number(e.dataset.id)));
    check(idsInOutTest.slice(0,4).join(',')==='1004,1003,1002,1001' && idsInOutTest[idsInOutTest.length-1]===1099,
      'In/Out ordena por segundos y después ID descendente; los registros sin fecha quedan al final');
    await ordenControllerTest.ir('#/gastos');
    const idsGastosTest = await ordenAppTest.p.locator('#g-list .list-item').evaluateAll(es=>es.map(e=>Number(e.dataset.id)));
    check(idsGastosTest.slice(0,4).join(',')==='1004,1003,1002,1001' && idsGastosTest[idsGastosTest.length-1]===1099,
      'Gastos usa el mismo orden estable');
    await ordenControllerTest.ir('#/operaciones');
    const idsComprasTest = await ordenAppTest.p.locator('#c-list .list-item').evaluateAll(es=>es.map(e=>Number(e.dataset.id)));
    await ordenControllerTest.clic('#operaciones-tabs .tab[data-tab="ventas"]',250);
    const idsVentasTest = await ordenAppTest.p.locator('#v-list .list-item').evaluateAll(es=>es.map(e=>Number(e.dataset.id)));
    check(idsComprasTest.slice(0,4).join(',')==='1004,1003,1002,1001' && idsComprasTest[idsComprasTest.length-1]===1099 &&
      idsVentasTest.slice(0,4).join(',')==='1004,1003,1002,1001' && idsVentasTest[idsVentasTest.length-1]===1099,
      'Compras y Ventas usan el mismo orden estable');
    await ordenControllerTest.ir('#/transferencias');
    const idsTransferenciasTest = await ordenAppTest.p.locator('#ti-list .list-item').evaluateAll(es=>es.map(e=>Number(e.dataset.id)));
    check(idsTransferenciasTest.slice(0,4).join(',')==='1004,1003,1002,1001' && idsTransferenciasTest[idsTransferenciasTest.length-1]===1099,
      'Transferencias usa el comparador común y conserva los registros sin fecha al final');

    const resultadoOrdenTest = await ordenAppTest.p.evaluate(({base,divisa})=>{
      const idsHistorial=applyHistorialFilters(DB.envios).map(x=>x.id);
      const originales=[{id:1,fecha_hora:base},{id:2,fecha_hora:base-1000}];
      const antes=originales.slice().sort(ordenFechaDesc).map(x=>x.id);
      originales[1].fecha_hora=base+2000;
      const despues=originales.slice().sort(ordenFechaDesc).map(x=>x.id);
      const doce=Array.from({length:12},(_,i)=>({id:i+1,fecha_hora:base})).sort(ordenFechaDesc);
      const pag1=paginarArray(doce,{actual:1}),pag2=paginarArray(doce,{actual:2});
      DB.compradores=[{id:77,nombre:'Comprador prueba',nombre_completo:'Comprador prueba',activo:true}];
      DB.deudas=[
        {id:201,tipo:'me_deben',estado:'pendiente',persona:'Comprador prueba',monto:1,divisa,fecha:base,creado_en:base+9000,comprador_id:77,comprador_nombre:'Comprador prueba'},
        {id:202,tipo:'me_deben',estado:'pendiente',persona:'Comprador prueba',monto:1,divisa,fecha:base,creado_en:base+8000,comprador_id:77,comprador_nombre:'Comprador prueba'},
        {id:203,tipo:'me_deben',estado:'pendiente',persona:'Comprador prueba',monto:1,divisa,fecha:base+1000,creado_en:base+7000,comprador_id:77,comprador_nombre:'Comprador prueba'},
        {id:101,tipo:'pagar_a',estado:'pendiente',persona:'Proveedor A',monto:1,divisa,fecha:base+4000,creado_en:base+8000},
        {id:102,tipo:'pagar_a',estado:'pendiente',persona:'Proveedor B',monto:1,divisa,fecha:base+5000,creado_en:base+1000},
        {id:103,tipo:'pagar_a',estado:'pendiente',persona:'Proveedor C',monto:1,divisa,fecha:base+5000,creado_en:base+500}
      ];
      const grupo=obtenerGruposMeDebenEstado('pendiente')[0];
      const grupoIds=grupo.items.map(x=>x.id);
      const pagarAntes=obtenerItemsPagarA().map(x=>x.id);
      DB.deudas.find(x=>x.id===101).fecha=base+6000;
      const pagarDespues=obtenerItemsPagarA().map(x=>x.id);
      DB.deudas=[
        {id:301,tipo:'me_deben',estado:'cobrado',persona:'Comprador prueba',monto:1,divisa,fecha:base,fecha_cierre:base+10000,comprador_id:77,comprador_nombre:'Comprador prueba'},
        {id:302,tipo:'me_deben',estado:'cobrado',persona:'Comprador prueba',monto:1,divisa,fecha:base,fecha_cierre:base+10000,comprador_id:77,comprador_nombre:'Comprador prueba'},
        {id:303,tipo:'me_deben',estado:'cobrado',persona:'Comprador prueba',monto:1,divisa,fecha:base,fecha_cierre:base+12000,comprador_id:77,comprador_nombre:'Comprador prueba'}
      ];
      const grupoCerrado=obtenerGruposMeDebenEstado('cobrado')[0];
      DB.deudas=[];DB.envios=[];DB.ventas=[];DB.compras=[];DB.transferencias=[];
      DB.in_out=[
        {id:9001,fecha_hora:base,tipo:'entrada',cantidad:1,divisa,nota:'InOut same id'},
        {id:9002,fecha_hora:base,tipo:'entrada',cantidad:2,divisa,nota:'InOut greater id'}
      ];
      DB.gastos=[{id:9001,fecha_hora:base,concepto:'Gasto same id',cantidad:1,divisa}];
      const balance1=movimientosDeDivisa(divisa).map(x=>x.origen+':'+x.origenId+':'+x.concepto);
      DB.in_out.reverse();DB.gastos.reverse();
      const balance2=movimientosDeDivisa(divisa).map(x=>x.origen+':'+x.origenId+':'+x.concepto);
      const fechasInvalidas=[{id:999,fecha_hora:null},{id:1,fecha_hora:base}].sort(ordenFechaDesc).map(x=>x.id);
      return {idsHistorial,antes,despues,pag1:pag1.items.map(x=>x.id),pag2:pag2.items.map(x=>x.id),
        grupoIds,pagarAntes,pagarDespues,grupoCerradoIds:grupoCerrado.items.map(x=>x.id),
        fechasInvalidas,balance1,balance2};
    },ordenDatosTest);
    check(resultadoOrdenTest.idsHistorial.slice(0,4).join(',')==='1004,1003,1002,1001' && resultadoOrdenTest.idsHistorial[resultadoOrdenTest.idsHistorial.length-1]===1099,
      'Historial de envíos aplica fecha/hora descendente, ID descendente y fechas ausentes al final');
    check(resultadoOrdenTest.antes.join(',')==='1,2' && resultadoOrdenTest.despues.join(',')==='2,1',
      'al editar la fecha de un movimiento, el orden lo reubica');
    check(resultadoOrdenTest.pag1.join(',')==='12,11,10,9,8,7,6,5,4,3' && resultadoOrdenTest.pag2.join(',')==='2,1',
      'la paginación divide una lista ya ordenada y mantiene los empates entre páginas');
    check(resultadoOrdenTest.fechasInvalidas.join(',')==='1,999',
      'una fecha ausente queda al final aunque tenga un ID mayor');
    check(resultadoOrdenTest.grupoIds.join(',')==='203,202,201' &&
      resultadoOrdenTest.pagarAntes.join(',')==='103,102,101' &&
      resultadoOrdenTest.pagarDespues.join(',')==='101,103,102' &&
      resultadoOrdenTest.grupoCerradoIds.join(',')==='303,302,301',
      'Pagar a, Me deben y los ítems dentro de grupos se ordenan por fecha e ID; la edición de fecha mueve la deuda');
    check(resultadoOrdenTest.balance1.join('|')===resultadoOrdenTest.balance2.join('|') &&
      resultadoOrdenTest.balance1[0].startsWith('in_out:9002:'),
      'Historial por divisa desempata IDs entre orígenes y conserva el orden al cambiar el orden interno de las tablas');
    await ordenAppTest.ctx.close();

    seccion('10d. Balance general: copiar valor y áreas de toque');
    const balanceCopyApp = await nuevaApp();
    const BCP = ayudantes(balanceCopyApp.p);
    await balanceCopyApp.p.evaluate(()=>{
      DB.divisas=[
        {id:901,nombre:'USD_TEST',nombre_visible:'USD',saldo:1000.5,orden:0},
        {id:902,nombre:'CUP_TEST',nombre_visible:'CUP efectivo',saldo:300,orden:1},
        {id:903,nombre:'USD_NEG_TEST',nombre_visible:'USD',saldo:-50,orden:2},
        {id:904,nombre:'ZELLE_TEST',nombre_visible:'Zelle',saldo:0,orden:3}
      ];
      save();
      window.__copiedBalance=[];
      Object.defineProperty(navigator,'clipboard',{
        configurable:true,
        value:{writeText:async texto=>{window.__copiedBalance.push(texto);}}
      });
    });
    await BCP.ir('#/balance');
    const copyButtons=balanceCopyApp.p.locator('#b-general .bal-copy-btn');
    check(await copyButtons.count()===4 && await copyButtons.evaluateAll(es=>es.every(e=>e.getClientRects().length>0)),
      'todas las tarjetas de Balance general muestran el botón de copiar permanentemente');
    const labels=await copyButtons.evaluateAll(es=>es.map(e=>({label:e.getAttribute('aria-label'),title:e.getAttribute('title')})));
    check(labels.map(x=>x.label).join('|')==='Copiar valor de USD|Copiar valor de CUP efectivo|Copiar valor de USD|Copiar valor de Zelle' &&
      labels.every(x=>x.title==='Copiar valor'),
      'cada botón incluye aria-label con el nombre visible de divisa y tooltip Copiar valor');

    await copyButtons.nth(0).click();
    await balanceCopyApp.p.waitForFunction(()=>window.__copiedBalance.length===1);
    check(await balanceCopyApp.p.evaluate(()=>window.__copiedBalance[0])==='1,000.50 USD' &&
      (await copyButtons.nth(0).textContent()).includes('✓'),
      'copia el saldo actual con el formato mostrado y cambia el icono a check');
    await balanceCopyApp.p.waitForTimeout(1100);
    await copyButtons.nth(0).click();
    await balanceCopyApp.p.waitForFunction(()=>window.__copiedBalance.length===2);
    await balanceCopyApp.p.waitForTimeout(1100);
    check((await copyButtons.nth(0).textContent()).includes('✓'),
      'una segunda pulsación copia otra vez y reinicia el contador de dos segundos');
    await balanceCopyApp.p.waitForTimeout(1050);
    check(!(await copyButtons.nth(0).textContent()).includes('✓'),
      'el icono vuelve a copiar al cumplirse dos segundos desde la última pulsación');

    for(let i=1;i<4;i++) await copyButtons.nth(i).click();
    await balanceCopyApp.p.waitForFunction(()=>window.__copiedBalance.length===5);
    const copiados=await balanceCopyApp.p.evaluate(()=>window.__copiedBalance);
    check(copiados[2]==='300 CUP efectivo' && copiados[3]==='-50 USD' && copiados[4]==='0 Zelle',
      'copia correctamente divisa con etiqueta compuesta, saldo negativo y saldo cero');
    check(!(await BCP.visible('#toast.show')), 'copiar no muestra toast ni mensaje flotante');
    const saldosTrasCopiar=await balanceCopyApp.p.evaluate(()=>DB.divisas.map(d=>d.saldo).join(','));
    check(saldosTrasCopiar==='1000.5,300,-50,0', 'copiar no modifica los saldos guardados');

    const hueco=await balanceCopyApp.p.evaluate(()=>{
      const card=document.querySelector('#b-general .bal-card');
      const edit=card.querySelector('.bal-edit').getBoundingClientRect();
      const copy=card.querySelector('.bal-copy-btn').getBoundingClientRect();
      const x=edit.right+(copy.left-edit.right)/2;
      const y=(edit.top+edit.bottom)/2;
      const objetivo=document.elementFromPoint(x,y);
      return {x,y,ancho:copy.left-edit.right,objetivoEsBoton:!!objetivo&&!!objetivo.closest('.bal-edit,.bal-copy-btn')};
    });
    check(hueco.ancho>2 && !hueco.objetivoEsBoton,
      'queda un espacio independiente entre Editar divisa y Copiar valor');
    if(hueco.ancho>2){
      await balanceCopyApp.p.mouse.click(hueco.x,hueco.y);
      await BCP.espera(200);
    }
    check(!(await BCP.visible('#modal-root .modal-sheet')),
      'pulsar el espacio vacío entre botones no abre el editor');
    await balanceCopyApp.p.locator('#b-general .bal-edit').first().click();
    check((await BCP.texto('#modal-root .modal-title')).includes('Editar divisa') &&
      await balanceCopyApp.p.locator('#modal-root .bal-copy-btn').count()===0,
      'Editar divisa abre su editor y el botón de copiar no aparece dentro de esa vista');
    await balanceCopyApp.p.evaluate(()=>closeModal());
    await balanceCopyApp.ctx.close();

    seccion('10e. Negocio con, compras y botones de registrar envío');
    const negocioApp = await nuevaApp();
    const N = ayudantes(negocioApp.p);
    const fichas = await negocioApp.p.evaluate(()=>{
      const negocio={id:nextId('compradores'),nombre:'Negocio Original',nombre_completo:'Negocio Original Completo',
        carnet:'CI-12345',telefono:'+53 50000002',direccion:'Calle Histórica 10',nota:'Nota histórica',fecha_registro:Date.now(),activo:1};
      const cliente={id:nextId('clientes'),nombre:'Cliente Ficha',pais:'Estados Unidos',telefono:'5550001',notas:'',fecha_registro:Date.now(),activo:1};
      const trabajador={id:nextId('trabajadores'),nombre:'Trabajador Ficha',telefono:'5550002',
        fecha_registro:Date.now(),activo:1,con_fondo:false,fondo:{},historial_fondo:[]};
      DB.compradores.push(negocio);DB.clientes.push(cliente);DB.trabajadores.push(trabajador);save();
      return {negocioId:negocio.id,clienteId:cliente.id,trabajadorId:trabajador.id};
    });
    await N.ir('#/entregas/compradores');
    check((await N.texto('#ent-tabs')).includes('Negocio con') &&
      await negocioApp.p.locator('#fab-add-entrega').getAttribute('aria-label')==='Agregar negociante' &&
      (await N.texto('#ent-list')).includes('Negocio Original Completo'),
      'Entregas presenta la pestaña Negocio con y la acción Agregar negociante sin cambiar la tabla interna');
    await N.clic('#ent-list .list-item',300);
    check((await N.texto('.modal-title')).includes('Negociante') &&
      (await N.texto('.modal-backdrop .card')).includes('Negocio con'),
      'la ficha usa Negociante como título y Negocio con como etiqueta visible');
    await negocioApp.p.evaluate(()=>closeModal()); await N.espera(200);
    await negocioApp.p.evaluate(()=>openCompradorFormModal(null,()=>{})); await N.espera(200);
    check((await N.texto('.modal-title'))==='Agregar negociante','el formulario nuevo muestra Agregar negociante');
    await negocioApp.p.evaluate(()=>closeModal()); await N.espera(200);
    await negocioApp.p.evaluate(id=>openCompradorFormModal(id,()=>{}),fichas.negocioId); await N.espera(200);
    check((await N.texto('.modal-title'))==='Editar negociante','el formulario de edición muestra Editar negociante');
    await negocioApp.p.evaluate(()=>closeModal()); await N.espera(200);
    await negocioApp.p.evaluate(()=>openSelectorComprador(()=>{})); await N.espera(200);
    check((await N.texto('.modal-title'))==='Seleccionar Negocio con' &&
      await negocioApp.p.locator('#sel-comprador-search').getAttribute('placeholder')==='Buscar Negocio con por nombre...' &&
      (await N.texto('#sel-comprador-nuevo')).includes('Agregar negociante'),
      'el selector compartido usa Negocio con y Agregar negociante');
    await negocioApp.p.evaluate(()=>closeModal()); await N.espera(200);
    await negocioApp.p.evaluate(()=>openVentaForm(()=>{})); await N.espera(200);
    check((await N.texto('.modal-sheet')).includes('Negocio con (opcional)'),'Ventas conserva la etiqueta Negocio con');
    await negocioApp.p.evaluate(()=>closeModal()); await N.espera(200);
    await negocioApp.p.evaluate(()=>openDeudaForm('me_deben',()=>{})); await N.espera(200);
    check((await N.texto('.modal-sheet')).includes('Negocio con (opcional)'),'Me deben usa la etiqueta Negocio con');
    await negocioApp.p.evaluate(()=>closeModal()); await N.espera(200);
    const [NC1,NC2]=await negocioApp.p.evaluate(()=>DB.divisas.slice(0,2).map(d=>d.nombre));
    await negocioApp.p.evaluate(()=>openCompraForm(()=>{})); await N.espera(200);
    check((await N.texto('.modal-sheet')).includes('Negocio con (opcional)') &&
      await negocioApp.p.locator('#cf-comprador-picker').count()===1,'Compra incorpora el campo opcional Negocio con');
    await N.clic('#cf-comprador-picker',200);
    await N.clic(`#sel-comprador-list [data-pick="${fichas.negocioId}"]`,200);
    await N.escribir('#cf-ccomprada','12'); await N.escribir('#cf-dcomprada',NC1);
    await N.escribir('#cf-cpagada','20'); await N.escribir('#cf-dpagada',NC2);
    await N.clic('#cf-save',400);
    const compraPrueba=await negocioApp.p.evaluate(()=>({compra:DB.compras[0],deudas:DB.deudas.length}));
    check(compraPrueba.compra?.comprador_id===fichas.negocioId &&
      compraPrueba.compra.comprador_nombre==='Negocio Original' &&
      compraPrueba.compra.comprador_nombre_completo==='Negocio Original Completo' &&
      compraPrueba.compra.comprador_carnet==='CI-12345' &&
      compraPrueba.compra.comprador_telefono==='+53 50000002' &&
      compraPrueba.compra.comprador_direccion==='Calle Histórica 10' &&
      compraPrueba.compra.comprador_nota==='Nota histórica',
      'la compra guarda snapshot histórico de nombre, nombre completo, carnet, teléfono, dirección y nota');
    check(compraPrueba.deudas===0,'seleccionar Negocio con no crea deuda cuando el interruptor está en No');
    const compraId=compraPrueba.compra.id;
    await negocioApp.p.evaluate(({negocioId,compraId})=>{
      const negocio=DB.compradores.find(x=>x.id===negocioId);
      negocio.nombre='Negocio Actualizado';negocio.nombre_completo='Nombre actualizado';negocio.carnet='CI-99999';save();
      openCompraDetalle(compraId,()=>{});
    },{negocioId:fichas.negocioId,compraId}); await N.espera(250);
    const detalleCompra=await N.texto('.modal-backdrop .card');
    check(detalleCompra.includes('Negocio Original Completo') && detalleCompra.includes('CI-12345') &&
      detalleCompra.includes('Calle Histórica 10') && detalleCompra.includes('Nota histórica') &&
      !detalleCompra.includes('Nombre actualizado'),
      'el detalle de compra usa la copia histórica aunque la ficha cambie después');
    await negocioApp.p.evaluate(()=>closeModal()); await N.espera(200);
    await negocioApp.p.evaluate(id=>openCompraEditModal(id,()=>{}),compraId); await N.espera(200);
    check((await N.texto('#ce-comprador-picker')).includes('Negocio Original Completo'),'Editar compra conserva la instantánea histórica');
    await negocioApp.p.evaluate(()=>closeModal()); await N.espera(200);
    await negocioApp.p.evaluate(()=>openCompraForm(()=>{})); await N.espera(200);
    await N.clic('#cf-comprador-picker',200);
    await N.clic(`#sel-comprador-list [data-pick="${fichas.negocioId}"]`,200);
    await N.escribir('#cf-ccomprada','7'); await N.escribir('#cf-dcomprada',NC1);
    await N.escribir('#cf-cpagada','9'); await N.escribir('#cf-dpagada',NC2);
    await N.clic('#cf-switch .pill[data-v="1"]',150); await N.clic('#cf-save',450);
    const deudaCompra=await negocioApp.p.evaluate(()=>({
      compras:DB.compras.length,deudas:DB.deudas.filter(d=>d.origen==='compra').length,
      relacionada:DB.deudas.filter(d=>d.origen==='compra')[0]?.origen_id===DB.compras[1]?.id
    }));
    check(deudaCompra.compras===2 && deudaCompra.deudas===1 && deudaCompra.relacionada,
      'el interruptor de pago pendiente sigue creando la deuda vinculada a la compra');
    const busqueda=await negocioApp.p.evaluate(()=>{
      const v={comprador_nombre:'Negocio Original',comprador_nombre_completo:'Negocio Original Completo',
        cantidad_vendida:1,divisa_vendida:'USD',cantidad_recibida:2,divisa_recibida:'CUP',fecha_hora:Date.now(),registra_deuda:false};
      return {
        deuda:busquedaTituloRegistro('deudas',{comprador_nombre:'Negocio Original',comprador_nombre_completo:'Negocio Original Completo',persona:'Deuda'}),
        venta:busquedaDetalleRegistro('ventas',v),compra:busquedaDetalleRegistro('compras',DB.compras[0])
      };
    });
    check(busqueda.deuda==='Negocio con: Negocio Original Completo' &&
      busqueda.venta.includes('Negocio con: Negocio Original Completo') &&
      busqueda.compra.includes('Negocio con: Negocio Original Completo'),
      'el Buscador muestra Negocio con en resultados de deudas, ventas y compras');
    await N.ir('#/cliente-detalle/'+fichas.clienteId);
    const accionesCliente=await negocioApp.p.evaluate(()=>{
      const registrar=document.getElementById('cd-registrar'),editar=document.getElementById('cd-edit'),eliminar=document.getElementById('cd-del');
      const fila=registrar?.parentElement;
      return {texto:registrar?.textContent.trim(),mismaFila:!!fila&&fila===editar?.parentElement&&fila===eliminar?.parentElement,
        orden:fila?[...fila.children].map(x=>x.id).join(','):'',enFicha:!!fila?.closest('.card')};
    });
    check(accionesCliente.texto==='📤 Registrar envío' && accionesCliente.mismaFila &&
      accionesCliente.orden==='cd-registrar,cd-edit,cd-del' && accionesCliente.enFicha,
      'la ficha de cliente presenta los tres botones juntos');
    await N.clic('#cd-registrar',300);
    check(await negocioApp.p.evaluate(id=>location.hash===`#/envio/cliente/${id}`,fichas.clienteId),
      'Registrar envío en cliente conserva ruta y cliente preseleccionado');
    await N.ir('#/trabajador-detalle/'+fichas.trabajadorId);
    const accionesTrabajador=await negocioApp.p.evaluate(()=>{
      const registrar=document.getElementById('td-registrar'),editar=document.getElementById('td-edit'),eliminar=document.getElementById('td-del');
      const fila=registrar?.parentElement;
      return {texto:registrar?.textContent.trim(),mismaFila:!!fila&&fila===editar?.parentElement&&fila===eliminar?.parentElement,
        orden:fila?[...fila.children].map(x=>x.id).join(','):'',enFicha:!!fila?.closest('.card')};
    });
    check(accionesTrabajador.texto==='📤 Registrar envío' && accionesTrabajador.mismaFila &&
      accionesTrabajador.orden==='td-registrar,td-edit,td-del' && accionesTrabajador.enFicha,
      'la ficha de trabajador presenta los tres botones juntos');
    await N.clic('#td-registrar',300);
    check(await negocioApp.p.evaluate(id=>location.hash===`#/envio-trabajador/${id}`,fichas.trabajadorId),
      'Registrar envío en trabajador conserva ruta y trabajador preseleccionado');
    await negocioApp.ctx.close();


    const apk = await nuevaApp({puente:true});
    const A = ayudantes(apk.p);
    let etiqueta = 'v1.0.104', falla = false;
    await apk.ctx.route('https://api.github.com/**', r=> falla ? r.abort() : r.fulfill({status:200, contentType:'application/json', headers:{'access-control-allow-origin':'*'}, body:JSON.stringify({tag_name:etiqueta})}));
    await A.ir('#/ajustes');
    check((await A.texto('#aj-version'))==='1.0.104', 'muestra la versión instalada');
    await A.clic('#aj-actualizar', 600);
    check((await A.texto('#toast')).includes('última versión'), 'al día: "Ya tienes la última versión"');
    etiqueta = 'v1.0.150';
    await A.clic('#aj-actualizar', 600);
    check(await A.visible('#apk-banner') && (await A.texto('#apk-banner')).includes('1.0.150'), 'hay versión nueva: ofrece descargarla sin esperar las 6 horas');
    await apk.p.evaluate(()=>{ document.getElementById('apk-banner').remove(); localStorage.removeItem('remesas_revision_apk_v1'); });
    falla = true;
    await A.clic('#aj-actualizar', 600);
    check((await A.texto('#toast')).includes('No se pudo comprobar'), 'sin conexión: lo dice claramente');
    await apk.ctx.close();

    check(errores.length===0, 'sin errores de JavaScript en toda la prueba ' + errores.join(' | '));
  }catch(e){
    fallos++;
    console.log('  ✘ FALLO: la prueba se interrumpió:', e.message);
  }

  await browser.close();
  srv.close();
  console.log(`\nResultado: ${ok} OK, ${fallos} fallos`);
  process.exit(fallos ? 1 : 0);
})();
