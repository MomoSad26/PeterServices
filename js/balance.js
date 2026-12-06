/* ---------------------------------------------------------------------- *
 * 16. MENÚ 10 — BALANCE
 * ---------------------------------------------------------------------- */
let balancePeriod = 'Hoy';
let balanceCustomDesde = null, balanceCustomHasta = null;

function periodStart(period){
  if(period==='Hoy') return todayRangeStart();
  if(period==='Semanal') return startOfWeek();
  if(period==='Mensual') return startOfMonth();
  if(period==='Anual') return startOfYear();
  if(period==='Personalizado') return balanceCustomDesde;
  return null;
}
function periodEnd(period){
  if(period==='Hoy'){
    const fin = new Date();
    fin.setHours(23,59,59,999);
    return fin.getTime();
  }
  if(period==='Personalizado') return balanceCustomHasta;
  return null;
}

function computeFilteredBalance(period){
  const start = periodStart(period);
  const end = periodEnd(period);
  const totals = {};

  function inRange(ts){
    if(ts === null || ts === undefined) return false;
    if(start !== null && start !== undefined && ts < start) return false;
    if(end !== null && end !== undefined && ts > end) return false;
    return true;
  }

  function add(divisa, monto){
    if(!divisa) return;
    totals[divisa] = round2((totals[divisa] || 0) + Number(monto || 0));
  }

     // ENVÍOS: los movimientos se agrupan por la fecha del envío.
  DB.envios.filter(e => inRange(e.fecha_hora)).forEach(e => {
    const entregas=obtenerEntregasEnvio(e);
    if(envioDescuentaAhora(e)){
      entregas.forEach(split=>{
        add(split.divisa,-Number(split.cantidad||0));
        if(mismasDivisas(split.divisa,e.divisa_ganancia)) add(e.divisa_ganancia,Number(split.cantidad||0));
      });
    }
    add(e.divisa_ganancia,Number(e.ganancia||0));
    obtenerGananciasAdicionalesEnvio(e).forEach(g=>add(g.divisa,g.cantidad));
  });

  // VENTAS
  DB.ventas.filter(v => inRange(v.fecha_hora)).forEach(v => {
    add(v.divisa_vendida, -Number(v.cantidad_vendida || 0));
    if(!v.registra_deuda){
      add(v.divisa_recibida, Number(v.cantidad_recibida || 0));
    }
  });

  // COMPRAS
  DB.compras.filter(c => inRange(c.fecha_hora)).forEach(c => {
    add(c.divisa_comprada, Number(c.cantidad_comprada || 0));
    if(!c.registra_deuda){
      add(c.divisa_pagada, -Number(c.cantidad_pagada || 0));
    }
  });

  // TRANSFERENCIAS INTERNAS: salida en origen y entrada en destino.
  (DB.transferencias||[]).filter(t=>inRange(t.fecha_hora)).forEach(t=>{
    add(t.divisa_origen,-Number(t.cantidad_origen||0));
    add(t.divisa_destino,Number(t.cantidad_destino||0));
  });

  // GASTOS
  DB.gastos.filter(g => inRange(g.fecha_hora)).forEach(g => {
    add(g.divisa, -Number(g.cantidad || 0));
  });

  // IN/OUT
  DB.in_out.filter(io => inRange(io.fecha_hora)).forEach(io => {
    add(io.divisa, io.tipo === 'entrada' ? Number(io.cantidad || 0) : -Number(io.cantidad || 0));
  });

    // DEUDAS
  // DEUDAS
  DB.deudas.forEach(d => {
    // Tarifa del mensajero descontada al pagar la deuda (gasto operativo).
    if(d.tarifa_mensajero && inRange(d.tarifa_mensajero.fecha || d.fecha_cierre)){
      add(d.tarifa_mensajero.divisa, -Number(d.tarifa_mensajero.monto || 0));
    }
    if(d.tipo === 'me_deben'){
      if(meDebenRestaAlCrear(d) && inRange(d.creado_en || d.fecha)){
        add(d.divisa, -Number(d.monto || 0));
      }
      if(meDebenSumaAlCobrar(d) && d.estado === 'cobrado' && inRange(d.fecha_cierre)){
        add(d.divisa, Number(d.monto || 0));
      }
    } else if(d.tipo === 'pagar_a'){
      if(d.origen === 'envio'){
        const envio=DB.envios.find(e=>e.id===d.origen_id);
        if(envio&&deudaDescuentaAlPagar(d)&&d.estado==='pagado'&&inRange(d.fecha_cierre)){
          add(d.divisa,-Number(d.monto||0));
        }
      } else {
        const restaAlPagar = d.afecta_balance || d.origen === 'compra';
        if(restaAlPagar && d.estado === 'pagado' && inRange(d.fecha_cierre)){
          add(d.divisa, -Number(d.monto || 0));
        }
      }
    }
  });

  return totals;
} 

