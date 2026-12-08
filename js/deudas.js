/* ---------------------------------------------------------------------- *
 * 18. MENÚ 9 — DEUDAS
 * ---------------------------------------------------------------------- */
// Se fija una sola vez cuando esta versión de la app se instala/ejecuta por
// primera vez. Vive fuera de IndexedDB y de los respaldos para que importar
// datos no cambie la fecha de corte de esta instalación.
const RECARGO_DOMINICAL_CORTE_KEY = 'remesas_recargo_dominical_fecha_corte_v1';
function obtenerFechaCorteRecargoDominical(){
  try{
    const guardada=localStorage.getItem(RECARGO_DOMINICAL_CORTE_KEY);
    const timestamp=Number(guardada);
    if(guardada && Number.isFinite(timestamp) && timestamp>0) return timestamp;
    const corte=Date.now();
    localStorage.setItem(RECARGO_DOMINICAL_CORTE_KEY,String(corte));
    return corte;
  }catch(e){
    if(!window.__remesasRecargoDominicalCorte) window.__remesasRecargoDominicalCorte=Date.now();
    return window.__remesasRecargoDominicalCorte;
  }
}
obtenerFechaCorteRecargoDominical();

function timestampFechaRecargoDominical(valor){
  if(valor===null || valor===undefined || valor==='') return 0;
  const n=Number(valor);
  if(Number.isFinite(n) && n>0) return n;
  const fecha=Date.parse(valor);
  return Number.isFinite(fecha) ? fecha : 0;
}
function fechaOperacionOriginalTarifa(d, envio){
  if(!d) return 0;
  let fecha=null;
  if(d.origen==='envio'){
    const e=envio || DB.envios.find(x=>x.id===d.origen_id);
    fecha=e?.fecha_hora ?? d.creado_en ?? d.fecha;
  }else if(d.origen==='venta'){
    const v=DB.ventas.find(x=>x.id===d.origen_id);
    fecha=v?.fecha_hora ?? d.creado_en ?? d.fecha;
  }else if(d.origen==='compra'){
    const c=DB.compras.find(x=>x.id===d.origen_id);
    fecha=c?.fecha_hora ?? d.creado_en ?? d.fecha;
  }else{
    // Para deudas manuales se usa el instante real de creación; la fecha
    // elegida como referencia en el formulario no debe retrotraer el corte.
    fecha=d.creado_en ?? d.fecha;
  }
  return timestampFechaRecargoDominical(fecha);
}
function operacionViajePosteriorAlCorte(d, envio, corte){
  const viaje=d?.tipo==='me_deben' ? DB.deudas.filter(x=>mismoViajeMensajero(x,d)) : [];
  const items=viaje.length ? viaje : [d];
  // Un viaje agrupado no recibe recargo si incluye alguna deuda anterior
  // al corte: así ninguna operación histórica genera un adicional.
  return items.every(x=>{
    const envioOrigen=x.origen==='envio'
      ? (x.id===d.id && envio ? envio : DB.envios.find(e=>e.id===x.origen_id))
      : null;
    return fechaOperacionOriginalTarifa(x,envioOrigen)>=corte;
  });
}
function crearDeudaAutomatica({tipo, persona, monto, divisa, fecha, nota, origen, origen_id, origen_detalle_id, tipo_me_deben, comprador_id, comprador_nombre, comprador_nombre_completo, comprador_telefono, comprador_direccion}){
  const deuda = {
    id: nextId('deudas'), tipo, persona, monto, divisa, fecha,
    creado_en: Date.now(),
    afecta_balance: 0,
    estado: 'pendiente', fecha_cierre: null, nota,
    origen, origen_id
  };
  if(origen_detalle_id!==undefined && origen_detalle_id!==null){
    deuda.origen_detalle_id=origen_detalle_id;
  }
  if(tipo==='me_deben' && tipo_me_deben!==undefined && tipo_me_deben!==null){
    deuda.tipo_me_deben = tipo_me_deben;
  }
  if(comprador_id!==undefined && comprador_id!==null){
    Object.assign(deuda,{comprador_id,comprador_nombre:comprador_nombre||'',comprador_nombre_completo:comprador_nombre_completo||'',comprador_telefono:comprador_telefono||'',comprador_direccion:comprador_direccion||''});
  }
  DB.deudas.push(deuda);
  return deuda;
}

const MEDEBEN_INFORMATIVO = 0, MEDEBEN_PRESTAMO = 1, MEDEBEN_SUMAR_AL_COBRAR = 2;
function meDebenTipo(d){
  if(d.tipo_me_deben!==undefined && d.tipo_me_deben!==null) return d.tipo_me_deben;
  if(d.afecta_balance) return MEDEBEN_PRESTAMO;
  if(d.origen==='venta') return MEDEBEN_SUMAR_AL_COBRAR;
  return MEDEBEN_INFORMATIVO;
}
function meDebenRestaAlCrear(d){ return meDebenTipo(d)===MEDEBEN_PRESTAMO; }
function meDebenSumaAlCobrar(d){ const t = meDebenTipo(d); return t===MEDEBEN_PRESTAMO || t===MEDEBEN_SUMAR_AL_COBRAR; }
function meDebenLabel(d){
  const t = meDebenTipo(d);
  if(t===MEDEBEN_PRESTAMO) return 'Préstamo';
  if(t===MEDEBEN_SUMAR_AL_COBRAR) return 'Sumar al cobrar';
  return 'Informativo';
}
function meDebenBadgeHtml(d){
  const t = meDebenTipo(d);
  const cls = t===MEDEBEN_PRESTAMO ? 'badge-prestamo' : (t===MEDEBEN_SUMAR_AL_COBRAR ? 'badge-sumar' : 'badge-informativo');
  return `<span class="badge ${cls}">${meDebenLabel(d)}</span>`;
}

function eliminarDeudaAutomaticaSiPendiente(origen, origen_id){
  DB.deudas = DB.deudas.filter(d => !(d.origen===origen && d.origen_id===origen_id && d.estado==='pendiente'));
}

