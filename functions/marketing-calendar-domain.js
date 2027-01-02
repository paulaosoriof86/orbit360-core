'use strict';
// Gravicentra Insurance · calendario de marketing del tenant.
// Único camino de lectura y escritura: las reglas de Firestore no dan acceso
// directo a tenants/{id}/marketingPieces. El envío a Buffer nace apagado y solo
// se enciende en tenants/{id}/config/marketing, fuera de esta función.
const { HttpsError } = require('firebase-functions/v2/https');
const { getApps, initializeApp } = require('firebase-admin/app');
const { getFirestore } = require('firebase-admin/firestore');
const C = require('./marketing-calendar-contract');
const crearImagenes = require('./marketing-image-domain');
const { resolveProductActiveRole, normalizeRole } = require('./product-active-role-contract');

const DIRECCION = new Set(['direccion', 'superadmin', 'super_admin', 'admintenant', 'admin_tenant', 'admin']);
const EDITAN = new Set([...DIRECCION, 'marketing']);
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

  async function listar(t, s) {
    const [snap, cfg, img] = await Promise.all([col(t).limit(MAX_PIEZAS + 1).get(), configEnvio(t), imagenes.estado(t)]);
    if (snap.docs.length > MAX_PIEZAS) throw new HttpsError('resource-exhausted', 'Hay demasiadas piezas para mostrarlas juntas.');
    return { piezas: snap.docs.map(d => d.data()).filter(p => s.paises.includes(p.pais)), envio: { activo: cfg.enabled === true }, fotos: img.fotos, marca: img.marca, puede: s.puede, paises: s.paises };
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
  async function enviar(t, s, d) {
    exigir(s.puede.aprobar, 'Solo Dirección puede enviar a las redes.');
    const cfg = await configEnvio(t), snap = await col(t).doc(text(d.id)).get(); if (!snap.exists) throw new HttpsError('not-found', 'La pieza ya no existe.');
    conPais(s, snap.data());
    const previo = C.revisarEnvio(snap.data(), cfg, ahora());
    if (d.confirmar !== true || !previo.listo) return { enviado: false, bloqueos: previo.bloqueos, saleEn: previo.saleEn, texto: C.textoFinal(snap.data()) };
    const secreto = text(cfg.secretName, 300); if (!/^projects\/[^/]+\/secrets\/[^/]+\/versions\/[^/]+$/.test(secreto)) throw new HttpsError('failed-precondition', 'Falta la clave de Buffer.');
    const clave = await leerSecreto(secreto);
    // Se reserva antes de llamar: dos clics no pueden crear dos publicaciones.
    const p = await cambiar(t, s, d.id, 'enviar', a => { const r = C.revisarEnvio(a, cfg, ahora()); if (!r.listo) throw new HttpsError('failed-precondition', r.bloqueos.join(' ')); if (a.version !== Number(d.version)) throw new HttpsError('aborted', 'Otra persona cambió esta pieza.'); return Object.assign({}, a, { estado: 'enviando', proveedor: 'Buffer' }); });
    const cerrar = (estado, ref, nota) => cambiar(t, s, d.id, 'resultado_envio', a => { if (a.estado !== 'enviando') return a; return Object.assign({}, a, { estado, proveedorRef: ref || '', proveedor: estado === 'aprobada' ? '' : 'Buffer', resultadoEnvio: text(nota, 500), actualizadoEn: ahora() }); });
    const H = { 'content-type': 'application/json', authorization: 'Bearer ' + clave };
    let ids = [];
    try {
      for (const url of p.medios || []) { const r = await pedir('https://uploads.buffer.com/uploads/url', { method: 'POST', headers: H, body: JSON.stringify({ url, metadata: { filename: p.codigo, organizationId: cfg.organizationId } }) }); const j = await r.json(); const id = j && (j.id || (j.asset && j.asset.id)); if (r.status !== 200 && r.status !== 201 || !id) throw new Error('IMAGEN'); ids.push(id); }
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
      else if (d.accion === 'decidir') { exigir(s.puede.aprobar, 'Solo Dirección puede aprobar.'); r = { pieza: await cambiar(t, s, d.id, d.decision, p => C.decidir(p, d.decision, d.version, s.uid, ahora(), d.motivo)) }; }
      else if (d.accion === 'conciliar') { exigir(s.puede.aprobar, 'Solo Dirección puede confirmar una salida.'); r = { pieza: await cambiar(t, s, d.id, 'conciliar', p => C.conciliar(p, { url: d.url, noSalio: d.noSalio === true }, d.version, s.uid, ahora())) }; }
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
