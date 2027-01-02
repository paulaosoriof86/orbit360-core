'use strict';
// Gravicentra Insurance · Oficina de agentes en el servidor.
// La pantalla propone qué casos mirar; aquí se vuelven a leer, se comprueba el
// permiso sobre cada registro y se prepara el borrador. Nada envía mensajes ni
// cambia clientes, pólizas, cobros, reclamos u oportunidades.
// Nace apagada: Dirección la enciende en tenants/{id}/config/agentOffice. La
// redacción con IA se configura en ese mismo documento (ai), fuera de esta función.
const { HttpsError } = require('firebase-functions/v2/https');
const C = require('./agent-office-catalog');
const { createAgentEngine, digest } = require('./agent-engine');
const { createWriter } = require('./agent-writer');
const { text, norm } = C;

const DIRECCION = ['direccion', 'superadmin', 'super_admin', 'admintenant', 'admin_tenant', 'admin'];
const MAX_CASOS = 60, MAX_FILAS = 2000, MEMORIA_DIAS = 90, TOPE_USD = 30;
const idValido = v => { const s = text(v, 200); return s && !/[\/]/.test(s) && !/^\.{1,2}$/.test(s) && !/^__.*__$/.test(s) ? s : ''; };
const MENSAJES = {
  AGENTS_OFF: ['failed-precondition', 'La Oficina está apagada.'], AGENT_ROLE_DENIED: ['permission-denied', 'Tu rol no puede hacer esto.'],
  AGENT_DRAFT_NOT_FOUND: ['not-found', 'Ese borrador ya no está disponible.'], AGENT_DRAFT_CHANGED: ['aborted', 'Otra persona cambió este borrador. Vuelve a abrirlo.'],
  AGENT_DRAFT_EXPIRED: ['failed-precondition', 'Este borrador venció.'], AGENT_TEXT_INVALID: ['invalid-argument', 'El mensaje está vacío o es demasiado largo.'],
  AGENT_DECISION_INVALID: ['invalid-argument', 'Decisión inválida.'], AGENT_UNKNOWN: ['invalid-argument', 'Ese agente no está disponible.'],
  AGENT_AI_OFF: ['failed-precondition', 'La redacción con IA está apagada.'], AGENT_AI_BUDGET_SPENT: ['resource-exhausted', 'Se alcanzó el límite de gasto del mes.'],
  AGENT_AI_UNAVAILABLE: ['unavailable', 'La IA no respondió. El borrador no cambió.'], AGENT_AI_CHANGED_FACTS: ['failed-precondition', 'La IA cambió algún dato y se descartó su propuesta.']
};
function aHttps(e) { if (e instanceof HttpsError) return e; const m = e && MENSAJES[e.code]; return m ? new HttpsError(m[0], m[1], { code: e.code }) : e; }