function deudaCompradorNombre(d){
  if(!d||d.origen==='fondo_trabajador_desactivacion')return '';
  if(d.comprador_nombre)return d.comprador_nombre;
  if(d.comprador_id!=null)return compradorPorId(d.comprador_id)?.nombre||'';
  // En datos legacy sin comprador_id solo se usa el nombre como llave de
  // compatibilidad. No se toma teléfono/dirección de una ficha elegida por
  // coincidencia de nombre: podría pertenecer a otra persona homónima.
  const persona=String(d.persona||'').trim();
  return (DB.compradores||[]).some(c=>normalizarTexto(c.nombre)===normalizarTexto(persona))?persona:'';
}
function deudaCompradorDatos(d){
  const actual=d?.comprador_id!=null?compradorPorId(d.comprador_id):null;
  return {
    id:d?.comprador_id??null,
    nombre:d?.comprador_nombre || actual?.nombre || deudaCompradorNombre(d),
    nombre_completo:d?.comprador_nombre_completo || actual?.nombre_completo || '',
    telefono:d?.comprador_telefono || actual?.telefono || '',
    direccion:d?.comprador_direccion || actual?.direccion || ''
  };
}
function fechaOrdenDeuda(d,historial=false){
  const cierre=d?.fecha_cierre;
  const valor=historial && cierre!==null && cierre!==undefined && cierre!=='' ? cierre
    : (d?.fecha!==null && d?.fecha!==undefined && d?.fecha!=='' ? d.fecha : d?.creado_en);
  return timestampOrdenFecha(valor);
}
function claveOrdenDeuda(d){
  return [d?.tipo,d?.origen,d?.persona,d?.divisa,d?.monto]
    .map(v=>String(v??'')).join('\\u001f');
}
function compararDeudasFechaIdDesc(a,b,historial=false){
  const grupoA=!!(a?.esGrupoVirtual||a?.esGrupoPagarA);
  const grupoB=!!(b?.esGrupoVirtual||b?.esGrupoPagarA);
  const fechaA=grupoA?a.fecha_orden:fechaOrdenDeuda(a,historial);
  const fechaB=grupoB?b.fecha_orden:fechaOrdenDeuda(b,historial);
  const idA=grupoA?a.id_orden:a?.id;
  const idB=grupoB?b.id_orden:b?.id;
  const claveA=grupoA?('grupo:'+(a.key||'')):claveOrdenDeuda(a);
  const claveB=grupoB?('grupo:'+(b.key||'')):claveOrdenDeuda(b);
  return compararFechaIdDesc(fechaA,idA,fechaB,idB,claveA,claveB);
}
function ordenarGrupoDeudas(g,historial=false){
  if(g?.esGrupoVirtual||g?.esGrupoPagarA){
    g.items.sort((a,b)=>compararDeudasFechaIdDesc(a,b,historial));
    const primero=g.items[0];
    g.fecha_orden=primero?fechaOrdenDeuda(primero,historial):null;
    g.id_orden=primero?.id??null;
  }
  return g;
}
function obtenerGruposMeDebenEstado(estado){
  const grupos=new Map();
  (DB.deudas||[]).filter(d=>d.tipo==='me_deben' && d.estado===estado).forEach(d=>{
    const nombre=deudaCompradorNombre(d);
    // Deuda sin comprador: se muestra como fila individual. El envoltorio
    // DEBE llevar todos los campos de la deuda (id, fecha, estado...): las
    // filas se dibujan con él y el toque abre el detalle por `id`. Sin ellos
    // la fila salía con data-id="undefined" y no abría nada (deudas manuales
    // de "Me deben", también ya cobradas en Historial).
    if(!nombre){grupos.set('deuda:'+d.id,{...d,key:'deuda:'+d.id,esGrupoVirtual:false,items:[d],monto:Number(d.monto||0),divisa:d.divisa,tipo_me_deben:meDebenTipo(d),persona:d.persona});return;}
    const datos=deudaCompradorDatos(d);
    const compradorId=d.comprador_id!=null?String(d.comprador_id):null;
    const identidad=compradorId!==null?'id:'+compradorId:'nombre:'+normalizarTexto(nombre);
    const clave=identidad+'|'+String(d.divisa||'')+'|'+String(meDebenTipo(d));
    if(!grupos.has(clave)){
      grupos.set(clave,{key:clave,esGrupoVirtual:true,comprador:datos,comprador_nombre:nombre,
        comprador_id:compradorId,identidad_no_verificada:compradorId===null,
        divisa:d.divisa,tipo_me_deben:meDebenTipo(d),items:[],monto:0,
        fecha_primera:d.fecha||d.creado_en||0,fecha_ultima:d.fecha||d.creado_en||0});
    }
    const g=grupos.get(clave);g.items.push(d);g.monto=round2(g.monto+Number(d.monto||0));
    const fecha=Number(d.fecha||d.creado_en||0);g.fecha_primera=Math.min(g.fecha_primera||fecha,fecha);g.fecha_ultima=Math.max(g.fecha_ultima||fecha,fecha);
    if(datos.nombre_completo||datos.telefono||datos.direccion) g.comprador={...g.comprador,...Object.fromEntries(Object.entries(datos).filter(([k,v])=>v))};
  });
  return [...grupos.values()].map(g=>ordenarGrupoDeudas(g,estado==='cobrado'));
}
function obtenerGruposMeDebenPendientes(){return obtenerGruposMeDebenEstado('pendiente');}
function grupoMeDebenPorClave(clave,estado='pendiente'){return obtenerGruposMeDebenEstado(estado).find(g=>g.key===clave)||null;}
function obtenerGruposPagarATrabajadores(){
  const porTrabajador=new Map();
  (DB.deudas||[]).filter(d=>d.tipo==='pagar_a'&&d.estado==='pendiente'&&!d.fondo_exceso_trabajador).forEach(d=>{
    const t=trabajadorPorDeudaPagarA(d);if(!t)return;
    asegurarFondoTrabajador(t);if(t.con_fondo)return;
    const clave=String(t.id);
    if(!porTrabajador.has(clave))porTrabajador.set(clave,{esGrupoPagarA:true,key:'trabajador:'+clave,
      trabajador_id:t.id,trabajador:t,persona:t.nombre,items:[],porDivisa:{},fecha_primera:0,fecha_ultima:0});
    const g=porTrabajador.get(clave);g.items.push(d);g.porDivisa[d.divisa]=round2((g.porDivisa[d.divisa]||0)+Number(d.monto||0));
    const fecha=Number(d.creado_en||d.fecha||0);g.fecha_primera=g.fecha_primera?Math.min(g.fecha_primera,fecha):fecha;g.fecha_ultima=Math.max(g.fecha_ultima,fecha);
  });
  return [...porTrabajador.values()].filter(g=>g.items.length>=2).map(g=>ordenarGrupoDeudas(g,false));
}
function obtenerItemsPagarA(){
  const deudas=DB.deudas.filter(d=>d.tipo==='pagar_a'&&d.estado==='pendiente');
  const grupos=obtenerGruposPagarATrabajadores(),ids=new Set(grupos.flatMap(g=>g.items.map(d=>d.id)));
  const items=[...deudas.filter(d=>!ids.has(d.id)),...grupos];
  return deudasOrden==='az'
    ?items.sort((a,b)=>String(a.persona||'').localeCompare(String(b.persona||''),'es',{sensitivity:'base'})||compararDeudasFechaIdDesc(a,b,false))
    :items.sort((a,b)=>compararDeudasFechaIdDesc(a,b,false));
}
function deudaGrupoTieneMensajeroNotificado(d){
  if(d.mensajero_notificado_fecha)return true;
  const e=d.origen==='envio'?DB.envios.find(x=>x.id===d.origen_id):null;
  if(!e)return false;
  const r=resolverEntregaEnvioDeDeuda(d,e);
  return r.estado==='identificada'&&!!r.entrega?.mensajero_notificado_fecha;
}
function payloadEnvioParaNotificarDeuda(d){
  const e=d?.origen==='envio'?DB.envios.find(x=>x.id===d.origen_id):null;if(!e)return null;
  const r=resolverEntregaEnvioDeDeuda(d,e);if(r.estado!=='identificada')return null;
  const x=r.entrega;
  return {...e,split_id:x.id,cantidad_pagada:x.cantidad,divisa_entrega:x.divisa,
    destinatario_id:x.destinatario_id,destinatario_nombre:x.destinatario_nombre,
    mensajero_notificado_id:x.mensajero_notificado_id,mensajero_notificado_nombre:x.mensajero_notificado_nombre,
    mensajero_notificado_fecha:x.mensajero_notificado_fecha};
}
function puedeNotificarDeudaIndividual(d){
  const payload=payloadEnvioParaNotificarDeuda(d);return !!(payload&&destinatarioActivoDeEnvio(payload));
}
function pagarGrupoPagarATrabajador(trabajadorId,onChange){
  const g=obtenerGruposPagarATrabajadores().find(x=>String(x.trabajador_id)===String(trabajadorId));if(!g)return;
  for(const d of g.items){
    const e=d.origen==='envio'?DB.envios.find(x=>x.id===d.origen_id):null;
    if(e&&deudaEnvioEntregaAmbigua(d,e)){
      alertDialog('Pago bloqueado','No se puede pagar el grupo porque una deuda tiene una entrega antigua sin identificar. Asigne la entrega correcta y vuelva a intentarlo.');return;
    }
  }
  const ejecutar=()=>{
    const fecha=Date.now();
    g.items.forEach(d=>{
      const e=d.origen==='envio'?DB.envios.find(x=>x.id===d.origen_id):null;
      d.estado='pagado';d.fecha_cierre=fecha;
      const descuenta=d.fondo_exceso_trabajador?true:(e?deudaEnvioDescuentaBalance(d,e):!!(d.afecta_balance||d.origen==='compra'));
      if(descuenta)adjustBalance(d.divisa,-Number(d.monto||0));
    });
    save();grupoPagarExpandidoId=null;toast('Grupo de deudas pagado');onChange&&onChange();
  };
  const avisadas=g.items.filter(deudaGrupoTieneMensajeroNotificado);
  if(avisadas.length){
    const detalle=avisadas.map(d=>'• '+fmtDateShort(d.fecha)+' · '+fmtMoney(d.monto)+' '+escapeDivisa(d.divisa)).join('<br>');
    confirmDialog('Se pagará el grupo de '+escapeHtml(g.trabajador.nombre)+'. Hay '+avisadas.length+
      ' entrega(s) con mensajero notificado:\n'+detalle+'\nNo se aplican tarifas a trabajadores. ¿Continuar?',ejecutar,
      {okLabel:'Pagar grupo',cancelLabel:'Cancelar',danger:false});
  }else ejecutar();
}
function contenidoGrupoPagarAHtml(g){
  let filas='';
  g.items.forEach(d=>{
    const payload=payloadEnvioParaNotificarDeuda(d),envio=d.origen==='envio'?DB.envios.find(x=>x.id===d.origen_id):null;
    const destinatario=payload?.destinatario_nombre||d.persona||'Entrega';
    filas+='<div style="border-top:1px solid var(--line-main);padding:9px 0;">'+
      '<div class="sumrow"><span class="k">'+fmtDateShort(d.fecha)+' · '+escapeHtml(destinatario)+
      '</span><span class="v">'+fmtMoney(d.monto)+' '+escapeDivisa(d.divisa)+'</span></div>'+
      '<div class="modal-actions" style="margin-top:6px;">'+
      '<button type="button" class="btn btn-outline btn-sm" data-detalle-pagar-deuda="'+d.id+'">Ver detalle</button>'+
      (payload&&destinatarioActivoDeEnvio(payload)?'<button type="button" class="btn btn-outline btn-sm" data-notificar-pagar-deuda="'+d.id+'">Notificar mensajero</button>':'')+
      (envio?'<button type="button" class="btn btn-ghost btn-sm" data-editar-envio-grupo="'+envio.id+'">Editar envío</button>':'')+
      '</div></div>';
  });
  return '<div class="card" style="margin:0 0 10px;padding:10px;">'+
    '<div style="font-weight:800;margin-bottom:5px;">'+g.items.length+' envíos pendientes</div>'+filas+
    '<button type="button" class="btn btn-primary btn-block" style="margin-top:8px;" data-pagar-grupo-trabajador="'+g.trabajador_id+'">Pagar grupo completo</button></div>';
}
function deudaFilaTrabajadorHtml(d){
  if(!d||!d.esGrupoPagarA)return '';
  const totales=Object.entries(d.porDivisa).map(([divisa,monto])=>fmtMoney(monto)+' '+escapeDivisa(divisa)).join(' · ');
  return '<div class="pagar-grupo-trabajador" style="margin-bottom:8px;">'+
    '<button type="button" class="list-item" data-toggle-grupo-pagar="'+d.trabajador_id+'" aria-expanded="false" style="width:100%;text-align:left;">'+
    '<div class="avatar">👷</div><div class="li-main"><div class="li-title">'+escapeHtml(d.trabajador.nombre)+'</div>'+
    '<div class="li-sub">'+d.items.length+' envíos pendientes · Toca para expandir</div></div>'+
    '<div class="li-trail"><div class="li-amount">'+totales+'</div><div class="li-sub">Grupo de trabajador</div></div></button>'+
    '<div data-contenido-grupo-pagar="'+d.trabajador_id+'" style="display:none;margin:0 0 8px;">'+contenidoGrupoPagarAHtml(d)+'</div></div>';
}
function abrirGrupoPagarADesdeBusqueda(trabajadorId,onChange){
  const g=obtenerGruposPagarATrabajadores().find(x=>String(x.trabajador_id)===String(trabajadorId));
  if(!g){toast('El grupo ya no está disponible.');return;}
  openModal('<div class="modal-title">👷 '+escapeHtml(g.trabajador.nombre)+'</div>'+
    '<div class="subtle">'+g.items.length+' envíos pendientes</div>'+contenidoGrupoPagarAHtml(g)+
    '<div class="modal-actions"><button class="btn btn-outline btn-block" id="pga-cerrar">Cerrar</button></div>');
  document.getElementById('pga-cerrar').onclick=closeModal;
  document.querySelectorAll('[data-detalle-pagar-deuda]').forEach(b=>b.onclick=()=>{
    const d=DB.deudas.find(x=>x.id===Number(b.dataset.detallePagarDeuda));if(d){closeModal();openDeudaDetalle(d.id,onChange);}
  });
  document.querySelectorAll('[data-editar-envio-grupo]').forEach(b=>b.onclick=()=>{closeModal();openEnvioEditModal(Number(b.dataset.editarEnvioGrupo),onChange);});
  document.querySelectorAll('[data-notificar-pagar-deuda]').forEach(b=>b.onclick=()=>{
    const d=DB.deudas.find(x=>x.id===Number(b.dataset.notificarPagarDeuda)),payload=d&&payloadEnvioParaNotificarDeuda(d);
    if(payload)enviarEntregaAMensajero(payload,onChange,d.id);
  });
  document.querySelectorAll('[data-pagar-grupo-trabajador]').forEach(b=>b.onclick=()=>{
    const id=Number(b.dataset.pagarGrupoTrabajador);closeModal();pagarGrupoPagarATrabajador(id,onChange);
  });
}
function nombreGrupoMeDeben(g){
  if(!g?.esGrupoVirtual)return g?.persona||'Sin nombre';
  return nombreCompradorParaMostrar(g.comprador||{
    nombre:g.comprador_nombre||'',nombre_completo:g.comprador_nombre_completo||''
  })||'Sin comprador';
}
function conteoGrupoMeDeben(g){
  const ventas=g.items.filter(d=>d.origen==='venta').length;
  return ventas===g.items.length?`${ventas} ${ventas===1?'venta':'ventas'}`:`${g.items.length} ${g.items.length===1?'registro':'registros'}`;
}
function etiquetaTipoGrupoMeDeben(g){return meDebenBadgeHtml({tipo_me_deben:g.tipo_me_deben,afecta_balance:g.tipo_me_deben===MEDEBEN_PRESTAMO?1:0});}
function mensajeroNotificadoGrupoTexto(g){
  const d=g.items.filter(x=>x.mensajero_notificado_fecha).sort((a,b)=>b.mensajero_notificado_fecha-a.mensajero_notificado_fecha)[0];
  if(!d)return '';
  const m=mensajeroPorId(d.mensajero_notificado_id);
  return `${m?.nombre||d.mensajero_notificado_nombre||'(eliminado)'} (${fmtDate(d.mensajero_notificado_fecha)})`;
}

let deudasTab = 'pagar_a';
let deudasOrden = 'fecha'; // 'fecha' | 'az' — persiste al cambiar de pestaña dentro de Deudas
let grupoPagarExpandidoId=null;