/* Copia texto sin modificar el saldo persistido. El fallback cubre WebViews
   donde la Clipboard API no está disponible o no concede permiso. */
async function copiarTextoBalanceAlPortapapeles(texto){
  try{
    if(navigator.clipboard && typeof navigator.clipboard.writeText==='function'){
      await navigator.clipboard.writeText(texto);
      return true;
    }
  }catch(err){
    // Intenta el método compatible con WebViews antiguos.
  }
  const area=document.createElement('textarea');
  area.value=texto;
  area.setAttribute('readonly','');
  area.style.position='fixed';
  area.style.top='-1000px';
  area.style.left='-1000px';
  area.style.opacity='0';
  document.body.appendChild(area);
  area.select();
  area.setSelectionRange(0,area.value.length);
  let copiado=false;
  try{ copiado=document.execCommand('copy'); }catch(err){}
  area.remove();
  return copiado;
}

function renderBalance(content){
  content.innerHTML = `
    <h1 class="section-title">Balance del negocio</h1>
    <button class="btn btn-gold btn-block" id="b-registrar-envio" style="margin-bottom:16px;">➕ Registrar envío</button>

    <h3 style="font-size:14px;color:var(--heading);margin-bottom:8px;">Balance filtrado</h3>
    <div class="chip-row" id="b-period-chips">
      ${['Hoy','Semanal','Mensual','Anual','Personalizado'].map(p=>`<div class="chip ${balancePeriod===p?'active':''}" data-v="${p}">${p}</div>`).join('')}
    </div>
    <div id="b-custom-range" class="two-col" style="display:${balancePeriod==='Personalizado'?'grid':'none'};margin-bottom:12px;">
      <input type="date" id="b-desde" value="${balanceCustomDesde? fechaLocalISO(balanceCustomDesde):''}">
      <input type="date" id="b-hasta" value="${balanceCustomHasta? fechaLocalISO(balanceCustomHasta):''}">
    </div>
    <div class="bal-grid" id="b-filtered"></div>

    <div class="divider"></div>
    <h3 style="font-size:14px;color:var(--heading);margin-bottom:8px;">Balance general (saldo acumulado)</h3>
    <div class="subtle" style="margin-bottom:10px;">Toca un saldo para editarlo manualmente. Toca el nombre para ver su historial.</div>
    <div class="two-col" style="margin-bottom:12px;">
      <button class="btn btn-outline btn-block" id="b-add-divisa">➕ Agregar divisa</button>
      <button class="btn btn-outline btn-block" id="b-del-divisa">🗑️ Eliminar divisa</button>
    </div>
    <div class="bal-grid" id="b-general"></div>
  `;

  function refreshFiltered(){
    const totals = computeFilteredBalance(balancePeriod);
    const el = document.getElementById('b-filtered');
    const divisasConMovimiento = divisasOrdenadasParaBalance().filter(d => {
      const v = Number(totals[d.nombre] || 0);
      return v < -0.5 || v > 0.5;
    });
    el.innerHTML = divisasConMovimiento.length
      ? divisasConMovimiento.map(d=>{
          const v = totals[d.nombre] || 0;
          return `<div class="bal-card" data-divisa="${escapeHtml(d.nombre)}">
            <div class="name">${escapeDivisa(d.nombre)}</div>
            <div class="amt ${v<0?'neg':(v>0?'pos':'')}">
              ${v>0?'+':''}${fmtMoney(v)}
            </div>
          </div>`;
        }).join('')
      : `<div class="empty-state" style="grid-column:1/-1;">
          <div class="ei">📊</div>
          Sin movimientos en este período
        </div>`;
  }

  function refreshGeneral(){
    const el = document.getElementById('b-general');
    el.innerHTML = divisasOrdenadasParaBalance().map(d=>`
      <div class="bal-card" data-divisa="${escapeHtml(d.nombre)}">
        <div class="name" data-action="ver">${escapeDivisa(d.nombre)}</div>
        <div style="display:flex;align-items:center;gap:8px;">
          <div class="amt ${d.saldo<0?'neg':''}" data-action="editar" style="flex:1;">${fmtMoney(d.saldo)}</div>
          <button class="eye-btn" data-action="historial" aria-label="Historial de movimientos">👁️</button>
        </div>
        <div class="bal-card-actions">
          <button type="button" class="bal-edit" data-action="editar">✎ Editar divisa</button>
          <button type="button" class="bal-copy-btn" data-action="copiar"
            aria-label="Copiar valor de ${escapeHtml(nombreDivisaVisible(d.nombre))}"
            title="Copiar valor">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <rect x="8" y="8" width="12" height="13" rx="2"></rect>
              <path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h3"></path>
            </svg>
          </button>
        </div>
      </div>`).join('');
    el.querySelectorAll('.bal-card').forEach(card=>{
      const nombre = card.dataset.divisa;
      card.querySelector('[data-action="ver"]').onclick = ()=>{
        historialFilters = {q:'', tipo:'Todos', fecha:'Todo', fechaDesde:null, fechaHasta:null, forma:'Todas', divisa:nombre};
        location.hash = '#/historial';
      };
      card.querySelectorAll('[data-action="editar"]').forEach(elx=>{
        elx.onclick = ()=>editarDivisa(nombre, refreshGeneral);
      });
      const botonCopiar=card.querySelector('[data-action="copiar"]');
      botonCopiar.onclick=async e=>{
        e.preventDefault();
        e.stopPropagation();
        const divisaActual=findDivisa(nombre);
        if(!divisaActual) return;
        // Usa saldo y etiqueta visibles actuales de la tarjeta, no campos del editor.
        const texto=`${fmtMoney(divisaActual.saldo)} ${nombreDivisaVisible(divisaActual.nombre)}`;
        const copiado=await copiarTextoBalanceAlPortapapeles(texto);
        if(!copiado) return;
        botonCopiar.innerHTML='✓';
        if(botonCopiar._temporizadorCopiado) clearTimeout(botonCopiar._temporizadorCopiado);
        botonCopiar._temporizadorCopiado=setTimeout(()=>{
          if(!botonCopiar.isConnected) return;
          botonCopiar.innerHTML='<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="8" y="8" width="12" height="13" rx="2"></rect><path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h3"></path></svg>';
          botonCopiar._temporizadorCopiado=null;
        },2000);
      };
      card.querySelector('[data-action="historial"]').onclick = ()=> openHistorialDivisa(nombre);
    });
  }

  document.getElementById('b-registrar-envio').onclick = ()=>{ location.hash = '#/envio'; };

  document.querySelectorAll('#b-period-chips .chip').forEach(c=>{
    c.onclick = ()=>{
      balancePeriod = c.dataset.v;
      document.querySelectorAll('#b-period-chips .chip').forEach(x=>x.classList.remove('active')); c.classList.add('active');
      document.getElementById('b-custom-range').style.display = balancePeriod==='Personalizado' ? 'grid' : 'none';
      refreshFiltered();
    };
  });
  document.getElementById('b-desde').addEventListener('change', e=>{ balanceCustomDesde = e.target.value? fechaInputAInicioDeDiaLocal(e.target.value):null; refreshFiltered(); });
  document.getElementById('b-hasta').addEventListener('change', e=>{ balanceCustomHasta = e.target.value? fechaInputAFinDeDiaLocal(e.target.value):null; refreshFiltered(); });

  document.getElementById('b-add-divisa').onclick = ()=>{
    promptText('Nueva divisa', (val)=>{
      if(!val) return;
      addDivisa(val);
      toast('Divisa agregada');
      refreshGeneral(); refreshFiltered();
    });
  };
  document.getElementById('b-del-divisa').onclick = ()=> openEliminarDivisaModal(()=>{ refreshGeneral(); refreshFiltered(); });

  refreshFiltered();
  refreshGeneral();
}

