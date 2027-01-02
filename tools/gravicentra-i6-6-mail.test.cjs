'use strict';
// node --test tools/gravicentra-i6-6-mail.test.cjs
// Con FIRESTORE_EMULATOR_HOST también se prueba el servicio contra Firestore.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const C = require('../functions/mail-contract');
const M = require('../orbit360-platform/core/correo.js');

test('direcciones y servidores: solo nombres públicos', () => {
  assert.equal(C.correo(' Ana.Paz@Demo.Example.com '), 'ana.paz@demo.example.com');
  for (const x of ['', 'ana', 'ana@', 'a b@demo.com', 'ana@demo', 'ana@demo.com\r\nX']) assert.throws(() => C.correo(x), C.Rechazo, x);
  for (const x of ['localhost', '127.0.0.1', 'mail', 'http://mail.demo.com', 'mail.demo.com/x']) assert.throws(() => C.servidor(x), C.Rechazo, x);
  for (const x of ['127.0.0.1', '10.1.1.1', '169.254.169.254', '::1', 'fd00::1', '::ffff:10.0.0.1']) assert.equal(C.ipPublica(x), false, x);
  assert.equal(C.ipPublica('8.8.8.8'), true);
});
test('el HTML queda en texto, sin código ni estilos', () => {
  assert.equal(C.limpio(C.deHtml('<style>a{}</style><p>Hola&nbsp;Jos&eacute; &#169;</p><script>malo()</script><div>Adi&oacute;s &lt;b&gt;</div>')), 'Hola José ©\nAdiós <b>');
});
test('reconoce a qué ficha pertenece un correo solo cuando es inequívoco', () => {
  const S = { clientes: [{ id: 'c1', email: 'Jose@Cliente.com', nombre: 'José' }, { id: 'c2', email: 'doble@x.com' }, { id: 'c3', correo: 'doble@x.com' }], polizas: [{ id: 'p1', numero: 'AUT-123456', clienteId: 'c1' }, { id: 'p2', numero: '12' }, { id: 'p3', numero: '900900900' }, { id: 'p4', numero: '900900900' }], reclamos: [{ id: 'r1', numero: 'SIN-2026-77', polizaId: 'p1', clienteId: 'c1' }] };
  const i = M.indice(S), de = (x) => M.sugerir(Object.assign({ carpeta: 'recibidos', de: '', para: [], asunto: '' }, x), i);
  assert.deepEqual(de({ de: 'jose@cliente.com' }), { tipo: 'cliente', entidadId: 'c1' });
  assert.deepEqual(de({ de: 'emision@aseguradora.com', asunto: 'RE: Póliza aut 123456 emitida' }), { tipo: 'poliza', entidadId: 'p1' });
  assert.deepEqual(de({ de: 'jose@cliente.com', asunto: 'Reclamo SIN-2026-77 y póliza AUT-123456' }), { tipo: 'reclamo', entidadId: 'r1' });
  assert.deepEqual(de({ carpeta: 'enviados', de: 'yo@a.com', para: ['jose@cliente.com'] }), { tipo: 'cliente', entidadId: 'c1' });
  for (const x of [{ de: 'doble@x.com' }, { asunto: 'Póliza 12' }, { asunto: 'Póliza 900900900' }, { asunto: 'AUT-1234567' }, { carpeta: 'enviados', de: 'yo@a.com', para: ['jose@cliente.com', 'doble@x.com', 'otro@y.com'] }]) assert.equal(de(x), null, JSON.stringify(x));
  // Un número de póliza ajeno al cliente que escribe no decide nada por sí solo.
  assert.deepEqual(M.sugerir({ carpeta: 'recibidos', de: 'otra@c.com', para: [], asunto: 'AUT-123456' }, M.indice(Object.assign({}, S, { clientes: S.clientes.concat({ id: 'c9', email: 'otra@c.com' }) }))), { tipo: 'cliente', entidadId: 'c9' });
});

test('destinatarios: acepta nombres, quita repetidos y rechaza lo que no es una dirección', () => {
  assert.deepEqual(C.direcciones('José <Jose@c.com>; ana@c.com,\njose@c.com'), ['jose@c.com', 'ana@c.com']);
  assert.throws(() => C.direcciones('jose@c.com, pendiente'), C.Rechazo);
});

