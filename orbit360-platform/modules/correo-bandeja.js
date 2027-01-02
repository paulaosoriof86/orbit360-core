/* ============================================================
   Orbit 360 · Correo · bandeja personal
   Recibidos y enviados reales del buzón conectado, correos
   borradores, envío y vínculo a las fichas. Usa la capa Orbit.correo.
   ============================================================ */
window.Orbit = window.Orbit || {};
Orbit.modules = Orbit.modules || {};
Orbit.modules.correo = (function () {
  const U = Orbit.ui, K = Orbit.kit, C = () => Orbit.correo, S = () => Orbit.store, esc = v => U.esc(v == null ? '' : String(v));
  const TIPOS = [['cliente', 'Cliente', 'clientes', r => r.nombre], ['poliza', 'Póliza', 'polizas', r => [r.numero, r.ramo].filter(Boolean).join(' · ')], ['reclamo', 'Siniestro', 'reclamos', r => [r.numero, r.tipo].filter(Boolean).join(' · ')], ['negocio', 'Negocio', 'negocios', r => r.titulo || r.nombre || r.ramo], ['gestion', 'Gestión', 'gestiones', r => r.titulo || r.tipo], ['aseguradora', 'Aseguradora', 'aseguradoras', r => r.nombre]];
  let carpeta = 'recibidos', sel = null, host, abierto = null, busca = '', turno = 0;

  const hora = f => { const d = new Date(f); return isNaN(d) ? '' : d.toLocaleString('es-GT', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }); };
  const pesa = n => n > 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB';
  const viva = () => host && host.isConnected && host.querySelector('.mail-wrap');

  function render(h) {
    host = h; sel = null; abierto = null;
    host.innerHTML = `<div class="page">
      ${K.banner({ icon: '✉', title: 'Correo', sub: 'Tu buzón, con cada mensaje en la ficha que le corresponde', features: [], actions: `<button class="btn primary" id="cr-new" style="background:rgba(255,255,255,.14);border-color:rgba(255,255,255,.28)">✏ Escribir</button>` })}
      <div id="cr-estado"></div>
      <div class="mail-wrap"><div class="mail-side" id="cr-carpetas"></div>
        <div class="mail-list"><div style="padding:9px 11px;border-bottom:1px solid var(--line-2)"><input class="o-sel" id="cr-busca" type="search" placeholder="Buscar" aria-label="Buscar en el correo" style="width:100%"></div><div id="mail-list"></div></div>
        <div class="mail-read" id="mail-read"></div></div></div>`;
    host.querySelector('#cr-new').addEventListener('click', () => redactar({}));
    const b = host.querySelector('#cr-busca'); b.value = busca; b.addEventListener('input', () => { busca = b.value; paint(); });
    paint(); C().cargar().then(() => C().revisar());
    if (window.__orbitCompose) { const pre = window.__orbitCompose; window.__orbitCompose = null; setTimeout(() => redactar(pre), 60); }
  }
  document.addEventListener('orbit:correo', () => { if (viva()) paint(); });

  function cabecera(st) {
    const caja = (cls, t, btn) => `<div class="cfg-note" style="margin-bottom:14px;${cls}display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px"><span>${t}</span><span style="display:flex;gap:8px">${btn}</span></div>`, alerta = 'border-left:3px solid var(--warn);';
    if (!st.cargado) return caja('', 'Abriendo tu correo…', '');
    if (st.conectado) return caja(st.error ? alerta : '', `<b>${esc(st.cuenta)}</b> · ${st.error ? esc(st.error) : C().revisando() ? 'Revisando si hay correos nuevos…' : st.revisado ? 'Revisado ' + esc(hora(st.revisado)) : 'Conectado'}`, '<button class="btn ghost sm" data-a="revisar">Revisar ahora</button><button class="btn ghost sm" data-a="salir">Desconectar</button>');
    if (st.estado === 'clave_rechazada') return caja(alerta, 'Tu correo rechazó la clave guardada. Vuelve a conectarlo para seguir recibiendo.', '<button class="btn primary sm" data-a="conectar">Volver a conectar</button>');
    if (st.error) return caja(alerta, esc(st.error), '<button class="btn ghost sm" data-a="recargar">Reintentar</button>');
    return caja(alerta, 'Conecta tu correo para recibirlo aquí. Solo tú verás tu bandeja; lo que vincules a una ficha lo verá quien tenga acceso a ella.', '<button class="btn primary sm" data-a="conectar">Conectar mi correo</button>');
  }
  function filas(st) {
    const q = busca.trim().toLowerCase(), base = carpeta === 'preparados' ? st.preparados : carpeta === 'sin' ? st.mensajes.filter(m => m.carpeta === 'recibidos' && !m.vinculo) : carpeta === 'destacados' ? st.mensajes.filter(m => m.destacado) : st.mensajes.filter(m => m.carpeta === carpeta);
    return q ? base.filter(m => [m.asunto, m.de, m.deNombre, [].concat(m.para).join(' '), m.extracto, m.vinculo && m.vinculo.label].join(' ').toLowerCase().includes(q)) : base;
  }
  function paint() {
    const st = C().estado(), cuantos = { recibidos: C().noLeidos(), preparados: st.preparados.length + st.sinConfirmar.length };
    const ce = host.querySelector('#cr-estado'); ce.innerHTML = cabecera(st);
    ce.querySelectorAll('[data-a]').forEach(b => b.addEventListener('click', () => ({ revisar: () => { C().revisar(); paint(); }, recargar: () => C().cargar(true), conectar, salir })[b.dataset.a]()));
    const cc = host.querySelector('#cr-carpetas'); cc.innerHTML = [['recibidos', '📥 Recibidos'], ['sin', '🔗 Sin vincular'], ['enviados', '📤 Enviados'], ['destacados', '⭐ Destacados'], ['preparados', '📝 Borradores']].map(f => `<button class="mail-folder ${carpeta === f[0] ? 'on' : ''}" data-f="${f[0]}">${f[1]}${cuantos[f[0]] ? `<span class="mail-badge">${cuantos[f[0]]}</span>` : ''}</button>`).join('');
    cc.querySelectorAll('[data-f]').forEach(b => b.addEventListener('click', () => { carpeta = b.dataset.f; sel = abierto = null; paint(); }));
    const arr = filas(st), list = host.querySelector('#mail-list');
    const vacio = carpeta === 'preparados' ? 'No hay borradores.' : !st.conectado ? 'Aquí aparecerán tus correos cuando conectes tu buzón.' : 'No hay correos en esta carpeta.';
    const dudosos = carpeta === 'preparados' ? st.sinConfirmar.map(x => `<div class="mail-item" style="border-left:3px solid var(--warn)"><div class="mail-subj">${esc(x.asunto || '(sin asunto)')}</div><div class="mail-snippet" style="white-space:normal">No se confirmó si salió para ${esc(x.para.join(', '))} (${esc(hora(x.fecha))}). Pregunta antes de repetirlo.</div><button class="btn ghost sm" data-ok-envio="${esc(x.id)}" style="margin-top:6px">Ya lo revisé</button></div>`).join('') : '';
    list.innerHTML = dudosos + (arr.map(m => `<div class="mail-item ${m.leido === false ? 'unread' : ''} ${sel === m.id ? 'sel' : ''}" data-id="${esc(m.id)}" role="button" tabindex="0">
      <div class="mail-item-top"><b>${esc(carpeta === 'preparados' || m.carpeta === 'enviados' ? 'Para ' + ([].concat(m.para).join(', ') || 'sin destinatario') : m.deNombre || m.de)}</b><span class="mail-date">${esc(hora(m.fecha))}</span></div>
      <div class="mail-subj">${m.destacado ? '⭐ ' : ''}${esc(m.asunto)}</div><div class="mail-snippet">${esc(m.extracto || (m.cuerpo || '').slice(0, 90))}</div>
      ${m.vinculo ? `<span class="mail-link">🔗 ${esc(m.vinculo.label)}</span>` : carpeta === 'preparados' ? '' : '<span class="mail-link off">sin vincular</span>'}</div>`).join('') || `<div class="muted" style="padding:24px;text-align:center">${vacio}</div>`);
    list.querySelectorAll('[data-ok-envio]').forEach(b => b.addEventListener('click', () => C().revisado(b.dataset.okEnvio).catch(e => U.toast(C().mensaje(e)))));
    list.querySelectorAll('.mail-item[data-id]').forEach(el => { const ir = () => abrir(el.dataset.id); el.addEventListener('click', ir); el.addEventListener('keydown', e => { if (e.key === 'Enter') ir(); }); });
    lectura(st);
  }
  async function abrir(id) {
    sel = id; const t = ++turno; abierto = null; paint(); if (window.innerWidth < 900) host.querySelector('#mail-read').scrollIntoView({ behavior: 'smooth', block: 'nearest' }); if (carpeta === 'preparados') return;
    try { const m = await C().leer(id); if (t === turno) { abierto = m; if (viva()) paint(); } } catch (e) { if (t === turno) { abierto = { id, error: C().mensaje(e) }; if (viva()) paint(); } }
  }
  function lectura(st) {
    const r = host.querySelector('#mail-read'), prep = carpeta === 'preparados', m = (prep ? st.preparados : st.mensajes).find(x => x.id === sel);
    if (!m) { r.innerHTML = '<div class="mail-empty">Selecciona un correo para leerlo.</div>'; return; }
    const cuerpo = prep ? m.cuerpo : abierto && abierto.id === m.id ? abierto.error || m.cuerpo || '(Este correo no tiene texto.)' : 'Abriendo…';
    r.innerHTML = `<div class="mail-read-h"><div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px"><b style="font-family:var(--f-display);font-size:17px;overflow-wrap:anywhere">${esc(m.asunto)}</b>${prep ? '' : `<button class="btn ghost sm" id="mr-star" aria-label="Destacar">${m.destacado ? '⭐' : '☆'}</button>`}</div>
        ${prep ? '' : `<div class="mail-meta"><b>${esc(m.deNombre || m.de)}</b> &lt;${esc(m.de)}&gt; · ${esc(hora(m.fecha))}</div>`}<div class="mail-meta" style="overflow-wrap:anywhere">Para ${esc([].concat(m.para).join(', ') || 'sin destinatario')}</div>
        ${prep ? '<div class="cfg-note" style="margin-top:9px;border-left:3px solid var(--warn)">Borrador, <b>sin enviar</b>.</div>' : `<div class="mail-vinc">${m.vinculo ? `🔗 <b>${esc(m.vinculo.label)}</b>` : '<span class="muted">Sin vincular</span>'} <button class="btn ghost sm" id="mr-link">${m.vinculo ? 'Cambiar' : 'Vincular'}</button></div>`}</div>
      <div class="mail-body" style="overflow-wrap:anywhere">${esc(cuerpo)}</div>
      ${(m.adjuntos || []).length ? `<div class="mail-adj">${m.adjuntos.map((a, i) => prep || !a.parte ? `<span class="mail-chip">📎 ${esc(prep ? a : a.nombre)}</span>` : `<button class="mail-chip" data-adj="${i}" style="cursor:pointer">📎 ${esc(a.nombre)} · ${pesa(a.bytes)}</button>`).join('')}</div>` : ''}
      <div class="mail-actions">${prep ? `<button class="btn primary sm" id="mr-seguir">Revisar y enviar</button><button class="btn ghost sm" id="mr-quitar">Descartar</button>` : `<button class="btn primary sm" id="mr-reply">↩ Responder</button>${m.para.length > 1 && m.carpeta !== 'enviados' ? '<button class="btn ghost sm" id="mr-todos">Responder a todos</button>' : ''}`}
        ${(m.vinculo && m.vinculo.clienteId) || m.clienteId ? '<button class="btn ghost sm" id="mr-cliente">Ver cliente</button>' : ''}</div>`;
    const en = (id, f) => { const b = r.querySelector('#' + id); if (b) b.addEventListener('click', f); }, cuida = f => async () => { try { await f(); } catch (e) { U.toast(C().mensaje(e)); } };
    en('mr-star', cuida(() => C().destacar(m.id))); en('mr-link', () => vincularUI(m));
    en('mr-reply', () => responder(m)); en('mr-todos', () => responder(m, true));
    en('mr-cliente', () => { location.hash = '#/cliente360?c=' + encodeURIComponent((m.vinculo && m.vinculo.clienteId) || m.clienteId); });
    en('mr-seguir', () => redactar({ borrador: m.id, para: m.para, asunto: m.asunto, cuerpo: m.cuerpo, clienteId: m.clienteId, vinculo: m.vinculo })); en('mr-quitar', cuida(async () => { await C().descartar(m.id); sel = null; }));
    r.querySelectorAll('[data-adj]').forEach(b => b.addEventListener('click', cuida(async () => {
      b.disabled = true; try { const a = await C().adjunto(m.id, m.adjuntos[+b.dataset.adj].parte), bin = atob(a.base64), u8 = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
        // Se descarga como archivo, nunca se abre dentro de la plataforma.
        const url = URL.createObjectURL(new Blob([u8], { type: 'application/octet-stream' })), l = document.createElement('a'); l.href = url; l.download = a.nombre; l.click(); setTimeout(() => URL.revokeObjectURL(url), 30000); } finally { b.disabled = false; }
    })));
  }

  function vincularUI(m) {
    const act = m.vinculo || {}, tipoDe = t => TIPOS.find(x => x[0] === t) || TIPOS[0];
    const opciones = (t, q) => { const x = tipoDe(t), f = q.trim().toLowerCase(); return (S().all(x[2]) || []).map(r => [r.id, String(x[3](r) || 'Sin nombre') + (t === 'negocio' || t === 'gestion' || t === 'poliza' || t === 'reclamo' ? ' · ' + ((S().get('clientes', r.clienteId) || {}).nombre || '') : '')]).filter(o => !f || o[1].toLowerCase().includes(f) || o[0] === act.id && !q).sort((a, b) => a[1].localeCompare(b[1])); };
    const back = ventana('Vincular correo', `<label class="ce-l">Tipo de ficha<select id="vl-tipo" class="o-sel">${TIPOS.map(t => `<option value="${t[0]}" ${t[0] === act.tipo ? 'selected' : ''}>${t[1]}</option>`).join('')}</select></label>
      <label class="ce-l" style="margin-top:10px">Buscar<input id="vl-q" class="o-sel" type="search" placeholder="Nombre o número"></label><label class="ce-l" style="margin-top:10px">Ficha<select id="vl-id" class="o-sel" size="6" style="height:auto"></select></label>
      <div class="muted" id="vl-n" style="font-size:11.5px;margin-top:6px"></div><div class="cfg-note" style="margin-top:10px">El mensaje quedará en la ficha y lo verá quien tenga acceso a ella.</div>`, async b => {
      const id = b.querySelector('#vl-id').value; if (!id) throw new Error('Elige una ficha de la lista.'); await C().vincular(m.id, { tipo: b.querySelector('#vl-tipo').value, id }); U.toast('Correo vinculado.');
    }, 'Vincular', act.id ? ['Quitar vínculo', async () => { await C().vincular(m.id, null); U.toast('Vínculo quitado.'); }] : null);
    const ver = () => { const o = opciones(back.querySelector('#vl-tipo').value, back.querySelector('#vl-q').value), v = o.slice(0, 200); back.querySelector('#vl-id').innerHTML = v.map(x => `<option value="${esc(x[0])}" ${x[0] === act.id ? 'selected' : ''}>${esc(x[1])}</option>`).join(''); back.querySelector('#vl-n').textContent = o.length > 200 ? 'Se muestran 200 de ' + o.length + '. Escribe para acotar.' : o.length ? '' : 'No hay fichas con ese texto.'; };
    back.querySelector('#vl-tipo').addEventListener('change', ver); back.querySelector('#vl-q').addEventListener('input', ver); ver();
  }

  const aB64 = file => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1] || ''); r.onerror = () => no(new Error('No se pudo leer ' + file.name + '.')); r.readAsDataURL(file); });
  function redactar(pre) {
    const st = C().estado(), cli = pre.clienteId && S().get('clientes', pre.clienteId), docs = ((cli && Array.isArray(cli.documentos)) ? cli.documentos : []).filter(d => d && (d.documentRef || d.fileId || d.archivoRef || d.driveUrl || d.externalUrl || d.url)), adj = [], v = pre.vinculo;
    const asunto = pre.asunto || (v && v.tipo === 'cliente' ? 'Gestión · ' + v.label + (pre.poliza ? ' · Póliza ' + pre.poliza : '') : '');
    let envio = C().nuevoEnvio();
    const leer = b => ({ para: b.querySelector('#rd-para').value, cc: b.querySelector('#rd-cc').value, asunto: b.querySelector('#rd-asunto').value, cuerpo: b.querySelector('#rd-cuerpo').value });
    const revisa = d => { if (pre.autorizar && !pre.autorizar({ clienteId: pre.clienteId, canal: 'correo', destino: d.para, asunto: d.asunto, mensaje: d.cuerpo, adjuntos: adj.map(a => a.nombre) })) throw new Error('Vuelve a revisar el destinatario, el contenido y los documentos en Cotizador o Comparativo.'); };
    const guardar = async b => {
      const d = leer(b); revisa(d); if (adj.length && !await U.confirm('El borrador guarda el texto, pero no los archivos adjuntos. Tendrás que agregarlos otra vez al enviarlo.', { title: 'Guardar borrador', ok: 'Guardar sin archivos' })) return false;
      const [n] = await C().preparar({ para: [d.para, d.cc].filter(Boolean).join(', '), asunto: d.asunto, cuerpo: d.cuerpo, clienteId: pre.clienteId, vinculo: v }); if (pre.borrador) await C().descartar(pre.borrador);
      U.toast('Borrador guardado, sin enviar.'); carpeta = 'preparados'; sel = n.id; if (viva()) paint();
    };
    const mandar = async b => {
      const d = leer(b); revisa(d); if (!d.asunto.trim() && !await U.confirm('El correo no tiene asunto. ¿Lo envías así?', { title: 'Sin asunto', ok: 'Enviar así' })) return false;
      let r; try { r = await C().enviar(Object.assign(d, { envio, responde: pre.responde, borrador: pre.borrador, vinculo: v && v.tipo === 'cobro' && pre.clienteId ? { tipo: 'cliente', id: pre.clienteId } : v && { tipo: v.tipo, id: v.id }, adjuntos: adj.map(a => ({ nombre: a.nombre, tipo: a.tipo, base64: a.base64 })) })); }
      catch (e) { if ((e.details || {}).code) envio = C().nuevoEnvio(); else if (!e.code || /unavailable|deadline|internal/.test(e.code)) throw new Error('No hubo respuesta del servidor. Vuelve a pulsar Enviar: si ya había salido, no se enviará otra vez.'); throw e; }
      if (r.estado === 'no_enviado') { envio = C().nuevoEnvio(); throw new Error(r.motivo || 'El correo no se envió. Inténtalo de nuevo.'); }
      if (r.estado === 'incierto') { carpeta = 'preparados'; sel = null; if (viva()) paint(); U.toast('No se pudo confirmar si el correo salió. Antes de repetirlo, pregunta a quien debía recibirlo.'); return; }
      const mal = (r.rechazados || []).length; U.toast(mal ? 'Enviado, excepto a ' + r.rechazados.join(', ') + ': esa dirección fue rechazada.' : (r.avisos || []).includes('copia') ? 'Correo enviado. No se pudo dejar la copia en tu buzón; sí queda registrado aquí.' : 'Correo enviado.');
      carpeta = 'enviados'; sel = r.mensaje ? r.mensaje.id : null; if (viva()) { paint(); if (sel) abrir(sel); }
    };
    const puede = st.puedeEnviar, porque = puede ? `Saldrá desde <b>${esc(st.cuenta)}</b> y quedará en Enviados${v ? ' y en la ficha de <b>' + esc(v.label) + '</b>' : ''}.` : st.conectado ? 'Por ahora solo puedes guardar borradores. ' + esc(st.motivoEnvio || 'Tu rol no puede enviar correos.') : 'Conecta tu correo para enviar. Mientras tanto puedes guardar el borrador.';
    const back = ventana(pre.responde ? 'Responder' : 'Escribir correo', `<label class="ce-l">Para<input id="rd-para" class="o-sel" value="${esc(pre.para)}" autocapitalize="none"></label><div class="cgrid" style="margin-top:11px"><label class="ce-l">Copia<input id="rd-cc" class="o-sel" value="${esc(pre.cc)}" autocapitalize="none"></label><label class="ce-l">Asunto<input id="rd-asunto" class="o-sel" value="${esc(asunto)}"></label></div>
      <label class="ce-l" style="margin-top:11px">Mensaje<textarea id="rd-cuerpo" class="o-sel" style="min-height:190px;resize:vertical;padding:9px 11px"></textarea></label>
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-top:11px"><label class="btn ghost sm" style="cursor:pointer">📎 Adjuntar archivo<input type="file" id="rd-file" multiple hidden></label>${docs.length ? `<select id="rd-doc" class="o-sel" style="width:auto;max-width:100%" aria-label="Adjuntar del expediente"><option value="">Adjuntar del expediente…</option>${docs.map((d, i) => `<option value="${i}">${esc(d.nombre || 'Documento ' + (i + 1))}</option>`).join('')}</select>` : ''}</div><div id="rd-adj" style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px"></div>
      <div class="cfg-note" style="margin-top:10px">${porque}</div>`, puede ? mandar : guardar, puede ? 'Enviar' : 'Guardar borrador', puede ? ['Guardar borrador', guardar] : null);
    const ta = back.querySelector('#rd-cuerpo'); ta.value = pre.cuerpo || ''; if (pre.responde) { ta.focus(); ta.setSelectionRange(0, 0); }
    const er = m => { back.querySelector('[data-error]').textContent = m || ''; }, suma = () => adj.reduce((n, a) => n + a.bytes, 0), pinta = () => { const z = back.querySelector('#rd-adj'); z.innerHTML = adj.map((a, i) => `<button type="button" class="mail-chip" data-rm="${i}" aria-label="Quitar ${esc(a.nombre)}">📎 ${esc(a.nombre)} · ${pesa(a.bytes)} ✕</button>`).join(''); z.querySelectorAll('[data-rm]').forEach(x => x.addEventListener('click', () => { adj.splice(+x.dataset.rm, 1); pinta(); })); };
    const sumar = a => { if (suma() + a.bytes > 10 * 1048576) throw new Error('Los adjuntos pueden sumar 10 MB como máximo.'); if (!a.bytes) throw new Error(a.nombre + ' está vacío.'); adj.push(a); pinta(); };
    // Mientras se carga un archivo no se puede enviar: saldría sin él.
    const cargando = async f => { const bs = back.querySelectorAll('[data-ok],[data-otro]'); bs.forEach(b => { b.disabled = true; }); er(''); try { await f(); } catch (e) { er(C().mensaje(e)); } finally { bs.forEach(b => { b.disabled = false; }); } };
    back.querySelector('#rd-file').addEventListener('change', e => { const fs = [...e.target.files]; cargando(async () => { for (const f of fs) { if (suma() + f.size > 10 * 1048576) throw new Error('Los adjuntos pueden sumar 10 MB como máximo.'); sumar({ nombre: f.name, tipo: f.type, bytes: f.size, base64: await aB64(f) }); } e.target.value = ''; }); });
    const s = back.querySelector('#rd-doc'); if (s) s.addEventListener('change', () => { const d = docs[+s.value]; if (s.value === '' || !d) return; s.value = ''; cargando(async () => {
      const p = Orbit.productDriveDocumentProviderP0; if (!p || !p.content) throw new Error('El expediente no está disponible ahora.');
      const a = await p.content(d, { entidad: 'cliente', entidadId: pre.clienteId, clienteId: pre.clienteId }); sumar({ nombre: d.nombre || a.nombre, tipo: a.tipo, bytes: Math.floor(a.base64.length * 3 / 4), base64: a.base64 });
    }); });
  }
  function responder(m, todos) {
    const yo = C().estado().cuenta, mio = m.carpeta === 'enviados', para = mio ? m.para : [m.responderA || m.de], cita = (m.cuerpo || '').split('\n').map(l => '> ' + l).join('\n');
    redactar({ responde: m.id, para: para.join(', '), cc: todos ? m.para.filter(x => x !== yo && !para.includes(x)).join(', ') : '', asunto: /^re:/i.test(m.asunto) ? m.asunto : 'RE: ' + m.asunto, clienteId: m.vinculo && m.vinculo.clienteId, vinculo: m.vinculo, cuerpo: '\n\nEl ' + hora(m.fecha) + ', ' + (m.deNombre || m.de) + ' escribió:\n' + cita.slice(0, 20000) });
  }

  function conectar() {
    const st = C().estado(), yo = (Orbit.auth && Orbit.auth.productUser) || {}, dom = v => (String(v).split('@')[1] || '').trim().toLowerCase();
    const back = ventana('Conectar mi correo', `<label class="ce-l">Tu dirección de correo<input id="cn-c" class="o-sel" type="email" autocomplete="off" value="${esc(st.cuenta || yo.email)}"></label>
      <label class="ce-l" style="margin-top:11px">Clave de ese correo<input id="cn-k" class="o-sel" type="password" autocomplete="new-password"></label>
      <label class="ce-l" id="cn-sw" style="margin-top:11px">Servidor de correo<input id="cn-s" class="o-sel" autocomplete="off" autocapitalize="none" spellcheck="false"><input id="cn-o" class="o-sel" autocomplete="off" autocapitalize="none" spellcheck="false" placeholder="Servidor de salida, solo si es distinto" aria-label="Servidor de salida, solo si es distinto" style="margin-top:6px"><span class="muted" style="font-size:11.5px">Lo da tu proveedor de correo. Solo se escribe una vez por dominio.</span></label>
      <div class="cfg-note" style="margin-top:11px">La clave se guarda cifrada y nadie puede verla aquí, tampoco Dirección. La plataforma no borra ni marca nada en tu buzón, y solo envía lo que tú escribas y mandes. Si tu correo es de Google o Yahoo, usa una clave de aplicación.</div>`, async b => {
      const s = b.querySelector('#cn-sw').hidden ? '' : b.querySelector('#cn-s').value.trim();
      try { await C().conectar({ cuenta: b.querySelector('#cn-c').value, clave: b.querySelector('#cn-k').value, servidor: s || undefined, servidorSalida: (!b.querySelector('#cn-sw').hidden && b.querySelector('#cn-o').value.trim()) || undefined }); } finally { b.querySelector('#cn-k').value = ''; }
      const n = C().estado(); U.toast(n.puedeEnviar ? 'Correo conectado. Estamos trayendo los mensajes de los últimos 30 días.' : 'Correo conectado para leer. Todavía no puede enviar: ' + (n.motivoEnvio || 'tu rol no lo permite.'));
    }, 'Conectar');
    const c = back.querySelector('#cn-c'), s = back.querySelector('#cn-s'); let puesto = '';
    const ver = () => { const d = dom(c.value); back.querySelector('#cn-sw').hidden = !st.puedeConfigurar || st.dominios.includes(d); if (s.value === puesto) s.value = puesto = d.includes('.') ? (d === 'gmail.com' ? 'imap.gmail.com' : 'mail.' + d) : ''; };
    c.addEventListener('input', ver); ver();
  }
  async function salir() {
    if (!await U.confirm('Se borrará la clave guardada y dejarás de ver tu bandeja aquí. Lo que ya vinculaste a fichas se conserva, y tu buzón original no cambia.', { title: 'Desconectar correo', ok: 'Desconectar' })) return;
    try { await C().desconectar(); sel = null; U.toast('Correo desconectado.'); } catch (e) { U.toast(C().mensaje(e)); }
  }

  function ventana(titulo, cuerpo, ok, rotulo, otro) {
    const ya = document.getElementById('cr-drawer'); if (ya) ya.remove();
    const back = document.createElement('div'); back.id = 'cr-drawer'; back.className = 'drawer-back open'; back.style.cssText = 'display:grid;place-items:center;z-index:96';
    back.innerHTML = `<div class="card" role="dialog" aria-modal="true" aria-label="${esc(titulo)}" style="width:min(560px,94vw);max-height:92vh;overflow:auto;padding:0"><div style="padding:17px 20px;border-bottom:1px solid var(--line);display:flex;justify-content:space-between;align-items:center"><b style="font-family:var(--f-display);font-size:16px">${esc(titulo)}</b><button class="imp-x" data-x aria-label="Cerrar">✕</button></div>
      <div style="padding:18px 20px">${cuerpo}<div data-error role="alert" style="color:var(--danger);font-size:12.5px;margin-top:10px"></div></div>
      <div style="padding:14px 20px;border-top:1px solid var(--line);display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap">${otro ? `<button class="btn ghost" data-otro style="margin-right:auto">${esc(otro[0])}</button>` : ''}<button class="btn ghost" data-x>Cancelar</button><button class="btn primary" data-ok>${esc(rotulo)}</button></div></div>`;
    document.body.appendChild(back);
    back.querySelectorAll('[data-x]').forEach(b => b.addEventListener('click', () => back.remove()));
    const hacer = (b, f) => b && b.addEventListener('click', async () => { const t = b.textContent, er = back.querySelector('[data-error]'); b.disabled = true; b.textContent = 'Un momento…'; er.textContent = ''; try { if (await f(back) === false) { b.disabled = false; b.textContent = t; return; } back.remove(); } catch (e) { er.textContent = C().mensaje(e); b.disabled = false; b.textContent = t; } });
    hacer(back.querySelector('[data-ok]'), ok); if (otro) hacer(back.querySelector('[data-otro]'), otro[1]);
    return back;
  }

  return { render, revalidaPropuesta: true, redactar: pre => redactar(pre || {}) };
})();
