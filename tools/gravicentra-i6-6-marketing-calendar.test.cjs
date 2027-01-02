'use strict';
// node --test tools/gravicentra-i6-6-marketing-calendar.test.cjs
// Con FIRESTORE_EMULATOR_HOST también se prueba la función contra Firestore.
const test = require('node:test'), assert = require('node:assert/strict');
const C = require('../functions/marketing-calendar-contract');
const I = require('../orbit360-platform/core/marketing-calendar-import.js');
const T0 = '2027-01-02T12:00:00.000Z';
const fila = o => Object.assign({ codigo: 'DEMO-01', pais: 'GT', fecha: '2027-02-02', hora: '12:00', canal: 'Facebook', titulo: 'Título', copy: 'Texto', estado: 'por_aprobar' }, o);
const falla = (f, code) => assert.throws(f, e => e.code === code, code);

test('lector: interpreta fecha, estado e historial dentro de la celda', () => {
  const H = ['ID', 'País', 'Fecha/ventana local · fuente', 'Hora local · fuente', 'Canal', 'Tema / titular', 'CTA', 'Estado al corte 01/01', 'URL pública · fuente'];
  const ref = 'a1b2c3d4e5f60718293a4b5c', otra = 'ffffffffffffffffffffffff';
  const r = I.leerMatriz([['Título de la hoja'], H,
    ['D-1', 'GT', '18/01/2027 · GO', '12:00', 'Facebook', 'Uno', '', `28/12 · PROGRAMACIÓN VERIFICADA · Buffer · ID ${ref} · scheduled\nHISTÓRICO\nRESERVA EXCLUYENTE NO LIBERADA`, ''],
    ['D-2', 'GT', '05/01/2027', '18:00', 'Instagram Stories', 'Dos', '', `RESERVA EXCLUYENTE NO LIBERADA · GT-032 ya programada (${otra}); conservar`, ''],
    ['D-3', 'CO', '29/12/2026 · 12:00 CO', 'Por confirmar CO', 'LinkedIn', 'Tres', '', `PROGRAMACIÓN VERIFICADA · Buffer · ID ${ref}`, ''],
    ['D-4', 'CO', 'SIN FECHA', '', 'Instagram Feed', 'Cuatro', '', 'Diferido · sin cuenta', ''],
    ['D-5', 'GT', '25/12/2026', '10:00', 'Facebook', 'Cinco', '', 'PUBLICADO', 'https://example.com/p/5'],
    ['D-6', 'GT', '08/01/2027 · reposición', '10:00', 'Facebook', 'Seis', '', `PROGRAMACIÓN VERIFICADA · Buffer · ID ${ref} · scheduled`, 'https://example.com/p/6']], { hoy: '2027-01-01' });
  assert.deepEqual(r.filas.map(f => f.estado), ['programada', 'reserva', 'por_verificar', 'diferida', 'publicada', 'programada']);
  assert.equal(r.filas[0].proveedorRef, ref); assert.equal(r.filas[1].proveedorRef, '', 'no toma la referencia de otra pieza');
  assert.equal(r.filas[2].hora, '12:00'); assert.equal(r.filas[3].fecha, ''); assert.equal(r.filas[5].url, '');
});
test('lector: una pestaña por libro y CSV con comillas', () => {
  const m = n => [['Código', 'País', 'Fecha', 'Canal', 'Título'], ...Array.from({ length: n }, (_, i) => ['X-' + i, 'GT', '2027-02-0' + (i + 1), 'Facebook', 'T' + i])];
  const l = I.leerLibro([{ nombre: 'Versión vieja', matriz: m(5) }, { nombre: 'ED_01_ORGANICO', matriz: m(2) }]); assert.equal(l.filas.length, 2); assert.deepEqual(l.otras, ['Versión vieja']);
  assert.deepEqual(I.leerCSV('a;b\n"x;1";"di ""no"""\n'), [['a', 'b'], ['x;1', 'di "no"']]);
  assert.equal(I.fechaDe('31/02/2027'), '');
});
test('importar nunca trae una aprobación ni da por publicado algo sin enlace', () => {
  assert.equal(C.deImportacion(fila({ estado: 'aprobada' }), 'u', T0).estado, 'por_aprobar');
  assert.equal(C.deImportacion(fila({ estado: 'publicada' }), 'u', T0).estado, 'por_verificar');
  assert.equal(C.deImportacion(fila({ estado: 'programada' }), 'u', T0).estado, 'por_verificar');
  falla(() => C.deImportacion(fila({ url: 'javascript:alert(1)' }), 'u', T0), 'ENLACE_INVALIDO');
});
test('reimportar conserva lo trabajado aquí y reconoce la publicación real', () => {
  const a = C.deImportacion(fila(), 'u', T0), igual = C.deImportacion(fila(), 'u', T0), cambia = C.deImportacion(fila({ titulo: 'Otro' }), 'u', T0);
  assert.equal(C.compararImportacion(a, igual).resultado, 'igual'); assert.equal(C.compararImportacion(a, cambia).pieza.version, 2);
  const editada = C.editar(a, { copy: 'Mío' }, 1, 'u', T0); assert.equal(C.compararImportacion(editada, cambia).resultado, 'conservada');
  const publicada = C.compararImportacion(editada, C.deImportacion(fila({ url: 'https://example.com/p', estado: 'publicada' }), 'u', T0)); assert.equal(publicada.pieza.estado, 'publicada'); assert.equal(publicada.pieza.copy, 'Mío');
});
test('aprobar exige versión, datos y fecha futura; cambiar el contenido la anula', () => {
  const a = C.deImportacion(fila(), 'u', T0);
  falla(() => C.decidir(a, 'aprobar', 9, 'd', T0), 'VERSION_CAMBIO'); falla(() => C.decidir(C.deImportacion(fila({ copy: '' }), 'u', T0), 'aprobar', 1, 'd', T0), 'FALTAN_DATOS');
  falla(() => C.decidir(C.deImportacion(fila({ canal: 'Instagram Feed' }), 'u', T0), 'aprobar', 1, 'd', T0), 'FALTAN_DATOS'); falla(() => C.decidir(a, 'aprobar', 1, 'd', '2027-02-02T18:00:00Z'), 'FECHA_PASADA');
  const ok = C.decidir(a, 'aprobar', 1, 'd', T0), cfg = { enabled: true, channels: { 'GT:Facebook': 'c1' } };
  assert.equal(C.revisarEnvio(ok, cfg, T0).listo, true); assert.equal(C.revisarEnvio(ok, cfg, T0).saleEn, '2027-02-02T18:00:00.000Z');
  assert.equal(C.revisarEnvio(C.editar(ok, { nota: 'x' }, 2, 'u', T0), cfg, T0).listo, true, 'una nota no anula');
  const ed = C.editar(ok, { copy: 'Nuevo' }, 2, 'u', T0); assert.equal(ed.estado, 'por_aprobar'); assert.equal(ed.aprobacion, null);
  assert.equal(C.revisarEnvio(ok, {}, T0).listo, false, 'apagado por defecto');
  falla(() => C.editar(C.deImportacion(fila({ estado: 'programada', proveedorRef: 'x' }), 'u', T0), { copy: 'z' }, 1, 'u', T0), 'PIEZA_BLOQUEADA');
  assert.equal(C.instante({ pais: 'CO', fecha: '2027-02-02', hora: '20:00' }).toISOString(), '2027-02-03T01:00:00.000Z');
});

