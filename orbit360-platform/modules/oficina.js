/* ============================================================
   Gravicentra Insurance · Oficina
   Agentes que buscan casos en la cartera real y dejan borradores listos:
   mensajes para clientes y tareas para el equipo. La pantalla propone qué
   mirar; el servidor lo vuelve a comprobar, guarda el borrador y registra
   cada decisión. Nada se envía desde aquí, y cada figura muestra el estado
   real de su agente (las figuras están en core/oficina-arte.js).
   ============================================================ */
window.Orbit = window.Orbit || {};
Orbit.modules = Orbit.modules || {};
Orbit.modules.oficina = (function () {
  const U = Orbit.ui, esc = v => U.esc(v == null ? '' : String(v));
  const FN = 'orbit360ProductOperationalCommand', MAX = 60, CADA = 30 * 6e4, IMG = 'assets/premium/v1/';
  const PAIS = { GT: 'Guatemala', CO: 'Colombia' };
  const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
  const ICONO = { direccion: 'patrimonio', administracion: 'bandeja', marketing: 'megafono', comercial: 'diana', cotizacion: 'calculadora', operacion: 'polizas', cartera: 'monedas', conocimiento: 'carpeta', tecnologia: 'candado', experiencia: 'personas' };
  const A = () => Orbit.oficinaArte, busto = id => `<span class="ofi-bu">${A().busto(id)}</span>`;
  // Un mensaje para un cliente se envía; una tarea para el equipo se hace.
  const interno = b => b.para.type === 'equipo';
  const EST = { draft: ['Por decidir', 'a'], approved: ['Listo para enviar', 'b'], used: ['Enviado', 'i'], rejected: ['Descartado', 'g'], expired: ['Venció', 'g'] }, EQ = { approved: ['Para hacer', 'b'], used: ['Hecho', 'i'] };
  const SALA = ['alys', 'tesora', 'renata', 'ampara'];
  const CAMINO = [['calia', 'Prospecto'], ['certia', 'Propuesta'], ['emilia', 'Emisión'], ['fidela', 'Bienvenida'], ['carmina', 'Cobro'], ['ampara', 'Siniestro'], ['renata', 'Renovación']];
  let host, datos = null, error = '', cargando = null, turno = 0, vista = 'agentes', area = '', para = '', filtro = '', tope = 60, corrida = null;
  const ultima = {}, paso = {};

  /* ---- servidor ---- */
  const rol = () => { try { return String(Orbit.session && Orbit.session.rol ? Orbit.session.rol() : ''); } catch (_) { return ''; } };
  const tenant = () => String((window.__ORBIT360_PRODUCT_PUBLIC_CONFIG__ || {}).tenantHint || (window.OrbitBackend && OrbitBackend.tenantId) || '').trim();
  const clave = () => [tenant(), rol(), (Orbit.auth && Orbit.auth.productUser && Orbit.auth.productUser.uid) || ''].join('|');
  async function pedir(accion, extra) {
    const p = Orbit.productRuntimeBrowserProvidersP0;
    if (!p || typeof p.callFunction !== 'function') throw new Error('La Oficina todavía no está conectada en esta versión.');
    const r = await p.callFunction(FN, { agentOffice: Object.assign({ tenantId: tenant(), activeRole: rol(), accion }, extra || {}) }, 'us-central1');
    if (!r || r.ok !== true || r.tenantId !== tenant()) throw new Error('El servidor no confirmó la operación.');
    return r;
  }
  const mensaje = e => { const m = String((e && e.message) || ''); return /tenantId|mutations|INVALID_/.test(m) ? 'La Oficina todavía no está conectada en esta versión.' : /^(internal|INTERNAL|unavailable|deadline-exceeded|not-found|Failed to fetch)?$/.test(m) ? 'No hubo respuesta del servidor. Revisa tu conexión e inténtalo de nuevo.' : m; };
  const aviso = t => { if (U.toast) U.toast(t); };
  function cargar(forzar) {
    const k = clave(); if (datos && datos.k === k && !forzar) return Promise.resolve();
    if (datos && datos.k !== k) { datos = null; corrida = null; [ultima, paso].forEach(o => Object.keys(o).forEach(x => delete o[x])); }
    if (cargando && cargando.k === k && !forzar) return cargando.p;
    const t = ++turno, p = pedir('ver').then(r => { if (t === turno && clave() === k) { datos = Object.assign({ k }, r); error = ''; retratos(); } }, e => { if (t === turno) error = mensaje(e); }).finally(() => { if (cargando && cargando.t === t) cargando = null; if (t === turno) { pintar(); solos(); } });
    cargando = { k, p, t }; return p;
  }

  // Las fotos del equipo solo se piden cuando hay alguna nueva.
  let sello = '';
  function retratos() {
    const k = datos.k, x = k + JSON.stringify(datos.retratos || {}); if (x === sello) return; sello = x;
    if (!Object.keys(datos.retratos || {}).length) { A().ponerFotos({}); return; }
    pedir('retratos').then(r => { if (sello === x && clave() === k) { A().ponerFotos(r.retratos); pintar(); } }, () => { if (sello === x) sello = ''; });
  }

  /* ---- buscar casos: las mismas reglas de cada módulo, solo lectura ---- */
  const dia = v => (/^\d{4}-\d{2}-\d{2}/.exec(String(v || '')) || [''])[0];
  const faltan = f => f ? U.daysFromNow(f) : null;
  const plano = v => String(v == null ? '' : v).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const reciente = l => l.map(dia).filter(Boolean).sort().pop();
  const filas = c => (Orbit.store.all(c) || []).filter(r => r && r.id);
  const G = ['gestiones', 'polizas', 'clientes'], LEE = {
    renata: ['polizas', 'clientes'], fidela: ['polizas', 'clientes'], carmina: ['carteraPrimas', 'polizas', 'clientes'], ampara: ['reclamos'], vozia: ['reclamos'], nexia: ['negocios'],
    cautelia: G, amalia: G, emilia: G, endora: G, insperia: G, calia: ['negocios', 'clientes'], certia: ['negocios'], portia: ['aseguradoras'], alianzia: ['clientes', 'polizas'], concilia: ['cobros', 'polizas'],
    causia: ['comisiones'], livia: ['finmovs'], tesora: ['finmovs'], custodia: ['carteraPrimas'], docelia: ['polizas', 'clientes'], vigilia: ['polizas', 'clientes']
  };
  const vigente = p => ['vigente', 'porrenovar'].includes(plano(p.estado)), ids = l => l.map(r => ({ ids: [r.id] }));
  const mesPasado = p => /^\d{4}-\d{2}/.test(String(p || '')) && String(p).slice(0, 7) < new Date(Date.now() - 6 * 36e5).toISOString().slice(0, 7);
  const indice = c => new Map(filas(c).map(r => [String(r.id), r]));
  // Reúne filas por cliente, aseguradora, asesor o país. Si una misma clave tiene filas de dos países, va una tarea por país.
  function juntar(l, claveDe, max) {
    const pol = indice('polizas'), cl = indice('clientes'), m = new Map(), paisDe = r => { const p = pol.get(String(r.polizaId)) || {}; return String(r.pais || p.pais || (cl.get(String(r.clienteId || p.clienteId)) || {}).pais || '').toUpperCase(); };
    l.forEach(r => { const k = String(claveDe(r, pol) || ''), p = paisDe(r); if (!k) return; if (!m.has(k)) m.set(k, new Map()); const g = m.get(k); if (!g.has(p)) g.set(p, []); if (g.get(p).length < max) g.get(p).push(r.id); });
    return [...m].flatMap(([k, g]) => [...g].map(([p, x], i) => ({ cliente: i ? k + '_' + p : k, ids: x })));
  }
  // Cada gestión la lleva un solo agente; el servidor aplica la misma regla.
  const duenoG = g => g.workflowType === 'endorsement_request' ? 'endora' : String(g.emissionStage || '').toUpperCase() === 'PENDIENTE_INSPECCION' || plano(g.lista) === 'inspecciones' ? 'insperia' : g.requiereValidacion === true ? 'cautelia' : g.workflowType === 'issuance_request' ? 'emilia' : 'amalia';
  const gestiones = (id, min) => () => ids(filas('gestiones').filter(g => {
    if (g.archivado === true || ['resuelta', 'cancelada', 'rechazada', 'cerrada'].includes(plano(g.estado)) || ['EMITIDA', 'RECHAZADA', 'CANCELADA'].includes(String(g.emissionStage || '').toUpperCase()) || duenoG(g) !== id) return false;
    const u = reciente([g.creado, g.createdAt, g.actualizado, g.updatedAt].concat([].concat(g.bitacora || [], g.comentarios || []).map(b => b && (b.ts || b.fecha)))), v = dia(g.vence); return (v && faltan(v) < 0) || (u && faltan(u) <= -min);
  }).sort((a, b) => (dia(a.vence) || '9').localeCompare(dia(b.vence) || '9')));
  const BUSCA = {
    cautelia: gestiones('cautelia', 1), amalia: gestiones('amalia', 7), emilia: gestiones('emilia', 3), endora: gestiones('endora', 5), insperia: gestiones('insperia', 2),
    calia: () => {
      const uso = {}, suma = (k, v) => { const x = String(v || '').trim(); if (x) uso[k + x] = (uso[k + x] || 0) + 1; }, neg = filas('negocios').filter(n => n.archivado !== true);
      filas('clientes').forEach(c => { suma('t', c.telefono); suma('e', c.email); }); neg.filter(n => !['emitido', 'perdido', 'ganado'].includes(plano(n.etapa))).forEach(n => { suma('t', n.telefono); suma('e', n.email); });
      return ids(neg.filter(n => ['nuevo', 'contactado'].includes(plano(n.etapa)) && (!n.asesorId || (!n.telefono && !n.email) || (!n.producto && !n.ramo) || (!n.clienteId && (uso['t' + String(n.telefono || '').trim()] > 1 || uso['e' + String(n.email || '').trim()] > 1)))));
    },
    certia: () => ids(filas('negocios').filter(n => n.archivado !== true && ['propuesta', 'negociacion'].includes(plano(n.etapa)) && ((!n.aseguradoraId && ![].concat(n.aseguradoraIds || []).length) || !(Number(n.primaEst) > 0) || !n.moneda || (!n.producto && !n.ramo) || !n.nroCotizacion))),
    portia: () => ids(filas('aseguradoras').filter(a => a.activa !== false && [].concat(a.portales || []).some(p => p && (['requiereactualizacion', 'sinverificar'].includes(plano(p.estadoAcceso)) || (dia(p.ultimaVerificacion) && faltan(dia(p.ultimaVerificacion)) < -90))))),
    alianzia: () => {
      const m = new Map(); filas('polizas').filter(p => vigente(p) && dia(p.vigenciaFin) && faltan(dia(p.vigenciaFin)) >= 0).forEach(p => { const k = String(p.clienteId || ''); m.set(k, (m.get(k) || []).concat(faltan(dia(p.vigenciaFin)))); });
      return ids(filas('clientes').filter(c => { const d = m.get(String(c.id)) || [], x = Math.min(...d); return ['juridica', 'juridico', 'personajuridica', 'empresa', 'sociedad'].includes(plano(c.tipo)) && d.length >= 2 && x > 45 && x <= 120; }));
    },
    concilia: () => juntar(filas('cobros').filter(r => { const f = dia(r.fechaPago) || dia(r.fechaPagoReportada), e = plano(r.estado); return r.conciliado !== true && (e === 'pagado' || (r.reportado === true && ['pendiente', 'vencido'].includes(e))) && f && faltan(f) < -3 && faltan(f) >= -90; }), (r, pol) => r.clienteId || (pol.get(String(r.polizaId)) || {}).clienteId, 12),
    causia: () => juntar(filas('comisiones').filter(r => mesPasado(r.periodo) && r.pagada !== true && !['liquidada', 'liquidado', 'pagada', 'pagado', 'anulada'].includes(plano(r.estado))), (r, pol) => r.aseguradoraId || (pol.get(String(r.polizaId)) || {}).aseguradoraId, 40),
    livia: () => juntar(filas('finmovs').filter(r => plano(r.categoria || r.clase) === 'comisionesasesores' && plano(r.estado) === 'pendiente' && r.pagada !== true), r => r.asesorId, 40),
    tesora: () => { const l = filas('finmovs').filter(r => plano(r.categoria || r.clase) !== 'comisionesasesores' && mesPasado(r.periodo) && r.pagada !== true && ((r.tipo === 'ingreso' && ['esperado', 'facturado'].includes(plano(r.estado))) || (r.tipo === 'egreso' && plano(r.estado) === 'pendiente'))); return juntar(l, r => String(r.pais || '').toUpperCase(), 60); },
    custodia: () => { const m = new Map(); filas('carteraPrimas').forEach(r => { const f = dia(r.fechaCorte); if (!f || !r.aseguradoraId) return; const k = r.aseguradoraId + '|' + (r.pais || ''), x = m.get(k); if (!x || f > x[0]) m.set(k, [f, r.id]); }); return [...m.values()].filter(x => faltan(x[0]) < -35).map(x => ({ ids: [x[1]] })); },
    docelia: () => { const cl = indice('clientes'); return ids(filas('polizas').filter(p => { const i = dia(p.vigenciaInicio), d = i ? faltan(i) : 1; return vigente(p) && p.numero && d <= -3 && d >= -60 && !(p.documentRef || p.policyDocumentRef || p.documentoUrl || p.driveUrl) && ![].concat((cl.get(String(p.clienteId)) || {}).documentos || []).some(x => x && (!x.polizaId || x.polizaId === p.id)); })); },
    vigilia: () => { const cl = indice('clientes'), suc = new Set(filas('polizas').map(p => String(p.renuevaDe || ''))); return ids(filas('polizas').filter(p => { const i = dia(p.vigenciaInicio), f = dia(p.vigenciaFin); return vigente(p) && (!i || !f || f <= i || !p.numero || !p.aseguradoraId || !(p.moneda || p.divisa) || !cl.has(String(p.clienteId)) || (faltan(f) < 0 && !p.renovadaPor && !suc.has(String(p.id)))); })); },
    vozia: () => ids(filas('reclamos').filter(r => { const f = reciente([].concat(r.bitacora || []).filter(b => b && /pagad/i.test(b.t || '')).map(b => b.ts)); return plano(r.estado) === 'pagado' && f && faltan(f) < 0 && faltan(f) >= -15; })),
    renata: () => filas('polizas').map(p => [p, Orbit.renewalLifecycle.evaluate(p)]).filter(([, e]) => e.actionable && e.days >= 0 && e.days <= 45).sort((a, b) => a[1].days - b[1].days).map(([p]) => ({ ids: [p.id] })),
    fidela: () => filas('polizas').filter(p => { const d = faltan(dia(p.vigenciaInicio)); return plano(p.estado) === 'vigente' && !p.renuevaDe && d != null && d <= 0 && d >= -15; }).map(p => ({ ids: [p.id] })),
    carmina: () => {
      const q = Orbit.q, pol = new Map(filas('polizas').map(p => [String(p.id), p])), grupos = new Map();
      [...q.carteraVencidaRows(), ...q.carteraPendienteRows()].map(r => [r, dia(q.portfolioDue(r))]).filter(([, f]) => f && faltan(f) <= 5).sort((a, b) => a[1].localeCompare(b[1])).forEach(([r]) => {
        const c = String(r.clienteId || (pol.get(String(r.polizaId)) || {}).clienteId || ''); if (!c) return;
        if (!grupos.has(c)) grupos.set(c, []); if (grupos.get(c).length < 12) grupos.get(c).push(r.id);
      });
      return [...grupos].map(([cliente, ids]) => ({ cliente, ids }));
    },
    ampara: () => filas('reclamos').filter(r => { const f = reciente([r.fechaReporte, r.fecha].concat((r.bitacora || []).map(b => b && b.ts))); return f && faltan(f) <= -7 && !['pagado', 'rechazado', 'cerrado', 'anulado', 'cancelado'].includes(plano(r.estado)); }).map(r => ({ ids: [r.id] })),
    nexia: () => filas('negocios').filter(n => { const f = reciente([n.creado, n.actualizado, n.ultimoContacto].concat([].concat(n.comentarios || [], n.bitacora || []).map(b => b && (b.ts || b.fecha)))), t = dia(n.proximoToque); return n.archivado !== true && ['nuevo', 'contactado', 'cotizando', 'propuesta', 'negociacion'].includes(plano(n.etapa)) && f && faltan(f) <= -5 && !(t && faltan(t) > 0); }).map(n => ({ ids: [n.id] }))
  };
  function estadoDatos(id) {
    let st = null; try { st = Orbit.store._productStatus ? Orbit.store._productStatus() : null; } catch (_) { st = null; }
    if (!st || !Array.isArray(st.serverConfirmedCollections)) return 'listo';
    return (LEE[id] || []).every(c => st.serverConfirmedCollections.includes(c)) ? 'listo' : 'esperando';
  }
  function buscar(id) {
    const a = agente(id), f = BUSCA[id] || (() => []);
    return Orbit.access && Orbit.access.withScope ? Orbit.access.withScope(a.modulo, f) : f();
  }
  const agente = id => datos && datos.agentes.find(a => a.id === id);
  const activos = () => (datos ? datos.agentes : []).filter(a => a.estado === 'activo' && !a.vivo && a.disponible);

  // Cada agente trabaja por su cuenta: busca, el servidor comprueba y el borrador queda en la bandeja.
  async function trabajar(ids) {
    if (corrida || !datos || !datos.encendida) return;
    const k = clave(); corrida = { k }; let nuevos = 0, hubo = false;
    const pendientes = ids.slice();
    const uno = async id => {
      if (estadoDatos(id) !== 'listo') return;
      paso[id] = { fase: 'buscando' }; refrescar(id);
      try {
        const a = agente(id), casos = a.servidor ? [] : buscar(id);
        // Sin casos y sin borradores abiertos no hay nada que comprobar en el servidor.
        if (!a.servidor && !casos.length && !datos.borradores.some(b => b.agente === id && b.estado === 'draft')) { paso[id] = { fase: 'listo', casos: 0, nuevos: 0, omitidos: {}, quedan: 0, hora: Date.now() }; ultima[id] = Date.now(); refrescar(id); return; }
        paso[id] = { fase: 'comprobando', casos: casos.length, servidor: a.servidor }; refrescar(id);
        const r = (await pedir('preparar', { agente: id, casos: casos.slice(0, MAX) })).resultado;
        if (clave() !== k) return;
        nuevos += r.created; hubo = hubo || r.created || r.retired;
        paso[id] = { fase: 'listo', casos: Math.max(casos.length, r.casos || 0), nuevos: r.created, retirados: r.retired, omitidos: r.omitidos || {}, quedan: Math.max(0, casos.length - MAX) + (r.left || 0) + (r.esperan || 0), hora: Date.now() }; ultima[id] = Date.now();
      } catch (e) { paso[id] = { fase: 'error', texto: mensaje(e) }; ultima[id] = Date.now(); }
      refrescar(id);
    };
    const turnos = async () => { while (pendientes.length && clave() === k && datos && datos.encendida) await uno(pendientes.shift()); };
    pintar(); await Promise.all([turnos(), turnos(), turnos()]);
    corrida = null;
    if (clave() !== k) { cargar(); return; }
    if (hubo) await cargar(true); else pintar();
    if (nuevos) aviso(nuevos === 1 ? 'Hay 1 borrador nuevo por decidir.' : `Hay ${nuevos} borradores nuevos por decidir.`);
  }
  function solos() {
    if (!datos || !datos.encendida || corrida || !host || !host.isConnected || (Orbit.route && Orbit.route.key !== 'oficina')) return;
    const toca = activos().map(a => a.id).filter(id => estadoDatos(id) === 'listo' && Date.now() - (ultima[id] || 0) > CADA);
    if (toca.length) trabajar(toca);
  }

  /* ---- textos ---- */
  const plural = (n, a, b) => n + ' ' + (n === 1 ? a : b);
  const cuando = iso => { const d = new Date(iso); if (isNaN(d)) return ''; const h = d.getHours(), m = String(d.getMinutes()).padStart(2, '0'), a = new Date(); return (d.toDateString() === a.toDateString() ? 'hoy' : d.getDate() + ' ' + MESES[d.getMonth()] + (d.getFullYear() === a.getFullYear() ? '' : ' ' + d.getFullYear())) + ', ' + (h % 12 || 12) + ':' + m + (h < 12 ? '\u00a0a.\u00a0m.' : '\u00a0p.\u00a0m.'); };
  const conNombre = (t, b) => { const n = b.para.nombre || 'cliente'; return String(t || '').split(n.endsWith('.') ? '{nombre}.' : '{nombre}').join(n).split('{nombre}').join(n); };
  const sinNombre = (t, b) => b.para.nombre ? String(t || '').split(b.para.nombre).join('{nombre}') : String(t || '');
  const img = (i, c) => `<img src="${IMG}${i}.webp" alt=""${c ? ` class="${c}"` : ''} loading="lazy">`;
  const chip = b => { const x = (interno(b) && EQ[b.estado]) || EST[b.estado] || [b.estado, 'g']; return `<span class="ofi-est ${x[1]}">${x[0]}</span>`; };
  const delPais = () => (datos ? datos.borradores : []).filter(b => !PAIS[Orbit.pais] || b.pais === Orbit.pais);
  const orden = (a, b) => a.prioridad - b.prioridad || String(a.vence || '9').localeCompare(String(b.vence || '9')) || a.id.localeCompare(b.id);
  const en = e => delPais().filter(b => b.estado === e).sort(orden);
  const hallar = id => datos && datos.borradores.find(b => b.id === id);

  /* ---- pantalla ---- */
  function render(h) { host = h; cargar(); pintar(); setTimeout(solos, 0); }
  function pintar() {
    if (!host || !host.querySelector || (Orbit.route && Orbit.route.key && Orbit.route.key !== 'oficina')) return;
    const foco = host.contains(document.activeElement) && document.activeElement.dataset ? document.activeElement.dataset.f : '';
    const d = en('draft'), l = en('approved'), hist = delPais().filter(b => ['used', 'rejected', 'expired'].includes(b.estado));
    const tab = (id, t, n) => `<button role="tab" aria-selected="${vista === id}" data-v="${id}" data-f="v-${id}">${t}${n ? ` <b>${n}</b>` : ''}</button>`;
    let cuerpo;
    if (!datos) cuerpo = error ? `<section class="card ofi-vacio"><h2>No se pudo abrir la Oficina</h2><p>${esc(error)}</p><button class="btn primary" data-recargar>Intentar de nuevo</button></section>` : '<section class="card ofi-vacio" aria-busy="true"><p>Abriendo la Oficina…</p></section>';
    else cuerpo = (error ? `<p class="ofi-error" role="alert">${esc(error)}</p>` : '') + (!datos.encendida ? apagada() : '') + (vista === 'decidir' ? filtrada(d, 'Nada espera tu decisión', 'Cuando un agente encuentre un caso, su borrador aparecerá aquí.') : vista === 'listos' ? filtrada(l, 'No hay nada aprobado por completar', 'Los mensajes aprobados esperan aquí hasta que alguien los envíe; las tareas, hasta que alguien las haga.') : vista === 'historial' ? historial(hist) : sala(d, l));
    const resumen = !datos ? 'Agentes que trabajan cada proceso' : !datos.encendida ? 'Apagada: los agentes no están trabajando' : (d.length ? plural(d.length, 'borrador espera', 'borradores esperan') + (datos.puede.decidir ? ' tu decisión' : ' la decisión de Dirección') : 'Nada espera una decisión') + (l.length ? ' · ' + plural(l.length, 'aprobado por completar', 'aprobados por completar') : '');
    const ya = !!host.querySelector('.ofi');
    host.innerHTML = `<div class="page ofi${ya ? ' ya' : ''}"><header class="ofi-cab"><div><h1>Oficina</h1><p aria-live="polite">${resumen}</p></div>
      ${datos && datos.encendida ? `<div class="ofi-acc">${datos.puede.encender ? '<button class="btn ghost" data-apagar data-f="apagar">Apagar</button>' : ''}<button class="btn primary" data-todos data-f="todos"${corrida ? ' disabled' : ''}>${corrida ? 'Trabajando…' : 'Buscar casos ahora'}</button></div>` : ''}
      <nav role="tablist" aria-label="Vistas de la Oficina">${tab('agentes', 'Mi jornada')}${tab('decidir', 'Por decidir', d.length)}${tab('listos', 'Aprobados', l.length)}${tab('historial', 'Historial')}</nav></header>${cuerpo}</div>`;
    enlazar(); if (foco) { const x = host.querySelector(`[data-f="${CSS.escape(foco)}"]`); if (x) { x.focus({ preventScroll: true }); if (x.type === 'search') x.setSelectionRange(x.value.length, x.value.length); } }
  }
  function apagada() {
    return `<section class="card ofi-off">${img('robot')}<div><h2>La Oficina está apagada</h2><p>Al encenderla, los agentes buscan casos en la cartera cada vez que alguien abre esta pantalla y dejan el borrador para aprobar: mensajes para clientes y tareas para el equipo. Ningún mensaje sale solo y no se usa IA con costo.</p>${datos.puede.encender ? '<button class="btn primary" data-encender>Encender la Oficina</button>' : '<p><b>Solo Dirección puede encenderla.</b></p>'}</div></section>`;
  }
  function trabajo(a) {
    const p = paso[a.id]; if (a.estado !== 'activo') return ['off', a.espera || 'Todavía no trabaja']; if (!datos.encendida) return ['off', 'Apagado'];
    if (!a.disponible) return ['off', 'Tu rol no tiene acceso a estos datos'];
    if (a.id === 'trazia') { const n = delPais().length; return ['ok', n ? 'Guarda el recorrido de ' + plural(n, 'borrador', 'borradores') : 'Sin recorridos todavía']; }
    if (a.vivo) { const n = en('draft').length; return ['ok', n ? plural(n, 'decisión ordenada por urgencia', 'decisiones ordenadas por urgencia') : 'Nada pendiente']; }
    if (estadoDatos(a.id) !== 'listo' && !(p && p.fase === 'listo')) return ['anda', 'Esperando los datos de la cartera'];
    if (!p) return ['ok', 'Listo para trabajar'];
    if (p.fase === 'buscando') return ['anda', 'Buscando casos…'];
    if (p.fase === 'comprobando') return ['anda', p.casos ? 'Comprobando ' + plural(p.casos, 'caso', 'casos') + '…' : 'Revisando los registros…'];
    if (p.fase === 'error') return ['mal', p.texto];
    return ['ok', (p.casos ? 'Revisó ' + plural(p.casos, 'caso', 'casos') : 'Sin casos por ahora') + (p.nuevos ? ' y preparó ' + p.nuevos : '') + ' · ' + cuando(p.hora)];
  }
  // La etiqueta corta de cada agente sale siempre de lo que de verdad tiene.
  function etiqueta(a) {
    const t = trabajo(a), n = a.id === 'alys' ? en('draft').length : en('draft').filter(b => b.agente === a.id).length;
    if (a.estado !== 'activo') return ['g', 'En espera']; if (t[0] === 'off') return ['g', a.disponible ? 'Apagado' : 'Sin acceso'];
    if (t[0] === 'anda') return ['i', paso[a.id] ? 'Trabajando…' : 'Cargando datos']; if (t[0] === 'mal') return ['r', 'Sin respuesta'];
    if (a.id === 'trazia') return ['b', 'Al día']; if (n) return ['a', n + ' por decidir'];
    const l = en('approved').filter(b => b.agente === a.id).length; return l ? ['i', plural(l, 'aprobado', 'aprobados')] : ['b', 'Al día'];
  }
  const marca = a => { const e = etiqueta(a); return `<span class="ofi-est ${e[0]}" data-est="${a.id}">${esc(e[1])}</span>`; };
  // Mientras trabajan solo cambia su etiqueta: la sala no se vuelve a dibujar.
  function refrescar(id) { const a = agente(id); if (host && a) host.querySelectorAll(`[data-est="${id}"]`).forEach(x => { x.outerHTML = marca(a); }); }

  function sala(d, l) {
    const del = area ? datos.agentes.filter(a => a.area === area) : SALA.map(agente).filter(Boolean), ar = datos.areas.find(x => x.id === area), n = del.length;
    const xs = ({ 1: [600], 2: [400, 800], 3: [250, 580, 910], 4: [165, 455, 745, 1035], 5: [120, 360, 600, 840, 1080] })[n] || del.map((_, i) => 115 + i * 970 / (n - 1));
    const urge = d.filter(b => b.prioridad === 1), semana = delPais().filter(b => b.estado === 'used' && Date.now() - Date.parse(b.actualizado) < 7 * 864e5).length;
    const figura = (a, i) => { const e = etiqueta(a), pose = a.id === 'alys' ? 'habla' : urge.some(b => b.agente === a.id) ? 'alerta' : 'trabaja'; return `<button class="ofi-fig${e[0] === 'g' ? ' off' : ''}" style="left:${(xs[i] / 12).toFixed(2)}%" data-agente="${a.id}" data-f="s-${a.id}">${A().figura(a.id, pose)}<span>${A().foto(a.id) ? A().busto(a.id) : ''}<b>${esc(a.nombre)}</b><small>${esc(a.especialidad)}</small>${marca(a)}</span></button>`; };
    const kpi = (c, v, t, ir) => `<button class="ofi-kpi ${c}" data-v="${ir}"><b>${v}</b><span>${t}</span></button>`;
    return `<div class="ofi-kpis">${kpi('a', d.length, 'por decidir', 'decidir')}${kpi('r', urge.length, 'urgentes', 'decidir')}${kpi('b', l.length, 'aprobados por completar', 'listos')}${kpi('i', semana, 'completados en 7 días', 'historial')}</div>
      <div class="ofi-chips" role="group" aria-label="Áreas de la Oficina">${[{ id: '', nombre: 'Sala principal' }, ...datos.areas].map(x => `<button data-area="${x.id}" data-f="ar-${x.id}" aria-pressed="${area === x.id}">${esc(x.nombre)}</button>`).join('')}</div>
      <div class="ofi-esc"><div class="ofi-marco"><div class="ofi-sala">${A().sala()}${del.map(figura).join('')}</div></div>
      <aside><h2>${esc(ar ? ar.nombre : 'Sala principal')}</h2><p>${ar ? plural(del.filter(a => a.estado === 'activo').length, 'agente trabaja', 'agentes trabajan') + ' en esta área' : 'Lo que más mueve tu día'}</p>${del.map(a => `<button class="card ofi-esp" data-agente="${a.id}" data-f="e-${a.id}">${busto(a.id)}<span><b>${esc(a.nombre)}</b><small>${esc(a.especialidad)}</small>${marca(a)}</span></button>`).join('')}</aside></div>
      ${area ? '' : jornada(d) + camino(d)}${equipo()}`;
  }
  function jornada(d) {
    const ex = [], act = activos(), mal = act.filter(a => paso[a.id] && paso[a.id].fase === 'error'), pronto = d.filter(b => b.vence && Date.parse(b.vence) - Date.now() < 3 * 864e5);
    mal.forEach(a => ex.push([a.id, a.nombre + ' no pudo terminar', paso[a.id].texto])); if (pronto.length) ex.push([pronto[0].agente, plural(pronto.length, 'borrador vence', 'borradores vencen') + ' en menos de 3 días', 'El primero es para ' + pronto[0].para.nombre]);
    act.forEach(a => { const p = paso[a.id], n = p && p.omitidos ? Object.entries(p.omitidos).filter(([t]) => /^Falta|no tiene|No se encontró|No tienes acceso/.test(t)) : []; if (n.length) ex.push([a.id, a.nombre + ' dejó fuera ' + plural(n.reduce((x, y) => x + y[1], 0), 'caso', 'casos') + ' por datos incompletos', n.sort((x, y) => y[1] - x[1])[0][0]]); });
    const fila = b => `<button class="ofi-fila" data-b="${b.id}" data-f="j-${b.id}">${busto(b.agente)}<span><b>${esc(b.para.nombre)}</b><small>${esc(b.titulo)}. ${esc(b.motivo)}</small></span>${b.prioridad === 1 ? '<span class="ofi-est r">Urgente</span>' : ''}</button>`;
    return `<section class="card ofi-jor"><div class="ofi-al">${busto('alys')}<div><h2>Alys Dirección</h2><p>${d.length ? (datos.puede.decidir ? 'Estas son las primeras decisiones del día, de más a menos urgente.' : 'Esto es lo más urgente que espera a Dirección.') : 'No hay decisiones pendientes.'}</p></div></div>
      <div><h3>Por dónde empezar</h3>${d.slice(0, 5).map(fila).join('') || '<p class="ofi-nota">Cuando un agente encuentre un caso, aparecerá aquí.</p>'}${d.length > 5 ? `<button class="btn ghost" data-v="decidir">Ver las ${d.length} decisiones</button>` : ''}</div>
      <div><h3>Excepciones</h3>${ex.slice(0, 5).map(([id, t, s]) => `<button class="ofi-fila" data-agente="${id}" data-f="x-${id}">${busto(id)}<span><b>${esc(t)}</b><small>${esc(s)}</small></span></button>`).join('') || '<p class="ofi-nota">Ninguna por ahora.</p>'}</div></section>`;
  }
  const camino = d => `<section class="card ofi-cam"><h2>El camino de una póliza</h2><p>Lo que espera una decisión en cada paso, con el agente que lo lleva.</p><ol>${CAMINO.map(([id, t]) => { const a = agente(id), n = d.filter(b => b.agente === id).length; return a ? `<li><button data-agente="${id}" data-f="c-${id}">${busto(id)}<strong class="${n ? '' : 'cero'}">${n}</strong><b>${t}</b><small>${esc(a.nombre)}</small></button></li>` : ''; }).join('')}</ol></section>`;
  function equipo() {
    const l = datos.agentes.filter(a => !area || a.area === area), n = l.filter(a => a.estado === 'activo').length, q = plano(filtro);
    return `<section class="card ofi-todos"><header><div><h2>${area ? 'El equipo del área' : 'Todo el equipo'}</h2><p>${n} de ${l.length} ${l.length === 1 ? 'especialidad trabaja' : 'especialidades trabajan'} hoy.${n < l.length ? ' Las demás dicen qué esperan.' : ''}</p></div><input type="search" class="o-sel" placeholder="Buscar agente o proceso" aria-label="Buscar agente o proceso" value="${esc(filtro)}" data-busca data-f="busca"></header>
      <div>${l.map(a => `<button data-agente="${a.id}" data-f="t-${a.id}" data-q="${plano(a.nombre + a.especialidad + (a.hace || ''))}"${q && !plano(a.nombre + a.especialidad + (a.hace || '')).includes(q) ? ' hidden' : ''}>${busto(a.id)}<span><b>${esc(a.nombre)}</b><small>${esc(a.especialidad)}</small>${marca(a)}${a.espera ? `<small>${esc(a.espera)}</small>` : ''}</span></button>`).join('')}</div><p class="ofi-nota" data-nada${q && !l.some(a => plano(a.nombre + a.especialidad + (a.hace || '')).includes(q)) ? '' : ' hidden'}>Ningún agente coincide con esa búsqueda.</p></section>`;
  }
  function filtrada(l, t, s) {
    const f = l.filter(b => !para || (para === 'equipo') === interno(b)), c = (id, x, n) => `<button data-para="${id}" data-f="p-${id}" aria-pressed="${para === id}">${x} <b>${n}</b></button>`, eq = l.filter(interno).length;
    return (l.length ? `<div class="ofi-chips" role="group" aria-label="Filtrar">${c('', 'Todo', l.length)}${c('clientes', 'Mensajes para clientes', l.length - eq)}${c('equipo', 'Tareas del equipo', eq)}</div>` : '') + bandeja(f.slice(0, tope), l.length ? 'No hay nada en este grupo' : t, l.length ? 'Cambia el filtro para ver lo demás.' : s) + (f.length > tope ? `<button class="btn ghost ofi-mas" data-mas>Ver ${Math.min(60, f.length - tope)} más</button>` : '');
  }
  const tarjeta = b => `<article class="card ofi-b p${b.prioridad}"><button class="ofi-abre" data-b="${b.id}" data-f="b-${b.id}" aria-label="Abrir el borrador para ${esc(b.para.nombre)}"></button><header>${busto(b.agente)}<div><h2>${esc(b.para.nombre)}</h2><small>${esc(b.titulo)} · ${PAIS[b.pais]}</small></div></header><p class="ofi-mot">${esc(b.motivo)}</p><p class="ofi-tx">${esc(conNombre(b.texto, b))}</p><footer><span>${esc((agente(b.agente) || {}).nombre)} · ${interno(b) ? 'tarea del equipo' : 'mensaje'}</span>${chip(b)}</footer></article>`;
  const bandeja = (l, t, s) => l.length ? `<div class="ofi-cola">${l.map(tarjeta).join('')}</div>` : `<section class="card ofi-vacio">${img('proteccion')}<h2>${t}</h2><p>${s}</p></section>`;
  const historial = l => l.length ? `<section class="card ofi-lista"><table><thead><tr><th>Para</th><th>Agente</th><th>Motivo</th><th>Resultado</th></tr></thead><tbody>${l.map(b => `<tr><td><button data-b="${b.id}">${esc(b.para.nombre)}</button><small>${PAIS[b.pais]}</small></td><td>${esc((agente(b.agente) || {}).nombre)}<small>${esc(b.titulo)}</small></td><td>${esc(b.motivo)}${b.nota ? `<small>${esc(b.nota)}</small>` : ''}</td><td>${chip(b)}<small>${esc(cuando(b.actualizado))}</small></td></tr>`).join('')}</tbody></table><p class="ofi-nota">Se muestran los últimos 90 días.</p></section>` : `<section class="card ofi-vacio">${img('reloj')}<h2>Todavía no hay historial</h2><p>Aquí queda cada mensaje enviado, cada tarea hecha y lo que se descartó o venció.</p></section>`;

  function enlazar() {
    const on = (s, f) => host.querySelectorAll(s).forEach(b => b.addEventListener('click', () => f(b)));
    on('[data-v]', b => { vista = b.dataset.v; tope = 60; pintar(); });
    on('[data-area]', b => { area = b.dataset.area; filtro = ''; pintar(); });
    on('[data-para]', b => { para = b.dataset.para; tope = 60; pintar(); });
    on('[data-recargar]', () => { error = ''; cargar(true); pintar(); });
    on('[data-todos]', () => { const l = activos().map(a => a.id), ya = l.filter(id => estadoDatos(id) === 'listo'); if (!ya.length) return aviso('Los datos de la cartera todavía se están cargando.'); trabajar(ya); });
    on('[data-mas]', () => { tope += 60; pintar(); });
    const q = host.querySelector('[data-busca]'); if (q) q.addEventListener('input', () => { filtro = q.value; const x = plano(filtro); let n = 0; host.querySelectorAll('[data-q]').forEach(b => { b.hidden = !!x && !b.dataset.q.includes(x); if (!b.hidden) n++; }); host.querySelector('[data-nada]').hidden = n > 0; });
    on('[data-agente]', b => verAgente(b.dataset.agente));
    on('[data-b]', b => abrir(b.dataset.b));
    on('[data-encender]', b => interruptor(true, b));
    on('[data-apagar]', async b => { if (await U.confirm('Los agentes dejan de buscar casos. Los borradores se conservan y vuelven al encenderla.', { title: 'Apagar la Oficina', ok: 'Apagar' })) interruptor(false, b); });
  }
  async function interruptor(encendida, b) {
    b.disabled = true;
    try { datos = Object.assign({ k: clave() }, await pedir('encender', { encendida })); error = ''; retratos(); Object.keys(ultima).forEach(x => delete ultima[x]); pintar(); aviso(encendida ? 'La Oficina quedó encendida.' : 'La Oficina quedó apagada.'); solos(); }
    catch (e) { aviso(mensaje(e)); b.disabled = false; }
  }

  /* ---- ventanas a pantalla completa ---- */
  function ventana(titulo, cuerpo, alCerrar) {
    const antes = document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.f : '', d = document.createElement('dialog'); d.className = 'ofi-v'; d.setAttribute('aria-label', titulo);
    d.innerHTML = `<header><h1>${esc(titulo)}</h1><button class="btn ghost" data-cerrar>Cerrar</button></header><div class="ofi-vc">${cuerpo}</div>`;
    document.body.appendChild(d); d.showModal();
    d.cerrarYa = () => { d.close(); d.remove(); const x = antes && host && host.querySelector(`[data-f="${CSS.escape(antes)}"]`); if (x) x.focus(); };
    const cerrar = async () => { if (alCerrar && !(await alCerrar())) return; d.cerrarYa(); };
    d.addEventListener('cancel', e => { e.preventDefault(); cerrar(); }); d.querySelector('[data-cerrar]').addEventListener('click', cerrar);
    return d;
  }
  // Los diálogos de la plataforma van en el body; dentro de la ventana quedarían tapados.
  const preguntar = (d, t, ok, campo) => new Promise(r => {
    const x = document.createElement('form'); x.className = 'ofi-conf'; x.setAttribute('role', 'alertdialog'); x.setAttribute('aria-label', t);
    x.innerHTML = `<p>${esc(t)}</p>${campo ? `<input class="o-sel" maxlength="400" aria-label="${esc(campo)}" placeholder="${esc(campo)}">` : ''}<button class="btn primary">${esc(ok)}</button><button class="btn ghost" type="button" data-n>Volver</button>`;
    d.appendChild(x); const f = v => { x.remove(); r(v); };
    x.addEventListener('submit', e => { e.preventDefault(); f(campo ? x.querySelector('input').value.trim() : true); }); x.querySelector('[data-n]').onclick = () => f(null); x.querySelector('input,button').focus();
  });

  function verAgente(id) {
    const a = agente(id); if (!a) return;
    const mios = delPais().filter(b => b.agente === id), p = paso[id], om = p && p.omitidos ? Object.entries(p.omitidos) : [];
    const n = e => mios.filter(b => b.estado === e).length, d = mios.filter(b => b.estado === 'draft').sort(orden);
    const activo = a.estado === 'activo', lista = id === 'alys' ? en('draft') : d, pasos = id === 'trazia' ? delPais().slice().sort((x, y) => y.actualizado.localeCompare(x.actualizado)).slice(0, 12) : [], ruta = a.modulo && Orbit.modules[a.modulo] && Orbit.access && Orbit.access.can && Orbit.access.can(a.modulo, 'view') ? a.modulo : '';
    const v = ventana(a.nombre + ' · ' + a.especialidad, `<div class="ofi-ficha"><aside class="card"><div class="ofi-retrato${activo ? '' : ' off'}">${A().foto(id) ? A().busto(id) : A().figura(id, d.some(b => b.prioridad === 1) ? 'alerta' : 'trabaja')}</div>${datos.puede.decidir ? '<button class="btn ghost" data-retrato>Cambiar retrato</button>' : ''}<h2>${esc(a.nombre)}</h2><p>${esc(a.hace || a.especialidad)}</p>${marca(a)}${a.limite ? `<h3>Lo que no hace</h3><p>${esc(a.limite)}</p>` : ''}
      ${activo && !a.vivo ? `<dl><div><dt>Por decidir</dt><dd>${n('draft')}</dd></div><div><dt>Aprobados</dt><dd>${n('approved')}</dd></div><div><dt>${a.interno ? 'Hechos' : 'Enviados'}</dt><dd>${n('used')}</dd></div><div><dt>Descartados</dt><dd>${n('rejected')}</dd></div></dl>` : ''}<p class="ofi-nota">${esc(trabajo(a)[1])}</p>${ruta ? `<button class="btn ghost" data-ir="${ruta}">Abrir ${esc(((Orbit.MODULE_META || {})[ruta] || {}).title || 'el módulo')}</button>` : ''}</aside>
      <section>${!activo ? `<div class="card ofi-vacio">${img('reloj')}<h2>Todavía no trabaja</h2><p>${esc(a.espera)}.</p></div>` : pasos.length ? `<h2>Últimos movimientos</h2><div class="ofi-cola">${pasos.map(tarjeta).join('')}</div>` : `${p && p.quedan ? `<p class="ofi-aviso">Quedan ${plural(p.quedan, 'caso', 'casos')} para después. Se preparan cuando decidas estos.</p>` : ''}${lista.length ? `<h2>Por decidir</h2><div class="ofi-cola">${lista.slice(0, 60).map(tarjeta).join('')}</div>` : `<div class="card ofi-vacio">${img('proteccion')}<h2>Nada espera una decisión</h2><p>${datos.encendida ? 'Cuando encuentre un caso, el borrador aparecerá aquí.' : 'La Oficina está apagada.'}</p></div>`}`}
      ${om.length ? `<div class="card ofi-om"><h2>Casos que revisó y dejó fuera</h2><ul>${om.sort((x, y) => y[1] - x[1]).map(([t, c]) => `<li><b>${c}</b>${esc(t)}</li>`).join('')}</ul></div>` : ''}</section></div>`);
    const ir = v.querySelector('[data-ir]'); if (ir) ir.onclick = () => { v.cerrarYa(); Orbit.router.go(ir.dataset.ir); };
    const re = v.querySelector('[data-retrato]'); if (re) re.onclick = () => { v.cerrarYa(); cambiarRetrato(id); };
    v.querySelectorAll('[data-b]').forEach(b => b.addEventListener('click', () => { v.cerrarYa(); abrir(b.dataset.b); }));
  }

  // La foto se recorta y se achica para la tarjeta; la cara y los colores no se tocan.
  function cambiarRetrato(id) {
    const a = agente(id), hay = A().foto(id); let bmp = null, ocupado = false;
    const d = ventana('Retrato de ' + a.nombre, `<div class="ofi-cr"><canvas width="360" height="420" role="img" aria-label="Así se verá el retrato"></canvas><form><div><h2>Pon la foto de una persona del equipo</h2><p>Se usa tal como es: solo se recorta al tamaño de la tarjeta. La ven las personas de tu empresa que entran a la Oficina.</p></div>
      <label>Foto<input class="o-sel" type="file" accept="image/jpeg,image/png,image/webp" required></label><div data-ajuste hidden><label>Acercar<input type="range" data-z min="1" max="3" step=".01" value="1"></label><label>Mover de lado<input type="range" data-x min="0" max="1" step=".01" value=".5"></label><label>Mover hacia arriba o abajo<input type="range" data-y min="0" max="1" step=".01" value=".2"></label></div>
      <label>Nombre de la persona<input class="o-sel" data-n maxlength="120" required autocomplete="off"></label><label class="si"><input type="checkbox" required><span>Esta persona aceptó que su foto represente a este agente. Si cambia de opinión, la quito aquí mismo.</span></label><p class="ofi-msj" role="alert"></p></form></div>
      <footer><button class="btn primary" data-guardar>Guardar retrato</button>${hay ? '<button class="btn ghost" data-quitar>Quitar la foto actual</button>' : ''}</footer>`, async () => !ocupado);
    const q = s => d.querySelector(s), lienzo = q('canvas'), x = lienzo.getContext('2d'), msj = q('.ofi-msj'), archivo = q('input[type=file]');
    const dibujar = () => { if (!bmp) return; const e = Math.max(360 / bmp.width, 420 / bmp.height) * q('[data-z]').value, w = bmp.width * e, h = bmp.height * e; x.fillStyle = '#fff'; x.fillRect(0, 0, 360, 420); x.imageSmoothingQuality = 'high'; x.drawImage(bmp, (360 - w) * q('[data-x]').value, (420 - h) * q('[data-y]').value, w, h); };
    archivo.addEventListener('change', async () => { msj.textContent = ''; bmp = null; x.clearRect(0, 0, 360, 420); try { if (archivo.files[0]) bmp = await createImageBitmap(archivo.files[0], { imageOrientation: 'from-image' }); } catch (_) { msj.textContent = 'No se pudo abrir esa foto. Usa una imagen JPG, PNG o WebP.'; } q('[data-ajuste]').hidden = !bmp; dibujar(); });
    d.querySelectorAll('input[type=range]').forEach(r => r.addEventListener('input', dibujar));
    const hacer = async (extra, listo) => { if (ocupado) return; ocupado = true; msj.textContent = ''; d.querySelectorAll('footer .btn').forEach(b => { b.disabled = true; }); try { const r = await pedir('retrato', Object.assign({ agente: id }, extra)); datos.retratos = r.retratos; retratos(); d.cerrarYa(); pintar(); aviso(listo); } catch (e) { msj.textContent = mensaje(e); } finally { ocupado = false; d.querySelectorAll('footer .btn').forEach(b => { b.disabled = false; }); } };
    const guardar = () => { if (!q('form').reportValidity()) return; if (!bmp) { msj.textContent = 'Elige una foto que se pueda abrir.'; return; } hacer({ imagen: lienzo.toDataURL('image/jpeg', .88), persona: q('[data-n]').value.trim(), acepta: true }, 'El retrato quedó guardado.'); };
    q('[data-guardar]').onclick = guardar; q('form').addEventListener('submit', e => { e.preventDefault(); guardar(); });
    const qu = q('[data-quitar]'); if (qu) qu.onclick = async () => { if (await preguntar(d, 'La foto se borra y vuelve la figura de la Oficina.', 'Quitar la foto')) hacer({ quitar: true }, 'La foto se quitó.'); };
  }

  // Devuelve el número listo para WhatsApp: solo agrega el código del país cuando falta.
  function telefono(b) {
    const c = b.para.type === 'prospecto' ? ['negocios', 'leads'] : ['clientes', 'cliente360'], lee = () => Orbit.store.get(c[0], b.para.id); let r = null;
    try { r = Orbit.access && Orbit.access.withScope ? Orbit.access.withScope(c[1], lee) : lee(); } catch (_) { r = null; }
    const t = String((r && (r.whatsapp || r.telefono)) || '').split(/[\/,;]/)[0].replace(/\D/g, '');
    return b.pais === 'GT' ? (t.length === 8 ? '502' + t : /^502\d{8}$/.test(t) ? t : '') : (t.length === 10 ? '57' + t : /^57\d{10}$/.test(t) ? t : '');
  }
  function abrir(id) {
    const b = hallar(id); if (!b) return;
    const a = agente(b.agente) || {}, decide = b.estado === 'draft' && datos.puede.decidir, listo = b.estado === 'approved', original = conNombre(b.texto, b), eq = interno(b), tel = listo && !eq ? telefono(b) : '';
    const cola = b.estado === 'draft' ? en('draft') : [], i = cola.findIndex(x => x.id === id), sig = cola[i + 1] || (i > 0 ? cola[0] : null);
    let ocupado = false;
    const pie = decide ? `<button class="btn primary" data-a="aprobar">${eq ? 'Pasar al equipo' : 'Aprobar'}</button>${datos.ia.activa ? '<button class="btn ghost" data-a="ia">Mejorar redacción con IA</button>' : ''}<button class="btn ghost" data-a="descartar">Descartar</button>${sig ? '<button class="btn ghost fin" data-a="sig">Siguiente</button>' : ''}`
      : listo ? `${tel ? `<a class="btn primary" target="_blank" rel="noopener" href="https://wa.me/${tel}?text=${encodeURIComponent(original)}">Abrir en WhatsApp</a>` : ''}<button class="btn ${tel ? 'ghost' : 'primary'}" data-a="copiar">${eq ? 'Copiar tarea' : 'Copiar mensaje'}</button><button class="btn ghost" data-a="enviado">${eq ? 'Ya se hizo' : 'Ya lo envié'}</button>` : '';
    const d = ventana(b.para.nombre, `<div class="ofi-det"><aside>${eq ? `<div class="ofi-hoja"><header>${busto(b.agente)}<div><b>${esc(b.titulo)}</b><small>Tarea preparada por ${esc(a.nombre)}</small></div></header><p data-vista>${esc(original)}</p></div>` : `<div class="ofi-tel" role="img" aria-label="Así se ve el mensaje en el teléfono"><div><header>${img('persona')}<b>${esc(b.para.nombre)}</b></header><p data-vista>${esc(original)}</p></div></div>`}</aside>
      <div class="ofi-form"><div class="ofi-linea">${chip(b)}<span>${esc(a.nombre)} · ${esc(b.titulo)} · ${PAIS[b.pais]}</span></div><div class="ofi-porque">${busto(b.agente)}<div><h2>Por qué ahora</h2><p>${esc(b.motivo)}</p></div></div>
      ${decide ? `<label>${eq ? 'Tarea' : 'Mensaje'}<textarea class="o-sel" maxlength="1900" rows="8">${esc(original)}</textarea></label>` : ''}
      ${b.revisar.length && (decide || listo) ? `<div class="ofi-rev"><h2>${decide ? 'Antes de aprobar' : eq ? 'Antes de terminar' : 'Antes de enviar'}</h2><ul>${b.revisar.map(x => `<li>${esc(x)}</li>`).join('')}</ul></div>` : ''}
      ${listo && !eq && !tel ? '<p class="ofi-aviso">No hay un número de WhatsApp válido en la ficha. Copia el mensaje y envíalo por otro medio.</p>' : ''}${b.estado === 'draft' && !decide ? '<p class="ofi-aviso">Dirección decide qué se hace con este borrador.</p>' : ''}${b.nota ? `<p class="ofi-aviso">${esc(b.nota)}</p>` : ''}
      <p class="ofi-nota">${b.estado === 'used' ? (eq ? 'Hecho' : 'Marcado como enviado') : b.estado === 'rejected' ? 'Descartado' : b.estado === 'approved' ? 'Aprobado' : b.estado === 'expired' ? 'Venció sin usarse' : 'Preparado'}${b.estado === 'expired' ? '' : ' ' + esc(cuando(b.actualizado))}${b.editado ? ' · con cambios de Dirección' : ''}</p><p class="ofi-msj" role="alert"></p><div class="ofi-ras"><button class="btn ghost" data-a="rastro">Ver el recorrido</button></div></div></div>${pie ? `<footer>${pie}</footer>` : ''}`,
      async () => !ocupado && (!cambio() || await preguntar(d, 'El texto tiene cambios sin aprobar. ¿Cerrar sin guardarlos?', 'Cerrar sin guardar')));
    const caja = d.querySelector('textarea'), msj = d.querySelector('.ofi-msj'), cambio = () => !!caja && caja.value !== original;
    if (caja) caja.addEventListener('input', () => { d.querySelector('[data-vista]').textContent = caja.value; });
    const hacer = async f => { if (ocupado) return; ocupado = true; msj.textContent = ''; d.querySelectorAll('footer .btn').forEach(x => { x.disabled = true; }); try { await f(); } catch (e) { msj.textContent = mensaje(e); if (/bandeja|ya no está|Otra persona/.test(msj.textContent)) cargar(true); } finally { ocupado = false; d.querySelectorAll('footer .btn').forEach(x => { x.disabled = false; }); } };
    const guardar = r => { const n = datos.borradores.findIndex(x => x.id === r.id); if (n >= 0) datos.borradores[n] = r; pintar(); };
    const PASO = { prepared: 'Preparado', approved: 'Aprobado', rejected: 'Descartado', used: eq ? 'Marcado como hecho' : 'Marcado como enviado', retired: 'Retirado porque el caso cambió', expired: 'Venció' };
    const HACE = {
      aprobar: () => hacer(async () => { if (!caja.value.trim()) throw new Error('El texto está vacío.'); if (/monto por confirmar/.test(caja.value)) throw new Error('Completa el monto por confirmar antes de aprobar.'); guardar((await pedir('decidir', { id, decision: 'approve', version: b.version, texto: sinNombre(caja.value.trim(), b) })).borrador); d.cerrarYa(); aviso(eq ? 'Aprobado. La tarea quedó para el equipo.' : 'Aprobado. Está listo para enviar.'); abrir(id); }),
      descartar: async () => { const nota = await preguntar(d, '¿Descartar este borrador? El agente no lo vuelve a proponer con los mismos datos.', 'Descartar', 'Motivo (opcional)'); if (nota == null) return; hacer(async () => { guardar((await pedir('decidir', { id, decision: 'reject', version: b.version, nota })).borrador); d.cerrarYa(); aviso('Borrador descartado.'); if (sig) abrir(sig.id); }); },
      ia: () => hacer(async () => { const r = await pedir('redactar', { id }); caja.value = conNombre(r.texto, b); caja.dispatchEvent(new Event('input')); caja.focus(); aviso('Revisa la propuesta: todavía no está aprobada.'); }),
      sig: async () => { if (cambio() && !(await preguntar(d, 'El texto tiene cambios sin aprobar. ¿Seguir sin guardarlos?', 'Seguir'))) return; d.cerrarYa(); abrir(sig.id); },
      copiar: async () => { try { await navigator.clipboard.writeText(original); aviso(eq ? 'Tarea copiada.' : 'Mensaje copiado.'); msj.textContent = ''; } catch (_) { msj.textContent = 'El navegador no permitió copiar. Selecciona el texto y cópialo.'; } },
      enviado: () => hacer(async () => { guardar((await pedir('enviado', { id, version: b.version })).borrador); d.cerrarYa(); aviso(eq ? 'Quedó registrada como hecha.' : 'Quedó registrado como enviado.'); }),
      rastro: () => hacer(async () => { const l = (await pedir('rastro', { id })).rastro; d.querySelector('.ofi-ras').innerHTML = `<h2>Recorrido</h2><ol>${l.map(e => `<li><b>${PASO[e.accion] || 'Cambio'}</b> ${esc(cuando(e.en))}<small>${e.accion === 'prepared' ? esc(a.nombre) : ''}${e.accion === 'prepared' && e.quien ? ', con la sesión de ' : ''}${esc(e.quien)}${e.nota ? '. ' + esc(e.nota) : ''}</small></li>`).join('')}</ol>`; })
    };
    d.querySelectorAll('[data-a]').forEach(x => x.addEventListener('click', () => HACE[x.dataset.a]()));
  }

  return { render };
})();
