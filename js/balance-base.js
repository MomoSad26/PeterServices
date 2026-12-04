/* ---------------------------------------------------------------------- *
 * 3. AJUSTE DE BALANCES
 * ---------------------------------------------------------------------- */
function findDivisa(nombre){
  return DB.divisas.find(d => d.nombre === nombre);
}
// nombre es la clave persistida e inmutable; nombre_visible es solo presentación.
function nombreDivisaVisible(nombreInterno){
  const d=findDivisa(nombreInterno);
  return d ? (typeof d.nombre_visible==='string' && d.nombre_visible.trim() ? d.nombre_visible : d.nombre) : (nombreInterno||'');
}
function escapeDivisa(nombreInterno){
  return escapeHtml(nombreDivisaVisible(nombreInterno));
}
function textoDivisasVisibles(texto){
  let salida=String(texto??'');
  const divisas=(DB?.divisas||[]).filter(d=>d.nombre && d.nombre_visible && d.nombre!==d.nombre_visible)
    .slice().sort((a,b)=>String(b.nombre).length-String(a.nombre).length);
  divisas.forEach(d=>{ salida=salida.split(d.nombre).join(d.nombre_visible); });
  return salida;
}
function adjustBalance(divisaNombre, delta){
  if(!divisaNombre || !delta) return;
  const d = findDivisa(divisaNombre);
  if(!d){
    console.warn(`adjustBalance: la divisa "${divisaNombre}" no existe — el balance no se pudo actualizar.`);
    avisarDivisaInexistente(divisaNombre, delta);
    return;
  }
  d.saldo = round2(d.saldo + delta);
}

// Cuenta SOLO los registros ACTIVOS (no archivados) que mencionan la divisa.
// Estos son los que bloquean el borrado.
function contarRegistrosActivosDeDivisa(nombre){
  let n = 0;
  n += DB.envios.filter(e=>!e.archivado && envioTieneDivisa(e,nombre)).length;
  n += DB.ventas.filter(v=>!v.archivado && (v.divisa_vendida===nombre || v.divisa_recibida===nombre)).length;
  n += DB.compras.filter(c=>!c.archivado && (c.divisa_comprada===nombre || c.divisa_pagada===nombre)).length;
  n += DB.gastos.filter(g=>!g.archivado && g.divisa===nombre).length;
  n += DB.in_out.filter(io=>!io.archivado && io.divisa===nombre).length;
  n += (DB.transferencias||[]).filter(t=>t.divisa_origen===nombre || t.divisa_destino===nombre).length;
  // Las deudas no tienen campo "archivado": su equivalente de "activo" es
  // estado 'pendiente' (una deuda ya pagada/cobrada es, en espíritu, historial).
  n += DB.deudas.filter(d=>d.estado==='pendiente' && d.divisa===nombre).length;
  // Un fondo positivo sigue siendo una relación económica con esta divisa,
  // aunque no aparezca como saldo del balance general.
  n += (DB.trabajadores||[]).filter(t=>Number(t.fondo?.[nombre]||0)>0).length;
  return n;
}
// Cuenta los registros ARCHIVADOS que mencionan la divisa. Estos NO
// bloquean el borrado: se eliminan junto con la divisa si el usuario confirma.
function contarRegistrosArchivadosDeDivisa(nombre){
  let n = 0;
  n += DB.envios.filter(e=>e.archivado && envioTieneDivisa(e,nombre)).length;
  n += DB.ventas.filter(v=>v.archivado && (v.divisa_vendida===nombre || v.divisa_recibida===nombre)).length;
  n += DB.compras.filter(c=>c.archivado && (c.divisa_comprada===nombre || c.divisa_pagada===nombre)).length;
  n += DB.gastos.filter(g=>g.archivado && g.divisa===nombre).length;
  n += DB.in_out.filter(io=>io.archivado && io.divisa===nombre).length;
  // Para deudas, el equivalente de "archivado" es estado 'pagado' o 'cobrado'.
  n += DB.deudas.filter(d=>(d.estado==='pagado'||d.estado==='cobrado') && d.divisa===nombre).length;
  return n;
}
// Elimina la divisa y, en la misma operación, todos los registros ARCHIVADOS
// (o su equivalente: deudas ya pagadas/cobradas) que la mencionan. NUNCA
// llama a adjustBalance: el saldo de ninguna otra divisa se toca. Un solo
// save() al final.
function eliminarDivisaYArchivadosAsociados(nombre){
  DB.envios = DB.envios.filter(e=>!(e.archivado && envioTieneDivisa(e,nombre)));
  DB.ventas = DB.ventas.filter(v=>!(v.archivado && (v.divisa_vendida===nombre || v.divisa_recibida===nombre)));
  DB.compras = DB.compras.filter(c=>!(c.archivado && (c.divisa_comprada===nombre || c.divisa_pagada===nombre)));
  DB.gastos = DB.gastos.filter(g=>!(g.archivado && g.divisa===nombre));
  DB.in_out = DB.in_out.filter(io=>!(io.archivado && io.divisa===nombre));
  DB.deudas = DB.deudas.filter(d=>!((d.estado==='pagado'||d.estado==='cobrado') && d.divisa===nombre));
  DB.divisas = DB.divisas.filter(x=>x.nombre!==nombre);
  renumerarOrdenBalance();
  save();
}

