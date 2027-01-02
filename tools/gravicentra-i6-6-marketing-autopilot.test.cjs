'use strict';
// node --test tools/gravicentra-i6-6-marketing-autopilot.test.cjs
// Datos ficticios. Ninguna prueba sale a la red. Con FIRESTORE_EMULATOR_HOST se prueba el servicio completo.
const test = require('node:test'), assert = require('node:assert/strict');
const C = require('../functions/marketing-calendar-contract'), A = require('../functions/marketing-autopilot');
const T0 = '2027-01-20T12:00:00.000Z', HOY = '2027-01-20', RITMO = [{ pais: 'GT', canal: 'Facebook', dias: [2, 4], hora: '10:00' }];
let n = 0; const pz = o => Object.assign({ id: 'p' + (++n), codigo: 'D-' + n, version: 1, pais: 'GT', canal: 'Facebook', fecha: '2026-08-10', hora: '10:00', titulo: 'Tema ' + n, copy: 'Texto ' + n, cta: '', hashtags: '', medios: [], textoAlternativo: '', pilar: '', estado: 'publicada' }, o);
const plan = (piezas, x) => A.planear(Object.assign({ piezas, mes: '2027-02', hoy: HOY, ritmo: RITMO }, x)), tipos = (piezas, x) => A.revisar(Object.assign({ piezas, hoy: HOY, ritmo: [] }, x)).map(a => a.tipo);

