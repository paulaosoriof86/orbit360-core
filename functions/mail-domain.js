'use strict';
// Gravicentra Insurance · correo recibido de cada usuario.
// Cada persona conecta su propio buzón; la clave vive en Secret Manager y nunca
// vuelve al navegador. Los mensajes solo los ve su dueño hasta que se vinculan a
// una ficha: el vínculo guarda un registro que ven quienes ya pueden ver esa ficha.
// Este servicio no envía correos ni modifica el buzón.
const { HttpsError, onCall } = require('firebase-functions/v2/https');
const { getApps, initializeApp } = require('firebase-admin/app');
const { getFirestore, FieldValue } = require('firebase-admin/firestore');
const C = require('./mail-contract');
const { resolveProductActiveRole, normalizeRole } = require('./product-active-role-contract');

const DIRECCION = new Set(['direccion', 'superadmin', 'super_admin', 'admintenant', 'admin_tenant', 'admin']);
const FUERA = new Set(['cliente', 'portal', 'portal_cliente', 'integration']);
const CAMPOS = ['id', 'carpeta', 'de', 'deNombre', 'para', 'asunto', 'fecha', 'extracto', 'adjuntos', 'leido', 'destacado', 'vinculo', 'vinculoOrigen'];
const INTENTOS = 5, PAUSA = 15 * 60000;
const no = (code, msg, d) => { throw new HttpsError(code, msg, d); };
const lista = v => [].concat(v || []).map(x => normalizeRole(x)).filter(Boolean);

