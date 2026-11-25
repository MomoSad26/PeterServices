/* ---------------------------------------------------------------------- *
 * PANEL — resumen operativo del día. Solo consulta datos existentes:
 * no modifica cálculos, saldos ni registros.
 * ---------------------------------------------------------------------- */
let panelDiaSeleccionado = 'Hoy';
function panelRangoDia(dia = panelDiaSeleccionado){
  const desde = new Date(todayRangeStart());
  if(dia === 'Ayer') desde.setDate(desde.getDate()-1);
  const siguiente = new Date(desde);
  siguiente.setDate(siguiente.getDate()+1);
  return {desde:desde.getTime(), hasta:siguiente.getTime()};
}
function panelRangoHoy(){ return panelRangoDia('Hoy'); }
function panelEsDelDia(ts, rango){
  const n = Number(ts);
  return Number.isFinite(n) && n>=rango.desde && n<rango.hasta;
}
function panelEsDeHoy(ts, rango){ return panelEsDelDia(ts, rango); }
function panelAgruparMontos(registros, campoDivisa, obtenerMonto){
  const grupos = new Map();
  registros.forEach(reg=>{
    const divisa = String(reg[campoDivisa] || '').trim();
    if(!divisa) return;
    const valor = Number(obtenerMonto(reg)) || 0;
    if(!grupos.has(divisa)) grupos.set(divisa, 0);
    grupos.set(divisa, round2(grupos.get(divisa)+valor));
  });
  return Array.from(grupos.entries()).map(([divisa,monto])=>({divisa,monto}));
}
function panelTextoMonto(monto){
  const n = round2(monto);
  return n>0 ? '+'+fmtMoney(n) : fmtMoney(n);
}
function panelValorPorDivisa(grupos){
  if(!grupos.length) return 'Sin movimientos';
  const primeros = grupos.slice(0,2).map(g=>`${panelTextoMonto(g.monto)} ${escapeDivisa(g.divisa)}`);
  if(grupos.length>2) primeros.push(`+${grupos.length-2} más ›`);
  return primeros.join(' · ');
}
function panelFila(icono, titulo, valor, accion, esMonto=false){
  const tag = accion ? 'button' : 'div';
  return `<${tag} class="panel-row ${accion?'panel-row-clickable':''}" ${accion?`type="button" data-panel-action="${accion}"`:''}>
    <span class="panel-row-icon" aria-hidden="true">${icono}</span>
    <span class="panel-row-label">${titulo}</span>
    <span class="panel-row-value ${esMonto?'subtle':''}">${valor}</span>
    ${accion?'<span class="panel-row-arrow" aria-hidden="true">›</span>':''}
  </${tag}>`;
}
function panelEstadoRespaldo(){
  const meta = DB.meta || {};
  const marcas = [Number(meta.ultimo_respaldo)||0, Number(meta.ultimo_respaldo_auto)||0].filter(Boolean);
  if(!marcas.length) return 'Nunca';
  const ultimo = Math.max(...marcas);
  if(fechaLocalISO(ultimo)===fechaLocalISO(Date.now())) return 'Hoy';
  const fechaUltimo = new Date(ultimo);
  fechaUltimo.setHours(0,0,0,0);
  const hoy = new Date();
  hoy.setHours(0,0,0,0);
  const dias = Math.max(1, Math.round((hoy.getTime()-fechaUltimo.getTime())/86400000));
  return `Hace ${dias} ${dias===1?'día':'días'}`;
}
const PANEL_DEUDA_VIEJA_DIAS = 7;
function renderPanel(content, conservarDia=false){
  if(!conservarDia) panelDiaSeleccionado = 'Hoy';
  const rango = panelRangoDia(panelDiaSeleccionado);
  const palabraDia = panelDiaSeleccionado === 'Ayer' ? 'ayer' : 'hoy';
  const enviosDiaTodos = (DB.envios||[]).filter(e=>panelEsDelDia(e.fecha_hora,rango));
  const enviosDia = enviosDiaTodos.filter(e=>!e.archivado);
  const gastosDia = (DB.gastos||[]).filter(g=>panelEsDelDia(g.fecha_hora,rango));
  const comprasDia = (DB.compras||[]).filter(c=>panelEsDelDia(c.fecha_hora,rango));
  const ventasDia = (DB.ventas||[]).filter(v=>panelEsDelDia(v.fecha_hora,rango));
  const cobrarPendiente = (DB.deudas||[]).filter(d=>d.tipo==='me_deben' && d.estado==='pendiente').length;
  const pagarPendiente = (DB.deudas||[]).filter(d=>d.tipo==='pagar_a' && d.estado==='pendiente').length;
  // Recordatorio: deudas pendientes registradas hace más de 7 días.
  const limiteViejas = Date.now() - PANEL_DEUDA_VIEJA_DIAS*86400000;
  const esVieja = d=> d.estado==='pendiente' && Number(d.creado_en||d.fecha||0) < limiteViejas;
  const cobrarViejas = (DB.deudas||[]).filter(d=>d.tipo==='me_deben' && esVieja(d)).length;
  const pagarViejas = (DB.deudas||[]).filter(d=>d.tipo==='pagar_a' && esVieja(d)).length;
  const viejasTexto = [cobrarViejas?`${cobrarViejas} me deben`:'', pagarViejas?`${pagarViejas} pagar a`:''].filter(Boolean).join(' · ');
  const gananciasAcumuladas = new Map(panelAgruparMontos(
    enviosDiaTodos.slice().sort((a,b)=>Number(b.fecha_hora||0)-Number(a.fecha_hora||0)),
    'divisa_ganancia', e=>e.ganancia
  ).map(g=>[g.divisa,g.monto]));
  enviosDiaTodos.forEach(e=>{
    obtenerGananciasAdicionalesEnvio(e).forEach(g=>{
      if(!g.divisa)return;
      gananciasAcumuladas.set(g.divisa,round2((gananciasAcumuladas.get(g.divisa)||0)+Number(g.cantidad||0)));
    });
  });
  const gananciasPorDivisa=Array.from(gananciasAcumuladas.entries()).map(([divisa,monto])=>({divisa,monto}));
  const gastosPorDivisa = panelAgruparMontos(
    gastosDia.slice().sort((a,b)=>Number(b.fecha_hora||0)-Number(a.fecha_hora||0)),
    'divisa', g=>-Math.abs(Number(g.cantidad)||0)
  );

  content.innerHTML = `
    <h1 class="section-title">📊 Panel</h1>
    <div class="panel-day-selector" role="group" aria-label="Día del Panel">
      <button type="button" class="btn ${panelDiaSeleccionado==='Hoy'?'btn-primary':'btn-outline'}" data-panel-dia="Hoy" aria-pressed="${panelDiaSeleccionado==='Hoy'}">Hoy</button>
      <button type="button" class="btn ${panelDiaSeleccionado==='Ayer'?'btn-primary':'btn-outline'}" data-panel-dia="Ayer" aria-pressed="${panelDiaSeleccionado==='Ayer'}">Ayer</button>
    </div>
    <div class="panel-date">Resumen del día · ${escapeHtml(fmtDateShort(rango.desde))}</div>
    <div class="panel-rows">
      ${panelFila('📤',`Envíos registrados ${palabraDia}`,String(enviosDia.length),'envios')}
      ${panelFila('⏳','Me deben:',String(cobrarPendiente),'cobrar')}
      ${panelFila('⏳','Pagar a:',String(pagarPendiente),'pagar')}
      ${viejasTexto ? panelFila('🔔',`Pendientes de más de ${PANEL_DEUDA_VIEJA_DIAS} días`,viejasTexto,cobrarViejas?'cobrar':'pagar') : ''}
      ${panelFila('💰',`Ganancia de ${palabraDia}`,panelValorPorDivisa(gananciasPorDivisa),'balance',true)}
      ${panelFila('🧾',`Gastos de ${palabraDia}`,panelValorPorDivisa(gastosPorDivisa),'balance',true)}
      ${panelFila('🛒',`Compras de ${palabraDia}`,String(comprasDia.length),'compras')}
      ${panelFila('💱',`Ventas de ${palabraDia}`,String(ventasDia.length),'ventas')}
      ${panelFila('🛵','Tarifas a mensajeros (semana)',panelValorPorDivisa(panelTotalesTarifas(panelRangoTarifas('Esta semana')).map(g=>({divisa:g.divisa,monto:-g.monto}))),'tarifas',true)}
      ${panelFila('⚠️','Respaldo',escapeHtml(panelEstadoRespaldo()),'respaldos')}
    </div>
  `;
  content.querySelectorAll('[data-panel-dia]').forEach(button=>{
    button.addEventListener('click',()=>{
      panelDiaSeleccionado = button.dataset.panelDia === 'Ayer' ? 'Ayer' : 'Hoy';
      renderPanel(content, true);
    });
  });
  content.querySelectorAll('[data-panel-action]').forEach(row=>{
    row.addEventListener('click',()=>{
      const accion = row.dataset.panelAction;
      const rangoActual = panelRangoDia(panelDiaSeleccionado);
      const esAyer = panelDiaSeleccionado === 'Ayer';
      if(accion==='envios'){
        historialFilters = esAyer
          ? {q:'',tipo:'Todos',fecha:'Personalizado',fechaDesde:rangoActual.desde,fechaHasta:rangoActual.hasta-1,forma:'Todas',divisa:'Todas'}
          : {q:'',tipo:'Todos',fecha:'Hoy',fechaDesde:null,fechaHasta:null,forma:'Todas',divisa:'Todas'};
        panelIrA('#/historial');
      }else if(accion==='cobrar'){
        panelIrA('#/deudas/me_deben');
      }else if(accion==='pagar'){
        panelIrA('#/deudas/pagar_a');
      }else if(accion==='balance'){
        if(esAyer){
          balancePeriod = 'Personalizado';
          balanceCustomDesde = rangoActual.desde;
          balanceCustomHasta = rangoActual.hasta-1;
        }else{
          balancePeriod = 'Hoy';
          balanceCustomDesde = null;
          balanceCustomHasta = null;
        }
        panelIrA('#/balance');
      }else if(accion==='gastos'){
        panelIrA('#/gastos');
      }else if(accion==='compras'){
        operacionesTab='compra';
        panelIrA('#/operaciones');
      }else if(accion==='ventas'){
        operacionesTab='ventas';
        panelIrA('#/operaciones');
      }else if(accion==='tarifas'){
        openInformeTarifasMensajeros();
      }else if(accion==='respaldos'){
        panelIrA('#/respaldos');
      }
    });
  });
}
function panelIrA(hash){
  if(location.hash===hash) route();
  else location.hash=hash;
}

