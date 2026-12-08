/* ---------------------------------------------------------------------- *
 * 11b. MENÚ ENTREGAS (🛵) — DESTINATARIOS Y MENSAJEROS
 *      · Destinatario: quien RECIBE el dinero (se elige en el envío).
 *      · Mensajero: quien lo ENTREGA (se le avisa desde Deudas → Pagar a).
 *      Eliminar = desactivar (activo = 0), igual que clientes y
 *      trabajadores: los envíos antiguos conservan el nombre como historial.
 * ---------------------------------------------------------------------- */
let entregasTab = 'destinatarios'; // 'destinatarios' | 'mensajeros' | 'compradores'

const ENTREGAS_TIPOS = {
  destinatarios: {
    tabla:'destinatarios', singular:'destinatario', titulo:'Destinatarios', icono:'👤',
    vacio:'Aún no hay destinatarios registrados', eliminado:'Destinatario eliminado',
  },
  mensajeros: {
    tabla:'mensajeros', singular:'mensajero', titulo:'Mensajeros', icono:'🛵',
    vacio:'Aún no hay mensajeros registrados', eliminado:'Mensajero eliminado',
  },
  compradores: {
    tabla:'compradores', singular:'negociante', buscar:'Negocio con', titulo:'Negocio con', icono:'🛒',
    vacio:'Aún no hay negocios registrados', eliminado:'Negociante eliminado',
  },
};

function entregasActivos(tabla){
  return (DB[tabla]||[]).filter(x=>x.activo).sort((a,b)=>a.nombre.localeCompare(b.nombre,'es'));
}
function destinatarioPorId(id){ return id==null ? null : (DB.destinatarios||[]).find(d=>d.id===id) || null; }
function mensajeroPorId(id){ return id==null ? null : (DB.mensajeros||[]).find(m=>m.id===id) || null; }
function compradorPorId(id){ return id==null ? null : (DB.compradores||[]).find(c=>c.id===id) || null; }
function compradorActivoPorId(id){ const c=compradorPorId(id); return c && c.activo ? c : null; }
function compradoresActivos(){ return entregasActivos('compradores'); }
// Prioriza el nombre completo; el nombre corto se conserva como respaldo.
// Esta función es solo de presentación y no modifica los snapshots guardados.
function nombreCompradorParaMostrar(comprador){
  if(!comprador)return '';
  const completo=String(comprador.nombre_completo || comprador.comprador_nombre_completo || '').trim();
  const nombre=String(comprador.nombre || comprador.comprador_nombre || '').trim();
  return completo || nombre;
}
function compradorSnapshot(c){
  return c ? {comprador_id:c.id, comprador_nombre:c.nombre||'', comprador_nombre_completo:c.nombre_completo||'', comprador_telefono:c.telefono||'', comprador_direccion:c.direccion||''}
    : {comprador_id:null, comprador_nombre:'', comprador_nombre_completo:'', comprador_telefono:'', comprador_direccion:''};
}
function nombreCompradorDeVenta(v){
  if(!v) return '';
  const actual=compradorPorId(v.comprador_id);
  return nombreCompradorParaMostrar({
    nombre:v.comprador_nombre || actual?.nombre || '',
    nombre_completo:v.comprador_nombre_completo || actual?.nombre_completo || ''
  });
}
function nombreCompletoCompradorDeVenta(v){
  if(!v) return '';
  return v.comprador_nombre_completo || compradorPorId(v.comprador_id)?.nombre_completo || '';
}