function renderDeudas(content, presetParam){
  if(presetParam==='pagar_a' || presetParam==='me_deben') deudasTab=presetParam;
  const modoBusqueda=busquedaFiltrandoLista('deudas');
  content.innerHTML = `
    <h1 class="section-title">${modoBusqueda?'Resultados de búsqueda — Deudas':'Deudas'}</h1>
    ${modoBusqueda ? `<div class="subtle" style="margin-bottom:12px;">Resultados para: <strong>${escapeHtml(busquedaFiltroLista.consulta)}</strong></div>` : `
    <div class="tabs" id="deudas-tabs">
      <div class="tab ${deudasTab==='pagar_a'?'active':''}" data-v="pagar_a">Pagar a: <span class="tab-count" id="deudas-count-pagar">0</span></div>
      <div class="tab ${deudasTab==='me_deben'?'active':''}" data-v="me_deben">Me deben: <span class="tab-count" id="deudas-count-cobrar">0</span></div>
      <div class="tab ${deudasTab==='historial'?'active':''}" data-v="historial">Historial</div>
    </div>
    <div class="chip-row" id="deudas-orden">
      <div class="chip ${deudasOrden==='fecha'?'active':''}" data-v="fecha">📅 Por fecha</div>
      <div class="chip ${deudasOrden==='az'?'active':''}" data-v="az">🔤 A-Z</div>
    </div>`}
    <div id="deudas-totales"></div>
    <div id="deudas-list"></div>
    <div id="deudas-pag"></div>
    ${!modoBusqueda && deudasTab!=='historial' ? `<button class="fab" id="fab-add-deuda" aria-label="Agregar">+</button>` : ''}
  `;

  // Conserva A-Z como alternativa explícita; en empates por nombre aplica
  // el mismo desempate cronológico estable de las listas.
  function ordenarPorPersona(lista,historial=false){
    return lista.slice().sort((a,b)=>
      String(a.esGrupoVirtual?nombreGrupoMeDeben(a):a.persona||'').localeCompare(
        String(b.esGrupoVirtual?nombreGrupoMeDeben(b):b.persona||''),'es',{sensitivity:'base'}
      )||compararDeudasFechaIdDesc(a,b,historial)
    );
  }

  function refresh(){
    const el = document.getElementById('deudas-list');
    if(modoBusqueda){
      document.getElementById('deudas-totales').innerHTML='';
      document.getElementById('deudas-pag').innerHTML='';
      const items=[...(DB.deudas||[]),...obtenerGruposPagarATrabajadores().map(g=>({...g,id:g.trabajador_id}))]
        .filter(d=>busquedaRegistroCoincide('deudas',d,busquedaFiltroLista.consulta))
        .sort((a,b)=>(Number(b.esGrupoPagarA?b.fecha_ultima:(b.creado_en||b.fecha||0))-Number(a.esGrupoPagarA?a.fecha_ultima:(a.creado_en||a.fecha||0))));
      el.innerHTML=items.length ? items.map(deudaRowHtml).join('') : emptyState('🤝','No se encontraron deudas con esos criterios.');
      aplicarZebra(el,items.length);
    }else{
    const itemsPagarA=obtenerItemsPagarA();
    const pagarCount=itemsPagarA.length;
    const gruposPendientesMeDeben=obtenerGruposMeDebenPendientes();
    const cobrarCount = gruposPendientesMeDeben.length;
    document.getElementById('deudas-count-pagar').textContent = pagarCount;
    document.getElementById('deudas-count-cobrar').textContent = cobrarCount;
    let items;
    const totalesEl = document.getElementById('deudas-totales');
    const pagEl = document.getElementById('deudas-pag');
    if(deudasTab==='historial'){
      // Solo el Historial se pagina; los contadores de las pestañas siguen
      // mostrando el total real de pendientes.
      totalesEl.innerHTML = '';
      const historicas=DB.deudas.filter(d=>d.estado==='pagado'||d.estado==='cobrado');
      const gruposCobrados=obtenerGruposMeDebenEstado('cobrado');
      const idsAgrupados=new Set(gruposCobrados.flatMap(g=>g.items.map(d=>d.id)));
      items=[...historicas.filter(d=>!idsAgrupados.has(d.id)),...gruposCobrados];
      items = deudasOrden==='az'
        ? ordenarPorPersona(items,true)
        : items.sort((a,b)=>compararDeudasFechaIdDesc(a,b,true));
      const estado = paginacion.deudas_historial;
      const pag = paginarArray(items, estado);
      el.innerHTML = items.length ? pag.items.map(deudaHistorialRowHtml).join('') :
        emptyState('🗂️','Aún no hay registros pagados o cobrados');
      aplicarZebra(el, items.length);
      renderControlPaginacion(pagEl, estado, pag, refresh, el);
    } else {
      pagEl.innerHTML = '';
      items = deudasTab==='me_deben' ? gruposPendientesMeDeben : itemsPagarA;
      const porDivisa = {};
      items.forEach(d=>{
        if(d.esGrupoPagarA)Object.entries(d.porDivisa).forEach(([dv,m])=>{porDivisa[dv]=(porDivisa[dv]||0)+Number(m||0);});
        else porDivisa[d.divisa]=(porDivisa[d.divisa]||0)+Number(d.monto||0);
      });
      const divisasConTotal = Object.keys(porDivisa);
      totalesEl.innerHTML = divisasConTotal.length ? `
        <div class="card" style="padding:12px 14px;margin-bottom:10px;">
          <div class="subtle" style="margin-bottom:4px;">${deudasTab==='pagar_a'?'Total por pagar':'Total por cobrar'}</div>
          <div style="font-weight:800;font-size:15px;color:var(--accent-text);">
            ${divisasConTotal.map(dv=>`${fmtMoney(porDivisa[dv])} ${escapeDivisa(dv)}`).join(' · ')}
          </div>
        </div>` : '';
      if(deudasTab==='pagar_a'){
        const estado=paginacion.deudas_pagar;
        const pag=paginarArray(items,estado);
        el.innerHTML=items.length?pag.items.map(deudaRowHtml).join(''):emptyState('💸','No hay deudas pendientes por pagar');
        aplicarZebra(el,items.length);
        renderControlPaginacion(pagEl,estado,pag,refresh,el);
      }else{
        items = deudasOrden==='az'
          ? ordenarPorPersona(items,false)
          : items.sort((a,b)=>compararDeudasFechaIdDesc(a,b,false));
        el.innerHTML = items.length ? items.map(deudaRowHtml).join('') : emptyState('🤝','No hay registros pendientes por cobrar');
        aplicarZebra(el,items.length);
      }
    }
    }
    el.querySelectorAll('[data-toggle-grupo-pagar]').forEach(btn=>{
      btn.onclick=()=>{
        const id=String(btn.dataset.toggleGrupoPagar);
        const contenido=[...el.querySelectorAll('[data-contenido-grupo-pagar]')].find(x=>x.dataset.contenidoGrupoPagar===id);
        const abrir=!!contenido&&contenido.style.display==='none';
        if(contenido)contenido.style.display=abrir?'':'none';
        btn.setAttribute('aria-expanded',abrir?'true':'false');
        grupoPagarExpandidoId=abrir?id:null;
      };
    });
    el.querySelectorAll('[data-detalle-pagar-deuda]').forEach(b=>b.onclick=()=>{
      const d=DB.deudas.find(x=>x.id===Number(b.dataset.detallePagarDeuda));if(d)openDeudaDetalle(d.id,refresh);
    });
    el.querySelectorAll('[data-editar-envio-grupo]').forEach(b=>b.onclick=()=>openEnvioEditModal(Number(b.dataset.editarEnvioGrupo),refresh));
    el.querySelectorAll('[data-notificar-pagar-deuda]').forEach(b=>b.onclick=()=>{
      const d=DB.deudas.find(x=>x.id===Number(b.dataset.notificarPagarDeuda)),payload=d&&payloadEnvioParaNotificarDeuda(d);
      if(payload)enviarEntregaAMensajero(payload,refresh,d.id);
    });
    el.querySelectorAll('[data-pagar-grupo-trabajador]').forEach(b=>b.onclick=()=>pagarGrupoPagarATrabajador(Number(b.dataset.pagarGrupoTrabajador),refresh));
    el.querySelectorAll('.list-item').forEach(li=>{
      if(li.dataset.toggleGrupoPagar)return;
      li.onclick = ()=> li.dataset.grupoId
        ? openDeudaGrupoDetallePorId(Number(li.dataset.grupoId),refresh,li.dataset.estadoGrupo||'pendiente')
        : openDeudaDetalle(Number(li.dataset.id),refresh);
    });
  }
  document.querySelectorAll('#deudas-tabs .tab').forEach(t=>{
    t.onclick = ()=>{
      deudasTab = t.dataset.v;
      renderDeudas(content);
    };
  });
  document.querySelectorAll('#deudas-orden .chip').forEach(c=>{
    c.onclick = ()=>{
      if(deudasOrden !== c.dataset.v){paginacion.deudas_historial.actual=1;paginacion.deudas_pagar.actual=1;} // cambiar el orden vuelve a la página 1
      deudasOrden = c.dataset.v;
      document.querySelectorAll('#deudas-orden .chip').forEach(x=>x.classList.remove('active'));
      c.classList.add('active');
      refresh();
    };
  });
  const fab = document.getElementById('fab-add-deuda');
  if(fab) fab.onclick = ()=> openDeudaForm(deudasTab, refresh);
  refresh();
  actualizarFabEnvio(); // la pestaña Historial no tiene botón "+"
}

function estadoBadgeHtml(estado){
  if(estado==='pendiente') return `<span class="badge badge-gold">Pendiente</span>`;
  if(estado==='pagado') return `<span class="badge badge-teal">Pagado</span>`;
  if(estado==='cobrado') return `<span class="badge badge-teal">Cobrado</span>`;
  return '';
}

function deudaDescuentaAlPagar(d){
  if(d.pagada_desde_fondo_trabajador)return false;
  if(d.fondo_exceso_trabajador&&d.origen!=='envio'&&!d.fondo_sin_saldo_al_crear)return true;
  if(d.origen==='envio'){
    const envio=DB.envios.find(e=>e.id===d.origen_id);
    return deudaEnvioDescuentaBalance(d,envio);
  }
  if(d.origen==='compra') return true;
  return !!d.afecta_balance;
}
function afectaBalanceBadgeHtml(d){
  if(d.tipo!=='pagar_a') return '';
  return deudaDescuentaAlPagar(d)
    ? `<span class="badge badge-descuenta">Descontar al pagar</span>`
    : `<span class="badge badge-no-descuenta">No descontar al pagar</span>`;
}
function deudaRowHtml(d){
  if(d&&d.esGrupoPagarA)return deudaFilaTrabajadorHtml(d);
  if(d && d.esGrupoVirtual){
    return `
      <div class="list-item" data-grupo-id="${d.items[0]?.id??''}">
        <div class="avatar">🤝</div>
        <div class="li-main">
          <div class="li-title">${escapeHtml(nombreGrupoMeDeben(d))}</div>
          <div class="li-sub">${conteoGrupoMeDeben(d)} · ${escapeDivisa(d.divisa)}${d.identidad_no_verificada?' · ⚠️ Identidad no verificada':''}</div>
        </div>
        <div class="li-trail">
          <div class="li-amount">${fmtMoney(d.monto)} ${escapeDivisa(d.divisa)}</div>
          <div style="margin-top:4px;">${estadoBadgeHtml('pendiente')}</div>
          <div style="margin-top:4px;">${etiquetaTipoGrupoMeDeben(d)}</div>
          ${d.tipo_me_deben===MEDEBEN_PRESTAMO?'<div style="margin-top:4px;"><span class="badge badge-descuenta">Descontar al pagar</span></div>':''}
        </div>
      </div>`;
  }
  return `
    <div class="list-item" data-id="${d.id}">
      <div class="avatar">${d.tipo==='pagar_a'?'💸':'🤝'}</div>
      <div class="li-main">
        <div class="li-title">${escapeHtml(textoDivisasVisibles(d.persona))}</div>
        <div class="li-sub">${fmtDateShort(d.fecha)}</div>
      </div>
      <div class="li-trail">
        <div class="li-amount ${d.tipo==='pagar_a'?'neg':''}">${fmtMoney(d.monto)} ${escapeDivisa(d.divisa)}</div>
        <div style="margin-top:4px;">${estadoBadgeHtml(d.estado)}</div>
        <div style="margin-top:4px;">${d.tipo==='pagar_a' ? afectaBalanceBadgeHtml(d) : meDebenBadgeHtml(d)}</div>
      </div>
    </div>`;
}
function deudaHistorialRowHtml(d){
  if(d && d.esGrupoVirtual){
    const cierre=Math.max(...d.items.map(x=>Number(x.fecha_cierre||0)));
    return `<div class="list-item" data-grupo-id="${d.items[0]?.id??''}" data-estado-grupo="cobrado"><div class="avatar">🤝</div><div class="li-main"><div class="li-title">${escapeHtml(nombreGrupoMeDeben(d))}</div><div class="li-sub">${conteoGrupoMeDeben(d)} · ${escapeDivisa(d.divisa)} · Cobrado el ${fmtDateShort(cierre)}${d.identidad_no_verificada?' · ⚠️ Identidad no verificada':''}</div></div><div class="li-trail"><div class="li-amount">${fmtMoney(d.monto)} ${escapeDivisa(d.divisa)}</div><div style="margin-top:4px;">${estadoBadgeHtml('cobrado')}</div><div style="margin-top:4px;">${etiquetaTipoGrupoMeDeben(d)}</div>${d.tipo_me_deben===MEDEBEN_PRESTAMO?'<div style="margin-top:4px;"><span class="badge badge-descuenta">Descontar al pagar</span></div>':''}</div></div>`;
  }
  const esMeDeben = d.tipo==='me_deben';
  return `
    <div class="list-item" data-id="${d.id}">
      <div class="avatar">${esMeDeben?'🤝':'💸'}</div>
      <div class="li-main">
        <div class="li-title">${escapeHtml(textoDivisasVisibles(d.persona))}</div>
        <div class="li-sub">${esMeDeben?'Cobrado':'Pagado'} el ${fmtDateShort(d.fecha_cierre)} · Registrado ${fmtDateShort(d.fecha)}</div>
      </div>
      <div class="li-trail">
        <div class="li-amount ${d.tipo==='pagar_a'?'neg':''}">${fmtMoney(d.monto)} ${escapeDivisa(d.divisa)}</div>
        <div style="margin-top:4px;">${estadoBadgeHtml(d.estado)}</div>
        <div style="margin-top:4px;">${d.tipo==='pagar_a' ? afectaBalanceBadgeHtml(d) : meDebenBadgeHtml(d)}</div>
      </div>
    </div>`;
}