function envioDescuentaAhora(e){
  return e.descuenta_ahora === undefined ? true : !!e.descuenta_ahora;
}

function normalizarNombreDivisaParaComparar(nombre){
  return String(nombre||'').trim().toLowerCase().replace(/\s+/g,' ');
}
function mismasDivisas(a,b){
  return Boolean(a) && Boolean(b) && normalizarNombreDivisaParaComparar(a)===normalizarNombreDivisaParaComparar(b);
}
function envioTieneDivisa(e,nombre){
  return obtenerEntregasEnvio(e).some(x=>x.divisa===nombre)||e?.divisa_ganancia===nombre||
    obtenerGananciasAdicionalesEnvio(e).some(x=>x.divisa===nombre);
}
function entregaEnvioDeDeuda(deuda,envio){
  const entregas=obtenerEntregasEnvio(envio);
  if(!deuda||!envio||!entregas.length)return null;
  // Un ID presente es autoritativo. Si no existe, nunca se cae a otra entrega.
  if(deuda.origen_detalle_id!=null){
    return entregas.find(x=>String(x.id)===String(deuda.origen_detalle_id))||null;
  }
  // Compatibilidad con deudas legacy: primero se busca una coincidencia única
  // por destinatario, importe y divisa.
  const personaDeuda=normalizarTexto(String(deuda.persona||''));
  const coincidencias=entregas.filter(x=>{
    const nombre=normalizarTexto(x.destinatario_nombre||'');
    const coincideNombre=nombre && (personaDeuda===nombre || personaDeuda.startsWith(nombre+' – '));
    return coincideNombre && Number(x.cantidad)===Number(deuda.monto) && mismasDivisas(x.divisa,deuda.divisa);
  });
  if(coincidencias.length===1)return coincidencias[0];
  if(coincidencias.length>1)return null;
  // Algunas deudas antiguas perdieron el nombre de destinatario al
  // normalizarse. Se acepta importe+divisa solo si identifica un único split.
  const porImporteDivisa=entregas.filter(x=>
    Number(x.cantidad)===Number(deuda.monto)&&mismasDivisas(x.divisa,deuda.divisa));
  if(porImporteDivisa.length===1)return porImporteDivisa[0];
  // Un único destino total también es inequívoco. Si hay varios, no se adivina.
  return entregas.length===1?entregas[0]:null;
}
function resolverEntregaEnvioDeDeuda(deuda,envio){
  const entregas=obtenerEntregasEnvio(envio);
  if(!deuda||!envio||!entregas.length)return {estado:'sin_entrega',entrega:null,coincidencias:[]};
  if(deuda.origen_detalle_id!=null){
    const porId=entregas.find(x=>String(x.id)===String(deuda.origen_detalle_id));
    return porId
      ? {estado:'identificada',metodo:'id',entrega:porId,coincidencias:[porId]}
      : {estado:'ambigua',motivo:'id_no_encontrado',entrega:null,coincidencias:[]};
  }
  const entrega=entregaEnvioDeDeuda(deuda,envio);
  if(entrega)return {estado:'identificada',metodo:'legacy_unica',entrega,coincidencias:[entrega]};
  return {estado:'ambigua',motivo:'sin_coincidencia_unica',entrega:null,coincidencias:[]};
}
function deudaEnvioEntregaAmbigua(deuda,envio){
  return resolverEntregaEnvioDeDeuda(deuda,envio).estado==='ambigua';
}
function deudasEnvioConEntregaAmbigua(envio){
  if(!envio)return [];
  return DB.deudas.filter(d=>d.tipo==='pagar_a'&&d.origen==='envio'&&d.origen_id===envio.id&&deudaEnvioEntregaAmbigua(d,envio));
}
function deudaEnvioDescuentaBalance(deuda,envio){
  if(deuda?.pagada_desde_fondo_trabajador)return false;
  // El faltante de un envío cubierto parcialmente por el fondo no está
  // prefinanciado y siempre se paga con dinero del balance general.
  if(deuda?.fondo_exceso_trabajador&&(Number(deuda.fondo_cubierto_al_crear||0)>0||
    (deuda.fondo_cubierto_al_crear===undefined&&deuda.fondo_sin_saldo_al_crear===false)))return true;
  if(!envio)return true;
  const resolucion=resolverEntregaEnvioDeDeuda(deuda,envio);
  if(resolucion.estado==='ambigua')return false;
  const entrega=resolucion.entrega;
  return entrega ? !mismasDivisas(entrega.divisa,envio.divisa_ganancia) : true;
}
function envioGananciaInmediata(e){
  return Number(e?.ganancia||0) !== 0;
}