function destinatarioSubtitulo(d){
  const partes = [];
  if(d.nombre_completo) partes.push(d.nombre_completo);
  if(d.direccion) partes.push(d.direccion);
  return partes.join(' · ') || 'Sin dirección';
}
function entregaRowHtml(tipo, x){
  const nombre=tipo==='compradores'?nombreCompradorParaMostrar(x):x.nombre;
  const sub = tipo==='destinatarios' ? destinatarioSubtitulo(x) : (x.telefono || 'Sin teléfono');
  return `
    <div class="list-item" data-id="${x.id}">
      <div class="avatar">${tipo==='mensajeros' ? '🛵' : initials(x.nombre)}</div>
      <div class="li-main">
        <div class="li-title">${escapeHtml(nombre)}</div>
        <div class="li-sub">${escapeHtml(sub)}</div>
      </div>
    </div>`;
}

function renderEntregas(content, param){
  if(param==='destinatarios' || param==='mensajeros') entregasTab = param;
  const cfg = ENTREGAS_TIPOS[entregasTab];
  content.innerHTML = `
    <h1 class="section-title">Entregas</h1>
    <div class="tabs" id="ent-tabs">
      <div class="tab ${entregasTab==='destinatarios'?'active':''}" data-v="destinatarios">👤 Destinatarios</div>
      <div class="tab ${entregasTab==='mensajeros'?'active':''}" data-v="mensajeros">🛵 Mensajeros</div>
      <div class="tab ${entregasTab==='compradores'?'active':''}" data-v="compradores">🛒 Negocio con</div>
    </div>
    <div class="search-wrap">
      <span class="search-icon">🔍</span>
      <input type="text" id="ent-search" placeholder="Buscar ${cfg.buscar||cfg.singular} por nombre...">
    </div>
    <div id="ent-list"></div>
    <button class="fab" id="fab-add-entrega" aria-label="Agregar ${cfg.singular}">+</button>
  `;
  const searchEl = document.getElementById('ent-search');
  function refrescar(){
    const el = document.getElementById('ent-list');
    if(!el) return;
    // Búsqueda tolerante SOLO por el nombre corto (no por el nombre completo).
    const items = entregasActivos(cfg.tabla).filter(x=>coincideBusqueda(x.nombre, searchEl.value));
    el.innerHTML = items.length ? items.map(x=>entregaRowHtml(entregasTab, x)).join('') : emptyState(cfg.icono, searchEl.value.trim() ? 'Sin resultados' : cfg.vacio);
    aplicarZebra(el, items.length);
    el.querySelectorAll('.list-item').forEach(li=>{
      li.onclick = ()=> openEntregaDetalle(entregasTab, Number(li.dataset.id), refrescar);
    });
  }
  searchEl.addEventListener('input', refrescar);
  activarSugerencias(searchEl, {
    obtenerCandidatos: ()=> entregasActivos(cfg.tabla).map(x=>({
      nombre:x.nombre,
      sub: entregasTab==='destinatarios' ? (x.nombre_completo||'') : (x.telefono||''),
      avatar: entregasTab==='mensajeros' ? '🛵' : undefined,
    })),
    onElegir: refrescar
  });
  document.querySelectorAll('#ent-tabs .tab').forEach(t=>{
    t.onclick = ()=>{ entregasTab = t.dataset.v; renderEntregas(content); actualizarFabEnvio(); };
  });
  document.getElementById('fab-add-entrega').onclick = ()=>{
    const abrir = entregasTab==='destinatarios' ? openDestinatarioFormModal : (entregasTab==='mensajeros' ? openMensajeroFormModal : openCompradorFormModal);
    abrir(null, refrescar);
  };
  refrescar();
}

