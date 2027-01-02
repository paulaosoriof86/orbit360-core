/* ============================================================
   Gravicentra Insurance · Oficina
   Agentes que buscan casos en la cartera real y dejan borradores listos.
   La pantalla propone qué mirar; el servidor lo vuelve a comprobar, guarda
   el borrador y registra cada decisión. Nada se envía desde aquí.
   ============================================================ */
window.Orbit = window.Orbit || {};
Orbit.modules = Orbit.modules || {};
Orbit.modules.oficina = (function () {
  const U = Orbit.ui, esc = v => U.esc(v == null ? '' : String(v));
  const FN = 'orbit360ProductOperationalCommand', MAX = 60, CADA = 30 * 6e4, IMG = 'assets/premium/v1/';
  const PAIS = { GT: 'Guatemala', CO: 'Colombia' };
  const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
  const ICONO = { renata: 'renovar', carmina: 'pagos', ampara: 'siniestros', nexia: 'diana', fidela: 'apreton', direccion: 'patrimonio', administracion: 'bandeja', marketing: 'megafono', comercial: 'diana', cotizacion: 'calculadora', operacion: 'polizas', cartera: 'monedas', conocimiento: 'carpeta', tecnologia: 'candado', experiencia: 'personas' };
  const EST = { draft: ['Por decidir', 'a'], approved: ['Listo para enviar', 'b'], used: ['Enviado', 'i'], rejected: ['Descartado', 'g'], expired: ['Venció', 'g'] };
  let host, datos = null, error = '', cargando = null, turno = 0, vista = 'agentes', todos = false, corrida = null;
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
    const t = ++turno, p = pedir('ver').then(r => { if (t === turno && clave() === k) { datos = Object.assign({ k }, r); error = ''; } }, e => { if (t === turno) error = mensaje(e); }).finally(() => { if (cargando && cargando.t === t) cargando = null; if (t === turno) { pintar(); solos(); } });
    cargando = { k, p, t }; return p;
  }

  /* ---- buscar casos: las mismas reglas de cada módulo, solo lectura ---- */
  const dia = v => (/^\d{4}-\d{2}-\d{2}/.exec(String(v || '')) || [''])[0];
  const faltan = f => f ? U.daysFromNow(f) : null;
  const plano = v => String(v == null ? '' : v).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const reciente = l => l.map(dia).filter(Boolean).sort().pop();
  const filas = c => (Orbit.store.all(c) || []).filter(r => r && r.id);
  const LEE = { renata: ['polizas', 'clientes'], fidela: ['polizas', 'clientes'], carmina: ['carteraPrimas', 'polizas', 'clientes'], ampara: ['reclamos'], nexia: ['negocios'] };
  const BUSCA = {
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
    return LEE[id].every(c => st.serverConfirmedCollections.includes(c)) ? 'listo' : 'esperando';
  }
  function buscar(id) {
    const a = agente(id), f = BUSCA[id];
    return Orbit.access && Orbit.access.withScope ? Orbit.access.withScope(a.modulo, f) : f();
  }
  const agente = id => datos && datos.agentes.find(a => a.id === id);
  const activos = () => (datos ? datos.agentes : []).filter(a => a.estado === 'activo' && a.disponible);

  // Cada agente trabaja por su cuenta: busca, el servidor comprueba y el borrador queda en la bandeja.
  async function trabajar(ids) {
    if (corrida || !datos || !datos.encendida) return;
    const k = clave(); corrida = { k }; let nuevos = 0, hubo = false;
    for (const id of ids) {
      if (clave() !== k || !datos) break;
      if (estadoDatos(id) !== 'listo') continue;
      paso[id] = { fase: 'buscando' }; pintar();
      try {
        const casos = buscar(id); paso[id] = { fase: 'comprobando', casos: casos.length }; pintar();
        const r = (await pedir('preparar', { agente: id, casos: casos.slice(0, MAX) })).resultado;
        if (clave() !== k) break;
        nuevos += r.created; hubo = hubo || r.created || r.retired;
        paso[id] = { fase: 'listo', casos: casos.length, nuevos: r.created, retirados: r.retired, omitidos: r.omitidos || {}, quedan: Math.max(0, casos.length - MAX) + (r.left || 0), hora: Date.now() }; ultima[id] = Date.now();
      } catch (e) { paso[id] = { fase: 'error', texto: mensaje(e) }; ultima[id] = Date.now(); }
      pintar();
    }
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
  const chip = e => `<span class="ofi-est ${(EST[e] || ['', 'g'])[1]}">${(EST[e] || [e])[0]}</span>`;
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
    else cuerpo = (error ? `<p class="ofi-error" role="alert">${esc(error)}</p>` : '') + (!datos.encendida ? apagada() : '') + (vista === 'decidir' ? bandeja(d, 'Nada espera tu decisión', 'Cuando un agente encuentre un caso, su borrador aparecerá aquí.') : vista === 'listos' ? bandeja(l, 'No hay mensajes listos', 'Los borradores aprobados esperan aquí hasta que alguien los envíe.') : vista === 'historial' ? historial(hist) : equipo(d));
    const resumen = !datos ? 'Agentes que trabajan cada proceso' : !datos.encendida ? 'Apagada: los agentes no están trabajando' : (d.length ? plural(d.length, 'borrador espera', 'borradores esperan') + (datos.puede.decidir ? ' tu decisión' : ' la decisión de Dirección') : 'Nada espera una decisión') + (l.length ? ' · ' + plural(l.length, 'listo para enviar', 'listos para enviar') : '');
    host.innerHTML = `<div class="page ofi"><header class="ofi-cab"><div><h1>Oficina</h1><p aria-live="polite">${resumen}</p></div>
      ${datos && datos.encendida ? `<div class="ofi-acc">${datos.puede.encender ? '<button class="btn ghost" data-apagar data-f="apagar">Apagar</button>' : ''}<button class="btn primary" data-todos data-f="todos"${corrida ? ' disabled' : ''}>${corrida ? 'Trabajando…' : 'Buscar casos ahora'}</button></div>` : ''}
      <nav role="tablist" aria-label="Vistas de la Oficina">${tab('agentes', 'Agentes')}${tab('decidir', 'Por decidir', d.length)}${tab('listos', 'Listos para enviar', l.length)}${tab('historial', 'Historial')}</nav></header>${cuerpo}</div>`;
    enlazar(); if (foco) { const x = host.querySelector(`[data-f="${CSS.escape(foco)}"]`); if (x) x.focus({ preventScroll: true }); }
  }
  function apagada() {
    return `<section class="card ofi-off">${img('robot')}<div><h2>La Oficina está apagada</h2><p>Al encenderla, los agentes buscan casos en la cartera cada vez que alguien abre esta pantalla y dejan el borrador para aprobar. Ningún mensaje sale solo y no se usa IA con costo.</p>${datos.puede.encender ? '<button class="btn primary" data-encender>Encender la Oficina</button>' : '<p><b>Solo Dirección puede encenderla.</b></p>'}</div></section>`;
  }
  function trabajo(a) {
    const p = paso[a.id]; if (!datos.encendida) return ['off', 'Apagado'];
    if (estadoDatos(a.id) !== 'listo' && !(p && p.fase === 'listo')) return ['anda', 'Esperando los datos de la cartera'];
    if (!p) return ['ok', 'Listo para trabajar'];
    if (p.fase === 'buscando') return ['anda', 'Buscando casos…'];
    if (p.fase === 'comprobando') return ['anda', 'Comprobando ' + plural(p.casos, 'caso', 'casos') + '…'];
    if (p.fase === 'error') return ['mal', p.texto];
    return ['ok', (p.casos ? 'Revisó ' + plural(p.casos, 'caso', 'casos') : 'Sin casos por ahora') + (p.nuevos ? ' y preparó ' + p.nuevos : '') + ' · ' + cuando(p.hora)];
  }
  function equipo(d) {
    const act = datos.agentes.filter(a => a.estado === 'activo'), prev = datos.agentes.filter(a => a.estado !== 'activo');
    const mesa = a => {
      const mios = d.filter(b => b.agente === a.id), t = trabajo(a), prox = mios[0];
      return `<article class="card ofi-ag ${a.disponible ? t[0] : 'off'}"><button class="ofi-abre" data-agente="${a.id}" data-f="a-${a.id}" aria-label="Abrir a ${esc(a.nombre)}, ${esc(a.especialidad)}"></button>
        <header><span class="ofi-3d">${img(ICONO[a.id])}</span><div><h2>${esc(a.nombre)}</h2><small>${esc(a.especialidad)}</small></div><strong class="${mios.length ? '' : 'cero'}">${mios.length}<em>por decidir</em></strong></header>
        ${prox ? `<blockquote><b>${esc(prox.para.nombre)}</b>${esc(prox.motivo)}</blockquote>` : `<p>${esc(a.hace)}</p>`}
        <footer><i aria-hidden="true"></i><span>${a.disponible ? esc(t[1]) : 'Tu rol no tiene acceso a estos datos'}</span></footer></article>`;
    };
    return `<div class="ofi-mesas">${act.map(mesa).join('')}${camino()}</div>
      <section class="card ofi-prev"><header><div><h2>El resto del equipo</h2><p>${prev.length} especialidades diseñadas que todavía no trabajan.</p></div><button class="btn ghost" data-mas data-f="mas" aria-expanded="${todos}">${todos ? 'Ocultar' : 'Ver las ' + prev.length}</button></header>
      ${todos ? `<div class="ofi-areas">${datos.areas.map(ar => { const x = prev.filter(a => a.area === ar.id); return x.length ? `<div><h3>${img(ICONO[ar.id])}${esc(ar.nombre)}</h3><ul>${x.map(a => `<li><b>${esc(a.nombre)}</b>${esc(a.especialidad)}</li>`).join('')}</ul></div>` : ''; }).join('')}</div>` : ''}</section>`;
  }
  const camino = () => `<article class="ofi-camino"><h2>Cómo trabajan</h2><ol><li><b>Buscan</b> casos en la cartera</li><li><b>Comprueban</b> cada dato guardado</li><li><b>Preparan</b> el mensaje</li><li class="tu"><b>Dirección decide</b> si sirve</li><li class="tu"><b>Una persona lo envía</b></li></ol></article>`;
  const tarjeta = b => `<article class="card ofi-b p${b.prioridad}"><button class="ofi-abre" data-b="${b.id}" data-f="b-${b.id}" aria-label="Abrir el borrador para ${esc(b.para.nombre)}"></button><header>${img(ICONO[b.agente])}<div><h2>${esc(b.para.nombre)}</h2><small>${esc(b.titulo)} · ${PAIS[b.pais]}</small></div></header><p class="ofi-mot">${esc(b.motivo)}</p><p class="ofi-tx">${esc(conNombre(b.texto, b))}</p><footer><span>${esc((agente(b.agente) || {}).nombre)}</span>${chip(b.estado)}</footer></article>`;
  const bandeja = (l, t, s) => l.length ? `<div class="ofi-cola">${l.map(tarjeta).join('')}</div>` : `<section class="card ofi-vacio">${img('proteccion')}<h2>${t}</h2><p>${s}</p></section>`;
  const historial = l => l.length ? `<section class="card ofi-lista"><table><thead><tr><th>Cliente</th><th>Agente</th><th>Motivo</th><th>Resultado</th></tr></thead><tbody>${l.map(b => `<tr><td><button data-b="${b.id}">${esc(b.para.nombre)}</button><small>${PAIS[b.pais]}</small></td><td>${esc((agente(b.agente) || {}).nombre)}<small>${esc(b.titulo)}</small></td><td>${esc(b.motivo)}${b.nota ? `<small>${esc(b.nota)}</small>` : ''}</td><td>${chip(b.estado)}<small>${esc(cuando(b.actualizado))}</small></td></tr>`).join('')}</tbody></table><p class="ofi-nota">Se muestran los últimos 90 días.</p></section>` : `<section class="card ofi-vacio">${img('reloj')}<h2>Todavía no hay historial</h2><p>Aquí queda cada mensaje enviado, descartado o vencido.</p></section>`;

  function enlazar() {
    const on = (s, f) => host.querySelectorAll(s).forEach(b => b.addEventListener('click', () => f(b)));
    on('[data-v]', b => { vista = b.dataset.v; pintar(); });
    on('[data-recargar]', () => { error = ''; cargar(true); pintar(); });
    on('[data-todos]', () => { const l = activos().map(a => a.id), ya = l.filter(id => estadoDatos(id) === 'listo'); if (!ya.length) return aviso('Los datos de la cartera todavía se están cargando.'); trabajar(ya); });
    on('[data-mas]', () => { todos = !todos; pintar(); });
    on('[data-agente]', b => verAgente(b.dataset.agente));
    on('[data-b]', b => abrir(b.dataset.b));
    on('[data-encender]', b => interruptor(true, b));
    on('[data-apagar]', async b => { if (await U.confirm('Los agentes dejan de buscar casos. Los borradores se conservan y vuelven al encenderla.', { title: 'Apagar la Oficina', ok: 'Apagar' })) interruptor(false, b); });
  }
  async function interruptor(encendida, b) {
    b.disabled = true;
    try { datos = Object.assign({ k: clave() }, await pedir('encender', { encendida })); error = ''; Object.keys(ultima).forEach(x => delete ultima[x]); pintar(); aviso(encendida ? 'La Oficina quedó encendida.' : 'La Oficina quedó apagada.'); solos(); }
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
    const v = ventana(a.nombre + ' · ' + a.especialidad, `<div class="ofi-ficha"><aside class="card"><span class="ofi-3d g">${img(ICONO[id])}</span><h2>${esc(a.nombre)}</h2><p>${esc(a.hace)}</p><h3>Lo que no hace</h3><p>${esc(a.limite)}</p>
      <dl><div><dt>Por decidir</dt><dd>${n('draft')}</dd></div><div><dt>Listos</dt><dd>${n('approved')}</dd></div><div><dt>Enviados</dt><dd>${n('used')}</dd></div><div><dt>Descartados</dt><dd>${n('rejected')}</dd></div></dl><p class="ofi-nota">${esc(a.disponible ? trabajo(a)[1] : 'Tu rol no tiene acceso a estos datos')}</p></aside>
      <section>${p && p.quedan ? `<p class="ofi-aviso">Quedan ${plural(p.quedan, 'caso', 'casos')} para después. Se preparan cuando decidas estos.</p>` : ''}${d.length ? `<h2>Por decidir</h2><div class="ofi-cola">${d.map(tarjeta).join('')}</div>` : `<div class="card ofi-vacio">${img('proteccion')}<h2>Nada espera una decisión</h2><p>${datos.encendida ? 'Cuando encuentre un caso, el borrador aparecerá aquí.' : 'La Oficina está apagada.'}</p></div>`}
      ${om.length ? `<div class="card ofi-om"><h2>Casos que revisó y dejó fuera</h2><ul>${om.sort((x, y) => y[1] - x[1]).map(([t, c]) => `<li><b>${c}</b>${esc(t)}</li>`).join('')}</ul></div>` : ''}</section></div>`);
    v.querySelectorAll('[data-b]').forEach(b => b.addEventListener('click', () => { v.cerrarYa(); abrir(b.dataset.b); }));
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
    const a = agente(b.agente) || {}, decide = b.estado === 'draft' && datos.puede.decidir, listo = b.estado === 'approved', original = conNombre(b.texto, b), tel = listo ? telefono(b) : '';
    const cola = b.estado === 'draft' ? en('draft') : [], i = cola.findIndex(x => x.id === id), sig = cola[i + 1] || (i > 0 ? cola[0] : null);
    let ocupado = false;
    const pie = decide ? `<button class="btn primary" data-a="aprobar">Aprobar</button>${datos.ia.activa ? '<button class="btn ghost" data-a="ia">Mejorar redacción con IA</button>' : ''}<button class="btn ghost" data-a="descartar">Descartar</button>${sig ? '<button class="btn ghost fin" data-a="sig">Siguiente</button>' : ''}`
      : listo ? `${tel ? `<a class="btn primary" target="_blank" rel="noopener" href="https://wa.me/${tel}?text=${encodeURIComponent(original)}">Abrir en WhatsApp</a>` : ''}<button class="btn ${tel ? 'ghost' : 'primary'}" data-a="copiar">Copiar mensaje</button><button class="btn ghost" data-a="enviado">Ya lo envié</button>` : '';
    const d = ventana(b.para.nombre, `<div class="ofi-det"><aside><div class="ofi-tel" role="img" aria-label="Así se ve el mensaje en el teléfono"><div><header>${img('persona')}<b>${esc(b.para.nombre)}</b></header><p data-vista>${esc(original)}</p></div></div></aside>
      <div class="ofi-form"><div class="ofi-linea">${chip(b.estado)}<span>${esc(a.nombre)} · ${esc(b.titulo)} · ${PAIS[b.pais]}</span></div><div class="ofi-porque">${img(ICONO[b.agente])}<div><h2>Por qué ahora</h2><p>${esc(b.motivo)}</p></div></div>
      ${decide ? `<label>Mensaje<textarea class="o-sel" maxlength="1900" rows="8">${esc(original)}</textarea></label>` : ''}
      ${b.revisar.length && (decide || listo) ? `<div class="ofi-rev"><h2>${decide ? 'Antes de aprobar' : 'Antes de enviar'}</h2><ul>${b.revisar.map(x => `<li>${esc(x)}</li>`).join('')}</ul></div>` : ''}
      ${listo && !tel ? '<p class="ofi-aviso">No hay un número de WhatsApp válido en la ficha. Copia el mensaje y envíalo por otro medio.</p>' : ''}${b.estado === 'draft' && !decide ? '<p class="ofi-aviso">Dirección decide si este mensaje se puede enviar.</p>' : ''}${b.nota ? `<p class="ofi-aviso">${esc(b.nota)}</p>` : ''}
      <p class="ofi-nota">${b.estado === 'used' ? 'Marcado como enviado' : b.estado === 'rejected' ? 'Descartado' : b.estado === 'approved' ? 'Aprobado' : b.estado === 'expired' ? 'Venció sin enviarse' : 'Preparado'}${b.estado === 'expired' ? '' : ' ' + esc(cuando(b.actualizado))}${b.editado ? ' · con cambios de Dirección' : ''}</p><p class="ofi-msj" role="alert"></p></div></div>${pie ? `<footer>${pie}</footer>` : ''}`,
      async () => !ocupado && (!cambio() || await preguntar(d, 'El mensaje tiene cambios sin aprobar. ¿Cerrar sin guardarlos?', 'Cerrar sin guardar')));
    const caja = d.querySelector('textarea'), msj = d.querySelector('.ofi-msj'), cambio = () => !!caja && caja.value !== original;
    if (caja) caja.addEventListener('input', () => { d.querySelector('[data-vista]').textContent = caja.value; });
    const hacer = async f => { if (ocupado) return; ocupado = true; msj.textContent = ''; d.querySelectorAll('footer .btn').forEach(x => { x.disabled = true; }); try { await f(); } catch (e) { msj.textContent = mensaje(e); if (/bandeja|ya no está|Otra persona/.test(msj.textContent)) cargar(true); } finally { ocupado = false; d.querySelectorAll('footer .btn').forEach(x => { x.disabled = false; }); } };
    const guardar = r => { const n = datos.borradores.findIndex(x => x.id === r.id); if (n >= 0) datos.borradores[n] = r; pintar(); };
    const A = {
      aprobar: () => hacer(async () => { if (!caja.value.trim()) throw new Error('El mensaje está vacío.'); if (/monto por confirmar/.test(caja.value)) throw new Error('Completa el monto por confirmar antes de aprobar.'); guardar((await pedir('decidir', { id, decision: 'approve', version: b.version, texto: sinNombre(caja.value.trim(), b) })).borrador); d.cerrarYa(); aviso('Aprobado. Está listo para enviar.'); abrir(id); }),
      descartar: async () => { const nota = await preguntar(d, '¿Descartar este borrador? El agente no lo vuelve a proponer con los mismos datos.', 'Descartar', 'Motivo (opcional)'); if (nota == null) return; hacer(async () => { guardar((await pedir('decidir', { id, decision: 'reject', version: b.version, nota })).borrador); d.cerrarYa(); aviso('Borrador descartado.'); if (sig) abrir(sig.id); }); },
      ia: () => hacer(async () => { const r = await pedir('redactar', { id }); caja.value = conNombre(r.texto, b); caja.dispatchEvent(new Event('input')); caja.focus(); aviso('Revisa la propuesta: todavía no está aprobada.'); }),
      sig: async () => { if (cambio() && !(await preguntar(d, 'El mensaje tiene cambios sin aprobar. ¿Seguir sin guardarlos?', 'Seguir'))) return; d.cerrarYa(); abrir(sig.id); },
      copiar: async () => { try { await navigator.clipboard.writeText(original); aviso('Mensaje copiado.'); msj.textContent = ''; } catch (_) { msj.textContent = 'El navegador no permitió copiar. Selecciona el texto del mensaje y cópialo.'; } },
      enviado: () => hacer(async () => { guardar((await pedir('enviado', { id, version: b.version })).borrador); d.cerrarYa(); aviso('Quedó registrado como enviado.'); })
    };
    d.querySelectorAll('[data-a]').forEach(x => x.addEventListener('click', () => A[x.dataset.a]()));
  }

  return { render };
})();