function openDeudaForm(tipo, onSaved){
  const esMeDeben = tipo==='me_deben';
  let compradorManual=null;
  openModal(`
    <div class="modal-title">${esMeDeben ? 'Nuevo registro — Me deben' : 'Nueva deuda — Pagar a'}</div>
    <label class="field-label">Persona / Entidad *</label>
    <input type="text" id="df-persona" maxlength="100" placeholder="Nombre de la persona o entidad">
    ${esMeDeben?`<label class="field-label">Negocio con (opcional)</label><div id="df-comprador-wrap"><button type="button" class="picker" id="df-comprador-picker">Seleccionar Negocio con</button></div>`:''}
    <label class="field-label">Monto *</label>
    <input type="number" inputmode="decimal" step="0.01" id="df-monto" placeholder="0.00">
    <label class="field-label">Divisa *</label>
    <select id="df-divisa" class="picker">${divisaOptionsHtml('')}</select>
    <label class="field-label">Fecha *</label>
    <input type="date" id="df-fecha" value="${fechaLocalISO()}">
    ${esMeDeben ? `
      <label class="field-label">Tipo de registro</label>
      <div class="pill-row" id="df-afecta">
        <div class="pill active" data-v="0">Informativo</div>
        <div class="pill" data-v="1">Préstamo</div>
        <div class="pill" data-v="2">Sumar al cobrar</div>
      </div>
      <div class="hint" id="df-afecta-hint">Informativo: no afecta el balance. Préstamo: resta el monto ahora y lo vuelve a sumar al cobrar. Sumar al cobrar: no afecta ahora, pero suma el monto al balance general cuando lo marque como cobrado.</div>
    ` : `
      <label class="field-label">Descontar del balance general al pagar</label>
      <div class="pill-row" id="df-afecta">
        <div class="pill active" data-v="0">No</div>
        <div class="pill" data-v="1">Sí</div>
      </div>
      <div class="hint">Si activa esta opción, el monto no se resta ahora — se resta cuando marque este registro como "Pagado".</div>
    `}
    <label class="field-label">Nota</label>
    <textarea id="df-nota" maxlength="500" placeholder="Opcional"></textarea>
    <div class="modal-actions">
      <button class="btn btn-outline btn-block" id="df-cancel">Cancelar</button>
      <button class="btn btn-primary btn-block" id="df-save">Guardar</button>
    </div>
  `);
  bindAddOnSelect(document.getElementById('df-divisa'), addDivisa, divisaOptionsHtml);
  if(esMeDeben){
    const picker=document.getElementById('df-comprador-picker');
    picker.onclick=()=>openSelectorComprador(c=>{
      compradorManual=c;
      document.getElementById('df-persona').value=nombreCompradorParaMostrar(c);
      const wrap=document.getElementById('df-comprador-wrap');
      wrap.innerHTML=`<div style="display:flex;gap:8px;"><button type="button" class="picker" style="flex:1" id="df-comprador-picker">${escapeHtml(nombreCompradorParaMostrar(c))}</button><button type="button" class="btn btn-outline" id="df-comprador-clear">Quitar</button></div>`;
      document.getElementById('df-comprador-picker').onclick=()=>openSelectorComprador(n=>{compradorManual=n;document.getElementById('df-persona').value=nombreCompradorParaMostrar(n);document.getElementById('df-comprador-picker').textContent=nombreCompradorParaMostrar(n);});
      document.getElementById('df-comprador-clear').onclick=()=>{compradorManual=null;wrap.innerHTML='<button type="button" class="picker" id="df-comprador-picker">Seleccionar comprador</button>';document.getElementById('df-comprador-picker').onclick=()=>openSelectorComprador(n=>{compradorManual=n;document.getElementById('df-persona').value=nombreCompradorParaMostrar(n);document.getElementById('df-comprador-picker').textContent=nombreCompradorParaMostrar(n);});};
    });
  }
  let afectaBalance = 0;
  document.querySelectorAll('#df-afecta .pill').forEach(p=>{
    p.onclick = ()=>{
      document.querySelectorAll('#df-afecta .pill').forEach(x=>x.classList.remove('active'));
      p.classList.add('active');
      afectaBalance = Number(p.dataset.v);
    };
  });
  document.getElementById('df-cancel').onclick = closeModal;
  document.getElementById('df-save').onclick = ()=>{
    const persona = document.getElementById('df-persona').value.trim();
    const monto = parseFloat(document.getElementById('df-monto').value);
    const divisa = document.getElementById('df-divisa').value;
    const fechaVal = document.getElementById('df-fecha').value;
    const nota = document.getElementById('df-nota').value.trim();
    if(!persona || !monto || !divisa || divisa==='__add__' || !fechaVal){
      toast('Todos los campos obligatorios deben estar llenos.'); return;
    }
    const ahora = Date.now();
    const deuda = {
      id: nextId('deudas'), tipo, persona, monto, divisa,
      fecha: fechaInputAInicioDeDiaLocal(fechaVal),
      creado_en: ahora,
      afecta_balance: esMeDeben ? (afectaBalance===MEDEBEN_PRESTAMO ? 1 : 0) : afectaBalance,
      estado: 'pendiente', fecha_cierre: null, nota,
      origen: null, origen_id: null
    };
    if(esMeDeben){
      deuda.tipo_me_deben = afectaBalance;
      const compradorAsignado=compradorManual || (DB.compradores||[]).find(c=>normalizarTexto(c.nombre)===normalizarTexto(persona)) || null;
      if(compradorAsignado){deuda.persona=compradorAsignado.nombre;Object.assign(deuda,compradorSnapshot(compradorAsignado));}
    }
    DB.deudas.push(deuda);
    if(esMeDeben && meDebenRestaAlCrear(deuda)){
      adjustBalance(divisa, -monto);
    }
    save(); closeModal();
    toast(esMeDeben ? 'Registro guardado' : 'Deuda guardada');
    onSaved && onSaved();
  };
}

function deudaEsManualPendiente(d){
  return !!d && d.origen===null && d.estado==='pendiente';
}

function openDeudaEditModal(id,onSaved){
  const d=DB.deudas.find(x=>x.id===id);
  if(!deudaEsManualPendiente(d)){toast('Solo se pueden editar deudas manuales pendientes.');return;}
  const esMeDeben=d.tipo==='me_deben';
  let compradorManual=esMeDeben
    ? ((DB.compradores||[]).find(c=>String(c.id)===String(d.comprador_id)) ||
       (DB.compradores||[]).find(c=>normalizarTexto(c.nombre)===normalizarTexto(d.comprador_nombre||d.persona||'')) || null)
    : null;
  let afectaBalance=esMeDeben?meDebenTipo(d):(d.afecta_balance?1:0);
  openModal(`
    <div class="modal-title">${esMeDeben?'Editar registro — Me deben':'Editar deuda — Pagar a'}</div>
    <label class="field-label">Persona / Entidad *</label>
    <input type="text" id="de-persona" maxlength="100" value="${escapeHtml(esMeDeben&&compradorManual?nombreCompradorParaMostrar(compradorManual):(d.persona||''))}" placeholder="Nombre de la persona o entidad">
    ${esMeDeben?'<label class="field-label">Comprador (opcional)</label><div id="de-comprador-wrap"></div>':''}
    <label class="field-label">Monto *</label>
    <input type="number" inputmode="decimal" step="0.01" id="de-monto" value="${escapeHtml(String(d.monto??''))}" placeholder="0.00">
    <label class="field-label">Divisa *</label>
    <select id="de-divisa" class="picker">${divisaOptionsHtml(d.divisa||'')}</select>
    <label class="field-label">Fecha *</label>
    <input type="date" id="de-fecha" value="${fechaLocalISO(d.fecha)}">
    ${esMeDeben?`
      <label class="field-label">Tipo de registro</label>
      <div class="pill-row" id="de-afecta">
        <div class="pill ${afectaBalance===MEDEBEN_INFORMATIVO?'active':''}" data-v="0">Informativo</div>
        <div class="pill ${afectaBalance===MEDEBEN_PRESTAMO?'active':''}" data-v="1">Préstamo</div>
        <div class="pill ${afectaBalance===MEDEBEN_SUMAR_AL_COBRAR?'active':''}" data-v="2">Sumar al cobrar</div>
      </div>
      <div class="hint">Informativo: no modifica el balance. Préstamo: resta al registrarse y devuelve al cobrar. Sumar al cobrar: suma al marcar como cobrado.</div>
    `:`
      <label class="field-label">Descontar del balance general al pagar</label>
      <div class="pill-row" id="de-afecta">
        <div class="pill ${afectaBalance===0?'active':''}" data-v="0">No</div>
        <div class="pill ${afectaBalance===1?'active':''}" data-v="1">Sí</div>
      </div>
      <div class="hint">Si activa esta opción, el monto se resta cuando marque el registro como pagado.</div>
    `}
    <label class="field-label">Nota</label>
    <textarea id="de-nota" maxlength="500" placeholder="Opcional">${escapeHtml(d.nota||'')}</textarea>
    <div class="modal-actions">
      <button class="btn btn-outline btn-block" id="de-cancel">Cancelar</button>
      <button class="btn btn-primary btn-block" id="de-save">Guardar cambios</button>
    </div>
  `);
  bindAddOnSelect(document.getElementById('de-divisa'),addDivisa,divisaOptionsHtml);
  if(esMeDeben){
    const wrap=document.getElementById('de-comprador-wrap');
    function pintarComprador(){
      wrap.innerHTML=compradorManual
        ? `<div style="display:flex;gap:8px;"><button type="button" class="picker" style="flex:1" id="de-comprador-picker">${escapeHtml(nombreCompradorParaMostrar(compradorManual))}</button><button type="button" class="btn btn-outline" id="de-comprador-clear">Quitar</button></div>`
        : '<button type="button" class="picker" id="de-comprador-picker">Seleccionar comprador</button>';
      document.getElementById('de-comprador-picker').onclick=()=>openSelectorComprador(c=>{compradorManual=c;document.getElementById('de-persona').value=nombreCompradorParaMostrar(c);pintarComprador();});
      const quitar=document.getElementById('de-comprador-clear');
      if(quitar)quitar.onclick=()=>{compradorManual=null;pintarComprador();};
    }
    pintarComprador();
  }
  document.querySelectorAll('#de-afecta .pill').forEach(p=>{
    p.onclick=()=>{
      document.querySelectorAll('#de-afecta .pill').forEach(x=>x.classList.remove('active'));
      p.classList.add('active');afectaBalance=Number(p.dataset.v);
    };
  });
  document.getElementById('de-cancel').onclick=closeModal;
  document.getElementById('de-save').onclick=()=>{
    const persona=document.getElementById('de-persona').value.trim();
    const monto=Number(document.getElementById('de-monto').value);
    const divisa=document.getElementById('de-divisa').value;
    const fechaVal=document.getElementById('de-fecha').value;
    const nota=document.getElementById('de-nota').value.trim();
    if(!persona||!Number.isFinite(monto)||monto<=0||!divisa||divisa==='__add__'||!fechaVal){
      toast('Revise la persona, el monto, la divisa y la fecha.');return;
    }
    // Revertir únicamente el efecto que ya había producido el préstamo original.
    if(esMeDeben&&meDebenRestaAlCrear(d))adjustBalance(d.divisa,Number(d.monto||0));
    d.persona=persona;d.monto=monto;d.divisa=divisa;
    d.fecha=fechaInputAInicioDeDiaLocal(fechaVal);d.nota=nota;
    d.origen=null;d.origen_id=null;
    if(esMeDeben){
      d.tipo_me_deben=afectaBalance;
      d.afecta_balance=afectaBalance===MEDEBEN_PRESTAMO?1:0;
      const compradorAsignado=(compradorManual&&
        [compradorManual.nombre,nombreCompradorParaMostrar(compradorManual)].some(n=>normalizarTexto(n)===normalizarTexto(persona)))
        ? compradorManual
        : (DB.compradores||[]).find(c=>normalizarTexto(c.nombre)===normalizarTexto(persona)&&c.activo) || null;
      ['comprador_id','comprador_nombre','comprador_nombre_completo','comprador_telefono','comprador_direccion'].forEach(k=>delete d[k]);
      if(compradorAsignado){
        d.persona=compradorAsignado.nombre;
        Object.assign(d,compradorSnapshot(compradorAsignado));
      }
      if(meDebenRestaAlCrear(d))adjustBalance(d.divisa,-d.monto);
    }else{
      d.afecta_balance=afectaBalance?1:0;
    }
    save();closeModal();toast('Deuda actualizada');onSaved&&onSaved();
  };
}

function openAsignarEntregaManual(deudaId,envioId,onChange){
  const deuda=DB.deudas.find(x=>x.id===deudaId);
  const envio=DB.envios.find(x=>x.id===envioId);
  if(!deuda||!envio)return;
  const entregas=obtenerEntregasEnvio(envio);
  if(!entregas.length){alertDialog('Sin entregas','Este envío no tiene entregas disponibles para asignar.');return;}
  openModal(`
    <div class="modal-title">Asignar entrega correcta</div>
    <div class="modal-msg">Seleccione manualmente cuál de estas entregas corresponde a esta deuda. La asociación se guardará por identificador y no volverá a depender del nombre.</div>
    <div id="dd-split-options">
      ${entregas.map((x,i)=>`<button type="button" class="list-item" data-asignar-split="${escapeHtml(String(x.id))}" style="width:100%;text-align:left;border:0;background:transparent;">
        <span class="avatar">${i+1}</span><span class="li-main"><span class="li-title">${escapeHtml(x.destinatario_nombre||'Sin destinatario')}</span><span class="li-sub">${fmtMoney(x.cantidad)} ${escapeDivisa(x.divisa)}</span></span>
      </button>`).join('')}
    </div>
    <div class="modal-actions"><button class="btn btn-outline btn-block" id="dd-split-cancel">Cancelar</button></div>
  `);
  document.getElementById('dd-split-cancel').onclick=closeModal;
  document.querySelectorAll('[data-asignar-split]').forEach(btn=>btn.onclick=()=>{
    const split=entregas.find(x=>String(x.id)===String(btn.dataset.asignarSplit));
    if(!split)return;
    closeModal();
    const coincide=Number(split.cantidad)===Number(deuda.monto)&&mismasDivisas(split.divisa,deuda.divisa);
    const aviso=coincide
      ? `¿Confirmar que esta deuda corresponde a «${escapeHtml(split.destinatario_nombre||'Sin destinatario')}» por ${fmtMoney(split.cantidad)} ${escapeDivisa(split.divisa)}?`
      : `La deuda tiene ${fmtMoney(deuda.monto)} ${escapeDivisa(deuda.divisa)}, pero la entrega seleccionada es ${fmtMoney(split.cantidad)} ${escapeDivisa(split.divisa)}. ¿Asignarla de todos modos? Revise los datos antes de continuar.`;
    confirmDialog(aviso,()=>{
      deuda.origen_detalle_id=split.id;
      deuda.persona=personaDeudaEnvio(envio,split);
      save();
      toast('Entrega asociada correctamente');
      openDeudaDetalle(deuda.id,onChange);
    },{okLabel:'Asignar',cancelLabel:'Cancelar',danger:false});
  });
}