function crearServicio({ db, boveda, abrirBuzon, fichas, ahora = () => Date.now() }) {
  const raiz = t => db.collection('tenants').doc(t);
  const iso = () => new Date(ahora()).toISOString();
  const buzon = s => raiz(s.t).collection('mailboxes').doc(s.uid);
  const mensajes = s => buzon(s).collection('messages');
  const vinculos = t => raiz(t).collection('mailLinks');
  const conf = async t => { const d = await raiz(t).collection('config').doc('mail').get(); return (d.exists && d.data().servidores) || {}; };

  async function sesion(request, t) {
    const uid = request.auth && request.auth.uid; if (!uid) no('unauthenticated', 'Inicia sesión.');
    const [m, a] = await Promise.all([raiz(t).collection('members').doc(uid).get(), raiz(t).collection('config').doc('access').get()]);
    const member = m.exists ? m.data() : null, est = member ? [member.status, member.estado].map(x => C.texto(x).toLowerCase()).filter(Boolean) : [];
    if (!member || C.texto(member.tenantId) !== t || member.active === false || member.activo === false || member.inactivo === true || !est.length || !est.every(x => x === 'active' || x === 'activo')) no('permission-denied', 'Tu cuenta no está activa en esta empresa.');
    let rol; try { rol = resolveProductActiveRole(member, request.data && request.data.activeRole).activeRole; } catch (_) { no('permission-denied', 'Ese rol no está asignado a tu cuenta.'); }
    const access = a.exists ? a.data() || {} : {}, por = (o, k) => { const x = Object.keys(o || {}).find(y => normalizeRole(y) === k); return x ? o[x] : null; };
    const celda = por(por(access.rolePermissions, rol), 'correo') || {};
    if (FUERA.has(rol) || celda.ver === false || lista(member.modulesRestricted).concat(lista(member.modulosRestringidos)).includes('correo')) no('permission-denied', 'Tu rol no tiene acceso a Correo.');
    return { t, uid, rol, request, direccion: DIRECCION.has(rol) };
  }

  const llave = s => 'orbit360-mail-' + s.t + '-' + C.sha(s.uid).slice(0, 24);
  const vista = m => { const r = {}; CAMPOS.forEach(k => { if (m[k] !== undefined) r[k] = m[k]; }); return r; };
  async function estado(s) {
    const [d, serv, ms, bs] = await Promise.all([buzon(s).get(), conf(s.t), mensajes(s).orderBy('fecha', 'desc').limit(C.LIM.lista).select(...CAMPOS).get(), buzon(s).collection('drafts').orderBy('fecha', 'desc').limit(100).get()]);
    const b = d.exists ? d.data() : {};
    return {
      conectado: b.estado === 'conectado', estado: b.estado || 'sin_conectar', cuenta: b.cuenta || '', revisado: b.revisado || '', quedan: b.quedan || 0,
      puedeConfigurar: s.direccion, dominios: Object.keys(serv).sort(), mensajes: ms.docs.map(x => vista(x.data())), preparados: bs.docs.map(x => x.data())
    };
  }

  async function conectar(s, d) {
    const cuenta = C.correo(d.cuenta), clave = typeof d.clave === 'string' ? d.clave : '', dom = C.dominio(cuenta);
    if (!clave || clave.length > 300 || /[\r\n\0]/.test(clave)) throw new C.Rechazo('CLAVE_INVALIDA', 'Escribe la clave de tu correo.');
    const serv = await conf(s.t); let host = serv[dom] || '';
    if (d.servidor && C.servidor(d.servidor) !== host) { if (!s.direccion) no('permission-denied', 'Solo Dirección puede cambiar el servidor de correo.'); host = C.servidor(d.servidor); }
    if (!host) throw new C.Rechazo('FALTA_SERVIDOR', s.direccion ? 'Escribe el servidor de correo de ' + dom + '.' : 'El correo de ' + dom + ' todavía no está habilitado. Pide a Dirección que conecte primero ese servidor.');
    await db.runTransaction(async tx => {
      const x = await tx.get(buzon(s)), f = ((x.exists && x.data().intentos) || []).filter(n => n > ahora() - PAUSA);
      if (f.length >= INTENTOS) throw new C.Rechazo('ESPERA', 'Hubo varios intentos seguidos. Espera quince minutos antes de probar otra vez, para que el servidor no bloquee tu cuenta.');
      tx.set(buzon(s), { intentos: f.concat(ahora()) }, { merge: true });
    });
    const con = await abrirBuzon({ host, correo: cuenta, clave }); await con.cerrar();
    await boveda.guardar(llave(s), JSON.stringify({ tenantId: s.t, uid: s.uid, cuenta, clave, host }));
    if (serv[dom] !== host) await raiz(s.t).collection('config').doc('mail').set({ servidores: { [dom]: host }, actualizado: iso(), por: s.uid }, { merge: true });
    const previo = await buzon(s).get(), cambia = previo.exists && previo.data().cuenta && previo.data().cuenta !== cuenta;
    if (cambia) await db.recursiveDelete(mensajes(s));
    await buzon(s).set(Object.assign({ tenantId: s.t, uid: s.uid, cuenta, estado: 'conectado', conectadoEl: iso(), intentos: [], revisando: 0 }, cambia || !previo.exists || !previo.data().cursor ? { cursor: {} } : {}), { merge: true });
    return {};
  }
  async function desconectar(s) {
    await boveda.borrar(llave(s));
    await buzon(s).set({ estado: 'sin_conectar', cuenta: '', cursor: {}, quedan: 0, revisando: 0 }, { merge: true });
    await db.recursiveDelete(mensajes(s));
    return {};
  }

  async function conBuzon(s, fn) {
    const raw = await boveda.leer(llave(s)); if (!raw) throw new C.Rechazo('SIN_CONECTAR', 'Conecta primero tu correo.');
    const v = JSON.parse(raw); if (v.tenantId !== s.t || v.uid !== s.uid) no('permission-denied', 'Ese buzón no es tuyo.');
    let con;
    // Una clave rechazada detiene las revisiones: repetirla bloquearía la cuenta.
    try { con = await abrirBuzon({ host: v.host, correo: v.cuenta, clave: v.clave }); } catch (e) { if (e.code === 'CLAVE_RECHAZADA') await buzon(s).set({ estado: 'clave_rechazada' }, { merge: true }); throw e; }
    try { return await fn(con); } finally { await con.cerrar(); }
  }
  async function sincronizar(s) {
    const tomado = await db.runTransaction(async tx => {
      const x = await tx.get(buzon(s)), b = x.exists ? x.data() : {};
      if (b.estado !== 'conectado') throw new C.Rechazo(b.estado === 'clave_rechazada' ? 'CLAVE_RECHAZADA' : 'SIN_CONECTAR', b.estado === 'clave_rechazada' ? 'Tu correo rechazó la clave guardada. Vuelve a conectarlo.' : 'Conecta primero tu correo.');
      if ((b.revisando || 0) > ahora()) return null;
      tx.set(buzon(s), { revisando: ahora() + 110000 }, { merge: true }); return b;
    });
    if (!tomado) return { ocupado: true, nuevos: [], quedan: 0 };
    try {
      const r = await conBuzon(s, async con => {
        const rutas = await con.carpetas(), cursor = Object.assign({}, tomado.cursor), nuevos = []; let quedan = 0;
        for (const k of ['recibidos', 'enviados']) {
          if (!rutas[k]) continue;
          const n = await con.nuevos(rutas[k], Object.assign({ uidValidity: '', ultimoUid: 0 }, cursor[k], { desde: new Date(ahora() - C.LIM.dias * 864e5), limite: C.LIM.lote }));
          const filas = n.mensajes.map(m => ({ flags: m.flags, r: C.desdeImap(k, n.uidValidity, m) }));
          if (filas.length) {
            const refs = filas.map(f => mensajes(s).doc(f.r.id)), hay = await db.getAll(...refs, { fieldMask: ['id'] }), w = db.batch();
            filas.forEach((f, i) => {
              if (hay[i].exists) { w.set(refs[i], { uid: f.r.uid, uidValidity: f.r.uidValidity }, { merge: true }); return; }
              const fila = Object.assign(f.r, { ruta: rutas[k], leido: k === 'enviados' || !!(f.flags && f.flags.has('\\Seen')), destacado: false, vinculo: null, vinculoOrigen: '', guardado: iso() });
              w.set(refs[i], fila); nuevos.push(fila);
            });
            await w.commit();
          }
          cursor[k] = { uidValidity: n.uidValidity, ultimoUid: n.ultimoUid }; quedan += n.quedan;
        }
        return { cursor, nuevos, quedan };
      });
      await buzon(s).set({ cursor: r.cursor, quedan: r.quedan, revisado: iso(), revisando: 0 }, { merge: true });
      if (!r.quedan) await podar(s);
      return { nuevos: r.nuevos.map(vista), quedan: r.quedan };
    } catch (e) { await buzon(s).set({ revisando: 0 }, { merge: true }).catch(() => {}); throw e; }
  }
  // Lo que no se vinculó deja de guardarse aquí a los seis meses; sigue en el buzón.
  async function podar(s) {
    const q = await mensajes(s).where('fecha', '<', new Date(ahora() - C.LIM.conservar * 864e5).toISOString()).limit(200).get();
    const w = db.batch(); let n = 0; q.docs.forEach(x => { if (!x.data().vinculo) { w.delete(x.ref); n++; } }); if (n) await w.commit();
  }

  async function mio(s, id) {
    id = C.texto(id, 60); if (!/^[0-9a-f]{40}$/.test(id)) no('invalid-argument', 'Mensaje inválido.');
    const ref = mensajes(s).doc(id), x = await ref.get(); if (!x.exists) no('not-found', 'Ese mensaje ya no está en tu bandeja.');
    return { ref, m: x.data() };
  }
  async function leer(s, d) {
    const { ref, m } = await mio(s, d.id); if (!m.leido) await ref.set({ leido: true }, { merge: true });
    return { mensaje: Object.assign(vista(m), { leido: true, cuerpo: m.cuerpo || '' }) };
  }
  async function marcar(s, d) {
    const { ref, m } = await mio(s, d.id), c = {};
    ['leido', 'destacado'].forEach(k => { if (typeof d[k] === 'boolean') c[k] = d[k]; });
    await ref.set(c, { merge: true }); return { mensaje: vista(Object.assign(m, c)) };
  }
  async function adjunto(s, d) {
    const { m } = await mio(s, d.id), a = (m.adjuntos || []).find(x => x.parte === String(d.parte)); if (!a) no('not-found', 'Ese adjunto no existe.');
    const r = await conBuzon(s, con => con.parte(m.ruta, m.uidValidity, m.uid, a.parte, C.LIM.adjunto));
    if (!r) no('not-found', 'El mensaje ya no está en el buzón original.');
    if (r.cortado) no('resource-exhausted', 'El adjunto supera 10 MB. Ábrelo desde tu correo.');
    return { nombre: a.nombre, tipo: a.tipo, base64: r.datos.toString('base64') };
  }

  async function soltar(s, m, w) {
    if (!m.vinculo || !m.vinculo.registro) return;
    const ref = vinculos(s.t).doc(m.vinculo.registro), x = await ref.get(); if (!x.exists) return;
    const quedan = (x.data().uids || []).filter(u => u !== s.uid);
    if (quedan.length) w.update(ref, { uids: FieldValue.arrayRemove(s.uid) }); else w.delete(ref);
  }
  async function vincular(s, d) {
    const items = Array.isArray(d.items) ? d.items : []; if (!items.length || items.length > C.LIM.lote * 2) no('invalid-argument', 'Lote de vínculos inválido.');
    const cache = new Map(), hechos = [], rechazados = [];
    for (const it of items) {
      const { ref, m } = await mio(s, it.id), auto = it.auto === true;
      // Una decisión de la persona, también la de quitar, manda sobre la automática.
      if (auto && m.vinculoOrigen) continue;
      const w = db.batch();
      if (!it.tipo) { await soltar(s, m, w); Object.assign(m, { vinculo: null, vinculoOrigen: 'quitado' }); w.update(ref, { vinculo: null, vinculoOrigen: 'quitado' }); await w.commit(); hechos.push(vista(m)); continue; }
      const tipo = C.texto(it.tipo, 20), id = C.texto(it.entidadId, 180), k = tipo + ':' + id; if (!C.TIPOS[tipo] || !id || id.includes('/')) no('invalid-argument', 'Ficha inválida.');
      let f; try { if (!cache.has(k)) cache.set(k, await fichas.ver(s, tipo, id)); f = cache.get(k); } catch (e) { if (!auto || !(e instanceof HttpsError)) throw e; rechazados.push(m.id); continue; }
      const registro = C.idVinculo(m, tipo, id), vinculo = { tipo, id, label: f.label, clienteId: f.clienteId || '', registro };
      if (!m.vinculo || m.vinculo.registro !== registro) await soltar(s, m, w);
      w.set(vinculos(s.t).doc(registro), {
        id: registro, tenantId: s.t, tipo, entidadId: id, label: f.label, clienteId: f.clienteId || '', claves: [k].concat(f.clienteId && tipo !== 'cliente' ? ['cliente:' + f.clienteId] : []),
        direccion: m.carpeta === 'enviados' ? 'saliente' : 'entrante', de: m.de, deNombre: m.deNombre, para: m.para, asunto: m.asunto, fecha: m.fecha, extracto: m.extracto, cuerpo: m.cuerpo || '',
        adjuntos: (m.adjuntos || []).map(a => ({ nombre: a.nombre, bytes: a.bytes })), uids: FieldValue.arrayUnion(s.uid), origen: auto ? 'auto' : 'manual', vinculadoEl: iso(), vinculadoPor: s.uid
      }, { merge: true });
      w.update(ref, { vinculo, vinculoOrigen: auto ? 'auto' : 'manual' }); await w.commit();
      Object.assign(m, { vinculo, vinculoOrigen: auto ? 'auto' : 'manual' }); hechos.push(vista(m));
    }
    return { mensajes: hechos, rechazados };
  }
  // Correos de una ficha, para quien puede ver esa ficha.
  async function deFicha(s, d) {
    const tipo = C.texto(d.tipo, 20), id = C.texto(d.entidadId, 180); if (!C.TIPOS[tipo] || !id || id.includes('/')) no('invalid-argument', 'Ficha inválida.');
    await fichas.ver(s, tipo, id);
    const q = await vinculos(s.t).where('claves', 'array-contains', tipo + ':' + id).limit(200).get(), puede = new Map([[tipo, true]]), r = [];
    for (const x of q.docs) {
      const v = x.data(), k = v.tipo === tipo ? tipo : v.tipo + ':' + v.entidadId;
      if (!puede.has(k)) puede.set(k, await fichas.ver(s, v.tipo, v.entidadId).then(() => true, e => { if (e instanceof HttpsError) return false; throw e; }));
      if (puede.get(k)) r.push({ id: v.id, tipo: v.tipo, entidadId: v.entidadId, label: v.label, direccion: v.direccion, de: v.de, deNombre: v.deNombre, para: v.para, asunto: v.asunto, fecha: v.fecha, extracto: v.extracto, cuerpo: v.cuerpo, adjuntos: v.adjuntos });
    }
    return { correos: r.sort((a, b) => b.fecha.localeCompare(a.fecha)) };
  }

  async function preparar(s, d) {
    const items = Array.isArray(d.items) ? d.items : []; if (!items.length || items.length > 100) no('invalid-argument', 'Lote de correos inválido.');
    const w = db.batch(), r = items.map((x, i) => {
      const ref = buzon(s).collection('drafts').doc(), v = x.vinculo || {};
      const b = { id: ref.id, para: C.linea(x.para, 600), asunto: C.linea(x.asunto, C.LIM.asunto) || '(sin asunto)', cuerpo: C.limpio(x.cuerpo), clienteId: C.texto(x.clienteId, 180), vinculo: v.id ? { tipo: C.texto(v.tipo, 20), id: C.texto(v.id, 180), label: C.linea(v.label, 200) } : null, adjuntos: [].concat(x.adjuntos || []).slice(0, 30).map(a => C.linea(a, 180)), fecha: new Date(ahora() + i).toISOString() };
      w.set(ref, b); return b;
    });
    w.set(buzon(s), { tenantId: s.t, uid: s.uid }, { merge: true }); await w.commit(); return { preparados: r };
  }
  async function descartar(s, d) { const id = C.texto(d.id, 60); if (!/^[A-Za-z0-9]{10,40}$/.test(id)) no('invalid-argument', 'Correo inválido.'); await buzon(s).collection('drafts').doc(id).delete(); return {}; }

  const ACCIONES = { estado, conectar, desconectar, sincronizar, leer, marcar, adjunto, vincular, deFicha, preparar, descartar };
  return async request => {
    const d = (request && request.data) || {}, t = C.texto(d.tenantId, 120);
    if (!/^[A-Za-z0-9_-]{2,80}$/.test(t)) no('invalid-argument', 'Empresa inválida.');
    const s = await sesion(request, t), f = Object.prototype.hasOwnProperty.call(ACCIONES, d.accion) && ACCIONES[d.accion]; if (!f) no('invalid-argument', 'Acción inválida.');
    try { return Object.assign({ ok: true, tenantId: t }, await f(s, d)); } catch (e) { if (e instanceof C.Rechazo) no('failed-precondition', e.message, { code: e.code }); throw e; }
  };
}