function openEliminarDivisaModal(onDone){
  const divisas = DB.divisas.slice().sort((a,b)=>(a.orden||0)-(b.orden||0));
  openModal(`
    <div class="modal-title">Eliminar divisa</div>
    <div class="subtle" style="margin:8px 0 12px;">Selecciona la divisa que deseas eliminar. Solo se puede eliminar si su saldo es 0.</div>
    <div id="ed-list">${divisas.length ? divisas.map(d=>`
      <div class="list-item" data-nombre="${escapeHtml(d.nombre)}">
        <div class="avatar">💱</div>
        <div class="li-main">
          <div class="li-title">${escapeDivisa(d.nombre)}</div>
        </div>
        <div class="li-trail">
          <div class="li-amount ${d.saldo<0?'neg':''}">${fmtMoney(d.saldo)}</div>
        </div>
      </div>`).join('') : emptyState('💱','No hay divisas registradas')}</div>
    <div class="modal-actions"><button class="btn btn-outline btn-block" id="ed-cancel">Cancelar</button></div>
  `);
  document.getElementById('ed-cancel').onclick = closeModal;
  document.querySelectorAll('#ed-list .list-item').forEach(li=>{
    li.onclick = ()=>{
      const nombre = li.dataset.nombre;
      const d = findDivisa(nombre);
      closeModal();
      if(!d) return;
      if(round2(d.saldo) !== 0){
        alertDialog('No se puede eliminar', `No se puede eliminar la divisa ${escapeDivisa(nombre)} porque tiene un saldo de ${fmtMoney(d.saldo)}. Para eliminarla, primero debe ajustar el saldo a cero (ej: usando In/Out o editando manualmente el saldo).`);
        return;
      }
      const trabajadoresConFondo=(DB.trabajadores||[]).filter(t=>Number(t.fondo?.[nombre]||0)>0);
      if(trabajadoresConFondo.length){
        alertDialog('No se puede eliminar',`Hay fondos de ${trabajadoresConFondo.length} trabajador(es) asignados en esta divisa. Devuelva o resuelva esos fondos antes de eliminarla.`);
        return;
      }
      const activos = contarRegistrosActivosDeDivisa(nombre);
      if(activos > 0){
        alertDialog('No se puede eliminar', `Esta divisa tiene ${activos} registro${activos===1?'':'s'} activo${activos===1?'':'s'} asociado${activos===1?'':'s'}. Archívelos primero si desea eliminarla.`);
        return;
      }
      // Mensajeros que descuentan su tarifa en esta divisa: se ofrece
      // cambiarla antes de borrar, o su tarifa dejaría de cobrarse.
      const mensajerosDivisa=(DB.mensajeros||[]).filter(m=>m.divisa_descuento===nombre);
      if(mensajerosDivisa.length){
        reasignarDivisaMensajeros(nombre,mensajerosDivisa,(cambiar)=>continuarEliminarDivisa(nombre,onDone,cambiar));
        return;
      }
      continuarEliminarDivisa(nombre,onDone);
    };
  });
}

