'use strict';
// A&S Contigo · lado del cliente. Función aparte de las del equipo.
// Cada llamada vuelve a comprobar identidad, correo verificado y acceso vigente;
// el navegador nunca manda un cliente, solo referencias que se resuelven aquí.
// Una solicitud no modifica pólizas, recibos, cobros ni reclamos: crea una gestión
// en Ops para que el equipo la atienda.
const crypto = require('node:crypto');
const { HttpsError, onCall } = require('firebase-functions/v2/https');
const R = require('./contigo-risk-contract');
const { base, sha, idOk, tapar, no, paisDe, aHttps, leerMetodo, MAX, MESES_ACCESO } = require('./contigo-risk-domain').__base;
const { text, norm, fecha } = R;

const POR_DIA = 40;
const TIPOS = {
  cobertura: 'Consulta sobre una cobertura', cambio: 'Cambio en una póliza', certificado: 'Certificado o constancia', documento: 'Copia de un documento',
  renovacion: 'Renovación', pagos: 'Consulta sobre pagos', siniestro: 'Seguimiento de un siniestro', riesgos: 'Asesoría en riesgos', contacto: 'Hablar con mi asesor', datos: 'Actualizar mis datos', otro: 'Otra solicitud'
};
const SINIESTRO = { reportado: 'Reportado', en_analisis: 'En análisis', documentacion: 'Documentación', aprobado: 'Aprobado', pagado: 'Pagado', rechazado: 'Rechazado' };
const PAGADO = ['pagado', 'conciliado'], REPORTADO = ['pago_reportado', 'pago_reportado_aplicado', 'pago_reportado_asesor', 'pago_reportado_asesor_aplicado', 'pago_inferido', 'reportado', 'inferido'];
const numero = v => { if (v == null || String(v).trim() === '') return null; const n = Number(v); return Number.isFinite(n) ? n : null; };
const nombre = c => text(c.nombre || c.razonSocial || c.name, 180) || 'Cliente';
const enRevision = x => REPORTADO.includes(norm(x.estadoOperativo)) || ['PAID_REPORTED', 'PAID_INFERRED', 'REPORTED_PENDING_OPERATIVE_VALIDATION'].includes(text(x.paymentState).toUpperCase()) || [x.inferredPaid, x.paidInferred, x.pagoReportado].includes(true) || text(x.applicationState).toUpperCase() === 'APPLIED_INFERRED' || text(x.directOrInferred).toUpperCase() === 'INFERRED';
// Mismas señales que usa Cobros: un pago inferido o reportado no es un pago confirmado.
const confirmado = x => !enRevision(x) && (PAGADO.includes(norm(x.estado)) || ['PAID_DIRECT', 'PAID_CONFIRMED'].includes(text(x.paymentState).toUpperCase()) || text(x.applicationState).toUpperCase() === 'APPLIED_DIRECT' || x.conciliado === true);
function estadoRecibo(r, pagos, reportado, hoy) {
  if (confirmado(r) || pagos.some(confirmado)) return 'PAGO_CONFIRMADO';
  if (reportado || enRevision(r) || pagos.some(enRevision)) return 'PAGO_REPORTADO_EN_VALIDACION';
  const vence = venceDe(r); if (!vence || numero(montoDe(r)) == null || r.fechaPago || pagos.length) return 'REQUIERE_VALIDACION';
  return vence < hoy ? 'PENDIENTE_EXIGIBLE' : 'PENDIENTE_FUTURO';
}
const venceDe = r => fecha(r.fechaLimite || r.vence || r.fechaVencimiento);
const montoDe = r => r.primaTotal != null ? r.primaTotal : r.montoTotal != null ? r.montoTotal : r.monto;
// El cliente ve el avance real de la gestión, sin notas internas ni nombres del equipo.
function estadoSolicitud(s, g) {
  if (!g) return s.estado || 'RECIBIDA';
  const e = norm(g.estado); if (g.archivado === true || ['archivada', 'cancelada', 'cerrada', 'anulada'].includes(e)) return 'CERRADA';
  if (['resuelta', 'completada', 'finalizada', 'terminada', 'hecha'].includes(e)) return 'COMPLETADA';
  if (/espera|informacion|documento|cliente/.test(e)) return 'REQUIERE_INFORMACION';
  return ['', 'pendiente', 'recibida', 'nueva', 'nuevo', 'por_hacer'].includes(e) ? 'RECIBIDA' : 'EN_GESTION';
}
const abierta = e => !['COMPLETADA', 'CERRADA'].includes(e);