const LOGO = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
test('firma: solo datos sueltos, sin código y con imagen verdadera', () => {
  const f = C.firma({ activa: true, nombre: ' Ana <b> ', despedida: 'Cordialmente,', web: 'www.demo.com', lineas: ['Uno', ''], logo: LOGO, otro: 1 });
  assert.deepEqual([f.nombre, f.lineas, f.otro, f.soloImagen], ['Ana <b>', ['Uno'], undefined, false]);
  for (const x of [{ activa: true }, { activa: true, nombre: 'A', web: 'javascript:x' }, { nombre: 'A', logo: 'data:image/svg+xml;base64,AAAA' }, { nombre: 'A', logo: 'data:image/png;base64,AAAA' }, { nombre: 'A', soloImagen: true }]) assert.throws(() => C.firma(x), C.Rechazo, JSON.stringify(x));
  const c = C.cuerpos({ texto: 'Hola <script>\nAdiós', de: 'ana@demo.com', firma: f, cita: C.cita({ de: 'j@c.com', deNombre: 'José', para: ['ana@demo.com'], asunto: 'Tema', fecha: '2027-01-02T15:00:00Z', cuerpo: '<img src=x>' }) });
  assert.ok(!/<script|<img src=x|Ana <b>/.test(c.html)); assert.match(c.html, /cid:firma-logo/); assert.match(c.texto, /Hola[\s\S]*Cordialmente,[\s\S]*De: José <j@c\.com>[\s\S]*<img src=x>/); assert.equal(c.logo.tipo, 'image/png');
  assert.ok(!C.cuerpos({ texto: 'Hola', de: 'ana@demo.com', firma: C.firma({ activa: true, soloImagen: true, nombre: 'Ana', logo: LOGO }) }).html.includes('<b>Ana</b>'));
});
test('el correo sale con texto, diseño, logo dentro del mensaje y archivos aparte', { skip: !fs.existsSync(path.join(__dirname, '../functions/node_modules/nodemailer')) }, async () => {
  const cu = C.cuerpos({ texto: 'Hola', de: 'ana@demo.com', firma: C.firma({ activa: true, nombre: 'Ana', logo: LOGO }) });
  const { raw } = await require('../functions/mail-smtp').componer({ de: 'ana@demo.com', nombre: 'Ana', para: ['j@c.com'], asunto: 'Hola', cuerpo: cu.texto, html: cu.html, logo: cu.logo, messageId: '<a@demo.com>', adjuntos: [{ nombre: 'a.txt', tipo: 'text/plain', datos: Buffer.from('x') }] }), t = raw.toString();
  assert.deepEqual(t.match(/multipart\/\w+/g), ['multipart/mixed', 'multipart/alternative', 'multipart/related']); assert.match(t, /Content-Id: <firma-logo>/i); assert.match(t, /Content-Disposition: inline/); assert.match(t, /Content-Disposition: attachment; filename=a\.txt/);
});
test('las imágenes de dentro del mensaje se reconocen por su identificador', () => {
  const p = C.partes({ childNodes: [{ type: 'text/html', part: '1' }, { type: 'image/png', part: '2', id: '<x@y>', disposition: 'inline', size: 5 }, { type: 'image/png', part: '3', id: '<z>', disposition: 'attachment', dispositionParameters: { filename: 'foto.png' } }, { type: 'image/svg+xml', part: '4', id: '<s>' }] });
  assert.deepEqual(p.imagenes, [{ parte: '2', cid: 'x@y', tipo: 'image/png', bytes: 5 }]); assert.deepEqual(p.adjuntos.map(a => a.nombre), ['foto.png']);
});

