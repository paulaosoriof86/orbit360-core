'use strict';
// node --test tools/gravicentra-i6-6-marketing-image.test.cjs
// Ninguna prueba llama a OpenAI. Con FIRESTORE_EMULATOR_HOST se prueba el servicio completo.
const test = require('node:test'), assert = require('node:assert/strict');
const C = require('../functions/marketing-calendar-contract'), I = require('../functions/marketing-image-domain');
const T0 = '2027-01-02T12:00:00.000Z', REF = 'media:mm_' + 'a'.repeat(24) + '.jpg';
const fila = o => Object.assign({ codigo: 'DEMO-01', pais: 'GT', fecha: '2027-02-02', hora: '12:00', canal: 'Facebook', titulo: 'Título', copy: 'Texto', estado: 'por_aprobar' }, o);
const falla = (f, code) => assert.throws(f, e => e.code === code, code);

test('nace apagado y nunca pasa de USD 30', () => {
  assert.deepEqual(I.ajustes(undefined).bloqueos, ['La creación de fotos está apagada.']);
  assert.equal(I.ajustes({ enabled: true }).bloqueos.length, 3);
  const a = I.ajustes({ enabled: true, secretName: 'projects/p/secrets/s/versions/1', porFotoUsd: 0.1, limiteUsd: 500 }); assert.equal(a.bloqueos.length, 0); assert.equal(a.limite, 30e6);
  assert.equal(I.costoReal({ input_tokens: 100, output_tokens: 1000 }, { porFoto: 9, precios: { entrada: 5, salida: 30 } }), 30500); assert.equal(I.costoReal(null, { porFoto: 9, precios: {} }), 9);
});
test('una imagen propia solo entra por el montaje y anula la aprobación', () => {
  falla(() => C.crear(fila({ medios: [REF] }), 'u', T0), 'ENLACE_INVALIDO');
  const a = C.decidir(C.deImportacion(fila(), 'u', T0), 'aprobar', 1, 'd', T0); falla(() => C.editar(a, { medios: [REF] }, 2, 'u', T0), 'ENLACE_INVALIDO');
  const b = C.ponerImagen(a, REF, 0, 2, 'u', T0); assert.equal(b.estado, 'por_aprobar'); assert.equal(b.aprobacion, null); assert.deepEqual(b.medios, [REF]);
  assert.deepEqual(C.editar(b, { copy: 'Otro', medios: [REF] }, 3, 'u', T0).medios, [REF]); falla(() => C.ponerImagen(b, REF, 5, 3, 'u', T0), 'MEDIOS_INVALIDOS');
  const ok = C.decidir(b, 'aprobar', 3, 'd', T0); assert.equal(C.revisarEnvio(ok, { enabled: true, channels: { 'GT:Facebook': 'c' } }, T0).listo, false, 'sin organización no se sube'); assert.equal(C.revisarEnvio(ok, { enabled: true, organizationId: 'o', channels: { 'GT:Facebook': 'c' } }, T0).listo, true);
});
test('servicio contra Firestore', { skip: !process.env.FIRESTORE_EMULATOR_HOST }, async t => {
  const { initializeApp } = require('../functions/node_modules/firebase-admin/app'), { getFirestore } = require('../functions/node_modules/firebase-admin/firestore');
  const db = getFirestore(initializeApp({ projectId: 'demo-gravicentra' }, 'mi' + Date.now())), T = 'demo' + Date.now(), r = db.collection('tenants').doc(T);
  const m = (u, roles, countries) => r.collection('members').doc(u).set({ tenantId: T, status: 'active', roles, countries });
  await Promise.all([m('dir', ['Dirección'], ['GT', 'CO']), m('mk', ['Marketing'], ['GT']), m('co', ['Marketing'], ['CO'])]);
  let llamadas = [], responder, reloj = T0;
  const f = require('../functions/marketing-calendar-domain').__crearServicio({ db, leerSecreto: async () => 'k', pedir: async (u, o) => { llamadas.push({ u, b: JSON.parse(o.body) }); return responder(); }, ahora: () => reloj });
  const go = (uid, accion, d) => f({ auth: { uid }, data: Object.assign({ tenantId: T, accion }, d) }), no = (p, code) => assert.rejects(p, e => e.code === code);
  const webp = n => { const b = Buffer.alloc(n, 7); b.write('RIFF', 0, 'latin1'); b.write('WEBP', 8, 'latin1'); return b.toString('base64'); }, jpg = n => { const b = Buffer.alloc(n, 3); b[0] = 255; b[1] = 216; b[2] = 255; return b.toString('base64'); };
  await go('dir', 'importar', { filas: [fila()], confirmar: true }); const id = C.idDe('DEMO-01'), D = { id, version: 1, descripcion: 'Familia en la sala de su casa', confirmar: true };
  const gasto = async () => (await go('dir', 'listar')).fotos.gastadoUsd, bien = () => ({ status: 200, json: async () => ({ data: [{ b64_json: webp(2000000) }], usage: { input_tokens: 100, output_tokens: 1000 } }) });
  let n0 = 0; const pide = k => go('dir', 'crear_foto', Object.assign({ intento: 'intento-de-prueba-' + (k || ++n0) }, D));
  responder = bien;
  await t.test('apagado no llama ni gasta', async () => { const x = await pide(); assert.equal(x.creada, false); assert.equal(llamadas.length, 0); assert.equal((await go('dir', 'listar')).fotos.activo, false); });
  await r.collection('config').doc('marketing').set({ fotos: { enabled: true, secretName: 'projects/p/secrets/s/versions/1', porFotoUsd: 0.1, limiteUsd: 0.25, precios: { entrada: 5, salida: 30 } } });
  let foto;
  await t.test('crea una sola foto aunque haya tres clics', async () => {
    await no(go('mk', 'crear_foto', D), 'permission-denied'); assert.equal((await go('dir', 'crear_foto', Object.assign({}, D, { confirmar: false }))).bloqueos.length, 0); assert.equal(llamadas.length, 0);
    const x = await Promise.allSettled([1, 2, 3].map(() => pide('triple'))); assert.equal(llamadas.length, 1); const ok = x.find(y => y.status === 'fulfilled' && y.value.creada).value; foto = ok.foto;
    await no(go('dir', 'crear_foto', D), 'invalid-argument');
    assert.equal(await gasto(), 0.0305); assert.match(llamadas[0].b.prompt, /Sin texto/); assert.equal(llamadas[0].b.n, 1); assert.ok(!JSON.stringify(llamadas[0].b).includes('dir"'));
    assert.deepEqual((await go('mk', 'imagenes', { ids: [foto] })).imagenes[0].datos, webp(2000000), 'en partes y completa'); assert.equal((await go('co', 'imagenes', { ids: [foto] })).imagenes.length, 0, 'otro país no la ve'); await no(go('co', 'fotos', { id }), 'permission-denied');
  });
  await t.test('rechazo no cuenta, resultado incierto sí, y el límite detiene', async () => {
    responder = () => ({ status: 400, json: async () => ({ error: { code: 'moderation_blocked' } }) }); assert.match((await pide()).bloqueos[0], /descripción/); assert.equal(await gasto(), 0.0305);
    responder = () => { throw new Error('corte'); }; const n = llamadas.length, x = await pide(); assert.equal(x.incierta, true); assert.equal(llamadas.length, n + 1); assert.equal(await gasto(), 0.1305);
    await pide(); const z = llamadas.length; assert.match((await pide()).bloqueos[0], /límite/); assert.equal(llamadas.length, z); reloj = '2027-02-01T07:00:00.000Z'; assert.equal(await gasto(), 0, 'mes nuevo'); reloj = T0;
  });
  await t.test('montaje y marca', async () => {
    const g = { id, version: 1, datos: jpg(1200000), mini: jpg(9000), fotoId: foto, lugar: 0 };
    await no(go('co', 'guardar_imagen', g), 'permission-denied'); await no(go('mk', 'guardar_imagen', Object.assign({}, g, { datos: Buffer.from('<svg onload=x>').toString('base64') })), 'invalid-argument');
    const p = (await go('mk', 'guardar_imagen', g)).pieza, mm = p.medios[0].slice(6, 33); assert.equal(p.version, 2); await no(go('mk', 'guardar_imagen', g), 'aborted');
    assert.equal((await go('mk', 'imagenes', { ids: [mm], mini: true })).imagenes[0].datos, jpg(9000)); assert.equal((await go('mk', 'imagenes', { ids: [mm] })).imagenes[0].datos, jpg(1200000));
    await no(go('mk', 'guardar_marca', { marca: {} }), 'permission-denied'); await no(go('dir', 'guardar_marca', { marca: { color: 'red' } }), 'invalid-argument');
    await go('dir', 'guardar_marca', { marca: { color: '#c5162e', pais: { GT: { pie: ['Empresa demo'], logo: jpg(900) } } } }); assert.equal((await go('mk', 'listar')).marca.pais.GT.pie[0], 'Empresa demo'); assert.equal((await r.collection('config').doc('marketing').get()).data().fotos.enabled, true, 'la marca no toca el interruptor');
  });
});
