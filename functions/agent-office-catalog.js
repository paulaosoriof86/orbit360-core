'use strict';
// Gravicentra Insurance · catálogo de la Oficina y trabajo de cada agente.
// Módulo puro, sin nombres de personas en los textos: llevan {nombre} y la pantalla lo pone.
// Recibe los registros ya leídos por el servidor y devuelve un
// borrador o el motivo por el que no corresponde. No lee, no guarda y no envía.
// «activo» trabaja hoy; «previsto» está en el diseño y espera una conexión.
// Los agentes que preparan tareas internas están en agent-office-team.js.

const AREAS = Object.freeze([
  ['direccion', 'Dirección y gobierno'], ['administracion', 'Administración gerencial'], ['marketing', 'Marketing'], ['comercial', 'Comercial'],
  ['cotizacion', 'Cotización inteligente'], ['operacion', 'Operación aseguradora'], ['cartera', 'Cartera y finanzas'],
  ['conocimiento', 'Documentos y conocimiento'], ['tecnologia', 'Datos, seguridad y tecnología'], ['experiencia', 'Experiencia y continuidad']
].map(([id, nombre]) => Object.freeze({ id, nombre })));

// Los que todavía no trabajan, con lo que les falta. [id, nombre, especialidad, qué espera]
const PREVISTOS = {
  administracion: [['celia', 'Celia', 'Correspondencia y bandejas', 'Trabajará cuando el correo esté conectado']],
  marketing: [['aurora', 'Aurora', 'Inteligencia de mercado', 'Necesita fuentes de mercado e IA'], ['comunia', 'Comunia', 'Comunidad e interacciones', 'Trabajará cuando las redes estén conectadas']],
  comercial: [['alys_atencion', 'Alys Atención', 'Recepción en la web', 'Necesita conectar la página web con Leads']],
  cotizacion: [['primia', 'Prímia', 'Tarifas de las aseguradoras', 'Espera las tarifas de las aseguradoras'], ['valia', 'Valia', 'Lectura de cotizaciones oficiales', 'Necesita IA para leer documentos'], ['claria', 'Claria', 'Comparativo y explicación', 'Espera el cotizador y el comparativo']],
  conocimiento: [['savia', 'Savia', 'Procedimientos y formación', 'Espera los procedimientos aprobados']],
  tecnologia: [['nexora', 'Nexora', 'Integraciones', 'Espera las conexiones con otros servicios']]
};
// Trabajan con la bandeja, no con registros: ordenan lo pendiente y muestran el recorrido de cada borrador.
const VIVOS = {
  alys: { nombre: 'Alys Dirección', area: 'direccion', especialidad: 'Prioridades y excepciones', hace: 'Reúne lo que prepararon los demás agentes y pone primero lo más urgente.', limite: 'No aprueba ni descarta: Dirección decide.' },
  trazia: { nombre: 'Trazia', area: 'tecnologia', especialidad: 'Evidencia de cada ejecución', hace: 'Guarda quién preparó, aprobó, descartó o envió cada borrador, y cuándo.', limite: 'No cambia ni borra el historial.' }
};