// `antes`: cambios que se aplican solo si se confirma el borrado.
function continuarEliminarDivisa(nombre,onDone,antes){
  const archivados = contarRegistrosArchivadosDeDivisa(nombre);
  if(archivados > 0){
    const esSingular = archivados===1;
    confirmDialog(
      `Esta divisa tiene ${archivados} registro${esSingular?'':'s'} archivado${esSingular?'':'s'} asociado${esSingular?'':'s'}. Al eliminarla, ${esSingular?'ese registro también se eliminará':'esos registros también se eliminarán'} permanentemente del historial. Los saldos de las demás divisas no se modificarán. ¿Continuar?`,
      ()=>{
        antes && antes();
        eliminarDivisaYArchivadosAsociados(nombre);
        toast(`Divisa eliminada junto con ${archivados} registro${esSingular?'':'s'} archivado${esSingular?'':'s'}`);
        onDone && onDone();
      },
      {okLabel:'Eliminar', cancelLabel:'Cancelar', danger:true}
    );
    return;
  }
  confirmDialog(`¿Estás seguro de que deseas eliminar la divisa ${escapeDivisa(nombre)}? Esta acción no se puede deshacer.`, ()=>{
    antes && antes();
    DB.divisas = DB.divisas.filter(x=>x.nombre!==nombre);
    renumerarOrdenBalance();
    save(); toast('Divisa eliminada'); onDone && onDone();
  }, {okLabel:'Aceptar', cancelLabel:'Cancelar'});
}
function reasignarDivisaMensajeros(nombre,mensajeros,continuar){
  const otras=DB.divisas.filter(x=>x.nombre!==nombre);
  openModal(`
    <div class="modal-title">Divisa usada por mensajeros</div>
    <div class="modal-msg">${mensajeros.length===1?'Este mensajero descuenta':'Estos mensajeros descuentan'} su tarifa en ${escapeDivisa(nombre)}: <b>${mensajeros.map(m=>escapeHtml(m.nombre)).join(', ')}</b>. Elige la nueva divisa de descuento antes de eliminarla.</div>
    <label class="field-label">Nueva divisa de descuento</label>
    <select id="rdm-divisa" class="picker"><option value="">— Ninguna (no se cobrará tarifa) —</option>${otras.map(x=>`<option value="${escapeHtml(x.nombre)}">${escapeHtml(nombreDivisaVisible(x.nombre))}</option>`).join('')}</select>
    <div class="modal-actions"><button class="btn btn-primary btn-block" id="rdm-ok">Cambiar y continuar</button></div>
    <div class="modal-actions"><button class="btn btn-outline btn-block" id="rdm-cancel">Cancelar</button></div>
  `);
  document.getElementById('rdm-cancel').onclick=closeModal;
  document.getElementById('rdm-ok').onclick=()=>{
    const nueva=document.getElementById('rdm-divisa').value||null;
    closeModal();
    // El cambio se aplica (y se guarda con el mismo save) solo si se confirma el borrado.
    continuar(()=>mensajeros.forEach(m=>{m.divisa_descuento=nueva;}));
  };
}

