'use strict';
// Gravicentra Insurance · calendario de marketing del tenant.
// Único camino de lectura y escritura: las reglas de Firestore no dan acceso
// directo a tenants/{id}/marketingPieces. El envío a Buffer nace apagado y solo
// se enciende en tenants/{id}/config/marketing, fuera de esta función.
const { HttpsError } = require('firebase-functions/v2/https');
const { getApps, initializeApp } = require('firebase-admin/app');
const { getFirestore } = require('firebase-admin/firestore');
const C = require('./marketing-calendar-contract');
const A = require('./marketing-autopilot');
const crearImagenes = require('./marketing-image-domain');
const { resolveProductActiveRole, normalizeRole } = require('./product-active-role-contract');

const DIRECCION = new Set(['direccion', 'superadmin', 'super_admin', 'admintenant', 'admin_tenant', 'admin']);
const EDITAN = new Set([...DIRECCION, 'marketing']);
const SECRETO = /^projects\/[^/]+\/secrets\/[^/]+\/versions\/[^/]+$/;
const MAX_FILAS = 200, MAX_PIEZAS = 2000;
const text = (v, m = 160) => String(v == null ? '' : v).trim().slice(0, m);
const lista = v => [].concat(v || []).map(x => text(x)).filter(Boolean);

function tenantDe(v) { v = text(v, 120); if (!/^[A-Za-z0-9_-]{2,80}$/.test(v)) throw new HttpsError('invalid-argument', 'Empresa inválida.'); return v; }
function celda(access, role) {
  const por = (o, k) => { const key = Object.keys(o || {}).find(x => normalizeRole(x) === k); return key ? o[key] : null; };
  return por(por(access && access.rolePermissions, role), 'marketing') || {};
}
function permisos(member, access, role) {
  const c = celda(access, role), tiene = k => lista(member[k]).map(normalizeRole).includes('marketing');
  if (tiene('modulesRestricted') || tiene('modulosRestringidos') || c.ver === false) return { ver: false, editar: false, aprobar: false };
  const extra = tiene('modulesExtra') || tiene('modulosExtra');
  return {
    ver: EDITAN.has(role) || c.ver === true || extra,
    editar: c.editar == null ? EDITAN.has(role) : c.editar === true,
    aprobar: DIRECCION.has(role)
  };
}

