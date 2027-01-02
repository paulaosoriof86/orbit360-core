'use strict';
// Gravicentra Insurance · Administración de riesgos y acceso de clientes a A&S Contigo.
// Lado del equipo. Vive en colecciones propias bajo tenants/{id}: las reglas de
// Firestore no dan acceso directo y el cliente solo recibe la versión compartida.
// No cambia pólizas, cobros, reclamos ni membresías del equipo.
const crypto = require('node:crypto');
const { HttpsError } = require('firebase-functions/v2/https');
const R = require('./contigo-risk-contract');
const { text, norm } = R;

const DIRECCION = ['direccion', 'superadmin', 'super_admin', 'admintenant', 'admin_tenant', 'admin'];
const MAX = 500, HORAS_INVITACION = 24, MESES_ACCESO = 12;
const sha = v => crypto.createHash('sha256').update(String(v)).digest('hex');
const idOk = v => { const s = text(v, 180); return s && !/[\/]/.test(s) && !/^\.{1,2}$/.test(s) && !/^__.*__$/.test(s) ? s : ''; };
const correoDe = v => { const s = text(v, 200).toLowerCase(); return /^[^\s@<>"',;]{1,80}@[a-z0-9.-]+\.[a-z]{2,24}$/.test(s) ? s : ''; };
const tapar = c => { const [a, b] = String(c || '').split('@'); return b ? a.slice(0, 2) + '•••@' + b : ''; };
const no = (code, msg, causa) => { throw new HttpsError(code, msg, causa ? { code: causa } : undefined); };
const paisDe = r => { const p = text(r && (r.pais || r.country), 8).toUpperCase(); return R.ZONA[p] ? p : ''; };
const aHttps = e => e instanceof R.Rechazo ? new HttpsError('failed-precondition', e.message, { code: e.code }) : e;

// Piezas que comparten el equipo y el portal.
function base(db) {
  const raiz = t => db.collection('tenants').doc(t), col = (t, c) => raiz(t).collection(c);
  const items = (t, c) => raiz(t).collection('data').doc(c).collection('items');
  const uno = async (t, c, id) => { id = idOk(id); if (!id) return null; const d = await items(t, c).doc(id).get(), r = d.exists ? Object.assign({}, d.data(), { id: d.id }) : null; return r && (!text(r.tenantId) || text(r.tenantId) === t) ? r : null; };
  // Más de MAX filas no se muestran como si fueran todas.
  const filas = async (t, c, campo, valor) => { const q = await items(t, c).where(campo, '==', valor).limit(MAX + 1).get(); return { completo: q.docs.length <= MAX, filas: q.docs.slice(0, MAX).map(d => Object.assign({}, d.data(), { id: d.id })).filter(r => !text(r.tenantId) || text(r.tenantId) === t) }; };
  async function metodo(t, version) {
    if (version === R.METODO_BASE.version) return R.METODO_BASE;
    const v = version || (await config(t)).metodo; if (!v || v === R.METODO_BASE.version) return R.METODO_BASE;
    const d = await col(t, 'riskMethods').doc(v).get(); if (!d.exists) no('failed-precondition', 'No se encontró el método de evaluación.'); return leerMetodo(d.data());
  }
  async function config(t) { const d = await raiz(t).collection('config').doc('contigo').get(), c = d.exists ? d.data() || {} : {}; return { encendido: c.enabled === true, url: text(c.portalUrl, 300), metodo: text(c.methodVersion, 40) }; }
  return { raiz, col, items, uno, filas, metodo, config };
}
// Firestore no guarda listas dentro de listas: la tabla viaja por filas con nombre.
const guardarMetodo = m => Object.assign({}, m, { tabla: m.tabla.map(f => ({ f })) });
const leerMetodo = m => ({ version: m.version, probabilidad: m.probabilidad, impacto: m.impacto, niveles: m.niveles, tabla: m.tabla.map(x => x.f), revisionMeses: m.revisionMeses });

function crearServicio({ db, leer, editar, alcanza, ahora = () => new Date() }) {
  const B = base(db), { raiz, col, items } = B, iso = () => ahora().toISOString();
  const caso = (t, id) => col(t, 'riskCases').doc(id);

  async function sesion(request, t) {
    const actor = await leer(request, t, 'clientes'); await leer(request, t, 'clientes', 'riesgos');
    let edita = true; try { await editar(request, t, [{ collection: 'clientes' }]); } catch (e) { if (!(e instanceof HttpsError) || e.code !== 'permission-denied') throw e; edita = false; }
    return { uid: actor.uid, rol: norm(actor.activeRole), actor, edita, dirige: DIRECCION.includes(norm(actor.activeRole)) };
  }
  const exige = (ok, msg) => { if (!ok) no('permission-denied', msg); };
  // El alcance se comprueba con la ficha de hoy: si el cliente cambió de asesor, manda el actual.
  async function conPais(t, c) { if (!c || paisDe(c)) return c; const p = [...new Set((await B.filas(t, 'polizas', 'clienteId', c.id)).filas.map(paisDe).filter(Boolean))]; return p.length === 1 ? Object.assign({}, c, { pais: p[0] }) : c; }
  const dentro = (s, c) => !!c && !!paisDe(c) && alcanza(s.actor, 'clientes', 'cliente360', c);
  async function clienteDe(t, s, id) { const c = await conPais(t, await B.uno(t, 'clientes', id)); if (!dentro(s, c)) no('not-found', 'No encontramos ese cliente en tu cartera.'); return c; }
  async function casoDe(t, s, id) { id = idOk(id); const d = id ? await caso(t, id).get() : null; if (!d || !d.exists) no('not-found', 'Ese expediente ya no está disponible.'); const c = d.data(); return { c, cliente: await clienteDe(t, s, c.clienteId) }; }
  const evento = (w, t, s, accion, x) => w.create(col(t, 'contigoEvents').doc(), Object.assign({ schemaVersion: 'gravicentra-contigo-event-v1', tenantId: t, accion, por: s.uid, rol: s.rol, en: iso() }, x));
  const nombre = c => text(c.nombre || c.razonSocial || c.name, 180) || 'Cliente';
  const salida = (c, metodo, cliente) => ({ id: c.id, clienteId: c.clienteId, cliente: nombre(cliente), pais: paisDe(cliente), asesorId: text(cliente.asesorId, 180), estado: c.estado, estadoNombre: R.ESTADOS[c.estado], version: c.version, revision: c.revision, compartida: c.compartida || null, validada: c.validada || null, motivo: c.motivo || '', actualizado: c.actualizado, contenido: c.contenido, resumen: R.resumen(c.contenido, metodo, R.hoyEn(paisDe(cliente), iso())) });

  async function panel(t, s) {
    const [casos, autos, aportes, metodo, cfg] = await Promise.all([col(t, 'riskCases').limit(MAX + 1).get(), col(t, 'riskSelfAssessments').where('estado', '==', 'recibida').limit(MAX + 1).get(), col(t, 'riskContributions').where('estado', '==', 'recibido').limit(MAX + 1).get(), B.metodo(t), B.config(t)]);
    const ids = [...new Set([...casos.docs, ...autos.docs, ...aportes.docs].map(d => d.data().clienteId))], clientes = new Map();
    await Promise.all(ids.map(async id => { const c = await conPais(t, await B.uno(t, 'clientes', id)); if (dentro(s, c)) clientes.set(id, c); }));
    const versiones = new Map([[metodo.version, metodo]]);
    for (const d of casos.docs) { const v = d.data().metodoVersion; if (!versiones.has(v)) versiones.set(v, await B.metodo(t, v)); }
    const pend = aportes.docs.map(d => d.data()).filter(a => clientes.has(a.clienteId));
    return {
      completo: [casos, autos, aportes].every(q => q.docs.length <= MAX), puede: { editar: s.edita, dirigir: s.dirige }, metodo, encendido: cfg.encendido, url: s.dirige ? cfg.url : '',
      casos: casos.docs.slice(0, MAX).map(d => d.data()).filter(c => clientes.has(c.clienteId)).map(c => { const x = salida(c, versiones.get(c.metodoVersion), clientes.get(c.clienteId)); delete x.contenido.notasInternas; return Object.assign(x, { aportes: pend.filter(a => a.casoId === c.id).length }); }),
      autoevaluaciones: autos.docs.slice(0, MAX).map(d => d.data()).filter(a => clientes.has(a.clienteId)).map(a => ({ clienteId: a.clienteId, cliente: nombre(clientes.get(a.clienteId)), pais: paisDe(clientes.get(a.clienteId)), contestadas: a.contestadas, total: a.total, en: a.en, version: a.version }))
    };
  }
  async function ver(t, s, d) {
    const { c, cliente } = await casoDe(t, s, d.id), [metodo, versiones, aportes, polizas] = await Promise.all([B.metodo(t, c.metodoVersion), caso(t, c.id).collection('versiones').get(), col(t, 'riskContributions').where('casoId', '==', c.id).limit(MAX).get(), B.filas(t, 'polizas', 'clienteId', c.clienteId)]);
    return {
      caso: salida(c, metodo, cliente), metodo, puede: { editar: s.edita, dirigir: s.dirige }, falta: R.faltaParaValidar(c.contenido, metodo),
      polizas: polizas.filas.map(p => ({ id: p.id, numero: text(p.numero, 80), producto: text(p.producto || p.ramo, 160), estado: text(p.estado, 40), vence: text(p.vigenciaFin, 10) })),
      versiones: versiones.docs.map(x => x.data()).sort((a, b) => b.revision - a.revision).map(v => ({ revision: v.revision, en: v.en, metodo: v.metodo.version, contenido: v.contenido, resumen: R.resumen(v.contenido, leerMetodo(v.metodo), R.hoyEn(paisDe(cliente), iso())) })),
      aportes: aportes.docs.map(x => x.data()).sort((a, b) => b.en.localeCompare(a.en)).map(a => ({ id: a.id, tipo: a.tipo, itemId: a.itemId, texto: a.texto, avance: a.avance, estado: a.estado, respuesta: a.respuesta || '', en: a.en }))
    };
  }
  const contexto = async (t, cliente, metodo) => ({ hoy: R.hoyEn(paisDe(cliente), iso()), polizas: new Set((await B.filas(t, 'polizas', 'clienteId', cliente.id)).filas.map(p => p.id)), metodo });
  async function crear(t, s, d) {
    exige(s.edita, 'Tu rol puede ver los expedientes, pero no crearlos.');
    const cliente = await clienteDe(t, s, d.clienteId), metodo = await B.metodo(t), clave = text(d.clave, 80); if (!/^[A-Za-z0-9_-]{12,80}$/.test(clave)) no('invalid-argument', 'Vuelve a intentarlo.');
    const id = 'rsk_' + sha([t, s.uid, clave].join('|')).slice(0, 24), autoRef = col(t, 'riskSelfAssessments').doc(sha(cliente.id)); let cuerpo = d.contenido || {};
    const auto = d.desdeAutoevaluacion === true ? await autoRef.get() : null;
    if (auto) { if (!auto.exists) no('not-found', 'El cliente todavía no envió su autoevaluación.'); const a = auto.data(); cuerpo = { titulo: 'Revisión de riesgos', tipo: a.tipo, riesgos: R.borradorDesde(a) }; }
    const contenido = R.limpiar(cuerpo, await contexto(t, cliente, metodo));
    await db.runTransaction(async tx => {
      const ya = await tx.get(caso(t, id)), a = auto ? await tx.get(autoRef) : null; if (ya.exists) return;
      tx.create(caso(t, id), { schemaVersion: 'gravicentra-risk-case-v1', id, tenantId: t, clienteId: cliente.id, estado: 'borrador', version: 1, revision: 1, compartida: null, validada: null, metodoVersion: metodo.version, contenido, creado: iso(), creadoPor: s.uid, actualizado: iso(), actualizadoPor: s.uid });
      if (a) tx.set(autoRef, { estado: a.data().version === auto.data().version ? 'en_expediente' : 'recibida', casoId: id }, { merge: true });
      evento(tx, t, s, 'caso_creado', { casoId: id, clienteId: cliente.id });
    });
    return ver(t, s, { id });
  }
  // Toda escritura trae la versión que la persona tenía a la vista.
  async function cambiar(t, s, d, fn) {
    const { c: previo, cliente } = await casoDe(t, s, d.id), metodo = await B.metodo(t, previo.metodoVersion), vigente = await B.metodo(t), ctx = await contexto(t, cliente, metodo);
    await db.runTransaction(async tx => {
      const c = (await tx.get(caso(t, previo.id))).data(); if (c.version !== Number(d.version)) no('aborted', 'Otra persona guardó cambios en este expediente. Ábrelo otra vez para ver lo último.', 'VERSION_CAMBIO');
      const x = fn(c, ctx, tx, vigente); tx.set(caso(t, c.id), Object.assign({}, c, x, { version: c.version + 1, actualizado: iso(), actualizadoPor: s.uid }));
    });
    return ver(t, s, { id: previo.id });
  }
  async function guardar(t, s, d) {
    exige(s.edita, 'Tu rol puede ver los expedientes, pero no editarlos.');
    return cambiar(t, s, d, (c, ctx, tx) => { if (c.estado !== 'borrador') no('failed-precondition', 'Este expediente ya no está en borrador. Ábrelo como nueva versión para cambiarlo.'); evento(tx, t, s, 'caso_guardado', { casoId: c.id, clienteId: c.clienteId, version: c.version + 1 }); return { contenido: R.limpiar(d.contenido, ctx) }; });
  }
  async function mover(t, s, d) {
    const m = Object.hasOwn(R.MUEVE, d.paso) ? R.MUEVE[d.paso] : null, motivo = text(d.motivo, 500); if (!m) no('invalid-argument', 'Acción inválida.');
    exige(s.edita, 'Tu rol puede ver los expedientes, pero no moverlos.'); exige(!m.dirige || s.dirige, 'Solo Dirección puede hacer esto.'); if (m.motivo && !motivo) no('failed-precondition', 'Escribe el motivo.');
    return cambiar(t, s, d, (c, ctx, tx, vigente) => {
      const retiraAnterior = d.paso === 'retirar' && c.compartida && c.estado !== 'compartido';
      if (!retiraAnterior && !m.de.includes(c.estado)) no('failed-precondition', 'El expediente ya no está en ese paso. Ábrelo otra vez.');
      const x = { estado: retiraAnterior ? c.estado : m.a, motivo };
      if (d.paso === 'enviar' || d.paso === 'validar') { const falta = R.faltaParaValidar(c.contenido, ctx.metodo); if (falta.length) no('failed-precondition', falta[0], 'INCOMPLETO'); }
      if (d.paso === 'validar') {
        x.contenido = R.limpiar(c.contenido, ctx); x.validada = c.revision; // se vuelve a comprobar con las pólizas y evidencias de hoy
        x.contenido.riesgos.forEach(r => { if (!r.proximaRevision) { const n = R.nivelDe(r.residual, ctx.metodo) || R.nivelDe(r.inherente, ctx.metodo), i = ctx.metodo.niveles.findIndex(z => z.id === n), f = new Date(ctx.hoy + 'T12:00:00Z'); f.setUTCDate(1); f.setUTCMonth(f.getUTCMonth() + (i < 0 ? 1 : ctx.metodo.revisionMeses[i])); r.proximaRevision = f.toISOString().slice(0, 10); } });
        tx.create(caso(t, c.id).collection('versiones').doc(String(c.revision)), { schemaVersion: 'gravicentra-risk-version-v1', tenantId: t, casoId: c.id, clienteId: c.clienteId, revision: c.revision, contenido: x.contenido, metodo: guardarMetodo(ctx.metodo), en: iso(), por: s.uid });
      }
      if (d.paso === 'compartir') x.compartida = { revision: c.revision, en: iso(), por: s.uid };
      if (d.paso === 'retirar' || d.paso === 'archivar') x.compartida = null;
      if (d.paso === 'reabrir') { if (c.validada === c.revision) x.revision = c.revision + 1; x.metodoVersion = vigente.version; }
      evento(tx, t, s, 'caso_' + d.paso, { casoId: c.id, clienteId: c.clienteId, revision: x.revision || c.revision, motivo }); return x;
    });
  }
  async function responder(t, s, d) {
    exige(s.edita, 'Tu rol no puede responder aportes.'); const id = idOk(d.id), ref = id && col(t, 'riskContributions').doc(id), a = ref && await ref.get(); if (!a || !a.exists) no('not-found', 'Ese aporte ya no está disponible.');
    await casoDe(t, s, a.data().casoId); const respuesta = text(d.respuesta, 1000); if (!['incorporado', 'respondido'].includes(d.decision) || !respuesta) no('failed-precondition', 'Escribe la respuesta para el cliente.');
    await db.runTransaction(async tx => { const x = (await tx.get(ref)).data(); if (x.estado !== 'recibido') no('aborted', 'Este aporte ya fue atendido.'); tx.set(ref, { estado: d.decision, respuesta, atendidoPor: s.uid, atendidoEn: iso() }, { merge: true }); evento(tx, t, s, 'aporte_' + d.decision, { aporteId: id, casoId: x.casoId, clienteId: x.clienteId }); });
    return ver(t, s, { id: a.data().casoId });
  }
  async function autoDe(t, s, d) {
    const c = await clienteDe(t, s, d.clienteId), a = await col(t, 'riskSelfAssessments').doc(sha(c.id)).get(); if (!a.exists) return { autoevaluacion: null };
    const x = a.data(); return { autoevaluacion: { grupos: x.grupos, en: x.en, version: x.version, estado: x.estado, respuestas: Object.entries(x.respuestas).map(([k, v]) => { const i = R.ITEMS.get(k); return { tema: i.grupoNombre, pregunta: i.pregunta, respuesta: R.RESPUESTAS[v], nota: (x.notas || {})[k] || '' }; }) } };
  }
  async function metodoNuevo(t, s, d) {
    exige(s.dirige, 'Solo Dirección puede cambiar el método.'); const limpio = R.validarMetodo(d.metodo), version = 'MR-' + iso().slice(0, 10).replace(/-/g, '') + '-' + sha(JSON.stringify(limpio)).slice(0, 6), ref = col(t, 'riskMethods').doc(version), cfg = raiz(t).collection('config').doc('contigo');
    await db.runTransaction(async tx => { const ya = await tx.get(ref), c = await tx.get(cfg), actual = (c.exists && c.data().methodVersion) || R.METODO_BASE.version; if (actual !== d.anterior) no('aborted', 'El método cambió mientras lo editabas. Ábrelo otra vez.'); if (!ya.exists) tx.create(ref, guardarMetodo(Object.assign({ version, tenantId: t, en: iso(), por: s.uid }, limpio))); tx.set(cfg, { methodVersion: version }, { merge: true }); evento(tx, t, s, 'metodo_cambiado', { version }); });
    return panel(t, s);
  }

  /* ---- acceso de clientes ---- */
  async function acceso(t, s, d) {
    const c = await clienteDe(t, s, d.clienteId), [cfg, inv, gr] = await Promise.all([B.config(t), col(t, 'contigoInvitations').where('clienteId', '==', c.id).limit(MAX).get(), col(t, 'portalCustomerAccessGrants').where('clienteId', '==', c.id).limit(MAX).get()]), ya = iso();
    return {
      cliente: nombre(c), pais: paisDe(c), encendido: cfg.encendido && !!cfg.url, puede: { invitar: s.edita, dirigir: s.dirige }, contacto: tapar(correoDe(c.email || c.correo)), horas: HORAS_INVITACION,
      invitaciones: inv.docs.map(x => x.data()).sort((a, b) => b.en.localeCompare(a.en)).slice(0, 20).map(i => ({ id: i.id, correo: tapar(i.correo), rol: i.rol, estado: i.estado === 'pendiente' && i.vence <= ya ? 'vencida' : i.estado, en: i.en, vence: i.vence })),
      accesos: gr.docs.map(x => x.data()).map(g => ({ id: g.id, correo: tapar(g.correo), rol: g.rol, estado: g.estado === 'activo' && g.vence <= ya ? 'vencido' : g.estado, desde: g.desde, vence: g.vence, ultimo: g.ultimo || '' }))
    };
  }
  async function invitar(t, s, d) {
    exige(s.edita, 'Tu rol no puede dar acceso a clientes.'); const c = await clienteDe(t, s, d.clienteId), cfg = await B.config(t);
    if (!cfg.encendido || !cfg.url) no('failed-precondition', 'A&S Contigo todavía no está encendido para clientes.');
    const correo = correoDe(d.correo), rol = d.rol === 'representante' ? 'representante' : 'titular'; if (!correo) no('failed-precondition', 'Escribe el correo de la persona.');
    if (d.verificado !== true) no('failed-precondition', 'Confirma que verificaste que ese correo es de la persona autorizada.');
    const token = crypto.randomBytes(32).toString('base64url'), id = sha(token), previas = col(t, 'contigoInvitations').where('clienteId', '==', c.id).where('correo', '==', correo), vence = new Date(ahora().getTime() + HORAS_INVITACION * 36e5).toISOString();
    await db.runTransaction(async tx => {
      const [viejas, accesos] = await Promise.all([tx.get(previas), tx.get(col(t, 'portalCustomerAccessGrants').where('clienteId', '==', c.id).where('correo', '==', correo))]);
      if (accesos.docs.some(g => g.data().estado === 'activo' && g.data().vence > iso())) no('failed-precondition', 'Esa persona ya tiene acceso activo a esta cuenta.');
      viejas.docs.filter(x => x.data().estado === 'pendiente').forEach(x => tx.set(x.ref, { estado: 'reemplazada' }, { merge: true }));
      tx.create(col(t, 'contigoInvitations').doc(id), { schemaVersion: 'gravicentra-contigo-invitation-v1', id, tenantId: t, clienteId: c.id, correo, rol, estado: 'pendiente', en: iso(), vence, por: s.uid }); evento(tx, t, s, 'invitacion_creada', { clienteId: c.id, invitacionId: id, asunto: rol });
    });
    // El enlace se entrega una sola vez; en el servidor solo queda su huella.
    return Object.assign(await acceso(t, s, d), { enlace: cfg.url.replace(/\/$/, '') + '/#activar=' + token, vence });
  }
  async function revocar(t, s, d) {
    exige(s.edita, 'Tu rol no puede retirar accesos.'); const motivo = text(d.motivo, 300); if (!motivo) no('failed-precondition', 'Escribe el motivo.');
    const esGrant = !!d.accesoId, ref = col(t, esGrant ? 'portalCustomerAccessGrants' : 'contigoInvitations').doc(idOk(d.accesoId || d.invitacionId) || '-'), x = await ref.get(); if (!x.exists) no('not-found', 'Ese acceso ya no está disponible.'); await clienteDe(t, s, x.data().clienteId);
    await db.runTransaction(async tx => { const y = (await tx.get(ref)).data(); if (y.estado !== (esGrant ? 'activo' : 'pendiente')) no('aborted', 'Ese acceso ya había cambiado.'); tx.set(ref, { estado: 'revocado', revocadoEn: iso(), revocadoPor: s.uid, motivo }, { merge: true }); evento(tx, t, s, esGrant ? 'acceso_revocado' : 'invitacion_revocada', { clienteId: y.clienteId, accesoId: ref.id, motivo }); });
    return acceso(t, s, { clienteId: x.data().clienteId });
  }
  async function encender(t, s, d) {
    exige(s.dirige, 'Solo Dirección puede encender o apagar A&S Contigo.'); if (typeof d.encendido !== 'boolean') no('invalid-argument', 'Indica si queda encendido.'); const url = text(d.url, 300); if (d.encendido && !/^https:\/\/[a-z0-9.-]+\.[a-z]{2,}(\/[A-Za-z0-9/_-]*)?$/.test(url)) no('failed-precondition', 'Escribe la dirección completa del portal, con https.');
    const lote = db.batch(); lote.set(raiz(t).collection('config').doc('contigo'), Object.assign({ enabled: d.encendido, updatedAt: iso(), updatedBy: s.uid }, url ? { portalUrl: url } : {}), { merge: true }); evento(lote, t, s, d.encendido ? 'portal_encendido' : 'portal_apagado', {}); await lote.commit(); return panel(t, s);
  }

  const ACCIONES = { panel, ver, crear, guardar, mover, responder, autoevaluacion: autoDe, metodo: metodoNuevo, acceso, invitar, revocar, encender, biblioteca: async () => ({ version: R.BIBLIOTECA_VERSION, biblioteca: R.BIBLIOTECA, catalogos: { impactos: R.IMPACTOS, control: R.CONTROL, proteccion: R.PROTECCION, tratamiento: R.TRATAMIENTO, accion: R.ACCION, fuente: R.FUENTE } }) };
  return async function ejecutar(request) {
    const d = request.data || {}, t = text(d.tenantId, 120);
    if (!request.auth || !request.auth.uid) no('unauthenticated', 'Inicia sesión.');
    if (!/^[A-Za-z0-9_-]{2,80}$/.test(t)) no('invalid-argument', 'Empresa inválida.');
    if (!Object.hasOwn(ACCIONES, d.accion)) no('invalid-argument', 'Acción inválida.');
    try { const s = await sesion(request, t); return Object.assign({ ok: true, tenantId: t }, await ACCIONES[d.accion](t, s, d)); } catch (e) { throw aHttps(e); }
  };
}

let servicio;
function activo() {
  if (!servicio) {
    const { getApps, initializeApp } = require('firebase-admin/app'), { getFirestore } = require('firebase-admin/firestore'); if (!getApps().length) initializeApp();
    const P = require('./product-operational-domain').__productOperationalDomain; servicio = crearServicio({ db: getFirestore(), leer: P.authorizeRead, editar: P.authorize, alcanza: P.withinScope });
  }
  return servicio;
}
// Entra por orbit360ProductOperationalCommand ({ riskAdmin }); no se despliega como función aparte.
exports.ejecutar = request => activo()(request);
Object.defineProperty(exports, '__crearServicio', { value: crearServicio, enumerable: false });
Object.defineProperty(exports, '__base', { value: { base, sha, idOk, correoDe, tapar, no, paisDe, aHttps, leerMetodo, MAX, MESES_ACCESO }, enumerable: false });