test('función contra Firestore', { skip: !process.env.FIRESTORE_EMULATOR_HOST }, async t => {
  const { initializeApp } = require('../functions/node_modules/firebase-admin/app'), { getFirestore } = require('../functions/node_modules/firebase-admin/firestore');
  const db = getFirestore(initializeApp({ projectId: 'demo-gravicentra' }, 'mk' + Date.now())), T = 'demo' + Date.now(), r = db.collection('tenants').doc(T);
  const m = (u, roles, x) => r.collection('members').doc(u).set(Object.assign({ tenantId: T, status: 'active', roles, countries: ['GT', 'CO'] }, x));
  await Promise.all([m('dir', ['Dirección']), m('mk', ['Marketing'], { countries: ['GT'] }), m('ase', ['Asesor']), m('sus', ['Dirección'], { status: 'suspended' })]);
  let llamadas = [], respuesta = () => ({ status: 200, json: async () => ({ data: { createPost: { post: { id: 'buf1' } } } }) });
  const f = require('../functions/marketing-calendar-domain').__crearServicio({ db, leerSecreto: async () => 'k', pedir: async (u, o) => { llamadas.push({ u, o }); return respuesta(u); }, ahora: () => T0 });
  const go = (uid, accion, d) => f({ auth: uid && { uid }, data: Object.assign({ tenantId: T, accion }, d) }), no = (p, code) => assert.rejects(p, e => e.code === code);
  await t.test('acceso', async () => { await no(go(null, 'listar'), 'unauthenticated'); await no(go('ase', 'listar'), 'permission-denied'); await no(go('sus', 'listar'), 'permission-denied'); await no(go('mk', 'listar', { activeRole: 'Dirección' }), 'permission-denied'); await no(f({ auth: { uid: 'dir' }, data: { tenantId: 'otra', accion: 'listar' } }), 'permission-denied'); });
  const filas = [fila(), fila({ codigo: 'DEMO-02', pais: 'CO' }), fila({ codigo: 'DEMO-03', estado: 'programada', proveedor: 'Buffer', proveedorRef: 'z' })];
  await t.test('importar: previa no guarda, confirmar sí, repetir no duplica', async () => {
    assert.equal((await go('dir', 'importar', { filas })).resumen.nueva, 3); assert.equal((await go('dir', 'listar')).piezas.length, 0);
    await go('dir', 'importar', { filas, confirmar: true }); assert.equal((await go('dir', 'importar', { filas, confirmar: true })).resumen.igual, 3); assert.equal((await go('dir', 'listar')).piezas.length, 3);
    assert.equal((await r.collection('marketingEvents').get()).size, 3); assert.equal((await go('mk', 'listar')).piezas.length, 2, 'Marketing GT no ve CO');
    assert.equal((await go('mk', 'importar', { filas })).errores.length, 1); await no(go('mk', 'importar', { filas, confirmar: true }), 'failed-precondition');
    assert.equal((await go('dir', 'importar', { filas: [fila(), fila()] })).errores[0].motivo, 'El código está repetido.');
  });
  const id = C.idDe('DEMO-01');
  await t.test('aprobación y envío', async () => {
    await no(go('mk', 'decidir', { id, decision: 'aprobar', version: 1 }), 'permission-denied');
    const dos = await Promise.allSettled([go('dir', 'decidir', { id, decision: 'aprobar', version: 1 }), go('dir', 'decidir', { id, decision: 'aprobar', version: 1 })]); assert.equal(dos.filter(x => x.status === 'fulfilled').length, 1);
    const apagado = await go('dir', 'enviar', { id, version: 2, confirmar: true }); assert.equal(apagado.enviado, false); assert.equal(llamadas.length, 0);
    await r.collection('config').doc('marketing').set({ buffer: { enabled: true, secretName: 'projects/p/secrets/s/versions/1', channels: { 'GT:Facebook': 'c1' } } });
    await no(go('mk', 'enviar', { id, version: 2, confirmar: true }), 'permission-denied');
    respuesta = () => ({ status: 400, json: async () => ({ errors: [{ message: 'x' }] }) }); assert.equal((await go('dir', 'enviar', { id, version: 2, confirmar: true })).pieza.estado, 'aprobada');
    respuesta = () => { throw new Error('corte'); }; assert.equal((await go('dir', 'enviar', { id, version: 2, confirmar: true })).pieza.estado, 'por_verificar');
    const n = llamadas.length; await go('dir', 'enviar', { id, version: 2, confirmar: true }); assert.equal(llamadas.length, n, 'incierto: no reintenta');
    const v = (await go('dir', 'conciliar', { id, version: 2, noSalio: true })).pieza; await go('dir', 'decidir', { id, decision: 'aprobar', version: v.version });
    respuesta = () => ({ status: 200, json: async () => ({ data: { createPost: { post: { id: 'buf1' } } } }) }); llamadas = [];
    await Promise.allSettled([1, 2, 3].map(() => go('dir', 'enviar', { id, version: v.version + 1, confirmar: true }))); assert.equal(llamadas.length, 1, 'tres clics, una publicación');
    const q = (await go('dir', 'listar')).piezas.find(p => p.id === id); assert.equal(q.estado, 'programada'); assert.equal(q.proveedorRef, 'buf1');
    assert.equal(JSON.parse(llamadas[0].o.body).variables.input.dueAt, '2027-02-02T18:00:00.000Z');
  });
});
