/* ----------------------------------------------------------------------
 * Importación de respaldos JSON/RMB.
 * Hay dos modos explícitos: fusión y reemplazo total. Los respaldos antiguos
 * siguen siendo compatibles mediante mergeConDefaults().
 * ---------------------------------------------------------------------- */
function baseLocalVaciaParaFusion(){
  const tablas=['clientes','trabajadores','envios','ventas','compras','gastos','in_out','deudas',
    'destinatarios','mensajeros','compradores','transferencias'];
  return tablas.every(t=>!Array.isArray(DB[t])||DB[t].length===0) &&
    (DB.divisas||[]).every(d=>Number(d.saldo||0)===0);
}
function validarRespaldoImportable(incoming){
  const esObjeto = v => !!v && typeof v==='object' && !Array.isArray(v);
  if(!esObjeto(incoming)) throw new Error('El contenido del respaldo no es un objeto válido.');

  // Estas tablas existían en el esquema base. Las tablas añadidas después
  // siguen siendo opcionales para admitir respaldos históricos.
  const obligatorias = ['divisas','clientes','trabajadores','envios','ventas','compras','gastos','in_out','deudas'];
  const opcionales = ['paises','monedas','destinatarios','mensajeros','compradores','transferencias'];
  const tablas = [...obligatorias,...opcionales];
  for(const nombre of obligatorias){
    if(!Array.isArray(incoming[nombre])) throw new Error('Falta la tabla obligatoria "'+nombre+'" o no tiene un formato válido.');
  }
  const nombresDivisas=new Set();
  for(const nombre of tablas){
    if(incoming[nombre]!==undefined && !Array.isArray(incoming[nombre])){
      throw new Error('La tabla "'+nombre+'" no tiene un formato válido.');
    }
    if(!Array.isArray(incoming[nombre])) continue;
    const ids = new Set();
    incoming[nombre].forEach((registro,i)=>{
      if(!esObjeto(registro)) throw new Error('Registro inválido en "'+nombre+'" (posición '+(i+1)+').');
      if(registro.id===undefined || registro.id===null) throw new Error('Hay un registro sin identificador en "'+nombre+'".');
      {
        const id = Number(registro.id);
        if(!Number.isSafeInteger(id) || id<1) throw new Error('Hay un identificador inválido en "'+nombre+'".');
        const clave = String(id);
        if(ids.has(clave)) throw new Error('Hay identificadores duplicados en "'+nombre+'".');
        ids.add(clave);
      }
      if(nombre==='trabajadores'){
        if(registro.con_fondo!==undefined&&typeof registro.con_fondo!=='boolean')throw new Error('El indicador de fondo de un trabajador no es válido.');
        if(registro.fondo!==undefined&&(!esObjeto(registro.fondo)||Object.values(registro.fondo).some(v=>!Number.isFinite(Number(v))||Number(v)<0)))throw new Error('El fondo de un trabajador contiene importes inválidos.');
        if(registro.con_fondo!==true&&Object.values(registro.fondo||{}).some(v=>Number(v)>0))throw new Error('Un trabajador sin fondo habilitado no puede tener dinero asignado.');
        const divisasValidas=new Set((incoming.divisas||[]).map(d=>String(d?.nombre||'')));
        if(Object.keys(registro.fondo||{}).some(divisa=>!divisasValidas.has(divisa)))throw new Error('El fondo de un trabajador hace referencia a una divisa que no existe en el respaldo.');
        if(registro.historial_fondo!==undefined&&!Array.isArray(registro.historial_fondo))throw new Error('El historial de fondo de un trabajador no es válido.');
        const tiposFondo=new Set(['dar_fondo','devolver_fondo','descontar_envio','cubrir_exceso','ajuste_desactivacion','reversion_envio','pagar_deuda_antigua']);
        (registro.historial_fondo||[]).forEach(m=>{
          if(!esObjeto(m)||!tiposFondo.has(m.tipo)||typeof m.divisa!=='string'||!m.divisa.trim()||
             !divisasValidas.has(m.divisa)||!Number.isFinite(Number(m.fecha))||Number(m.fecha)<=0||
             !Number.isFinite(Number(m.importe))||Number(m.importe)<0){
            throw new Error('El historial de fondo de un trabajador contiene un movimiento inválido o sin divisa válida.');
          }
        });
      }
      if(nombre==='deudas'&&(registro.fondo_sin_saldo_al_crear!==undefined||registro.fondo_cubierto_al_crear!==undefined)){
        const divisasFondo=new Set((incoming.divisas||[]).map(d=>String(d?.nombre||'')));
        if(!registro.fondo_exceso_trabajador||typeof registro.fondo_sin_saldo_al_crear!=='boolean'||
           typeof registro.fondo_sin_saldo_divisa!=='string'||!registro.fondo_sin_saldo_divisa.trim()||
           !divisasFondo.has(registro.fondo_sin_saldo_divisa)||
           !Number.isSafeInteger(Number(registro.fondo_sin_saldo_trabajador_id))||
           !(incoming.trabajadores||[]).some(t=>String(t.id)===String(registro.fondo_sin_saldo_trabajador_id))||
           String(registro.fondo_sin_saldo_trabajador_id)!==String(registro.trabajador_id)||
           !Number.isFinite(Number(registro.fondo_cubierto_al_crear))||Number(registro.fondo_cubierto_al_crear)<0){
          throw new Error('Los datos de cobertura y saldo inicial de un faltante de fondo no son válidos.');
        }
      }
      if(nombre==='divisas'){
        if(typeof registro.nombre!=='string' || !registro.nombre.trim()){
          throw new Error('Una divisa del respaldo no tiene nombre interno válido.');
        }
        const claveDivisa=normalizarTexto(registro.nombre);
        if(nombresDivisas.has(claveDivisa)) throw new Error('El respaldo contiene nombres internos de divisa repetidos.');
        nombresDivisas.add(claveDivisa);
      }
      if(nombre==='envios'){
        if(registro.entregas!==undefined && !Array.isArray(registro.entregas)) throw new Error('Las entregas de un envío no tienen formato válido.');
        if(registro.ganancias_adicionales!==undefined && !Array.isArray(registro.ganancias_adicionales)) throw new Error('Las ganancias adicionales de un envío no tienen formato válido.');
        const idsSplits=new Set();
        (registro.entregas||[]).forEach((split,j)=>{
          if(!esObjeto(split)) throw new Error('Hay una entrega inválida en el envío de la posición '+(i+1)+'.');
          if(split.id!==undefined && split.id!==null){
            const idSplit=String(split.id).trim();
            if(!idSplit) throw new Error('Una entrega tiene un identificador vacío.');
            if(idsSplits.has(idSplit)) throw new Error('Hay identificadores repetidos en las entregas de un mismo envío.');
            idsSplits.add(idSplit);
          }
        });
        (registro.ganancias_adicionales||[]).forEach(extra=>{
          if(!esObjeto(extra)) throw new Error('Hay una ganancia adicional con formato inválido.');
        });
      }
    });
  }
  if(incoming.seq!==undefined){
    if(!esObjeto(incoming.seq)) throw new Error('Los contadores de identificadores no tienen formato válido.');
    Object.entries(incoming.seq).forEach(([tabla,valor])=>{
      const n=Number(valor);
      if(!Number.isSafeInteger(n)||n<1) throw new Error('El contador de identificadores de "'+tabla+'" no es válido.');
    });
  }
  if(incoming.meta!==undefined && !esObjeto(incoming.meta)) throw new Error('Los metadatos del respaldo no tienen formato válido.');
  return true;
}
async function reemplazarImport(incoming){
  validarRespaldoImportable(incoming);
  if(typeof escriturasPendientes==='number' && escriturasPendientes>0){
    throw new Error('Hay un guardado pendiente. Espere a que termine y vuelva a iniciar el reemplazo.');
  }
  const anterior=DB;
  try{
    const copia=JSON.parse(JSON.stringify(incoming));
    DB=mergeConDefaults(copia);
    // Normaliza compatibilidad histórica sin provocar escrituras intermedias.
    asegurarNombreVisibleDivisas({guardar:false});
    normalizarNombresDeudasAutomaticas({guardar:false});
    await save();
    return {reemplazados:Object.values(DB).filter(Array.isArray).reduce((n,a)=>n+a.length,0)};
  }catch(err){
    DB=anterior;
    try{ await save(); }
    catch(rollbackError){ console.error('No se pudo persistir la restauración anterior',rollbackError); }
    throw err;
  }
}
function validarFusionFondosTrabajadores(incoming){
  const emparejados=new Set();
  (incoming.trabajadores||[]).forEach(origen=>{
    const clave=normalizarTexto(String(origen.nombre||''))+'|'+normalizarTexto(String(origen.telefono||''));
    const local=(DB.trabajadores||[]).find(t=>
      !emparejados.has(t.id)&&normalizarTexto(String(t.nombre||''))+'|'+normalizarTexto(String(t.telefono||''))===clave);
    if(local)emparejados.add(local.id);
    if(!local)return;
    const saldo=(fondo)=>Object.values(fondo||{}).some(v=>Number(v)>0);
    const localHist=Array.isArray(local.historial_fondo)?local.historial_fondo:[];
    const origenHist=Array.isArray(origen.historial_fondo)?origen.historial_fondo:[];
    const localTieneEstado=localHist.length>0||saldo(local.fondo);
    const origenTieneEstado=origenHist.length>0||saldo(origen.fondo);
    // Dos saldos de fondo distintos no se suman ni se sustituyen en una
    // fusión: son dinero real ya entregado y requieren el mismo snapshot.
    if(localTieneEstado&&origenTieneEstado){
      const normalizarEstado=t=>JSON.stringify({
        con_fondo:!!t.con_fondo,
        fondo:Object.fromEntries(Object.keys(t.fondo||{}).sort().map(k=>[k,Number(t.fondo[k]||0)])),
        historial:Array.isArray(t.historial_fondo)?t.historial_fondo:[]
      });
      if(normalizarEstado(local)!==normalizarEstado(origen)){
        throw new Error('El fondo o historial de "'+(local.nombre||'un trabajador')+
          '" difiere entre este dispositivo y el respaldo. Para no duplicar ni perder dinero, la fusión se canceló. Use el mismo dispositivo de origen o "Reemplazar todo" si desea restaurar ese respaldo.');
      }
    }
  });
}
function mergeImport(incoming){
  validarRespaldoImportable(incoming);
  validarFusionFondosTrabajadores(incoming);
  const resumen={insertados:0,actualizados:0,omitidos:0};
  const tablas=['divisas','paises','monedas','clientes','trabajadores','destinatarios','mensajeros','compradores','envios','ventas','compras','gastos','in_out','transferencias','deudas'];
  const mapas={};tablas.forEach(k=>mapas[k]=new Map());
  const divisasNuevas=new Set();
  // En un dispositivo realmente vacío no hay saldos locales que preservar:
  // sus divisas predeterminadas deben adoptar el snapshot del respaldo. Esto
  // también conserva saldos de apertura antiguos que no estén representados
  // por movimientos. En cualquier base con datos o saldos locales se mantiene
  // la suma incremental habitual de las operaciones nuevas.
  const usarSaldosSnapshot=baseLocalVaciaParaFusion() && Array.isArray(incoming.divisas) &&
    incoming.divisas.every(d=>d && Object.prototype.hasOwnProperty.call(d,'saldo') && Number.isFinite(Number(d.saldo)));
  // Traduce los ids de cada split cuando el envío importado coincide con uno local.
  const mapasEntregasEnvio=new Map();
  const trabajadoresFondoPorRemap=new Set();
  // Fichas y operaciones: cada registro local solo puede emparejarse con UN
  // registro del archivo. Así se conservan homónimos con IDs fuente distintos
  // y también dos operaciones idénticas del mismo minuto.
  const OPERACIONES=['clientes','trabajadores','destinatarios','mensajeros','compradores','envios','ventas','compras','gastos','in_out','transferencias','deudas'];
  const emparejados={};OPERACIONES.forEach(k=>emparejados[k]=new Set());
  const norm=v=>normalizarTexto(String(v||''));
  const num=v=>Number.isFinite(Number(v))?Number(v):0;
  const ts=r=>num(r.fecha_hora||r.fecha||r.fecha_registro||0);
  function clave(t,r){
    if(t==='divisas'||t==='paises'||t==='monedas')return norm(r.nombre);
    if(t==='clientes')return `${norm(r.nombre)}|${norm(r.pais)}`;
    if(t==='trabajadores')return `${norm(r.nombre)}|${norm(r.telefono)}`;
    if(t==='destinatarios')return r.carnet?`carnet:${norm(r.carnet)}`:`${norm(r.nombre)}|${norm(r.nombre_completo)}|${norm(r.telefono)}`;
    if(t==='mensajeros')return `${norm(r.nombre)}|${norm(r.telefono)}`;
    if(t==='compradores')return r.carnet?`carnet:${norm(r.carnet)}`:`${norm(r.nombre)}|${norm(r.nombre_completo)}|${norm(r.telefono)}`;
    if(t==='transferencias')return `${ts(r)}|${norm(r.divisa_origen)}|${num(r.cantidad_origen)}|${norm(r.divisa_destino)}|${num(r.cantidad_destino)}`;
    if(t==='ventas')return `${ts(r)}|${norm(r.divisa_vendida)}|${num(r.cantidad_vendida)}|${norm(r.divisa_recibida)}|${num(r.cantidad_recibida)}|${norm(r.comprador_nombre)}|${r.comprador_id!=null?'comprador:'+String(r.comprador_id):'legacy'}`;
    if(t==='compras')return `${ts(r)}|${norm(r.divisa_comprada)}|${num(r.cantidad_comprada)}|${norm(r.divisa_pagada)}|${num(r.cantidad_pagada)}`;
    if(t==='gastos')return `${ts(r)}|${norm(r.concepto)}|${norm(r.divisa)}|${num(r.cantidad)}`;
    if(t==='in_out')return `${ts(r)}|${norm(r.tipo)}|${norm(r.divisa)}|${num(r.cantidad)}|${norm(r.nota)}|${r.es_movimiento_fondo_trabajador?'fondo:'+String(r.fondo_trabajador_id??''):'normal'}`;
    if(t==='envios'){
      const splits=obtenerEntregasEnvio(r).map(x=>[String(x.destinatario_id??''),norm(x.destinatario_nombre),num(x.cantidad),norm(x.divisa)]);
      const extras=obtenerGananciasAdicionalesEnvio(r).map(x=>[num(x.cantidad),norm(x.divisa),norm(x.forma)]);
      return `${ts(r)}|${norm(r.tipo)}|${r.cliente_id||''}|${r.trabajador_id||''}|${num(r.cantidad_enviada)}|${norm(r.moneda)}|${num(r.precio)}|${num(r.cotizado_a)}|${num(envioDescuentaAhora(r))}|${norm(r.forma_ganancia)}|${norm(r.divisa_ganancia)}|${num(r.ganancia)}|${norm(r.nota)}|${JSON.stringify(splits)}|${JSON.stringify(extras)}`;
    }
    if(t==='deudas'){
      if(r.origen&&r.origen_id!=null){
        const ot=r.origen==='venta'?'ventas':(r.origen==='compra'?'compras':(r.origen==='envio'?'envios':
          (r.origen==='fondo_trabajador_desactivacion'?'trabajadores':(r.origen==='fondo_trabajador_exceso'?'deudas':null))));
        const oi=ot&&mapas[ot].has(r.origen_id)?mapas[ot].get(r.origen_id):r.origen_id;
        return `origen:${r.origen}:${oi}:${r.tipo}:${String(r.origen_detalle_id??'')}`;
      }
      const comprador = r.comprador_id!=null ? 'comprador:'+String(r.comprador_id) : 'legacy';
      return `${norm(r.tipo)}|${norm(r.persona)}|${num(r.monto)}|${norm(r.divisa)}|${ts(r)}|${r.tipo==='me_deben'?meDebenTipo(r):num(r.afecta_balance)}|${comprador}`;
    }
    const copy={...r};delete copy.id;return JSON.stringify(Object.keys(copy).sort().map(k=>[k,copy[k]]));
  }
  function mergeTable(t){
    if(!Array.isArray(incoming[t]))return;
    if(!Array.isArray(DB[t]))DB[t]=[];
    incoming[t].forEach(original=>{
      if(!original||typeof original!=='object')return;
      const r=JSON.parse(JSON.stringify(original));
      if(t==='divisas'){
        r.nombre_visible=(typeof r.nombre_visible==='string' && r.nombre_visible.trim())?r.nombre_visible.trim():r.nombre;
      }
      if(t==='trabajadores'){
        if(typeof r.con_fondo!=='boolean')r.con_fondo=false;
        if(!r.fondo||typeof r.fondo!=='object'||Array.isArray(r.fondo))r.fondo={};
        if(!Array.isArray(r.historial_fondo))r.historial_fondo=[];
      }
      if(t==='envios'){
        if(mapas.clientes.has(r.cliente_id))r.cliente_id=mapas.clientes.get(r.cliente_id);
        if(mapas.trabajadores.has(r.trabajador_id))r.trabajador_id=mapas.trabajadores.get(r.trabajador_id);
        if(mapas.destinatarios.has(r.destinatario_id))r.destinatario_id=mapas.destinatarios.get(r.destinatario_id);
        if(Array.isArray(r.entregas))r.entregas.forEach(split=>{
          if(mapas.destinatarios.has(split.destinatario_id))split.destinatario_id=mapas.destinatarios.get(split.destinatario_id);
        });
      }
      if((t==='ventas'||t==='deudas')&&r.comprador_id!=null&&mapas.compradores.has(r.comprador_id))r.comprador_id=mapas.compradores.get(r.comprador_id);
      if(t==='deudas'&&r.origen==='envio'&&r.origen_id!=null&&r.origen_detalle_id!=null){
        const splitMapeado=mapasEntregasEnvio.get(`${r.origen_id}:${String(r.origen_detalle_id)}`);
        if(splitMapeado!=null)r.origen_detalle_id=splitMapeado;
      }
      if(t==='deudas'){
        if(r.trabajador_id!=null&&mapas.trabajadores.has(r.trabajador_id))r.trabajador_id=mapas.trabajadores.get(r.trabajador_id);
        if(r.fondo_sin_saldo_trabajador_id!=null&&mapas.trabajadores.has(r.fondo_sin_saldo_trabajador_id))r.fondo_sin_saldo_trabajador_id=mapas.trabajadores.get(r.fondo_sin_saldo_trabajador_id);
        if(r.origen&&r.origen_id!=null){
          const ot=r.origen==='venta'?'ventas':(r.origen==='compra'?'compras':(r.origen==='envio'?'envios':
            (r.origen==='fondo_trabajador_desactivacion'?'trabajadores':(r.origen==='fondo_trabajador_exceso'?'deudas':null))));
          if(ot&&mapas[ot].has(r.origen_id))r.origen_id=mapas[ot].get(r.origen_id);
        }
      }
      if(t==='in_out'&&r.es_movimiento_fondo_trabajador&&r.fondo_trabajador_id!=null&&mapas.trabajadores.has(r.fondo_trabajador_id)){
        r.fondo_trabajador_id=mapas.trabajadores.get(r.fondo_trabajador_id);
      }
      const k=clave(t,r);
      const usados=emparejados[t];
      const existing=DB[t].find(x=>!(usados&&usados.has(x.id))&&clave(t,x)===k);
      if(existing){
        if(t==='envios'){
          const sourceSplits=obtenerEntregasEnvio(r),targetSplits=obtenerEntregasEnvio(existing);
          sourceSplits.forEach((split,i)=>{
            mapasEntregasEnvio.set(`${original.id}:${String(split.id)}`,String(targetSplits[i]?.id??split.id));
          });
        }
        if(usados)usados.add(existing.id);
        if(r.id!=null)mapas[t].set(r.id,existing.id);
        if(t==='divisas'){
          if(usarSaldosSnapshot){
            existing.saldo=num(r.saldo);
            divisasNuevas.add(r.nombre);
          }
          const visibleImportado=r.nombre_visible||r.nombre;
          const visibleLocal=existing.nombre_visible||existing.nombre;
          const choca=(DB.divisas||[]).some(x=>x.id!==existing.id && norm(x.nombre_visible||x.nombre)===norm(visibleImportado));
          // Una etiqueta importada solo reemplaza el valor heredado por defecto;
          // una etiqueta personalizada local siempre prevalece.
          if(visibleLocal===existing.nombre && visibleImportado && !choca && visibleImportado!==visibleLocal){
            existing.nombre_visible=visibleImportado;
            resumen.actualizados++;
          }else resumen.omitidos++;
        }else if(['clientes','trabajadores','destinatarios','mensajeros','compradores'].includes(t)){
          let changed=false;
          Object.keys(r).forEach(field=>{
            if(field==='id'||(t==='trabajadores'&&['con_fondo','fondo','historial_fondo'].includes(field)))return;
            if((existing[field]===undefined||existing[field]===null||existing[field]==='')&&r[field]!==undefined&&r[field]!==null&&r[field]!==''){
              existing[field]=r[field];changed=true;
            }
          });
          if(t==='trabajadores'){
            const historialLocal=Array.isArray(existing.historial_fondo)?existing.historial_fondo:[];
            const historialOrigen=Array.isArray(r.historial_fondo)?r.historial_fondo:[];
            const tieneSaldoLocal=Object.values(existing.fondo||{}).some(v=>Number(v)>0);
            const tieneSaldoOrigen=Object.values(r.fondo||{}).some(v=>Number(v)>0);
            const localTieneEstado=historialLocal.length>0||tieneSaldoLocal;
            const origenTieneEstado=historialOrigen.length>0||tieneSaldoOrigen;
            if(!localTieneEstado&&origenTieneEstado){
              existing.con_fondo=!!r.con_fondo;
              existing.fondo=JSON.parse(JSON.stringify(r.fondo||{}));
              existing.historial_fondo=JSON.parse(JSON.stringify(historialOrigen));
              trabajadoresFondoPorRemap.add(existing.id);changed=true;
            }else{
              // La preferencia "con fondo" sin movimientos ni saldo puede
              // recuperarse del respaldo sin tocar balances existentes.
              if(!localTieneEstado&&r.con_fondo===true&&existing.con_fondo!==true){existing.con_fondo=true;changed=true;}
              if(typeof existing.con_fondo!=='boolean'){existing.con_fondo=false;changed=true;}
              if(!existing.fondo||typeof existing.fondo!=='object'||Array.isArray(existing.fondo)){existing.fondo={};changed=true;}
              if(!Array.isArray(existing.historial_fondo)){existing.historial_fondo=[];changed=true;}
            }
          }
          if(changed)resumen.actualizados++;else resumen.omitidos++;
        }else resumen.omitidos++;
        return;
      }
      if(t==='divisas'){
        let visible=r.nombre_visible||r.nombre;
        const ocupado=()=>DB.divisas.some(x=>norm(x.nombre_visible||x.nombre)===norm(visible));
        if(ocupado()){
          visible=r.nombre;
          let sufijo=2;
          while(ocupado()) visible=`${r.nombre} (${sufijo++})`;
        }
        r.nombre_visible=visible;
      }
      const oldId=r.id;r.id=nextId(t);DB[t].push(r);if(oldId!=null)mapas[t].set(oldId,r.id);
      if(t==='trabajadores')trabajadoresFondoPorRemap.add(r.id);
      if(t==='envios'){
        obtenerEntregasEnvio(r).forEach(split=>mapasEntregasEnvio.set(`${oldId}:${String(split.id)}`,String(split.id)));
      }
      resumen.insertados++;
      if(usados)usados.add(r.id);
      if(t==='divisas')divisasNuevas.add(r.nombre);
      const add=(divisa,delta)=>{if(divisa&&!divisasNuevas.has(divisa))adjustBalance(divisa,delta);};
      if(t==='envios'){
        const splits=obtenerEntregasEnvio(r);
        if(envioDescuentaAhora(r))splits.forEach(x=>{
          add(x.divisa,-num(x.cantidad));
          if(mismasDivisas(x.divisa,r.divisa_ganancia))add(r.divisa_ganancia,num(x.cantidad));
        });
        add(r.divisa_ganancia,num(r.ganancia));
        obtenerGananciasAdicionalesEnvio(r).forEach(g=>add(g.divisa,num(g.cantidad)));
      }else if(t==='ventas'){add(r.divisa_vendida,-num(r.cantidad_vendida));if(!r.registra_deuda)add(r.divisa_recibida,num(r.cantidad_recibida));}
      else if(t==='compras'){add(r.divisa_comprada,num(r.cantidad_comprada));if(!r.registra_deuda)add(r.divisa_pagada,-num(r.cantidad_pagada));}
      else if(t==='gastos')add(r.divisa,-num(r.cantidad));
      else if(t==='in_out')add(r.divisa,r.tipo==='entrada'?num(r.cantidad):-num(r.cantidad));
      else if(t==='transferencias'){add(r.divisa_origen,-num(r.cantidad_origen));add(r.divisa_destino,num(r.cantidad_destino));}
      else if(t==='deudas'){
        if(r.tipo==='me_deben'){if(meDebenRestaAlCrear(r)){add(r.divisa,-num(r.monto));if(r.estado==='cobrado')add(r.divisa,num(r.monto));}else if(meDebenSumaAlCobrar(r)&&r.estado==='cobrado')add(r.divisa,num(r.monto));}
        else if(r.tipo==='pagar_a'&&r.estado==='pagado'&&deudaDescuentaAlPagar(r))add(r.divisa,-num(r.monto));
        // Tarifa de mensajero ya descontada en el origen: se aplica una vez.
        if(r.tarifa_mensajero&&(r.estado==='pagado'||r.estado==='cobrado'))add(r.tarifa_mensajero.divisa,-num(r.tarifa_mensajero.monto));
        if(r.mensajero_notificado_id!=null&&mapas.mensajeros.has(r.mensajero_notificado_id))r.mensajero_notificado_id=mapas.mensajeros.get(r.mensajero_notificado_id);
        if(r.tarifa_mensajero&&r.tarifa_mensajero.mensajero_id!=null&&mapas.mensajeros.has(r.tarifa_mensajero.mensajero_id))r.tarifa_mensajero.mensajero_id=mapas.mensajeros.get(r.tarifa_mensajero.mensajero_id);
      }
    });
  }
  tablas.forEach(mergeTable);
  // Remapea las referencias de cada movimiento del fondo una vez que ya se
  // conocen los IDs locales de trabajadores, envíos, deudas y movimientos.
  const mapId=(tabla,id)=>id!=null&&mapas[tabla]?.has(id)?mapas[tabla].get(id):id;
  // Las deudas de faltante pueden aparecer antes que su deuda padre en un
  // respaldo. Reasigna las relaciones después de conocer todos los IDs.
  (DB.deudas||[]).forEach(d=>{
    if(d.origen==='fondo_trabajador_exceso')d.origen_id=mapId('deudas',d.origen_id);
    if(d.origen==='fondo_trabajador_desactivacion')d.origen_id=mapId('trabajadores',d.origen_id);
  });
  (DB.in_out||[]).filter(io=>io.es_movimiento_fondo_trabajador).forEach(io=>{
    io.fondo_trabajador_id=mapId('trabajadores',io.fondo_trabajador_id);
    io.fondo_operacion_id=mapId('in_out',io.fondo_operacion_id);
  });
  trabajadoresFondoPorRemap.forEach(id=>{
    const t=DB.trabajadores.find(x=>x.id===id);if(!t||!Array.isArray(t.historial_fondo))return;
    t.historial_fondo.forEach(m=>{
      if(m.tipo==='dar_fondo'||m.tipo==='devolver_fondo')m.id_operacion=mapId('in_out',m.id_operacion);
      else if(m.tipo==='descontar_envio'||m.tipo==='cubrir_exceso')m.id_operacion=mapId('envios',m.id_operacion);
      else if(m.tipo==='pagar_deuda_antigua')m.id_operacion=mapId('deudas',m.id_operacion);
      else if(m.tipo==='ajuste_desactivacion')m.id_operacion=mapId('trabajadores',m.id_operacion);
    });
  });
  return resumen;
}