// Usa las mismas reglas de alcance que ya deciden quién ve cada ficha.
function crearFichas() {
  const { __productOperationalDomain: P } = require('./product-operational-domain'), { __opsLeadsProductDomain: O } = require('./product-ops-leads-domain');
  const rotulo = { cliente: r => r.nombre, poliza: r => 'Póliza ' + (r.numero || ''), reclamo: r => 'Siniestro ' + (r.numero || ''), aseguradora: r => r.nombre, negocio: r => r.titulo || r.nombre || r.ramo || 'Negocio', gestion: r => r.titulo || r.tipo || 'Gestión' };
  return {
    async ver(s, tipo, id) {
      const col = C.TIPOS[tipo], req = { auth: s.request.auth, data: { tenantId: s.t, activeRole: s.request.data.activeRole } }; let fila;
      if (tipo === 'negocio' || tipo === 'gestion') {
        const a = await O.authorize(req, tipo === 'negocio' ? 'update_business' : 'update_management'), x = await O.dataRef(s.t, col, id).get();
        if (!x.exists) no('not-found', 'Esa ficha ya no existe.'); fila = x.data() || {};
        const dominio = tipo === 'gestion' || /operativo|admin|direccion/.test(s.rol) ? 'ops' : 'leads';
        if (!O.advisorAllowed(a.member, fila.asesorId, dominio)) no('permission-denied', 'Esa ficha está fuera de tu alcance.');
      } else {
        const actor = await P.authorizeRead(req, s.t, col), x = await P.canonicalRef(s.t, col, id).get();
        if (!x.exists) no('not-found', 'Esa ficha ya no existe.'); fila = Object.assign({}, x.data() || {}, { id });
        if (!P.withinScope(actor, col, P.COLLECTION_MODULE[col], fila)) no('permission-denied', 'Esa ficha está fuera de tu alcance.');
      }
      return { label: C.linea(rotulo[tipo](fila), 200) || 'Ficha', clienteId: tipo === 'cliente' ? id : C.texto(fila.clienteId, 180) };
    }
  };
}
function crearBoveda(project) {
  const { SecretManagerServiceClient } = require('@google-cloud/secret-manager'), sm = new SecretManagerServiceClient();
  const padre = n => 'projects/' + project + '/secrets/' + n, falla = (e, m) => { console.error('mail vault', Number(e && e.code)); no('unavailable', m); };
  return {
    async leer(n) { try { const [v] = await sm.accessSecretVersion({ name: padre(n) + '/versions/latest' }); return Buffer.from(v.payload.data).toString('utf8'); } catch (e) { if (Number(e.code) === 5) return null; falla(e, 'No fue posible consultar tu conexión de correo.'); } },
    async guardar(n, v) {
      try {
        try { await sm.createSecret({ parent: 'projects/' + project, secretId: n, secret: { replication: { automatic: {} } } }); } catch (e) { if (Number(e.code) !== 6) throw e; }
        const [nueva] = await sm.addSecretVersion({ parent: padre(n), payload: { data: Buffer.from(v, 'utf8') } });
        const [todas] = await sm.listSecretVersions({ parent: padre(n), filter: 'state=ENABLED' });
        for (const x of todas) if (x.name !== nueva.name) await sm.destroySecretVersion({ name: x.name });
      } catch (e) { falla(e, 'No fue posible guardar tu conexión de correo de forma segura.'); }
    },
    async borrar(n) { try { await sm.deleteSecret({ name: padre(n) }); } catch (e) { if (Number(e.code) !== 5) falla(e, 'No fue posible borrar la clave guardada. Tu correo sigue conectado.'); } }
  };
}

let servicio;
function activo() {
  if (!servicio) {
    if (!getApps().length) initializeApp();
    servicio = crearServicio({ db: getFirestore(), abrirBuzon: require('./mail-imap').abrir, fichas: crearFichas(), boveda: crearBoveda(process.env.GCLOUD_PROJECT || process.env.GOOGLE_CLOUD_PROJECT || 'ays-orbit-360-lab') });
  }
  return servicio;
}
exports.orbit360MailCommand = onCall({ region: process.env.ORBIT360_FUNCTIONS_REGION || 'us-central1', cors: true, timeoutSeconds: 120, memory: '512MiB', maxInstances: 5, serviceAccount: process.env.ORBIT360_SECRETS_SERVICE_ACCOUNT || 'orbit360-secrets-lab@ays-orbit-360-lab.iam.gserviceaccount.com' }, r => activo()(r));
Object.defineProperty(exports, '__crearServicio', { value: crearServicio, enumerable: false });
Object.defineProperty(exports, '__crearFichas', { value: crearFichas, enumerable: false });
