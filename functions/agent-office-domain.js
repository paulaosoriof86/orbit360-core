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
const GRADO = Object.fromEntries(Object.entries(C.GRADOS).map(([k, l]) => [k, l.includes('direccion') ? [...DIRECCION, ...l, ...(k === 'finanzas' ? ['finance'] : [])].map(C.norm) : l]));
const MAX_CASOS = 60, MAX_FILAS = 2000, MEMORIA_DIAS = 90, TOPE_USD = 30, MAX_FOTO = 150000;
const borrarCampo = () => require('firebase-admin/firestore').FieldValue.delete();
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

  const paisesDe = m => [...new Set([].concat((m && m.countries) || [], (m && m.paises) || []).map(x => text(x, 8).toUpperCase()))].filter(x => x === 'GT' || x === 'CO');
  // Las piezas y las cuentas no tienen asesor: su alcance es el país y el rol que exige el agente.
  const alcance = (actor, a, r) => a.soloPais ? paisesDe(actor.member).includes(C.paisDe(r)) : alcanza(actor, a.coleccion, a.modulo, r);

  async function sesion(request, t) {
    const agentes = new Map(), pedidos = new Map(); let negado = null;
    await Promise.all(Object.keys(C.ACTIVOS).map(async id => {
      const a = C.ACTIVOS[id], k = a.modulo + '/' + a.coleccion; if (!pedidos.has(k)) pedidos.set(k, permiso(request, t, a.coleccion, a.modulo));
      try { const actor = await pedidos.get(k); if (!a.grado || GRADO[a.grado].includes(norm(actor.activeRole))) agentes.set(id, actor); } catch (e) { if (!(e instanceof HttpsError) || !['permission-denied', 'unauthenticated'].includes(e.code)) throw e; negado = e; }
    }));
    if (!agentes.size) throw negado || new HttpsError('permission-denied', 'Tu rol no tiene acceso a la Oficina.');
    const actor = [...agentes.values()][0];
    return { uid: actor.uid, rol: norm(actor.activeRole), dirige: DIRECCION.map(norm).includes(norm(actor.activeRole)), agentes };
  }
  // Ver un borrador exige hoy el mismo permiso que ver el registro del que salió.
  const visible = (s, r) => { const actor = s.agentes.get(r.agent), a = C.ACTIVOS[r.agent]; return !!actor && !!a && alcance(actor, a, { id: r.key, pais: r.area, asesorId: (r.meta && r.meta.asesorId) || '' }); };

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
  async function config(t) { const d = await cfgRef(t).get(), c = d.exists ? d.data() || {} : {}; return { encendida: c.enabled === true, retratos: c.portraits && typeof c.portraits === 'object' ? c.portraits : {}, ia: c.ai && typeof c.ai === 'object' ? c.ai : {} }; }
  const motor = (s, cfg, writer) => createAgentEngine({
    agents: Object.keys(C.ACTIVOS).map(id => ({ id, roles: { decide: DIRECCION.map(norm) }, prepare: ({ input }) => input })), store: almacen(s), enabled: cfg.encendida, clock: ahora, writer: writer || null
  });
  // El alcance real lo aplica el almacén, registro por registro.
  const quien = s => ({ uid: s.uid, role: s.rol, areas: '*' });

  /* ---- comprobar un caso con lo que hay guardado ---- */
  // Lo que algunos agentes necesitan además del registro, su póliza, su cliente y su aseguradora.
  const consulta = (t, c, f, op, v, n) => raiz(t).collection('data').doc(c).collection('items').where(f, op, v).limit(n).get().then(q => q.docs.map(d => Object.assign({}, d.data(), { id: d.id })).filter(r => !text(r.tenantId) || text(r.tenantId) === t));
  const sucesoras = (t, { registros }) => consulta(t, 'polizas', 'renuevaDe', '==', registros[0].id, 1).then(l => ({ sucesoras: l.map(x => x.id) }));
  const EXTRA = {
    renata: sucesoras, vigilia: sucesoras,
    livia: async (t, { registros, leer }) => ({ asesor: await leer('asesores', registros[0].asesorId) }),
    seguria: async (t, { registros, leer }) => ({ asesor: await leer('asesores', registros[0].advisorId || registros[0].asesorId) }),
    lumina: async () => ({ faltantes: require('./marketing-calendar-contract').faltantes }),
    alianzia: async (t, { registros, pais }) => ({ polizasCliente: (await consulta(t, 'polizas', 'clienteId', '==', registros[0].id, 200)).filter(p => C.paisDe(p) === pais) }),
    custodia: async (t, { registros, pais }) => ({ ultimoCorte: registros[0].aseguradoraId ? (await consulta(t, 'carteraPrimas', 'aseguradoraId', '==', registros[0].aseguradoraId, 1500)).filter(r => (C.paisDe(r) || pais) === pais).map(r => C.fecha(r.fechaCorte)).filter(Boolean).sort().pop() : '' }),
    // Solo cuenta un registro que esta misma persona puede ver.
    calia: async (t, { registros, s }) => {
      const n = registros[0], igual = {};
      if (text(n.clienteId)) return { coincidencias: igual };
      const ve = (c, m, r) => { const actor = s.agentes.get('calia'); return alcanza(actor, c, m, r); };
      await Promise.all(['telefono', 'email'].filter(k => text(n[k])).map(async k => {
        const [cs, ns] = await Promise.all([consulta(t, 'clientes', k, '==', n[k], 5), consulta(t, 'negocios', k, '==', n[k], 10)]);
        if (cs.some(c => c.fusionado !== true && !C.esPrueba(c) && ve('clientes', 'cliente360', c))) igual.cliente = true;
        if (ns.some(x => x.id !== n.id && x.archivado !== true && !['emitido', 'perdido', 'ganado'].includes(norm(x.etapa)) && ve('negocios', 'leads', x))) igual.otra = true;
      }));
      return { coincidencias: igual };
    }
  };
  // Los agentes que no dependen de lo que la pantalla tenga cargado buscan aquí sus casos.
  const dia = (pais, n) => new Date(Date.parse(C.hoyEn(pais, ahora().toISOString())) + n * 864e5).toISOString().slice(0, 10);
  const BUSCA = {
    lumina: async t => (await raiz(t).collection('marketingPieces').where('fecha', '>=', dia('GT', 0)).where('fecha', '<=', dia('GT', 7)).limit(200).get()).docs.filter(d => ['borrador', 'por_aprobar', 'rechazada'].includes(d.data().estado)).map(d => [d.id]),
    seguria: async t => (await raiz(t).collection('members').limit(300).get()).docs.map(d => [d.id]),
    metria: async (t, s) => {
      const hoy = dia('GT', 0), ini = new Date(Date.UTC(Number(hoy.slice(0, 4)), Number(hoy.slice(5, 7)) - 2, 1)).toISOString().slice(0, 10);
      const l = (await raiz(t).collection('data').doc('negocios').collection('items').where('creado', '>=', ini).where('creado', '<', hoy.slice(0, 7) + '-01').limit(2000).get()).docs.map(d => [d.id, d.data()]);
      return paisesDe(s.agentes.get('metria').member).map(p => l.filter(([, n]) => C.paisDe(n) === p).map(([id]) => id)).filter(x => x.length);
    }
  };

  async function comprobar(t, s, agentId, casos) {
    const a = C.ACTIVOS[agentId], actor = s.agentes.get(agentId), leidos = new Map(), grupo = a.grupo || '', misPaises = paisesDe(actor.member);
    const ref = (c, id) => a.fuente === 'raiz' && c === a.coleccion ? raiz(t).collection(c).doc(id) : item(t, c, id);
    const leer = (c, id) => { id = idValido(id); if (!id) return Promise.resolve(null); const k = c + '/' + id; if (!leidos.has(k)) leidos.set(k, ref(c, id).get().then(d => { const r = d.exists ? Object.assign({}, d.data(), { id: d.id }) : null; return r && (!text(r.tenantId) || text(r.tenantId) === t) ? r : null; })); return leidos.get(k); };
    const propuestas = [], omitidos = {};
    await Promise.all(casos.map(async ids => {
      try {
        let registros = (await Promise.all(ids.map(id => leer(a.coleccion, id)))).filter(Boolean);
        const esPoliza = a.coleccion === 'polizas', esCliente = a.coleccion === 'clientes', esAseg = a.coleccion === 'aseguradoras';
        let polizas = await Promise.all(registros.map(r => esPoliza ? r : leer('polizas', r.polizaId || r.sourcePolicyId)));
        const clienteDe = i => esCliente ? registros[i].id : text(registros[i].clienteId || (polizas[i] && polizas[i].clienteId), 180);
        let clientes = await Promise.all(registros.map((r, i) => esCliente ? r : leer('clientes', clienteDe(i))));
        // Una cuenta puede tener varios países; basta con uno que esta persona administre.
        const paisDeFila = i => a.coleccion === 'members' ? paisesDe(registros[i]).find(p => misPaises.includes(p)) || (paisesDe(registros[i]).length ? '' : misPaises[0]) : C.paisDe(registros[i]) || C.paisDe(polizas[i]) || C.paisDe(clientes[i]);
        const duenoDe = i => text(registros[i].asesorId || (polizas[i] && polizas[i].asesorId) || (clientes[i] && clientes[i].asesorId), 180);
        const claveDe = i => !grupo ? registros[i].id : grupo === 'pais' ? paisDeFila(i) : grupo === 'clienteId' ? clienteDe(i) : text(registros[i][grupo] || (polizas[i] && polizas[i][grupo]), 180);
        const pais = registros.length ? paisDeFila(0) : '', asesorId = registros.length ? duenoDe(0) : '', clienteId = registros.length ? clienteDe(0) : '';
        // Sin país, sin permiso, de otro grupo o con países que se contradicen: la fila no entra.
        const sirve = registros.map((r, i) => {
          const p = polizas[i];
          return !!pais && paisDeFila(i) === pais && (!p || !C.paisDe(p) || C.paisDe(p) === pais) && claveDe(i) === claveDe(0) && !!claveDe(0) && (grupo !== 'clienteId' || duenoDe(i) === asesorId) && (!p || !text(p.clienteId) || !clienteDe(i) || text(p.clienteId, 180) === clienteDe(i)) && alcance(actor, a, Object.assign({}, r, { pais, asesorId: duenoDe(i) }));
        });
        [registros, polizas, clientes] = [registros, polizas, clientes].map(l => l.filter((_, i) => sirve[i]));
        if (!registros.length) throw new C.NoCorresponde('No tienes acceso a ese registro o ya no existe.');
        const base = { registros, polizas, poliza: polizas[0], cliente: clientes[0], pais, leer, s };
        const [recibos, aseguradoras, extra] = await Promise.all([
          Promise.all(registros.map(r => agentId === 'carmina' ? leer('recibosEsperados', r.reciboId || r.receiptId) : null)),
          Promise.all(registros.map((r, i) => esAseg ? r : leer('aseguradoras', r.aseguradoraId || (polizas[i] && polizas[i].aseguradoraId)))),
          EXTRA[agentId] ? EXTRA[agentId](t, base) : {}
        ]);
        const b = a.preparar(Object.assign(base, { recibos, aseguradoras, aseguradora: aseguradoras[0], hoy: C.hoyEn(pais, ahora().toISOString()) }, extra));
        const prospecto = a.coleccion === 'negocios', mismo = registros.every((_, i) => text(registros[i].asesorId || (polizas[i] && polizas[i].asesorId) || (clientes[i] && clientes[i].asesorId), 180) === asesorId);
        propuestas.push({
          key: b.clave, area: pais, title: b.titulo, reason: b.motivo, text: b.texto, basis: b.hechos, expiresAt: b.caduca,
          audience: a.interno ? { type: 'equipo', id: b.sujeto.id, nombre: b.sujeto.nombre } : { type: prospecto ? 'prospecto' : 'cliente', id: prospecto ? registros[0].id : clienteId, nombre: C.nombreDe(prospecto ? registros[0] : clientes[0]) },
          meta: { asesorId: mismo ? asesorId : '', prioridad: b.prioridad, revisar: b.revisar, ids: registros.map(r => r.id) }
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
    // Los abiertos conservan su lugar; los nuevos se agregan al mismo grupo o abren otro.
    const nombreGrupo = a.grupo === 'pais' ? r => r.area : r => a.varios ? r.audience.id : r.key;
    abiertos.forEach(r => poner(nombreGrupo(r), (r.meta && r.meta.ids) || []));
    const casos = a.servidor ? (await BUSCA[agentId](t, s)).map((ids, i) => ({ ids, cliente: a.varios ? 'grupo' + i : '' })) : Array.isArray(entrada) ? entrada : []; if (!a.servidor && casos.length > MAX_CASOS) throw new HttpsError('invalid-argument', 'Prepara hasta ' + MAX_CASOS + ' casos por vez.');
    for (const c of casos) {
      const ids = [...new Set([].concat((c && c.ids) || []).map(idValido).filter(Boolean))], k = a.varios ? idValido(c && c.cliente) : ids[0];
      if (!k || !ids.length || ids.length > 500) throw new HttpsError('invalid-argument', 'Caso inválido.');
      poner(k, ids);
    }
    const { propuestas, omitidos } = await comprobar(t, s, agentId, [...grupos.values()].map(x => [...x]));
    // Cada agente del equipo mantiene una cantidad manejable de tareas abiertas; lo demás espera su turno.
    const todas = [...new Map(propuestas.map(p => [p.key, p])).values()], yaAbierto = new Set(abiertos.map(r => r.key));
    const unicas = a.tope ? todas.sort((x, z) => yaAbierto.has(z.key) - yaAbierto.has(x.key)).slice(0, a.tope) : todas; const esperan = todas.length - unicas.length;
    return Object.assign(await e.prepare({ scope: { t }, actor: quien(s), agentId, input: unicas }), { omitidos, casos: grupos.size, esperan });
  }

  const salida = r => ({ id: r.id, agente: r.agent, pais: r.area, titulo: r.title, motivo: r.reason, texto: r.text, para: r.audience, revisar: (r.meta && r.meta.revisar) || [], prioridad: (r.meta && r.meta.prioridad) || 3, registros: (r.meta && r.meta.ids) || [], estado: r.state, version: r.version, creado: r.createdAt, actualizado: r.updatedAt, vence: r.expiresAt || '', editado: r.edited === true, nota: r.note || '' });
  async function ver(t, s, cfg) {
    const m = ahora().toISOString().slice(0, 7), lista = iaLista(cfg.ia);
    const [borradores, gastado] = await Promise.all([cfg.encendida ? motor(s, cfg).list({ scope: { t }, actor: quien(s) }) : [], lista && s.dirige ? libro(t).usado(m) : 0]);
    return {
      encendida: cfg.encendida, puede: { decidir: s.dirige, encender: s.dirige }, areas: C.AREAS, retratos: cfg.retratos,
      agentes: C.CATALOGO.map(a => Object.assign({}, a, { disponible: a.vivo === true ? true : s.agentes.has(a.id) })), borradores: borradores.map(salida),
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
  // Trazia: el recorrido de un borrador, solo para quien hoy puede verlo.
  async function rastro(t, s, cfg, d) {
    const id = text(d.id, 64), r = (await motor(s, cfg).list({ scope: { t }, actor: quien(s) })).find(x => x.id === id); if (!r) throw new HttpsError('not-found', 'Ese borrador ya no está disponible.');
    const ev = (await raiz(t).collection('agentEvents').where('draftId', '==', id).limit(50).get()).docs.map(x => x.data()), ids = [...new Set(ev.map(e => text(e.by, 128)).filter(Boolean))];
    const gente = new Map(await Promise.all(ids.map(async u => { const m = await raiz(t).collection('members').doc(u).get(), x = m.exists ? m.data() : {}; return [u, C.nombreDe({ nombre: x.nombre || x.displayName || x.name })]; })));
    return { rastro: ev.sort((a, b) => a.version - b.version).map(e => ({ accion: e.action, en: e.at, quien: gente.get(e.by) || '', rol: text(e.rol, 40), nota: text(e.note, 400) })) };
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

  // Retrato de un agente con la foto real de alguien del equipo. Exige que la persona haya aceptado;
  // al quitarla se borra la foto y solo queda el registro de quién la puso y quién la quitó.
  async function retrato(t, s, d) {
    if (!s.dirige) throw new HttpsError('permission-denied', 'Solo Dirección puede cambiar los retratos.');
    const id = text(d.agente, 40); if (!C.CATALOGO.some(a => a.id === id)) throw new HttpsError('invalid-argument', 'Ese agente no existe.');
    const quitar = d.quitar === true, persona = text(d.persona, 120), imagen = typeof d.imagen === 'string' ? d.imagen : '';
    if (!quitar) {
      if (d.acepta !== true || !persona) throw new HttpsError('failed-precondition', 'Escribe el nombre de la persona y confirma que aceptó usar su foto.');
      const b64 = (/^data:image\/jpeg;base64,([A-Za-z0-9+/]+={0,2})$/.exec(imagen.length <= MAX_FOTO * 1.4 ? imagen : '') || [])[1], bytes = Buffer.from(b64 || '', 'base64');
      if (!bytes.length || bytes.length > MAX_FOTO || bytes.readUIntBE(0, 3) !== 0xffd8ff) throw new HttpsError('invalid-argument', 'Esa foto no se puede usar. Prueba con otra imagen.');
    }
    const ref = raiz(t).collection('agentPortraits').doc(id), en = ahora().toISOString(), lote = db.batch();
    if (quitar) lote.delete(ref); else lote.set(ref, { schemaVersion: 'gravicentra-agent-portrait-v1', tenantId: t, image: imagen, person: persona, consent: true, by: s.uid, at: en });
    lote.set(cfgRef(t), { portraits: { [id]: quitar ? borrarCampo() : en } }, { merge: true });
    lote.create(raiz(t).collection('agentEvents').doc(), { schemaVersion: 'gravicentra-agent-event-v1', tenantId: t, action: quitar ? 'portrait_removed' : 'portrait_set', agent: id, by: s.uid, rol: s.rol, at: en });
    await lote.commit(); return { retratos: (await config(t)).retratos };
  }
  const retratos = async t => ({ retratos: Object.fromEntries((await raiz(t).collection('agentPortraits').limit(60).get()).docs.map(x => [x.id, text(x.data().image, MAX_FOTO * 2)])) });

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
      else if (d.accion === 'rastro') r = await rastro(t, s, cfg, d);
      else if (d.accion === 'redactar') r = await redactar(t, s, cfg, d);
      else if (d.accion === 'encender') r = await encender(t, s, d);
      else if (d.accion === 'retratos') r = await retratos(t);
      else if (d.accion === 'retrato') r = await retrato(t, s, d);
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