function movimientosDeDivisa(nombre){
  const mov = [];
  
  // =====================================================
  // ENVÍOS
  // =====================================================
  DB.envios.forEach(e=>{
    const concepto=entityNameForEnvio(e);
    const entregas=obtenerEntregasEnvio(e);
    if(envioDescuentaAhora(e)){
      entregas.forEach((split,i)=>{
        if(split.divisa===nombre) mov.push({fecha:e.fecha_hora,tipo:'Envío',concepto:`Entrega ${i+1} — ${concepto}`,monto:-Number(split.cantidad||0),origen:'envio',origenId:e.id});
        if(mismasDivisas(split.divisa,e.divisa_ganancia) && e.divisa_ganancia===nombre){
          mov.push({fecha:e.fecha_hora,tipo:'Envío',concepto:`Reposición entrega ${i+1} — ${concepto}`,monto:Number(split.cantidad||0),origen:'envio',origenId:e.id});
        }
      });
    }
    if(e.divisa_ganancia===nombre){
      mov.push({fecha:e.fecha_hora,tipo:'Envío',concepto:`Ganancia principal — ${concepto}`,monto:Number(e.ganancia||0),origen:'envio',origenId:e.id});
    }
    obtenerGananciasAdicionalesEnvio(e).forEach((g,i)=>{
      if(g.divisa===nombre) mov.push({fecha:e.fecha_hora,tipo:'Envío',concepto:`Ganancia adicional ${i+1} — ${concepto}`,monto:Number(g.cantidad||0),origen:'envio',origenId:e.id});
    });
  });

  // =====================================================
  // VENTAS
  // =====================================================
  DB.ventas.forEach(v=>{
    if(v.divisa_vendida === nombre){
      mov.push({fecha:v.fecha_hora, tipo:'Venta', concepto:`Venta → ${v.divisa_recibida}`, monto:-(v.cantidad_vendida||0), origen:'venta', origenId:v.id});
    }
    if(v.divisa_recibida === nombre && !v.registra_deuda){
      mov.push({fecha:v.fecha_hora, tipo:'Venta', concepto:`Venta de ${v.divisa_vendida}`, monto:(v.cantidad_recibida||0), origen:'venta', origenId:v.id});
    }
  });

  // =====================================================
  // COMPRAS
  // =====================================================
  DB.compras.forEach(c=>{
    if(c.divisa_comprada === nombre){
      mov.push({fecha:c.fecha_hora, tipo:'Compra', concepto:`Compra de ${c.divisa_pagada}`, monto:(c.cantidad_comprada||0), origen:'compra', origenId:c.id});
    }
    if(c.divisa_pagada === nombre && !c.registra_deuda){
      mov.push({fecha:c.fecha_hora, tipo:'Compra', concepto:`Pago de compra`, monto:-(c.cantidad_pagada||0), origen:'compra', origenId:c.id});
    }
  });

  // =====================================================
  // TRANSFERENCIAS INTERNAS
  // =====================================================
  (DB.transferencias||[]).forEach(t=>{
    if(t.divisa_origen===nombre) mov.push({fecha:t.fecha_hora,tipo:'Transferencia',concepto:`Transferencia a ${t.divisa_destino}`,monto:-Number(t.cantidad_origen||0),origen:'transferencia',origenId:t.id});
    if(t.divisa_destino===nombre) mov.push({fecha:t.fecha_hora,tipo:'Transferencia',concepto:`Transferencia desde ${t.divisa_origen}`,monto:Number(t.cantidad_destino||0),origen:'transferencia',origenId:t.id});
  });

  // =====================================================
  // GASTOS
  // =====================================================
  DB.gastos.forEach(g=>{
    if(g.divisa === nombre){
      mov.push({fecha:g.fecha_hora, tipo:'Gasto', concepto:g.concepto, monto:-(g.cantidad||0), origen:'gasto', origenId:g.id});
    }
  });

  // =====================================================
  // IN/OUT
  // =====================================================
  DB.in_out.forEach(io=>{
    if(io.divisa === nombre){
      mov.push({
        fecha:io.fecha_hora,
        tipo:'In/Out',
        concepto: io.nota || (io.tipo==='entrada' ? 'Entrada manual' : 'Salida manual'),
        monto: io.tipo==='entrada' ? (io.cantidad||0) : -(io.cantidad||0),
        origen:'in_out',
        origenId:io.id
      });
    }
  });

  // =====================================================
  // DEUDAS
  // =====================================================
  DB.deudas.forEach(d=>{
    // Tarifa del mensajero: movimiento propio, separado del pago de la entrega.
    if(d.tarifa_mensajero && d.tarifa_mensajero.divisa === nombre){
      mov.push({
        fecha:d.tarifa_mensajero.fecha || d.fecha_cierre,
        tipo:'Tarifa mensajero',
        concepto:`Tarifa de ${d.tarifa_mensajero.mensajero_nombre || 'mensajero'}`,
        monto:-(Number(d.tarifa_mensajero.monto)||0),
        origen:'deuda',
        origenId:d.id
      });
    }
    // ------------------------------------------------
    // ME DEBEN
    // ------------------------------------------------
    if(d.tipo === 'me_deben'){
      if(d.divisa !== nombre) return;
      if(meDebenRestaAlCrear(d)){
        mov.push({fecha:d.creado_en||d.fecha, tipo:'Préstamo', concepto:`Préstamo a ${d.persona}`, monto:-(d.monto||0), origen:'deuda', origenId:d.id});
        if(d.estado === 'cobrado' && d.fecha_cierre){
          mov.push({fecha:d.fecha_cierre, tipo:'Préstamo', concepto:`Cobro de ${d.persona}`, monto:(d.monto||0), origen:'deuda', origenId:d.id});
        }
      } else if(meDebenSumaAlCobrar(d) && d.estado === 'cobrado' && d.fecha_cierre){
        const tipoMov = d.origen === 'venta' ? 'Venta cobrada' : 'Sumar al cobrar';
        mov.push({fecha:d.fecha_cierre, tipo:tipoMov, concepto:`Cobro de ${d.persona}`, monto:(d.monto||0), origen:'deuda', origenId:d.id});
      }

    // ------------------------------------------------
    // PAGAR A
    // ------------------------------------------------
    } else if(d.tipo === 'pagar_a'){
      
      // ------------------------------------------------------------
      // DEUDA ORIGINADA POR UN ENVÍO (SWITCH OFF)
      // ------------------------------------------------------------
      if(d.origen === 'envio'){
        // La ganancia de este envío ya aparece como movimiento en la
        // sección ENVÍOS de arriba (se reconoce al registrarlo). Pagar
        // la deuda solo genera un movimiento adicional si la divisa
        // entregada es DISTINTA de la divisa de la ganancia (porque
        // entonces esa salida de dinero nunca se había registrado). Si
        // es la misma divisa, pagar la deuda no mueve el balance y no
        // se agrega ningún movimiento extra aquí (evita contar la
        // ganancia dos veces).
        const envio = DB.envios.find(e => e.id === d.origen_id);
        const debeDescontar = deudaDescuentaAlPagar(d);
        if(debeDescontar && d.estado === 'pagado' && d.fecha_cierre && d.divisa === nombre){
          mov.push({
            fecha:d.fecha_cierre,
            tipo:'Envío pagado',
            concepto:`Pago a ${d.persona}`,
            monto:-(d.monto||0),
            origen:'deuda',
            origenId:d.id
          });
        }

      // ------------------------------------------------------------
      // OTRAS DEUDAS DE PAGAR A:
      // ------------------------------------------------------------
      } else {
        if(d.divisa !== nombre) return;
        const restaAlPagar = d.afecta_balance || d.origen === 'compra';
        if(restaAlPagar && d.estado === 'pagado' && d.fecha_cierre){
          const tipoMov = d.origen === 'compra' ? 'Compra pagada' : 'Deuda pagada';
          mov.push({
            fecha:d.fecha_cierre,
            tipo:tipoMov,
            concepto:`Pago a ${d.persona}`,
            monto:-(d.monto||0),
            origen:'deuda',
            origenId:d.id
          });
        }
      }
    }
  });

  // Los conceptos pueden contener nombres internos dentro de frases históricas.
  mov.forEach(m=>{m.concepto=textoDivisasVisibles(m.concepto);});

  // =====================================================
  // ORDENAR Y CALCULAR SALDO ACUMULADO
  // =====================================================
  mov.sort((a,b)=>compararFechaIdDesc(
    a.fecha,a.origenId,b.fecha,b.origenId,
    [a.origen,a.tipo,a.concepto,a.divisa,a.monto].map(v=>String(v??'')).join('\\u001f'),
    [b.origen,b.tipo,b.concepto,b.divisa,b.monto].map(v=>String(v??'')).join('\\u001f')
  ));
  const divisaObj = findDivisa(nombre);
  let saldoActual = divisaObj ? divisaObj.saldo : 0;
  mov.forEach(m => {
    m.saldoAcumulado = saldoActual;
    saldoActual = round2(saldoActual - m.monto);
  });
  
  return mov;
}