/* ---------------------------------------------------------------------- *
 * INFORME DE TARIFAS POR MENSAJERO (solo lectura)
 * Lee la copia `tarifa_mensajero` guardada en cada deuda al pagar/cobrar, así
 * que refleja exactamente lo descontado aunque luego se edite el mensajero.
 * ---------------------------------------------------------------------- */
const PANEL_PERIODOS_TARIFAS = ['Esta semana','Semana pasada','Este mes','Mes pasado'];
let panelPeriodoTarifas = 'Esta semana';
function panelRangoTarifas(periodo){
  if(periodo==='Esta semana'||periodo==='Semana pasada'){
    const desde=new Date(startOfWeek());
    if(periodo==='Semana pasada')desde.setDate(desde.getDate()-7);
    const hasta=new Date(desde);hasta.setDate(hasta.getDate()+7);
    return {desde:desde.getTime(),hasta:hasta.getTime()};
  }
  const desde=new Date(startOfMonth());
  if(periodo==='Mes pasado')desde.setMonth(desde.getMonth()-1);
  const hasta=new Date(desde);hasta.setMonth(hasta.getMonth()+1);
  return {desde:desde.getTime(),hasta:hasta.getTime()};
}
function panelTarifasEnRango(rango){
  return (DB.deudas||[]).filter(d=>d.tarifa_mensajero && panelEsDelDia(d.tarifa_mensajero.fecha||d.fecha_cierre,rango));
}
// [{divisa, monto}] con el total pagado en tarifas en el rango.
function panelTotalesTarifas(rango){
  return panelAgruparMontos(panelTarifasEnRango(rango).map(d=>d.tarifa_mensajero),'divisa',t=>t.monto);
}
// [{clave, nombre, viajes, totales:[{divisa,monto}]}] ordenado por nombre.
function panelTarifasPorMensajero(rango){
  const porMensajero=new Map();
  panelTarifasEnRango(rango).forEach(d=>{
    const t=d.tarifa_mensajero;
    const actual=t.mensajero_id!=null?(DB.mensajeros||[]).find(m=>m.id===t.mensajero_id):null;
    const clave=t.mensajero_id!=null?'id:'+t.mensajero_id:'nombre:'+normalizarTexto(t.mensajero_nombre||'');
    if(!porMensajero.has(clave))porMensajero.set(clave,{clave,nombre:actual?.nombre||t.mensajero_nombre||'Mensajero',viajes:0,tarifas:[]});
    const g=porMensajero.get(clave);g.viajes++;g.tarifas.push(t);
  });
  return [...porMensajero.values()].map(g=>({clave:g.clave,nombre:g.nombre,viajes:g.viajes,totales:panelAgruparMontos(g.tarifas,'divisa',t=>t.monto)}))
    .sort((a,b)=>a.nombre.localeCompare(b.nombre,'es'));
}
function openInformeTarifasMensajeros(){
  const pintar=()=>{
    const rango=panelRangoTarifas(panelPeriodoTarifas);
    const filas=panelTarifasPorMensajero(rango);
    const totales=panelTotalesTarifas(rango);
    const txt=lista=>lista.map(g=>`${fmtMoney(g.monto)} ${escapeDivisa(g.divisa)}`).join(' · ');
    const cuerpo=document.getElementById('itm-cuerpo');
    if(!cuerpo)return;
    document.querySelectorAll('[data-itm-periodo]').forEach(b=>{
      const activo=b.dataset.itmPeriodo===panelPeriodoTarifas;
      b.className='btn '+(activo?'btn-primary':'btn-outline');b.setAttribute('aria-pressed',String(activo));
    });
    cuerpo.innerHTML=`
      <div class="panel-date">${escapeHtml(fmtDateShort(rango.desde))} – ${escapeHtml(fmtDateShort(rango.hasta-1))}</div>
      ${filas.length?filas.map(f=>`<div class="sumrow"><span class="k">🛵 ${escapeHtml(f.nombre)} · ${f.viajes} ${f.viajes===1?'viaje':'viajes'}</span><span class="v">${txt(f.totales)}</span></div>`).join('')
        +`<div class="sumrow" style="font-weight:800;"><span class="k">Total</span><span class="v">${txt(totales)}</span></div>`
        :emptyState('🛵','No se pagaron tarifas en este periodo')}`;
  };
  openModal(`
    <div class="modal-title">🛵 Tarifas a mensajeros</div>
    <div class="panel-day-selector" role="group" aria-label="Periodo" style="flex-wrap:wrap;">
      ${PANEL_PERIODOS_TARIFAS.map(p=>`<button type="button" class="btn btn-outline" data-itm-periodo="${p}">${p}</button>`).join('')}
    </div>
    <div class="card" style="box-shadow:none;border:1px solid var(--line-main);padding:12px;margin-top:8px;" id="itm-cuerpo"></div>
    <div class="modal-actions"><button class="btn btn-outline btn-block" id="itm-cerrar">Cerrar</button></div>
  `);
  document.getElementById('itm-cerrar').onclick=closeModal;
  document.querySelectorAll('[data-itm-periodo]').forEach(b=>b.onclick=()=>{panelPeriodoTarifas=b.dataset.itmPeriodo;pintar();});
  pintar();
}