/* ---- Formularios ---- */
function openDestinatarioFormModal(id, onSaved){
  const editing = id ? destinatarioPorId(id) : null;
  openModal(`
    <div class="modal-title">${editing?'Editar destinatario':'Agregar destinatario'}</div>
    <label class="field-label">Nombre *</label>
    <input type="text" id="dsf-nombre" maxlength="100" value="${escapeHtml(editing?.nombre||'')}" placeholder="Por este nombre se busca">
    <label class="field-label">Nombre completo</label>
    <input type="text" id="dsf-completo" maxlength="150" value="${escapeHtml(editing?.nombre_completo||'')}" placeholder="Opcional">
    <label class="field-label">Número de carnet de identidad</label>
    <input type="text" id="dsf-carnet" maxlength="30" value="${escapeHtml(editing?.carnet||'')}" placeholder="Opcional">
    <label class="field-label">Teléfono</label>
    <input type="tel" id="dsf-tel" maxlength="25" value="${escapeHtml(editing?.telefono||'')}" placeholder="Opcional — se envía al mensajero">
    <label class="field-label">Dirección</label>
    <textarea id="dsf-dir" maxlength="300" placeholder="Opcional">${escapeHtml(editing?.direccion||'')}</textarea>
    <label class="field-label">Nota</label>
    <textarea id="dsf-nota" maxlength="500" placeholder="Opcional">${escapeHtml(editing?.nota||'')}</textarea>
    <div id="dsf-error" style="color:var(--red-text);font-size:13px;margin-top:10px;display:none;"></div>
    <div class="modal-actions">
      <button class="btn btn-outline btn-block" id="dsf-cancel">Cancelar</button>
      <button class="btn btn-primary btn-block" id="dsf-save">Guardar</button>
    </div>
  `);
  setTimeout(()=>document.getElementById('dsf-nombre')?.focus(), 150);
  document.getElementById('dsf-cancel').onclick = closeModal;
  document.getElementById('dsf-save').onclick = ()=>{
    const nombre = document.getElementById('dsf-nombre').value.trim();
    if(!nombre){
      const err = document.getElementById('dsf-error');
      err.textContent = 'El nombre del destinatario es obligatorio.'; err.style.display = 'block';
      return;
    }
    const datos = {
      nombre,
      nombre_completo: document.getElementById('dsf-completo').value.trim(),
      carnet: document.getElementById('dsf-carnet').value.trim(),
      telefono: document.getElementById('dsf-tel').value.trim(),
      direccion: document.getElementById('dsf-dir').value.trim(),
      nota: document.getElementById('dsf-nota').value.trim(),
    };
    let dest;
    if(editing){ Object.assign(editing, datos); dest = editing; }
    else { dest = {id:nextId('destinatarios'), ...datos, fecha_registro:Date.now(), activo:1}; DB.destinatarios.push(dest); }
    save(); closeModal();
    toast(editing ? 'Destinatario actualizado' : 'Destinatario agregado');
    onSaved && onSaved(dest);
  };
}