function volverDesdeDetalleMovimiento(){
  const divisa = retornoHistorialDivisa;
  retornoHistorialDivisa = null;
  closeModal();
  if(divisa) openHistorialDivisa(divisa);
}

function volverDesdeEnvioDetalle(){
  const divisa = retornoHistorialDivisa;
  retornoHistorialDivisa = null;
  if(divisa){
    // Deja que el router complete el cambio de ruta antes de reabrir el modal.
    // Abrirlo aquí mismo provoca que el hashchange posterior lo cierre otra vez.
    historialDivisaPendienteAlEntrarBalance = divisa;
    location.hash = '#/balance';
  } else {
    history.back();
  }
}

let historialDivisaScrollPorDivisa = {}; // guarda el scroll interno de #hd-list, por nombre de divisa
let historialDivisaFiltro = 'todos'; // (antes era una global implícita sin declarar)

function openHistorialDivisa(nombre){
  historialDivisaFiltro = 'todos';
  const movimientos = movimientosDeDivisa(nombre);
  const scrollAlAbrir = historialDivisaScrollPorDivisa[nombre] || 0;

  openModal(`
    <div class="modal-title">Historial — ${escapeDivisa(nombre)}</div>
    <div class="chip-row" id="hd-chips" style="margin-top:10px;">
      <div class="chip active" data-v="todos">📊 Todos</div>
      <div class="chip" data-v="ingresos">📈 Ingresos</div>
      <div class="chip" data-v="egresos">📉 Egresos</div>
    </div>
    <div id="hd-list" style="max-height:55vh;overflow-y:auto;"></div>
    <div class="modal-actions"><button class="btn btn-outline btn-block" id="hd-cerrar">Cerrar</button></div>
  `);

  // Se registra el scroll en tiempo real (no solo al hacer clic en un movimiento),
  // así queda cubierto sin importar cómo se cierre el modal: botón "Cerrar",
  // tocando fuera del modal, o entrando al detalle de un movimiento y volviendo.
  document.getElementById('hd-list').addEventListener('scroll', (e)=>{
    historialDivisaScrollPorDivisa[nombre] = e.target.scrollTop;
  });

  function refresh(){
    const el = document.getElementById('hd-list');
    let items = movimientos;
    if(historialDivisaFiltro==='ingresos') items = movimientos.filter(m=>m.monto>0);
    if(historialDivisaFiltro==='egresos') items = movimientos.filter(m=>m.monto<0);
    el.innerHTML = items.length ? items.map((m,i)=>`
      <div class="card hd-mov-item" data-i="${i}" style="box-shadow:none;border:1px solid var(--line-main);padding:10px 12px;margin-bottom:8px;cursor:pointer;">
        <div style="display:flex;justify-content:space-between;align-items:flex-start;">
          <div>
            <div style="font-weight:700;font-size:14px;">${escapeHtml(m.tipo)}</div>
            <div class="subtle">${escapeHtml(m.concepto)}</div>
            <div class="subtle">${fmtDate(m.fecha)}</div>
          </div>
          <div style="text-align:right;">
            <div style="font-weight:800;font-size:15px;color:${m.monto<0?'var(--red-text)':'var(--green-text)'};">${m.monto<0?'-':'+'}${fmtMoney(Math.abs(m.monto))}</div>
            <div class="subtle">Saldo: ${fmtMoney(m.saldoAcumulado)}</div>
            <div class="subtle" style="margin-top:2px;">Ver detalle ›</div>
          </div>
        </div>
      </div>`).join('') : emptyState('📭','Sin movimientos en esta categoría');
    aplicarZebra(el, items.length);
    el.querySelectorAll('.hd-mov-item').forEach(card=>{
      card.onclick = ()=>{
        const m = items[Number(card.dataset.i)];
        if(m){
          retornoHistorialDivisa = nombre;
          irADetalleOriginal(m.origen, m.origenId);
        }
      };
    });
  }

  document.querySelectorAll('#hd-chips .chip').forEach(c=>{
    c.onclick = ()=>{
      historialDivisaFiltro = c.dataset.v;
      document.querySelectorAll('#hd-chips .chip').forEach(x=>x.classList.remove('active'));
      c.classList.add('active');
      refresh();
    };
  });
  document.getElementById('hd-cerrar').onclick = closeModal;
  refresh();
  if(scrollAlAbrir){
    const el = document.getElementById('hd-list');
    requestAnimationFrame(()=>{ requestAnimationFrame(()=>{ el.scrollTop = scrollAlAbrir; }); });
  }
}

