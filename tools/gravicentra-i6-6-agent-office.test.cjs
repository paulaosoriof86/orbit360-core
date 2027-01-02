'use strict';
// node --test tools/gravicentra-i6-6-agent-office.test.cjs
// Con FIRESTORE_EMULATOR_HOST también se prueba la función contra Firestore. Datos ficticios; la IA siempre es simulada.
const test = require('node:test'), assert = require('node:assert/strict');
const C = require('../functions/agent-office-catalog');
const HOY = '2027-01-15', AHORA = '2027-01-15T15:00:00.000Z';
const cli = { id: 'c1', nombre: 'PERSONA DE EJEMPLO', pais: 'GT', asesorId: 'a1' }, aseg = { id: 's1', nombre: 'Aseguradora Uno', pais: 'GT' };
const pol = o => Object.assign({ id: 'p1', clienteId: 'c1', asesorId: 'a1', aseguradoraId: 's1', pais: 'GT', numero: 'AU-1', ramo: 'Autos', moneda: 'GTQ', estado: 'Vigente', renovable: true, vigenciaInicio: '2026-02-10', vigenciaFin: '2027-02-10' }, o);
const ctx = o => Object.assign({ cliente: cli, aseguradora: aseg, aseguradoras: [aseg], recibos: [null], sucesoras: [], hoy: HOY, pais: 'GT' }, o);
const corre = (a, r, o) => { const c = ctx(o); return C.ACTIVOS[a].preparar(Object.assign({ registros: [].concat(r), polizas: [c.poliza || r], poliza: c.poliza || r }, c)); };
const no = (a, r, o, m) => assert.throws(() => corre(a, r, o), e => e.code === 'NO_CORRESPONDE' && (!m || m.test(e.message)), a + ' ' + m);

test('catálogo: 36 especialidades y solo cinco trabajan', () => {
  assert.equal(C.CATALOGO.length, 36); assert.equal(new Set(C.CATALOGO.map(a => a.id)).size, 36);
  assert.deepEqual(C.CATALOGO.filter(a => a.estado === 'activo').map(a => a.id).sort(), ['ampara', 'carmina', 'fidela', 'nexia', 'renata']);
  assert.ok(C.CATALOGO.every(a => C.AREAS.some(x => x.id === a.area)));
});
test('renovaciones: solo pólizas vigentes y renovables que vencen en 45 días', () => {
  const b = corre('renata', pol()); assert.match(b.texto, /AU-1 con Aseguradora Uno vence el 10 de febrero de 2027/); assert.match(b.texto, /\{nombre\}/); assert.doesNotMatch(b.texto, /ejemplo/i); assert.match(b.texto, /Su póliza/);
  assert.match(corre('renata', pol({ pais: 'CO' }), { pais: 'CO' }).texto, /Tu póliza/);
  no('renata', pol({ vigenciaFin: '2027-03-02' }), {}, /45 días/); no('renata', pol({ vigenciaFin: '2027-01-14' }), {}, /45 días/); no('renata', pol({ renovable: undefined }), {}, /renovable/);
  no('renata', pol({ estado: 'Cancelada' }), {}, /vigente/); no('renata', pol(), { sucesoras: ['p2'] }, /renovación/); no('renata', pol({ vigenciaFin: '2027-02-30' }), {}, /fecha/); no('renata', pol({ __syntheticQa: true }), {}, /prueba/);
});
test('cartera: agrupa, no inventa montos y saca lo que ya tiene pago', () => {
  const q = o => Object.assign({ id: 'q1', polizaId: 'p1', clienteId: 'c1', pais: 'GT', fechaLimite: '2027-01-05', cuota: 2, saldo: 450, moneda: 'GTQ' }, o), dos = (a, b, rec) => C.ACTIVOS.carmina.preparar(Object.assign(ctx(), { registros: [a, b], polizas: [pol(), pol()], aseguradoras: [aseg, aseg], recibos: rec || [null, null] }));
  const b = dos(q(), q({ id: 'q2', cuota: 3, fechaLimite: '2027-01-18', saldo: null })); assert.match(b.texto, /- Póliza de autos AU-1 con Aseguradora Uno: cuota 2, Q450\.00, fecha límite 5 de enero de 2027/); assert.match(b.texto, /monto por confirmar/); assert.equal(b.revisar.length, 2); assert.match(b.motivo, /^2 cuotas/);
  const c = dos(q(), q({ id: 'q2', cobroId: 'x' })); assert.match(c.motivo, /^1 cuota,/);
  for (const o of [{ cobroId: 'x' }, { estado: 'Pagado' }, { pagoReportado: true }, { estadoOperativo: 'pago_reportado' }]) no('carmina', q(o), { poliza: pol() }, /pago/);
  no('carmina', q({ fechaLimite: '2027-01-25' }), { poliza: pol() }, /todavía/); no('carmina', q(), { poliza: pol({ estado: 'Cancelada' }) }, /cancelada/);
  assert.match(corre('carmina', q({ moneda: 'USD' }), { poliza: pol() }).texto, /monto por confirmar/, 'moneda distinta: no escribe el monto');
});
test('siniestros, oportunidades y bienvenida respetan sus límites', () => {
  const r = { id: 'r1', clienteId: 'c1', numero: 'R-9', estado: 'En trámite', fechaReporte: '2027-01-02', pais: 'GT' };
  assert.match(corre('ampara', r, { poliza: pol() }).texto, /reclamo R-9 con Aseguradora Uno/); no('ampara', Object.assign({}, r, { bitacora: [{ ts: '2027-01-12T10:00:00Z' }] }), { poliza: pol() }, /esta semana/); no('ampara', Object.assign({}, r, { estado: 'Pagado' }), { poliza: pol() }, /cerrado/);
  const n = { id: 'n1', nombre: 'Prospecto Demo', etapa: 'Propuesta', creado: '2027-01-02', producto: 'Hogar', pais: 'GT' };
  assert.match(corre('nexia', n).texto, /propuesta de hogar/); no('nexia', Object.assign({}, n, { proximoToque: '2027-01-20' }), {}, /programado/); no('nexia', Object.assign({}, n, { etapa: 'Ganado' }), {}, /seguimiento/);
  assert.match(corre('fidela', pol({ vigenciaInicio: '2027-01-10' })).texto, /vigente desde el 10 de enero/); no('fidela', pol({ vigenciaInicio: '2027-01-10', renuevaDe: 'p0' }), {}, /renovación/); no('fidela', pol(), {}, /15 días/);
});