function openCompradorFormModal(id, onSaved){
  const editing=id ? compradorPorId(id) : null;
  openModal(`
    <div class="modal-title">${editing?'Editar negociante':'Agregar negociante'}</div>
    <label class="field-label">Nombre *</label>
    <input type="text" id="brf-nombre" maxlength="100" value="${escapeHtml(editing?.nombre||'')}" placeholder="Por este nombre se busca">
    <label class="field-label">Nombre completo</label>
    <input type="text" id="brf-completo" maxlength="150" value="${escapeHtml(editing?.nombre_completo||'')}" placeholder="Opcional">
    <label class="field-label">Carnet de identidad</label>
    <input type="text" id="brf-carnet" maxlength="30" value="${escapeHtml(editing?.carnet||'')}" placeholder="Opcional">
    <label class="field-label">Teléfono</label>
    <input type="tel" id="brf-tel" maxlength="25" value="${escapeHtml(editing?.telefono||'')}" placeholder="Opcional">
    <label class="field-label">Dirección</label>
    <textarea id="brf-dir" maxlength="300" placeholder="Opcional">${escapeHtml(editing?.direccion||'')}</textarea>
    <label class="field-label">Nota</label>
    <textarea id="brf-nota" maxlength="500" placeholder="Opcional">${escapeHtml(editing?.nota||'')}</textarea>
    <div id="brf-error" style="color:var(--red-text);font-size:13px;margin-top:10px;display:none;"></div>
    <div class="modal-actions">
      <button class="btn btn-outline btn-block" id="brf-cancel">Cancelar</button>
      <button class="btn btn-primary btn-block" id="brf-save">Guardar</button>
    </div>
  `);
  setTimeout(()=>document.getElementById('brf-nombre')?.focus(),150);
  document.getElementById('brf-cancel').onclick=closeModal;
  document.getElementById('brf-save').onclick=()=>{
    const nombre=document.getElementById('brf-nombre').value.trim();
    const err=document.getElementById('brf-error');
    if(!nombre){err.textContent='El nombre del negociante es obligatorio.';err.style.display='block';return;}
    const duplicado=(DB.compradores||[]).find(c=>c.id!==editing?.id&&c.activo&&normalizarTexto(c.nombre)===normalizarTexto(nombre));
    if(duplicado){err.textContent='Ya existe un negociante activo con ese nombre.';err.style.display='block';return;}
    const datos={nombre,nombre_completo:document.getElementById('brf-completo').value.trim(),carnet:document.getElementById('brf-carnet').value.trim(),telefono:document.getElementById('brf-tel').value.trim(),direccion:document.getElementById('brf-dir').value.trim(),nota:document.getElementById('brf-nota').value.trim()};
    let comprador;
    if(editing){Object.assign(editing,datos);comprador=editing;}
    else{comprador={id:nextId('compradores'),...datos,fecha_registro:Date.now(),activo:1};DB.compradores.push(comprador);}
    save();closeModal();toast(editing?'Negociante actualizado':'Negociante agregado');onSaved&&onSaved(comprador);
  };
}