/* ---- utilidades ---- */
const text = (v, m = 200) => String(v == null ? '' : v).replace(/[\u0000-\u001f]+/g, ' ').trim().slice(0, m);
const norm = v => text(v).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
function fecha(v) {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?=$|[Tt ])/.exec(text(v)); if (!m) return '';
  const d = new Date(m[0].slice(0, 10) + 'T00:00:00Z'), s = m[0].slice(0, 10);
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === s ? s : '';
}
const dias = (desde, hasta) => Math.round((Date.parse(hasta) - Date.parse(desde)) / 864e5);
const enLetras = f => Number(f.slice(8)) + ' de ' + MESES[Number(f.slice(5, 7)) - 1] + ' de ' + f.slice(0, 4);
// Guatemala no cambia de hora (UTC-6); Colombia tampoco (UTC-5).
const hoyEn = (pais, iso) => new Date(Date.parse(iso) - (pais === 'CO' ? 5 : 6) * 36e5).toISOString().slice(0, 10);
const finDelDia = (f, pais) => new Date(Date.parse(f) + 864e5 + (pais === 'CO' ? 5 : 6) * 36e5).toISOString();
const paisDe = r => { const p = text(r && (r.pais || r.country), 8).toUpperCase(); return p === 'GT' || p === 'CO' ? p : ''; };
class NoCorresponde extends Error { constructor(m) { super(m); this.code = 'NO_CORRESPONDE'; } }
const exigir = (ok, m) => { if (!ok) throw new NoCorresponde(m); };
function nombreDe(c) {
  const n = text(c && (c.nombre || c.nombreCompleto || c.razonSocial), 120).replace(/[{}]/g, '').replace(/\s+/g, ' ');
  // Un nombre importado en mayúsculas se escribe como se saluda a una persona; las empresas se dejan igual.
  return n && n === n.toUpperCase() && /^[\p{L} ]+$/u.test(n) && !/\b(SA|SAS|LTDA|CIA|SRL|SOCIEDAD|EMPRESA|COMERCIAL|GRUPO)\b/.test(n) ? n.toLowerCase().replace(/(^| )\p{L}/gu, x => x.toUpperCase()).replace(/ (De|Del|La|Las|Los|Y)(?= )/g, x => x.toLowerCase()) : n;
}
const esPrueba = r => !!r && (r.__syntheticQa === true || r.syntheticQa === true || /^B2 QA firme(?:\s|$)/i.test(text(r.sourceRef)));
const numero = v => { if (v == null || v === '') return null; const n = Number(v); return Number.isFinite(n) ? n : null; };
function dinero(n, moneda) {
  const s = Math.abs(n).toFixed(moneda === 'COP' ? 0 : 2).split('.'), miles = s[0].replace(/\B(?=(\d{3})+(?!\d))/g, moneda === 'COP' ? '.' : ',');
  return (moneda === 'GTQ' ? 'Q' : moneda === 'COP' ? '$' : 'US$') + miles + (s[1] ? '.' + s[1] : '');
}
// Guatemala: usted. Colombia: tú.
const trato = (pais, usted, tu) => pais === 'CO' ? tu : usted;
const polizaTxt = (p, a) => ['póliza', text(p.ramo, 60) && 'de ' + text(p.ramo, 60).toLowerCase(), text(p.numero, 60), nombreDe(a) && 'con ' + nombreDe(a)].filter(Boolean).join(' ');
const clienteValido = c => { exigir(c && nombreDe(c), 'No se encontró el cliente.'); exigir(!esPrueba(c) && c.fusionado !== true && !c.mergedIntoClientId, 'El registro del cliente no es operativo.'); };