const emu = process.env.FIRESTORE_EMULATOR_HOST;
test('servicio: cada buzón es de su dueño y la ficha ve solo lo vinculado', { skip: !emu }, async () => {
  process.env.GCLOUD_PROJECT = process.env.GCLOUD_PROJECT || 'demo-mail';
  const { __crearServicio, __crearFichas } = require('../functions/mail-domain'), { getFirestore } = require('../functions/node_modules/firebase-admin/lib/firestore/index.js');
  const P = require('../functions/product-operational-domain').__productOperationalDomain, db = getFirestore(), t = 'demo_' + Date.now(), T = db.collection('tenants').doc(t);
  const miembro = (uid, rol, advisorId, extra) => T.collection('members').doc(uid).set(Object.assign({ tenantId: t, status: 'active', roles: [rol], countries: ['GT'], advisorId }, extra));
  await Promise.all([miembro('dir', 'Direccion', 'a0'), miembro('ana', 'Asesor', 'a1'), miembro('beto', 'Asesor', 'a2'), miembro('baja', 'Asesor', 'a3', { status: 'inactive' }),
    P.canonicalRef(t, 'clientes', 'c1').set({ nombre: 'José', email: 'jose@cliente.com', asesorId: 'a1', pais: 'GT' }), P.canonicalRef(t, 'polizas', 'p1').set({ numero: 'AUT-123456', clienteId: 'c1', asesorId: 'a1', pais: 'GT' })]);
  const secretos = new Map(), buzones = { 'ana@demo.com': { recibidos: [], enviados: [] }, 'dir@demo.com': { recibidos: [], enviados: [] } }; let abiertas = 0, reloj = Date.now(), salida = 'aceptado', sinCopia = false, conArchivo = false; const copias = [], salidos = [];
  const msg = (uid, de, asunto, cuerpo) => ({ uid, envelope: { messageId: '<' + uid + asunto + '>', from: [{ address: de, name: de }], to: [{ address: 'ana@demo.com' }], subject: asunto, date: new Date() }, flags: new Set(), internalDate: new Date(reloj + uid), bodyStructure: { type: 'text/plain' }, cuerpo });
  const abrirBuzon = async ({ correo, clave, host }) => {
    abiertas++; if (clave !== 'buena') throw new C.Rechazo('CLAVE_RECHAZADA', 'no'); assert.equal(host, 'mail.demo.com');
    return { carpetas: async () => ({ recibidos: 'recibidos', enviados: 'enviados' }), nuevos: async (r, o) => { const u = buzones[correo][r].filter(m => m.uid > o.ultimoUid), v = u.slice(0, o.limite); return { uidValidity: '7', ultimoUid: v.length ? v[v.length - 1].uid : o.ultimoUid, quedan: u.length - v.length, mensajes: v }; }, parte: async () => conArchivo ? { datos: Buffer.from('%PDF') } : null, diseno: async () => ({ html: '<p>x</p>', usadas: [] }), guardarEnviado: async (r, raw, id) => { if (sinCopia) throw new Error('x'); copias.push(id); }, cerrar: async () => {} };
  };
  const smtp = { comprobar: async c => { assert.equal(c.host, 'mail.demo.com'); if (c.correo === 'dir@demo.com') throw new C.Rechazo('SERVIDOR_NO_RESPONDE', 'no'); }, componer: async m => ({ raw: 'raw', sobre: m }), enviar: async (c, m) => { salidos.push(m.sobre); if (salida === 'rechazo') throw new C.Rechazo('NO_ACEPTADO', 'El servidor no aceptó el correo.'); if (salida === 'roto') throw new Error('zas'); return { estado: salida, rechazados: [] }; } };
  const f = __crearServicio({ db, abrirBuzon, smtp, fichas: __crearFichas(), boveda: { leer: async n => secretos.get(n) || null, guardar: async (n, v) => { secretos.set(n, v); }, borrar: async n => { secretos.delete(n); } }, ahora: () => reloj });
  const pide = (uid, rol, accion, d) => f({ auth: uid && { uid }, data: Object.assign({ tenantId: t, activeRole: rol, accion }, d) }), ana = (a, d) => pide('ana', 'Asesor', a, d), dir = (a, d) => pide('dir', 'Direccion', a, d), beto = (a, d) => pide('beto', 'Asesor', a, d);
  const falla = (p, re) => assert.rejects(p, e => re.test(e.code + ' ' + ((e.details || {}).code || '') + ' ' + e.message) || assert.fail(e.stack));

  await falla(pide(null, 'Asesor', 'estado'), /unauthenticated/); await falla(pide('baja', 'Asesor', 'estado'), /permission-denied/); await falla(ana('constructor'), /invalid-argument/);
  await falla(ana('conectar', { cuenta: 'ana@demo.com', clave: 'buena' }), /FALTA_SERVIDOR/); await falla(ana('conectar', { cuenta: 'ana@demo.com', clave: 'buena', servidor: 'mail.demo.com' }), /permission-denied/);
  await dir('conectar', { cuenta: 'dir@demo.com', clave: 'buena', servidor: 'mail.demo.com' });
  for (let i = 0; i < 5; i++) await falla(ana('conectar', { cuenta: 'ana@demo.com', clave: 'mala' }), /CLAVE_RECHAZADA/);
  const n = abiertas; await falla(ana('conectar', { cuenta: 'ana@demo.com', clave: 'buena' }), /ESPERA/); assert.equal(abiertas, n, 'la pausa no toca el servidor');
  reloj += 16 * 60000; await ana('conectar', { cuenta: 'ana@demo.com', clave: 'buena' });
  const guardado = JSON.stringify((await T.collection('mailboxes').doc('ana').get()).data()); assert.ok(!guardado.includes('buena'), 'la clave no queda en la base');

  for (let i = 1; i <= 45; i++) buzones['ana@demo.com'].recibidos.push(msg(i, i === 1 ? 'jose@cliente.com' : 'otro' + i + '@x.com', 'A' + i, 'cuerpo ' + i));
  const r1 = await ana('sincronizar'); assert.equal(r1.nuevos.length, 40); assert.equal(r1.quedan, 5); const r2 = await ana('sincronizar'); assert.equal(r2.nuevos.length, 5); assert.equal((await ana('sincronizar')).nuevos.length, 0);
  let e = await ana('estado'); assert.equal(e.mensajes.length, 45); assert.equal(e.mensajes[0].cuerpo, undefined); assert.ok(!JSON.stringify(e).includes('buena'));
  const m1 = r1.nuevos.find(m => m.asunto === 'A1'), m2 = r1.nuevos.find(m => m.asunto === 'A2');
  assert.equal((await dir('estado')).mensajes.length, 0, 'ni Dirección ve la bandeja ajena'); await falla(dir('leer', { id: m1.id }), /not-found/);
  assert.equal((await ana('leer', { id: m1.id })).mensaje.cuerpo, 'cuerpo 1');

  const v = await ana('vincular', { items: [{ id: m1.id, tipo: 'cliente', entidadId: 'c1', auto: true }, { id: m2.id, tipo: 'poliza', entidadId: 'p1' }] }); assert.equal(v.mensajes.length, 2); assert.equal(v.mensajes[1].vinculo.clienteId, 'c1');
  const c = await dir('deFicha', { tipo: 'cliente', entidadId: 'c1' }); assert.deepEqual(c.correos.map(x => x.asunto).sort(), ['A1', 'A2']); assert.equal((await dir('deFicha', { tipo: 'poliza', entidadId: 'p1' })).correos.length, 1);
  await falla(beto('deFicha', { tipo: 'cliente', entidadId: 'c1' }), /permission-denied/); await falla(ana('vincular', { items: [{ id: m2.id, tipo: 'cliente', entidadId: 'nadie' }] }), /not-found/);
  await ana('vincular', { items: [{ id: m1.id }] }); await ana('vincular', { items: [{ id: m1.id, tipo: 'cliente', entidadId: 'c1', auto: true }] });
  assert.equal((await dir('deFicha', { tipo: 'cliente', entidadId: 'c1' })).correos.length, 1, 'lo que se quitó a mano no vuelve solo');
  await ana('vincular', { items: [{ id: m2.id, tipo: 'cliente', entidadId: 'c1' }] }); assert.equal((await dir('deFicha', { tipo: 'poliza', entidadId: 'p1' })).correos.length, 0, 'cambiar de ficha no deja copias');

  // Envío: una sola vez, desde la cuenta propia, y el resultado dice lo que se sabe.
  const env = (n, x) => Object.assign({ envio: 'envio-de-prueba-' + n, para: 'jose@cliente.com', asunto: 'Hola', cuerpo: 'Texto' }, x);
  assert.equal((await ana('estado')).puedeEnviar, true); e = await dir('estado'); assert.equal(e.conectado, true); assert.equal(e.puedeEnviar, false); assert.match(e.motivoEnvio, /salida/);
  const dobles = await Promise.all([1, 1, 1].map(n => ana('enviar', env(n, { responde: m2.id, de: 'otra@x.com' })))); assert.equal(salidos.length, 1); assert.equal(salidos[0].de, 'ana@demo.com'); assert.equal(salidos[0].enRespuestaA, '<2A2>');
  const hecho = dobles.find(x => !x.repetido); assert.equal(hecho.estado, 'enviado'); assert.equal(hecho.mensaje.vinculo.id, 'c1', 'la respuesta hereda la ficha'); assert.equal(copias.length, 1); assert.equal((await ana('enviar', env(1))).estado, 'enviado'); assert.equal(salidos.length, 1);
  buzones['ana@demo.com'].enviados.push(Object.assign(msg(1, 'ana@demo.com', 'Hola', 'Texto'), { envelope: { messageId: salidos[0].messageId, from: [{ address: 'ana@demo.com' }], to: [{ address: 'jose@cliente.com' }], subject: 'Hola', date: new Date() } }));
  assert.equal((await ana('sincronizar')).nuevos.length, 0, 'la copia del buzón no duplica el enviado'); assert.ok((await dir('deFicha', { tipo: 'cliente', entidadId: 'c1' })).correos.some(x => x.direccion === 'saliente'));
  sinCopia = true; const sc = await ana('enviar', env(2)); assert.equal(sc.estado, 'enviado'); assert.deepEqual(sc.avisos, ['copia']);
  salida = 'rechazo'; await falla(ana('enviar', env(3)), /NO_ACEPTADO/); assert.equal((await ana('enviar', env(3))).estado, 'no_enviado');
  for (const [n, s] of [[4, 'incierto'], [5, 'roto']]) { salida = s; assert.equal((await ana('enviar', env(n))).estado, 'incierto'); }
  const k = salidos.length; assert.equal((await ana('enviar', env(4))).estado, 'incierto'); assert.equal(salidos.length, k, 'lo dudoso no se repite');
  assert.equal((await ana('estado')).sinConfirmar.length, 2); await ana('revisado', { envio: env(4).envio }); assert.equal((await ana('estado')).sinConfirmar.length, 1); salida = 'aceptado';
  await falla(ana('enviar', env(6, { para: '' })), /SIN_DESTINATARIO/); await falla(ana('enviar', env(6, { para: Array.from({ length: 21 }, (_, i) => 'a' + i + '@x.com').join(',') })), /MUCHOS/); await falla(ana('enviar', env(6, { vinculo: { tipo: 'cliente', id: 'nadie' } })), /not-found/); await falla(ana('enviar', env(6, { adjuntos: [{ nombre: 'a', base64: '' }] })), /ADJUNTOS/); await falla(beto('enviar', env(6)), /SIN_CONECTAR/);
  await T.collection('mailboxes').doc('ana').set({ enviosDia: { dia: new Date(reloj).toISOString().slice(0, 10), n: 150 } }, { merge: true }); await falla(ana('enviar', env(7)), /LIMITE_DIARIO/); assert.equal(salidos.length, k);

  // Firma y reenvío: la firma es de cada persona y los archivos originales van completos o no sale nada.
  await T.collection('mailboxes').doc('ana').set({ enviosDia: { dia: '', n: 0 } }, { merge: true });
  await falla(ana('guardarFirma', { firma: { activa: true } }), /FIRMA/); await ana('guardarFirma', { firma: { activa: true, nombre: 'Ana Firma', logo: LOGO } }); assert.equal((await ana('estado')).firma.nombre, 'Ana Firma'); assert.equal((await dir('estado')).firma, null, 'nadie ve la firma ajena');
  await ana('enviar', env(8, { responde: m1.id, conCita: true })); let u = salidos[salidos.length - 1]; assert.match(u.cuerpo, /^Texto[\s\S]*Ana Firma[\s\S]*cuerpo 1/); assert.match(u.html, /Ana Firma/); assert.ok(u.logo);
  const sf = await ana('enviar', env(9, { firma: false })); u = salidos[salidos.length - 1]; assert.ok(!/Ana Firma/.test(u.cuerpo + u.html)); assert.equal(sf.mensaje.extracto, 'Texto');
  await T.collection('mailboxes').doc('ana').collection('messages').doc(m1.id).set({ adjuntos: [{ parte: '2', nombre: 'p.pdf', tipo: 'application/pdf', bytes: 4 }] }, { merge: true });
  const j = salidos.length; await falla(ana('enviar', env(10, { reenvia: m1.id })), /ADJUNTOS/); assert.equal(salidos.length, j, 'sin el archivo original no sale'); conArchivo = true;
  await ana('enviar', env(11, { reenvia: m1.id })); u = salidos[salidos.length - 1]; assert.deepEqual(u.adjuntos.map(a => a.nombre), ['p.pdf']); assert.match(u.cuerpo, /Asunto: A1/); await ana('enviar', env(12, { reenvia: m1.id, sinPartes: ['2'] })); assert.equal(salidos[salidos.length - 1].adjuntos.length, 0);
  await falla(ana('enviar', env(13, { reenvia: 'f'.repeat(40) })), /not-found/); assert.equal((await ana('diseno', { id: m1.id })).html, '<p>x</p>'); await falla(dir('diseno', { id: m1.id }), /not-found/);

  const b = await beto('preparar', { items: [{ para: 'x@y.com', asunto: 'Hola', cuerpo: 'Texto' }] }); e = await beto('estado'); assert.equal(e.preparados.length, 1); assert.equal(e.conectado, false); await beto('descartar', { id: b.preparados[0].id }); assert.equal((await beto('estado')).preparados.length, 0);
  await ana('desconectar'); e = await ana('estado'); assert.equal(e.mensajes.length, 0); assert.equal(e.conectado, false); assert.equal(secretos.size, 1); assert.equal((await dir('deFicha', { tipo: 'cliente', entidadId: 'c1' })).correos.length, 2, 'el expediente conserva lo vinculado');
  await falla(ana('sincronizar'), /SIN_CONECTAR/);
});