function openMensajeroFormModal(id, onSaved){
  const editing = id ? mensajeroPorId(id) : null;
  openModal(`
    <div class="modal-title">${editing?'Editar mensajero':'Agregar mensajero'}</div>
    <label class="field-label">Nombre *</label>
    <input type="text" id="msf-nombre" maxlength="100" value="${escapeHtml(editing?.nombre||'')}" placeholder="Nombre del mensajero">
    <label class="field-label">Teléfono</label>
    <input type="tel" id="msf-tel" maxlength="25" value="${escapeHtml(editing?.telefono||'')}" placeholder="Recomendado: con código de país, ej. +53 5...">
    <div class="hint">Sin teléfono no se le puede enviar la entrega por WhatsApp.</div>
    <label class="field-label">Tarifa</label>
    <input type="number" inputmode="decimal" min="0" step="0.01" id="msf-tarifa" value="${editing && editing.tarifa!=null ? escapeHtml(String(editing.tarifa)) : ''}" placeholder="Opcional">
    <div class="hint">Tarifa base que se descuenta al pagar o cobrar una notificación enviada a este mensajero.</div>
    <label class="field-label">Recargo dominical</label>
    <input type="number" inputmode="decimal" min="0" step="0.01" id="msf-recargo-dominical" value="${editing && editing.recargo_dominical!=null ? escapeHtml(String(editing.recargo_dominical)) : '100'}" placeholder="100">
    <div class="hint">Importe adicional que se suma a la tarifa base cuando el pago o cobro se realiza en domingo.</div>
    <label class="field-label" style="display:flex;align-items:center;gap:10px;">
      <input type="checkbox" id="msf-aplica-recargo-dominical" ${editing?.aplica_recargo_dominical ? 'checked' : ''}>
      Aplica recargo dominical
    </label>
    <div class="hint">Desactivado por defecto. El recargo se expresa en la misma divisa de descuento.</div>
    <label class="field-label">Divisa de descuento</label>
    <select id="msf-divisa" class="picker"><option value="">— Ninguna —</option>${divisaOptionsHtml(editing?.divisa_descuento||'')}</select>
    <div class="hint">De qué divisa se resta la tarifa.</div>
    <label class="field-label">Nota</label>
    <textarea id="msf-nota" maxlength="500" placeholder="Opcional">${escapeHtml(editing?.nota||'')}</textarea>
    <div id="msf-error" style="color:var(--red-text);font-size:13px;margin-top:10px;display:none;"></div>
    <div class="modal-actions">
      <button class="btn btn-outline btn-block" id="msf-cancel">Cancelar</button>
      <button class="btn btn-primary btn-block" id="msf-save">Guardar</button>
    </div>
  `);
  setTimeout(()=>document.getElementById('msf-nombre')?.focus(), 150);
  const divisaSel = document.getElementById('msf-divisa');
  if(!editing?.divisa_descuento) divisaSel.value = '';
  bindAddOnSelect(divisaSel, addDivisa, (v)=>`<option value="">— Ninguna —</option>${divisaOptionsHtml(v)}`);
  document.getElementById('msf-cancel').onclick = closeModal;
  document.getElementById('msf-save').onclick = ()=>{
    const nombre = document.getElementById('msf-nombre').value.trim();
    if(!nombre){
      const err = document.getElementById('msf-error');
      err.textContent = 'El nombre del mensajero es obligatorio.'; err.style.display = 'block';
      return;
    }
    const tarifaTxt = document.getElementById('msf-tarifa').value.trim();
    const tarifa = tarifaTxt==='' ? null : Number(tarifaTxt);
    if(tarifa!==null && !(Number.isFinite(tarifa) && tarifa>=0)){
      const err = document.getElementById('msf-error');
      err.textContent = 'La tarifa debe ser un número igual o mayor que 0.'; err.style.display = 'block';
      return;
    }
    const recargoTxt = document.getElementById('msf-recargo-dominical').value.trim();
    const recargoDominical = recargoTxt==='' ? 100 : Number(recargoTxt);
    if(!(Number.isFinite(recargoDominical) && recargoDominical>=0)){
      const err = document.getElementById('msf-error');
      err.textContent = 'El recargo dominical debe ser un número igual o mayor que 0.'; err.style.display = 'block';
      return;
    }
    const divisaDescuento = divisaSel.value && divisaSel.value!=='__add__' ? divisaSel.value : null;
    const datos = {nombre, telefono: document.getElementById('msf-tel').value.trim(), nota: document.getElementById('msf-nota').value.trim(),
      tarifa: tarifa===null ? null : round2(tarifa), divisa_descuento: divisaDescuento,
      recargo_dominical: round2(recargoDominical),
      aplica_recargo_dominical: document.getElementById('msf-aplica-recargo-dominical').checked};
    let m;
    if(editing){ Object.assign(editing, datos); m = editing; }
    else { m = {id:nextId('mensajeros'), ...datos, fecha_registro:Date.now(), activo:1}; DB.mensajeros.push(m); }
    save(); closeModal();
    toast(editing ? 'Mensajero actualizado' : 'Mensajero agregado');
    onSaved && onSaved(m);
  };
}

