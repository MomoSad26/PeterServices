/* ---------------------------------------------------------------------- *
 * BUSCADOR GENERAL — búsqueda en memoria, sin guardar consultas.
 * ---------------------------------------------------------------------- */
let busquedaTextoActual = '';
let busquedaFiltroLista = null;

const BUSQUEDA_RUTAS = {
  clientes:'clientes',
  trabajadores:'trabajadores',
  envios:'historial',
  ventas:'operaciones',
  compras:'operaciones',
  gastos:'gastos',
  deudas:'deudas',
  transferencias:'transferencias'
};
const BUSQUEDA_VISTAS_DETALLE = ['cliente-detalle','trabajador-detalle','envio-detalle'];

function busquedaDecodificar(texto){
  try{return decodeURIComponent(texto||'');}catch(e){return String(texto||'');}
}
function sincronizarFiltroBusquedaRuta(view,param){
  if(view==='busqueda'){
    busquedaFiltroLista=null;
    return;
  }
  const seccion=view==='operaciones' ? (operacionesTab==='ventas'?'ventas':'compras') : BUSQUEDA_RUTAS[view];
  if(seccion){
    const m=/^busqueda\/(.+)$/.exec(String(param||''));
    if(m){
      const consulta=busquedaDecodificar(m[1]);
      busquedaFiltroLista={seccion,consulta};
      busquedaTextoActual=consulta;
      const paginaPorSeccion={envios:'historial',ventas:'ventas',compras:'compras',gastos:'gastos',transferencias:'transferencias'};
      const pagina=paginacion[paginaPorSeccion[seccion]];
      if(pagina) pagina.actual=1;
    }else{
      busquedaFiltroLista=null;
    }
    return;
  }
  if(!BUSQUEDA_VISTAS_DETALLE.includes(view)) busquedaFiltroLista=null;
}
function busquedaFiltrandoLista(seccion){
  return !!(busquedaFiltroLista && busquedaFiltroLista.seccion===seccion && busquedaFiltroLista.consulta.trim());
}
function busquedaFiltrarRegistroLista(seccion,registro){
  return !busquedaFiltrandoLista(seccion) || busquedaRegistroCoincide(seccion,registro,busquedaFiltroLista.consulta);
}
function busquedaFechaInfo(ts){
  const n=Number(ts);
  if(!Number.isFinite(n)||n<=0) return null;
  const d=new Date(n);
  if(Number.isNaN(d.getTime())) return null;
  return {dia:d.getDate(),mes:d.getMonth()+1,anio:d.getFullYear()};
}
function busquedaAnalizarFecha(token){
  let m=/^(\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?$/.exec(token);
  if(m){
    const dia=Number(m[1]),mes=Number(m[2]),anio=m[3]?Number(m[3]):null;
    if(dia<1||dia>31||mes<1||mes>12) return null;
    return {dia,mes,anio};
  }
  m=/^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(token);
  if(m){
    const anio=Number(m[1]),mes=Number(m[2]),dia=Number(m[3]);
    if(dia<1||dia>31||mes<1||mes>12) return null;
    return {dia,mes,anio};
  }
  return null;
}
function busquedaFechaCoincide(ts,fecha){
  const d=busquedaFechaInfo(ts);
  return !!(d && d.dia===fecha.dia && d.mes===fecha.mes && (fecha.anio===null||d.anio===fecha.anio));
}
function busquedaNumeroToken(token){
  let s=String(token||'').replace(/^\$/,'');
  if(/^[-+]?\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)) s=s.replace(/,/g,'');
  else if(/^[-+]?\d+,\d{1,2}$/.test(s) && !s.includes('.')) s=s.replace(',','.');
  else s=s.replace(/,/g,'');
  if(!/^[-+]?\d+(\.\d+)?$/.test(s)) return null;
  const n=Number(s);
  return Number.isFinite(n)?n:null;
}
function busquedaMontoCoincide(monto,consulta){
  const v=Number(monto);
  if(!Number.isFinite(v)) return false;
  const buscado=Math.abs(consulta),valor=Math.abs(v);
  const tolerancia=Math.max(0.01,buscado*0.01);
  return Math.abs(valor-buscado)<=tolerancia;
}
function busquedaInfoRegistro(seccion,r){
  const info={textos:[],fechas:[],montos:[]};
  const textos=(...valores)=>{
    valores.filter(v=>v!==undefined&&v!==null).forEach(v=>{
      const texto=String(v);info.textos.push(texto);
      const d=(DB.divisas||[]).find(x=>x.nombre===texto);
      if(d) info.textos.push(nombreDivisaVisible(d.nombre));
    });
  };
  const fechas=(...valores)=>info.fechas.push(...valores.filter(v=>v!==undefined&&v!==null));
  const montos=(...valores)=>info.montos.push(...valores.filter(v=>v!==undefined&&v!==null).map(Number).filter(Number.isFinite));
  if(seccion==='clientes'){
    textos(r.nombre,r.pais,r.telefono,r.activo?'Activo':'Inactivo');
    fechas(r.fecha_registro);
  }else if(seccion==='trabajadores'){
    textos(r.nombre,r.telefono,r.activo?'Activo':'Inactivo');
    fechas(r.fecha_registro);
  }else if(seccion==='envios'){
    const entregas=obtenerEntregasEnvio(r),extras=obtenerGananciasAdicionalesEnvio(r);
    textos(entityNameForEnvio(r),r.tipo,r.moneda,r.divisa_ganancia,r.forma_ganancia,r.nota,r.archivado?'Archivado':'',
      ...entregas.flatMap(x=>[x.destinatario_nombre,x.divisa]),...extras.flatMap(x=>[x.divisa,x.forma]));
    fechas(r.fecha_hora);
    montos(r.cantidad_enviada,r.precio,r.cotizado_a,r.ganancia,
      ...entregas.map(x=>x.cantidad),...extras.map(x=>x.cantidad));
  }else if(seccion==='ventas'){
    textos(r.divisa_vendida,r.divisa_recibida,r.comprador_nombre,r.comprador_nombre_completo,r.nota,ventaEstado(r));
    fechas(r.fecha_hora);
    montos(r.cantidad_vendida,r.cantidad_recibida);
  }else if(seccion==='compras'){
    textos(r.divisa_comprada,r.divisa_pagada,r.comprador_nombre,r.comprador_nombre_completo,r.comprador_carnet,r.comprador_telefono,r.comprador_direccion,r.comprador_nota,r.nota,r.archivado?'Archivado':'');
    fechas(r.fecha_hora);
    montos(r.cantidad_comprada,r.cantidad_pagada);
  }else if(seccion==='gastos'){
    textos(r.concepto,r.divisa,r.nota,r.archivado?'Archivado':'');
    fechas(r.fecha_hora);
    montos(r.cantidad);
  }else if(seccion==='transferencias'){
    textos(r.divisa_origen,r.divisa_destino,r.nota,'Transferencia');
    fechas(r.fecha_hora);
    montos(r.cantidad_origen,r.cantidad_destino);
  }else if(seccion==='deudas'){
    if(r.esGrupoPagarA){
      textos(r.trabajador?.nombre,'Trabajador','Pagar a',...Object.keys(r.porDivisa||{}),
        ...r.items.flatMap(d=>[d.persona,d.nota,payloadEnvioParaNotificarDeuda(d)?.destinatario_nombre||'']));
      fechas(...r.items.flatMap(d=>[d.fecha,d.creado_en]));
      montos(...Object.values(r.porDivisa||{}),...r.items.map(d=>d.monto));
    }else{
      const trabajador=trabajadorPorDeudaPagarA(r);
      const payload=payloadEnvioParaNotificarDeuda(r);
      textos(r.persona,r.comprador_nombre,r.comprador_nombre_completo,r.divisa,r.estado,r.tipo,r.nota,r.origen,
        trabajador?.nombre,payload?.destinatario_nombre||'');
      fechas(r.fecha,r.creado_en,r.fecha_cierre);
      montos(r.monto);
    }
  }
  return info;
}
function busquedaRegistroCoincide(seccion,registro,consulta){
  const tokens=normalizarTexto(consulta).split(' ').filter(Boolean);
  if(!tokens.length) return true;
  const info=busquedaInfoRegistro(seccion,registro);
  return tokens.every(token=>{
    const fecha=busquedaAnalizarFecha(token);
    if(fecha) return info.fechas.some(ts=>busquedaFechaCoincide(ts,fecha));
    const numero=busquedaNumeroToken(token);
    if(numero!==null) return info.montos.some(m=>busquedaMontoCoincide(m,numero));
    return info.textos.some(t=>normalizarTexto(t).includes(token));
  });
}
function busquedaDetalleRegistro(seccion,r){
  const archivado=r.archivado?' · Archivado':'';
  if(seccion==='clientes'){
    return [r.pais,r.telefono,r.activo?'':'Inactivo'].filter(Boolean).join(' · ');
  }
  if(seccion==='trabajadores'){
    return [r.telefono,r.activo?'':'Inactivo'].filter(Boolean).join(' · ');
  }
  if(seccion==='envios'){
    const extras=obtenerGananciasAdicionalesEnvio(r);
    const gananciaExtra=extras.length?` · +${extras.map(g=>`${fmtMoney(g.cantidad)} ${escapeDivisa(g.divisa)}`).join(' + ')}`:'';
    return `${fmtDateShort(r.fecha_hora)} · ${fmtMoney(r.cantidad_enviada)} ${escapeHtml(r.moneda)} · ${resumenEntregasEnvio(r)} · Ganancia: ${fmtMoney(envioGananciaMostrada(r))} ${escapeDivisa(r.divisa_ganancia||'')}${gananciaExtra}${archivado}`;
  }
  if(seccion==='ventas'){
    return `${fmtDateShort(r.fecha_hora)} · ${fmtMoney(r.cantidad_vendida)} ${escapeDivisa(r.divisa_vendida)} → ${fmtMoney(r.cantidad_recibida)} ${escapeDivisa(r.divisa_recibida)} · ${escapeHtml(ventaEstado(r))}${nombreCompradorDeVenta(r)?' · Negocio con: '+escapeHtml(nombreCompradorDeVenta(r)):''}${archivado}`;
  }
  if(seccion==='compras'){
    const negocioCon=nombreCompradorParaMostrar(compraNegocioDesdeRegistro(r));
    return `${fmtDateShort(r.fecha_hora)} · ${fmtMoney(r.cantidad_pagada)} ${escapeDivisa(r.divisa_pagada)} → ${fmtMoney(r.cantidad_comprada)} ${escapeDivisa(r.divisa_comprada)}${negocioCon?' · Negocio con: '+escapeHtml(negocioCon):''}${archivado}`;
  }
  if(seccion==='gastos'){
    return `${fmtDateShort(r.fecha_hora)} · ${fmtMoney(r.cantidad)} ${escapeDivisa(r.divisa)}${archivado}`;
  }
  if(seccion==='transferencias'){
    return `${fmtDateShort(r.fecha_hora)} · ${fmtMoney(r.cantidad_origen)} ${escapeDivisa(r.divisa_origen)} → ${fmtMoney(r.cantidad_destino)} ${escapeDivisa(r.divisa_destino)}${r.nota?' · '+escapeHtml(r.nota):''}`;
  }
  if(seccion==='deudas'){
    if(r.esGrupoPagarA)return `${r.items.length} envíos pendientes · ${Object.entries(r.porDivisa).map(([dv,m])=>fmtMoney(m)+' '+escapeDivisa(dv)).join(' · ')}`;
    const estado=r.estado==='pendiente'?'Pendiente':(r.estado==='pagado'?'Pagado':'Cobrado');
    const trabajador=trabajadorPorDeudaPagarA(r);
    const payload=payloadEnvioParaNotificarDeuda(r);
    return `${fmtDateShort(r.fecha)} · ${fmtMoney(r.monto)} ${escapeDivisa(r.divisa)} · ${estado}${trabajador?' · '+escapeHtml(trabajador.nombre):''}${payload?.destinatario_nombre?' · '+escapeHtml(payload.destinatario_nombre):''}`;
  }
  return '';
}
function busquedaTituloRegistro(seccion,r){
  if(seccion==='deudas'&&r.esGrupoPagarA)return r.trabajador?.nombre||'Trabajador';
  if(seccion==='clientes'||seccion==='trabajadores') return r.nombre||'(sin nombre)';
  if(seccion==='envios') return entityNameForEnvio(r);
  if(seccion==='ventas') return `${fmtMoney(r.cantidad_vendida)} ${nombreDivisaVisible(r.divisa_vendida)} → ${fmtMoney(r.cantidad_recibida)} ${nombreDivisaVisible(r.divisa_recibida)}`;
  if(seccion==='compras') return `${fmtMoney(r.cantidad_pagada)} ${nombreDivisaVisible(r.divisa_pagada)} → ${fmtMoney(r.cantidad_comprada)} ${nombreDivisaVisible(r.divisa_comprada)}`;
  if(seccion==='gastos') return r.concepto||'Gasto';
  if(seccion==='deudas'){
    if(r.esGrupoPagarA) return r.trabajador?.nombre||'Trabajador';
    const negocioCon=nombreCompradorParaMostrar(r);
    return negocioCon ? `Negocio con: ${negocioCon}` : (r.persona||'Deuda');
  }
  if(seccion==='transferencias') return `${fmtMoney(r.cantidad_origen)} ${nombreDivisaVisible(r.divisa_origen)} → ${fmtMoney(r.cantidad_destino)} ${nombreDivisaVisible(r.divisa_destino)}`;
  return 'Registro';
}
function busquedaDefiniciones(){
  return [
    {key:'clientes',icono:'👤',titulo:'Clientes',registros:(DB.clientes||[])},
    {key:'trabajadores',icono:'👷',titulo:'Trabajadores',registros:(DB.trabajadores||[])},
    {key:'envios',icono:'📤',titulo:'Envíos',registros:(DB.envios||[])},
    {key:'ventas',icono:'💱',titulo:'Ventas',registros:(DB.ventas||[])},
    {key:'compras',icono:'🛒',titulo:'Compras',registros:(DB.compras||[])},
    {key:'gastos',icono:'🧾',titulo:'Gastos',registros:(DB.gastos||[])},
    {key:'deudas',icono:'🤝',titulo:'Deudas',registros:[...(DB.deudas||[]),...(typeof obtenerGruposPagarATrabajadores==='function'?obtenerGruposPagarATrabajadores().map(g=>({...g,id:g.trabajador_id})):[])]},
    {key:'transferencias',icono:'🔀',titulo:'Transferencias',registros:(DB.transferencias||[])}
  ];
}
function busquedaRegistroFechaOrden(seccion,r){
  const ts=seccion==='deudas'?(r.esGrupoPagarA?r.fecha_ultima:(r.creado_en||r.fecha||0)):(r.fecha_hora||r.fecha_registro||0);
  return Number(ts)||0;
}
function buscarEnSecciones(consulta){
  return busquedaDefiniciones().map(def=>{
    const resultados=def.registros
      .filter(r=>busquedaRegistroCoincide(def.key,r,consulta))
      .sort((a,b)=>{
        if(def.key==='clientes'||def.key==='trabajadores') return String(a.nombre||'').localeCompare(String(b.nombre||''),'es');
        return busquedaRegistroFechaOrden(def.key,b)-busquedaRegistroFechaOrden(def.key,a);
      });
    return {...def,resultados};
  }).filter(def=>def.resultados.length);
}
function busquedaAbrirResultado(seccion,id){
  const app=document.getElementById('app-content');
  const refrescar=()=>renderBusqueda(document.getElementById('app-content'));
  if(seccion==='clientes'){ location.hash=`#/cliente-detalle/${id}`; return; }
  if(seccion==='trabajadores'){ location.hash=`#/trabajador-detalle/${id}`; return; }
  if(seccion==='envios'){ location.hash=`#/envio-detalle/${id}`; return; }
  if(seccion==='ventas'){ openVentaDetalle(id,refrescar); return; }
  if(seccion==='compras'){ openCompraDetalle(id,refrescar); return; }
  if(seccion==='gastos'){ openGastoDetalle(id,refrescar); return; }
  if(seccion==='deudas'){ openDeudaDetalle(id,refrescar); return; }
  if(seccion==='transferencias'){ openTransferenciaDetalle(id,refrescar); return; }
}
function busquedaVerTodos(seccion){
  const consulta=busquedaTextoActual.trim();
  if(!consulta) return;
  const ruta=BUSQUEDA_RUTAS[seccion];
  if(!ruta) return;
  busquedaFiltroLista={seccion,consulta};
  if(seccion==='envios'){
    historialFilters={q:'',tipo:'Todos',fecha:'Todo',fechaDesde:null,fechaHasta:null,forma:'Todas',divisa:'Todas'};
  }
  if(seccion==='ventas') operacionesTab='ventas';
  else if(seccion==='compras') operacionesTab='compra';
  const destino=`#/${ruta}/busqueda/${encodeURIComponent(consulta)}`;
  if(location.hash===destino) route();
  else location.hash=destino;
}
function renderBusqueda(content){
  content.innerHTML=`
    <h1 class="section-title">🔍 Buscador general</h1>
    <div class="busqueda-search-wrap">
      <span class="busqueda-search-icon" aria-hidden="true">🔍</span>
      <input id="busqueda-input" class="busqueda-search-input" type="search" placeholder="Buscar..." autocomplete="off" aria-label="Buscar registros por nombre, fecha o monto" value="${escapeHtml(busquedaTextoActual)}">
    </div>
    <div class="busqueda-help">Busca nombres, conceptos, fechas (15/10, 15/10/2025 o 2025-10-15) y montos. Puedes combinar términos, por ejemplo: Carlos 500.</div>
    <div id="busqueda-results"></div>
  `;
  const input=document.getElementById('busqueda-input');
  const results=document.getElementById('busqueda-results');
  function pintar(){
    const consulta=input.value.trim();
    busquedaTextoActual=input.value;
    if(!consulta){
      results.innerHTML='<div class="empty-state busqueda-sin-resultados"><div class="ei">🔍</div>Escribe para buscar...</div>';
      return;
    }
    const secciones=buscarEnSecciones(consulta);
    if(!secciones.length){
      results.innerHTML='<div class="empty-state busqueda-sin-resultados"><div class="ei">🔎</div>Sin resultados</div>';
      return;
    }
    results.innerHTML=secciones.map(def=>{
      const primeros=def.resultados.slice(0,10);
      return `
        <section class="busqueda-group">
          <h2 class="busqueda-group-title"><span>${def.icono}</span><span>${def.titulo}</span><span class="busqueda-group-count">(${def.resultados.length})</span></h2>
          <div class="busqueda-results">
            ${primeros.map(r=>{
              const archivado=r.archivado;
              return `<button type="button" class="busqueda-result" data-seccion="${def.key}" data-id="${r.id}" ${r.esGrupoPagarA?'data-grupo-pagar="1"':''}>
                <span class="busqueda-result-icon" aria-hidden="true">${def.icono}</span>
                <span class="busqueda-result-main">
                  <span class="busqueda-result-title">${escapeHtml(busquedaTituloRegistro(def.key,r))}${archivado?'<span class="busqueda-badge-archivado">Archivado</span>':''}</span>
                  <span class="busqueda-result-detail">${busquedaDetalleRegistro(def.key,r)}</span>
                </span>
              </button>`;
            }).join('')}
          </div>
          ${def.resultados.length>10?`<button type="button" class="busqueda-ver-todos" data-ver-todos="${def.key}">Ver todos los ${def.resultados.length} resultados ›</button>`:''}
        </section>`;
    }).join('');
    results.querySelectorAll('.busqueda-result').forEach(btn=>{
      btn.addEventListener('click',()=>{
        if(btn.dataset.grupoPagar==='1')abrirGrupoPagarADesdeBusqueda(Number(btn.dataset.id),refrescar);
        else busquedaAbrirResultado(btn.dataset.seccion,Number(btn.dataset.id));
      });
    });
    results.querySelectorAll('[data-ver-todos]').forEach(btn=>{
      btn.addEventListener('click',()=>busquedaVerTodos(btn.dataset.verTodos));
    });
  }
  input.addEventListener('input',pintar);
  pintar();
}