function crearServicio({ db, ahora = () => new Date() }) {
  const B = base(db), { raiz, col, items } = B, iso = () => ahora().toISOString();
  const ref = (g, tipo, id) => crypto.createHmac('sha256', g.clave).update(tipo + '|' + id).digest('base64url').slice(0, 22);
  const pulir = (d, campo, max, min = 1) => { const s = text(d[campo], max); if (s.length < min) no('failed-precondition', 'Completa los datos que faltan.', campo); return s; };

  async function identidad(request, t) {
    const a = request.auth; if (!a || !a.uid) no('unauthenticated', 'Inicia sesión.');
    const tk = a.token || {}, correo = text(tk.email, 200).toLowerCase();
    return { uid: a.uid, correo, verificado: !!correo && tk.email_verified === true };
  }
  async function accesos(t, yo) {
    const q = await col(t, 'portalCustomerAccessGrants').where('uid', '==', yo.uid).limit(50).get();
    return q.docs.map(d => d.data()).filter(g => g.tenantId === t && g.uid === yo.uid && g.correo === yo.correo && g.estado === 'activo' && g.vence > iso() && g.clave);
  }
  async function cuentaDe(t, yo, r) {
    if (!yo.verificado) no('permission-denied', 'Confirma tu correo para continuar.', 'CORREO');
    const g = (await accesos(t, yo)).find(x => ref(x, 'cuenta', x.clienteId) === text(r, 40)); if (!g) no('permission-denied', 'Ya no tienes acceso a esta cuenta. Habla con tu asesor.', 'SIN_ACCESO');
    const c = await B.uno(t, 'clientes', g.clienteId); if (!c) no('failed-precondition', 'Esta cuenta necesita una revisión. Habla con tu asesor.', 'CUENTA');
    return { g, c };
  }

  async function sesion(t, yo) {
    if (!yo.verificado) return { estado: 'verificar_correo', cuentas: [] };
    const gs = await accesos(t, yo), cuentas = (await Promise.all(gs.map(async g => { const c = await B.uno(t, 'clientes', g.clienteId); return c ? { ref: ref(g, 'cuenta', g.clienteId), nombre: nombre(c), pais: await paisCuenta(t, c), rol: g.rol } : null; }))).filter(Boolean);
    return { estado: cuentas.length ? 'activo' : 'sin_acceso', cuentas };
  }
  async function paisCuenta(t, c) { if (paisDe(c)) return paisDe(c); const p = [...new Set((await B.filas(t, 'polizas', 'clienteId', c.id)).filas.map(paisDe).filter(Boolean))]; return p.length === 1 ? p[0] : ''; }
  async function activar(t, yo, d) {
    if (!yo.verificado) no('permission-denied', 'Confirma tu correo para continuar.', 'CORREO');
    if (!/^[A-Za-z0-9_-]{43}$/.test(text(d.token, 80))) no('failed-precondition', 'Este enlace no es válido o ya venció. Pide uno nuevo a tu asesor.', 'ENLACE');
    const inv = col(t, 'contigoInvitations').doc(sha(text(d.token, 80))), miembro = raiz(t).collection('members').doc(yo.uid);
    await db.runTransaction(async tx => {
      const [i, m] = await Promise.all([tx.get(inv), tx.get(miembro)]), x = i.exists ? i.data() : null;
      // Misma respuesta para enlace inexistente, usado, vencido o de otra persona.
      if (!x || x.tenantId !== t || x.estado !== 'pendiente' || x.vence <= iso() || x.correo !== yo.correo) no('failed-precondition', 'Este enlace no es válido o ya venció. Pide uno nuevo a tu asesor.', 'ENLACE');
      if (m.exists) no('failed-precondition', 'Este correo pertenece a una cuenta del equipo. Usa un correo personal.', 'EQUIPO');
      const id = sha(yo.uid + '|' + x.clienteId).slice(0, 40), vence = new Date(ahora()); vence.setUTCMonth(vence.getUTCMonth() + MESES_ACCESO);
      tx.set(col(t, 'portalCustomerAccessGrants').doc(id), { schemaVersion: 'gravicentra-contigo-grant-v1', id, tenantId: t, uid: yo.uid, correo: yo.correo, clienteId: x.clienteId, rol: x.rol, estado: 'activo', desde: iso(), vence: vence.toISOString(), invitacionId: x.id, autorizadoPor: x.por, clave: crypto.randomBytes(32).toString('hex') });
      tx.set(inv, { estado: 'usada', usadaEn: iso() }, { merge: true }); evento(tx, t, yo, 'acceso_activado', { clienteId: x.clienteId, accesoId: id });
    });
    return sesion(t, yo);
  }
  const evento = (tx, t, yo, accion, x) => tx.create(col(t, 'contigoEvents').doc(), Object.assign({ schemaVersion: 'gravicentra-contigo-event-v1', tenantId: t, accion, por: yo.uid, rol: 'cliente', en: iso() }, x));

  // Los registros antiguos pueden traer solo la póliza: se buscan por las dos relaciones
  // para no mostrar una sección vacía cuando sí hay datos.
  async function unir(t, n, c, polizas) {
    const q = [await B.filas(t, n, 'clienteId', c.id)], ids = polizas.filas.map(p => p.id), m = new Map(); for (let i = 0; i < ids.length; i += 30) q.push(...await Promise.all([items(t, n).where('polizaId', 'in', ids.slice(i, i + 30)).limit(MAX + 1).get()].map(async p => { const r = await p; return { completo: r.docs.length <= MAX, filas: r.docs.map(d => Object.assign({}, d.data(), { id: d.id })) }; })));
    q.forEach(x => x.filas.forEach(r => { if ((!text(r.tenantId) || text(r.tenantId) === t) && (!text(r.clienteId) || text(r.clienteId) === c.id)) m.set(r.id, r); })); return { completo: polizas.completo && q.every(x => x.completo) && m.size <= MAX, filas: [...m.values()] };
  }
  async function datos(t, c) {
    const lee = n => B.filas(t, n, 'clienteId', c.id), polizas = await lee('polizas'), [recibos, cobros, reclamos, documentos, gestiones, sol] = await Promise.all([unir(t, 'recibosEsperados', c, polizas), unir(t, 'cobros', c, polizas), unir(t, 'reclamos', c, polizas), lee('documentos'), lee('gestiones'), col(t, 'contigoRequests').where('clienteId', '==', c.id).limit(MAX + 1).get()]);
    return { polizas, recibos, cobros, reclamos, documentos, gestiones, solicitudes: { completo: sol.docs.length <= MAX, filas: sol.docs.slice(0, MAX).map(x => x.data()) } };
  }
  async function cuenta(t, yo, d) {
    const { g, c } = await cuentaDe(t, yo, d.cuenta), [x, pais] = await Promise.all([datos(t, c), paisCuenta(t, c)]), hoy = R.hoyEn(pais, iso()), r = (k, id) => ref(g, k, id);
    const bien = x.polizas.filas.filter(p => !paisDe(p) || !pais || paisDe(p) === pais), ids = new Map(bien.map(p => [p.id, p]));
    const aseg = new Map(), veh = new Map(), gest = new Map(x.gestiones.filas.map(z => [z.id, z]));
    await Promise.all([...new Set(bien.map(p => idOk(p.aseguradoraId)).filter(Boolean))].map(async id => { const a = await B.uno(t, 'aseguradoras', id); if (a) aseg.set(id, text(a.nombre || a.name, 120)); }));
    await Promise.all(bien.map(async p => { const v = (await B.filas(t, 'vehiculos', 'polizaId', p.id)); veh.set(p.id, v); }));
    const sucesora = new Map(bien.filter(p => text(p.renuevaDe)).map(p => [text(p.renuevaDe), p])), solicitudes = x.solicitudes.filas.map(s => Object.assign({}, s, { paso: estadoSolicitud(s, gest.get(s.gestionId)) }));
    const etiqueta = id => { const p = ids.get(id); return p ? { poliza: r('poliza', p.id), polizaNombre: text(p.producto || p.ramo, 160) || 'Póliza', polizaNumero: text(p.numero, 80) } : { poliza: '', polizaNombre: '', polizaNumero: '' }; };
    const seccion = (s, filas) => s.completo ? { estado: 'ok', filas } : { estado: 'incompleto', filas: [] };
    const activa = p => ['vigente', 'por_renovar'].includes(norm(p.estado));
    const polizas = bien.map(p => ({
      ref: r('poliza', p.id), numero: text(p.numero, 80), producto: text(p.producto || p.ramo, 160) || 'Póliza', ramo: text(p.ramo, 80), aseguradora: aseg.get(idOk(p.aseguradoraId)) || '', estado: text(p.estado, 40) || 'Por confirmar', activa: activa(p), desde: fecha(p.vigenciaInicio), hasta: fecha(p.vigenciaFin), moneda: text(p.moneda, 8), prima: numero(p.primaTotal), suma: numero(p.sumaAsegurada), frecuencia: text(p.formaPago || p.frecuencia, 60),
      bienes: veh.get(p.id).completo ? veh.get(p.id).filas.map(v => ({ nombre: [v.marca, v.linea || v.modelo, v.anio].map(z => text(z, 40)).filter(Boolean).join(' '), placa: text(v.placa, 20) })) : []
    })).sort((a, b) => b.activa - a.activa || (a.hasta || '9').localeCompare(b.hasta || '9'));
    const pagosDe = new Map(); x.cobros.filas.forEach(k => { const id = text(k.reciboId || k.receiptId, 180); if (id) pagosDe.set(id, [...(pagosDe.get(id) || []), k]); });
    const recibos = x.recibos.filas.filter(f => ids.has(text(f.polizaId, 180)) && !['anulado', 'anulada', 'cancelado', 'cancelada'].includes(norm(f.estado)) && f.__eliminado !== true).map(f => {
      const pagos = pagosDe.get(f.id) || [], rep = solicitudes.find(s => s.tipo === 'pago' && s.itemId === f.id && abierta(s.paso));
      const pagado = pagos.find(confirmado); return Object.assign({ ref: r('recibo', f.id), numero: text(f.numero || f.serie || f.numeroReciboFuente, 80), cuota: text(f.cuota, 20), vence: venceDe(f), monto: numero(montoDe(f)), moneda: text(f.moneda, 8) || text((ids.get(text(f.polizaId, 180)) || {}).moneda, 8), estado: x.cobros.completo ? estadoRecibo(f, pagos, rep, hoy) : 'REQUIERE_VALIDACION', pagado: fecha((pagado && pagado.fechaPago) || (confirmado(f) && f.fechaPago)), reportado: rep ? rep.en.slice(0, 10) : '' }, etiqueta(text(f.polizaId, 180)));
    }).sort((a, b) => (a.vence || '9').localeCompare(b.vence || '9'));
    const enDias = f => Math.round((Date.parse(f + 'T12:00:00Z') - Date.parse(hoy + 'T12:00:00Z')) / 864e5);
    // Cada paso de una renovación aparece solo si hay un registro que lo demuestre.
    const renovaciones = bien.filter(p => activa(p) && fecha(p.vigenciaFin) && enDias(fecha(p.vigenciaFin)) <= 90 || sucesora.has(p.id) && enDias(fecha(p.vigenciaFin) || hoy) > -60).map(p => {
      const gs = x.gestiones.filas.filter(z => text(z.polizaId, 180) === p.id && /renova/.test(norm(z.tipo + ' ' + text(z.workflowType))) && z.archivado !== true), nueva = sucesora.get(p.id);
      return Object.assign({ hasta: fecha(p.vigenciaFin), dias: fecha(p.vigenciaFin) ? enDias(fecha(p.vigenciaFin)) : null, unica: /no_renovable|unica/.test(norm(p.renovabilidad)), paso: nueva ? 'renovada' : gs.length ? 'en_gestion' : 'sin_gestion', nueva: nueva ? text(nueva.numero, 80) : '' }, etiqueta(p.id));
    }).sort((a, b) => (a.hasta || '9').localeCompare(b.hasta || '9'));
    const siniestros = x.reclamos.filas.map(k => Object.assign({ ref: r('siniestro', k.id), numero: text(k.numero, 80), tipo: text(k.tipo, 120) || 'Siniestro', fecha: fecha(k.fecha), reportado: fecha(k.fechaReporte), paso: SINIESTRO[norm(k.estado)] || 'En revisión' }, etiqueta(text(k.polizaId, 180)))).sort((a, b) => b.fecha.localeCompare(a.fecha));
    // Un documento sale solo si alguien lo marcó visible para el cliente, y sin rutas de archivo.
    const documentos = x.documentos.filas.filter(k => k.portalVisible === true && k.archivado !== true).map(k => Object.assign({ ref: r('documento', k.id), nombre: text(k.nombre || k.tipo, 200) || 'Documento', tipo: text(k.tipo, 80), fecha: fecha(k.fecha) }, etiqueta(text(k.polizaId, 180)))).sort((a, b) => b.fecha.localeCompare(a.fecha));
    const riesgos = await riesgosDe(t, g, c, ids, hoy);
    return {
      cuenta: { ref: d.cuenta, nombre: nombre(c), pais, tipo: /empresa|juridic|corporativ/.test(norm(text(c.tipo) + ' ' + text(c.tipoCliente))) ? 'empresa' : 'persona', rol: g.rol, correo: tapar(text(c.email || c.correo)), telefono: text(c.telefono || c.celular).replace(/\D/g, '').slice(-4).replace(/^(\d{4})$/, '••• $1') }, hoy, avisos: { polizasPorRevisar: x.polizas.filas.length - bien.length },
      polizas: seccion(x.polizas, polizas), recibos: x.cobros.completo ? seccion(x.recibos, recibos) : { estado: 'incompleto', filas: [] }, renovaciones: seccion(x.polizas, renovaciones), siniestros: seccion(x.reclamos, siniestros), documentos: seccion(x.documentos, documentos),
      solicitudes: seccion(x.solicitudes, solicitudes.map(s => ({ ref: r('solicitud', s.id), folio: s.folio, tipo: s.tipo, titulo: s.titulo, detalle: s.detalle, paso: s.paso, en: s.en, mensajes: (s.mensajes || []).map(m => ({ texto: m.texto, en: m.en })), poliza: s.polizaId && ids.has(s.polizaId) ? etiqueta(s.polizaId).polizaNombre : '' })).sort((a, b) => b.en.localeCompare(a.en))), riesgos
    };
  }
  async function riesgosDe(t, g, c, polizas, hoy) {
    const [casos, auto, aportes] = await Promise.all([col(t, 'riskCases').where('clienteId', '==', c.id).limit(50).get(), col(t, 'riskSelfAssessments').doc(sha(c.id)).get(), col(t, 'riskContributions').where('clienteId', '==', c.id).limit(MAX).get()]);
    const ap = aportes.docs.map(x => x.data()), listos = await Promise.all(casos.docs.map(x => x.data()).filter(k => k.compartida && k.estado !== 'archivado').map(async k => {
      const v = await col(t, 'riskCases').doc(k.id).collection('versiones').doc(String(k.compartida.revision)).get(); if (!v.exists) return null; const z = v.data(), rr = (a, b) => ref(g, a + '|' + k.id, b);
      const p = R.paraCliente(z, { metodo: leerMetodo(z.metodo), hoy, ref: rr, poliza: id => { const q = polizas.get(id); return { poliza: q ? text(q.producto || q.ramo, 160) : 'Póliza', numero: q ? text(q.numero, 80) : '', vence: q ? fecha(q.vigenciaFin) : '' }; } });
      return Object.assign(p, { ref: ref(g, 'caso', k.id), aportes: ap.filter(a => a.casoId === k.id).sort((a, b) => b.en.localeCompare(a.en)).map(a => ({ item: a.itemId ? rr(a.itemTipo, a.itemId) : '', texto: a.texto, avance: a.avance, estado: a.estado, respuesta: a.respuesta || '', en: a.en })) });
    }));
    const a = auto.exists ? auto.data() : null;
    return { expedientes: listos.filter(Boolean), autoevaluacion: a ? { grupos: a.grupos, respuestas: a.respuestas, notas: a.notas || {}, contestadas: a.contestadas, total: a.total, en: a.en, version: a.version, estado: a.estado } : null };
  }

  /* ---- escribir: una clave por intento, un registro por clave ---- */
  async function unaVez(t, yo, d, coleccion, prefijo, armar) {
    const clave = text(d.clave, 80); if (!/^[A-Za-z0-9_-]{12,80}$/.test(clave)) no('invalid-argument', 'Vuelve a intentarlo.');
    const id = prefijo + sha([t, yo.uid, clave].join('|')).slice(0, 24), doc = col(t, coleccion).doc(id), uso = col(t, 'contigoUsage').doc(sha(yo.uid).slice(0, 24) + '_' + iso().slice(0, 10));
    return db.runTransaction(async tx => {
      const [ya, u, g] = await Promise.all([tx.get(doc), tx.get(uso), tx.get(col(t, 'portalCustomerAccessGrants').doc(d.__grant))]);
      if (!g.exists || g.data().estado !== 'activo' || g.data().vence <= iso()) no('permission-denied', 'Ya no tienes acceso a esta cuenta. Habla con tu asesor.', 'SIN_ACCESO');
      if (ya.exists) return ya.data(); const n = u.exists ? u.data().n : 0; if (n >= POR_DIA) no('resource-exhausted', 'Hoy enviaste muchas solicitudes. Habla con tu asesor si es urgente.');
      const escribe = await armar(id, tx); tx.set(uso, { tenantId: t, n: n + 1, dia: iso().slice(0, 10) }); return escribe(doc);
    });
  }
  async function solicitud(t, yo, g, c, d, { tipo, titulo, detalle, polizaId = '', itemId = '', prioridad = 'Media', extra = {}, unica }) {
    const pol = polizaId ? await B.uno(t, 'polizas', polizaId) : null, pais = paisDe(pol || {}) || await paisCuenta(t, c);
    if (!pais) no('failed-precondition', 'Esta cuenta necesita una revisión. Habla con tu asesor.', 'CUENTA');
    const r = await unaVez(t, yo, Object.assign({}, d, { __grant: g.id }), 'contigoRequests', 'sol_', async (id, tx) => {
      const gestionId = 'ges_contigo_' + id.slice(4), ges = items(t, 'gestiones').doc(gestionId), act = 'act_ops_' + sha(t + '|' + gestionId).slice(0, 24);
      // Un solo reporte abierto por recibo, aunque llegue desde dos dispositivos.
      if (unica) { const q = await tx.get(col(t, 'contigoRequests').where('clienteId', '==', c.id).where('itemId', '==', itemId)); for (const x of q.docs) { const gx = await tx.get(items(t, 'gestiones').doc(x.data().gestionId)); if (x.data().tipo === tipo && abierta(estadoSolicitud(x.data(), gx.exists ? gx.data() : null))) no('failed-precondition', unica, 'REPETIDO'); } }
      return doc => {
        const en = iso(), folio = 'C-' + id.slice(4, 10).toUpperCase(), fila = { schemaVersion: 'gravicentra-contigo-request-v1', id, folio, tenantId: t, clienteId: c.id, polizaId, itemId, gestionId, tipo, titulo, detalle, estado: 'RECIBIDA', en, uid: yo.uid, mensajes: [] }, asesorId = text((pol && pol.asesorId) || c.asesorId, 180);
        tx.create(doc, Object.assign({}, fila, extra));
        tx.create(ges, { id: gestionId, tenantId: t, lista: 'Gestiones Admin', tipo: titulo, titulo: `${titulo} · ${nombre(c)}`.slice(0, 240), clienteId: c.id, polizaId, asesorId, aseguradoraId: text(pol && pol.aseguradoraId, 180), ramo: text(pol && pol.ramo, 140), pais, moneda: text((pol && pol.moneda) || c.moneda, 8).toUpperCase(), producto: text(pol && pol.producto, 180), estado: 'Pendiente', prioridad, origen: 'Portal del cliente', nota: `Solicitud ${folio} desde A&S Contigo.\n${detalle}`, archivado: false, contigoSolicitudId: id, actividadCliente360Id: act, creado: en.slice(0, 10), createdAt: en });
        tx.create(items(t, 'actividades').doc(act), { id: act, tenantId: t, clienteId: c.id, polizaId, asesorId, pais, gestionId, origen: 'ops', tipo: 'sistema', icon: '🗂', fecha: R.hoyEn(pais, en), titulo: 'Gestión creada: ' + titulo, detalle: 'El cliente la envió desde A&S Contigo', createdAt: en });
        evento(tx, t, yo, 'solicitud_creada', { clienteId: c.id, solicitudId: id, gestionId, asunto: tipo }); return fila;
      };
    });
    return { folio: r.folio };
  }
  const polizaDe = async (t, g, c, r) => { if (!text(r)) return null; const p = (await B.filas(t, 'polizas', 'clienteId', c.id)).filas.find(x => ref(g, 'poliza', x.id) === text(r, 40)); if (!p) no('not-found', 'No encontramos esa póliza en tu cuenta.'); return p; };
  const conFecha = (v, hoy, msg) => { const f = fecha(v); if (!f || f > hoy) no('failed-precondition', msg); return f; };

  async function solicitar(t, yo, d) {
    const { g, c } = await cuentaDe(t, yo, d.cuenta), tipo = Object.hasOwn(TIPOS, d.tipo) ? d.tipo : no('invalid-argument', 'Elige el tipo de solicitud.'), p = await polizaDe(t, g, c, d.poliza);
    return solicitud(t, yo, g, c, d, { tipo, titulo: TIPOS[tipo], detalle: pulir(d, 'detalle', 1500, 5), polizaId: p ? p.id : '' });
  }
  async function reportarPago(t, yo, d) {
    const { g, c } = await cuentaDe(t, yo, d.cuenta), v = await cuenta(t, yo, d), r = v.recibos.filas.find(x => x.ref === text(d.recibo, 40)); if (!r) no('not-found', 'No encontramos ese recibo en tu cuenta.');
    const ya = (await unir(t, 'recibosEsperados', c, await B.filas(t, 'polizas', 'clienteId', c.id))).filas.find(x => ref(g, 'recibo', x.id) === r.ref), previa = await yaHecha(t, yo, d); if (previa) return previa;
    if (r.estado === 'PAGO_CONFIRMADO') no('failed-precondition', 'Este recibo ya aparece pagado.'); if (r.estado === 'PAGO_REPORTADO_EN_VALIDACION') no('failed-precondition', 'Este pago ya está en revisión.', 'REPETIDO');
    const cuando = conFecha(d.fecha, v.hoy, 'Revisa la fecha del pago. No puede ser futura.'), monto = numero(d.monto); if (monto == null || monto <= 0 || monto > 1e10) no('failed-precondition', 'Escribe el monto que pagaste.');
    const medio = pulir(d, 'medio', 60), referencia = pulir(d, 'referencia', 120, 3);
    return solicitud(t, yo, g, c, d, { tipo: 'pago', titulo: 'Validar pago reportado', prioridad: 'Alta', polizaId: ya.polizaId, itemId: ya.id, unica: 'Este pago ya está en revisión.', detalle: `Recibo ${r.numero || r.cuota || 'sin número'} · ${r.polizaNombre} ${r.polizaNumero}\nFecha del pago: ${cuando}\nMonto: ${monto.toFixed(2)} ${r.moneda}\nMedio: ${medio}\nReferencia: ${referencia}`, extra: { pago: { fecha: cuando, monto, moneda: r.moneda, medio, referencia } } });
  }
  async function yaHecha(t, yo, d) { const clave = text(d.clave, 80), x = await col(t, 'contigoRequests').doc('sol_' + sha([t, yo.uid, clave].join('|')).slice(0, 24)).get(); return x.exists ? { folio: x.data().folio } : null; }
  async function reportarSiniestro(t, yo, d) {
    const { g, c } = await cuentaDe(t, yo, d.cuenta), p = await polizaDe(t, g, c, d.poliza), cuando = conFecha(d.fecha, R.hoyEn(await paisCuenta(t, c), iso()), 'Revisa la fecha. No puede ser futura.');
    const que = pulir(d, 'detalle', 1500, 10), donde = pulir(d, 'lugar', 200, 2), heridos = { si: 'Sí', no: 'No', no_se: 'No lo sé' }[d.heridos] || no('failed-precondition', 'Indica si hay personas heridas.');
    return solicitud(t, yo, g, c, d, { tipo: 'siniestro', titulo: 'Siniestro reportado por el cliente', prioridad: 'Alta', polizaId: p ? p.id : '', detalle: `${p ? '' : 'El cliente no sabe qué póliza aplica.\n'}Fecha: ${cuando}\nLugar: ${donde}\nPersonas heridas: ${heridos}\nTeléfono para llamar: ${text(d.telefono, 40) || 'el registrado'}\n${que}` });
  }
  async function responder(t, yo, d) {
    const { g, c } = await cuentaDe(t, yo, d.cuenta), q = await col(t, 'contigoRequests').where('clienteId', '==', c.id).limit(MAX).get(), s = q.docs.map(x => x.data()).find(x => ref(g, 'solicitud', x.id) === text(d.solicitud, 40)); if (!s) no('not-found', 'No encontramos esa solicitud.');
    const texto = pulir(d, 'texto', 1000, 2), clave = text(d.clave, 80); if (!/^[A-Za-z0-9_-]{12,80}$/.test(clave)) no('invalid-argument', 'Vuelve a intentarlo.');
    await db.runTransaction(async tx => {
      const sr = col(t, 'contigoRequests').doc(s.id), gr = items(t, 'gestiones').doc(s.gestionId), [a, b, gg] = await Promise.all([tx.get(sr), tx.get(gr), tx.get(col(t, 'portalCustomerAccessGrants').doc(g.id))]), m = a.data().mensajes || [];
      if (gg.data().estado !== 'activo') no('permission-denied', 'Ya no tienes acceso a esta cuenta. Habla con tu asesor.', 'SIN_ACCESO');
      if (m.some(x => x.clave === clave)) return; if (!b.exists || !abierta(estadoSolicitud(s, b.data()))) no('failed-precondition', 'Esta solicitud ya terminó. Crea una nueva si necesitas algo más.'); if (m.length >= 30) no('resource-exhausted', 'Esta solicitud tiene muchos mensajes. Habla con tu asesor.');
      tx.set(sr, { mensajes: [...m, { clave, texto, en: iso() }] }, { merge: true }); tx.set(gr, { nota: `${text(b.data().nota, 9000)}\n\nEl cliente agregó (${iso().slice(0, 10)}): ${texto}`.slice(0, 12000) }, { merge: true }); evento(tx, t, yo, 'solicitud_ampliada', { clienteId: c.id, solicitudId: s.id });
    });
    return { folio: s.folio };
  }
  async function autoevaluar(t, yo, d) {
    const { g, c } = await cuentaDe(t, yo, d.cuenta), a = R.autoevaluacion(d), doc = col(t, 'riskSelfAssessments').doc(sha(c.id)); if (!a.contestadas) no('failed-precondition', 'Contesta al menos una pregunta.');
    const tipo = a.grupos.some(x => R.BIBLIOTECA.find(b => b.id === x).tipo === 'empresa') ? 'empresa' : 'persona';
    await db.runTransaction(async tx => {
      const [x, gg] = await Promise.all([tx.get(doc), tx.get(col(t, 'portalCustomerAccessGrants').doc(g.id))]), v = x.exists ? x.data().version : 0; if (gg.data().estado !== 'activo') no('permission-denied', 'Ya no tienes acceso a esta cuenta. Habla con tu asesor.', 'SIN_ACCESO');
      if (v !== Number(d.version || 0)) no('aborted', 'Tu autoevaluación cambió en otro dispositivo. Ábrela otra vez.', 'VERSION_CAMBIO');
      tx.set(doc, Object.assign({ schemaVersion: 'gravicentra-risk-self-assessment-v1', tenantId: t, clienteId: c.id, biblioteca: R.BIBLIOTECA_VERSION, tipo, estado: 'recibida', version: v + 1, en: iso(), uid: yo.uid }, a)); tx.create(doc.collection('versiones').doc(String(v + 1)), Object.assign({ tenantId: t, clienteId: c.id, version: v + 1, en: iso() }, a)); evento(tx, t, yo, 'autoevaluacion_recibida', { clienteId: c.id, version: v + 1 });
    });
    return { version: Number(d.version || 0) + 1 };
  }
  async function aportar(t, yo, d) {
    const { g, c } = await cuentaDe(t, yo, d.cuenta), casos = await col(t, 'riskCases').where('clienteId', '==', c.id).limit(50).get(), k = casos.docs.map(x => x.data()).find(x => x.compartida && x.estado !== 'archivado' && ref(g, 'caso', x.id) === text(d.expediente, 40)); if (!k) no('not-found', 'Ese plan ya no está disponible.');
    const v = (await col(t, 'riskCases').doc(k.id).collection('versiones').doc(String(k.compartida.revision)).get()).data(), rr = (a, b) => ref(g, a + '|' + k.id, b); let itemTipo = '', itemId = '';
    if (text(d.item)) { v.contenido.riesgos.forEach(r => { if (rr('riesgo', r.id) === d.item) { itemTipo = 'riesgo'; itemId = r.id; } r.acciones.forEach(a => { if (rr('accion', a.id) === d.item) { itemTipo = 'accion'; itemId = a.id; } }); }); if (!itemId) no('not-found', 'Ese punto ya no está en tu plan.'); }
    const texto = pulir(d, 'texto', 1000, 2), avance = itemTipo === 'accion' && ['en_curso', 'hecha'].includes(d.avance) ? d.avance : '';
    await unaVez(t, yo, Object.assign({}, d, { __grant: g.id }), 'riskContributions', 'apo_', async (id, tx) => doc => {
      const fila = { schemaVersion: 'gravicentra-risk-contribution-v1', id, tenantId: t, casoId: k.id, clienteId: c.id, revision: k.compartida.revision, tipo: avance ? 'avance' : 'comentario', itemTipo, itemId, texto, avance, estado: 'recibido', en: iso(), uid: yo.uid };
      tx.create(doc, fila); evento(tx, t, yo, 'aporte_recibido', { clienteId: c.id, casoId: k.id, aporteId: id }); return fila;
    });
    return {};
  }
  // Preferencias y avance de Academia: son de la persona, no de la cuenta.
  const LECCION = /^[a-z0-9-]{3,40}$/, TEMAS = ['movilidad', 'hogar', 'trabajo', 'empresa'], FRECUENCIA = ['ninguna', 'mensual', 'semanal'], MOMENTOS = ['entrega', 'servicio', 'vigencia', 'renovacion', 'siniestro'];
  const perfilRef = (t, yo) => col(t, 'contigoProfiles').doc(sha(yo.uid));
  async function perfil(t, yo, d) {
    await cuentaDe(t, yo, d.cuenta); const x = await perfilRef(t, yo).get(), p = x.exists ? x.data() : {}, n = {};
    if (d.preferencias) { const temas = [...new Set([].concat(d.preferencias.temas || []))]; if (temas.some(z => !TEMAS.includes(z)) || !FRECUENCIA.includes(d.preferencias.frecuencia)) no('invalid-argument', 'Revisa tus preferencias.'); n.preferencias = { temas, frecuencia: d.preferencias.frecuencia, en: iso() }; }
    if (d.leccion) { if (!LECCION.test(d.leccion) || Object.keys(p.lecciones || {}).length >= 100) no('invalid-argument', 'Lección inválida.'); n.lecciones = Object.assign({ [d.leccion]: iso() }, p.lecciones); }
    if (Object.keys(n).length) await perfilRef(t, yo).set(Object.assign({ tenantId: t, uid: yo.uid }, n), { merge: true });
    return { preferencias: n.preferencias || p.preferencias || { temas: [], frecuencia: 'ninguna' }, lecciones: Object.keys(n.lecciones || p.lecciones || {}) };
  }
  // Una opinión baja abre una gestión para que alguien la atienda.
  async function opinar(t, yo, d) {
    const { g, c } = await cuentaDe(t, yo, d.cuenta), puntaje = Number(d.puntaje), comentario = text(d.comentario, 1000); if (!MOMENTOS.includes(d.momento) || !Number.isInteger(puntaje) || puntaje < 1 || puntaje > 5) no('failed-precondition', 'Elige una valoración.');
    const r = puntaje <= 2 ? await solicitud(t, yo, g, c, d, { tipo: 'opinion', titulo: 'Atender una opinión del cliente', prioridad: 'Alta', detalle: `Valoración: ${puntaje} de 5 (${d.momento}).\n${comentario || 'Sin comentario.'}` }) : {};
    await unaVez(t, yo, Object.assign({}, d, { __grant: g.id }), 'contigoFeedback', 'opi_', async (id, tx) => doc => { const fila = { id, tenantId: t, clienteId: c.id, momento: d.momento, puntaje, comentario, en: iso() }; tx.create(doc, fila); return fila; });
    return r;
  }
  const ACCIONES = { sesion, perfil, opinar, activar, cuenta, solicitar, reportar_pago: reportarPago, reportar_siniestro: reportarSiniestro, responder, autoevaluar, aportar };
  return async function ejecutar(request) {
    const d = request.data || {}, t = text(d.tenantId, 120); if (!/^[A-Za-z0-9_-]{2,80}$/.test(t)) no('invalid-argument', 'Solicitud inválida.'); if (!Object.hasOwn(ACCIONES, d.accion)) no('invalid-argument', 'Acción inválida.');
    try {
      const yo = await identidad(request, t); if (!(await B.config(t)).encendido) no('failed-precondition', 'A&S Contigo todavía no está disponible.', 'APAGADO');
      const r = await ACCIONES[d.accion](t, yo, d); return Object.assign({ ok: true }, r, d.accion === 'sesion' || d.accion === 'activar' ? { biblioteca: R.BIBLIOTECA.map(b => ({ id: b.id, nombre: b.nombre, tipo: b.tipo, icono: b.icono, lema: b.lema, items: b.items.map(i => ({ id: i.id, proceso: i.proceso, evento: i.evento, pregunta: i.pregunta, accion: i.accion })) })), tipos: TIPOS } : {});
    } catch (e) { throw aHttps(e); }
  };
}

let servicio;
function activo() {
  if (!servicio) { const { getApps, initializeApp } = require('firebase-admin/app'), { getFirestore } = require('firebase-admin/firestore'); if (!getApps().length) initializeApp(); servicio = crearServicio({ db: getFirestore() }); }
  return servicio;
}
exports.orbit360ContigoPortal = onCall({ region: 'us-central1', cors: true, timeoutSeconds: 60, memory: '256MiB' }, request => activo()(request));
Object.defineProperty(exports, '__crearServicio', { value: crearServicio, enumerable: false });