test('ritmo: se aprende de lo agendado y se valida lo que fija una persona', () => {
  const l = ['2026-12-29', '2026-12-31', '2027-01-05', '2027-01-07', '2027-01-12', '2027-01-14'].map(fecha => pz({ fecha }));
  assert.deepEqual(A.ritmo(l, HOY), RITMO); assert.deepEqual(A.ritmo(l.slice(0, 2), HOY), [], 'con dos piezas no se concluye nada');
  assert.deepEqual(A.ritmo(l.map(p => Object.assign({}, p, { estado: 'reserva' })), HOY), []);
  assert.equal(A.ritmoValido([{ pais: 'CO', canal: 'Facebook', dias: [1], hora: '10:00' }], C.CANALES, ['GT']), null); assert.equal(A.ritmoValido([RITMO[0], RITMO[0]], C.CANALES, ['GT']), null);
  assert.deepEqual(A.ritmoValido([Object.assign({}, RITMO[0], { dias: [4, 2, 2, 9] })], C.CANALES, ['GT']), RITMO);
});
test('plan: primero la reserva, luego lo que mejor funcionó, y lo demás queda como hueco', () => {
  const reserva = pz({ estado: 'reserva', fecha: '' }), buena = pz({ resultados: { alcance: 100, interacciones: 9, contactos: 2 } }), normal = pz({}), r = plan([normal, buena, reserva]);
  assert.deepEqual(r.propuestas.map(x => [x.fecha, x.tipo, x.piezaId]), [['2027-02-02', 'reserva', reserva.id], ['2027-02-04', 'repetir', buena.id], ['2027-02-09', 'repetir', normal.id]]);
  assert.equal(r.huecos.length, 5); assert.equal(r.propuestas[1].codigo, 'AUTO-GT-FB-20270204'); assert.equal(r.propuestas[1].razon, 'Salió el 10/8/2026. Revisa que siga vigente.', 'una sola medida no basta para decir que fue de las mejores');
  const medida = k => pz({ resultados: { alcance: k * 100 } }); assert.deepEqual(plan([medida(1), medida(5), medida(3)]).propuestas.map(x => /de las que mejor/.test(x.razon)), [true, false, false]);
  assert.deepEqual(plan([normal, buena, reserva]), r, 'el mismo calendario da el mismo plan');
});
test('plan: no repite temporadas, temas recientes ni piezas de otro país o canal', () => {
  const fuera = [pz({ titulo: 'Feliz Navidad' }), pz({ copy: 'Promoción 2026' }), pz({ fecha: '2026-12-10' }), pz({ pais: 'CO' }), pz({ canal: 'LinkedIn' }), pz({ copy: '' }), pz({ estado: 'rechazada' }), pz({ estado: 'por_verificar' })];
  const vieja = pz({ titulo: 'Mismo tema' }), otra = pz({ titulo: 'mismo  TEMA', canal: 'LinkedIn', fecha: '2027-01-10', estado: 'programada' });
  assert.equal(plan([...fuera, vieja, otra]).propuestas.length, 0);
  assert.equal(plan([pz({ estado: 'reserva', titulo: 'Semana Santa segura', fecha: '2027-03-25' })]).propuestas.length, 0, 'una reserva de temporada espera su fecha');
});
test('plan: respeta días ocupados, semanas completas y fechas pasadas', () => {
  const ocupado = pz({ fecha: '2027-02-02', estado: 'borrador' }), semana = [pz({ fecha: '2027-02-08', estado: 'aprobada' }), pz({ fecha: '2027-02-12', estado: 'programada' })];
  assert.deepEqual(plan([ocupado, ...semana]).huecos.map(h => h.fecha), ['2027-02-04', '2027-02-16', '2027-02-18', '2027-02-23', '2027-02-25']);
  assert.deepEqual(plan([], { mes: '2027-01' }).huecos.map(h => h.fecha), ['2027-01-21', '2027-01-26', '2027-01-28'], 'nunca propone hoy ni antes');
  const pil = [pz({ pilar: 'Autos', fecha: '2027-01-15' }), pz({ pilar: 'Salud', fecha: '2026-03-03', copy: '' })]; assert.deepEqual(plan(pil, { ritmo: [{ pais: 'GT', canal: 'LinkedIn', dias: [2, 4], hora: '10:00' }] }).huecos.slice(0, 3).map(h => h.pilar), ['Salud', 'Autos', 'Salud'], 'alterna los temas');
});
test('avisos: cada pieza dice qué le falta y nada más', () => {
  assert.deepEqual(tipos([pz({ estado: 'por_aprobar', fecha: '2027-01-21', medios: ['x'], textoAlternativo: 'a' })]), ['aprobar']); assert.deepEqual(tipos([pz({ estado: 'aprobada', fecha: '2027-01-19', medios: ['x'] })]), ['no_programada']);
  assert.deepEqual(tipos([pz({ estado: 'programada', fecha: '2027-01-19' })]), ['comprobar']); assert.deepEqual(tipos([pz({ estado: 'programada', fecha: HOY })]), []);
  assert.deepEqual(tipos([pz({ estado: 'aprobada', fecha: '2027-02-05' })]), ['imagen']); assert.deepEqual(tipos([pz({ estado: 'aprobada', fecha: '2027-02-05', canal: 'Email' })]), []);
  assert.deepEqual(tipos([pz({ fecha: '2027-01-10' })]), ['medir']); assert.deepEqual(tipos([pz({ fecha: '2027-01-10', resultados: { alcance: 1 } })]), []); assert.deepEqual(tipos([pz({ estado: 'reserva', fecha: '2027-01-21' })]), []);
  assert.deepEqual(tipos([pz({ estado: 'borrador', fecha: '2027-02-20' }), pz({ estado: 'borrador', fecha: '2027-02-20' })]), ['choque']);
  const h = A.revisar({ piezas: [], hoy: HOY, ritmo: RITMO }); assert.deepEqual(h.map(x => x.mes), ['2027-01', '2027-02']); assert.match(h[1].texto, /^8 días/);
});
test('resultados: no concluye con menos de tres piezas medidas', () => {
  const m = x => pz(Object.assign({ resultados: { alcance: 100, interacciones: 10, contactos: 1 } }, x)); assert.equal(A.aprender([m(), m()]).canales.length, 0);
  const r = A.aprender([m(), m(), m(), m({ canal: 'LinkedIn' }), pz({})]); assert.equal(r.medidas, 4); assert.equal(r.publicadas, 5); assert.deepEqual(r.canales.map(c => [c.nombre, c.piezas, c.alcance]), [['Facebook', 3, 100]]); assert.equal(r.mejores.length, 4);
});
test('Buffer: lo que responde se traduce sin inventar', () => {
  const p = pz({ estado: 'programada' }), f = (x, q) => C.deBuffer(q || p, x, T0);
  assert.equal(f({ status: 'scheduled' }), p, 'sin enlace no se da por publicada'); assert.equal(f({ status: 'sent', externalLink: 'javascript:alert(1)' }), p);
  const ok = f({ externalLink: 'https://example.com/p', metrics: [{ type: 'impressions', value: 90 }, { type: 'reach', value: 70 }, { type: 'reactions', value: 3 }, { type: 'comments', value: 1 }] }); assert.equal(ok.estado, 'publicada'); assert.equal(ok.resultados.alcance, 70); assert.equal(ok.resultados.interacciones, 4);
  assert.equal(f({ externalLink: 'https://example.com/p', metrics: [{ type: 'reach', value: 70 }, { type: 'reactions', value: 4 }] }, ok), ok, 'sin novedad no escribe');
  const mal = f({ error: { message: 'token vencido' } }); assert.equal(mal.estado, 'por_verificar'); assert.match(mal.resultadoEnvio, /token vencido/); assert.equal(f({ error: { message: 'token vencido' } }, mal), mal);
  assert.equal(f({ metrics: [{ type: 'reach', value: 9 }] }, Object.assign({}, ok, { resultados: { contactos: 5 } })).resultados.contactos, 5, 'lo anotado a mano se conserva');
});