/* ---- Detalle (con Editar y Eliminar) ---- */
function openEntregaDetalle(tipo, id, onChange){
  const cfg = ENTREGAS_TIPOS[tipo];
  const x = tipo==='destinatarios' ? destinatarioPorId(id) : (tipo==='mensajeros' ? mensajeroPorId(id) : compradorPorId(id));
  if(!x) return;
  const fila = (k, v)=> `<div class="sumrow"><span class="k">${k}</span><span class="v" style="white-space:pre-line;">${escapeHtml(v || '—')}</span></div>`;
  const filas = tipo==='destinatarios'
    ? fila('Nombre', x.nombre) + fila('Nombre completo', x.nombre_completo) + fila('Carnet de identidad', x.carnet) +
      fila('Teléfono', x.telefono) + fila('Dirección', x.direccion) + fila('Nota', x.nota) + fila('Registrado', fmtDate(x.fecha_registro))
    : tipo==='compradores'
      ? fila('Negocio con', nombreCompradorParaMostrar(x)) + fila('Carnet de identidad', x.carnet) +
        fila('Teléfono', x.telefono) + fila('Dirección', x.direccion) + fila('Nota', x.nota) + fila('Registrado', fmtDate(x.fecha_registro))
      : fila('Nombre', x.nombre) + fila('Teléfono', x.telefono) +
      (x.tarifa!=null ? fila('Tarifa', fmtMoney(x.tarifa)) : '') +
      fila('Recargo dominical', fmtMoney(x.recargo_dominical ?? 100)) +
      fila('Aplica recargo dominical', x.aplica_recargo_dominical ? 'Sí' : 'No') +
      (x.divisa_descuento ? fila('Divisa de descuento', nombreDivisaVisible(x.divisa_descuento)) : '') +
      fila('Nota', x.nota) + fila('Registrado', fmtDate(x.fecha_registro));
  openModal(`
    <div class="modal-title">${tipo==='compradores'?'🛒 Negociante — '+escapeHtml(nombreCompradorParaMostrar(x)):cfg.icono+' '+escapeHtml(x.nombre)}</div>
    <div class="card" style="box-shadow:none;border:1px solid var(--line-main);padding:12px;margin-top:8px;">${filas}</div>
    <div class="modal-actions">
      <button class="btn btn-outline btn-block" id="ent-cerrar">Cerrar</button>
    </div>
    <div class="modal-actions">
      <button class="btn btn-primary btn-block" id="ent-editar">✏️ Editar</button>
      <button class="btn btn-danger btn-block" id="ent-eliminar">🗑️ Eliminar</button>
    </div>
  `);
  document.getElementById('ent-cerrar').onclick = closeModal;
  document.getElementById('ent-editar').onclick = ()=>{
    closeModal();
    (tipo==='destinatarios' ? openDestinatarioFormModal : (tipo==='mensajeros' ? openMensajeroFormModal : openCompradorFormModal))(x.id, ()=>onChange && onChange());
  };
  document.getElementById('ent-eliminar').onclick = ()=>{
    closeModal();
    confirmDialog(`¿Eliminar al ${cfg.singular} ${escapeHtml(tipo==='compradores'?nombreCompradorParaMostrar(x):x.nombre)}? Los envíos en los que aparece conservan su nombre como historial.`, ()=>{
      eliminarConDeshacer(cfg.eliminado, ()=>{ x.activo = 0; save(); });
      onChange && onChange();
    });
  };
}

/* ---- Selectores (para el envío y para "Enviar al mensajero") ---- */
function openSelectorComprador(onPick){
  function lista(filtro){
    let items=compradoresActivos().filter(c=>coincideBusqueda(c.nombre,filtro));
    if(normalizarTexto(filtro)) items.sort((a,b)=>rangoCoincidencia(a.nombre,filtro)-rangoCoincidencia(b.nombre,filtro)||a.nombre.localeCompare(b.nombre,'es'));
    if(!items.length) return `<div class="empty-state"><div class="ei">🔍</div>${normalizarTexto(filtro)?'Sin resultados':'Aún no hay negocios registrados'}</div>`;
    return items.map(c=>`<div class="list-item" data-pick="${c.id}"><div class="avatar">${initials(c.nombre)}</div><div class="li-main"><div class="li-title">${escapeHtml(nombreCompradorParaMostrar(c))}</div><div class="li-sub">${escapeHtml(c.telefono||'')}</div></div></div>`).join('');
  }
  openModal(`
    <div class="modal-title">Seleccionar Negocio con</div>
    <div class="search-wrap" style="margin-top:12px;"><span class="search-icon">🔍</span><input type="text" id="sel-comprador-search" placeholder="Buscar Negocio con por nombre..." autocomplete="off"></div>
    <button class="btn btn-outline btn-block" id="sel-comprador-nuevo" style="margin-bottom:10px;">➕ Agregar negociante</button>
    <div id="sel-comprador-list">${lista('')}</div>
  `);
  const listEl=document.getElementById('sel-comprador-list');
  function enlazar(){listEl.querySelectorAll('[data-pick]').forEach(el=>{el.onclick=()=>{const c=compradorActivoPorId(Number(el.dataset.pick));if(!c)return;closeModal();onPick(c);};});}
  document.getElementById('sel-comprador-search').addEventListener('input',e=>{listEl.innerHTML=lista(e.target.value);enlazar();});
  document.getElementById('sel-comprador-nuevo').onclick=()=>openCompradorFormModal(null,c=>{closeModal();onPick(c);});
  enlazar();setTimeout(()=>document.getElementById('sel-comprador-search')?.focus(),150);
}

