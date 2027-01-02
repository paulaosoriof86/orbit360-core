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

const ESPERAN = ['alys_atencion', 'aurora', 'celia', 'claria', 'comunia', 'nexora', 'primia', 'savia', 'valia'];
test('catálogo: 36 especialidades, 27 trabajan y las demás dicen qué esperan', () => {
  assert.equal(C.CATALOGO.length, 36); assert.equal(new Set(C.CATALOGO.map(a => a.id)).size, 36);
  assert.deepEqual(C.CATALOGO.filter(a => a.estado !== 'activo').map(a => a.id).sort(), ESPERAN);
  for (const a of C.CATALOGO) { assert.ok(C.AREAS.some(x => x.id === a.area)); assert.ok(a.estado === 'activo' ? a.hace && a.limite : a.espera, a.id); }
});
test('la pantalla dibuja y busca para cada agente, sin repetir la lista de otro modo', () => {
  const fs = require('node:fs'), path = require('node:path'), w = { Orbit: {} }, lee = f => fs.readFileSync(path.join(__dirname, '../orbit360-platform', f), 'utf8');
  new Function('window', 'Orbit', lee('core/oficina-arte.js'))(w, w.Orbit); const A = w.Orbit.oficinaArte, ui = lee('modules/oficina.js'), vistos = new Set();
  for (const a of C.CATALOGO) { const f = A.figura(a.id); assert.match(f, /assets\/oficina\/figuras\.webp/); vistos.add(A.busto(a.id) + f); assert.ok(fs.existsSync(path.join(__dirname, '../orbit360-platform/assets/premium/v1', A.icono(a.id) + '.webp')), a.id); }
  assert.equal(vistos.size, 36, 'cada agente tiene su figura');
  // Las láminas están escritas con su ruta completa: el empaquetador solo lleva lo que ve así.
  for (const f of ['figuras', 'parpadeo', 'retratos', 'sala']) { const r = 'assets/oficina/' + f + '.webp'; assert.ok(lee('core/oficina-arte.js').includes("'" + r + "'")); assert.equal(fs.readFileSync(path.join(__dirname, '../orbit360-platform', r)).toString('latin1', 8, 12), 'WEBP'); }
  A.ponerFotos({ alys: 'data:image/jpeg;base64,/9j/AAAA', renata: 'javascript:alert(1)', otro: 'data:image/jpeg;base64,/9j/' }); assert.match(A.busto('alys'), /^<img/); assert.equal(A.foto('renata'), ''); assert.equal(A.foto('otro'), ''); A.ponerFotos({});
  for (const a of C.CATALOGO.filter(x => x.estado === 'activo' && !x.vivo && !x.servidor)) assert.match(ui, new RegExp('\\n    ' + a.id + ': (\\(|gestiones)|, ' + a.id + ': gestiones'), a.id);
  const idx = lee('index.html'); for (const f of ['styles/oficina.css?v=', 'core/oficina-arte.js?v=', 'modules/oficina.js?v=']) assert.ok(idx.includes(f), f);
  assert.doesNotMatch(ui + lee('core/oficina-arte.js'), /https?:\/\/(?!wa\.me|www\.w3\.org)/);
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

const ges = o => Object.assign({ id: 'g1', clienteId: 'c1', polizaId: 'p1', asesorId: 'a1', pais: 'GT', estado: 'En gestión', creado: '2027-01-01', titulo: 'Caso' }, o);
test('gestiones: cada una la lleva un solo agente y solo si está detenida', () => {
  const poliza = pol(), tipos = { amalia: {}, emilia: { workflowType: 'issuance_request', emissionStage: 'SOLICITADA' }, endora: { workflowType: 'endorsement_request', endorsementStage: 'SOLICITADO' }, insperia: { emissionStage: 'PENDIENTE_INSPECCION' }, cautelia: { requiereValidacion: true, validacionAlertas: ['documento_soporte_pendiente', 'codigo_interno_raro'] } };
  for (const [id, x] of Object.entries(tipos)) {
    for (const otro of Object.keys(tipos)) otro === id ? assert.match(corre(id, ges(x), { poliza }).texto, /\{nombre\}/) : no(otro, ges(x), { poliza }, /otro agente/);
    no(id, ges(Object.assign({}, x, { estado: 'Resuelta' })), { poliza }, /cerrada/); no(id, ges(Object.assign({}, x, { creado: HOY })), { poliza }, /hace poco/);
    assert.equal(corre(id, ges(Object.assign({}, x, { creado: HOY, vence: '2027-01-10' })), { poliza }).motivo, 'Venció el 10 de enero de 2027');
  }
  const t = corre('cautelia', ges(tipos.cautelia), { poliza }).texto; assert.match(t, /vincular el documento de soporte/); assert.doesNotMatch(t, /codigo|_/);
  assert.match(corre('endora', ges({ workflowType: 'endorsement_request', endorsementStage: 'APROBADO_PENDIENTE_APLICACION' }), { poliza }).texto, /falta aplicarlo/);
});
test('equipo: comercial, cotización y experiencia', () => {
  const n = o => Object.assign({ id: 'n1', nombre: 'Persona', etapa: 'Nuevo', creado: '2027-01-14', pais: 'GT', asesorId: 'a1', telefono: '50000000', producto: 'Autos' }, o);
  no('calia', n(), {}, /ya tiene los datos/); assert.match(corre('calia', n({ asesorId: '' })).texto, /asignar un asesor/); assert.match(corre('calia', n(), { coincidencias: { cliente: true } }).texto, /vincular el cliente/); no('calia', n({ etapa: 'Propuesta', asesorId: '' }), {}, /avanzó/);
  const pr = n({ etapa: 'Propuesta', aseguradoraId: 's1', primaEst: 100, moneda: 'GTQ', nroCotizacion: 'X' }); no('certia', pr, {}, /completos/); assert.match(corre('certia', Object.assign({}, pr, { nroCotizacion: '' })).motivo, /número de la cotización/);
  const a = { id: 's1', nombre: 'Aseguradora Uno', pais: 'GT', portales: [{ nombre: 'Emisión', estadoAcceso: 'Requiere actualización', usuario: 'NO-MOSTRAR', clave: 'NO-MOSTRAR' }] }; const p = corre('portia', a); assert.match(p.texto, /Emisión/); assert.doesNotMatch(JSON.stringify(p), /NO-MOSTRAR/); no('portia', Object.assign({}, a, { portales: [{ nombre: 'X', estadoAcceso: 'Acceso disponible', ultimaVerificacion: '2027-01-01' }] }), {}, /al día/);
  const emp = Object.assign({}, cli, { tipo: 'Jurídica' }), ps = [pol({ vigenciaFin: '2027-04-01' }), pol({ id: 'p9', vigenciaFin: '2027-08-01' })]; assert.match(corre('alianzia', emp, { polizasCliente: ps }).motivo, /^2 pólizas/); no('alianzia', cli, { polizasCliente: ps }, /no es una empresa/); no('alianzia', emp, { polizasCliente: ps.slice(1) }, /menos de dos/);
  const r = { id: 'r1', estado: 'Pagado', numero: 'R-1', bitacora: [{ t: 'Estado: Pagado', ts: '2027-01-10' }] }; assert.match(corre('vozia', r, { poliza: pol() }).texto, /ya figura como pagado/); no('vozia', Object.assign({}, r, { estado: 'En análisis' }), { poliza: pol() }, /no está pagado/);
});
test('equipo: cartera y finanzas no inventan montos', () => {
  const k = o => Object.assign({ id: 'k1', estado: 'Pagado', fechaPago: '2027-01-02', monto: 500, moneda: 'GTQ', clienteId: 'c1', polizaId: 'p1' }, o), cx = { polizas: [pol()] };
  assert.match(corre('concilia', k(), cx).texto, /Q500\.00, pagado el 2 de enero/); no('concilia', k({ conciliado: true }), cx, /conciliado/); no('concilia', k({ fechaPago: '2027-01-14' }), cx, /reciente/); assert.match(corre('concilia', k({ monto: null }), cx).texto, /monto por confirmar/);
  const m = o => Object.assign({ id: 'm1', periodo: '2026-11', monto: 100, moneda: 'GTQ', estado: 'Devengada' }, o); assert.match(corre('causia', [m(), m({ id: 'm2', periodo: '2026-12', moneda: 'USD' })]).texto, /Q100\.00 y US\$100\.00/); no('causia', m({ periodo: '2027-01' }), {}, /mes en curso/); no('causia', m({ estado: 'Liquidada' }), {}, /liquidada/);
  const f = o => Object.assign({ id: 'f1', tipo: 'egreso', categoria: 'Comisiones asesores', estado: 'Pendiente', pendiente: 80, moneda: 'GTQ', periodo: '2026-12' }, o), asesor = { id: 'a1', nombre: 'Persona Asesora' };
  assert.match(corre('livia', f(), { asesor }).texto, /Q80\.00/); no('livia', f({ pagada: true }), { asesor }, /pagada/); no('tesora', f(), {}, /cerrada/); assert.match(corre('tesora', f({ categoria: 'Renta', concepto: 'Renta' })).texto, /Por pagar: Q80\.00/); no('tesora', f({ categoria: 'Renta', periodo: '2027-01' }), {}, /mes en curso/);
  const q = { id: 'q1', fechaCorte: '2026-11-30' }; assert.match(corre('custodia', q, { ultimoCorte: '2026-11-30' }).texto, /30 de noviembre/); no('custodia', q, { ultimoCorte: '2027-01-10' }, /al día/);
});
test('equipo: expediente, integridad, marketing y accesos', () => {
  const nueva = pol({ vigenciaInicio: '2026-12-20' }); assert.match(corre('docelia', nueva).texto, /Completa el expediente/); no('docelia', nueva, { cliente: Object.assign({}, cli, { documentos: [{ nombre: 'Póliza', polizaId: 'p1' }] }) }, /ya tiene documentos/); no('docelia', pol(), {}, /60 días/);
  no('vigilia', pol(), {}, /completos/); assert.match(corre('vigilia', pol({ vigenciaFin: '2027-01-01' })).texto, /venció el 1 de enero/); no('vigilia', pol({ vigenciaFin: '2027-01-01' }), { sucesoras: ['p2'] }, /completos/); assert.match(corre('vigilia', pol({ moneda: '' })).motivo, /moneda/);
  const z = { id: 'z1', titulo: 'Pieza', fecha: '2027-01-17', estado: 'por_aprobar' }; assert.match(corre('lumina', z, { faltantes: () => ['la imagen'] }).texto, /- la imagen/); no('lumina', Object.assign({}, z, { estado: 'programada' }), { faltantes: () => [] }, /aprobada/);
  assert.match(corre('metria', [{ id: 'n', creado: '2026-12-03', canal: 'Referido', etapa: 'Emitido' }, { id: 'o', creado: '2026-12-04', etapa: 'Nuevo' }]).texto, /- Referido: 1, 1 ganada\n- Sin canal registrado: 1, 0 ganadas/);
  const u = { id: 'u', status: 'active', roles: ['Asesor'], countries: ['GT'], nombre: 'Persona', claveTemporal: 'NO-MOSTRAR' }, s = corre('seguria', u); assert.match(s.texto, /no está vinculada/); assert.doesNotMatch(JSON.stringify(s), /NO-MOSTRAR/); no('seguria', Object.assign({}, u, { status: 'suspended' }), {}, /no está activa/); no('seguria', Object.assign({}, u, { advisorId: 'a1' }), { asesor: { id: 'a1', nombre: 'Persona' } }, /en orden/);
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
  await t.test('equipo interno: rol, país, otra empresa, recorrido y tareas', async () => {
    await Promise.all([m('fin', ['Finanzas']), m('mkt', ['Marketing']), m('sin', ['Asesor'], { nombre: 'Cuenta Nueva' }), pon('asesores', { id: 'a1', nombre: 'Persona Asesora', pais: 'GT' }),
      pon('gestiones', ges()), pon('gestiones', ges({ id: 'g2', clienteId: 'c2', polizaId: 'p2', asesorId: 'a2', pais: 'CO' })), pon('gestiones', ges({ id: 'gz', tenantId: 'otra' })), pon('gestiones', ges({ id: 'g3', pais: '' })),
      pon('comisiones', { id: 'm1', aseguradoraId: 's1', pais: 'GT', periodo: '2026-11', monto: 100, moneda: 'GTQ', estado: 'Devengada' }), pon('finmovs', { id: 'f1', tipo: 'egreso', categoria: 'Comisiones asesores', asesorId: 'a1', pais: 'GT', estado: 'Pendiente', pendiente: 80, moneda: 'GTQ', periodo: '2026-12' }),
      pon('negocios', { id: 'n1', nombre: 'Prospecto', etapa: 'Nuevo', creado: '2026-12-10', canal: 'Web', pais: 'GT', asesorId: 'a1', telefono: '5' }),
      r.collection('marketingPieces').doc('z1').set({ titulo: 'Pieza', fecha: '2027-01-17', estado: 'por_aprobar', pais: 'GT' }), r.collection('marketingPieces').doc('z2').set({ titulo: 'Pieza CO', fecha: '2027-01-17', estado: 'borrador', pais: 'CO' })]);
    const g = ['g1', 'g2', 'gz', 'g3'].map(x => ({ ids: [x] })); assert.equal((await preparar('ase', 'amalia', g)).created, 2, 'el asesor solo lo suyo; el país sale de la póliza'); assert.equal((await preparar('dir', 'amalia', g)).created, 1);
    for (const [u, a] of [['ase', 'causia'], ['ope', 'livia'], ['mkt', 'seguria'], ['fin', 'seguria'], ['fin', 'lumina'], ['ase', 'metria']]) await falla(preparar(u, a, []), 'permission-denied');
    assert.equal((await preparar('fin', 'causia', [{ cliente: 's1', ids: ['m1'] }])).created, 1); assert.equal((await preparar('fin', 'livia', [{ cliente: 'a1', ids: ['f1'] }])).created, 1);
    assert.equal((await preparar('dgt', 'lumina', [{ ids: ['z2'] }])).created, 1, 'Guatemala no prepara Colombia, aunque la pantalla lo pida'); assert.equal((await preparar('dir', 'lumina', [])).created, 1); assert.equal((await preparar('dir', 'metria', [])).created, 1); assert.ok((await preparar('dir', 'seguria', [])).created >= 1);
    const todo = (await go('dir', 'ver')).borradores, tarea = todo.find(b => b.agente === 'causia'); assert.equal(tarea.para.type, 'equipo'); assert.ok(!(await go('ase', 'ver')).borradores.some(b => ['causia', 'livia', 'lumina', 'seguria', 'metria'].includes(b.agente)), 'un asesor no ve finanzas, marketing ni accesos');
    await falla(go('ase', 'rastro', { id: tarea.id }), 'not-found'); const ap = (await go('dir', 'decidir', { id: tarea.id, decision: 'approve', version: tarea.version })).borrador; await go('fin', 'enviado', { id: tarea.id, version: ap.version });
    assert.deepEqual((await go('fin', 'rastro', { id: tarea.id })).rastro.map(e => e.accion), ['prepared', 'approved', 'used']);
    for (const [c, id, k, v] of [['comisiones', 'm1', 'estado', 'Devengada'], ['finmovs', 'f1', 'estado', 'Pendiente'], ['gestiones', 'g1', 'estado', 'En gestión']]) assert.equal((await r.collection('data').doc(c).collection('items').doc(id).get()).data()[k], v, 'nunca cambia el registro');
    await Promise.all(Array.from({ length: 18 }, (_, i) => pon('gestiones', ges({ id: 'h' + i })))); const x = await preparar('dir', 'amalia', Array.from({ length: 18 }, (_, i) => ({ ids: ['h' + i] }))); assert.equal(x.created, 12); assert.equal(x.esperan, 6);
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
  await t.test('retratos: solo Dirección, con aceptación, y quitarla borra la foto', async () => {
    const jpg = n => 'data:image/jpeg;base64,' + Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(n)]).toString('base64'), pone = (u, x) => go(u, 'retrato', Object.assign({ agente: 'renata', imagen: jpg(3000), persona: 'Persona De Ejemplo', acepta: true }, x));
    assert.deepEqual((await go('dir', 'ver')).retratos, {}); await falla(pone('ase'), 'permission-denied'); await falla(pone('dir', { acepta: false }), 'failed-precondition'); await falla(pone('dir', { persona: ' ' }), 'failed-precondition'); await falla(pone('dir', { agente: 'nadie' }), 'invalid-argument');
    for (const imagen of ['', 'https://ejemplo.test/a.jpg', 'data:image/svg+xml;base64,AAAA', 'data:image/jpeg;base64,AAAAAAAA', jpg(150001), jpg(400000)]) await falla(pone('dir', { imagen }), 'invalid-argument');
    const p = await pone('dir'); assert.deepEqual(Object.keys(p.retratos), ['renata']); assert.equal((await go('ase', 'retratos')).retratos.renata, jpg(3000)); assert.equal((await go('dir', 'ver')).encendida, true, 'no toca el encendido');
    assert.equal((await r.collection('agentPortraits').doc('renata').get()).data().consent, true); await falla(go('ase', 'retrato', { agente: 'renata', quitar: true }), 'permission-denied');
    assert.deepEqual((await go('dir', 'retrato', { agente: 'renata', quitar: true })).retratos, {}); assert.equal((await r.collection('agentPortraits').doc('renata').get()).exists, false); assert.deepEqual((await go('ase', 'retratos')).retratos, {});
  });
  await t.test('un borrador vencido no se aprueba y apagar cierra todo', async () => {
    const b = await ver('p2'); reloj = '2027-02-20T15:00:00.000Z'; assert.equal((await ver('p2')).estado, 'expired'); await falla(go('dir', 'decidir', { id: b.id, decision: 'approve', version: b.version }), 'failed-precondition'); reloj = AHORA;
    await go('dir', 'encender', { encendida: false }); assert.equal((await go('dir', 'ver')).borradores.length, 0); await falla(go('dir', 'decidir', { id: b.id, decision: 'approve', version: b.version }), 'failed-precondition');
  });
});