function crearServicio({ db, leerSecreto, pedir, ahora = () => new Date().toISOString() }) {
  const raiz = t => db.collection('tenants').doc(t);
  async function sesion(request, tenantId) {
    const uid = request.auth && request.auth.uid; if (!uid) throw new HttpsError('unauthenticated', 'Inicia sesión.');
    const [m, a] = await Promise.all([raiz(tenantId).collection('members').doc(uid).get(), raiz(tenantId).collection('config').doc('access').get()]);
    const member = m.exists ? m.data() : null, estados = member ? [member.status, member.estado].map(x => text(x).toLowerCase()).filter(Boolean) : [];
    if (!member || text(member.tenantId) !== tenantId || member.active === false || member.activo === false || member.inactivo === true || !estados.length || !estados.every(x => x === 'active' || x === 'activo')) throw new HttpsError('permission-denied', 'Tu cuenta no está activa en esta empresa.');
    let role; try { role = resolveProductActiveRole(member, request.data && request.data.activeRole).activeRole; } catch (_) { throw new HttpsError('permission-denied', 'Ese rol no está asignado a tu cuenta.'); }
    const puede = permisos(member, a.exists ? a.data() : {}, role);
    if (!puede.ver) throw new HttpsError('permission-denied', 'Tu rol no tiene acceso a Marketing.');
    const paises = [...new Set([...lista(member.countries), ...lista(member.paises)].map(x => x.toUpperCase()))].filter(x => C.ZONA[x]);
    return { uid, role, puede, paises };
  }
  const col = t => raiz(t).collection('marketingPieces');
  const conPais = (s, p) => { if (!s.paises.includes(p.pais)) throw new HttpsError('permission-denied', 'Ese país no está en tu cuenta.'); };
  const exigir = (ok, msg) => { if (!ok) throw new HttpsError('permission-denied', msg); };
  const evento = (tx, t, s, accion, p, extra) => tx.set(raiz(t).collection('marketingEvents').doc(), Object.assign({ schemaVersion: 'gravicentra-marketing-event-v1', tenantId: t, accion, piezaId: p.id, codigo: p.codigo, version: p.version, estado: p.estado, por: s.uid, rol: s.role, en: ahora() }, extra || {}));
  async function configEnvio(t) { const d = await raiz(t).collection('config').doc('marketing').get(); return (d.exists && d.data().buffer) || {}; }

  const ritmoRef = t => raiz(t).collection('config').doc('marketingRitmo');
  const hoyDe = () => new Date(Date.parse(ahora()) - 6 * 36e5).toISOString().slice(0, 10);
  // Lo fijado manda; lo aprendido solo cubre lo que nadie ha fijado.
  const ritmoDe = (doc, piezas, paises) => { const fijo = doc.exists ? doc.data().filas : null; return { fijo: Boolean(fijo), filas: (fijo || A.ritmo(piezas, hoyDe())).filter(r => paises.includes(r.pais)) }; };

  async function listar(t, s) {
    const [snap, cfg, img, rit] = await Promise.all([col(t).limit(MAX_PIEZAS + 1).get(), configEnvio(t), imagenes.estado(t), ritmoRef(t).get()]);
    if (snap.docs.length > MAX_PIEZAS) throw new HttpsError('resource-exhausted', 'Hay demasiadas piezas para mostrarlas juntas.');
    const piezas = snap.docs.map(d => d.data()).filter(p => s.paises.includes(p.pais)), ritmo = ritmoDe(rit, piezas, s.paises);
    return { piezas, ritmo, avisos: A.revisar({ piezas, hoy: hoyDe(), ritmo: ritmo.filas }), aprendido: A.aprender(piezas), envio: { activo: cfg.enabled === true, automatico: cfg.enabled === true && cfg.automatico === true }, fotos: img.fotos, marca: img.marca, puede: s.puede, paises: s.paises };
  }
  async function importar(t, s, data) {
    exigir(s.puede.editar, 'Tu rol no puede importar.');
    const filas = Array.isArray(data.filas) ? data.filas : [];
    if (!filas.length || filas.length > MAX_FILAS) throw new HttpsError('invalid-argument', `Importa entre 1 y ${MAX_FILAS} piezas por vez.`);
    const errores = [], piezas = new Map();
    filas.forEach((f, i) => { try { const p = C.deImportacion(f, s.uid, ahora()); conPais(s, p); if (piezas.has(p.id)) C.codigoValido(''); piezas.set(p.id, p); } catch (e) { errores.push({ fila: i + 1, codigo: text(f && f.codigo, 80), motivo: piezas.has(C.idDe(text(f && f.codigo, 80).toUpperCase())) ? 'El código está repetido.' : e.message }); } });
    const resumen = { nueva: 0, actualizada: 0, igual: 0, conservada: 0 }, detalle = [];
    const correr = async tx => {
      Object.keys(resumen).forEach(k => { resumen[k] = 0; }); detalle.length = 0;
      const refs = [...piezas.keys()].map(id => col(t).doc(id)), snaps = refs.length ? await tx.getAll(...refs) : [];
      snaps.forEach((snap, i) => {
        const r = C.compararImportacion(snap.exists ? snap.data() : null, piezas.get(refs[i].id)); resumen[r.resultado]++; detalle.push({ codigo: r.pieza.codigo, resultado: r.resultado });
        if (data.confirmar === true && (r.resultado === 'nueva' || r.resultado === 'actualizada')) { tx.set(refs[i], r.pieza); evento(tx, t, s, 'importar', r.pieza); }
      });
    };
    if (data.confirmar === true && errores.length) throw new HttpsError('failed-precondition', 'Corrige las filas con error antes de importar.');
    await db.runTransaction(correr);
    return { resumen: Object.assign({}, resumen), detalle, errores, guardado: data.confirmar === true };
  }
  async function cambiar(t, s, id, accion, fn) {
    if (!/^mk_[a-f0-9]{24}$/.test(text(id))) throw new HttpsError('invalid-argument', 'Pieza inválida.');
    return db.runTransaction(async tx => {
      const ref = col(t).doc(id), snap = await tx.get(ref); if (!snap.exists) throw new HttpsError('not-found', 'La pieza ya no existe.');
      const antes = snap.data(); conPais(s, antes);
      const p = fn(antes, tx); conPais(s, p);
      if (p !== antes) { tx.set(ref, p); evento(tx, t, s, accion, p); }
      return p;
    });
  }
  async function leerPieza(t, id) {
    if (!/^mk_[a-f0-9]{24}$/.test(text(id))) throw new HttpsError('invalid-argument', 'Pieza inválida.');
    const x = await col(t).doc(id).get(); if (!x.exists) throw new HttpsError('not-found', 'La pieza ya no existe.'); return x.data();
  }
  const imagenes = crearImagenes({ db, leerSecreto, pedir, ahora, raiz, cambiar, conPais, exigir, leerPieza });
  async function guardar(t, s, d) {
    exigir(s.puede.editar, 'Tu rol no puede editar piezas.');
    if (d.id) return { pieza: await cambiar(t, s, d.id, 'editar', p => C.editar(p, d.pieza, d.version, s.uid, ahora())) };
    const p = C.crear(d.pieza, s.uid, ahora()); conPais(s, p);
    await db.runTransaction(async tx => { const ref = col(t).doc(p.id); if ((await tx.get(ref)).exists) throw new HttpsError('already-exists', 'Ya hay una pieza con ese código.'); tx.set(ref, p); evento(tx, t, s, 'crear', p); });
    return { pieza: p };
  }
  // Sin confirmar solo muestra el plan. Confirmado, guarda lo elegido y todo queda esperando aprobación.
  async function prepararMes(t, s, d) {
    exigir(s.puede.editar, 'Tu rol no puede preparar el mes.');
    const mes = text(d.mes, 7), hoy = hoyDe(); if (!/^20\d{2}-(0[1-9]|1[0-2])$/.test(mes)) throw new HttpsError('invalid-argument', 'Elige un mes.');
    if (mes < hoy.slice(0, 7) || mes > new Date(Date.parse(hoy) + 190 * 864e5).toISOString().slice(0, 7)) throw new HttpsError('failed-precondition', 'Se puede preparar este mes o los seis siguientes.');
    return db.runTransaction(async tx => {
      const [snap, rit] = [await tx.get(col(t).limit(MAX_PIEZAS + 1)), await tx.get(ritmoRef(t))];
      if (snap.docs.length > MAX_PIEZAS) throw new HttpsError('resource-exhausted', 'Hay demasiadas piezas para preparar el mes.');
      const todas = snap.docs.map(x => x.data()), piezas = todas.filter(p => s.paises.includes(p.pais)), por = new Map(piezas.map(p => [p.id, p]));
      const plan = A.planear({ piezas, mes, hoy, ritmo: ritmoDe(rit, piezas, s.paises).filas });
      if (d.confirmar !== true) return { plan, guardadas: [] };
      const pedidas = new Map([].concat(d.elegidas || []).slice(0, 100).map(x => [text(x && x.clave, 80), x])), guardadas = [];
      // Si el calendario cambió desde que se mostró el plan, no se guarda otra cosa distinta.
      for (const x of plan.propuestas.filter(q => pedidas.has(q.clave) && pedidas.get(q.clave).fecha === q.fecha && pedidas.get(q.clave).piezaId === q.piezaId)) {
        const p = por.get(x.piezaId), n = x.tipo === 'reserva' ? C.agendar(p, x, p.version, s.uid, ahora()) : C.repetir(p, x, s.uid, ahora());
        if (x.tipo === 'repetir' && todas.some(q => q.id === n.id)) continue;
        guardadas.push(n);
      }
      if (!pedidas.size || guardadas.length !== pedidas.size) throw new HttpsError('aborted', pedidas.size ? 'El calendario cambió mientras veías el plan. Vuelve a prepararlo.' : 'Elige al menos una pieza.');
      guardadas.forEach(n => { tx.set(col(t).doc(n.id), n); evento(tx, t, s, 'preparar_mes', n, { mes }); });
      return { plan, guardadas };
    });
  }
  async function guardarRitmo(t, s, d) {
    exigir(s.puede.aprobar, 'Solo Dirección puede cambiar el ritmo.');
    const filas = A.ritmoValido(d.filas, C.CANALES, s.paises); if (!filas) throw new HttpsError('invalid-argument', 'Revisa los días y la hora de cada canal.');
    return db.runTransaction(async tx => {
      const antes = await tx.get(ritmoRef(t)), otros = ((antes.exists && antes.data().filas) || []).filter(r => !s.paises.includes(r.pais)), todo = [...otros, ...filas];
      tx.set(ritmoRef(t), { filas: todo, actualizadoPor: s.uid, actualizadoEn: ahora() }); return { ritmo: { fijo: true, filas } };
    });
  }
  // Pregunta a Buffer qué pasó con lo programado y qué respuesta tuvo. No publica ni cambia nada allá.
  async function sincronizar(t, s) {
    exigir(s.puede.editar, 'Tu rol no puede actualizar las salidas.');
    const cfg = await configEnvio(t); if (cfg.enabled !== true) return { revisadas: 0, piezas: [], bloqueos: ['Buffer no está conectado.'] };
    const secreto = text(cfg.secretName, 300); if (!SECRETO.test(secreto)) throw new HttpsError('failed-precondition', 'Falta la clave de Buffer.');
    const hoy = hoyDe(), hace = new Date(Date.parse(hoy) - 32 * 864e5).toISOString().slice(0, 10), snap = await col(t).where('proveedor', '==', 'Buffer').get();
    const l = snap.docs.map(x => x.data()).filter(p => s.paises.includes(p.pais) && p.proveedorRef && /^[A-Za-z0-9]{6,40}$/.test(p.proveedorRef) && p.fecha <= hoy && (['programada', 'por_verificar'].includes(p.estado) || (p.estado === 'publicada' && p.fecha >= hace)))
      .sort((a, b) => Number(a.estado === 'publicada') - Number(b.estado === 'publicada') || String((a.resultados || {}).en || '').localeCompare(String((b.resultados || {}).en || '')) || a.fecha.localeCompare(b.fecha)).slice(0, 20);
    if (!l.length) return { revisadas: 0, piezas: [], bloqueos: [] };
    const clave = await leerSecreto(secreto), piezas = []; let fallos = 0;
    for (const p of l) {
      let post = null; try { const r = await pedir('https://api.buffer.com', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + clave }, body: JSON.stringify(C.consultaBuffer(p.proveedorRef)) }); const j = await r.json(); post = r.status === 200 && j && j.data && j.data.post; } catch (_) { post = null; }
      if (!post || post.id !== p.proveedorRef) { if (++fallos > 2) break; continue; }
      const n = await cambiar(t, s, p.id, 'sincronizar', a => a.version === p.version ? C.deBuffer(a, post, ahora()) : a); if (n.version !== p.version) piezas.push(n);
    }
    return { revisadas: l.length - fallos, piezas, bloqueos: fallos ? ['Buffer no respondió por ' + fallos + (fallos === 1 ? ' pieza.' : ' piezas.')] : [] };
  }
  async function aprobar(t, s, d) {
    exigir(s.puede.aprobar, 'Solo Dirección puede aprobar.');
    const pieza = await cambiar(t, s, d.id, text(d.decision, 20) || 'decidir', p => C.decidir(p, d.decision, d.version, s.uid, ahora(), d.motivo));
    if (d.decision !== 'aprobar') return { pieza };
    const cfg = await configEnvio(t); if (cfg.enabled !== true || cfg.automatico !== true || !C.revisarEnvio(pieza, cfg, ahora()).listo) return { pieza };
    // La aprobación ya quedó guardada: si el envío falla, se dice y la pieza sigue aprobada.
    try { const r = await enviar(t, s, { id: pieza.id, version: pieza.version, confirmar: true }); return { pieza: r.pieza || pieza, envio: { enviado: r.enviado, bloqueos: r.bloqueos || [] } }; }
    catch (_) { return { pieza: await leerPieza(t, pieza.id), envio: { enviado: false, bloqueos: ['No se pudo programar en Buffer. Ábrela y vuelve a intentarlo.'] } }; }
  }
  async function enviar(t, s, d) {
    exigir(s.puede.aprobar, 'Solo Dirección puede enviar a las redes.');
    const cfg = await configEnvio(t), snap = await col(t).doc(text(d.id)).get(); if (!snap.exists) throw new HttpsError('not-found', 'La pieza ya no existe.');
    conPais(s, snap.data());
    const previo = C.revisarEnvio(snap.data(), cfg, ahora());
    if (d.confirmar !== true || !previo.listo) return { enviado: false, bloqueos: previo.bloqueos, saleEn: previo.saleEn, texto: C.textoFinal(snap.data()) };
    const secreto = text(cfg.secretName, 300); if (!SECRETO.test(secreto)) throw new HttpsError('failed-precondition', 'Falta la clave de Buffer.');
    const clave = await leerSecreto(secreto);
    // Se reserva antes de llamar: dos clics no pueden crear dos publicaciones.
    const p = await cambiar(t, s, d.id, 'enviar', a => { const r = C.revisarEnvio(a, cfg, ahora()); if (!r.listo) throw new HttpsError('failed-precondition', r.bloqueos.join(' ')); if (a.version !== Number(d.version)) throw new HttpsError('aborted', 'Otra persona cambió esta pieza.'); return Object.assign({}, a, { estado: 'enviando', proveedor: 'Buffer' }); });
    const cerrar = (estado, ref, nota) => cambiar(t, s, d.id, 'resultado_envio', a => { if (a.estado !== 'enviando') return a; return Object.assign({}, a, { estado, proveedorRef: ref || '', proveedor: estado === 'aprobada' ? '' : 'Buffer', resultadoEnvio: text(nota, 500), actualizadoEn: ahora() }); });
    const H = { 'content-type': 'application/json', authorization: 'Bearer ' + clave };
    let ids = [];
    try {
      for (const url of p.medios || []) {
        if (C.PROPIA.test(url)) {
          // La imagen de Gravicentra no tiene enlace público: viajan los archivos mismos.
          const f = await imagenes.bytes(t, url, p.pais), b64 = v => Buffer.from(v).toString('base64');
          const r = await pedir('https://uploads.buffer.com/uploads', { method: 'POST', headers: { authorization: H.authorization, 'Tus-Resumable': '1.0.0', 'Content-Type': 'application/offset+octet-stream', 'Upload-Length': String(f.b.length), 'Upload-Metadata': 'filename ' + b64(p.codigo + url.slice(url.lastIndexOf('.'))) + ',organizationId ' + b64(cfg.organizationId) }, body: f.b }), j = await r.json();
          if (r.status !== 201 || !j || !j.id || (j.status && j.status !== 'ready')) throw new Error('IMAGEN'); ids.push(j.id); continue;
        }
        const r = await pedir('https://uploads.buffer.com/uploads/url', { method: 'POST', headers: H, body: JSON.stringify({ url, metadata: { filename: p.codigo, organizationId: cfg.organizationId } }) }); const j = await r.json(); const id = j && (j.id || (j.asset && j.asset.id)); if (r.status !== 200 && r.status !== 201 || !id) throw new Error('IMAGEN'); ids.push(id);
      }
    } catch (_) { return { enviado: false, pieza: await cerrar('aprobada', '', 'Buffer no aceptó la imagen.'), bloqueos: ['Buffer no aceptó la imagen. No se programó nada.'] }; }
    let r, j;
    try { r = await pedir('https://api.buffer.com', { method: 'POST', headers: H, body: JSON.stringify(C.solicitudBuffer(p, previo.canalId, previo.saleEn, ids)) }); j = await r.json(); } catch (_) { j = null; }
    const out = j && j.data && j.data.createPost;
    if (out && out.post && out.post.id) return { enviado: true, pieza: await cerrar('programada', text(out.post.id), 'Programada en Buffer.') };
    if ((out && out.message) || (r && r.status >= 400 && r.status < 500) || (j && Array.isArray(j.errors) && !j.data)) { const m = text((out && out.message) || 'Buffer rechazó la pieza.', 300); return { enviado: false, pieza: await cerrar('aprobada', '', m), bloqueos: [m] }; }
    // Respuesta incierta: nunca se reintenta sola.
    return { enviado: false, pieza: await cerrar('por_verificar', '', 'Buffer no confirmó el resultado. Revisa Buffer antes de reenviar.'), bloqueos: ['Buffer no confirmó el resultado. Revísalo allí antes de volver a enviar.'] };
  }
  return async function ejecutar(request) {
    const d = request.data || {}, t = tenantDe(d.tenantId), s = await sesion(request, t);
    try {
      let r;
      if (d.accion === 'listar') r = await listar(t, s);
      else if (d.accion === 'importar') r = await importar(t, s, d);
      else if (d.accion === 'guardar') r = await guardar(t, s, d);
      else if (d.accion === 'pedir_aprobacion') { exigir(s.puede.editar, 'Tu rol no puede editar piezas.'); r = { pieza: await cambiar(t, s, d.id, 'pedir_aprobacion', p => C.enviarAAprobacion(p, d.version, s.uid, ahora())) }; }
      else if (d.accion === 'decidir') r = await aprobar(t, s, d);
      else if (d.accion === 'conciliar') { exigir(s.puede.aprobar, 'Solo Dirección puede confirmar una salida.'); r = { pieza: await cambiar(t, s, d.id, 'conciliar', p => C.conciliar(p, { url: d.url, noSalio: d.noSalio === true }, d.version, s.uid, ahora())) }; }
      else if (d.accion === 'medir') { exigir(s.puede.editar, 'Tu rol no puede anotar resultados.'); r = { pieza: await cambiar(t, s, d.id, 'medir', p => C.medir(p, d.resultados, d.version, s.uid, ahora())) }; }
      else if (d.accion === 'preparar_mes') r = await prepararMes(t, s, d);
      else if (d.accion === 'guardar_ritmo') r = await guardarRitmo(t, s, d);
      else if (d.accion === 'sincronizar') r = await sincronizar(t, s);
      else if (d.accion === 'enviar') r = await enviar(t, s, d);
      else if (Object.prototype.hasOwnProperty.call(imagenes.acciones, d.accion)) r = await imagenes.acciones[d.accion](t, s, d);
      else throw new HttpsError('invalid-argument', 'Acción inválida.');
      return Object.assign({ ok: true, tenantId: t }, r);
    } catch (e) {
      if (e instanceof C.Rechazo) throw new HttpsError(e.code === 'VERSION_CAMBIO' ? 'aborted' : 'failed-precondition', e.message, { code: e.code });
      throw e;
    }
  };
}

let servicio;
function activo() {
  if (!servicio) {
    if (!getApps().length) initializeApp();
    servicio = crearServicio({
      db: getFirestore(),
      leerSecreto: async name => { const { SecretManagerServiceClient } = require('@google-cloud/secret-manager'); const [v] = await new SecretManagerServiceClient().accessSecretVersion({ name }); return v.payload.data.toString('utf8').trim(); },
      pedir: (url, o) => fetch(url, Object.assign({ signal: AbortSignal.timeout(20000) }, o))
    });
  }
  return servicio;
}
// Entra por orbit360ProductOperationalCommand ({ marketingCalendar }); no se despliega como función aparte.
exports.ejecutar = request => activo()(request);
Object.defineProperty(exports, '__crearServicio', { value: crearServicio, enumerable: false });