function openSelectorEntrega(tipo, onPick){
  const cfg = ENTREGAS_TIPOS[tipo];
  function lista(filtro){
    let items = entregasActivos(cfg.tabla).filter(x=>coincideBusqueda(x.nombre, filtro));
    if(normalizarTexto(filtro)){
      items.sort((a,b)=> rangoCoincidencia(a.nombre, filtro)-rangoCoincidencia(b.nombre, filtro) || a.nombre.localeCompare(b.nombre,'es'));
    }
    if(!items.length) return `<div class="empty-state"><div class="ei">🔍</div>${normalizarTexto(filtro) ? 'Sin resultados' : escapeHtml(cfg.vacio)}</div>`;
    return items.map(x=>entregaRowHtml(tipo, x).replace('class="list-item"', `class="list-item" data-pick="${x.id}"`)).join('');
  }
  openModal(`
    <div class="modal-title">Seleccionar ${cfg.singular}</div>
    <div class="search-wrap" style="margin-top:12px;">
      <span class="search-icon">🔍</span>
      <input type="text" id="sel-ent-search" placeholder="Buscar por nombre..." autocomplete="off">
    </div>
    <button class="btn btn-outline btn-block" id="sel-ent-nuevo" style="margin-bottom:10px;">➕ Nuevo ${cfg.singular}</button>
    <div id="sel-ent-list">${lista('')}</div>
  `);
  const listEl = document.getElementById('sel-ent-list');
  function enlazar(){
    listEl.querySelectorAll('[data-pick]').forEach(el=>{
      el.onclick = ()=>{
        const id = Number(el.dataset.pick);
        const item = tipo==='destinatarios' ? destinatarioPorId(id) : mensajeroPorId(id);
        closeModal();
        onPick(item);
      };
    });
  }
  document.getElementById('sel-ent-search').addEventListener('input', e=>{ listEl.innerHTML = lista(e.target.value); enlazar(); });
  document.getElementById('sel-ent-nuevo').onclick = ()=>{
    (tipo==='destinatarios' ? openDestinatarioFormModal : openMensajeroFormModal)(null, (nuevo)=>{
      // El formulario ya se cerró: cerrar también el selector y devolver el nuevo.
      closeModal();
      onPick(nuevo);
    });
  };
  enlazar();
  setTimeout(()=>document.getElementById('sel-ent-search')?.focus(), 150);
}