function procesarPagoDesdeFondoTrabajador(d,t,onChange){
  const envio=d.origen==='envio'?DB.envios.find(x=>x.id===d.origen_id):null;
  if(envio&&deudaEnvioEntregaAmbigua(d,envio)){
    alertDialog('Pago bloqueado','No se puede pagar esta deuda desde el fondo porque su entrega no está identificada. Use «Asignar entrega correcta» y vuelva a intentarlo.');return;
  }
  const importe=round2(Number(d.monto)||0),disponible=fondoTrabajadorDisponible(t,d.divisa);
  const cubierto=round2(Math.min(disponible,importe)),faltante=round2(importe-cubierto);
  if(cubierto<=0){toast('El fondo ya no tiene saldo suficiente.');onChange&&onChange();return;}
  t.fondo[d.divisa]=round2(disponible-cubierto);
  // Cada pago antiguo queda vinculado a su propia deuda, nunca al envío
  // completo: un envío puede tener varios splits y pagos independientes.
  registrarHistorialFondoTrabajador(t,'pagar_deuda_antigua',d.divisa,cubierto,
    faltante>0?'Fondo aplicado al pago; resto creado como Pagar a':'Deuda antigua pagada con fondo',d.id);
  d.fondo_pago_monto=cubierto;d.fondo_pago_faltante=faltante;
  d.estado='pagado';d.fecha_cierre=Date.now();d.pagada_desde_fondo_trabajador=true;
  if(faltante>0){
    DB.deudas.push({id:nextId('deudas'),tipo:'pagar_a',persona:'Faltante de '+d.persona,monto:faltante,divisa:d.divisa,
      fecha:Date.now(),creado_en:Date.now(),afecta_balance:1,estado:'pendiente',fecha_cierre:null,
      nota:'Faltante de deuda anterior cubierta parcialmente con fondo ('+d.id+')',
      origen:'fondo_trabajador_exceso',origen_id:d.id,trabajador_id:t.id,fondo_exceso_trabajador:true,
      fondo_sin_saldo_al_crear:false,fondo_sin_saldo_divisa:d.divisa,fondo_cubierto_al_crear:0,fondo_sin_saldo_trabajador_id:t.id});
  }
  save();closeModal();toast(faltante>0?'Deuda pagada con fondo; el faltante quedó en Pagar a':'Deuda pagada con fondo');
  onChange&&onChange();
  if(envio&&faltante===0){
    const payload=payloadEnvioParaNotificarDeuda(d);
    if(payload)ofrecerNotificarWhatsApp(payload,d.fecha_cierre);
  }
}