function applyEnvioBalance(envio,sign,deuda=null,ajustar=adjustBalance){
  const entregas=obtenerEntregasEnvio(envio);
  if(envioDescuentaAhora(envio)){
    entregas.forEach(split=>{
      ajustar(split.divisa,-1*sign*Number(split.cantidad||0));
      // Si la misma divisa es la de la ganancia principal, se compensa
      // el descuento porque la ganancia neta ya representa la operación.
      if(mismasDivisas(split.divisa,envio.divisa_ganancia))ajustar(envio.divisa_ganancia,sign*Number(split.cantidad||0));
    });
  }
  ajustar(envio.divisa_ganancia,sign*Number(envio.ganancia||0));
  obtenerGananciasAdicionalesEnvio(envio).forEach(g=>ajustar(g.divisa,sign*Number(g.cantidad||0)));
}

function envioGananciaMostrada(e){
  return round2(Number(e?.ganancia || 0));
}
function applyVentaBalance(venta, sign){
  adjustBalance(venta.divisa_vendida, -1 * sign * (venta.cantidad_vendida||0));
  adjustBalance(venta.divisa_recibida, 1 * sign * (venta.cantidad_recibida||0));
}
function applyGastoBalance(gasto, sign){
  adjustBalance(gasto.divisa, -1 * sign * (gasto.cantidad||0));
}

/* ---------------------------------------------------------------------- *
 * 4. ORDEN INDEPENDIENTE DE LAS DIVISAS EN BALANCE
 *    `orden` sigue controlando los desplegables; `orden_balance` solo afecta
 *    las dos listas del menú Balance.
 * ---------------------------------------------------------------------- */
function ordenBalanceDeDivisa(divisa){
  if(!divisa) return 0;
  const valor = divisa.orden_balance;
  if(valor !== undefined && valor !== null && valor !== '' && Number.isFinite(Number(valor))) return Number(valor);
  return numFinito(divisa.orden, 0);
}
function divisasOrdenadasParaBalance(){
  return DB.divisas.slice().sort((a,b)=>
    ordenBalanceDeDivisa(a)-ordenBalanceDeDivisa(b) ||
    numFinito(a.orden,0)-numFinito(b.orden,0) ||
    numFinito(a.id,0)-numFinito(b.id,0)
  );
}
function aplicarOrdenBalanceLista(divisasOrdenadas){
  let changed = false;
  divisasOrdenadas.forEach((divisa, index)=>{
    const siguiente = index + 1;
    if(divisa.orden_balance !== siguiente){
      divisa.orden_balance = siguiente;
      changed = true;
    }
  });
  return changed;
}
function renumerarOrdenBalance(){
  return aplicarOrdenBalanceLista(divisasOrdenadasParaBalance());
}

/* ---------------------------------------------------------------------- *
 * 4b. AGREGAR ENTIDADES AUXILIARES (divisas, monedas, países)
 * ---------------------------------------------------------------------- */
function addDivisa(nombre){
  nombre = (nombre||'').trim();
  if(!nombre) return null;
  let d = DB.divisas.find(x=>normalizarTexto(x.nombre)===normalizarTexto(nombre) || normalizarTexto(x.nombre_visible||x.nombre)===normalizarTexto(nombre));
  if(d) return d;
  const ordenBalance = DB.divisas.length ? Math.max(...DB.divisas.map(ordenBalanceDeDivisa)) + 1 : 1;
  d = {id:nextId('divisas'), nombre, nombre_visible:nombre, simbolo:'', orden:DB.divisas.length+1, orden_balance:ordenBalance, saldo:0};
  DB.divisas.push(d); save();
  return d;
}
function addMoneda(nombre){
  nombre = (nombre||'').trim().toUpperCase();
  if(!nombre) return null;
  let m = DB.monedas.find(x=>x.nombre.toUpperCase()===nombre);
  if(m) return m;
  m = {id:nextId('monedas'), nombre};
  DB.monedas.push(m); save();
  return m;
}
function addPais(nombre){
  nombre = (nombre||'').trim();
  if(!nombre) return null;
  let p = DB.paises.find(x=>x.nombre.toLowerCase()===nombre.toLowerCase());
  if(p) return p;
  p = {id:nextId('paises'), nombre, es_predefinido:0};
  DB.paises.push(p); save();
  return p;
}

// Un movimiento que no se puede aplicar porque su divisa ya no existe se
// avisa en pantalla (antes solo quedaba en la consola). Se agrupan todos los
// de una misma operación y se muestran cuando ésta termina, para no cortar
// sus diálogos ni el toast de «Deshacer».
let avisosDivisaInexistente = [];
function avisarDivisaInexistente(nombre, delta){
  avisosDivisaInexistente.push({nombre:String(nombre), delta:round2(delta)});
  if(avisosDivisaInexistente.length>1) return;
  setTimeout(()=>{
    const lista = avisosDivisaInexistente; avisosDivisaInexistente = [];
    const lineas = lista.map(a=>`• ${a.delta>0?'+':''}${fmtMoney(a.delta)} en «${escapeHtml(a.nombre)}»`).join('<br>');
    alertDialog('Movimiento no aplicado', `No se pudo mover este dinero porque la divisa ya no existe:<br>${lineas}<br><br>Si la necesitas, vuelve a crear la divisa con el mismo nombre y ajusta su saldo.`);
  }, 700);
}