function irADetalleOriginal(origen, origenId){
  const existe = (
    (origen==='envio'  && DB.envios.some(x=>x.id===origenId)) ||
    (origen==='venta'  && DB.ventas.some(x=>x.id===origenId)) ||
    (origen==='compra' && DB.compras.some(x=>x.id===origenId)) ||
    (origen==='gasto'  && DB.gastos.some(x=>x.id===origenId)) ||
    (origen==='in_out' && DB.in_out.some(x=>x.id===origenId)) ||
    (origen==='deuda'  && DB.deudas.some(x=>x.id===origenId)) ||
    (origen==='transferencia' && (DB.transferencias||[]).some(x=>x.id===origenId))
  );
  if(!existe){
    alertDialog('Registro no encontrado', 'No se pudo encontrar el registro original. Es posible que haya sido eliminado.');
    return;
  }
  if(origen === 'envio'){
    // No usar closeModal(): dispara history.back() y puede competir con la
    // navegación al detalle, haciendo que el hash vuelva a Balance.
    closeModalSinHistoryBack();
    location.hash = `#/envio-detalle/${origenId}`;
    return;
  }
  closeModal();
  switch(origen){
    case 'venta':  openVentaDetalle(origenId, route); break;
    case 'compra': openCompraDetalle(origenId, route); break;
    case 'gasto':  openGastoDetalle(origenId, route); break;
    case 'in_out': openInOutDetalle(origenId, route); break;
    case 'deuda':  openDeudaDetalle(origenId, route); break;
    case 'transferencia': openTransferenciaDetalle(origenId,route); break;
  }
}