test('servicio contra Firestore', { skip: !process.env.FIRESTORE_EMULATOR_HOST }, async t => {
  const { initializeApp } = require('../functions/node_modules/firebase-admin/app'), { getFirestore } = require('../functions/node_modules/firebase-admin/firestore');
  const db = getFirestore(initializeApp({ projectId: 'demo-gravicentra' }, 'ma' + Date.now())), T = 'demo' + Date.now(), r = db.collection('tenants').doc(T);
  const m = (u, roles, countries) => r.collection('members').doc(u).set({ tenantId: T, status: 'active', roles, countries });
  await Promise.all([m('dir', ['Dirección'], ['GT', 'CO']), m('mk', ['Marketing'], ['GT'])]);
  let llamadas = [], responder = () => { throw new Error('sin red'); }, reloj = T0;
  const f = require('../functions/marketing-calendar-domain').__crearServicio({ db, leerSecreto: async () => 'k', pedir: async (u, o) => { llamadas.push({ u, o }); return responder(u, o); }, ahora: () => reloj });
  const go = (uid, accion, d) => f({ auth: { uid }, data: Object.assign({ tenantId: T, accion }, d) }), no = (p, code) => assert.rejects(p, e => e.code === code);
  const fila = o => Object.assign({ pais: 'GT', canal: 'Facebook', hora: '10:00', copy: 'Texto', fecha: '2026-08-10', estado: 'publicada', url: 'https://example.com/p' }, o);
  const todas = async () => (await go('dir', 'listar')).piezas, una = async c => (await todas()).find(p => p.codigo === c);
  const jpg = k => { const b = Buffer.alloc(k, 3); b[0] = 255; b[1] = 216; b[2] = 255; return b; };
  await go('dir', 'importar', { confirmar: true, filas: [fila({ codigo: 'VIEJA-1', titulo: 'Uno' }), fila({ codigo: 'VIEJA-2', titulo: 'Dos' }), fila({ codigo: 'RES-1', titulo: 'Tres', estado: 'reserva', url: '', fecha: '' }), fila({ codigo: 'CO-1', titulo: 'Cuatro', pais: 'CO' })] });
  await t.test('ritmo', async () => {
    await no(go('mk', 'guardar_ritmo', { filas: RITMO }), 'permission-denied'); await no(go('dir', 'guardar_ritmo', { filas: [{ pais: 'GT' }] }), 'invalid-argument');
    await go('dir', 'guardar_ritmo', { filas: [...RITMO, { pais: 'CO', canal: 'Facebook', dias: [3], hora: '11:00' }] }); const l = await go('mk', 'listar'); assert.deepEqual(l.ritmo, { fijo: true, filas: RITMO }, 'Marketing GT no ve el ritmo de Colombia'); assert.ok(l.avisos.some(a => a.mes === '2027-02'));
  });
  await t.test('preparar el mes: muestra, guarda lo elegido, no repite y espera aprobación', async () => {
    const v = await go('mk', 'preparar_mes', { mes: '2027-02' }); assert.equal(v.plan.propuestas.length, 3); assert.equal((await todas()).length, 4, 'ver el plan no guarda'); assert.ok(v.plan.propuestas.every(x => x.pais === 'GT'));
    await no(go('mk', 'preparar_mes', { mes: '2026-12' }), 'failed-precondition'); await no(go('mk', 'preparar_mes', { mes: '2027-02', confirmar: true, elegidas: [] }), 'aborted');
    const dos = v.plan.propuestas.slice(0, 2), x = await Promise.allSettled([1, 2].map(() => go('mk', 'preparar_mes', { mes: '2027-02', confirmar: true, elegidas: dos }))); assert.equal(x.filter(y => y.status === 'fulfilled').length, 1, 'dos clics guardan una vez');
    const l = await todas(), res = l.find(p => p.codigo === 'RES-1'), rep = l.find(p => p.origen === 'piloto'); assert.equal(l.length, 5); assert.equal(res.estado, 'por_aprobar'); assert.equal(res.fecha, '2027-02-02'); assert.equal(rep.estado, 'por_aprobar'); assert.equal(rep.url, ''); assert.equal(rep.aprobacion, null); assert.ok(rep.repiteDe.startsWith('VIEJA'));
    assert.equal((await go('dir', 'preparar_mes', { mes: '2027-02' })).plan.propuestas.filter(q => q.pais === 'GT').length, 1, 'solo queda la que no se eligió');
  });
  await t.test('resultados', async () => {
    const p = await una('VIEJA-1'); await no(go('mk', 'medir', { id: p.id, version: p.version, resultados: { alcance: -1 } }), 'failed-precondition'); const q = (await go('mk', 'medir', { id: p.id, version: p.version, resultados: { alcance: 500, contactos: 2 } })).pieza; assert.equal(q.resultados.alcance, 500); await no(go('mk', 'medir', { id: p.id, version: p.version, resultados: { alcance: 1 } }), 'aborted');
  });
  await t.test('aprobar: apagado no sale; encendido sube la imagen propia y programa una sola vez', async () => {
    const a = await una('RES-1'); assert.equal((await go('dir', 'decidir', { id: a.id, decision: 'aprobar', version: a.version })).pieza.estado, 'aprobada'); assert.equal(llamadas.length, 0);
    const rep = (await todas()).find(p => p.origen === 'piloto');
    const g = (await go('mk', 'guardar_imagen', { id: rep.id, version: rep.version, datos: jpg(1200000).toString('base64'), mini: jpg(900).toString('base64') })).pieza, alt = (await go('mk', 'guardar', { id: g.id, version: g.version, pieza: { textoAlternativo: 'Una familia' } })).pieza;
    await r.collection('config').doc('marketing').set({ buffer: { enabled: true, automatico: true, organizationId: 'org', secretName: 'projects/p/secrets/s/versions/1', channels: { 'GT:Facebook': 'c1' } } });
    responder = u => u.endsWith('/uploads') ? { status: 201, json: async () => ({ id: 'as1', status: 'ready' }) } : { status: 200, json: async () => ({ data: { createPost: { post: { id: 'buf123456' } } } }) };
    const x = await Promise.allSettled([1, 2].map(() => go('dir', 'decidir', { id: alt.id, decision: 'aprobar', version: alt.version }))), ok = x.find(y => y.status === 'fulfilled').value; assert.equal(x.filter(y => y.status === 'fulfilled').length, 1); assert.equal(ok.pieza.estado, 'programada'); assert.equal(ok.envio.enviado, true);
    assert.equal(llamadas.length, 2); assert.equal(Buffer.compare(llamadas[0].o.body, jpg(1200000)), 0, 'viaja la imagen completa'); assert.equal(llamadas[0].o.headers['Upload-Length'], '1200000');
    const i = JSON.parse(llamadas[1].o.body).variables.input; assert.deepEqual(i.assets, [{ image: { id: 'as1', metadata: { altText: 'Una familia' } } }]); assert.equal(i.dueAt, alt.fecha + 'T16:00:00.000Z');
  });
  await t.test('aprobar: si Buffer rechaza la imagen, la pieza queda aprobada y se dice', async () => {
    const p = (await go('mk', 'guardar', { pieza: { codigo: 'NUEVA-1', pais: 'GT', canal: 'Facebook', titulo: 'Cinco', copy: 'T', fecha: '2027-02-16', hora: '10:00' } })).pieza, g = (await go('mk', 'guardar_imagen', { id: p.id, version: p.version, datos: jpg(2000).toString('base64'), mini: jpg(900).toString('base64') })).pieza, q = (await go('mk', 'pedir_aprobacion', { id: p.id, version: g.version })).pieza;
    llamadas = []; responder = () => ({ status: 403, json: async () => ({}) }); const x = await go('dir', 'decidir', { id: q.id, decision: 'aprobar', version: q.version }); assert.equal(x.pieza.estado, 'aprobada'); assert.match(x.envio.bloqueos[0], /No se programó nada/); assert.equal(llamadas.length, 1);
  });
  await t.test('sincronizar: reconoce la salida, guarda la respuesta y no repite escrituras', async () => {
    llamadas = []; assert.equal((await go('mk', 'sincronizar')).revisadas, 0); assert.equal(llamadas.length, 0, 'lo futuro no se consulta');
    reloj = '2027-02-10T12:00:00.000Z'; let post = { id: 'buf123456', externalLink: null }; responder = () => ({ status: 200, json: async () => ({ data: { post } }) });
    assert.equal((await go('mk', 'sincronizar')).piezas.length, 0); assert.equal(llamadas.length, 1); post = { id: 'buf123456', externalLink: 'https://example.com/post', metrics: [{ type: 'reach', value: 320 }] };
    const s = await go('mk', 'sincronizar'); assert.equal(s.piezas[0].estado, 'publicada'); assert.equal(s.piezas[0].resultados.alcance, 320); assert.equal((await go('mk', 'sincronizar')).piezas.length, 0);
    responder = () => { throw new Error('corte'); }; assert.match((await go('mk', 'sincronizar')).bloqueos[0], /no respondió/); assert.ok(llamadas.every(l => !/mutation/.test(String(l.o.body))), 'solo lee');
  });
});
