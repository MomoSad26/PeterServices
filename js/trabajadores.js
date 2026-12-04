/* ---------------------------------------------------------------------- *
 * 11. MENÚ 3 — TRABAJADORES
 * ---------------------------------------------------------------------- */
/* Fondo de trabajadores: movimientos identificables y reversibles. */
function asegurarFondoTrabajador(t){
  if(!t)return;
  if(typeof t.con_fondo!=='boolean')t.con_fondo=false;
  if(!t.fondo||typeof t.fondo!=='object'||Array.isArray(t.fondo))t.fondo={};
  if(!Array.isArray(t.historial_fondo))t.historial_fondo=[];
  Object.keys(t.fondo).forEach(k=>{const n=Number(t.fondo[k]);t.fondo[k]=Number.isFinite(n)&&n>0?round2(n):0;});
}
function fondoTrabajadorTotal(t){asegurarFondoTrabajador(t);return round2(Object.values(t.fondo).reduce((a,v)=>a+Math.max(0,Number(v)||0),0));}
function fondoTrabajadorDisponible(t,divisa){asegurarFondoTrabajador(t);return Math.max(0,round2(Number(t.fondo[divisa]||0)));}
function trabajadorPorDeudaPagarA(d){
  if(!d||d.tipo!=='pagar_a')return null;
  if(d.trabajador_id!=null)return DB.trabajadores.find(t=>String(t.id)===String(d.trabajador_id))||null;
  const e=d.origen==='envio'?DB.envios.find(x=>x.id===d.origen_id):null;
  return e?.trabajador_id!=null?DB.trabajadores.find(t=>String(t.id)===String(e.trabajador_id))||null:null;
}
function esDeudaDeTrabajador(d){return !!trabajadorPorDeudaPagarA(d);}
function agregarMovimientoBalanceFondo(t,tipo,divisa,importe,nota,idOperacion){
  const cantidad=round2(Number(importe)||0);if(!t||!divisa||cantidad<=0)return null;
  const io={id:nextId('in_out'),tipo:tipo==='entrada'?'entrada':'salida',cantidad,divisa,nota,
    fecha_hora:Date.now(),es_movimiento_fondo_trabajador:true,fondo_trabajador_id:t.id,fondo_operacion_id:idOperacion??null};
  DB.in_out.push(io);adjustBalance(divisa,io.tipo==='entrada'?cantidad:-cantidad);return io;
}
function registrarHistorialFondoTrabajador(t,tipo,divisa,importe,nota,idOperacion,fecha=Date.now()){
  asegurarFondoTrabajador(t);
  const mov={fecha,tipo,divisa,importe:round2(Number(importe)||0),nota:String(nota||''),id_operacion:idOperacion??null};
  t.historial_fondo.push(mov);return mov;
}
function registrarMovimientoFondoConBalance(t,tipoFondo,divisa,importe,nota){
  const io=agregarMovimientoBalanceFondo(t,tipoFondo==='devolver_fondo'?'entrada':'salida',divisa,importe,nota,null);
  registrarHistorialFondoTrabajador(t,tipoFondo,divisa,importe,nota,io?.id??null,io?.fecha_hora??Date.now());
}
function trabajadorFondoEsAnteriorALaDeuda(t,d){
  if(!t||!d)return false;
  // Los faltantes nuevos guardan la condición exacta al crearse; no se
  // reconstruye por timestamp porque Date.now() puede coincidir en milisegundos.
  if(d.fondo_exceso_trabajador)return d.fondo_sin_saldo_al_crear===true&&d.fondo_sin_saldo_divisa===d.divisa&&String(d.fondo_sin_saldo_trabajador_id)===String(d.trabajador_id);
  asegurarFondoTrabajador(t);
  const fechaDeuda=Number(d.creado_en||d.fecha||0);
  if(!fechaDeuda)return false;
  // Reconstruye el saldo del fondo en esa divisa justo cuando nació la deuda.
  // Una recarga posterior solo habilita el pago desde el fondo si en la fecha
  // de creación de la deuda el saldo era cero.
  let saldo=0;
  const movimientos=t.historial_fondo.filter(m=>m.divisa===d.divisa)
    .slice().sort((a,b)=>Number(a.fecha||0)-Number(b.fecha||0));
  for(const m of movimientos){
    const fecha=Number(m.fecha||0);
    if(!Number.isFinite(fecha)||fecha>fechaDeuda)break;
    const importe=Math.max(0,Number(m.importe)||0);
    if(m.tipo==='dar_fondo'||(m.tipo==='reversion_envio'&&
      !/convertido en Me deben|devuelta al balance/i.test(String(m.nota||'')))){
      saldo=round2(saldo+importe);
    }else if(['devolver_fondo','descontar_envio','cubrir_exceso','pagar_deuda_antigua'].includes(m.tipo)){
      saldo=round2(Math.max(0,saldo-importe));
    }else if(m.tipo==='ajuste_desactivacion'){
      saldo=0;
    }
  }
  return saldo<=0.005;
}
function deudaPuedeDescontarseDeFondo(d,t){
  return !!(d&&d.tipo==='pagar_a'&&d.estado==='pendiente'&&t&&t.con_fondo&&
    !(d.fondo_exceso_trabajador&&(d.fondo_sin_saldo_al_crear!==true||d.fondo_sin_saldo_divisa!==d.divisa||String(d.fondo_sin_saldo_trabajador_id)!==String(d.trabajador_id)))&&fondoTrabajadorDisponible(t,d.divisa)>0&&trabajadorFondoEsAnteriorALaDeuda(t,d));
}
function aplicarFondoAEnvioTrabajador(envio,entregas){
  const t=DB.trabajadores.find(x=>String(x.id)===String(envio?.trabajador_id));
  if(!t||!t.con_fondo)return false;asegurarFondoTrabajador(t);
  (entregas||[]).forEach(split=>{
    const importe=round2(Math.max(0,Number(split.cantidad)||0)),disponible=fondoTrabajadorDisponible(t,split.divisa);
    const cubierto=round2(Math.min(disponible,importe)),faltante=round2(importe-cubierto);
    if(cubierto>0){
      t.fondo[split.divisa]=round2(disponible-cubierto);
      registrarHistorialFondoTrabajador(t,faltante>0?'cubrir_exceso':'descontar_envio',split.divisa,cubierto,
        faltante>0?'Fondo aplicado; resto creado como Pagar a':'Entrega cubierta con fondo',envio.id);
    }
    if(faltante>0){
      const d=crearDeudaAutomatica({tipo:'pagar_a',persona:personaDeudaEnvio(envio,split),monto:faltante,divisa:split.divisa,
        fecha:envio.fecha_hora,nota:(envio.nota||'Registrado desde envío')+' · Exceso de fondo',origen:'envio',origen_id:envio.id,
        origen_detalle_id:Array.isArray(envio.entregas)&&envio.entregas.length?split.id:null,trabajador_id:t.id});
      d.trabajador_id=t.id;d.afecta_balance=1;d.fondo_exceso_trabajador=true;d.fondo_sin_saldo_al_crear=cubierto===0;d.fondo_sin_saldo_divisa=split.divisa;d.fondo_cubierto_al_crear=cubierto;d.fondo_sin_saldo_trabajador_id=t.id;
    }
  });return true;
}
function revertirHistorialFondoTrabajador(t,idsOperacion,nota){
  if(!t)return;asegurarFondoTrabajador(t);
  const ids=new Set((Array.isArray(idsOperacion)?idsOperacion:[idsOperacion]).filter(x=>x!==null&&x!==undefined).map(String));
  const tipos=new Set(['descontar_envio','cubrir_exceso','pagar_deuda_antigua']);
  const revertidos=t.historial_fondo.filter(m=>tipos.has(m.tipo)&&ids.has(String(m.id_operacion)));
  if(!revertidos.length)return;
  const totales={};revertidos.forEach(m=>{totales[m.divisa]=round2((totales[m.divisa]||0)+Math.max(0,Number(m.importe)||0));});
  t.historial_fondo=t.historial_fondo.filter(m=>!revertidos.includes(m));
  Object.entries(totales).forEach(([divisa,importe])=>{
    if(importe<=0)return;
    if(t.con_fondo&&t.activo!==0){
      t.fondo[divisa]=round2(fondoTrabajadorDisponible(t,divisa)+importe);
      registrarHistorialFondoTrabajador(t,'reversion_envio',divisa,importe,nota||'Reversión de envío',ids.values().next().value);
    }else if(t.activo===0){
      DB.deudas.push({id:nextId('deudas'),tipo:'me_deben',persona:t.nombre,monto:importe,divisa,fecha:Date.now(),creado_en:Date.now(),
        afecta_balance:0,tipo_me_deben:2,estado:'pendiente',fecha_cierre:null,nota:nota||'Reintegro pendiente por reversión de envío',
        origen:'fondo_trabajador_desactivacion',origen_id:t.id,trabajador_id:t.id});
      registrarHistorialFondoTrabajador(t,'reversion_envio',divisa,importe,nota||'Reintegro convertido en Me deben',ids.values().next().value);
    }else{
      const io=agregarMovimientoBalanceFondo(t,'entrada',divisa,importe,nota||'Reversión de fondo de trabajador',ids.values().next().value);
      registrarHistorialFondoTrabajador(t,'reversion_envio',divisa,importe,nota||'Reversión devuelta al balance',io?.id??null,io?.fecha_hora??Date.now());
    }
  });
}
function desactivarTrabajadorConFondo(t){
  asegurarFondoTrabajador(t);const fecha=Date.now();
  Object.entries(t.fondo).forEach(([divisa,valor])=>{
    const importe=round2(Math.max(0,Number(valor)||0));if(importe<=0)return;
    DB.deudas.push({id:nextId('deudas'),tipo:'me_deben',persona:t.nombre,monto:importe,divisa,fecha,creado_en:fecha,
      afecta_balance:0,tipo_me_deben:2,estado:'pendiente',fecha_cierre:null,nota:'Fondo pendiente de devolución al desactivar trabajador',
      origen:'fondo_trabajador_desactivacion',origen_id:t.id,trabajador_id:t.id});
    registrarHistorialFondoTrabajador(t,'ajuste_desactivacion',divisa,importe,'Fondo convertido en Me deben al desactivar trabajador',t.id,fecha);
    t.fondo[divisa]=0;
  });t.activo=0;save();
}
function tieneFondosPendientes(t){return fondoTrabajadorTotal(t)>0;}
function abrirMovimientoFondoTrabajador(trabajadorId,modo,onDone){
  const t=DB.trabajadores.find(x=>String(x.id)===String(trabajadorId));
  if(!t){toast('Trabajador no encontrado');return;}asegurarFondoTrabajador(t);
  if(modo==='dar'&&(!t.con_fondo||t.activo===0)){toast('El trabajador debe estar activo y tener el fondo habilitado.');return;}
  const opciones=DB.divisas.map(d=>{
    const max=modo==='dar'?Math.max(0,Number(d.saldo)||0):fondoTrabajadorDisponible(t,d.nombre);
    if(modo==='devolver'&&max<=0)return '';
    return `<label class="field-label" style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
      <span>${escapeDivisa(d.nombre)} <span class="subtle">(máx. ${fmtMoney(max)})</span></span>
      <input type="number" inputmode="decimal" step="0.01" min="0" max="${max}" data-fondo-divisa="${escapeHtml(d.nombre)}" style="max-width:130px;" placeholder="0.00">
    </label>`;
  }).filter(Boolean).join('');
  openModal(`
    <div class="modal-title">${modo==='dar'?'Dar fondo a':'Devolver fondo de'} ${escapeHtml(t.nombre)}</div>
    <div class="subtle" style="margin:8px 0 12px;">${modo==='dar'?'El importe se descuenta del balance general y se añade al fondo del trabajador.':'El importe se resta del fondo y vuelve al balance general.'} Puede indicar importes en varias divisas.</div>
    <div id="tfondo-cantidades">${opciones||'<div class="empty-state">No hay importes disponibles.</div>'}</div>
    <div class="modal-actions"><button class="btn btn-outline btn-block" id="tfondo-cancel">Cancelar</button>
      <button class="btn btn-primary btn-block" id="tfondo-ok">${modo==='dar'?'Confirmar entrega':'Confirmar devolución'}</button></div>
  `);
  document.getElementById('tfondo-cancel').onclick=closeModal;
  document.getElementById('tfondo-ok').onclick=()=>{
    const valores=[...document.querySelectorAll('[data-fondo-divisa]')].map(el=>({divisa:el.dataset.fondoDivisa,importe:round2(Number(el.value||0))})).filter(x=>x.importe!==0);
    if(!valores.length){toast('Introduzca al menos un importe.');return;}
    for(const x of valores){
      const d=findDivisa(x.divisa),max=modo==='dar'?Math.max(0,Number(d?.saldo)||0):fondoTrabajadorDisponible(t,x.divisa);
      if(!Number.isFinite(x.importe)||x.importe<=0||round2(x.importe)>round2(max)){toast(`El importe de ${nombreDivisaVisible(x.divisa)} supera el máximo disponible.`);return;}
    }
    closeModal();
    valores.map(x=>({...x,importe:round2(x.importe)})).forEach(x=>{
      if(modo==='dar'){t.fondo[x.divisa]=round2(fondoTrabajadorDisponible(t,x.divisa)+x.importe);
        registrarMovimientoFondoConBalance(t,'dar_fondo',x.divisa,x.importe,`Fondo a trabajador ${t.nombre}`);
      }else{t.fondo[x.divisa]=round2(fondoTrabajadorDisponible(t,x.divisa)-x.importe);
        registrarMovimientoFondoConBalance(t,'devolver_fondo',x.divisa,x.importe,`Devolución de fondo de ${t.nombre}`);}
    });
    save();toast(modo==='dar'?'Fondo entregado':'Fondo devuelto');onDone&&onDone();
  };
}
function resumenFondoTrabajadorHtml(t){
  asegurarFondoTrabajador(t);if(!t.con_fondo)return '';
  const filas=DB.divisas.map(d=>({nombre:d.nombre,importe:fondoTrabajadorDisponible(t,d.nombre)})).filter(x=>x.importe>0);
  const movimientos=t.historial_fondo.slice().sort((a,b)=>Number(b.fecha||0)-Number(a.fecha||0)).slice(0,30);
  return `<div class="card" style="margin-top:12px;">
    <div style="font-weight:800;margin-bottom:8px;">Fondo del trabajador</div>
    ${filas.length?filas.map(x=>`<div class="sumrow"><span class="k">${escapeDivisa(x.nombre)}</span><span class="v">${fmtMoney(x.importe)}</span></div>`).join(''):'<div class="subtle">Sin fondos disponibles.</div>'}
    ${t.activo!==0?`<div class="modal-actions"><button class="btn btn-primary btn-block" id="td-dar-fondo">Dar más fondo</button></div>`:''}
    ${filas.length?'<div class="modal-actions"><button class="btn btn-outline btn-block" id="td-devolver-fondo">Devolver fondo</button></div>':''}
    <div class="divider"></div><div style="font-weight:800;margin-bottom:8px;">Historial de fondo</div>
    ${movimientos.length?movimientos.map(m=>`<div class="sumrow"><span class="k">${fmtDate(m.fecha)} · ${escapeHtml(m.tipo.replace(/_/g,' '))}<span class="subtle">${m.nota?' · '+escapeHtml(m.nota):''}</span></span><span class="v">${fmtMoney(m.importe)} ${escapeDivisa(m.divisa)}</span></div>`).join(''):'<div class="subtle">Aún no hay movimientos.</div>'}
  </div>`;
}