function editarDivisa(nombre, onDone){
  const d=findDivisa(nombre);
  if(!d) return;
  const nombreActual=nombreDivisaVisible(d.nombre);
  openModal(`
    <div class="modal-title">Editar divisa — ${escapeHtml(nombreActual)}</div>
    <label class="field-label">Nombre de la divisa *</label>
    <input type="text" id="edv-nombre" maxlength="30" value="${escapeHtml(nombreActual)}">
    <label class="field-label">Nuevo saldo</label>
    <input type="number" inputmode="decimal" step="0.01" id="edv-saldo" value="${d.saldo}">
    <div class="hint">La diferencia se guardará automáticamente como Entrada o Salida en In/Out para conservar el rastro del ajuste.</div>
    <div id="edv-error" style="color:var(--red-text);font-size:13px;margin-top:10px;display:none;"></div>
    <div class="modal-actions">
      <button class="btn btn-outline btn-block" id="edv-cancel">Cancelar</button>
      <button class="btn btn-primary btn-block" id="edv-save">Guardar</button>
    </div>
  `, {center:true});
  document.getElementById('edv-cancel').onclick=closeModal;
  document.getElementById('edv-save').onclick=()=>{
    const nombreNuevo=document.getElementById('edv-nombre').value.trim();
    const val=parseFloat(document.getElementById('edv-saldo').value);
    const err=document.getElementById('edv-error');
    let fallo='';
    if(!nombreNuevo) fallo='El nombre de la divisa es obligatorio.';
    else if(Array.from(nombreNuevo).length>30) fallo='El nombre no puede exceder los 30 caracteres.';
    else if(DB.divisas.some(x=>x.id!==d.id && normalizarTexto(x.nombre_visible||x.nombre)===normalizarTexto(nombreNuevo))) fallo='Ya existe otra divisa con ese nombre visible.';
    else if(!Number.isFinite(val)) fallo='Ingrese un saldo válido.';
    if(fallo){err.textContent=fallo;err.style.display='block';return;}
    const renombra=nombreNuevo!==nombreActual;
    const guardar=()=>{
      const saldoAnterior=round2(Number(d.saldo||0));
      const saldoNuevo=round2(val);
      const diferencia=round2(saldoNuevo-saldoAnterior);
      d.nombre_visible=nombreNuevo;
      d.saldo=saldoNuevo;
      // Todo ajuste manual deja un movimiento auditable en In/Out. El efecto
      // contable sigue siendo exactamente la diferencia introducida.
      if(diferencia!==0){
        const ajuste={
          id:nextId('in_out'),
          tipo:diferencia>0?'entrada':'salida',
          cantidad:Math.abs(diferencia),
          divisa:d.nombre,
          fecha_hora:Date.now(),
          nota:`Ajuste manual de saldo: ${fmtMoney(saldoAnterior)} → ${fmtMoney(saldoNuevo)}`,
          ajuste_saldo:true
        };
        DB.in_out.push(ajuste);
      }
      save();
      closeModal();
      toast(renombra?'Divisa y saldo actualizados':'Saldo actualizado; ajuste registrado en In/Out');
      onDone&&onDone();
    };
    if(renombra){
      confirmDialog(`¿Renombrar "${escapeHtml(nombreActual)}" a "${escapeHtml(nombreNuevo)}"? Se actualizará el nombre visible en toda la app. Esta acción no se puede deshacer.`,guardar,{okLabel:'Renombrar',cancelLabel:'Cancelar',danger:false});
    }else guardar();
  };
}