function crearServicio({ db, permiso, alcanza, leerSecreto, pedir, ahora = () => new Date() }) {
  const raiz = t => db.collection('tenants').doc(t), cfgRef = t => raiz(t).collection('config').doc('agentOffice');
  const item = (t, c, id) => raiz(t).collection('data').doc(c).collection('items').doc(id);

  async function sesion(request, t) {
    const agentes = new Map(); let negado = null;
    await Promise.all(Object.keys(C.ACTIVOS).map(async id => {
      const a = C.ACTIVOS[id];
      try { agentes.set(id, await permiso(request, t, a.coleccion, a.modulo)); } catch (e) { if (!(e instanceof HttpsError) || !['permission-denied', 'unauthenticated'].includes(e.code)) throw e; negado = e; }
    }));
    if (!agentes.size) throw negado;
    const actor = [...agentes.values()][0];
    return { uid: actor.uid, rol: norm(actor.activeRole), dirige: DIRECCION.map(norm).includes(norm(actor.activeRole)), agentes };
  }
  // Ver un borrador exige hoy el mismo permiso que ver el registro del que salió.
  const visible = (s, r) => { const actor = s.agentes.get(r.agent), a = C.ACTIVOS[r.agent]; return !!actor && !!a && alcanza(actor, a.coleccion, a.modulo, { id: r.key, pais: r.area, asesorId: (r.meta && r.meta.asesorId) || '' }); };

  function almacen(s) {
    return { transaction: ({ t }, fn) => db.runTransaction(async tx => {
      const col = raiz(t).collection('agentDrafts'), desde = new Date(ahora().getTime() - MEMORIA_DIAS * 864e5).toISOString();
      const snap = await tx.get(col.where('updatedAt', '>=', desde).limit(MAX_FILAS + 1));
      if (snap.docs.length > MAX_FILAS) throw new HttpsError('resource-exhausted', 'Hay demasiados borradores para mostrarlos juntos.');
      return fn({
        rows: snap.docs.map(d => Object.assign({}, d.data(), { id: d.id })).filter(r => visible(s, r)),
        put: (id, row) => tx.set(col.doc(id), Object.assign({ schemaVersion: 'gravicentra-agent-draft-v1', tenantId: t }, row)),
        log: (id, ev) => tx.create(raiz(t).collection('agentEvents').doc(id + '-' + ev.version), Object.assign({ schemaVersion: 'gravicentra-agent-event-v1', tenantId: t, draftId: id, rol: s.rol }, ev))
      });
    }) };
  }
  const libro = t => {
    const ref = m => raiz(t).collection('agentBudgets').doc(m), usado = d => Number((d.exists && d.data().usedMicros) || 0);
    return {
      reserve: (m, micros, limite) => db.runTransaction(async tx => { const u = usado(await tx.get(ref(m))); if (u + micros > limite) return false; tx.set(ref(m), { tenantId: t, usedMicros: u + micros }, { merge: true }); return true; }),
      settle: (m, dif) => db.runTransaction(async tx => { const u = usado(await tx.get(ref(m))); tx.set(ref(m), { usedMicros: Math.max(0, u + dif) }, { merge: true }); }),
      usado: async m => usado(await ref(m).get())
    };
  };
  const limiteDe = ia => Math.min(Number(ia.limitUsd) || 0, TOPE_USD);
  const iaLista = ia => ia.enabled === true && /^projects\/[^/]+\/secrets\/[^/]+\/versions\/[^/]+$/.test(text(ia.secretName, 300)) && !!text(ia.model) && limiteDe(ia) > 0 && Number(ia.inputMicros) > 0 && Number(ia.outputMicros) > 0;
  async function config(t) { const d = await cfgRef(t).get(), c = d.exists ? d.data() || {} : {}; return { encendida: c.enabled === true, ia: c.ai && typeof c.ai === 'object' ? c.ai : {} }; }
  const motor = (s, cfg, writer) => createAgentEngine({
    agents: Object.keys(C.ACTIVOS).map(id => ({ id, roles: { decide: DIRECCION.map(norm) }, prepare: ({ input }) => input })), store: almacen(s), enabled: cfg.encendida, clock: ahora, writer: writer || null
  });
  // El alcance real lo aplica el almacén, registro por registro.
  const quien = s => ({ uid: s.uid, role: s.rol, areas: '*' });

  /* ---- comprobar un caso con lo que hay guardado ---- */
  async function comprobar(t, s, agentId, casos) {
    const a = C.ACTIVOS[agentId], actor = s.agentes.get(agentId), leidos = new Map();
    const leer = (c, id) => { id = idValido(id); if (!id) return Promise.resolve(null); const k = c + '/' + id; if (!leidos.has(k)) leidos.set(k, item(t, c, id).get().then(d => { const r = d.exists ? Object.assign({}, d.data(), { id: d.id }) : null; return r && (!text(r.tenantId) || text(r.tenantId) === t) ? r : null; })); return leidos.get(k); };
    const propuestas = [], omitidos = {};
    await Promise.all(casos.map(async ids => {
      try {
        let registros = (await Promise.all(ids.map(id => leer(a.coleccion, id)))).filter(Boolean);
        const esPoliza = a.coleccion === 'polizas';
        let polizas = await Promise.all(registros.map(r => esPoliza ? r : leer('polizas', r.polizaId)));
        const clienteId = text((registros[0] && registros[0].clienteId) || (polizas[0] && polizas[0].clienteId), 180), cliente = await leer('clientes', clienteId);
        const paisDeFila = i => C.paisDe(registros[i]) || C.paisDe(polizas[i]);
        const pais = registros.length ? paisDeFila(0) : '', asesorId = text((registros[0] && registros[0].asesorId) || (polizas[0] && polizas[0].asesorId) || (cliente && cliente.asesorId), 180);
        // Sin país, sin permiso, de otro cliente o con países que se contradicen: la fila no entra.
        const sirve = registros.map((r, i) => {
          const p = polizas[i], dueno = text(r.asesorId || (p && p.asesorId) || (cliente && cliente.asesorId), 180), suCliente = text(r.clienteId || (p && p.clienteId), 180);
          return !!pais && paisDeFila(i) === pais && (!p || !C.paisDe(p) || C.paisDe(p) === pais) && suCliente === clienteId && dueno === asesorId && (!p || !text(p.clienteId) || text(p.clienteId, 180) === clienteId) && alcanza(actor, a.coleccion, a.modulo, Object.assign({}, r, { pais, asesorId: dueno }));
        });
        registros = registros.filter((_, i) => sirve[i]); polizas = polizas.filter((_, i) => sirve[i]);
        if (!registros.length) throw new C.NoCorresponde('No tienes acceso a ese registro o ya no existe.');
        const [recibos, aseguradoras, sucesoras] = await Promise.all([
          Promise.all(registros.map(r => a.varios ? leer('recibosEsperados', r.reciboId || r.receiptId) : null)),
          Promise.all(registros.map((r, i) => leer('aseguradoras', r.aseguradoraId || (polizas[i] && polizas[i].aseguradoraId)))),
          agentId === 'renata' ? raiz(t).collection('data').doc('polizas').collection('items').where('renuevaDe', '==', registros[0].id).limit(1).get().then(q => q.docs.map(d => d.id)) : []
        ]);
        const hoy = C.hoyEn(pais, ahora().toISOString());
        const b = a.preparar({ registros, polizas, poliza: polizas[0], recibos, aseguradoras, aseguradora: aseguradoras[0], cliente, sucesoras, hoy, pais });
        const prospecto = a.coleccion === 'negocios';
        propuestas.push({
          key: b.clave, area: pais, title: b.titulo, reason: b.motivo, text: b.texto, basis: b.hechos, expiresAt: b.caduca,
          audience: { type: prospecto ? 'prospecto' : 'cliente', id: prospecto ? registros[0].id : clienteId, nombre: C.nombreDe(prospecto ? registros[0] : cliente) },
          meta: { asesorId, prioridad: b.prioridad, revisar: b.revisar, ids: registros.map(r => r.id) }
        });
      } catch (e) { if (!(e instanceof C.NoCorresponde)) throw e; omitidos[e.message] = (omitidos[e.message] || 0) + 1; }
    }));
    propuestas.sort((x, y) => x.meta.prioridad - y.meta.prioridad || x.key.localeCompare(y.key));
    return { propuestas, omitidos };
  }
  // Los casos nuevos se suman a los borradores abiertos, que se comprueban otra
  // vez: así se retira solo lo que dejó de corresponder, no lo que falte en la lista.
  async function preparar(t, s, cfg, agentId, entrada) {
    const a = C.ACTIVOS[agentId]; if (!a || !s.agentes.has(agentId)) throw new HttpsError('permission-denied', 'Tu rol no puede usar este agente.');
    if (!cfg.encendida) throw new HttpsError('failed-precondition', 'La Oficina está apagada.');
    const e = motor(s, cfg), abiertos = (await e.list({ scope: { t }, actor: quien(s) })).filter(r => r.agent === agentId && r.state === 'draft');
    const grupos = new Map(), poner = (k, ids) => { const l = grupos.get(k) || new Set(); ids.forEach(i => { if (l.size < (a.varios || 1)) l.add(i); }); grupos.set(k, l); };
    abiertos.forEach(r => poner(a.varios ? r.audience.id : r.key, (r.meta && r.meta.ids) || []));
    const casos = Array.isArray(entrada) ? entrada : []; if (casos.length > MAX_CASOS) throw new HttpsError('invalid-argument', 'Prepara hasta ' + MAX_CASOS + ' casos por vez.');
    for (const c of casos) {
      const ids = [...new Set([].concat((c && c.ids) || []).map(idValido).filter(Boolean))], k = a.varios ? idValido(c && c.cliente) : ids[0];
      if (!k || !ids.length || ids.length > 200) throw new HttpsError('invalid-argument', 'Caso inválido.');
      poner(k, ids);
    }
    const { propuestas, omitidos } = await comprobar(t, s, agentId, [...grupos.values()].map(x => [...x]));
    const unicas = [...new Map(propuestas.map(p => [p.key, p])).values()];
    return Object.assign(await e.prepare({ scope: { t }, actor: quien(s), agentId, input: unicas }), { omitidos });
  }

  const salida = r => ({ id: r.id, agente: r.agent, pais: r.area, titulo: r.title, motivo: r.reason, texto: r.text, para: r.audience, revisar: (r.meta && r.meta.revisar) || [], prioridad: (r.meta && r.meta.prioridad) || 3, registros: (r.meta && r.meta.ids) || [], estado: r.state, version: r.version, creado: r.createdAt, actualizado: r.updatedAt, vence: r.expiresAt || '', editado: r.edited === true, nota: r.note || '' });
  async function ver(t, s, cfg) {
    const m = ahora().toISOString().slice(0, 7), lista = iaLista(cfg.ia);
    const [borradores, gastado] = await Promise.all([cfg.encendida ? motor(s, cfg).list({ scope: { t }, actor: quien(s) }) : [], lista && s.dirige ? libro(t).usado(m) : 0]);
    return {
      encendida: cfg.encendida, puede: { decidir: s.dirige, encender: s.dirige }, areas: C.AREAS,
      agentes: C.CATALOGO.map(a => Object.assign({}, a, { disponible: s.agentes.has(a.id) })), borradores: borradores.map(salida),
      ia: Object.assign({ activa: lista && cfg.encendida }, lista && s.dirige ? { gastadoUsd: gastado / 1e6, limiteUsd: limiteDe(cfg.ia) } : {})
    };
  }
  async function decidir(t, s, cfg, d) {
    const e = motor(s, cfg), actor = quien(s), scope = { t };
    if (d.decision === 'approve') {
      if (!s.dirige) throw new HttpsError('permission-denied', 'Solo Dirección puede aprobar.');
      if (/monto por confirmar/i.test(String(d.texto == null ? '' : d.texto))) throw new HttpsError('failed-precondition', 'Completa el monto por confirmar antes de aprobar.');
      const r = (await e.list({ scope, actor })).find(x => x.id === text(d.id, 64));
      if (r && d.texto === undefined && /monto por confirmar/i.test(r.text)) throw new HttpsError('failed-precondition', 'Completa el monto por confirmar antes de aprobar.');
      // Aprobar usa los datos de ahora, no los del día en que se preparó.
      if (r && r.state === 'draft') {
        const { propuestas } = await comprobar(t, s, r.agent, [(r.meta && r.meta.ids) || []]);
        if (!propuestas.length || digest(propuestas[0].basis) !== r.basis) { await preparar(t, s, cfg, r.agent, []); throw new HttpsError('failed-precondition', 'Los datos de este caso cambiaron y el borrador ya no servía. Revisa la bandeja otra vez.', { code: 'CASO_CAMBIO' }); }
      }
    }
    return { borrador: salida(await e.decide({ scope, actor, id: text(d.id, 64), decision: d.decision, text: d.texto === undefined ? undefined : String(d.texto), note: d.nota, version: Number(d.version) })) };
  }
  async function redactar(t, s, cfg, d) {
    if (!s.dirige) throw new HttpsError('permission-denied', 'Solo Dirección puede usar la IA, porque tiene costo.');
    if (!iaLista(cfg.ia)) throw new HttpsError('failed-precondition', 'La redacción con IA está apagada.');
    const writer = createWriter({ apiKey: await leerSecreto(text(cfg.ia.secretName, 300)), model: text(cfg.ia.model), limitUsd: limiteDe(cfg.ia), inputMicros: Number(cfg.ia.inputMicros), outputMicros: Number(cfg.ia.outputMicros), ledger: libro(t), fetchImpl: pedir, clock: ahora });
    return { texto: (await motor(s, cfg, writer).rewrite({ scope: { t }, actor: quien(s), id: text(d.id, 64) })).text };
  }
  async function encender(t, s, d) {
    if (!s.dirige) throw new HttpsError('permission-denied', 'Solo Dirección puede encender o apagar la Oficina.');
    if (typeof d.encendida !== 'boolean') throw new HttpsError('invalid-argument', 'Indica si la Oficina queda encendida.');
    const en = ahora().toISOString(), lote = db.batch();
    lote.set(cfgRef(t), { enabled: d.encendida, updatedBy: s.uid, updatedAt: en }, { merge: true });
    lote.create(raiz(t).collection('agentEvents').doc(), { schemaVersion: 'gravicentra-agent-event-v1', tenantId: t, action: d.encendida ? 'office_on' : 'office_off', by: s.uid, rol: s.rol, at: en });
    await lote.commit(); return ver(t, s, await config(t));
  }

  return async function ejecutar(request) {
    const d = request.data || {}, t = text(d.tenantId, 120);
    if (!request.auth || !request.auth.uid) throw new HttpsError('unauthenticated', 'Inicia sesión.');
    if (!/^[A-Za-z0-9_-]{2,80}$/.test(t)) throw new HttpsError('invalid-argument', 'Empresa inválida.');
    try {
      const [s, cfg] = await Promise.all([sesion(request, t), config(t)]); let r;
      if (d.accion === 'ver') r = await ver(t, s, cfg);
      else if (d.accion === 'preparar') r = { resultado: await preparar(t, s, cfg, text(d.agente, 40), d.casos) };
      else if (d.accion === 'decidir') r = await decidir(t, s, cfg, d);
      else if (d.accion === 'enviado') r = { borrador: salida(await motor(s, cfg).use({ scope: { t }, actor: quien(s), id: text(d.id, 64), version: Number(d.version) })) };
      else if (d.accion === 'redactar') r = await redactar(t, s, cfg, d);
      else if (d.accion === 'encender') r = await encender(t, s, d);
      else throw new HttpsError('invalid-argument', 'Acción inválida.');
      return Object.assign({ ok: true, tenantId: t }, r);
    } catch (e) { throw aHttps(e); }
  };
}

let servicio;
function activo() {
  if (!servicio) {
    const { getApps, initializeApp } = require('firebase-admin/app'), { getFirestore } = require('firebase-admin/firestore');
    if (!getApps().length) initializeApp();
    const { authorizeRead, withinScope } = require('./product-operational-domain').__productOperationalDomain;
    servicio = crearServicio({
      db: getFirestore(), permiso: authorizeRead, alcanza: withinScope,
      leerSecreto: async name => { const { SecretManagerServiceClient } = require('@google-cloud/secret-manager'); const [v] = await new SecretManagerServiceClient().accessSecretVersion({ name }); return v.payload.data.toString('utf8').trim(); },
      pedir: (url, o) => fetch(url, o)
    });
  }
  return servicio;
}
// Entra por orbit360ProductOperationalCommand ({ agentOffice }); no se despliega como función aparte.
exports.ejecutar = request => activo()(request);
Object.defineProperty(exports, '__crearServicio', { value: crearServicio, enumerable: false });