function openDeudaDetalle(id, onChange){
  const d = DB.deudas.find(x=>x.id===id);
  if(!d) return;
  const esMeDeben = d.tipo==='me_deben';
  const compradorDetalle=esMeDeben && (d.comprador_id!=null||d.comprador_nombre||d.comprador_nombre_completo)
    ? deudaCompradorDatos(d) : null;
  const nombreCompradorDetalle=nombreCompradorParaMostrar(compradorDetalle);
  const personaEsComprador=!!nombreCompradorDetalle &&
    [compradorDetalle.nombre,nombreCompradorDetalle].some(n=>normalizarTexto(d.persona)===normalizarTexto(n));
  const personaDetalle=personaEsComprador?nombreCompradorDetalle:d.persona;
  // Datos de entrega (Menú Entregas): solo en deudas que vienen de un envío.
  const envioDeuda = (!esMeDeben && d.origen==='envio') ? DB.envios.find(x=>x.id===d.origen_id) : null;
  const resolucionEntrega = envioDeuda ? resolverEntregaEnvioDeDeuda(d,envioDeuda) : null;
  const splitDeuda = resolucionEntrega?.entrega || null;
  const entregaAmbigua = resolucionEntrega?.estado==='ambigua';
  const envioParaMensajero = envioDeuda && splitDeuda ? {
    ...envioDeuda, split_id:splitDeuda.id, cantidad_pagada:splitDeuda.cantidad, divisa_entrega:splitDeuda.divisa,
    destinatario_id:splitDeuda.destinatario_id, destinatario_nombre:splitDeuda.destinatario_nombre,
    mensajero_notificado_id:splitDeuda.mensajero_notificado_id,
    mensajero_notificado_nombre:splitDeuda.mensajero_notificado_nombre,
    mensajero_notificado_fecha:splitDeuda.mensajero_notificado_fecha
  } : envioDeuda;
  const puedeEnviarDeudaManualAMensajero = !esMeDeben && d.tipo==='pagar_a' && d.origen===null && d.estado==='pendiente';
  const puedeEnviarAMensajero = (!entregaAmbigua && !!envioParaMensajero && d.estado==='pendiente' && !!destinatarioActivoDeEnvio(envioParaMensajero)) || puedeEnviarDeudaManualAMensajero;
  openModal(`
    <div class="modal-title">${esMeDeben?'Me deben':'Pagar a'} — ${escapeHtml(textoDivisasVisibles(personaDetalle))}</div>
    <div class="card" style="box-shadow:none;border:1px solid var(--line-main);padding:12px;margin-top:8px;">
      <div class="sumrow"><span class="k">Persona / Entidad</span><span class="v">${escapeHtml(textoDivisasVisibles(personaDetalle))}</span></div>
      ${nombreCompradorDetalle && !personaEsComprador ? `<div class="sumrow"><span class="k">Negocio con</span><span class="v">${escapeHtml(nombreCompradorDetalle)}</span></div>` : ''}
      <div class="sumrow"><span class="k">${d.pagada_desde_fondo_trabajador?"Monto original":"Monto"}</span><span class="v">${fmtMoney(d.monto)} ${escapeDivisa(d.divisa)}</span></div>
      ${d.pagada_desde_fondo_trabajador?`<div class="sumrow"><span class="k">Cubierto con fondo</span><span class="v">${fmtMoney(d.fondo_pago_monto||0)} ${escapeDivisa(d.divisa)}</span></div>${Number(d.fondo_pago_faltante||0)>0?`<div class="sumrow"><span class="k">Faltante en otra deuda</span><span class="v">${fmtMoney(d.fondo_pago_faltante)} ${escapeDivisa(d.divisa)}</span></div>`:""}`:""}
      <div class="sumrow"><span class="k">Fecha del registro</span><span class="v">${fmtDateShort(d.fecha)}</span></div>
      <div class="sumrow"><span class="k">Etiqueta</span><span class="v">${esMeDeben ? meDebenBadgeHtml(d) : afectaBalanceBadgeHtml(d)}</span></div>
      <div class="sumrow"><span class="k">Estado</span><span class="v">${estadoBadgeHtml(d.estado)}</span></div>
      ${d.fecha_cierre ? `<div class="sumrow"><span class="k">${esMeDeben?'Fecha de cobro':'Fecha de pago'}</span><span class="v">${fmtDate(d.fecha_cierre)}</span></div>` : ''}
      ${envioDeuda ? `<div class="sumrow"><span class="k">${envioDeuda.trabajador_id?'Trabajador':'Cliente'}</span><span class="v">${escapeHtml(entityNameForEnvio(envioDeuda))}</span></div>` : ''}
      ${d.tarifa_mensajero ? `<div class="sumrow"><span class="k">Tarifa mensajero</span><span class="v">-${fmtMoney(d.tarifa_mensajero.monto)} ${escapeDivisa(d.tarifa_mensajero.divisa)} (${escapeHtml(d.tarifa_mensajero.mensajero_nombre||'')})</span></div>` : ''}
      ${envioParaMensajero && envioParaMensajero.destinatario_id!=null ? `<div class="sumrow"><span class="k">Destinatario</span><span class="v">${escapeHtml(destinatarioNombreDeEnvio(envioParaMensajero))}</span></div>` : ''}
      ${envioParaMensajero ? `<div class="sumrow" id="dd-mensajero-row" style="${envioParaMensajero.mensajero_notificado_fecha?'':'display:none;'}"><span class="k">Mensajero notificado</span><span class="v" id="dd-mensajero">${escapeHtml(mensajeroNotificadoTexto(envioParaMensajero))}</span></div>` : (!esMeDeben && d.tipo==='pagar_a' && d.origen===null ? `<div class="sumrow" id="dd-mensajero-row" style="${d.mensajero_notificado_fecha?'':'display:none;'}"><span class="k">Mensajero notificado</span><span class="v" id="dd-mensajero">${escapeHtml(mensajeroNotificadoTexto(d))}</span></div>` : '')}
      ${entregaAmbigua?'<div class="hint" style="margin:10px 0;">⚠️ Esta deuda antigua no tiene una entrega identificable. No se permitirá pagarla, eliminarla ni notificar al mensajero hasta que se asigne manualmente el split correcto.</div>':''}
      <div class="sumrow"><span class="k">Nota</span><span class="v">${escapeHtml(d.nota || 'Sin nota')}</span></div>
    </div>
    ${entregaAmbigua ? '<div class="modal-actions"><button class="btn btn-primary btn-block" id="dd-asignar-split">🔗 Asignar entrega correcta</button></div>' : ''}
    ${puedeEnviarAMensajero ? `<div class="modal-actions"><button class="btn btn-primary btn-block" id="dd-mensajero-btn">📤 Enviar al mensajero</button></div>` : ''}
    <div class="modal-actions" id="dd-actions-top"></div>
    <div class="modal-actions" id="dd-actions-bottom"></div>
  `);
  const actionsTop = document.getElementById('dd-actions-top');
  const actionsBottom = document.getElementById('dd-actions-bottom');
  actionsTop.innerHTML = `
    <button class="btn btn-outline btn-block" id="dd-aceptar">✅ Aceptar</button>
    ${deudaEsManualPendiente(d)?'<button class="btn btn-primary btn-block" id="dd-edit">✏️ Editar</button>':''}
    <button class="btn btn-danger btn-block" id="dd-del">Eliminar</button>
  `;
  if(d.estado==='pendiente' && !entregaAmbigua){
    actionsBottom.innerHTML = `<button class="btn btn-gold btn-block" id="dd-cerrar">${esMeDeben?'Marcar como cobrado':'Marcar como pagado'}</button>`;
  }
  document.getElementById('dd-aceptar').onclick = volverDesdeDetalleMovimiento;
  const editarBtn=document.getElementById('dd-edit');
  // Tras editar se CIERRA este detalle antes de abrir el actualizado. Si se
  // apilaba uno nuevo encima, ambos tenían los mismos ids y los botones
  // (Cobrar, Eliminar, Editar) quedaban conectados al detalle oculto.
  if(editarBtn)editarBtn.onclick=()=>openDeudaEditModal(d.id,()=>{closeModal();onChange&&onChange();openDeudaDetalle(d.id,onChange);});
  const asignarSplitBtn=document.getElementById('dd-asignar-split');
  if(asignarSplitBtn)asignarSplitBtn.onclick=()=>{closeModal();openAsignarEntregaManual(d.id,envioDeuda.id,onChange);};
  const mensajeroBtn = document.getElementById('dd-mensajero-btn');
  if(mensajeroBtn) mensajeroBtn.onclick = ()=>{
    const actualizarFila=datos=>{
      const fila=document.getElementById('dd-mensajero-row'),txt=document.getElementById('dd-mensajero');
      if(fila&&txt){txt.textContent=mensajeroNotificadoTexto(datos);fila.style.display='';}
    };
    if(envioParaMensajero) enviarEntregaAMensajero(envioParaMensajero,()=>actualizarFila(envioParaMensajero),d.id);
    else enviarDeudaManualAMensajero(d,()=>actualizarFila(d));
  };

  let omitirPreguntaFondo=false;
  const cerrarBtn = document.getElementById('dd-cerrar');
  if(cerrarBtn){
    cerrarBtn.onclick = ()=>{
      if(!esMeDeben){
        const envioOrigen = d.origen==='envio' ? DB.envios.find(x=>x.id===d.origen_id) : null;
        if(envioOrigen && deudaEnvioEntregaAmbigua(d,envioOrigen)){
          alertDialog('Pago bloqueado','No se puede marcar esta deuda como pagada porque su entrega no está identificada. Use «Asignar entrega correcta» y vuelva a intentarlo.');
          return;
        }
        const trabajadorFondo=trabajadorPorDeudaPagarA(d);
        if(!omitirPreguntaFondo&&deudaPuedeDescontarseDeFondo(d,trabajadorFondo)){
          openModal('<div class="modal-title">¿Descontar de su fondo?</div>'+ 
            '<div class="modal-msg">Esta deuda es anterior a la entrega de fondos a '+escapeHtml(trabajadorFondo.nombre)+'. ¿Desea descontar '+fmtMoney(d.monto)+' '+escapeDivisa(d.divisa)+' de su fondo?</div>'+ 
            '<div class="modal-actions"><button class="btn btn-outline btn-block" id="dd-fondo-no">No, pagar del balance</button>'+ 
            '<button class="btn btn-primary btn-block" id="dd-fondo-si">Sí, descontar del fondo</button></div>');
          document.getElementById('dd-fondo-no').onclick=()=>{closeModal();omitirPreguntaFondo=true;cerrarBtn.onclick();omitirPreguntaFondo=false;};
          document.getElementById('dd-fondo-si').onclick=()=>{closeModal();procesarPagoDesdeFondoTrabajador(d,trabajadorFondo,onChange);};
          return;
        }
        if(envioOrigen){
          // La ganancia de este envío ya se sumó al balance cuando se
          // registró (ver applyEnvioBalance, CASO 2). Marcar la deuda
          // como pagada es solo un registro de que la entrega ya se
          // hizo:
          //  - Si la divisa entregada y la divisa de la ganancia son
          //    LA MISMA, no se toca el balance (la ganancia ya
          //    representa el efecto neto completo de la operación).
          //  - Si son divisas DISTINTAS, sí hay que restar la entrega
          //    de su propia divisa, porque esa salida de dinero nunca
          //    se había registrado (la ganancia se sumó en otra divisa).
          const descuentaAlPagar=deudaEnvioDescuentaBalance(d,envioOrigen);
          const msg = descuentaAlPagar
            ? `Confirmar entrega de ${fmtMoney(d.monto)} ${escapeDivisa(d.divisa)} a ${escapeHtml(textoDivisasVisibles(d.persona))}? Esta acción RESTARÁ el monto de esta entrega del balance general.`
            : `Confirmar entrega de ${fmtMoney(d.monto)} ${escapeDivisa(d.divisa)} a ${escapeHtml(textoDivisasVisibles(d.persona))}? La ganancia de este envío ya fue reconocida en esta divisa, así que esta acción NO modificará el balance general.`;
          const msgTarifa=textoTarifaPrevista(d,envioOrigen);
          confirmDialog(msg+msgTarifa, ()=>{
            d.estado = 'pagado'; d.fecha_cierre = Date.now();
            if(descuentaAlPagar) adjustBalance(d.divisa,-Number(d.monto||0));
            const tarifa=aplicarTarifaMensajeroAlPagar(d,envioOrigen);
            save(); closeModal(); toast('Envío marcado como pagado — pasó al Historial'); onChange && onChange();
            // El pago ya quedó guardado; ahora solo se OFRECE avisar (cliente o trabajador).
            const entregaNotificada=entregaEnvioDeDeuda(d,envioOrigen);
            const envioNotificacion=entregaNotificada?{...envioOrigen,split_id:entregaNotificada.id,
              cantidad_pagada:entregaNotificada.cantidad,divisa_entrega:entregaNotificada.divisa,
              destinatario_id:entregaNotificada.destinatario_id,destinatario_nombre:entregaNotificada.destinatario_nombre}:envioOrigen;
            const ofrecerAviso=()=>ofrecerNotificarWhatsApp(envioNotificacion,d.fecha_cierre);
            // La deuda ya quedó pagada; si la tarifa no se pudo descontar se
            // avisa y después se ofrece WhatsApp.
            if(tarifa.estado==='sin_divisa')avisarTarifaSinDivisa(tarifa.mensajero,ofrecerAviso);else ofrecerAviso();
          }, {okLabel:'Confirmar', cancelLabel:'Cancelar', danger:false});
          return;
        }
        const restaAlPagar = d.afecta_balance || d.origen==='compra';
        const msg = restaAlPagar
          ? `Confirmar pago de ${fmtMoney(d.monto)} ${escapeDivisa(d.divisa)} a ${escapeHtml(textoDivisasVisibles(d.persona))}? Esta acción RESTARÁ ${fmtMoney(d.monto)} ${escapeDivisa(d.divisa)} del balance general.`
          : `Confirmar pago de ${fmtMoney(d.monto)} ${escapeDivisa(d.divisa)} a ${escapeHtml(textoDivisasVisibles(d.persona))}?`;
        confirmDialog(msg+textoTarifaPrevista(d), ()=>{
          d.estado = 'pagado'; d.fecha_cierre = Date.now();
          if(restaAlPagar) adjustBalance(d.divisa, -d.monto);
          const tarifa=aplicarTarifaMensajeroAlPagar(d);
          save(); closeModal(); toast('Deuda marcada como pagada — pasó al Historial'); onChange && onChange();
          if(tarifa.estado==='sin_divisa')avisarTarifaSinDivisa(tarifa.mensajero);
        }, {okLabel:'Confirmar', cancelLabel:'Cancelar', danger:false});
      } else if(meDebenSumaAlCobrar(d)){
        confirmDialog(`Confirmar cobro de ${fmtMoney(d.monto)} ${escapeDivisa(d.divisa)} de ${escapeHtml(textoDivisasVisibles(d.persona))}? Esta acción SUMARÁ ${fmtMoney(d.monto)} ${escapeDivisa(d.divisa)} al balance general.${textoTarifaPrevista(d)}`, ()=>{
          d.estado = 'cobrado'; d.fecha_cierre = Date.now();
          adjustBalance(d.divisa, d.monto);
          const tarifa=aplicarTarifaMensajeroAlPagar(d);
          save(); closeModal(); toast('Cobro registrado — pasó al Historial'); onChange && onChange();
          if(tarifa.estado==='sin_divisa')avisarTarifaSinDivisa(tarifa.mensajero);
        }, {okLabel:'Confirmar', cancelLabel:'Cancelar', danger:false});
      } else {
        confirmDialog(`Confirmar cobro de ${fmtMoney(d.monto)} ${escapeDivisa(d.divisa)} de ${escapeHtml(textoDivisasVisibles(d.persona))}?${textoTarifaPrevista(d)}`, ()=>{
          d.estado = 'cobrado'; d.fecha_cierre = Date.now();
          const tarifa=aplicarTarifaMensajeroAlPagar(d);
          save(); closeModal(); toast('Cobro registrado — pasó al Historial'); onChange && onChange();
          if(tarifa.estado==='sin_divisa')avisarTarifaSinDivisa(tarifa.mensajero);
        }, {okLabel:'Confirmar', cancelLabel:'Cancelar', danger:false});
      }
    };
  }
  document.getElementById('dd-del').onclick = ()=>{
    if(envioDeuda && deudaEnvioEntregaAmbigua(d,envioDeuda)){
      alertDialog('Eliminación bloqueada','No se puede eliminar esta deuda antigua hasta identificar la entrega a la que pertenece. Use «Asignar entrega correcta» primero.');
      return;
    }
    // Una deuda pendiente de envío es la única forma de que su entrega se
    // descuente del balance: si se borra, esa salida no se registrará nunca.
    if(d.tipo==='pagar_a' && d.estado==='pendiente' && d.origen==='envio' && envioDeuda && cerrarBtn){
      openModal(`
        <div class="modal-title">⚠️ Eliminar entrega pendiente</div>
        <div class="modal-msg">Esta entrega de ${fmtMoney(d.monto)} ${escapeDivisa(d.divisa)} dejará de descontarse del balance. ¿Prefieres marcarla como pagada?</div>
        <div class="modal-actions"><button class="btn btn-gold btn-block" id="dde-pagar">Marcar como pagada</button></div>
        <div class="modal-actions"><button class="btn btn-danger btn-block" id="dde-eliminar">Eliminar de todos modos</button></div>
        <div class="modal-actions"><button class="btn btn-outline btn-block" id="dde-cancelar">Cancelar</button></div>
      `,{center:true});
      document.getElementById('dde-cancelar').onclick=closeModal;
      document.getElementById('dde-pagar').onclick=()=>{closeModal();cerrarBtn.onclick();};
      document.getElementById('dde-eliminar').onclick=()=>{closeModal();eliminarDeuda();};
      return;
    }
    eliminarDeuda();
  };
  function eliminarDeuda(){
    closeModal();
    confirmDialog(`¿Eliminar este registro de ${escapeHtml(textoDivisasVisibles(d.persona))}?`, ()=> eliminarConDeshacer('Deuda eliminada', ()=>{
      if(d.tipo==='me_deben'){
        liberarTarifaMensajero(d,new Set([d.id]));
        if(meDebenRestaAlCrear(d)){
          if(d.estado==='pendiente') adjustBalance(d.divisa, d.monto);
        } else if(meDebenSumaAlCobrar(d) && d.estado==='cobrado'){
          adjustBalance(d.divisa, -d.monto);
        }
      } else if(d.tipo==='pagar_a' && d.estado==='pagado'){
        if(d.pagada_desde_fondo_trabajador){
          const t=trabajadorPorDeudaPagarA(d);
          // Al eliminar este pago se revierte el consumo y sus posibles
          // faltantes asociados, sin confundir otras entregas del mismo envío.
          if(t)revertirHistorialFondoTrabajador(t,d.id,'Reversión de pago antiguo con fondo');
          const faltantes=DB.deudas.filter(x=>x.tipo==='pagar_a'&&x.origen==='fondo_trabajador_exceso'&&String(x.origen_id)===String(d.id));
          faltantes.forEach(x=>{
            if(x.estado==='pagado')adjustBalance(x.divisa,Number(x.monto||0));
            revertirTarifaMensajero(x);
          });
          const idsFaltantes=new Set(faltantes.map(x=>x.id));
          DB.deudas=DB.deudas.filter(x=>!idsFaltantes.has(x.id));
        }else if(d.origen==='envio'){
          const envioOrigen = DB.envios.find(x=>x.id===d.origen_id);
          if(deudaEnvioDescuentaBalance(d,envioOrigen)){
            adjustBalance(d.divisa,Number(d.monto||0));
          }
          revertirTarifaMensajero(d);
        } else {
          const restaAlPagar = d.afecta_balance || d.origen==='compra';
          if(restaAlPagar) adjustBalance(d.divisa, d.monto);
          revertirTarifaMensajero(d);
        }
      }
      DB.deudas = DB.deudas.filter(x=>x.id!==d.id);
      save(); onChange && onChange();
    }));
  }
}

/* ---------------------------------------------------------------------- *
 * 18b. NOTIFICAR POR WHATSAPP CUANDO SE ENTREGA UN ENVÍO
 *      Se ofrece en los dos momentos en que un envío queda entregado:
 *      · Al marcar como pagada su deuda en Deudas → Pagar a (switch "No").
 *      · Al guardarlo con "Descontar ahora: Sí" (se entrega en el acto),
 *        en cualquier tipo de envío con descuento inmediato.
 *      Se avisa a quien corresponda: al TRABAJADOR si el envío lo gestionó
 *      él, o al CLIENTE si es un envío directo. Solo si tiene número.
 *      Se abre WhatsApp con el mensaje escrito; el usuario lo revisa y
 *      pulsa "Enviar" él mismo (no se envía nada automáticamente).
 * ---------------------------------------------------------------------- */
