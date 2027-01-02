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
    else cuerpo = (error ? `<p class="mkc-error" role="alert">${esc(error)}</p>` : '') + (vista === 'mes' ? vistaMes(delMes) : vista === 'aprobar' ? vistaAprobar(cola, puede) : vista === 'piloto' ? vistaPiloto(puede) : vistaLista(l, comprobar));
    host.innerHTML = `<div class="page mkc">
      <header class="mkc-cab"><div><h1>Marketing</h1><p>${datos && datos.piezas.length ? resumen(delMes, cola, comprobar) : 'Calendario, aprobación y salida de cada pieza'}</p></div>
      ${datos && puede.editar ? '<div class="mkc-acc"><button class="btn ghost" data-importar>Importar</button><button class="btn primary" data-nueva>Nueva pieza</button></div>' : ''}
      <nav role="tablist" aria-label="Vistas de marketing">${tab('mes', 'Calendario')}${tab('aprobar', 'Por aprobar', cola.length)}${tab('piloto', 'Piloto', urgentes().length)}${tab('lista', 'Todas')}</nav></header>${cuerpo}</div>`;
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
  function navMes() { return `<div class="mkc-nav"><button class="btn ghost" data-mes="-1" aria-label="Mes anterior">‹</button><h2>${nombreMes(mes)}</h2><button class="btn ghost" data-mes="1" aria-label="Mes siguiente">›</button>${datos && datos.puede.editar && preparable(mes) ? `<button class="btn ghost mkc-prep" data-preparar="${mes}">Preparar ${MESES[+mes.slice(5) - 1]}</button>` : ''}</div>`; }
  const mini = p => { const u = (p.medios || [])[0] || ''; return esImagen(u) ? `<img ${fuente(u, true)} alt="" loading="lazy">` : esVideo(u) ? `<video src="${esc(u)}#t=0.8" muted playsinline preload="metadata" tabindex="-1" aria-hidden="true"></video>` : ''; };
  const ficha = p => `<button class="mkc-p ${EST[p.estado][1]}" data-p="${p.id}">${mini(p)}<span>${esc(p.hora || '')} ${esc(CORTO[p.canal] || p.canal)} ${p.pais}</span>${esc(p.titulo)}<i>${EST[p.estado][0]}</i></button>`;
  function vistaMes(l) {
    const salen = l.filter(p => !['reserva', 'diferida'].includes(p.estado)), reservas = l.length - salen.length;
    const [y, m] = mes.split('-').map(Number), n = new Date(Date.UTC(y, m, 0)).getUTCDate(), inicio = diaSem(mes + '-01'), h = hoy();
    let c = ''; for (let i = 0; i < inicio; i++) c += '<div class="mkc-d fuera" aria-hidden="true"></div>';
    for (let d = 1; d <= n; d++) { const f = mes + '-' + String(d).padStart(2, '0'), e = salen.filter(p => p.fecha === f); c += `<div class="mkc-d${f === h ? ' hoy' : ''}${e.length ? '' : ' libre'}"><time datetime="${f}"><em>${DIAS[diaSem(f)]}</em> ${d}</time>${e.map(ficha).join('')}</div>`; }
    return `<section class="card mkc-mes">${navMes()}<div class="mkc-sem" aria-hidden="true">${DIAS.map(d => `<span>${d.slice(0, 3)}</span>`).join('')}</div><div class="mkc-g">${c}</div>${!salen.length ? '<p class="mkc-nota">No hay salidas este mes.</p>' : ''}${reservas ? `<p class="mkc-nota">${plural(reservas, 'reserva de este mes está', 'reservas de este mes están')} en <button data-ver="reserva">Todas</button>; no ${reservas === 1 ? 'cuenta como salida' : 'cuentan como salidas'}.</p>` : ''}</section>`;
  }
  // Las imágenes guardadas en Gravicentra no tienen enlace público: se piden al servidor con la sesión.
  const PROPIA = /^media:(mm_[a-f0-9]{24})\.(webp|png|jpg)$/, memoria = new Map(), propia = u => (PROPIA.exec(u) || [])[1];
  const fuente = (u, chica) => propia(u) ? `data-media="${propia(u)}"${chica ? ' data-mini' : ''}` : `src="${esc(u)}"`;
  function traer(ids, mini) {
    const k = id => clave() + id + (mini ? ':m' : ''), falta = ids.filter(id => !memoria.has(k(id)));
    for (let i = 0; i < falta.length; i += 6) { const l = falta.slice(i, i + 6), q = pedir('imagenes', { ids: l, mini }); l.forEach(id => { const u = q.then(r => { const x = r.imagenes.find(z => z.id === id); if (!x) throw new Error('La imagen no está disponible.'); return 'data:' + x.mime + ';base64,' + x.datos; }); u.catch(() => memoria.delete(k(id))); memoria.set(k(id), u); }); }
    return ids.map(id => memoria.get(k(id)));
  }
  function poblar(raiz) {
    [true, false].forEach(mini => { const l = [...raiz.querySelectorAll('img[data-media]')].filter(i => i.hasAttribute('data-mini') === mini); if (!l.length) return; traer([...new Set(l.map(i => i.dataset.media))], mini); l.forEach(i => traer([i.dataset.media], mini)[0].then(u => { i.src = u; }, () => { i.alt = 'No se pudo abrir la imagen.'; })); });
  }
  async function descargar(p) { for (const u of (p.medios || []).filter(propia)) { const a = document.createElement('a'); a.href = await traer([propia(u)], false)[0]; a.download = p.codigo + '-' + (p.medios.indexOf(u) + 1) + '.' + PROPIA.exec(u)[2]; a.click(); } }
  const esImagen = u => /\.(png|jpe?g|webp)(\?|$)/i.test(u), esVideo = u => /\.(mp4|webm|mov)(\?|$)/i.test(u);
  // Una lámina por archivo: imagen, video o enlace. En la ventana grande los botones sobran.
  function laminas(p, grande) {
    const m = p.medios || [], n = m.length;
    if (!n) return `<div class="mkc-arte"><b>${esc(p.titulo)}</b><small>Sin imagen todavía</small></div>`;
    return `<div class="mkc-gal${n > 1 ? ' varias' : ''}" role="group" aria-label="${n > 1 ? n + ' láminas' : 'Pieza'}"${n > 1 ? ' tabindex="0"' : ''}>${m.map((u, i) => { const alt = esc(p.textoAlternativo || p.titulo) + (n > 1 ? ` (${i + 1} de ${n})` : ''), cuenta = n > 1 ? `<i>${i + 1} / ${n}</i>` : ''; return `<figure>${esVideo(u) ? `<video src="${esc(u)}#t=0.8" controls playsinline preload="metadata" aria-label="${alt}"></video>` : !esImagen(u) ? `<div class="mkc-arte"><b>${esc(p.titulo)}</b><small>Archivo adjunto</small></div>` : grande ? `<img ${fuente(u)} alt="${alt}">` : `<button type="button" data-amplia="${p.id}" data-n="${i}" aria-label="Ver en grande: ${alt}"><img ${fuente(u)} alt="" loading="lazy"></button>`}${cuenta}</figure>`; }).join('')}</div>${n > 1 && !grande ? `<small>${n} láminas. Desliza para verlas.</small>` : ''}`;
  }
  function ampliar(raiz) {
    raiz.querySelectorAll('[data-amplia]').forEach(b => b.addEventListener('click', () => { const p = buscar(b.dataset.amplia); if (!p) return; const v = ventana(p.titulo, `<div class="mkc-ver">${laminas(p, true)}</div>`), f = v.querySelectorAll('figure')[+b.dataset.n]; poblar(v); if (f) f.scrollIntoView({ inline: 'center', block: 'nearest' }); }));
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
  /* ---- piloto: qué falta, qué sigue y qué funcionó. Propone; nada sale sin aprobación. ---- */
  const preparable = m => m >= hoy().slice(0, 7) && m <= new Date(Date.parse(hoy()) + 190 * 864e5).toISOString().slice(0, 7);
  const delPais = x => !pais() || (x.piezaId ? (buscar(x.piezaId) || {}).pais === pais() : true);
  const avisos = () => ((datos && datos.avisos) || []).filter(delPais), urgentes = () => avisos().filter(a => a.nivel === 1);
  const NIVEL = { 1: ['Primero', 'r'], 2: ['Esta semana', 'a'], 3: ['Cuando puedas', 'g'] };
  function vistaPiloto(puede) {
    const a = avisos(), ap = datos.aprendido || {}, rit = datos.ritmo || { filas: [] }, filas = rit.filas.filter(f => !pais() || f.pais === pais());
    const grupo = n => { const l = a.filter(x => x.nivel === n); return l.length ? `<h3>${chipN(n)} ${plural(l.length, 'pendiente', 'pendientes')}</h3><ul>${l.slice(0, 12).map(x => { const p = buscar(x.piezaId); return `<li><button ${x.mes ? `data-preparar="${x.mes}"` : `data-p="${x.piezaId}"`}><b>${esc(p ? p.titulo : nombreMes(x.mes))}</b><span>${p ? `${esc(CORTO[p.canal] || p.canal)} ${p.pais} · ` : ''}${esc(x.texto)}</span></button></li>`; }).join('')}</ul>${l.length > 12 ? `<p class="mkc-nota">Y ${l.length - 12} más.</p>` : ''}` : ''; };
    const barras = (t, l, f) => l && l.length ? `<h3>${t}</h3><table class="mkc-bar"><thead><tr><th>${t.slice(4).replace(/^./, x => x.toUpperCase())}</th><th>Alcance</th><th>Interacciones</th><th>Contactos</th></tr></thead><tbody>${l.slice(0, 6).map(x => `<tr><th scope="row">${esc(f ? f(x.nombre) : x.nombre)}<small>${x.piezas} piezas</small></th><td><meter min="0" max="${Math.max(1, ...l.map(y => y.alcance))}" value="${x.alcance}"></meter>${x.alcance}</td><td>${x.interacciones}</td><td>${x.contactos}</td></tr>`).join('')}</tbody></table>` : '';
    const mejores = (ap.mejores || []).map(buscar).filter(p => p && (!pais() || p.pais === pais()));
    return `<div class="mkc-pil"><section class="card"><header><h2>Qué necesita tu atención</h2>${datos.envio && datos.envio.activo && puede.editar ? '<button class="btn ghost" data-sinc>Consultar Buffer</button>' : ''}</header>${a.length ? [1, 2, 3].map(grupo).join('') : '<p class="mkc-nota">Todo está al día.</p>'}</section>
      <section class="card"><header><h2>Ritmo de publicación</h2>${puede.aprobar ? '<button class="btn ghost" data-ritmo>Cambiar</button>' : ''}</header>${filas.length ? `<ul class="mkc-rit">${filas.map(f => `<li><b>${esc(f.canal)} <small>${PAIS[f.pais]}</small></b><span class="mkc-sd" aria-label="${f.dias.map(d => DIAS[d - 1]).join(', ')}">${DIAS.map((d, i) => `<i${f.dias.includes(i + 1) ? ' class="si"' : ''} aria-hidden="true">${d[0].toUpperCase()}</i>`).join('')}</span><time>${esc(f.hora)}</time></li>`).join('')}</ul><p class="mkc-nota">${rit.fijo ? 'Ritmo fijado por Dirección.' : 'Aprendido de tu calendario. Puedes fijarlo.'}</p>` : '<p class="mkc-nota">Todavía no hay suficientes salidas para aprender tu ritmo.</p>'}</section>
      <section class="card ancho"><header><h2>Qué está funcionando</h2></header>${ap.medidas ? `<div class="mkc-num"><div><b>${ap.medidas}</b><span>piezas medidas de ${ap.publicadas}</span></div><div><b>${ap.alcance.toLocaleString('es')}</b><span>alcance</span></div><div><b>${ap.interacciones.toLocaleString('es')}</b><span>interacciones</span></div><div><b>${ap.contactos.toLocaleString('es')}</b><span>contactos</span></div></div>${ap.canales.length + ap.pilares.length ? '<p class="mkc-nota">Promedio por pieza. Un grupo aparece desde su tercera pieza medida.</p>' : ''}${barras('Por canal', ap.canales)}${barras('Por tema', ap.pilares)}${barras('Por día', ap.dias, d => DIAS[d - 1])}${mejores.length ? `<h3>Las que mejor respondieron</h3><ul>${mejores.map(p => `<li><button data-p="${p.id}"><b>${esc(p.titulo)}</b><span>${esc(CORTO[p.canal] || p.canal)} ${p.pais} · ${esc(fechaLarga(p))}</span></button></li>`).join('')}</ul>` : ''}` : `<p class="mkc-nota">Abre una pieza publicada y anota su alcance, sus interacciones y sus contactos. Con eso el plan elige mejor qué repetir.</p>`}</section></div>`;
  }
  const chipN = n => `<span class="mkc-est ${NIVEL[n][1]}">${NIVEL[n][0]}</span>`;
  async function preparar(m) {
    const d = ventana('Preparar ' + nombreMes(m), '<div class="mkc-imp"><p aria-busy="true">Revisando tu calendario…</p></div><footer></footer>'), caja = d.querySelector('.mkc-imp'), pie = d.querySelector('footer'); let plan;
    try { plan = (await pedir('preparar_mes', { mes: m })).plan; } catch (e) { caja.innerHTML = `<p class="mkc-msj" role="alert">${esc(mensaje(e))}</p>`; return; }
    const prop = plan.propuestas.filter(x => !pais() || x.pais === pais()), hue = plan.huecos.filter(x => !pais() || x.pais === pais()), dd = f => `${DIAS[diaSem(f)].slice(0, 3)} ${+f.slice(8)}`;
    caja.innerHTML = !prop.length && !hue.length ? `<section class="mkc-vacio"><h2>${nombreMes(m)} está completo</h2><p>${(datos.ritmo || { filas: [] }).filas.length ? 'No queda ningún día sin pieza según tu ritmo.' : 'Primero fija tu ritmo de publicación en Piloto.'}</p></section>` :
      `${prop.length ? `<h2>${plural(prop.length, 'pieza propuesta', 'piezas propuestas')}</h2><p>Lo que dejes marcado entra al calendario y espera aprobación. Nada se publica.</p><ul class="mkc-plan">${prop.map((x, i) => { const p = buscar(x.piezaId) || {}; return `<li><label><input type="checkbox" data-i="${i}" checked><span class="mkc-mini">${mini(p) || '<em>Sin imagen</em>'}</span><span><b>${esc(x.titulo)}</b><small>${dd(x.fecha)}, ${esc(x.hora)} · ${esc(x.canal)} ${x.pais}</small><small>${esc(x.razon)}</small></span>${x.tipo === 'reserva' ? '<span class="mkc-est g">Reserva</span>' : '<span class="mkc-est i">Se repite</span>'}</label></li>`; }).join('')}</ul>` : ''}
      ${hue.length ? `<h2>${plural(hue.length, 'día necesita', 'días necesitan')} una pieza nueva</h2><p>No hay nada listo para estos días. Gravicentra no inventa el texto.</p><ul class="mkc-hue">${hue.map((x, i) => `<li><span><b>${dd(x.fecha)}, ${esc(x.hora)}</b><small>${esc(x.canal)} ${x.pais}${x.pilar ? ' · ' + esc(x.pilar) : ''}</small></span>${datos.puede.editar ? `<button class="btn ghost" data-h="${i}">Escribir</button>` : ''}</li>`).join('')}</ul>` : ''}<p class="mkc-msj" role="alert"></p>`;
    poblar(caja);
    caja.querySelectorAll('[data-h]').forEach(b => b.addEventListener('click', () => { const x = hue[+b.dataset.h]; d.cerrarYa(); abrir(null, '', { codigo: x.codigo.replace('AUTO', 'MK'), pais: x.pais, fecha: x.fecha, hora: x.hora, canal: x.canal, pilar: x.pilar }); }));
    if (!prop.length) return;
    pie.innerHTML = '<button class="btn primary" data-ok></button>'; const ok = pie.firstChild, marcadas = () => [...caja.querySelectorAll('[data-i]:checked')].map(c => prop[+c.dataset.i]), contar = () => { const n = marcadas().length; ok.textContent = n ? 'Añadir ' + plural(n, 'pieza', 'piezas') : 'Elige al menos una'; ok.disabled = !n; };
    caja.addEventListener('change', contar); contar();
    ok.addEventListener('click', async () => {
      ok.disabled = true; caja.querySelector('.mkc-msj').textContent = '';
      try { const l = (await pedir('preparar_mes', { mes: m, confirmar: true, elegidas: marcadas().map(x => ({ clave: x.clave, fecha: x.fecha, piezaId: x.piezaId })) })).guardadas; d.cerrarYa(); mes = m; vista = 'aprobar'; aviso(plural(l.length, 'pieza añadida', 'piezas añadidas') + '. Esperan aprobación.'); await cargar(true); }
      catch (e) { caja.querySelector('.mkc-msj').textContent = mensaje(e); contar(); }
    });
  }
  function editarRitmo() {
    const act = new Map((datos.ritmo ? datos.ritmo.filas : []).map(f => [f.pais + '|' + f.canal, f]));
    const d = ventana('Ritmo de publicación', `<div class="mkc-imp"><p>Marca los días en que quieres publicar en cada canal. El piloto busca una pieza para cada uno.</p>${datos.paises.map(k => `<section><h2>${PAIS[k]}</h2><ul class="mkc-rit ed">${CANALES.map(c => { const f = act.get(k + '|' + c) || { dias: [], hora: '10:00' }; return `<li data-r="${k}|${c}"><b>${c}</b><span class="mkc-sd" role="group" aria-label="Días de ${c}">${DIAS.map((x, i) => `<label><input type="checkbox" value="${i + 1}" aria-label="${x}"${f.dias.includes(i + 1) ? ' checked' : ''}><i>${x[0].toUpperCase()}</i></label>`).join('')}</span><input class="o-sel" type="time" aria-label="Hora de ${c}" value="${esc(f.hora)}"></li>`; }).join('')}</ul></section>`).join('')}<p class="mkc-msj" role="alert"></p></div><footer><button class="btn primary" data-ok>Guardar ritmo</button></footer>`);
    d.querySelector('[data-ok]').addEventListener('click', async e => {
      const filas = [...d.querySelectorAll('[data-r]')].map(l => { const [p, canal] = l.dataset.r.split('|'); return { pais: p, canal, dias: [...l.querySelectorAll('[type=checkbox]:checked')].map(c => +c.value), hora: l.querySelector('[type=time]').value }; }).filter(f => f.dias.length);
      e.target.disabled = true; try { await pedir('guardar_ritmo', { filas }); d.cerrarYa(); aviso('Ritmo guardado.'); await cargar(true); } catch (x) { e.target.disabled = false; d.querySelector('.mkc-msj').textContent = mensaje(x); }
    });
  }
  async function consultarBuffer(b) {
    b.disabled = true; b.textContent = 'Consultando…';
    try { const r = await pedir('sincronizar'); aviso(r.bloqueos.length ? r.bloqueos.join(' ') : r.piezas.length ? plural(r.piezas.length, 'pieza actualizada', 'piezas actualizadas') + '.' : 'Sin novedades.'); await cargar(true); } catch (e) { aviso(mensaje(e)); b.disabled = false; b.textContent = 'Consultar Buffer'; }
  }
  // Devuelve la pieza ya medida, o null si se cerró sin anotar.
  function anotar(d, p) {
    const r = p.resultados || {}, campo = (k, t) => `<label>${t}<input class="o-sel" type="number" inputmode="numeric" min="0" step="1" name="${k}" value="${r[k] == null ? '' : r[k]}"></label>`;
    return new Promise(listo => { const x = document.createElement('div'); x.className = 'mkc-conf mkc-med'; x.setAttribute('role', 'dialog'); x.setAttribute('aria-label', 'Resultados de la pieza'); x.innerHTML = `${campo('alcance', 'Personas alcanzadas')}${campo('interacciones', 'Interacciones')}${campo('contactos', 'Contactos recibidos')}<p class="mkc-msj" role="alert"></p><button class="btn primary" data-s>Guardar</button><button class="btn ghost" data-n>Volver</button>`; d.appendChild(x); const f = v => { x.remove(); listo(v); };
      x.querySelector('[data-n]').onclick = () => f(null); x.querySelector('[data-s]').onclick = async e => { const o = {}; x.querySelectorAll('input').forEach(i => { if (i.value !== '') o[i.name] = Number(i.value); }); e.target.disabled = true; try { f((await pedir('medir', { id: p.id, version: p.version, resultados: o })).pieza); } catch (z) { e.target.disabled = false; x.querySelector('.mkc-msj').textContent = mensaje(z); } }; x.querySelector('input').focus(); });
  }
  function enlazar() {
    const on = (s, f) => host.querySelectorAll(s).forEach(b => b.addEventListener('click', () => f(b)));
    on('[data-v]', b => { vista = b.dataset.v; filtro = ''; if (vista === 'piloto' && datos && datos.viejo) cargar(true); pintar(); host.querySelector(`[data-v="${vista}"]`).focus(); });
    on('[data-mes]', b => { mes = correr(+b.dataset.mes); pintar(); host.querySelector(`[data-mes="${b.dataset.mes}"]`).focus(); });
    on('[data-ver]', b => { vista = 'lista'; filtro = b.dataset.ver; pintar(); });
    on('[data-recargar]', () => { error = ''; cargar(true); pintar(); });
    on('[data-preparar]', b => preparar(b.dataset.preparar)); on('[data-ritmo]', () => editarRitmo()); on('[data-sinc]', b => consultarBuffer(b));
    on('[data-importar]', () => importar());
    on('[data-nueva]', () => abrir(null));
    ampliar(host); poblar(host);
    on('[data-p]', b => abrir(b.dataset.p));
    on('[data-decidir]', b => decidir(b.dataset.id, b.dataset.decidir, b));
    const f = host.querySelector('[data-filtro]'); if (f) f.addEventListener('change', () => { filtro = f.value; pintar(); host.querySelector('[data-filtro]').focus(); });
  }
  function poner(p) { if (!datos) return; const i = datos.piezas.findIndex(x => x.id === p.id); if (i < 0) datos.piezas.push(p); else datos.piezas[i] = p; datos.viejo = true; datos.avisos = (datos.avisos || []).filter(a => a.piezaId !== p.id); pintar(); }
  const buscar = id => datos && datos.piezas.find(p => p.id === id);

  const dichoEnvio = r => !r.envio ? '' : r.envio.enviado ? 'Aprobada y programada en Buffer.' : 'Aprobada, pero no se programó. ' + r.envio.bloqueos.join(' ');
  async function decidir(id, decision, boton) {
    const p = buscar(id); if (!p) return null; let motivo = '';
    if (decision === 'rechazar') { motivo = await U.prompt('¿Qué debe cambiar?', { title: 'Pedir cambios', ok: 'Enviar' }); if (motivo == null) return null; if (!motivo.trim()) { aviso('Escribe qué debe cambiar.'); return null; } }
    if (boton) boton.disabled = true;
    try { const r = await pedir('decidir', { id, decision, version: p.version, motivo }); poner(r.pieza); aviso({ aprobar: dichoEnvio(r) || 'Pieza aprobada.', rechazar: 'Cambios pedidos.', retirar: 'La aprobación se retiró.' }[decision]); return r.pieza; }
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

  function abrir(id, dicho, previa) {
    const puede = datos.puede, nueva = !id, p = nueva ? { codigo: '', pais: pais() || (datos.paises[0] || 'GT'), fecha: (mes > hoy().slice(0, 7) ? mes + '-01' : hoy()), hora: '10:00', canal: 'Facebook', formato: '', titulo: '', copy: '', cta: '', hashtags: '', medios: [], textoAlternativo: '', porQueAhora: '', nota: '', estado: 'borrador', version: 0 } : buscar(id); if (previa) Object.assign(p, previa);
    if (!p) return;
    const fija = !nueva && FUERA.includes(p.estado), edita = puede.editar && !fija;
    const dis = edita ? '' : ' disabled', c = (k, t, attrs) => `<label>${t}<input class="o-sel" name="${k}" value="${esc(p[k])}" ${attrs || ''}${dis}></label>`, a = (k, t, n) => `<label class="ancho">${t}<textarea class="o-sel" name="${k}" rows="${n}"${k === 'nota' && puede.editar ? '' : dis}>${esc(p[k])}</textarea></label>`, s = (k, t, o) => `<label>${t}<select class="o-sel" name="${k}"${dis}>${o.map(([v, x]) => `<option value="${esc(v)}"${p[k] === v ? ' selected' : ''}>${esc(x)}</option>`).join('')}</select></label>`;
    const propias = (p.medios || []).filter(propia), verMedios = (p.medios || []).map(u => propia(u) ? 'imagen-' + (propias.indexOf(u) + 1) : u).join(' ');
    const historia = [p.pruebaRequerida && !fija && 'Antes de salir: ' + p.pruebaRequerida, p.proveedor && p.proveedorRef && `${p.proveedor}, referencia ${p.proveedorRef}`, p.aprobacion && p.aprobacion.motivo && `Cambios pedidos: ${p.aprobacion.motivo}`, p.resultadoEnvio, p.repiteDe && 'Repite la pieza ' + p.repiteDe + '.', p.resultados && 'Resultados: ' + [['alcance', 'de alcance'], ['interacciones', 'interacciones'], ['contactos', 'contactos']].filter(([k]) => p.resultados[k] != null).map(([k, t]) => p.resultados[k].toLocaleString('es') + ' ' + t).join(', ') + '.'].filter(Boolean);
    const acc = [];
    if (puede.editar) acc.push(`<button class="btn ${puede.aprobar && p.estado === 'por_aprobar' ? 'ghost' : 'primary'}" data-a="guardar">Guardar</button>`);
    if (!nueva && puede.editar && ['borrador', 'rechazada', 'reserva', 'diferida'].includes(p.estado)) acc.push('<button class="btn ghost" data-a="pedir">Pasar a aprobación</button>');
    if (puede.aprobar && p.estado === 'por_aprobar') acc.unshift('<button class="btn primary" data-a="aprobar">Aprobar</button><button class="btn ghost" data-a="rechazar">Pedir cambios</button>');
    if (puede.aprobar && p.estado === 'aprobada') acc.push('<button class="btn ghost" data-a="enviar">Programar en Buffer</button><button class="btn ghost" data-a="retirar">Retirar aprobación</button>');
    if (puede.aprobar && ['programada', 'por_verificar', 'enviando'].includes(p.estado)) acc.push('<button class="btn ghost" data-a="salio">Ya salió</button><button class="btn ghost" data-a="nosalio">No salió</button>');
    if (!nueva && edita && Orbit.marketingMontaje && p.canal !== 'Email') acc.push('<button class="btn ghost" data-a="imagen">Montar imagen</button>');
    if (propias.length) acc.push('<button class="btn ghost" data-a="bajar">Descargar imagen</button>');
    if (p.estado === 'publicada' && puede.editar) acc.push(`<button class="btn ${p.resultados ? 'ghost' : 'primary'}" data-a="medir">${p.resultados ? 'Cambiar resultados' : 'Anotar resultados'}</button>`);
    if (p.url) acc.push(`<a class="btn ghost" href="${esc(p.url)}" target="_blank" rel="noopener noreferrer">Ver publicación</a>`);
    let d; const leer = () => { const o = {}; d.querySelectorAll('[name]').forEach(e => { if (!e.disabled) o[e.name] = e.name === 'medios' ? e.value.split(/\s+/).filter(Boolean).map(v => propias[+(/^imagen-(\d+)$/.exec(v) || [])[1] - 1] || v) : e.value.trim(); }); return o; };
    let inicial = ''; const sucia = () => JSON.stringify(leer()) !== inicial;
    d = ventana(nueva ? 'Nueva pieza' : p.titulo, `<div class="mkc-det"><aside>${muestra(p)}</aside><form novalidate>
      <div class="mkc-linea">${chip(p.estado)}<b>${esc(fechaLarga(p))}</b>${p.codigo ? `<small>${esc(p.codigo)}</small>` : ''}</div>
      ${fija ? `<p class="mkc-por">${p.estado === 'publicada' ? 'Ya está publicada.' : 'Está programada fuera de Gravicentra. Para cambiarla, retírala primero en ' + esc(p.proveedor || 'esa herramienta') + '.'}</p>` : ''}${historia.map(h => `<p class="mkc-por">${esc(h)}</p>`).join('')}
      <div class="mkc-f">${nueva ? c('codigo', 'Código', 'placeholder="MES-PAIS-01" required') : ''}${s('pais', 'País', datos.paises.map(x => [x, PAIS[x]]))}${c('fecha', 'Fecha', 'type="date"')}${c('hora', 'Hora local', 'type="time"')}${s('canal', 'Canal', CANALES.map(x => [x, x]))}${c('formato', 'Formato')}${c('pilar', 'Tema')}
      <label class="ancho">Título<input class="o-sel" name="titulo" value="${esc(p.titulo)}"${dis}></label>${a('copy', 'Texto', 13)}<label class="ancho">Llamado a la acción<input class="o-sel" name="cta" value="${esc(p.cta)}"${dis}></label><label class="ancho">Hashtags<input class="o-sel" name="hashtags" value="${esc(p.hashtags)}"${dis}></label><label class="ancho">${propias.length ? 'Imágenes y videos (borra «imagen-1» para quitarla)' : 'Enlaces de la imagen o el video'}<input class="o-sel" name="medios" value="${esc(verMedios)}"${dis}></label>${a('textoAlternativo', 'Descripción de la imagen para quien no la ve', 2)}${a('porQueAhora', 'Por qué ahora', 2)}${a('nota', 'Nota interna', 4)}</div>
      <p class="mkc-msj" role="alert"></p></form></div><footer>${acc.join('')}</footer>`, async () => !sucia() || confirmar(d, 'Hay cambios sin guardar.', 'Cerrar sin guardar'));
    inicial = JSON.stringify(leer()); ampliar(d); poblar(d);
    const msj = t => { d.querySelector('.mkc-msj').textContent = t; }, reabrir = (q, t) => { poner(q); d.cerrarYa(); abrir(q.id, t); };
    if (dicho) { const q = document.createElement('p'); q.className = 'mkc-dicho'; q.setAttribute('role', 'status'); q.textContent = dicho; d.querySelector('.mkc-linea').before(q); }
    const ocupado = v => d.querySelectorAll('footer button').forEach(b => { b.disabled = v; });
    d.querySelector('form').addEventListener('submit', e => e.preventDefault());
    d.querySelectorAll('[data-a]').forEach(b => b.addEventListener('click', async () => {
      const k = b.dataset.a; msj('');
      if (k !== 'guardar' && sucia()) return msj('Guarda los cambios antes de seguir.');
      if (k === 'medir') { const q = await anotar(d, p); return q ? reabrir(q, 'Resultados guardados.') : undefined; }
      if (k === 'bajar') return descargar(p).catch(e => msj(mensaje(e)));
      if (k === 'imagen') return estudio(p, q => reabrir(q, 'Imagen guardada en la pieza.' + (p.estado === 'aprobada' ? ' Necesita aprobarse otra vez.' : '')));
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
        const r = await pedir('decidir', { id: p.id, decision: k, version: p.version, motivo }); reabrir(r.pieza, dichoEnvio(r));
      } catch (e) { ocupado(false); msj(mensaje(e)); }
    }));
  }
  const preguntar = (d, t) => new Promise(r => { const x = document.createElement('div'); x.className = 'mkc-conf'; x.innerHTML = `<label>${esc(t)}<input class="o-sel"></label><button class="btn primary" data-s>Aceptar</button><button class="btn ghost" data-n>Volver</button>`; d.appendChild(x); const i = x.querySelector('input'), f = v => { x.remove(); r(v); }; x.querySelector('[data-s]').onclick = () => f(i.value); x.querySelector('[data-n]').onclick = () => f(null); i.addEventListener('keydown', e => { if (e.key === 'Enter') f(i.value); }); i.focus(); });

  /* ---- montar la imagen: foto propia o creada, logotipo, textos y pie legal ---- */
  const usd = n => 'USD ' + Number(n || 0).toFixed(2).replace('.', ',');
  const archivo = f => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = () => no(new Error('No se pudo leer el archivo.')); r.readAsDataURL(f); });
  function estudio(p, listo) {
    const M = Orbit.marketingMontaje, marca = datos.marca && datos.marca.pais[p.pais], F = datos.fotos || { bloqueos: [] }, n = (p.medios || []).length;
    if (!marca) { const v = ventana('Montar imagen', `<section class="mkc-vacio"><h2>Primero, la marca de ${PAIS[p.pais]}</h2><p>${datos.puede.aprobar ? 'El montaje usa tu logotipo, tu color y tu pie legal. Se configuran una sola vez.' : 'Dirección debe configurar el logotipo, el color y el pie legal.'}</p>${datos.puede.aprobar ? '<button class="btn primary" data-m>Configurar la marca</button>' : ''}</section>`); const b = v.querySelector('[data-m]'); if (b) b.addEventListener('click', () => { v.cerrarYa(); editarMarca(() => estudio(p, listo)); }); return; }
    const medida = M.esHistoria(p.canal) ? '1024x1024' : '1536x1024', listaFotos = F.activo && datos.puede.aprobar;
    let foto = null, fotoId = '', guardado = true;
    const d = ventana('Montar imagen', `<div class="mkc-det mkc-est2"><aside><div class="mkc-pub"><canvas role="img" aria-label="Vista previa de la pieza" hidden></canvas><div class="mkc-arte" data-sin><b>Elige una foto</b><small>Aquí verás la pieza terminada</small></div></div><p class="mkc-msj" data-av role="status"></p></aside><form novalidate>
      <section><h2>1. La foto</h2><label class="mkc-sube">Subir una foto<input type="file" accept="image/png,image/jpeg,image/webp"></label>
      ${listaFotos ? `<label class="ancho">O descríbela y Gravicentra la crea<textarea class="o-sel" data-desc rows="4" maxlength="1500">${esc(p.textoAlternativo)}</textarea></label><p class="mkc-nota">Reserva ${usd(F.porFotoUsd)} por foto. Este mes van <b data-gasto>${usd(F.gastadoUsd)}</b> de ${usd(F.limiteUsd)}.</p><button type="button" class="btn ghost" data-crear>Crear foto</button>` : `<p class="mkc-nota">${datos.puede.aprobar ? 'Crear fotos con inteligencia artificial está apagado.' : 'Solo Dirección puede crear fotos con inteligencia artificial.'}</p>`}<div class="mkc-fotos" data-fotos></div></section>
      <section><h2>2. El texto</h2><div class="mkc-f"><label class="ancho">Antetítulo<input class="o-sel" data-t="antetitulo" maxlength="60" value=""></label><label class="ancho">Titular<textarea class="o-sel" data-t="titulo" rows="2" maxlength="140">${esc(p.titulo)}</textarea></label><label class="ancho">Bajada<textarea class="o-sel" data-t="bajada" rows="2" maxlength="160">${esc(p.cta)}</textarea></label>
      <label>Fondo del texto<select class="o-sel" data-t="fondo"><option value="oscuro">Oscuro</option><option value="claro">Claro</option></select></label><label>Encuadre vertical<input type="range" data-t="foco" min="0" max="1" step="0.05" value="0.35"></label>${n ? `<label>Dónde va<select class="o-sel" data-lugar>${p.medios.map((_, i) => `<option value="${i}">Reemplaza la ${i + 1}</option>`).join('')}${n < 10 ? `<option value="${n}">Se añade al final</option>` : ''}</select></label>` : ''}</div></section>
      <p class="mkc-msj" data-er role="alert"></p></form></div><footer><button class="btn primary" data-guardar disabled>Usar esta imagen</button>${datos.puede.aprobar ? '<button class="btn ghost" data-marca>Cambiar la marca</button>' : ''}</footer>`, async () => guardado || confirmar(d, 'La imagen todavía no está guardada en la pieza.', 'Cerrar sin guardar'));
    const $ = q => d.querySelector(q), er = t => { $('[data-er]').textContent = t; }, lienzo = $('canvas'), botonG = $('[data-guardar]'); let logo;
    async function pintarPieza() {
      if (!foto) return; if (!logo) { [logo] = await Promise.all([M.cargar(marca.logo), M.fuentes()]); }
      const t = k => $(`[data-t="${k}"]`).value.trim(), av = M.dibujar(lienzo, { foto, logo, color: datos.marca.color, pie: marca.pie, antetitulo: t('antetitulo'), titulo: t('titulo'), bajada: t('bajada'), fondo: t('fondo'), foco: +t('foco'), historia: M.esHistoria(p.canal) });
      if (!t('titulo')) av.push('Escribe el titular.');
      lienzo.hidden = false; $('[data-sin]').hidden = true; $('[data-av]').textContent = av.join(' '); botonG.disabled = av.length > 0; guardado = false;
    }
    const usar = async (src, id) => { foto = await M.cargar(src); fotoId = id || ''; await pintarPieza(); };
    async function anteriores() {
      const r = await pedir('fotos', { id: p.id }); if (!d.isConnected || !r.imagenes.length) return; const c = $('[data-fotos]');
      c.innerHTML = '<b>Fotos creadas para esta pieza</b>' + r.imagenes.map((x, i) => `<button type="button" data-f="${x.id}" aria-label="Usar la foto ${i + 1}"><img data-media="${x.id}" alt=""></button>`).join(''); poblar(c);
      c.querySelectorAll('[data-f]').forEach(b => b.addEventListener('click', () => traer([b.dataset.f], false)[0].then(u => usar(u, b.dataset.f)).catch(e => er(mensaje(e)))));
    }
    d.querySelector('form').addEventListener('submit', e => e.preventDefault());
    d.querySelectorAll('[data-t]').forEach(e => e.addEventListener('input', () => pintarPieza().catch(x => er(mensaje(x)))));
    $('input[type=file]').addEventListener('change', async e => { const f = e.target.files[0]; if (!f) return; er(''); try { await usar(await archivo(f)); } catch (x) { er(mensaje(x)); } e.target.value = ''; });
    const mb = $('[data-marca]'); if (mb) mb.addEventListener('click', async () => { if (!guardado && !(await confirmar(d, 'La imagen todavía no está guardada en la pieza.', 'Cambiar la marca'))) return; d.cerrarYa(); editarMarca(() => estudio(p, listo)); });
    const cb = $('[data-crear]'); if (cb) cb.addEventListener('click', async () => {
      er(''); const q = { id: p.id, version: p.version, descripcion: $('[data-desc]').value.trim(), medida };
      cb.disabled = true;
      try {
        const r = await pedir('crear_foto', q); if (r.bloqueos.length) return er(r.bloqueos.join(' '));
        if (!(await confirmar(d, `Se creará una foto con OpenAI. Se reservan ${usd(F.porFotoUsd)} de tu límite del mes.`, 'Crear foto'))) return;
        cb.textContent = 'Creando la foto…'; const f = await pedir('crear_foto', Object.assign({ confirmar: true, intento: crypto.randomUUID() }, q));
        if (!f.creada) { er(f.bloqueos.join(' ')); cargar(true); return; }
        F.gastadoUsd += f.costoUsd; $('[data-gasto]').textContent = usd(F.gastadoUsd); await usar('data:' + f.mime + ';base64,' + f.datos, f.foto); anteriores().catch(() => {});
      } catch (e) { er(mensaje(e)); anteriores().catch(() => {}); } finally { cb.disabled = false; cb.textContent = 'Crear foto'; }
    });
    botonG.addEventListener('click', async () => {
      botonG.disabled = true; er(''); const l = $('[data-lugar]');
      try { const r = await pedir('guardar_imagen', Object.assign({ id: p.id, version: p.version, fotoId, lugar: l ? +l.value : n }, M.exportar(lienzo))); d.cerrarYa(); listo(r.pieza); }
      catch (e) { botonG.disabled = false; er(mensaje(e)); }
    });
    if (listaFotos) anteriores().catch(() => {});
  }
  function editarMarca(listo) {
    const m = datos.marca || { color: '#C5162E', pais: {} }, logos = {};
    datos.paises.forEach(x => { logos[x] = (m.pais[x] || {}).logo || ''; });
    const d = ventana('Marca de las piezas', `<div class="mkc-imp"><p>Se usa en todas las imágenes que montes aquí. Cambiarla no toca las que ya guardaste.</p><div class="mkc-f"><label>Color principal<input type="color" class="o-sel" data-color value="${esc(m.color.toLowerCase())}"></label></div>
      ${datos.paises.map(x => { const q = m.pais[x] || { pie: [] }; return `<section class="mkc-marca" data-pais="${x}"><h2>${PAIS[x]}</h2><img alt="Logotipo de ${PAIS[x]}" ${logos[x] ? `src="${esc(logos[x])}"` : 'hidden'}><label class="mkc-sube">${logos[x] ? 'Cambiar logotipo' : 'Elegir logotipo'}<input type="file" accept="image/png,image/jpeg,image/webp"></label><label>Nombre legal<input class="o-sel" data-l maxlength="120" value="${esc(q.pie[0])}"></label><label>Registro o leyenda<input class="o-sel" data-l maxlength="120" value="${esc(q.pie[1])}"></label></section>`; }).join('')}
      <p class="mkc-msj" role="alert"></p></div><footer><button class="btn primary" data-g>Guardar la marca</button></footer>`), msj = t => { d.querySelector('.mkc-msj').textContent = t; };
    d.querySelectorAll('[data-pais]').forEach(s => s.querySelector('input[type=file]').addEventListener('change', async e => { const f = e.target.files[0]; if (!f) return; if (f.size > 200000) return msj('El logotipo debe pesar menos de 200 KB.'); try { const u = await archivo(f), i = s.querySelector('img'); await Orbit.marketingMontaje.cargar(u); logos[s.dataset.pais] = i.src = u; i.hidden = false; msj(''); } catch (x) { msj(mensaje(x)); } }));
    d.querySelector('[data-g]').addEventListener('click', async e => {
      const q = { color: d.querySelector('[data-color]').value, pais: Object.assign({}, m.pais) }; let falta = '';
      d.querySelectorAll('[data-pais]').forEach(s => { const x = s.dataset.pais, pie = [...s.querySelectorAll('[data-l]')].map(i => i.value.trim()).filter(Boolean); if (!pie.length && !logos[x]) delete q.pais[x]; else if (!pie.length || !logos[x]) falta = PAIS[x]; else q.pais[x] = { pie, logo: logos[x] }; });
      if (falta) return msj('Completa el logotipo y el nombre legal de ' + falta + '.');
      e.target.disabled = true; try { const r = await pedir('guardar_marca', { marca: q }); datos.marca = r.marca; d.cerrarYa(); aviso('Marca guardada.'); listo(); } catch (x) { e.target.disabled = false; msj(mensaje(x)); }
    });
  }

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
