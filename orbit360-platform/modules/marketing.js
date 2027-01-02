/* ============================================================
   Gravicentra Insurance · Marketing
   Calendario real: importar, aprobar y seguir cada pieza.
   Todo se lee y se guarda en el servidor (orbit360ProductOperationalCommand);
   la pantalla nunca da por hecho un guardado, un permiso ni un envío.
   ============================================================ */
window.Orbit = window.Orbit || {};
Orbit.modules = Orbit.modules || {};
Orbit.modules.marketing = (function () {
  const U = Orbit.ui, esc = v => U.esc(v == null ? '' : String(v));
  const FN = 'orbit360ProductOperationalCommand', LOTE = 200;
  const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
  const DIAS = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'];
  const PAIS = { GT: 'Guatemala', CO: 'Colombia' };
  const CANALES = ['Facebook', 'Instagram Feed', 'Instagram Stories', 'Instagram Reels', 'LinkedIn', 'WhatsApp', 'Email', 'TikTok', 'YouTube'];
  const CORTO = { 'Facebook': 'FB', 'Instagram Feed': 'IG', 'Instagram Stories': 'Historia', 'Instagram Reels': 'Reel', 'LinkedIn': 'LI', 'WhatsApp': 'WA', 'Email': 'Correo', 'TikTok': 'TT', 'YouTube': 'YT' };
  const EST = { borrador: ['Borrador', 'g'], por_aprobar: ['Por aprobar', 'a'], aprobada: ['Aprobada', 'b'], enviando: ['Enviando', 'i'], programada: ['Programada', 'i'], por_verificar: ['Por comprobar', 'a'], publicada: ['Publicada', 'b'], reserva: ['Reserva', 'g'], diferida: ['Diferida', 'g'], vencida: ['Fecha pasada', 'r'], rechazada: ['Con cambios', 'r'] };
  const FUERA = ['enviando', 'programada', 'por_verificar', 'publicada'];
  let host, datos = null, error = '', cargando = null, vista = 'mes', filtro = '', mes = '', turno = 0;

  const rol = () => { try { return String(Orbit.session && Orbit.session.rol ? Orbit.session.rol() : ''); } catch (_) { return ''; } };
  const tenant = () => String((window.__ORBIT360_PRODUCT_PUBLIC_CONFIG__ || {}).tenantHint || (window.OrbitBackend && OrbitBackend.tenantId) || '').trim();
  const clave = () => [tenant(), rol(), (Orbit.auth && Orbit.auth.productUser && Orbit.auth.productUser.uid) || ''].join('|');
  async function pedir(accion, extra) {
    const p = Orbit.productRuntimeBrowserProvidersP0;
    if (!p || typeof p.callFunction !== 'function') throw new Error('El calendario todavía no está conectado en esta versión.');
    const r = await p.callFunction(FN, { marketingCalendar: Object.assign({ tenantId: tenant(), activeRole: rol(), accion }, extra || {}) }, 'us-central1');
    if (!r || r.ok !== true || r.tenantId !== tenant()) throw new Error('El servidor no confirmó la operación.');
    return r;
  }
  const mensaje = e => { const m = String((e && e.message) || ''); return /^(internal|INTERNAL|unavailable|deadline-exceeded|not-found|Failed to fetch)?$/.test(m) ? 'No hubo respuesta del servidor. Revisa tu conexión e inténtalo de nuevo.' : m; };
  const aviso = t => { if (U.toast) U.toast(t); };

  const hoy = () => new Date(Date.now() - 6 * 36e5).toISOString().slice(0, 10);
  const correr = n => { const [y, m] = mes.split('-').map(Number), d = new Date(Date.UTC(y, m - 1 + n, 1)); return d.toISOString().slice(0, 7); };
  const nombreMes = m => MESES[+m.slice(5) - 1] + ' ' + m.slice(0, 4);
  const diaSem = f => (new Date(f + 'T00:00:00Z').getUTCDay() + 6) % 7;
  const fechaLarga = p => p.fecha ? DIAS[diaSem(p.fecha)] + ' ' + (+p.fecha.slice(8)) + ' de ' + MESES[+p.fecha.slice(5, 7) - 1] + (p.hora ? ', ' + p.hora : '') : 'Sin fecha';
  const pais = () => PAIS[Orbit.pais] ? Orbit.pais : '';
  const visibles = () => (datos ? datos.piezas : []).filter(p => !pais() || p.pais === pais()).sort((a, b) => ((a.fecha || '9') + a.hora).localeCompare((b.fecha || '9') + b.hora) || a.codigo.localeCompare(b.codigo));
  const chip = e => `<span class="mkc-est ${(EST[e] || ['', 'g'])[1]}">${(EST[e] || [e])[0]}</span>`;

  function cargar(forzar) {
    const k = clave(); if (datos && datos.k === k && !forzar) return Promise.resolve();
    if (datos && datos.k !== k) datos = null;
    if (cargando && cargando.k === k && !forzar) return cargando.p;
    const t = ++turno, p = pedir('listar').then(r => { if (t === turno) { datos = Object.assign({ k }, r); error = ''; } }, e => { if (t === turno) { error = mensaje(e); } }).finally(() => { if (cargando && cargando.t === t) cargando = null; if (t === turno && host && host.isConnected) pintar(); });
    cargando = { k, p, t }; return p;
  }
  function render(h) { host = h; if (!mes) mes = hoy().slice(0, 7); cargar(); pintar(); }

  function pintar() {
    if (!host || !host.querySelector) return;
    const l = visibles(), delMes = l.filter(p => p.fecha.slice(0, 7) === mes), cola = l.filter(p => p.estado === 'por_aprobar'), comprobar = l.filter(p => p.estado === 'por_verificar' || p.estado === 'enviando');
    const puede = (datos && datos.puede) || {};
    const tab = (id, t, n) => `<button role="tab" aria-selected="${vista === id}" data-v="${id}">${t}${n ? ` <b>${n}</b>` : ''}</button>`;
    let cuerpo;
    if (!datos) cuerpo = error ? `<section class="card mkc-vacio"><h2>No se pudo abrir el calendario</h2><p>${esc(error)}</p><button class="btn primary" data-recargar>Intentar de nuevo</button></section>` : `<section class="card mkc-vacio" aria-busy="true"><p>Abriendo el calendario…</p></section>`;
    else if (!datos.piezas.length) cuerpo = `<section class="card mkc-vacio"><h2>Trae tu calendario</h2><p>Descarga tu hoja como Excel y súbela aquí. Verás qué entra antes de guardar nada.</p>${puede.editar ? '<button class="btn primary" data-importar>Importar calendario</button>' : ''}</section>`;
    else cuerpo = (error ? `<p class="mkc-error" role="alert">${esc(error)}</p>` : '') + (vista === 'mes' ? vistaMes(delMes) : vista === 'aprobar' ? vistaAprobar(cola, puede) : vistaLista(l, comprobar));
    host.innerHTML = `<div class="page mkc">
      <header class="mkc-cab"><div><h1>Marketing</h1><p>${datos && datos.piezas.length ? resumen(delMes, cola, comprobar) : 'Calendario, aprobación y salida de cada pieza'}</p></div>
      ${datos && puede.editar ? '<div class="mkc-acc"><button class="btn ghost" data-importar>Importar</button><button class="btn primary" data-nueva>Nueva pieza</button></div>' : ''}
      <nav role="tablist" aria-label="Vistas de marketing">${tab('mes', 'Calendario')}${tab('aprobar', 'Por aprobar', cola.length)}${tab('lista', 'Todas')}</nav></header>${cuerpo}</div>`;
    enlazar();
  }
  const plural = (n, a, b) => n + ' ' + (n === 1 ? a : b);
  function resumen(m, cola, comp) {
    const n = e => m.filter(p => p.estado === e).length, out = [];
    out.push(cola.length ? plural(cola.length, 'pieza espera', 'piezas esperan') + ' tu decisión' : 'Nada espera tu decisión');
    out.push(plural(n('programada') + n('aprobada'), 'salida lista', 'salidas listas') + ' en ' + MESES[+mes.slice(5) - 1]);
    if (comp.length) out.push(comp.length + ' por comprobar');
    return out.join(' · ');
  }
  function navMes() { return `<div class="mkc-nav"><button class="btn ghost" data-mes="-1" aria-label="Mes anterior">‹</button><h2>${nombreMes(mes)}</h2><button class="btn ghost" data-mes="1" aria-label="Mes siguiente">›</button></div>`; }
  const mini = p => { const u = (p.medios || [])[0] || ''; return esImagen(u) ? `<img src="${esc(u)}" alt="" loading="lazy">` : esVideo(u) ? `<video src="${esc(u)}#t=0.8" muted playsinline preload="metadata" tabindex="-1" aria-hidden="true"></video>` : ''; };
  const ficha = p => `<button class="mkc-p ${EST[p.estado][1]}" data-p="${p.id}">${mini(p)}<span>${esc(p.hora || '')} ${esc(CORTO[p.canal] || p.canal)} ${p.pais}</span>${esc(p.titulo)}<i>${EST[p.estado][0]}</i></button>`;
  function vistaMes(l) {
    const salen = l.filter(p => !['reserva', 'diferida'].includes(p.estado)), reservas = l.length - salen.length;
    const [y, m] = mes.split('-').map(Number), n = new Date(Date.UTC(y, m, 0)).getUTCDate(), inicio = diaSem(mes + '-01'), h = hoy();
    let c = ''; for (let i = 0; i < inicio; i++) c += '<div class="mkc-d fuera" aria-hidden="true"></div>';
    for (let d = 1; d <= n; d++) { const f = mes + '-' + String(d).padStart(2, '0'), e = salen.filter(p => p.fecha === f); c += `<div class="mkc-d${f === h ? ' hoy' : ''}${e.length ? '' : ' libre'}"><time datetime="${f}"><em>${DIAS[diaSem(f)]}</em> ${d}</time>${e.map(ficha).join('')}</div>`; }
    return `<section class="card mkc-mes">${navMes()}<div class="mkc-sem" aria-hidden="true">${DIAS.map(d => `<span>${d.slice(0, 3)}</span>`).join('')}</div><div class="mkc-g">${c}</div>${!salen.length ? '<p class="mkc-nota">No hay salidas este mes.</p>' : ''}${reservas ? `<p class="mkc-nota">${plural(reservas, 'reserva de este mes está', 'reservas de este mes están')} en <button data-ver="reserva">Todas</button>; no ${reservas === 1 ? 'cuenta como salida' : 'cuentan como salidas'}.</p>` : ''}</section>`;
  }
  const esImagen = u => /\.(png|jpe?g|webp)(\?|$)/i.test(u), esVideo = u => /\.(mp4|webm|mov)(\?|$)/i.test(u);
  // Una lámina por archivo: imagen, video o enlace. En la ventana grande los botones sobran.
  function laminas(p, grande) {
    const m = p.medios || [], n = m.length;
    if (!n) return `<div class="mkc-arte"><b>${esc(p.titulo)}</b><small>Sin imagen todavía</small></div>`;
    return `<div class="mkc-gal${n > 1 ? ' varias' : ''}" role="group" aria-label="${n > 1 ? n + ' láminas' : 'Pieza'}"${n > 1 ? ' tabindex="0"' : ''}>${m.map((u, i) => { const alt = esc(p.textoAlternativo || p.titulo) + (n > 1 ? ` (${i + 1} de ${n})` : ''), cuenta = n > 1 ? `<i>${i + 1} / ${n}</i>` : ''; return `<figure>${esVideo(u) ? `<video src="${esc(u)}#t=0.8" controls playsinline preload="metadata" aria-label="${alt}"></video>` : !esImagen(u) ? `<div class="mkc-arte"><b>${esc(p.titulo)}</b><small>Archivo adjunto</small></div>` : grande ? `<img src="${esc(u)}" alt="${alt}">` : `<button type="button" data-amplia="${p.id}" data-n="${i}" aria-label="Ver en grande: ${alt}"><img src="${esc(u)}" alt="" loading="lazy"></button>`}${cuenta}</figure>`; }).join('')}</div>${n > 1 && !grande ? `<small>${n} láminas. Desliza para verlas.</small>` : ''}`;
  }
  function ampliar(raiz) {
    raiz.querySelectorAll('[data-amplia]').forEach(b => b.addEventListener('click', () => { const p = buscar(b.dataset.amplia); if (!p) return; const v = ventana(p.titulo, `<div class="mkc-ver">${laminas(p, true)}</div>`), f = v.querySelectorAll('figure')[+b.dataset.n]; if (f) f.scrollIntoView({ inline: 'center', block: 'nearest' }); }));
  }
  function muestra(p) {
    return `<div class="mkc-pub"><div class="mkc-quien"><span aria-hidden="true">${esc((CORTO[p.canal] || p.canal).slice(0, 2).toUpperCase())}</span><div><b>${esc(p.canal)}</b><small>${PAIS[p.pais]}</small></div></div>${laminas(p)}<div class="mkc-copy">${p.copy ? esc(p.copy) : '<em>El texto de esta pieza no está en Gravicentra.</em>'}</div>${p.hashtags ? `<div class="mkc-hash">${esc(p.hashtags)}</div>` : ''}${p.cta ? `<div class="mkc-cta">${esc(p.cta)}</div>` : ''}</div>`;
  }
  function vistaAprobar(l, puede) {
    if (!l.length) return '<section class="card mkc-vacio"><h2>No queda nada por aprobar</h2><p>Cuando haya una pieza lista, aparecerá aquí con la razón para publicarla.</p></section>';
    return `<div class="mkc-cola">${l.map(p => `<article class="card"><header><b>${esc(fechaLarga(p))}</b>${chip(p.estado)}</header>${muestra(p)}${p.porQueAhora ? `<p class="mkc-por"><b>Por qué ahora.</b> ${esc(p.porQueAhora)}</p>` : ''}${p.pruebaRequerida ? `<p class="mkc-por"><b>Antes de salir.</b> ${esc(p.pruebaRequerida)}</p>` : ''}<footer>${puede.aprobar ? `<button class="btn primary" data-decidir="aprobar" data-id="${p.id}">Aprobar</button><button class="btn ghost" data-decidir="rechazar" data-id="${p.id}">Pedir cambios</button>` : ''}<button class="btn ghost" data-p="${p.id}">Abrir</button></footer></article>`).join('')}</div>`;
  }
  function vistaLista(l, comprobar) {
    const orden = Object.keys(EST).filter(e => l.some(p => p.estado === e)), v = filtro ? l.filter(p => p.estado === filtro) : l;
    return `<section class="card mkc-lista"><div class="mkc-fil"><label>Estado <select class="o-sel" data-filtro><option value="">Todos (${l.length})</option>${orden.map(e => `<option value="${e}"${filtro === e ? ' selected' : ''}>${EST[e][0]} (${l.filter(p => p.estado === e).length})</option>`).join('')}</select></label>${comprobar.length ? `<p>${plural(comprobar.length, 'pieza ya debió salir y falta su enlace', 'piezas ya debieron salir y falta su enlace')}.</p>` : ''}</div>
      <table><thead><tr><th>Fecha</th><th>Pieza</th><th>Canal</th><th>Estado</th></tr></thead><tbody>${v.map(p => `<tr><td>${p.fecha ? `${p.fecha.slice(8)}/${p.fecha.slice(5, 7)}/${p.fecha.slice(0, 4)}<small>${esc(p.hora)}</small>` : 'Sin fecha'}</td><td><button data-p="${p.id}">${esc(p.titulo)}</button><small>${esc(p.codigo)}</small></td><td>${esc(p.canal)}<small>${PAIS[p.pais]}</small></td><td>${chip(p.estado)}</td></tr>`).join('')}</tbody></table>${v.length ? '' : '<p class="mkc-nota">No hay piezas con ese estado.</p>'}</section>`;
  }
  function enlazar() {
    const on = (s, f) => host.querySelectorAll(s).forEach(b => b.addEventListener('click', () => f(b)));
    on('[data-v]', b => { vista = b.dataset.v; filtro = ''; pintar(); host.querySelector(`[data-v="${vista}"]`).focus(); });
    on('[data-mes]', b => { mes = correr(+b.dataset.mes); pintar(); host.querySelector(`[data-mes="${b.dataset.mes}"]`).focus(); });
    on('[data-ver]', b => { vista = 'lista'; filtro = b.dataset.ver; pintar(); });
    on('[data-recargar]', () => { error = ''; cargar(true); pintar(); });
    on('[data-importar]', () => importar());
    on('[data-nueva]', () => abrir(null));
    ampliar(host);
    on('[data-p]', b => abrir(b.dataset.p));
    on('[data-decidir]', b => decidir(b.dataset.id, b.dataset.decidir, b));
    const f = host.querySelector('[data-filtro]'); if (f) f.addEventListener('change', () => { filtro = f.value; pintar(); host.querySelector('[data-filtro]').focus(); });
  }
  function poner(p) { if (!datos) return; const i = datos.piezas.findIndex(x => x.id === p.id); if (i < 0) datos.piezas.push(p); else datos.piezas[i] = p; pintar(); }
  const buscar = id => datos && datos.piezas.find(p => p.id === id);

  async function decidir(id, decision, boton) {
    const p = buscar(id); if (!p) return null; let motivo = '';
    if (decision === 'rechazar') { motivo = await U.prompt('¿Qué debe cambiar?', { title: 'Pedir cambios', ok: 'Enviar' }); if (motivo == null) return null; if (!motivo.trim()) { aviso('Escribe qué debe cambiar.'); return null; } }
    if (boton) boton.disabled = true;
    try { const r = await pedir('decidir', { id, decision, version: p.version, motivo }); poner(r.pieza); aviso({ aprobar: 'Pieza aprobada.', rechazar: 'Cambios pedidos.', retirar: 'La aprobación se retiró.' }[decision]); return r.pieza; }
    catch (e) { aviso(mensaje(e)); if (boton) boton.disabled = false; return null; }
  }

  /* ---- ventana completa ---- */
  function ventana(titulo, cuerpo, alCerrar) {
    const antes = document.activeElement, d = document.createElement('dialog'); d.className = 'mkc-v';
    d.innerHTML = `<header><h1>${esc(titulo)}</h1><button class="btn ghost" data-cerrar>Cerrar</button></header><div class="mkc-vc">${cuerpo}</div>`;
    document.body.appendChild(d); d.showModal();
    const cerrar = async () => { if (alCerrar && !(await alCerrar())) return; d.close(); d.remove(); if (antes && antes.isConnected) antes.focus(); };
    d.addEventListener('cancel', e => { e.preventDefault(); cerrar(); }); d.querySelector('[data-cerrar]').addEventListener('click', cerrar);
    d.cerrarYa = () => { d.close(); d.remove(); }; return d;
  }
  // Los diálogos de la plataforma van en el body; dentro de la ventana quedarían tapados.
  const confirmar = (d, t, ok) => new Promise(r => { const x = document.createElement('div'); x.className = 'mkc-conf'; x.setAttribute('role', 'alertdialog'); x.innerHTML = `<p>${esc(t)}</p><button class="btn primary" data-s>${esc(ok)}</button><button class="btn ghost" data-n>Volver</button>`; d.appendChild(x); const f = v => { x.remove(); r(v); }; x.querySelector('[data-s]').onclick = () => f(true); x.querySelector('[data-n]').onclick = () => f(false); x.querySelector('[data-n]').focus(); });

  function abrir(id, dicho) {
    const puede = datos.puede, nueva = !id, p = nueva ? { codigo: '', pais: pais() || (datos.paises[0] || 'GT'), fecha: (mes > hoy().slice(0, 7) ? mes + '-01' : hoy()), hora: '10:00', canal: 'Facebook', formato: '', titulo: '', copy: '', cta: '', hashtags: '', medios: [], textoAlternativo: '', porQueAhora: '', nota: '', estado: 'borrador', version: 0 } : buscar(id);
    if (!p) return;
    const fija = !nueva && FUERA.includes(p.estado), edita = puede.editar && !fija;
    const dis = edita ? '' : ' disabled', c = (k, t, attrs) => `<label>${t}<input class="o-sel" name="${k}" value="${esc(k === 'medios' ? (p.medios || []).join(' ') : p[k])}" ${attrs || ''}${dis}></label>`, a = (k, t, n) => `<label class="ancho">${t}<textarea class="o-sel" name="${k}" rows="${n}"${k === 'nota' && puede.editar ? '' : dis}>${esc(p[k])}</textarea></label>`, s = (k, t, o) => `<label>${t}<select class="o-sel" name="${k}"${dis}>${o.map(([v, x]) => `<option value="${esc(v)}"${p[k] === v ? ' selected' : ''}>${esc(x)}</option>`).join('')}</select></label>`;
    const historia = [p.pruebaRequerida && !fija && 'Antes de salir: ' + p.pruebaRequerida, p.proveedor && p.proveedorRef && `${p.proveedor}, referencia ${p.proveedorRef}`, p.aprobacion && p.aprobacion.motivo && `Cambios pedidos: ${p.aprobacion.motivo}`, p.resultadoEnvio].filter(Boolean);
    const acc = [];
    if (puede.editar) acc.push(`<button class="btn ${puede.aprobar && p.estado === 'por_aprobar' ? 'ghost' : 'primary'}" data-a="guardar">Guardar</button>`);
    if (!nueva && puede.editar && ['borrador', 'rechazada', 'reserva', 'diferida'].includes(p.estado)) acc.push('<button class="btn ghost" data-a="pedir">Pasar a aprobación</button>');
    if (puede.aprobar && p.estado === 'por_aprobar') acc.unshift('<button class="btn primary" data-a="aprobar">Aprobar</button><button class="btn ghost" data-a="rechazar">Pedir cambios</button>');
    if (puede.aprobar && p.estado === 'aprobada') acc.push('<button class="btn ghost" data-a="enviar">Programar en Buffer</button><button class="btn ghost" data-a="retirar">Retirar aprobación</button>');
    if (puede.aprobar && ['programada', 'por_verificar', 'enviando'].includes(p.estado)) acc.push('<button class="btn ghost" data-a="salio">Ya salió</button><button class="btn ghost" data-a="nosalio">No salió</button>');
    if (p.url) acc.push(`<a class="btn ghost" href="${esc(p.url)}" target="_blank" rel="noopener noreferrer">Ver publicación</a>`);
    let d; const leer = () => { const o = {}; d.querySelectorAll('[name]').forEach(e => { if (!e.disabled) o[e.name] = e.name === 'medios' ? e.value.split(/\s+/).filter(Boolean) : e.value.trim(); }); return o; };
    let inicial = ''; const sucia = () => JSON.stringify(leer()) !== inicial;
    d = ventana(nueva ? 'Nueva pieza' : p.titulo, `<div class="mkc-det"><aside>${muestra(p)}</aside><form novalidate>
      <div class="mkc-linea">${chip(p.estado)}<b>${esc(fechaLarga(p))}</b>${p.codigo ? `<small>${esc(p.codigo)}</small>` : ''}</div>
      ${fija ? `<p class="mkc-por">${p.estado === 'publicada' ? 'Ya está publicada.' : 'Está programada fuera de Gravicentra. Para cambiarla, retírala primero en ' + esc(p.proveedor || 'esa herramienta') + '.'}</p>` : ''}${historia.map(h => `<p class="mkc-por">${esc(h)}</p>`).join('')}
      <div class="mkc-f">${nueva ? c('codigo', 'Código', 'placeholder="MES-PAIS-01" required') : ''}${s('pais', 'País', datos.paises.map(x => [x, PAIS[x]]))}${c('fecha', 'Fecha', 'type="date"')}${c('hora', 'Hora local', 'type="time"')}${s('canal', 'Canal', CANALES.map(x => [x, x]))}${c('formato', 'Formato')}
      <label class="ancho">Título<input class="o-sel" name="titulo" value="${esc(p.titulo)}"${dis}></label>${a('copy', 'Texto', 13)}<label class="ancho">Llamado a la acción<input class="o-sel" name="cta" value="${esc(p.cta)}"${dis}></label><label class="ancho">Hashtags<input class="o-sel" name="hashtags" value="${esc(p.hashtags)}"${dis}></label><label class="ancho">Enlaces de la imagen o el video<input class="o-sel" name="medios" value="${esc((p.medios || []).join(' '))}"${dis}></label>${a('textoAlternativo', 'Descripción de la imagen para quien no la ve', 2)}${a('porQueAhora', 'Por qué ahora', 2)}${a('nota', 'Nota interna', 4)}</div>
      <p class="mkc-msj" role="alert"></p></form></div><footer>${acc.join('')}</footer>`, async () => !sucia() || confirmar(d, 'Hay cambios sin guardar.', 'Cerrar sin guardar'));
    inicial = JSON.stringify(leer()); ampliar(d);
    const msj = t => { d.querySelector('.mkc-msj').textContent = t; }, reabrir = (q, t) => { poner(q); d.cerrarYa(); abrir(q.id, t); };
    if (dicho) { const q = document.createElement('p'); q.className = 'mkc-dicho'; q.setAttribute('role', 'status'); q.textContent = dicho; d.querySelector('.mkc-linea').before(q); }
    const ocupado = v => d.querySelectorAll('footer button').forEach(b => { b.disabled = v; });
    d.querySelector('form').addEventListener('submit', e => e.preventDefault());
    d.querySelectorAll('[data-a]').forEach(b => b.addEventListener('click', async () => {
      const k = b.dataset.a; msj('');
      if (k !== 'guardar' && sucia()) return msj('Guarda los cambios antes de seguir.');
      let motivo = '', url = '';
      if (k === 'rechazar' || k === 'salio') { const v = await preguntar(d, k === 'salio' ? 'Enlace de la publicación' : '¿Qué debe cambiar?'); if (v == null) return; if (!v.trim()) return msj(k === 'salio' ? 'Pega el enlace de la publicación.' : 'Escribe qué debe cambiar.'); if (k === 'salio') url = v.trim(); else motivo = v; }
      if (k === 'nosalio' && !(await confirmar(d, '¿Comprobaste en ' + (p.proveedor || 'la red') + ' que no salió y que ya no está programada? La pieza volverá a aprobación.', 'Sí, no salió'))) return;
      ocupado(true);
      try {
        if (k === 'guardar') { if (!sucia() && !nueva) { ocupado(false); return msj('No hay cambios que guardar.'); } const q = (await pedir('guardar', nueva ? { pieza: leer() } : { id: p.id, version: p.version, pieza: leer() })).pieza; return reabrir(q, p.estado === 'aprobada' && q.estado === 'por_aprobar' ? 'Guardado. Como cambió el contenido, necesita aprobarse otra vez.' : 'Pieza guardada.'); }
        if (k === 'pedir') return reabrir((await pedir('pedir_aprobacion', { id: p.id, version: p.version })).pieza);
        if (k === 'salio' || k === 'nosalio') return reabrir((await pedir('conciliar', { id: p.id, version: p.version, url, noSalio: k === 'nosalio' })).pieza);
        if (k === 'enviar') {
          const r = await pedir('enviar', { id: p.id, version: p.version }); if (r.bloqueos.length) { ocupado(false); return msj(r.bloqueos.join(' ')); }
          if (!(await confirmar(d, 'Se programará en ' + p.canal + ' ' + PAIS[p.pais] + ' para el ' + fechaLarga(p) + '.', 'Programar'))) return ocupado(false);
          const f = await pedir('enviar', { id: p.id, version: p.version, confirmar: true }); if (f.pieza) { return reabrir(f.pieza, f.enviado ? 'Programada en Buffer.' : f.bloqueos.join(' ')); } ocupado(false); return msj(f.bloqueos.join(' '));
        }
        const r = await pedir('decidir', { id: p.id, decision: k, version: p.version, motivo }); reabrir(r.pieza);
      } catch (e) { ocupado(false); msj(mensaje(e)); }
    }));
  }
  const preguntar = (d, t) => new Promise(r => { const x = document.createElement('div'); x.className = 'mkc-conf'; x.innerHTML = `<label>${esc(t)}<input class="o-sel"></label><button class="btn primary" data-s>Aceptar</button><button class="btn ghost" data-n>Volver</button>`; d.appendChild(x); const i = x.querySelector('input'), f = v => { x.remove(); r(v); }; x.querySelector('[data-s]').onclick = () => f(i.value); x.querySelector('[data-n]').onclick = () => f(null); i.addEventListener('keydown', e => { if (e.key === 'Enter') f(i.value); }); i.focus(); });

  /* ---- importar ---- */
  function xlsx() { if (window.XLSX) return Promise.resolve(window.XLSX); return new Promise((ok, no) => { const s = document.createElement('script'); s.src = 'https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js'; s.onload = () => ok(window.XLSX); s.onerror = () => no(new Error('No se pudo cargar el lector de Excel. Revisa tu conexión o sube un CSV.')); document.head.appendChild(s); }); }
  async function leerArchivo(f) {
    const I = Orbit.marketingImport; if (!I) throw new Error('El lector del calendario no cargó. Recarga la página.');
    if (/\.(csv|tsv|txt)$/i.test(f.name)) return I.leerLibro([{ nombre: f.name, matriz: I.leerCSV(await f.text()) }], { hoy: hoy() });
    if (!/\.xls[xm]?$/i.test(f.name)) throw new Error('Sube un Excel o un CSV.');
    const X = await xlsx(), w = X.read(await f.arrayBuffer(), { type: 'array' });
    return I.leerLibro(w.SheetNames.map(n => ({ nombre: n, matriz: X.utils.sheet_to_json(w.Sheets[n], { header: 1, blankrows: false, defval: '' }) })), { hoy: hoy() });
  }
  function importar() {
    const d = ventana('Importar calendario', `<div class="mkc-imp"><p>En tu hoja de Google: Archivo, Descargar, Microsoft Excel. Nada se guarda hasta que lo confirmes.</p><label class="mkc-sube">Elegir archivo<input type="file" accept=".xlsx,.xlsm,.xls,.csv"></label><p class="mkc-msj" role="alert"></p><div data-r></div></div><footer></footer>`);
    const r = d.querySelector('[data-r]'), pie = d.querySelector('footer'), msj = t => { d.querySelector('.mkc-msj').textContent = t; };
    d.querySelector('input').addEventListener('change', async ev => {
      const f = ev.target.files[0]; if (!f) return; r.innerHTML = ''; pie.innerHTML = ''; msj('Leyendo ' + f.name + '…');
      try {
        const l = await leerArchivo(f); if (!l.filas.length) return msj('No encontré un calendario en ese archivo. Necesita columnas de fecha, canal y título.');
        if (l.filas.length > LOTE) return msj('El archivo trae ' + l.filas.length + ' piezas; el máximo es ' + LOTE + ' por vez.');
        const s = await pedir('importar', { filas: l.filas }), q = s.resumen, n = q.nueva + q.actualizada; msj('');
        const por = {}; l.filas.forEach(x => { por[x.estado] = (por[x.estado] || 0) + 1; }); const res = new Map(s.detalle.map(x => [x.codigo, x.resultado])), R = { nueva: 'Nueva', actualizada: 'Se actualiza', igual: 'Sin cambios', conservada: 'Se conserva la de aquí' };
        r.innerHTML = `<h2>${plural(l.filas.length, 'pieza', 'piezas')} en «${esc(l.hoja)}»</h2><p>${[q.nueva && plural(q.nueva, 'nueva', 'nuevas'), q.actualizada && q.actualizada + ' con cambios', q.igual && q.igual + ' sin cambios', q.conservada && q.conservada + ' ya editadas en Gravicentra, que se conservan'].filter(Boolean).join(', ') || 'Ninguna se puede importar'}.</p>
          <p class="mkc-chips">${Object.keys(por).map(e => `<span class="mkc-est ${EST[e][1]}">${EST[e][0]}: ${por[e]}</span>`).join('')}</p>
          ${s.errores.length ? `<div class="mkc-error" role="alert"><b>Corrige estas filas en tu archivo y vuelve a subirlo:</b><ul>${s.errores.map(e => `<li>${esc(e.codigo || 'Fila ' + e.fila)}: ${esc(e.motivo)}</li>`).join('')}</ul></div>` : ''}
          <div class="mkc-lista"><table><thead><tr><th>Fecha</th><th>Pieza</th><th>Canal</th><th>Estado</th></tr></thead><tbody>${l.filas.map(p => `<tr><td>${p.fecha ? p.fecha.slice(8) + '/' + p.fecha.slice(5, 7) + '/' + p.fecha.slice(0, 4) : 'Sin fecha'}<small>${esc(p.hora)}</small></td><td>${esc(p.titulo)}<small>${esc(p.codigo)} · ${R[res.get(p.codigo)] || 'Con error'}</small></td><td>${esc(p.canal)}<small>${PAIS[p.pais] || ''}</small></td><td>${chip(p.estado)}</td></tr>`).join('')}</tbody></table></div>`;
        if (n && !s.errores.length) {
          pie.innerHTML = `<button class="btn primary">Guardar ${plural(n, 'pieza', 'piezas')}</button>`; const b = pie.firstChild;
          b.addEventListener('click', async () => { b.disabled = true; msj(''); try { const z = await pedir('importar', { filas: l.filas, confirmar: true }); if (!z.guardado) throw new Error('El servidor no confirmó el guardado.'); d.cerrarYa(); aviso(plural(z.resumen.nueva + z.resumen.actualizada, 'pieza guardada.', 'piezas guardadas.')); await cargar(true); } catch (e) { b.disabled = false; msj(mensaje(e)); } });
        }
      } catch (e) { msj(mensaje(e)); }
    });
  }
  return { render };
})();