// Deja solo dígitos; "00" al inicio es el prefijo internacional (= "+").
function limpiarNumeroWhatsApp(telefono){
  let n = String(telefono||'').replace(/\D/g, '');
  if(n.startsWith('00')) n = n.slice(2);
  return n;
}
function fechaDDMMAAAA(ts){
  const d = new Date(ts);
  return `${String(d.getDate()).padStart(2,'0')}/${String(d.getMonth()+1).padStart(2,'0')}/${d.getFullYear()}`;
}
// A quién avisar de este envío: {persona, rol:'cliente'|'trabajador'} o null.
// Un cliente o trabajador eliminado (inactivo) también se puede notificar:
// su número sigue guardado.
function destinatarioWhatsAppEnvio(envio){
  if(!envio) return null;
  let persona = null, rol = null;
  if(envio.trabajador_id){
    persona = DB.trabajadores.find(t=>t.id===envio.trabajador_id); rol = 'trabajador';
  } else if(envio.cliente_id!=null){
    persona = DB.clientes.find(c=>c.id===envio.cliente_id); rol = 'cliente';
  }
  if(!persona || !limpiarNumeroWhatsApp(persona.telefono)) return null;
  return {persona, rol};
}
function mensajeWhatsAppEnvioEntregado(dest,envio,fechaEntrega){
  const splits=envio.split_id!=null
    ? [{cantidad:envio.cantidad_pagada,divisa:envio.divisa_entrega,destinatario_id:envio.destinatario_id,destinatario_nombre:envio.destinatario_nombre}]
    : obtenerEntregasEnvio(envio);
  // «Recibe:» nombra al destinatario de cada entrega (si la entrega tiene uno).
  // Se usa el nombre completo de la ficha del destinatario; si no lo tiene, el nombre guardado en la entrega.
  const recibe=x=>{
    if(!x)return '';
    const ficha=x.destinatario_id!=null?(DB.destinatarios||[]).find(d=>d.id===x.destinatario_id):null;
    const nombre=String(ficha?.nombre_completo||'').trim()||x.destinatario_nombre;
    return nombre?`\nRecibe: ${nombre}`:'';
  };
  const datos=splits.length>1
    ? splits.map((x,i)=>`Entrega ${i+1}: ${fmtMoney(x.cantidad)} ${nombreDivisaVisible(x.divisa)}${recibe(x)}`).join('\n')+`\nFecha ${fechaDDMMAAAA(fechaEntrega)}\n`
    : `Cantidad: ${fmtMoney(splits[0]?.cantidad??envio.cantidad_pagada)} ${nombreDivisaVisible(splits[0]?.divisa||envio.divisa_entrega)}${recibe(splits[0])}\nFecha ${fechaDDMMAAAA(fechaEntrega)}\n`;
  if(dest.rol==='trabajador'){
    return `Hola ${dest.persona.nombre},\nLa remesa de ${fmtMoney(envio.cantidad_enviada)} ${envio.moneda} que usted gestionó fue entregada.\n`+datos+`Muchas gracias por su trabajo.`;
  }
  return `Hola ${dest.persona.nombre},\nSu envío de ${fmtMoney(envio.cantidad_enviada)} ${envio.moneda} fue entregado.\n`+datos+`Muchas gracias por confiar en nosotros.`;
}
function abrirWhatsAppEnvio(dest, envio, fechaEntrega){
  const numero = limpiarNumeroWhatsApp(dest && dest.persona.telefono);
  if(!numero) return;
  const url = `https://wa.me/${numero}?text=${encodeURIComponent(mensajeWhatsAppEnvioEntregado(dest, envio, fechaEntrega))}`;
  // En la APK, Android abre WhatsApp directamente; en el navegador, una pestaña nueva.
  if(window.AndroidBridge && window.AndroidBridge.openExternal){ window.AndroidBridge.openExternal(url); return; }
  window.open(url, '_blank');
}
// titulo: el resultado de la acción que acaba de completarse (ya guardada).
function ofrecerNotificarWhatsApp(envio, fechaEntrega, titulo='✅ Envío marcado como pagado'){
  const dest = destinatarioWhatsAppEnvio(envio);
  if(!dest) return;
  const quien = dest.rol==='trabajador' ? `al trabajador <strong>${escapeHtml(dest.persona.nombre)}</strong>` : `a <strong>${escapeHtml(dest.persona.nombre)}</strong>`;
  openModal(`
    <div class="modal-title">${titulo}</div>
    <div class="modal-msg">¿Deseas notificar ${quien} por WhatsApp?</div>
    <div class="modal-actions">
      <button class="btn btn-outline btn-block" id="wa-no">No</button>
      <button class="btn btn-gold btn-block" id="wa-si">Sí</button>
    </div>
  `, {center:true});
  document.getElementById('wa-no').onclick = closeModal;
  document.getElementById('wa-si').onclick = ()=>{ closeModal(); abrirWhatsAppEnvio(dest, envio, fechaEntrega); };
}


function mensajeDeudaManualParaMensajero(d){
  return ['PAGAR A:',`👤 ${d.persona}`,`💰 ${fmtMoney(d.monto)} ${nombreDivisaVisible(d.divisa)}`].join('\n');
}
function enviarDeudaManualAMensajero(d,onNotificado){
  if(!d || d.tipo!=='pagar_a' || d.origen!==null || d.estado!=='pendiente') return;
  openSelectorEntrega('mensajeros',m=>{
    if(!m)return;
    const numero=limpiarNumeroWhatsApp(m.telefono);
    if(!numero){alertDialog('Mensajero sin teléfono','Este mensajero no tiene teléfono configurado. Edítalo para poder notificarlo por WhatsApp.');return;}
    const fecha=Date.now();
    d.mensajero_notificado_id=m.id;
    d.mensajero_notificado_nombre=m.nombre;
    d.mensajero_notificado_fecha=fecha;
    save();
    const url=`https://wa.me/${numero}?text=${encodeURIComponent(mensajeDeudaManualParaMensajero(d))}`;
    if(window.AndroidBridge&&window.AndroidBridge.openExternal)window.AndroidBridge.openExternal(url);else window.open(url,'_blank');
    toast(`📤 Deuda enviada a ${m.nombre}`);
    onNotificado&&onNotificado();
  });
}
function mensajeCobroParaMensajero(comprador,pendientes){
  const lineas=[`COBRAR A: ${nombreCompradorParaMostrar(comprador)}`];
  if(comprador.telefono)lineas.push(`📱 ${comprador.telefono}`);
  if(comprador.direccion)lineas.push(`🧭 ${comprador.direccion}`);
  const porDivisa=new Map();
  pendientes.forEach(d=>porDivisa.set(d.divisa,round2((porDivisa.get(d.divisa)||0)+Number(d.monto||0))));
  [...porDivisa.entries()].sort((a,b)=>a[0].localeCompare(b[0],'es')).forEach(([divisa,monto])=>lineas.push(`💰 ${fmtMoney(monto)} ${nombreDivisaVisible(divisa)}`));
  return lineas.join('\n');
}
function enviarGrupoMeDebenAlMensajero(g,onNotificado){
  const ids=new Set((g.items||[]).filter(d=>d.tipo==='me_deben'&&d.estado==='pendiente').map(d=>String(d.id)));
  const compradorId=g.comprador_id!=null?String(g.comprador_id):null;
  const tipoDeuda=g.items?.[0]?meDebenTipo(g.items[0]):g.tipo_me_deben;
  // La lista se muestra por comprador + divisa + tipo, pero el mensaje de
  // cobro reúne todas las divisas del mismo comprador verificado. Para grupos
  // legacy sin ID se limita estrictamente a g.items y se mantiene la alerta
  // de identidad no verificada: nunca se amplía por coincidencia de nombre.
  const pendientes=DB.deudas.filter(d=>d.tipo==='me_deben'&&d.estado==='pendiente'&&
    (compradorId!==null?String(d.comprador_id??'')===compradorId:ids.has(String(d.id)))&&
    (tipoDeuda==null||meDebenTipo(d)===tipoDeuda));
  const seleccionarMensajero=()=>openSelectorEntrega('mensajeros',m=>{
    if(!m)return;
    const numero=limpiarNumeroWhatsApp(m.telefono);
    if(!numero){alertDialog('Mensajero sin teléfono','Este mensajero no tiene teléfono configurado. Edítalo para poder notificarlo por WhatsApp.');return;}
    const fecha=Date.now();
    pendientes.forEach(d=>{d.mensajero_notificado_id=m.id;d.mensajero_notificado_nombre=m.nombre;d.mensajero_notificado_fecha=fecha;});
    save();
    const url=`https://wa.me/${numero}?text=${encodeURIComponent(mensajeCobroParaMensajero(g.comprador,pendientes))}`;
    if(window.AndroidBridge&&window.AndroidBridge.openExternal)window.AndroidBridge.openExternal(url);else window.open(url,'_blank');
    toast(`📤 Cobro enviado a ${m.nombre}`);
    onNotificado&&onNotificado();
  });
  if(g.identidad_no_verificada){
    // confirmDialog(msg, onConfirm, opts): antes se pasaba el título como
    // mensaje y el texto como callback, y «Continuar» lanzaba un error.
    confirmDialog('⚠️ Identidad no verificada: este grupo se formó por coincidencia de nombre porque sus deudas no tienen comprador_id. Compruebe que todos los registros pertenecen a la misma persona antes de enviar el cobro al mensajero.',
      seleccionarMensajero,{okLabel:'Continuar',cancelLabel:'Cancelar',danger:false});
  }else seleccionarMensajero();
}
function eliminarGrupoMeDeben(g,onChange){
  eliminarConDeshacer('Deuda consolidada eliminada',()=>{
    const idsGrupo=new Set(g.items.map(d=>d.id));
    g.items.forEach(d=>{
      liberarTarifaMensajero(d,idsGrupo);
      if(d.origen==='venta'){
        const v=DB.ventas.find(x=>x.id===d.origen_id);
        if(v){
          adjustBalance(v.divisa_vendida,Number(v.cantidad_vendida||0));
          if(meDebenRestaAlCrear(d)&&d.estado==='pendiente')adjustBalance(d.divisa,Number(d.monto||0));
          else if(!meDebenRestaAlCrear(d)&&meDebenSumaAlCobrar(d)&&d.estado==='cobrado')adjustBalance(d.divisa,-Number(d.monto||0));
          DB.ventas=DB.ventas.filter(x=>x.id!==v.id);
        }
      }else if(meDebenRestaAlCrear(d)&&d.estado==='pendiente'){adjustBalance(d.divisa,Number(d.monto||0));}
      else if(!meDebenRestaAlCrear(d)&&meDebenSumaAlCobrar(d)&&d.estado==='cobrado'){adjustBalance(d.divisa,-Number(d.monto||0));}
    });
    const ids=new Set(g.items.map(d=>d.id));DB.deudas=DB.deudas.filter(d=>!ids.has(d.id));save();
  });
  onChange&&onChange();
}
function grupoMeDebenPorDeudaId(id,estado='pendiente'){
  const idBuscado=String(id);
  return obtenerGruposMeDebenEstado(estado).find(g=>g.items.some(d=>String(d.id)===idBuscado))||null;
}
function openDeudaGrupoDetallePorId(id,onChange,estado='pendiente'){
  const g=grupoMeDebenPorDeudaId(id,estado);
  if(!g){openDeudaDetalle(Number(id),onChange);return;}
  openDeudaGrupoDetalleGrupo(g,onChange,estado);
}
function openDeudaGrupoDetalle(clave,onChange,estado='pendiente'){
  const g=grupoMeDebenPorClave(clave,estado);if(!g)return;
  openDeudaGrupoDetalleGrupo(g,onChange,estado);
}
function openDeudaGrupoDetalleGrupo(g,onChange,estado='pendiente'){
  const c=g.comprador||{};
  const notas=[...new Set(g.items.map(d=>String(d.nota||'').trim()).filter(Boolean))];
  const detalle=g.items.map(d=>{
    const v=d.origen==='venta'?DB.ventas.find(x=>x.id===d.origen_id):null;
    const concepto=v?`Venta de ${fmtMoney(v.cantidad_vendida)} ${nombreDivisaVisible(v.divisa_vendida)}`:'Registro manual';
    return `<div class="sumrow"><span class="k">${fmtDateShort(v?.fecha_hora||d.fecha)} · ${escapeHtml(concepto)}</span><span class="v">${fmtMoney(d.monto)} ${escapeDivisa(d.divisa)}</span></div>`
      + (deudaEsManualPendiente(d)?`<div style="display:flex;justify-content:flex-end;margin:-2px 0 8px;"><button class="btn btn-outline btn-sm" data-edit-deuda="${d.id}">✏️ Editar este registro</button></div>`:'');
  }).join('');
  const pendiente=estado==='pendiente';
  openModal(`
    <div class="modal-title">🤝 ${escapeHtml(nombreGrupoMeDeben(g))}</div>
    <div class="card" style="box-shadow:none;border:1px solid var(--line-main);padding:12px;margin-top:8px;">
      <div class="sumrow"><span class="k">Comprador</span><span class="v">${escapeHtml(nombreCompradorParaMostrar(c)||nombreGrupoMeDeben(g)||'—')}</span></div>
      ${g.identidad_no_verificada?'<div class="hint" style="margin:8px 0;">⚠️ Identidad no verificada: este grupo se formó por coincidencia de nombre porque sus deudas no tienen comprador_id. Compruebe que todos los registros pertenecen a la misma persona antes de cobrar o avisar al mensajero.</div>':''}
      <div class="sumrow"><span class="k">Teléfono</span><span class="v">${escapeHtml(c.telefono||'—')}</span></div>
      <div class="sumrow"><span class="k">Dirección</span><span class="v">${escapeHtml(c.direccion||'—')}</span></div>
      <div class="sumrow"><span class="k">Monto total a cobrar</span><span class="v">${fmtMoney(g.monto)} ${escapeDivisa(g.divisa)}</span></div>
      <div class="sumrow"><span class="k">Tipo de deuda</span><span class="v">${etiquetaTipoGrupoMeDeben(g)}</span></div>
      <div class="sumrow"><span class="k">Estado</span><span class="v">${estadoBadgeHtml(estado)}</span></div>
      <div class="sumrow"><span class="k">Primera venta/registro</span><span class="v">${fmtDateShort(g.fecha_primera)}</span></div>
      <div class="sumrow"><span class="k">Última venta/registro</span><span class="v">${fmtDateShort(g.fecha_ultima)}</span></div>
      <div class="sumrow"><span class="k">Nota consolidada</span><span class="v">${escapeHtml(notas.join(' · ')||'Sin nota')}</span></div>
      ${g.items.filter(d=>d.tarifa_mensajero).map(d=>`<div class="sumrow"><span class="k">Tarifa mensajero</span><span class="v">-${fmtMoney(d.tarifa_mensajero.monto)} ${escapeDivisa(d.tarifa_mensajero.divisa)} (${escapeHtml(d.tarifa_mensajero.mensajero_nombre||'')})</span></div>`).join('')}
      ${mensajeroNotificadoGrupoTexto(g)?`<div class="sumrow"><span class="k">Mensajero notificado</span><span class="v">${escapeHtml(mensajeroNotificadoGrupoTexto(g))}</span></div>`:''}
    </div>
    <div class="card" style="box-shadow:none;border:1px solid var(--line-main);padding:12px;margin-top:10px;"><div style="font-weight:800;margin-bottom:8px;">Ventas y registros que componen la deuda</div>${detalle}</div>
    ${pendiente&&g.comprador_nombre?`<div class="modal-actions"><button class="btn btn-primary btn-block" id="ddg-mensajero">📤 Enviar al mensajero</button></div>`:''}
    <div class="modal-actions"><button class="btn btn-outline btn-block" id="ddg-aceptar">✅ Aceptar</button></div>
    ${pendiente?`<div class="modal-actions"><button class="btn btn-gold btn-block" id="ddg-cobrar">💰 Marcar como cobrado</button></div>`:''}
    <div class="modal-actions"><button class="btn btn-danger btn-block" id="ddg-eliminar">🗑️ Eliminar grupo${g.items.some(d=>d.origen==='venta')?' y ventas vinculadas':''}</button></div>
  `);
  document.getElementById('ddg-aceptar').onclick=()=>retornoHistorialDivisa?volverDesdeDetalleMovimiento():closeModal();
  document.querySelectorAll('[data-edit-deuda]').forEach(btn=>btn.onclick=()=>{
    const deudaId=Number(btn.dataset.editDeuda);
    openDeudaEditModal(deudaId,()=>openDeudaGrupoDetallePorId(deudaId,onChange,estado));
  });
  const enviar=document.getElementById('ddg-mensajero');if(enviar)enviar.onclick=()=>enviarGrupoMeDebenAlMensajero(g,()=>{closeModal();openDeudaGrupoDetallePorId(g.items[0]?.id,onChange,estado);}); // se cierra el detalle viejo antes de reabrirlo (evita ids duplicados)
  const cobrar=document.getElementById('ddg-cobrar');
  // La tarifa del mensajero se cobra UNA vez por viaje: se guarda en un solo
  // registro del grupo (el notificado más recientemente).
  const deudaViaje=deudaDelViajeMensajero(g.items);
  if(cobrar)cobrar.onclick=()=>confirmDialog(`¿Marcar como cobrada la deuda completa de ${escapeHtml(nombreGrupoMeDeben(g))} por ${fmtMoney(g.monto)} ${escapeDivisa(g.divisa)}?${g.tipo_me_deben===MEDEBEN_INFORMATIVO?' No se modificará el balance.':' Se sumará el monto al balance de esa divisa.'}${deudaViaje?textoTarifaPrevista(deudaViaje):''}`,()=>{
    const fecha=Date.now();g.items.forEach(d=>{d.estado='cobrado';d.fecha_cierre=fecha;if(meDebenSumaAlCobrar(d))adjustBalance(d.divisa,Number(d.monto||0));});
    const tarifa=deudaViaje?aplicarTarifaMensajeroAlPagar(deudaViaje):{estado:'no_aplica'};
    save();closeModal();toast('Deuda consolidada cobrada — pasó al Historial');onChange&&onChange();
    if(tarifa.estado==='sin_divisa')avisarTarifaSinDivisa(tarifa.mensajero);
  },{okLabel:'Marcar como cobrado',cancelLabel:'Cancelar',danger:false});
  document.getElementById('ddg-eliminar').onclick=()=>confirmDialog(`¿Eliminar este grupo?${g.items.some(d=>d.origen==='venta')?' También se eliminarán las ventas vinculadas y se revertirá su impacto para evitar ventas con deudas huérfanas.':''}`,()=>{closeModal();eliminarGrupoMeDeben(g,onChange);},{okLabel:'Eliminar',cancelLabel:'Cancelar',danger:true});
}

