/* ============================================================
   Orbit 360 · Correo (capa transversal)
   Habla con orbit360MailCommand: buzón propio de cada usuario,
   vínculo a fichas, borradores y envío. Aquí no se guarda ninguna
   clave y nada se muestra como enviado si no salió del buzón real.
   ============================================================ */
(function (global) {
  'use strict';
  const FN = 'orbit360MailCommand', CADA = 3 * 60000, MAX_TANDAS = 20;

  /* ---- Reconocimiento de la ficha (reglas puras) ---- */
  const min = v => String(v == null ? '' : v).trim().toLowerCase();
  const num = v => String(v == null ? '' : v).toUpperCase().normalize('NFD').replace(/[^A-Z0-9]/g, '');
  // Números de ficha: al menos seis caracteres y tres dígitos, para no confundirlos con cualquier cifra.
  const sirve = n => n.length >= 6 && (n.match(/\d/g) || []).length >= 3;
  function indice(s) {
    const unico = (filas, claves) => { const m = new Map(); (filas || []).forEach(r => claves(r).forEach(k => { if (k) m.set(k, m.has(k) && m.get(k) !== r ? null : r); })); return m; };
    return { correos: unico(s.clientes, c => [...new Set([min(c.email), min(c.correo)])].filter(x => x.includes('@'))), polizas: unico(s.polizas, p => [num(p.numero)].filter(sirve)), reclamos: unico(s.reclamos, r => [num(r.numero)].filter(sirve)) };
  }
  function enAsunto(asunto, mapa) {
    const t = String(asunto || '').toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').split(/[^A-Z0-9]+/).filter(Boolean), hay = new Set();
    for (let i = 0; i < t.length; i++) { let k = ''; for (let j = i; j < Math.min(t.length, i + 6); j++) { k += t[j]; if (mapa.has(k)) { const r = mapa.get(k); if (!r) return null; hay.add(r); } } }
    return hay.size === 1 ? [...hay][0] : null;
  }
  function sugerir(m, ix) {
    const dir = m.carpeta === 'enviados' ? (m.para || []) : [m.de], hallados = new Set(dir.map(d => ix.correos.get(min(d))).filter(Boolean)), cli = hallados.size === 1 && dir.length <= 2 ? [...hallados][0] : null;
    const r = enAsunto(m.asunto, ix.reclamos); if (r && (!cli || r.clienteId === cli.id)) return { tipo: 'reclamo', entidadId: r.id };
    const p = enAsunto(m.asunto, ix.polizas); if (p && (!cli || p.clienteId === cli.id)) return { tipo: 'poliza', entidadId: p.id };
    return cli ? { tipo: 'cliente', entidadId: cli.id } : null;
  }
  if (typeof module === 'object' && module.exports) { module.exports = { indice, sugerir }; return; }

  /* ---- Conexión con el servidor ---- */
  const Orbit = global.Orbit = global.Orbit || {};
  const vacio = () => ({ cargado: false, conectado: false, estado: '', cuenta: '', mensajes: [], preparados: [], sinConfirmar: [], dominios: [], error: '' });
  let st = vacio(), dueno = '', cargando = null, revisando = null, fichas = new Map(), reloj = 0;
  const rol = () => { try { return String(Orbit.session && Orbit.session.rol ? Orbit.session.rol() : ''); } catch (_) { return ''; } };
  const uid = () => (Orbit.auth && Orbit.auth.productUser && Orbit.auth.productUser.uid) || '';
  const tenant = () => String((global.__ORBIT360_PRODUCT_PUBLIC_CONFIG__ || {}).tenantHint || (global.OrbitBackend && global.OrbitBackend.tenantId) || '').trim();
  const clave = () => [tenant(), uid(), rol()].join('|');
  const avisar = () => document.dispatchEvent(new CustomEvent('orbit:correo'));
  // Al cambiar de persona o de rol no queda nada del buzón anterior en pantalla.
  function alDia() { const k = clave(); if (k !== dueno) { dueno = k; st = vacio(); fichas = new Map(); cargando = revisando = null; } return k; }
  async function pedir(accion, extra) {
    const p = Orbit.productRuntimeBrowserProvidersP0; if (!p || typeof p.callFunction !== 'function' || !uid()) throw new Error('El correo todavía no está disponible.');
    const k = alDia(), r = await p.callFunction(FN, Object.assign({}, extra, { tenantId: tenant(), activeRole: rol(), accion }), 'us-central1');
    if (!r || r.ok !== true || r.tenantId !== tenant()) throw new Error('El servidor no confirmó la operación.');
    if (k !== clave()) throw new Error('Cambiaste de sesión. Vuelve a intentarlo.');
    return r;
  }
  function mensaje(e) {
    const m = String((e && e.message) || '');
    if (/^(internal|not-found|PRODUCT_|I66_|PREVIEW_)/i.test(m) || /^(functions\/)?(not-found|internal)$/.test(String(e && e.code) || '') && !/[a-záéíóú] [a-záéíóú]/i.test(m)) return 'El correo todavía no está disponible. Inténtalo más tarde.';
    return !m || /^(unavailable|deadline-exceeded|Failed to fetch)$/i.test(m) ? 'No hubo respuesta del servidor. Revisa tu conexión e inténtalo de nuevo.' : m;
  }
  const poner = filas => { const m = new Map(st.mensajes.map(x => [x.id, x])); filas.forEach(x => m.set(x.id, Object.assign({}, m.get(x.id), x))); st.mensajes = [...m.values()].sort((a, b) => b.fecha.localeCompare(a.fecha)); };

  function cargar(forzar) {
    const k = alDia(); if (!uid()) return Promise.resolve(st);
    if (cargando) return cargando; if (st.cargado && !forzar) return Promise.resolve(st);
    const c = cargando = pedir('estado').then(r => { Object.assign(st, { cargado: true, error: '', conectado: r.conectado, estado: r.estado, cuenta: r.cuenta, revisado: r.revisado, puedeConfigurar: r.puedeConfigurar, dominios: r.dominios, mensajes: r.mensajes, preparados: r.preparados, sinConfirmar: r.sinConfirmar || [], firma: r.firma || null, nombre: r.nombre || '', puedeEnviar: r.puedeEnviar === true, motivoEnvio: r.motivoEnvio || '' }); })
      .catch(e => { if (k === clave()) Object.assign(st, { cargado: true, error: mensaje(e) }); })
      .then(() => { if (cargando === c) cargando = null; avisar(); return st; });
    return c;
  }
  const filasDe = n => { try { return Orbit.store.all(n) || []; } catch (_) { return []; } };
  async function vincularSolos(filas) {
    const ix = indice({ clientes: filasDe('clientes'), polizas: filasDe('polizas'), reclamos: filasDe('reclamos') });
    const items = filas.filter(m => !m.vinculo && !m.vinculoOrigen).map(m => { const s = sugerir(m, ix); return s && Object.assign({ id: m.id, auto: true }, s); }).filter(Boolean);
    for (let i = 0; i < items.length; i += 40) poner((await pedir('vincular', { items: items.slice(i, i + 40) })).mensajes);
  }
  function revisar() {
    alDia(); if (revisando) return revisando; if (!st.conectado) return Promise.resolve(st);
    const k = clave(), c = revisando = (async () => {
      for (let i = 0; i < MAX_TANDAS; i++) {
        const r = await pedir('sincronizar'); if (r.ocupado) break; poner(r.nuevos); st.revisado = new Date().toISOString(); st.error = ''; avisar();
        if (r.nuevos.length) await vincularSolos(r.nuevos); if (!r.quedan) break;
      }
    })().catch(e => { if (k === clave()) { st.error = mensaje(e); if (((e && e.details) || {}).code === 'CLAVE_RECHAZADA') { st.conectado = false; st.estado = 'clave_rechazada'; } } })
      .then(() => { if (revisando === c) revisando = null; avisar(); return st; });
    return c;
  }
  async function conectar(d) { await pedir('conectar', d); await cargar(true); revisar(); }
  async function desconectar() { await pedir('desconectar'); st = vacio(); await cargar(true); }
  async function leer(id) { const r = await pedir('leer', { id }); poner([r.mensaje]); avisar(); return st.mensajes.find(m => m.id === id); }
  const disenos = new Map();
  async function diseno(id) {
    const k = clave() + id; if (disenos.has(k)) return disenos.get(k);
    const r = await pedir('diseno', { id }), v = { html: r.html || '', usadas: r.usadas || [] }; if (disenos.size > 20) disenos.delete(disenos.keys().next().value); disenos.set(k, v); return v;
  }
  async function guardarFirma(firma) { st.firma = (await pedir('guardarFirma', { firma })).firma; return st.firma; }
  async function destacar(id) { const m = st.mensajes.find(x => x.id === id); poner([(await pedir('marcar', { id, destacado: !(m && m.destacado) })).mensaje]); avisar(); }
  async function vincular(id, v) { const r = await pedir('vincular', { items: [v ? { id, tipo: v.tipo, entidadId: v.id } : { id }] }); poner(r.mensajes); fichas = new Map(); avisar(); }
  async function adjunto(id, parte) { return pedir('adjunto', { id, parte }); }

  /* Envía desde el buzón de la persona. El identificador acompaña a la ventana:
     repetir tras un corte consulta el mismo envío y nunca manda dos veces. */
  const nuevoEnvio = () => 'e' + Array.from(crypto.getRandomValues(new Uint8Array(15)), b => b.toString(16).padStart(2, '0')).join('');
  async function enviar(d) {
    const r = await pedir('enviar', d);
    if (r.mensaje) { poner([r.mensaje]); if (!r.mensaje.vinculo) await vincularSolos([r.mensaje]).catch(() => {}); }
    if (r.estado === 'enviado' && d.borrador) st.preparados = st.preparados.filter(b => b.id !== d.borrador);
    if (r.estado === 'incierto' && !st.sinConfirmar.some(x => x.id === d.envio)) st.sinConfirmar = st.sinConfirmar.concat({ id: d.envio, para: [].concat(d.para), asunto: d.asunto, fecha: new Date().toISOString() });
    fichas = new Map(); avisar(); return r;
  }
  async function revisado(envio) { await pedir('revisado', { envio }); st.sinConfirmar = st.sinConfirmar.filter(x => x.id !== envio); avisar(); }

  /* Guarda borradores. Salen cuando la persona los abre y pulsa Enviar. */
  async function preparar(items) {
    const hechos = []; items = [].concat(items);
    for (let i = 0; i < items.length; i += 100) hechos.push(...(await pedir('preparar', { items: items.slice(i, i + 100) })).preparados);
    st.preparados = hechos.concat(st.preparados).sort((a, b) => b.fecha.localeCompare(a.fecha)); avisar(); return hechos;
  }
  async function descartar(id) { await pedir('descartar', { id }); st.preparados = st.preparados.filter(b => b.id !== id); avisar(); }

  /* ---- Correos dentro de cada ficha ---- */
  const esc = v => Orbit.ui.esc(v == null ? '' : String(v));
  const bloque = (tipo, id) => `<div data-correos-de="${esc(tipo)}" data-correos-id="${esc(id)}"><div class="muted" style="font-size:12px;padding:8px 0">Consultando correos…</div></div>`;
  function pintar(el, r) {
    if (r.error) { el.innerHTML = `<div class="muted" style="font-size:12px;padding:8px 0">${esc(r.error)}</div>`; return; }
    el.innerHTML = r.correos.length ? r.correos.map(c => `<details style="border-bottom:1px solid var(--line-2);padding:9px 0"><summary style="cursor:pointer;font-size:13px">
      <b>${esc(c.asunto)}</b>
      <span class="muted" style="font-size:11.5px"> · ${esc(c.direccion === 'entrante' ? 'De ' + (c.deNombre || c.de) : 'Para ' + (c.para || []).join(', '))} · ${Orbit.ui.fmtDate(c.fecha.slice(0, 10))}${c.tipo !== 'cliente' ? ' · ' + esc(c.label) : ''}${(c.adjuntos || []).length ? ' · ' + c.adjuntos.length + (c.adjuntos.length === 1 ? ' archivo' : ' archivos') : ''}</span></summary>
      <div style="white-space:pre-wrap;overflow-wrap:anywhere;font-size:12.5px;line-height:1.55;padding:10px 2px 4px">${esc(c.cuerpo || '(sin texto)')}</div></details>`).join('') : '<div class="muted" style="font-size:12px;padding:8px 0">Todavía no hay correos en esta ficha. Se agregan solos al recibirlos, o desde Correo.</div>';
  }
  function montar(raiz) {
    alDia();
    (raiz || document).querySelectorAll('[data-correos-de]:not([data-listo])').forEach(async el => {
      el.dataset.listo = '1'; const tipo = el.dataset.correosDe, id = el.dataset.correosId, k = tipo + ':' + id, sesion = clave();
      if (!fichas.has(k)) fichas.set(k, pedir('deFicha', { tipo, entidadId: id }).catch(e => { fichas.delete(k); return { error: mensaje(e) }; }));
      const r = await fichas.get(k); if (el.isConnected && sesion === clave()) pintar(el, r);
    });
  }

  function latir() { if (document.visibilityState !== 'visible' || !uid()) return; cargar().then(s => { if (s.conectado && Date.now() - reloj > CADA - 5000) { reloj = Date.now(); revisar(); } }); }
  document.addEventListener('orbit:route-ready', () => setTimeout(latir, 1500)); document.addEventListener('visibilitychange', latir); setInterval(latir, CADA);

  Orbit.correo = {
    estado: () => { alDia(); return st; }, cargar, revisar, conectar, desconectar, leer, diseno, guardarFirma, destacar, vincular, adjunto, enviar, nuevoEnvio, revisado, preparar, descartar, bloque, montar, mensaje,
    noLeidos: () => { alDia(); return st.mensajes.filter(m => m.carpeta === 'recibidos' && !m.leido).length; }, revisando: () => !!revisando
  };
})(typeof window === 'object' ? window : globalThis);