function renderTrabajadoresList(content){
  content.innerHTML = `
    <h1 class="section-title">Trabajadores</h1>
    ${busquedaFiltrandoLista('trabajadores') ? `<div class="subtle" style="margin:-4px 0 12px;">Resultados para: <strong>${escapeHtml(busquedaFiltroLista.consulta)}</strong></div>` : ''}
    <div class="search-wrap">
      <span class="search-icon">🔍</span>
      <input type="text" id="tr-search" placeholder="Buscar trabajador..." >
    </div>
    <div id="tr-list">${renderTrabajadorListInner('')}</div>
    <button class="fab" id="fab-add-tr" aria-label="Agregar trabajador">+</button>
  `;
  function refrescarLista(){
    const el = document.getElementById('tr-list');
    el.innerHTML = renderTrabajadorListInner(document.getElementById('tr-search').value);
    aplicarZebra(el);
    bindTrRows();
  }
  aplicarZebra(document.getElementById('tr-list'));
  const searchEl = document.getElementById('tr-search');
  searchEl.addEventListener('input', refrescarLista);
  activarSugerencias(searchEl, {
    obtenerCandidatos: ()=> DB.trabajadores.filter(t=>t.activo).map(t=>({nombre:t.nombre, sub:'Trabajador', avatar:'👷'})),
    onElegir: refrescarLista
  });
  document.getElementById('fab-add-tr').onclick = ()=>openTrabajadorFormModal(null, ()=>route());
  bindTrRows();

  function bindTrRows(){
    document.querySelectorAll('#tr-list .list-item').forEach(el=>{
      el.onclick = (e)=>{
        if(e.target.closest('.trash-btn')) return;
        location.hash = `#/trabajador-detalle/${el.dataset.id}`;
      };
    });
    document.querySelectorAll('#tr-list .trash-btn').forEach(el=>{
      el.onclick = (e)=>{
        e.stopPropagation();
        const t = DB.trabajadores.find(x=>x.id===Number(el.dataset.id));
        const tieneFondo=tieneFondosPendientes(t);
        const msg=`¿Desactivar al trabajador ${escapeHtml(t.nombre)}${t.telefono ? ' ('+escapeHtml(t.telefono)+')' : ''}?${tieneFondo?' El fondo pendiente se convertirá en una deuda «Me deben» por cada divisa.':''}`;
        confirmDialog(msg,()=>{
          eliminarConDeshacer('Trabajador eliminado',()=>desactivarTrabajadorConFondo(t));
          refrescarLista();
        });
      };
    });
  }
}
function renderTrabajadorListInner(searchTerm){
  searchTerm = searchTerm||'';
  const modoBusqueda = busquedaFiltrandoLista('trabajadores');
  const items = DB.trabajadores.filter(t=>modoBusqueda || t.activo)
    .filter(t=>coincideBusqueda(t.nombre, searchTerm))
    .filter(t=>busquedaFiltrarRegistroLista('trabajadores',t))
    .sort((a,b)=>a.nombre.localeCompare(b.nombre,'es'));
  return items.length ? items.map(t=>`
    <div class="list-item" data-id="${t.id}">
      <div class="avatar">👷</div>
      <div class="li-main">
        <div class="li-title">${escapeHtml(t.nombre)}</div>
        <div class="li-sub">${escapeHtml(t.telefono || 'Sin teléfono')}</div>
      </div>
      <button class="trash-btn" data-id="${t.id}" aria-label="Eliminar">🗑️</button>
    </div>`).join('') : emptyState('👷','Aún no hay trabajadores registrados');
}