/* ---------------------------------------------------------------------- *
 * 18c. TARIFA DEL MENSAJERO
 *      Al marcar como pagada una deuda de envío de «Pagar a» que se envió a
 *      un mensajero, se resta su tarifa de su divisa de descuento. Lo mismo
 *      en «Me deben» al marcar cobrada una deuda (o un grupo: una sola vez por
 *      viaje) que se envió a un mensajero. Lo que se
 *      descontó se guarda en la propia deuda (`tarifa_mensajero`): así, si
 *      después se edita o elimina el mensajero, la tarifa ya aplicada no
 *      cambia, y si se elimina la deuda (o su envío) se revierte exactamente.
 * ---------------------------------------------------------------------- */
// Mensajero que entrega la deuda: el guardado en la deuda o, para deudas
// notificadas antes de guardarlo allí, el de su entrega (split) del envío.
function mensajeroDeDeuda(d, envio){
  let id = d.mensajero_notificado_id;
  if(id==null && envio){
    const entrega = entregaEnvioDeDeuda(d, envio);
    id = entrega ? entrega.mensajero_notificado_id : null;
  }
  return id==null ? null : (DB.mensajeros||[]).find(m=>m.id===id) || null;
}
// {estado:'aplica'|'sin_divisa'|'no_aplica', mensajero}
function tarifaMensajeroAplicable(d, envio){
  // Un trabajador realiza su propia entrega: nunca genera tarifa de mensajero.
  if(d?.tipo==='pagar_a'&&trabajadorPorDeudaPagarA(d))return {estado:'no_aplica',mensajero:null};
  // «Pagar a»: los envíos se asocian al mensajero por destinatario; las
  // deudas manuales solo pueden tener tarifa si se notificaron explícitamente.
  // Las deudas de compra permanecen fuera de este flujo.
  if(!d || (d.tipo==='pagar_a' && d.origen!=='envio' && d.origen!==null)) return {estado:'no_aplica', mensajero:null};
  const m=mensajeroDeDeuda(d,envio);
  const tarifa=Number(m && m.tarifa);
  if(!m || !Number.isFinite(tarifa) || tarifa<=0) return {estado:'no_aplica',mensajero:m};
  if(d.tipo==='me_deben' && DB.deudas.some(x=>x.id!==d.id && x.tarifa_mensajero && mismoViajeMensajero(x,d))) return {estado:'ya_cobrada',mensajero:m};
  if(!m.divisa_descuento || !findDivisa(m.divisa_descuento)) return {estado:'sin_divisa',mensajero:m};

  const fechaAplicacion=timestampFechaRecargoDominical(d.fecha_cierre || Date.now()) || Date.now();
  const esDomingo=new Date(fechaAplicacion).getDay()===0;
  const corte=obtenerFechaCorteRecargoDominical();
  const fechaOperacion=fechaOperacionOriginalTarifa(d,envio);
  const operacionElegible=operacionViajePosteriorAlCorte(d,envio,corte);
  let recargo=0;
  if(esDomingo && m.aplica_recargo_dominical===true && operacionElegible){
    const configurado=Number(m.recargo_dominical ?? 100);
    recargo=round2(Number.isFinite(configurado) && configurado>=0 ? configurado : 100);
  }
  return {estado:'aplica',mensajero:m,tarifa_base:round2(tarifa),recargo_domingo:recargo,
    es_domingo:esDomingo,fecha_aplicacion:fechaAplicacion,fecha_operacion:fechaOperacion};
}
function aplicarTarifaMensajeroAlPagar(d, envio){
  const r=tarifaMensajeroAplicable(d,envio);
  if(r.estado!=='aplica') return r;
  const m=r.mensajero,monto=round2(r.tarifa_base+r.recargo_domingo);
  adjustBalance(m.divisa_descuento,-monto);
  d.tarifa_mensajero={monto,divisa:m.divisa_descuento,mensajero_id:m.id,mensajero_nombre:m.nombre,
    fecha:r.fecha_aplicacion,tarifa_base:r.tarifa_base,recargo_domingo:r.recargo_domingo,es_domingo:r.es_domingo};
  return r;
}
// Devuelve al balance la tarifa descontada (al eliminar la deuda o su envío).
function revertirTarifaMensajero(d){
  if(!d || !d.tarifa_mensajero) return;
  adjustBalance(d.tarifa_mensajero.divisa, Number(d.tarifa_mensajero.monto||0));
  delete d.tarifa_mensajero;
}
// Texto que se añade a la confirmación de cobro/pago cuando habrá tarifa.
function textoTarifaPrevista(d, envio){
  const r=tarifaMensajeroAplicable(d,envio);
  if(r.estado!=='aplica') return '';
  const total=round2(r.tarifa_base+r.recargo_domingo);
  const desglose=r.recargo_domingo>0
    ? `${fmtMoney(r.tarifa_base)} + ${fmtMoney(r.recargo_domingo)} de recargo dominical = ${fmtMoney(total)}`
    : fmtMoney(r.tarifa_base);
  return ` Además se descontará la tarifa de ${escapeHtml(r.mensajero.nombre)}: ${desglose} ${escapeDivisa(r.mensajero.divisa_descuento)}.`;
}
function avisarTarifaSinDivisa(mensajero, despues){
  openModal(`
    <div class="modal-title">Mensajero sin tarifa configurada</div>
    <div class="modal-msg">Este mensajero no tiene tarifa configurada. ¿Deseas configurarla ahora?</div>
    <div class="modal-actions">
      <button class="btn btn-outline btn-block" id="tm-cancel">Cancelar</button>
      <button class="btn btn-primary btn-block" id="tm-aceptar">Aceptar</button>
    </div>
  `,{center:true});
  document.getElementById('tm-cancel').onclick=()=>{closeModal();despues&&despues();};
  document.getElementById('tm-aceptar').onclick=()=>{
    closeModal();
    if(mensajero && typeof openEntregaDetalle==='function') openEntregaDetalle('mensajeros',mensajero.id);
    else{location.hash='#/entregas/mensajeros';route();}
  };
}
// Registro de un grupo de «Me deben» que representa el viaje del mensajero:
// el notificado más recientemente. null si ninguno se envió a un mensajero.
function mismoViajeMensajero(a,b){
  return a.tipo==='me_deben' && b.tipo==='me_deben' && a.mensajero_notificado_id!=null &&
    a.mensajero_notificado_id===b.mensajero_notificado_id && Number(a.mensajero_notificado_fecha||0)===Number(b.mensajero_notificado_fecha||0);
}
function deudaDelViajeMensajero(items){
  return (items||[]).filter(d=>d.mensajero_notificado_id!=null)
    .sort((a,b)=>Number(b.mensajero_notificado_fecha||0)-Number(a.mensajero_notificado_fecha||0))[0]||null;
}
// Al eliminar una deuda de «Me deben» con tarifa: si quedan otros registros
// cobrados en el MISMO viaje (mismo mensajero y mismo aviso) la tarifa pasa a uno de
// ellos (el viaje sigue existiendo); si no queda ninguno, se revierte.
// `idsEliminados`: todos los registros que se borran en la misma operación.
function liberarTarifaMensajero(d, idsEliminados){
  if(!d || !d.tarifa_mensajero) return;
  const t=d.tarifa_mensajero;
  const heredera=d.tipo==='me_deben' ? DB.deudas.find(x=>x.id!==d.id && !(idsEliminados&&idsEliminados.has(x.id)) &&
    x.estado==='cobrado' && !x.tarifa_mensajero && mismoViajeMensajero(x,d)) : null;
  if(heredera){ heredera.tarifa_mensajero=t; delete d.tarifa_mensajero; }
  else revertirTarifaMensajero(d);
}