/* ---- Enviar la entrega al mensajero por WhatsApp ---- */
// Monto con separador de miles y divisa, igual que el mensaje de cobros de
// "Me deben": sin la divisa el mensajero no sabe qué moneda entregar.
function montoParaMensajero(envio){ return `${fmtMoney(envio.cantidad_pagada)} ${nombreDivisaVisible(envio.divisa_entrega)}`; }
function mensajeEntregaParaMensajero(destinatario, envio){
  const lineas = [`👤 ${destinatario.nombre_completo || destinatario.nombre}`];
  if(destinatario.telefono) lineas.push(`📱 ${destinatario.telefono}`);
  if(destinatario.direccion) lineas.push(`🧭 ${destinatario.direccion}`);
  lineas.push(`💰 ${montoParaMensajero(envio)}`);
  return lineas.join('\n');
}
// Destinatario vigente del envío (null si no tiene o si fue eliminado).
function destinatarioActivoDeEnvio(envio){
  const d = envio ? destinatarioPorId(envio.destinatario_id) : null;
  return d && d.activo ? d : null;
}
function enviarEntregaAMensajero(envio, onNotificado, deudaId=null){
  const destinatario = destinatarioActivoDeEnvio(envio);
  if(!destinatario){ alertDialog('Sin destinatario', 'Este envío no tiene un destinatario asociado.'); return; }
  openSelectorEntrega('mensajeros', (m)=>{
    if(!m) return;
    const numero = limpiarNumeroWhatsApp(m.telefono);
    if(!numero){
      alertDialog('Mensajero sin teléfono', 'Este mensajero no tiene teléfono configurado. Edítalo para poder notificarlo por WhatsApp.');
      return;
    }
    // Si la notificación corresponde a un split, se registra allí; así cada
    // destinatario conserva el mensajero que recibió su propia instrucción.
    const fechaNotificacion=Date.now();
    if(envio.split_id!=null){
      const original=DB.envios.find(x=>x.id===envio.id);
      const splitOriginal=Array.isArray(original?.entregas)
        ? original.entregas.find(x=>String(x.id)===String(envio.split_id)) : null;
      if(splitOriginal){
        splitOriginal.mensajero_notificado_id=m.id;
        splitOriginal.mensajero_notificado_nombre=m.nombre;
        splitOriginal.mensajero_notificado_fecha=fechaNotificacion;
      }else if(original){
        original.mensajero_notificado_id=m.id;
        original.mensajero_notificado_nombre=m.nombre;
        original.mensajero_notificado_fecha=fechaNotificacion;
      }
    }else{
      const original=DB.envios.find(x=>x.id===envio.id)||envio;
      original.mensajero_notificado_id=m.id;
      original.mensajero_notificado_nombre=m.nombre;
      original.mensajero_notificado_fecha=fechaNotificacion;
    }
    envio.mensajero_notificado_id=m.id;
    envio.mensajero_notificado_nombre=m.nombre;
    envio.mensajero_notificado_fecha=fechaNotificacion;
    // La deuda de «Pagar a» también guarda quién la entrega: al marcarla como
    // pagada se busca aquí el mensajero para descontar su tarifa.
    const deuda = deudaId!=null ? DB.deudas.find(x=>x.id===deudaId) : null;
    if(deuda){
      deuda.mensajero_notificado_id=m.id;
      deuda.mensajero_notificado_nombre=m.nombre;
      deuda.mensajero_notificado_fecha=fechaNotificacion;
    }
    save();
    const url = `https://wa.me/${numero}?text=${encodeURIComponent(mensajeEntregaParaMensajero(destinatario, envio))}`;
    if(window.AndroidBridge && window.AndroidBridge.openExternal) window.AndroidBridge.openExternal(url);
    else window.open(url, '_blank');
    toast(`🛵 Entrega enviada a ${m.nombre}`);
    onNotificado && onNotificado();
  });
}
function mensajeroNotificadoTexto(envio){
  if(!envio || !envio.mensajero_notificado_fecha) return '';
  const m = mensajeroPorId(envio.mensajero_notificado_id);
  const nombre = m ? m.nombre : (envio.mensajero_notificado_nombre || '(eliminado)');
  return `${nombre} (${fmtDate(envio.mensajero_notificado_fecha)})`;
}
// Nombre del destinatario para mostrar en el envío (historial incluido).
function destinatarioNombreDeEnvio(envio){
  if(!envio || envio.destinatario_id==null) return '';
  const d = destinatarioPorId(envio.destinatario_id);
  if(d) return d.nombre + (d.activo ? '' : ' (eliminado)');
  return (envio.destinatario_nombre || '') + ' (eliminado)';
}