function openTrabajadorFormModal(id, onSaved){
  const editing = id ? DB.trabajadores.find(t=>t.id===id) : null;
  openModal(`
    <div class="modal-title">${editing?'Editar trabajador':'Agregar trabajador'}</div>
    <label class="field-label">Nombre *</label>
    <input type="text" id="tf-nombre" maxlength="100" value="${escapeHtml(editing?.nombre||'')}" placeholder="Nombre del trabajador">
    <label class="field-label">Teléfono</label>
    <input type="tel" id="tf-tel" maxlength="20" value="${escapeHtml(editing?.telefono||'')}" placeholder="Opcional">
    <label class="field-label" style="display:flex;align-items:center;gap:10px;margin-top:14px;">
      <input type="checkbox" id="tf-con-fondo" ${editing?.con_fondo?'checked':''} style="width:18px;height:18px;"> Trabajador con fondo
    </label>
    <div id="tf-fondo-acciones" style="${editing?.con_fondo?'':'display:none;'}">
      <button type="button" class="btn btn-outline btn-block" id="tf-dar-fondo-form">Dar fondo</button>
      <div class="hint">Guarde el trabajador primero; después podrá asignar el fondo desde su ficha.</div>
    </div>
    <div id="tf-error" style="color:var(--red-text);font-size:13px;margin-top:10px;display:none;"></div>
    <div class="modal-actions">
      <button class="btn btn-outline btn-block" id="tf-cancel">Cancelar</button>
      <button class="btn btn-primary btn-block" id="tf-save">Guardar</button>
    </div>
  `);
  const fondoCheck=document.getElementById('tf-con-fondo');
  const fondoAcciones=document.getElementById('tf-fondo-acciones');
  fondoCheck.onchange=()=>{
    if(!fondoCheck.checked&&editing&&tieneFondosPendientes(editing)){
      fondoCheck.checked=true;toast('Debe devolver el fondo a 0 en todas las divisas antes de cambiar a sin fondo.');return;
    }
    fondoAcciones.style.display=fondoCheck.checked?'':'none';
  };
  let abrirDarFondoTrasGuardar=false;
  const botonDarFondoForm=document.getElementById('tf-dar-fondo-form');
  if(botonDarFondoForm)botonDarFondoForm.onclick=()=>{
    abrirDarFondoTrasGuardar=true;
    document.getElementById('tf-save').click();
  };
  document.getElementById('tf-cancel').onclick = closeModal;
  document.getElementById('tf-save').onclick = ()=>{
    const nombre = document.getElementById('tf-nombre').value.trim();
    if(!nombre){
      const err = document.getElementById('tf-error');
      err.textContent = 'El nombre del trabajador es obligatorio.'; err.style.display='block';
      return;
    }
    const telefono = document.getElementById('tf-tel').value.trim();
    const conFondo=!!fondoCheck.checked;
    let trabajador;
    if(editing){
      asegurarFondoTrabajador(editing);
      if(!conFondo&&tieneFondosPendientes(editing)){toast('Debe devolver el fondo a 0 en todas las divisas antes de cambiar a sin fondo.');return;}
      editing.nombre=nombre;editing.telefono=telefono;
      if(conFondo&&!editing.con_fondo)editing.fondo={};
      if(!conFondo)editing.fondo={};
      editing.con_fondo=conFondo;trabajador=editing;
    }else{
      trabajador={id:nextId('trabajadores'),nombre,telefono,fecha_registro:Date.now(),activo:1,con_fondo:conFondo,fondo:{},historial_fondo:[]};
      DB.trabajadores.push(trabajador);
    }
    asegurarFondoTrabajador(trabajador);save();closeModal();
    toast(editing?'Trabajador actualizado':'Trabajador agregado');
    onSaved&&onSaved(trabajador);
    if(conFondo&&abrirDarFondoTrasGuardar)setTimeout(()=>abrirMovimientoFondoTrabajador(trabajador.id,'dar',()=>{}),250);
  };
}