test('pantalla: está en el menú, carga sus archivos y no muestra términos internos', () => {
  const fs = require('node:fs'), lee = f => fs.readFileSync(require('node:path').join(__dirname, '../orbit360-platform', f), 'utf8'), js = lee('modules/oficina.js'), html = lee('index.html');
  assert.match(html, /modules\/oficina\.js\?v=/); assert.match(html, /styles\/oficina\.css\?v=/); assert.match(lee('core/config.js'), /route: 'oficina'/); assert.match(lee('core/router.js'), /oficina: \['polizas'/);
  assert.doesNotMatch(js, /store\.(insert|update|remove|set)\(|localStorage|api\.openai/); for (const i of new Set(js.match(/(?<=[:(] ?')[a-z]+(?='[,)} ])/g))) if (/^(renovar|pagos|robot|persona|reloj|proteccion)$/.test(i)) assert.ok(fs.existsSync(require('node:path').join(__dirname, '../orbit360-platform/assets/premium/v1', i + '.webp')), i);
});

test('función contra Firestore', { skip: !process.env.FIRESTORE_EMULATOR_HOST }, async t => {
  const pide = require('node:module').createRequire(require.resolve('../functions/agent-office-domain')), { initializeApp, getApps } = pide('firebase-admin/app'), { getFirestore } = pide('firebase-admin/firestore');
  if (!getApps().length) initializeApp({ projectId: 'demo-gravicentra' });
  const P = require('../functions/product-operational-domain').__productOperationalDomain, db = getFirestore(), T = 'demo' + Date.now(), r = db.collection('tenants').doc(T);
  const m = (u, roles, x) => r.collection('members').doc(u).set(Object.assign({ tenantId: T, status: 'active', roles, countries: ['GT', 'CO'], dataScopes: { default: 'all' } }, x));
  const pon = (c, x) => r.collection('data').doc(c).collection('items').doc(x.id).set(Object.assign({ tenantId: T }, x));
  await Promise.all([m('dir', ['Dirección']), m('dgt', ['Dirección'], { countries: ['GT'] }), m('ase', ['Asesor'], { advisorId: 'a1', dataScopes: { default: 'own' } }), m('ope', ['Operativo']), m('sus', ['Dirección'], { status: 'suspended' }),
    pon('clientes', cli), pon('clientes', { id: 'c2', nombre: 'Otra Persona', pais: 'CO', asesorId: 'a2' }), pon('aseguradoras', aseg), pon('polizas', pol()), pon('polizas', pol({ id: 'p2', clienteId: 'c2', asesorId: 'a2', pais: 'CO', aseguradoraId: '', numero: 'CO-2', moneda: 'COP' })), pon('polizas', pol({ id: 'p3', numero: 'AU-3', vigenciaFin: '2027-01-20' })), pon('polizas', pol({ id: 'pz', tenantId: 'otra' })),
    pon('carteraPrimas', { id: 'q1', polizaId: 'p1', clienteId: 'c1', asesorId: 'a1', pais: 'GT', fechaLimite: '2027-01-05', saldo: 450, moneda: 'GTQ' }), pon('carteraPrimas', { id: 'q2', polizaId: 'p2', clienteId: 'c2', asesorId: 'a2', pais: 'CO', fechaLimite: '2027-01-05', saldo: 90000, moneda: 'COP' })]);
  let pedidos = 0, ia = null, reloj = AHORA;
  const f = require('../functions/agent-office-domain').__crearServicio({ db, permiso: P.authorizeRead, alcanza: P.withinScope, ahora: () => new Date(reloj), leerSecreto: async () => 'sk-' + 'simulada', pedir: async (u, o) => { pedidos++; const b = JSON.parse(o.body), entrada = typeof b.input === 'string' ? b.input : JSON.stringify(b.input); return ia(entrada, b); } });
  const go = (uid, accion, d) => f({ auth: uid && { uid }, data: Object.assign({ tenantId: T, accion }, d) }), falla = (p, code) => assert.rejects(p, e => e.code === code || assert.fail(e.code + ' ' + e.message));
  const casos = [{ ids: ['p1'] }, { ids: ['p2'] }, { ids: ['p3'] }], preparar = (u, agente = 'renata', c = casos) => go(u, 'preparar', { agente, casos: c }).then(x => x.resultado);

  await t.test('apagada y cerrada por defecto', async () => {
    const v = await go('dir', 'ver'); assert.equal(v.encendida, false); assert.equal(v.ia.activa, false); assert.equal(v.agentes.length, 36);
    await falla(preparar('dir'), 'failed-precondition'); await falla(go(null, 'ver'), 'unauthenticated'); await falla(go('sus', 'ver'), 'permission-denied'); await falla(go('nadie', 'ver'), 'permission-denied');
    await falla(go('ase', 'encender', { encendida: true }), 'permission-denied'); await falla(go('ase', 'ver', { activeRole: 'Dirección' }), 'permission-denied'); await falla(f({ auth: { uid: 'dir' }, data: { tenantId: 'otra', accion: 'ver' } }), 'permission-denied');
    assert.equal((await go('dir', 'encender', { encendida: true })).encendida, true);
  });
  await t.test('cada quien prepara y ve solo su alcance', async () => {
    const a = await preparar('ase'); assert.equal(a.created, 2); assert.equal(Object.values(a.omitidos).reduce((x, y) => x + y, 0), 1);
    assert.equal((await go('ase', 'ver')).borradores.length, 2);
    const d = await preparar('dir'); assert.deepEqual([d.created, d.kept, d.retired], [1, 2, 0]);
    assert.equal((await go('dir', 'ver')).borradores.length, 3); assert.equal((await go('dgt', 'ver')).borradores.length, 2, 'Guatemala no ve Colombia'); assert.equal((await go('ase', 'ver')).borradores.length, 2);
    assert.equal((await preparar('dir', 'renata', [])).retired, 0, 'no enviar casos no borra los abiertos'); assert.equal((await preparar('dir', 'renata', [{ ids: ['pz'] }, { ids: ['noexiste'] }])).created, 0, 'registro de otra empresa');
    await falla(preparar('dir', 'renata', [{ ids: ['../x'] }]), 'invalid-argument'); await falla(preparar('dir', 'inventado'), 'permission-denied');
  });
  await t.test('cartera no mezcla clientes', async () => {
    const x = await preparar('dir', 'carmina', [{ cliente: 'c1', ids: ['q1', 'q2'] }]); assert.equal(x.created, 1);
    const b = (await go('dir', 'ver')).borradores.find(y => y.agente === 'carmina'); assert.deepEqual(b.registros, ['q1']); assert.match(b.texto, /Q450\.00/); assert.doesNotMatch(b.texto, /90/);
  });
  const ver = async p => (await go('dir', 'ver')).borradores.find(b => b.registros[0] === p && b.agente === 'renata');
  await t.test('aprobar: solo Dirección, una vez, con los datos de hoy', async () => {
    const b = await ver('p1'); for (const u of ['ase', 'ope']) await falla(go(u, 'decidir', { id: b.id, decision: 'approve', version: b.version }), 'permission-denied');
    await falla(go('ope', 'decidir', { id: b.id, decision: 'reject', version: b.version }), 'permission-denied'); await falla(go('dgt', 'decidir', { id: (await ver('p2')).id, decision: 'approve', version: 1 }), 'not-found');
    await falla(go('ase', 'enviado', { id: b.id, version: b.version }), 'aborted');
    const ok = (await go('dir', 'decidir', { id: b.id, decision: 'approve', version: b.version, texto: 'Hola, {nombre}. Texto revisado.' })).borrador; assert.equal(ok.estado, 'approved'); assert.equal(ok.editado, true);
    await falla(go('dgt', 'decidir', { id: b.id, decision: 'approve', version: b.version }), 'aborted');
    assert.equal((await go('ase', 'enviado', { id: b.id, version: ok.version })).borrador.estado, 'used'); assert.equal((await preparar('dir')).created, 0, 'lo enviado no se vuelve a proponer');
    const c = await ver('p3'); await pon('polizas', pol({ id: 'p3', estado: 'Cancelada' })); await falla(go('dir', 'decidir', { id: c.id, decision: 'approve', version: c.version }), 'failed-precondition'); assert.equal(await ver('p3'), undefined, 'se retira solo');
    const ev = (await r.collection('agentEvents').get()).docs.map(d => d.data()); for (const a of ['office_on', 'prepared', 'approved', 'used', 'retired']) assert.ok(ev.some(e => e.action === a && e.by && e.at && e.rol), a);
    assert.equal((await r.collection('data').doc('polizas').collection('items').doc('p1').get()).data().estado, 'Vigente'); assert.doesNotMatch(JSON.stringify(ev), /PERSONA DE EJEMPLO/i);
  });
  await t.test('IA: apagada no llama; encendida respeta el límite y los datos', async () => {
    const b = await ver('p2'); await falla(go('dir', 'redactar', { id: b.id }), 'failed-precondition'); assert.equal(pedidos, 0);
    const cfg = x => r.collection('config').doc('agentOffice').set({ ai: Object.assign({ enabled: true, secretName: 'projects/p/secrets/s/versions/1', model: 'modelo', limitUsd: 500, inputMicros: 1, outputMicros: 4 }, x) }, { merge: true }); await cfg();
    assert.equal((await go('dir', 'ver')).ia.limiteUsd, 30, 'nunca más de 30'); assert.equal((await go('ase', 'ver')).ia.gastadoUsd, undefined); await falla(go('ase', 'redactar', { id: b.id }), 'permission-denied'); assert.equal(pedidos, 0);
    ia = () => { throw new Error('corte'); }; await falla(go('dir', 'redactar', { id: b.id }), 'unavailable'); assert.equal((await ver('p2')).texto, b.texto);
    const responde = (texto, estado = 'completed') => () => ({ ok: true, json: async () => ({ status: estado, usage: { input_tokens: 100, output_tokens: 50 }, output: [{ content: [{ type: 'output_text', text: texto }] }] }) });
    ia = responde(b.texto.replace('Hola', 'Buen día')); assert.match((await go('dir', 'redactar', { id: b.id })).texto, /^Buen día/); assert.equal((await ver('p2')).texto, b.texto, 'proponer no guarda');
    ia = responde(b.texto.replace(/2027/, '2028')); await falla(go('dir', 'redactar', { id: b.id }), 'failed-precondition'); assert.ok((await go('dir', 'ver')).ia.gastadoUsd > 0);
    await cfg({ limitUsd: 0.000001 }); const n = pedidos; await falla(go('dir', 'redactar', { id: b.id }), 'resource-exhausted'); assert.equal(pedidos, n, 'sin saldo no llama');
  });
  await t.test('un borrador vencido no se aprueba y apagar cierra todo', async () => {
    const b = await ver('p2'); reloj = '2027-02-20T15:00:00.000Z'; assert.equal((await ver('p2')).estado, 'expired'); await falla(go('dir', 'decidir', { id: b.id, decision: 'approve', version: b.version }), 'failed-precondition'); reloj = AHORA;
    await go('dir', 'encender', { encendida: false }); assert.equal((await go('dir', 'ver')).borradores.length, 0); await falla(go('dir', 'decidir', { id: b.id, decision: 'approve', version: b.version }), 'failed-precondition');
  });
});