/* ---- agentes que ya preparan borradores ---- */
// Cada uno declara qué lee. `preparar` vuelve a comprobar el caso con lo que
// hay guardado: lo que la pantalla proponga nunca basta por sí solo.
const ACTIVOS = {
  renata: {
    nombre: 'Renata', area: 'experiencia', especialidad: 'Renovaciones', modulo: 'renovaciones', coleccion: 'polizas', accion: 'Mensaje de renovación',
    hace: 'Revisa las pólizas renovables que vencen en los próximos 45 días y prepara el mensaje para cada cliente.',
    limite: 'No renueva, no cambia la póliza y no envía el mensaje.',
    preparar({ registros, cliente, aseguradora, sucesoras, hoy, pais }) {
      const p = registros[0], estado = norm(p.estado), fin = fecha(p.vigenciaFin);
      exigir(!esPrueba(p), 'Es un registro de prueba.'); clienteValido(cliente);
      exigir(['vigente', 'porrenovar'].includes(estado), 'La póliza ya no está vigente.');
      exigir(p.renovable === true || ['true', 'si', 'renovable'].includes(norm(p.renovable)), 'Falta confirmar que la póliza es renovable.');
      exigir(!p.renovadaPor && !(sucesoras || []).length, 'La póliza ya tiene una renovación.');
      exigir(!['renovada', 'norenovada', 'rechazada', 'cerrada', 'cancelada'].includes(norm(p.renovacionEstado)), 'La renovación ya está cerrada.');
      exigir(fin, 'La póliza no tiene una fecha de vencimiento válida.');
      const d = dias(hoy, fin); exigir(d >= 0 && d <= 45, 'La póliza no vence en los próximos 45 días.');
      return {
        clave: text(p.id, 180), titulo: 'Renovación por vencer', motivo: 'Vence el ' + enLetras(fin), prioridad: d <= 15 ? 1 : d <= 30 ? 2 : 3, caduca: finDelDia(fin, pais),
        texto: trato(pais,
          `Hola, {nombre}. Espero que se encuentre muy bien. Su ${polizaTxt(p, aseguradora)} vence el ${enLetras(fin)} y queremos preparar su renovación con tiempo. ¿Desea mantener las mismas condiciones o hay algún cambio que debamos tomar en cuenta? Con gusto le ayudo.`,
          `Hola, {nombre}. Espero que estés muy bien. Tu ${polizaTxt(p, aseguradora)} vence el ${enLetras(fin)} y queremos preparar tu renovación con tiempo. ¿Quieres mantener las mismas condiciones o hay algún cambio que debamos tener en cuenta? Con gusto te ayudo.`),
        revisar: ['Confirma la vigencia en la póliza de la aseguradora.'], hechos: { fin, numero: text(p.numero), tramo: d <= 15 ? 15 : d <= 30 ? 30 : 45 }
      };
    }
  },
  carmina: {
    nombre: 'Carmina', area: 'cartera', especialidad: 'Cartera y cobros', modulo: 'cobros', coleccion: 'carteraPrimas', accion: 'Recordatorio de pago', varios: 12,
    hace: 'Agrupa por cliente las cuotas vencidas o que vencen en 5 días y prepara un solo recordatorio.',
    limite: 'No registra pagos, no cambia recibos y no envía el mensaje.',
    preparar({ registros, recibos, polizas, aseguradoras, cliente, hoy, pais }) {
      clienteValido(cliente);
      // Las cuotas que ya no corresponden salen del mensaje; si no queda ninguna, no hay mensaje.
      let ultimoMotivo = 'No hay cuotas por recordar.';
      const lineas = registros.map((r, i) => { try { return cuota(r, i); } catch (e) { if (!(e instanceof NoCorresponde)) throw e; ultimoMotivo = e.message; return null; } }).filter(Boolean).sort((a, b) => a.vence.localeCompare(b.vence));
      exigir(lineas.length, ultimoMotivo);
      function cuota(r, i) {
        const rec = recibos[i], p = polizas[i], vence = fecha(r.fechaLimite) || fecha(r.fechaVencimiento) || fecha(r.vence);
        exigir(p && !esPrueba(p) && !esPrueba(r), 'Una cuota no tiene una póliza operativa.');
        exigir(['vigente', 'porrenovar', 'vencida'].includes(norm(p.estado)), 'Una póliza está cancelada o cerrada.');
        exigir(r.carteraActiva !== false && ![r, rec].some(pagada), 'Una cuota ya tiene un pago registrado o reportado.');
        exigir(vence && dias(hoy, vence) <= 5, 'Una cuota todavía no requiere recordatorio.');
        const moneda = text(p.moneda || p.divisa || r.moneda, 8).toUpperCase(), monto = montoDe(r, rec, p);
        return { vence, moneda, monto, p, a: aseguradoras[i], cuota: text(r.cuota || r.numeroCuota || (rec && (rec.cuota || rec.numeroCuota)), 20) };
      }
      const atraso = dias(lineas[0].vence, hoy), sinMonto = lineas.filter(l => l.monto == null).length, una = lineas.length === 1;
      const detalle = lineas.map(l => `- ${polizaTxt(l.p, l.a).replace(/^p/, 'P')}: ${l.cuota ? 'cuota ' + l.cuota + ', ' : ''}${l.monto == null ? 'monto por confirmar' : dinero(l.monto, l.moneda)}, fecha límite ${enLetras(l.vence)}`).join('\n');
      return {
        clave: text(cliente.id, 180) + '|' + pais, titulo: 'Cuotas por recordar', caduca: finDelDia(new Date(Date.UTC(Number(hoy.slice(0, 4)), Number(hoy.slice(5, 7)), 0)).toISOString().slice(0, 10), pais), prioridad: atraso > 30 ? 1 : atraso > 0 ? 2 : 3,
        motivo: (una ? '1 cuota' : lineas.length + ' cuotas') + ', la primera ' + (atraso > 0 ? 'venció' : 'vence') + ' el ' + enLetras(lineas[0].vence),
        texto: trato(pais,
          `Hola, {nombre}. Espero que se encuentre muy bien. Si aún no ha tenido oportunidad de realizar ${una ? 'este pago' : 'estos pagos'}, le comparto el detalle:\n${detalle}\nSi ya lo realizó, por favor envíeme el comprobante para gestionarlo. Muchas gracias.`,
          `Hola, {nombre}. Espero que estés muy bien. Si aún no has podido realizar ${una ? 'este pago' : 'estos pagos'}, te comparto el detalle:\n${detalle}\nSi ya lo hiciste, por favor envíame el comprobante para gestionarlo. Muchas gracias.`),
        revisar: ['Coteja el saldo con el estado de cuenta más reciente de la aseguradora.'].concat(sinMonto ? ['Completa el monto que aparece por confirmar.'] : []),
        hechos: { mes: hoy.slice(0, 7), nivel: atraso > 30 ? 3 : atraso > 0 ? 2 : 1, cuotas: lineas.map(l => [text(l.p.id, 180), l.vence, l.monto, l.moneda]) }
      };
    }
  },
  ampara: {
    nombre: 'Ampara', area: 'operacion', especialidad: 'Siniestros', modulo: 'siniestros', coleccion: 'reclamos', accion: 'Aviso de seguimiento',
    hace: 'Encuentra los reclamos abiertos sin novedades en 7 días y prepara el aviso para el cliente.',
    limite: 'No decide coberturas, no cambia el reclamo y no envía el mensaje.',
    preparar({ registros, cliente, poliza, aseguradora, hoy, pais }) {
      const r = registros[0], estado = text(r.estado, 60); clienteValido(cliente);
      exigir(!esPrueba(r) && !esPrueba(poliza), 'Es un registro de prueba.');
      exigir(estado && !['pagado', 'rechazado', 'cerrado', 'anulado', 'cancelado'].includes(norm(estado)), 'El reclamo ya está cerrado.');
      const ultima = [r.fechaReporte, r.fecha, ...[].concat(r.bitacora || []).map(b => b && b.ts)].map(fecha).filter(Boolean).sort().pop();
      exigir(ultima, 'El reclamo no tiene una fecha para contar los días.');
      const d = dias(ultima, hoy); exigir(d >= 7, 'El reclamo tuvo novedades esta semana.');
      const ref = text(r.numero, 60) ? 'reclamo ' + text(r.numero, 60) : 'reclamo', con = nombreDe(aseguradora) ? ' con ' + nombreDe(aseguradora) : '';
      return {
        clave: text(r.id, 180), titulo: 'Reclamo sin novedades', motivo: estado + ', sin novedades desde el ' + enLetras(ultima), prioridad: d >= 15 ? 1 : 2,
        texto: trato(pais,
          `Hola, {nombre}. Le escribo por su ${ref}${con}. Sigue en trámite y estamos pendientes de la respuesta. Apenas tengamos una novedad se la comparto. Si recibió alguna comunicación o documento nuevo, por favor envíemelo para agregarlo al caso.`,
          `Hola, {nombre}. Te escribo por tu ${ref}${con}. Sigue en trámite y estamos pendientes de la respuesta. Apenas tengamos una novedad te la comparto. Si recibiste alguna comunicación o documento nuevo, por favor envíamelo para agregarlo al caso.`),
        revisar: ['Pide primero la novedad a la aseguradora y regístrala en el reclamo.'], hechos: { estado: norm(estado), ultima, semana: Math.floor(d / 7) }
      };
    }
  },
  nexia: {
    nombre: 'Nexia', area: 'comercial', especialidad: 'Seguimiento comercial', modulo: 'leads', coleccion: 'negocios', accion: 'Mensaje de seguimiento',
    hace: 'Encuentra las oportunidades abiertas sin movimiento en 5 días y prepara el siguiente mensaje según su etapa.',
    limite: 'No mueve la oportunidad, no cambia su cadencia y no envía el mensaje.',
    preparar({ registros, hoy, pais }) {
      const n = registros[0], etapa = norm(n.etapa), quien = nombreDe(n), prod = text(n.producto || n.ramo, 80);
      exigir(!esPrueba(n) && quien, 'La oportunidad no tiene un nombre operativo.');
      exigir(n.archivado !== true && ['nuevo', 'contactado', 'cotizando', 'propuesta', 'negociacion'].includes(etapa), 'La oportunidad ya no está en seguimiento comercial.');
      const toque = fecha(n.proximoToque); exigir(!toque || dias(hoy, toque) <= 0, 'Ya hay un contacto programado.');
      const ultima = [n.creado, n.actualizado, n.ultimoContacto, ...[].concat(n.comentarios || [], n.bitacora || []).map(b => b && (b.ts || b.fecha))].map(fecha).filter(Boolean).sort().pop();
      exigir(ultima, 'La oportunidad no tiene una fecha para contar los días.');
      const d = dias(ultima, hoy); exigir(d >= 5, 'La oportunidad tuvo movimiento esta semana.');
      const de = prod ? ' de ' + prod.toLowerCase() : '', final = ['propuesta', 'negociacion'].includes(etapa);
      const cuerpo = final ? trato(pais, `¿Pudo revisar la propuesta${de}? Si tiene alguna duda o quiere ajustar algo, con gusto le ayudo.`, `¿Pudiste revisar la propuesta${de}? Si tienes alguna duda o quieres ajustar algo, con gusto te ayudo.`)
        : etapa === 'cotizando' ? trato(pais, `Seguimos trabajando en su solicitud${de}. ¿Hay algún dato o preferencia que debamos agregar?`, `Seguimos trabajando en tu solicitud${de}. ¿Hay algún dato o preferencia que debamos agregar?`)
          : trato(pais, `Le escribo para dar seguimiento a su solicitud${de}. ¿Le gustaría que avancemos con una cotización?`, `Te escribo para dar seguimiento a tu solicitud${de}. ¿Te gustaría que avancemos con una cotización?`);
      return {
        clave: text(n.id, 180), titulo: 'Oportunidad sin movimiento', motivo: 'Sin movimiento desde el ' + enLetras(ultima), prioridad: final ? 1 : 2, texto: `Hola, {nombre}. ${trato(pais, 'Espero que se encuentre muy bien.', 'Espero que estés muy bien.')} ${cuerpo}`,
        revisar: ['Comprueba si ya respondió por WhatsApp o correo.'], hechos: { etapa, ultima, semana: Math.floor((d - 5) / 7) }
      };
    }
  },
  vozia: {
    nombre: 'Vozia', area: 'experiencia', especialidad: 'Satisfacción y quejas', modulo: 'siniestros', coleccion: 'reclamos', accion: 'Mensaje después del reclamo',
    hace: 'Encuentra los reclamos pagados en los últimos 15 días y prepara el mensaje para saber cómo fue la atención.',
    limite: 'No pide calificaciones, no cambia el reclamo y no envía el mensaje.',
    preparar({ registros, cliente, poliza, hoy, pais }) {
      const r = registros[0]; clienteValido(cliente); exigir(!esPrueba(r) && !esPrueba(poliza), 'Es un registro de prueba.');
      exigir(norm(r.estado) === 'pagado', 'El reclamo no está pagado.');
      const pago = [].concat(r.bitacora || []).filter(b => b && /pagad/i.test(text(b.t))).map(b => fecha(b.ts)).filter(Boolean).sort().pop();
      exigir(pago, 'El reclamo no tiene la fecha del pago.'); const d = dias(pago, hoy); exigir(d >= 1 && d <= 15, 'El pago no fue en los últimos 15 días.');
      const ref = text(r.numero, 60) ? 'reclamo ' + text(r.numero, 60) : 'reclamo';
      return {
        clave: text(r.id, 180), titulo: 'Después del reclamo', motivo: 'Se pagó el ' + enLetras(pago), prioridad: 3, caduca: finDelDia(new Date(Date.parse(pago) + 15 * 864e5).toISOString().slice(0, 10), pais),
        texto: trato(pais, `Hola, {nombre}. Su ${ref} ya figura como pagado. Quiero confirmar que todo haya quedado resuelto y saber cómo fue su experiencia. Si algo no salió como esperaba, cuénteme y lo revisamos.`, `Hola, {nombre}. Tu ${ref} ya figura como pagado. Quiero confirmar que todo haya quedado resuelto y saber cómo fue tu experiencia. Si algo no salió como esperabas, cuéntame y lo revisamos.`),
        revisar: ['Confirma que el cliente recibió el pago.'], hechos: { pago }
      };
    }
  },
  fidela: {
    nombre: 'Fidela', area: 'experiencia', especialidad: 'Bienvenida y posventa', modulo: 'polizas', coleccion: 'polizas', accion: 'Mensaje de bienvenida',
    hace: 'Encuentra las pólizas nuevas que empezaron en los últimos 15 días y prepara la bienvenida.',
    limite: 'No entrega documentos, no cambia la póliza y no envía el mensaje.',
    preparar({ registros, cliente, aseguradora, hoy, pais }) {
      const p = registros[0], ini = fecha(p.vigenciaInicio); clienteValido(cliente);
      exigir(!esPrueba(p) && norm(p.estado) === 'vigente' && text(p.numero), 'La póliza no está vigente o no tiene número.');
      exigir(!p.renuevaDe && !/renovad/.test(norm(p.tipoEmisionFuente || p.tipoEmision || p.emisionTipo)), 'Es una renovación, no una póliza nueva.');
      exigir(ini, 'La póliza no tiene una fecha de inicio válida.');
      const d = dias(ini, hoy); exigir(d >= 0 && d <= 15, 'La póliza no empezó en los últimos 15 días.');
      return {
        clave: text(p.id, 180), titulo: 'Póliza nueva', motivo: 'Empezó el ' + enLetras(ini), caduca: finDelDia(new Date(Date.parse(ini) + 15 * 864e5).toISOString().slice(0, 10), pais), prioridad: 3,
        texto: trato(pais,
          `Hola, {nombre}. Gracias por su confianza. Su ${polizaTxt(p, aseguradora)} está vigente desde el ${enLetras(ini)}. Si tiene alguna duda sobre sus coberturas o necesita algún documento, con gusto le ayudo.`,
          `Hola, {nombre}. Gracias por tu confianza. Tu ${polizaTxt(p, aseguradora)} está vigente desde el ${enLetras(ini)}. Si tienes alguna duda sobre tus coberturas o necesitas algún documento, con gusto te ayudo.`),
        revisar: ['Confirma que el cliente ya recibió la póliza.'], hechos: { ini, numero: text(p.numero) }
      };
    }
  }
};
const equipo = require('./agent-office-team');
Object.entries(equipo({ text, norm, fecha, dias, enLetras, exigir, nombreDe, esPrueba, polizaTxt, dinero, numero, paisDe, NoCorresponde, clienteValido })).forEach(([id, a]) => { ACTIVOS[id] = Object.assign({ interno: true }, a); });
Object.assign(ACTIVOS.carmina, { grupo: 'clienteId' });
function pagada(r) {
  if (!r) return false;
  const e = norm(r.estado), op = norm(r.estadoOperativo);
  return ['pagado', 'conciliado', 'anulado', 'anulada', 'cancelado', 'cancelada', 'cerrado'].includes(e) || /pago|reportado|inferid/.test(op) || !!(r.cobroId || r.fechaPago || r.paidDate || r.fechaPagoReportada) ||
    r.pagado === true || r.conciliado === true || r.conciliadoPago === true || r.pagoReportado === true || r.inferredPaid === true || r.paidInferred === true || !!text(r.paymentState) || !!text(r.applicationState);
}
// Solo se escribe un monto cuando la cartera lo trae, o cuando el recibo de la
// misma póliza y fecha lo confirma. Si no, queda «por confirmar».
function montoDe(r, rec, p) {
  const moneda = text(p.moneda || p.divisa, 8).toUpperCase(); if (!moneda || [r, rec].some(x => x && text(x.moneda, 8) && text(x.moneda, 8).toUpperCase() !== moneda)) return null;
  const directo = numero(r.saldo != null ? r.saldo : r.monto); if (directo != null) return directo > 0 ? directo : null;
  if (!rec || text(rec.polizaId, 180) !== text(r.polizaId, 180)) return null;
  const a = fecha(rec.fechaLimite) || fecha(rec.fechaVencimiento) || fecha(rec.vence), b = fecha(r.fechaLimite) || fecha(r.fechaVencimiento) || fecha(r.vence);
  const m = numero(rec.primaTotal != null ? rec.primaTotal : rec.montoTotal != null ? rec.montoTotal : rec.monto); return a === b && m > 0 ? m : null;
}

const fila = (id, x, mas) => Object.freeze(Object.assign({ id, area: x.area, nombre: x.nombre, especialidad: x.especialidad, hace: x.hace, limite: x.limite }, mas));
const CATALOGO = Object.freeze(AREAS.flatMap(a => [
  ...Object.keys(VIVOS).filter(k => VIVOS[k].area === a.id).map(k => fila(k, VIVOS[k], { estado: 'activo', vivo: true })),
  ...Object.keys(ACTIVOS).filter(k => ACTIVOS[k].area === a.id).map(k => { const x = ACTIVOS[k]; return fila(k, x, { estado: 'activo', modulo: x.modulo, accion: x.accion, interno: x.interno === true, servidor: x.servidor === true }); }),
  ...(PREVISTOS[a.id] || []).map(([id, nombre, especialidad, espera]) => Object.freeze({ id, area: a.id, nombre, especialidad, estado: 'previsto', espera }))
]));

module.exports = Object.freeze({ AREAS, ACTIVOS: Object.freeze(ACTIVOS), VIVOS, GRADOS: equipo.GRADOS, CATALOGO, NoCorresponde, text, norm, fecha, dias, hoyEn, paisDe, dinero, nombreDe, esPrueba });