function renderTrabajadorDetalle(content, id){
  const t = DB.trabajadores.find(x=>x.id===id);
  if(!t){ content.innerHTML = emptyState('❓','Trabajador no encontrado'); return; }
  asegurarFondoTrabajador(t);
  content.innerHTML = `
    <button class="btn btn-ghost btn-sm" id="back-btn">← Volver</button>
    <div class="card" style="margin-top:10px;">
      <div style="display:flex;align-items:center;gap:12px;">
        <div class="avatar" style="width:52px;height:52px;font-size:22px;">👷</div>
        <div>
          <div style="font-weight:800;font-size:18px;">${escapeHtml(t.nombre)}</div>
          <div class="subtle">${escapeHtml(t.telefono || 'Sin teléfono')}</div>
        </div>
      </div>
      <div class="divider"></div>
      <div class="sumrow"><span class="k">Registrado</span><span class="v">${fmtDate(t.fecha_registro)}</span></div>
      <div class="modal-actions" style="margin-top:14px;">
        <button class="btn btn-outline btn-block" id="td-edit">Editar</button>
        <button class="btn btn-danger btn-block" id="td-del">Eliminar</button>
      </div>
    </div>
    ${t.con_fondo?resumenFondoTrabajadorHtml(t):'<div class="card" style="margin-top:12px;"><div style="font-weight:800;">Fondo</div><div class="subtle">Este trabajador no tiene el fondo habilitado.</div></div>'}
    ${resumenEnviosHtml(DB.envios.filter(e=>envioEsDeTrabajador(e) && e.trabajador_id===id))}
    <button class="btn btn-gold btn-block" id="td-registrar" style="margin-top:16px;">📤 Registrar envío de este trabajador</button>

    <h3 style="margin:18px 0 10px;font-size:15px;color:var(--heading);">Últimos envíos</h3>
    <div id="td-envios">
      ${(()=>{
        const envios = DB.envios.filter(e=>envioEsDeTrabajador(e) && e.trabajador_id===id).sort((a,b)=>b.fecha_hora-a.fecha_hora).slice(0,10);
        return envios.length ? envios.map(e=>`
          <div class="list-item" data-eid="${e.id}">
            <div class="avatar">📤</div>
            <div class="li-main">
              <div class="li-title">${fmtDateShort(e.fecha_hora)} · ${fmtMoney(e.cantidad_enviada)} ${escapeHtml(e.moneda)}</div>
              <div class="li-sub">Ganancia: ${fmtMoney(envioGananciaMostrada(e))} ${escapeDivisa(e.divisa_ganancia)}</div>
            </div>
          </div>`).join('') : emptyState('📤','Este trabajador aún no tiene envíos registrados');
      })()}
    </div>
  `;
  document.getElementById('back-btn').onclick = ()=> history.back();
  const darFondoBtn=document.getElementById('td-dar-fondo');
  if(darFondoBtn)darFondoBtn.onclick=()=>abrirMovimientoFondoTrabajador(t.id,'dar',()=>renderTrabajadorDetalle(content,id));
  const devolverFondoBtn=document.getElementById('td-devolver-fondo');
  if(devolverFondoBtn)devolverFondoBtn.onclick=()=>abrirMovimientoFondoTrabajador(t.id,'devolver',()=>renderTrabajadorDetalle(content,id));
  document.getElementById('td-edit').onclick = ()=>openTrabajadorFormModal(t.id, ()=>renderTrabajadorDetalle(content,id));
  document.getElementById('td-del').onclick = ()=>{
    const tieneFondo=tieneFondosPendientes(t);
    const msg=`¿Desactivar al trabajador ${escapeHtml(t.nombre)}${t.telefono ? ' ('+escapeHtml(t.telefono)+')' : ''}?${tieneFondo?' El fondo pendiente se convertirá en una deuda «Me deben» por cada divisa.':''}`;
    confirmDialog(msg,()=>{
      eliminarConDeshacer('Trabajador eliminado',()=>desactivarTrabajadorConFondo(t));
      location.hash='#/trabajadores';
    });
  };
  document.getElementById('td-registrar').onclick = ()=> location.hash = `#/envio-trabajador/${id}`;
  content.querySelectorAll('#td-envios .list-item').forEach(el=>{
    el.onclick = ()=> location.hash = `#/envio-detalle/${el.dataset.eid}`;
  });
}

function renderEnvioTrabajadorForm(content, trabajadorId){
  const t = DB.trabajadores.find(x=>x.id===trabajadorId);
  if(!t){ content.innerHTML = emptyState('❓','Trabajador no encontrado'); return; }
  const prefill = tomarDuplicadoEnvio('trabajador');
  content.innerHTML = envioFormHtml({titulo:'Envío de trabajador', entityLabel:'Trabajador', entityName:t.nombre, showEntityPicker:false, workerMode:true, prefill});
  wireEnvioForm(content, {
    tipo:'trabajador',
    getEntity: ()=>t,
    setEntity: ()=>{},
    entityRequired:false,
    prefill,
    onSaved: ()=>{ renderEnvioTrabajadorForm(content, trabajadorId); }
  });
}
