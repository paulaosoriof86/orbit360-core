'use strict';
// Gravicentra Insurance · agentes que trabajan para el equipo interno.
// Preparan una tarea para una persona de la oficina, nunca un mensaje para el cliente.
// Mismo contrato que agent-office-catalog.js: módulo puro, no lee, no guarda y no envía.
// `grupo` es el campo que reúne varios registros en una sola tarea; `tope`, cuántas tareas abiertas admite.
const GRADOS = Object.freeze({ finanzas: ['direccion', 'finanzas'], marketing: ['direccion', 'marketing'], direccion: ['direccion'] });

module.exports = h => {
  const { text, norm, fecha, dias, enLetras, exigir, nombreDe, esPrueba, polizaTxt, dinero, numero, paisDe, NoCorresponde, clienteValido } = h;
  const PAIS = { GT: 'Guatemala', CO: 'Colombia' };
  const MES = f => enLetras(f + '-01').replace(/^1 de /, '');
  const y = l => l.length < 2 ? l.join('') : l.slice(0, -1).join(', ') + ' y ' + l[l.length - 1];
  const minus = s => s ? s[0].toLowerCase() + s.slice(1) : s;
  const ultimaDe = r => [r.creado, r.createdAt, r.actualizado, r.updatedAt, ...[].concat(r.bitacora || [], r.comentarios || []).map(b => b && (b.ts || b.fecha))].map(fecha).filter(Boolean).sort().pop() || '';
  const sumas = l => { const m = {}; l.forEach(([v, mon]) => { m[mon] = (m[mon] || 0) + v; }); return y(Object.keys(m).sort().map(k => dinero(m[k], k))); };
  const moneda = r => { const m = text(r && r.moneda, 8).toUpperCase(); return ['GTQ', 'COP', 'USD'].includes(m) ? m : ''; };
  const sujeto = (r, id) => ({ id: text(id, 180), nombre: nombreDe(r) });
  // Junta las filas que todavía corresponden; si no queda ninguna, informa el último motivo.
  function vivas(registros, f) { let m = 'No queda nada por revisar.'; const l = registros.map((r, i) => { try { return f(r, i); } catch (e) { if (!(e instanceof NoCorresponde)) throw e; m = e.message; return null; } }).filter(Boolean); exigir(l.length, m); return l; }

  /* Cada gestión la lleva un solo agente, para no pedir lo mismo dos veces. */
  const ALERTAS = { fuente_oferta_requiere_validacion: 'confirmar de dónde salió la oferta aceptada', documento_cotizacion_pendiente: 'vincular la cotización oficial', documento_soporte_pendiente: 'vincular el documento de soporte' };
  function dueno(g) {
    const w = text(g.workflowType, 40), et = text(g.emissionStage, 40).toUpperCase();
    if (w === 'endorsement_request') return 'endora';
    if (et === 'PENDIENTE_INSPECCION' || norm(g.lista) === 'inspecciones') return 'insperia';
    if (g.requiereValidacion === true) return 'cautelia';
    return w === 'issuance_request' ? 'emilia' : 'amalia';
  }
  function gestion(id, { registros, cliente, poliza, hoy }, minimo) {
    const g = registros[0];
    exigir(!esPrueba(g) && !esPrueba(cliente), 'Es un registro de prueba.');
    exigir(g.archivado !== true && !['resuelta', 'cancelada', 'rechazada', 'cerrada'].includes(norm(g.estado)) && !['EMITIDA', 'RECHAZADA', 'CANCELADA'].includes(text(g.emissionStage, 40).toUpperCase()) && text(g.endorsementStage, 40).toUpperCase() !== 'APLICADO', 'La gestión ya está cerrada.');
    exigir(dueno(g) === id, 'La gestión ya la lleva otro agente.');
    const ult = ultimaDe(g), quieta = ult ? dias(ult, hoy) : null, v = fecha(g.vence), venc = v ? dias(v, hoy) : null;
    exigir((venc != null && venc > 0) || (quieta != null && quieta >= minimo), 'La gestión tuvo movimiento hace poco.');
    const s = nombreDe(cliente) ? sujeto(cliente, cliente.id) : { id: text(g.id, 180), nombre: nombreDe({ nombre: g.titulo }) };
    exigir(s.nombre, 'La gestión no tiene un cliente ni un título.');
    return { g, s, ult, v, quieta, venc, poliza, prioridad: venc > 0 ? 1 : quieta >= 10 ? 1 : 2,
      motivo: venc > 0 ? 'Venció el ' + enLetras(v) : 'Sin movimiento desde el ' + enLetras(ult), hechos: { estado: norm(g.estado), etapa: text(g.emissionStage || g.endorsementStage, 40), ult, v, tramo: venc > 0 ? 1 + Math.floor(venc / 7) : 0 } };
  }
  const pendientes = g => [].concat(g.checklist || []).filter(c => c && c.done !== true && text(c.t)).slice(0, 8).map(c => '- ' + text(c.t, 140));
  const proxima = g => text(g.proximaAccion, 200) && !/pendientededefinir/.test(norm(g.proximaAccion)) ? 'Siguiente paso anotado: ' + minus(text(g.proximaAccion, 200)).replace(/\.$/, '') + '.' : 'No hay un siguiente paso anotado. Define uno con su fecha.';
  const dePoliza = (p, a) => p && text(p.numero) ? ' de la ' + polizaTxt(p, a) : '';
  const porGestion = (id, minimo, arma) => ctx => { const c = gestion(id, ctx, minimo), r = arma(c, ctx); return Object.assign({ clave: text(c.g.id, 180), motivo: c.motivo, prioridad: c.prioridad, hechos: c.hechos, sujeto: c.s }, r); };

  return {
    cautelia: {
      nombre: 'Cautelia', area: 'direccion', especialidad: 'Políticas, autorizaciones y riesgos', modulo: 'ops', coleccion: 'gestiones', accion: 'Validación pendiente', tope: 15,
      hace: 'Encuentra las gestiones detenidas porque falta una validación y dice qué hay que confirmar.', limite: 'No autoriza, no cambia la gestión y no levanta una validación.',
      preparar: porGestion('cautelia', 1, ({ g, prioridad }, { poliza, aseguradora }) => {
        const f = [].concat(g.validacionAlertas || []).map(a => ALERTAS[text(a, 80)] || (/^[a-z0-9]+(_[a-z0-9]+)+$/i.test(text(a, 80)) ? '' : minus(text(a, 140)))).filter(Boolean);
        return { titulo: 'Validación pendiente', prioridad: Math.min(prioridad, 2), texto: `La gestión de {nombre}${dePoliza(poliza, aseguradora)} no avanza hasta completar una validación. Falta:\n${(f.length ? [...new Set(f)] : ['revisar los datos marcados en la gestión']).map(x => '- ' + x).join('\n')}\nQuien la valide debe dejarlo anotado en la gestión.`, revisar: ['Decide quién puede validar este caso.'] };
      })
    },
    amalia: {
      nombre: 'Amalia', area: 'administracion', especialidad: 'Asistencia de gerencia', modulo: 'ops', coleccion: 'gestiones', accion: 'Gestión atrasada', tope: 15,
      hace: 'Encuentra las gestiones vencidas o sin movimiento en 7 días y prepara el recordatorio para quien la lleva.', limite: 'No cierra, no reasigna y no cambia fechas.',
      preparar: porGestion('amalia', 7, ({ g }, { poliza, aseguradora }) => ({ titulo: 'Gestión atrasada', texto: `Retoma la gestión de {nombre}${dePoliza(poliza, aseguradora)}${text(g.tipo) ? ': ' + minus(text(g.tipo, 80)) : ''}. ${proxima(g)}${pendientes(g).length ? '\nFalta completar:\n' + pendientes(g).join('\n') : ''}`, revisar: ['Comprueba si ya se resolvió y solo falta cerrarla.'] }))
    },
    emilia: {
      nombre: 'Emilia', area: 'operacion', especialidad: 'Emisión y requisitos', modulo: 'ops', coleccion: 'gestiones', accion: 'Emisión detenida', tope: 15,
      hace: 'Sigue las emisiones abiertas sin movimiento en 3 días y reúne los requisitos que faltan.', limite: 'No emite, no da por recibido un documento y no crea la póliza.',
      preparar: porGestion('emilia', 3, ({ g }, { aseguradora }) => ({ titulo: 'Emisión por completar', texto: `Completa la emisión de {nombre}${nombreDe(aseguradora) ? ' con ' + nombreDe(aseguradora) : ''}. ${proxima(g)}${pendientes(g).length ? '\nRequisitos pendientes:\n' + pendientes(g).join('\n') : ''}`, revisar: ['La póliza se registra solo con el número y el documento de la aseguradora.'] }))
    },
    endora: {
      nombre: 'Endora', area: 'operacion', especialidad: 'Endosos y modificaciones', modulo: 'ops', coleccion: 'gestiones', accion: 'Endoso abierto', tope: 15,
      hace: 'Sigue los endosos solicitados o aprobados que llevan 5 días sin movimiento.', limite: 'No aplica el cambio y no modifica la póliza.',
      preparar: porGestion('endora', 5, ({ g }, { poliza, aseguradora }) => {
        const listo = text(g.endorsementStage, 40).toUpperCase() === 'APROBADO_PENDIENTE_APLICACION';
        return { titulo: listo ? 'Endoso aprobado sin aplicar' : 'Endoso sin respuesta', texto: `El endoso de {nombre}${dePoliza(poliza, aseguradora)}${text(g.endorsementLabel) ? ' (' + minus(text(g.endorsementLabel, 80)) + ')' : ''} ${listo ? 'ya está aprobado y falta aplicarlo a la póliza.' : 'sigue abierto. Pide la respuesta a la aseguradora y regístrala en la gestión.'}${text(g.documentRef) ? '' : ' También falta vincular el documento de soporte.'}`, revisar: [listo ? 'Coteja el documento aprobado antes de aplicar el cambio.' : 'Confirma que la solicitud llegó a la aseguradora.'] };
      })
    },
    insperia: {
      nombre: 'Insperia', area: 'operacion', especialidad: 'Inspecciones y evidencias', modulo: 'ops', coleccion: 'gestiones', accion: 'Inspección pendiente', tope: 15,
      hace: 'Encuentra las inspecciones abiertas sin movimiento en 2 días y prepara lo que hay que coordinar.', limite: 'No agenda citas y no aprueba una inspección.',
      preparar: porGestion('insperia', 2, ({ g }, { aseguradora }) => ({ titulo: 'Inspección por coordinar', texto: `Coordina la inspección de {nombre}${nombreDe(aseguradora) ? ' con ' + nombreDe(aseguradora) : ''}: fecha, lugar y persona que recibe. Al terminar, vincula las fotos y el resultado en la gestión. ${proxima(g)}`, revisar: ['Comprueba si ya hay una cita acordada.'] }))
    },
    calia: {
      nombre: 'Calía', area: 'comercial', especialidad: 'Calificación y asignación de prospectos', modulo: 'leads', coleccion: 'negocios', accion: 'Prospecto por calificar', tope: 20,
      hace: 'Revisa los prospectos nuevos: qué dato falta, quién los atiende y si ya existe un cliente con ese teléfono o correo.', limite: 'No asigna, no une registros y no cambia la etapa.',
      preparar({ registros, coincidencias, hoy }) {
        const n = registros[0], et = norm(n.etapa); exigir(!esPrueba(n) && nombreDe(n), 'La oportunidad no tiene un nombre operativo.');
        exigir(n.archivado !== true && ['nuevo', 'contactado'].includes(et), 'El prospecto ya avanzó de etapa.');
        const f = []; if (!text(n.asesorId)) f.push('asignar un asesor'); if (!text(n.telefono) && !text(n.email)) f.push('anotar un teléfono o un correo'); if (!text(n.producto) && !text(n.ramo)) f.push('preguntar qué seguro busca');
        const c = coincidencias || {}; if (!text(n.clienteId) && c.cliente) f.push('vincular el cliente que ya existe con el mismo teléfono o correo'); if (c.otra) f.push('revisar otra oportunidad abierta con el mismo teléfono o correo');
        exigir(f.length, 'El prospecto ya tiene los datos para avanzar.'); const ini = fecha(n.creado), d = ini ? dias(ini, hoy) : 0;
        return { clave: text(n.id, 180), titulo: 'Prospecto por calificar', motivo: 'Falta ' + f[0] + (f.length > 1 ? ' y ' + (f.length - 1) + ' más' : ''), prioridad: !text(n.asesorId) || d >= 2 ? 1 : 2, sujeto: sujeto(n, n.id),
          texto: `Antes de cotizar a {nombre} hay que:\n${f.map(x => '- ' + x).join('\n')}`, revisar: ['Confirma los datos con la persona.'], hechos: { et, f } };
      }
    },
    certia: {
      nombre: 'Certia', area: 'cotizacion', especialidad: 'Control de calidad antes de enviar', modulo: 'leads', coleccion: 'negocios', accion: 'Revisión de propuesta', tope: 15,
      hace: 'Revisa las propuestas abiertas y señala lo que falta para que el cliente pueda decidir.', limite: 'No calcula primas, no compara coberturas y no envía la propuesta.',
      preparar({ registros }) {
        const n = registros[0]; exigir(!esPrueba(n) && nombreDe(n), 'La oportunidad no tiene un nombre operativo.'); exigir(n.archivado !== true && ['propuesta', 'negociacion'].includes(norm(n.etapa)), 'La oportunidad no está en propuesta.');
        const f = []; if (!text(n.aseguradoraId) && ![].concat(n.aseguradoraIds || []).length) f.push('la aseguradora'); if (!(numero(n.primaEst) > 0)) f.push('la prima'); if (!moneda(n)) f.push('la moneda'); if (!text(n.producto) && !text(n.ramo)) f.push('el producto'); if (!text(n.nroCotizacion)) f.push('el número de la cotización oficial');
        exigir(f.length, 'La propuesta tiene sus datos completos.');
        return { clave: text(n.id, 180), titulo: 'Propuesta incompleta', motivo: 'Falta ' + y(f), prioridad: f.length > 2 ? 1 : 2, sujeto: sujeto(n, n.id), texto: `La propuesta de {nombre} no tiene:\n${f.map(x => '- ' + x).join('\n')}\nComplétala con la cotización oficial antes de volver a hablar con el cliente.`, revisar: ['Usa la cotización de la aseguradora, no un cálculo propio.'], hechos: { et: norm(n.etapa), f } };
      }
    },
    portia: {
      nombre: 'Pórtia', area: 'cotizacion', especialidad: 'Portales de aseguradoras', modulo: 'aseguradoras', coleccion: 'aseguradoras', accion: 'Accesos por revisar', tope: 20,
      hace: 'Encuentra los portales con el acceso desactualizado o sin verificar en 90 días.', limite: 'No entra a los portales y nunca lee usuarios ni claves.',
      preparar({ registros, hoy }) {
        const a = registros[0]; exigir(!esPrueba(a) && nombreDe(a) && a.activa !== false && !['inactiva', 'inactivo'].includes(norm(a.estado)), 'La aseguradora no está activa.');
        const l = [].concat(a.portales || []).filter(p => p && text(p.nombre || p.tipo)).map(p => { const e = norm(p.estadoAcceso), v = fecha(p.ultimaVerificacion), q = e === 'requiereactualizacion' ? 'el acceso necesita actualizarse' : e === 'sinverificar' ? 'nunca se ha verificado' : v && dias(v, hoy) > 90 ? 'se verificó el ' + enLetras(v) : ''; return q && { n: text(p.nombre || p.tipo, 80), q, urge: e === 'requiereactualizacion' }; }).filter(Boolean).slice(0, 10);
        exigir(l.length, 'Los portales están al día.');
        return { clave: text(a.id, 180), titulo: 'Portales por revisar', motivo: l.length === 1 ? l[0].n + ': ' + l[0].q : l.length + ' portales por revisar', prioridad: l.some(x => x.urge) ? 1 : 3, sujeto: sujeto(a, a.id), texto: `Comprueba el ingreso a los portales de {nombre}:\n${l.map(x => `- ${x.n}: ${x.q}`).join('\n')}\nAl terminar, actualiza la fecha de verificación en la ficha.`, revisar: ['No copies usuarios ni claves en la tarea.'], hechos: { l: l.map(x => [x.n, x.q]) } };
      }
    },
    alianzia: {
      nombre: 'Alianzia', area: 'experiencia', especialidad: 'Cuentas empresariales y alianzas', modulo: 'cliente360', coleccion: 'clientes', accion: 'Revisión de cuenta', tope: 10,
      hace: 'Encuentra las empresas con dos o más pólizas vigentes y un vencimiento entre 46 y 120 días, para revisar la cuenta completa.', limite: 'No cambia pólizas y no contacta a la empresa.',
      preparar({ registros, polizasCliente, hoy }) {
        const c = registros[0]; clienteValido(c); exigir(['juridica', 'juridico', 'personajuridica', 'empresa', 'sociedad'].includes(norm(c.tipo)), 'El cliente no es una empresa.');
        const v = (polizasCliente || []).filter(p => !esPrueba(p) && ['vigente', 'porrenovar'].includes(norm(p.estado)) && fecha(p.vigenciaFin) >= hoy).sort((a, b) => fecha(a.vigenciaFin).localeCompare(fecha(b.vigenciaFin)));
        exigir(v.length >= 2, 'La empresa tiene menos de dos pólizas vigentes.'); const fin = fecha(v[0].vigenciaFin), d = dias(hoy, fin); exigir(d > 45 && d <= 120, 'El próximo vencimiento no está entre 46 y 120 días.');
        return { clave: text(c.id, 180), titulo: 'Revisión de cuenta empresarial', motivo: v.length + ' pólizas vigentes; la primera vence el ' + enLetras(fin), prioridad: d <= 75 ? 2 : 3, sujeto: sujeto(c, c.id), texto: `Prepara la revisión anual de {nombre} antes de su próximo vencimiento. Pólizas vigentes:\n${v.slice(0, 12).map(p => `- ${polizaTxt(p).replace(/^p/, 'P')}, vence el ${enLetras(fecha(p.vigenciaFin))}`).join('\n')}\nPregunta por cambios en personal, vehículos, locales o valores asegurados.`, revisar: ['Revisa si hay siniestros o pagos pendientes antes de llamar.'], hechos: { p: v.map(p => [text(p.id, 180), fecha(p.vigenciaFin)]) } };
      }
    },
    concilia: {
      nombre: 'Concilia', area: 'cartera', especialidad: 'Cotejo de pagos', modulo: 'cobros', coleccion: 'cobros', accion: 'Pagos por cotejar', grupo: 'clienteId', varios: 12, tope: 15,
      hace: 'Reúne por cliente los pagos de los últimos 90 días que llevan más de 3 días sin conciliar o solo reportados.', limite: 'No aplica pagos, no concilia y no cambia recibos.',
      preparar({ registros, polizas, aseguradoras, cliente, hoy, pais }) {
        clienteValido(cliente);
        const l = vivas(registros, (r, i) => {
          const pagado = norm(r.estado) === 'pagado', rep = r.reportado === true && ['pendiente', 'vencido'].includes(norm(r.estado)); exigir(!esPrueba(r) && (pagado || rep) && r.conciliado !== true, 'El pago ya está conciliado.');
          const f = fecha(r.fechaPago) || fecha(r.fechaPagoReportada); exigir(f, 'El pago no tiene fecha.'); const d = dias(f, hoy); exigir(d > 3 && d <= 90, 'El pago es reciente o muy antiguo.');
          const m = moneda(r) || moneda(polizas[i]), v = numero(r.monto); return { id: r.id, f, t: `- ${polizas[i] ? polizaTxt(polizas[i], aseguradoras[i]).replace(/^p/, 'P') : 'Sin póliza vinculada'}: ${v > 0 && m ? dinero(v, m) : 'monto por confirmar'}, ${rep ? 'reportado' : 'pagado'} el ${enLetras(f)}`, rep };
        }).sort((a, b) => a.f.localeCompare(b.f));
        return { clave: text(cliente.id, 180) + '|' + pais, titulo: 'Pagos por cotejar', motivo: (l.length === 1 ? '1 pago sin conciliar' : l.length + ' pagos sin conciliar') + ', desde el ' + enLetras(l[0].f), prioridad: dias(l[0].f, hoy) > 15 ? 1 : 2, sujeto: sujeto(cliente, cliente.id), texto: `Coteja los pagos de {nombre} con el estado de cuenta o el banco:\n${l.map(x => x.t).join('\n')}\nSi coinciden, concílialos en Conciliaciones. Si no, deja anotada la diferencia.`, revisar: ['Un comprobante no basta: confirma que la aseguradora recibió el pago.'], interno: true, hechos: { p: l.map(x => [x.id, x.f, x.rep]) } };
      }
    },
    causia: {
      nombre: 'Causia', area: 'cartera', especialidad: 'Comisiones de planilla', modulo: 'comisiones', coleccion: 'comisiones', accion: 'Comisiones por cobrar', grupo: 'aseguradoraId', varios: 40, tope: 15, grado: 'finanzas',
      hace: 'Reúne por aseguradora las comisiones de meses anteriores que siguen sin liquidar.', limite: 'No liquida, no factura y no cambia porcentajes.',
      preparar({ registros, aseguradoras, hoy, pais }) {
        const a = aseguradoras[0]; exigir(nombreDe(a), 'La comisión no tiene una aseguradora.');
        const l = vivas(registros, r => { const p = (/^\d{4}-\d{2}/.exec(text(r.periodo)) || [''])[0]; exigir(!esPrueba(r) && !['liquidada', 'liquidado', 'pagada', 'pagado', 'anulada'].includes(norm(r.estado)) && r.pagada !== true, 'La comisión ya está liquidada.'); exigir(p && p < hoy.slice(0, 7), 'La comisión es del mes en curso.'); return { id: r.id, p, v: numero(r.monto), m: moneda(r) }; }).sort((x, z) => x.p.localeCompare(z.p));
        const sin = l.filter(x => !(x.v > 0) || !x.m).length, suma = sumas(l.filter(x => x.v > 0 && x.m).map(x => [x.v, x.m])), meses = [...new Set(l.map(x => x.p))];
        return { clave: text(a.id, 180) + '|' + pais, titulo: 'Comisiones sin liquidar', motivo: (l.length === 1 ? '1 comisión' : l.length + ' comisiones') + ' desde ' + MES(meses[0]), prioridad: dias(meses[0] + '-01', hoy) > 90 ? 1 : 2, sujeto: sujeto(a, a.id), texto: `Reclama a {nombre} las comisiones que siguen sin liquidar:\n- Periodos: ${y(meses.slice(0, 12).map(MES))}\n- Registros: ${l.length}${suma ? '\n- Total registrado: ' + suma : ''}${sin ? '\n- Sin monto o moneda: ' + sin : ''}\nPide la planilla de esos meses y cotéjala antes de facturar.`, revisar: ['Revisa si la planilla ya llegó y falta cargarla.'], hechos: { c: l.map(x => [x.id, x.p, x.v, x.m]) } };
      }
    },
    livia: {
      nombre: 'Livia', area: 'cartera', especialidad: 'Liquidaciones de asesores', modulo: 'conciliaciones', coleccion: 'finmovs', accion: 'Liquidación pendiente', grupo: 'asesorId', varios: 40, tope: 15, grado: 'finanzas',
      hace: 'Reúne por asesor las comisiones aprobadas que todavía no se han pagado.', limite: 'No paga, no cambia participaciones y no marca una cuenta como pagada.',
      preparar({ registros, asesor, hoy, pais }) {
        exigir(nombreDe(asesor), 'El asesor no está en Equipo.');
        const l = vivas(registros, r => { exigir(!esPrueba(r) && norm(r.categoria || r.clase) === 'comisionesasesores' && norm(r.estado) === 'pendiente' && r.pagada !== true, 'La cuenta ya está pagada.'); const v = numero(r.pendiente == null ? r.valor : r.pendiente), m = moneda(r), f = fecha(r.fechaCorte) || (/^\d{4}-\d{2}$/.test(text(r.periodo)) ? text(r.periodo) + '-01' : ''); exigir(v > 0 && m && f, 'La cuenta no tiene monto, moneda o fecha.'); return { id: r.id, v, m, f }; }).sort((a, b) => a.f.localeCompare(b.f));
        return { clave: text(asesor.id, 180) + '|' + pais, titulo: 'Liquidación por pagar', motivo: sumas(l.map(x => [x.v, x.m])) + ' pendiente desde el ' + enLetras(l[0].f), prioridad: dias(l[0].f, hoy) > 30 ? 1 : 2, sujeto: sujeto(asesor, asesor.id), texto: `Prepara la liquidación de {nombre}:\n- Comisiones aprobadas: ${l.length}\n- Total pendiente: ${sumas(l.map(x => [x.v, x.m]))}\n- Corte más antiguo: ${enLetras(l[0].f)}\nRevísala en Finanzas antes de programar el pago.`, revisar: ['Comprueba que no haya un pago parcial sin registrar.'], hechos: { c: l.map(x => [x.id, x.v, x.m]) } };
      }
    },
    tesora: {
      nombre: 'Tesora', area: 'cartera', especialidad: 'Bancos y tesorería', modulo: 'conciliaciones', coleccion: 'finmovs', accion: 'Cuentas atrasadas', grupo: 'pais', varios: 60, tope: 2, grado: 'finanzas',
      hace: 'Reúne los ingresos sin cobrar y los gastos sin pagar de meses anteriores.', limite: 'No mueve dinero, no paga y no cambia el estado de una cuenta.',
      preparar({ registros, hoy, pais }) {
        const l = vivas(registros, r => { const e = norm(r.estado), cobrar = r.tipo === 'ingreso' && ['esperado', 'facturado'].includes(e), pagar = r.tipo === 'egreso' && e === 'pendiente' && r.pagada !== true, p = text(r.periodo, 7); exigir(!esPrueba(r) && norm(r.categoria || r.clase) !== 'comisionesasesores' && (cobrar || pagar), 'La cuenta ya está cerrada.'); exigir(/^\d{4}-\d{2}$/.test(p) && p < hoy.slice(0, 7), 'La cuenta es del mes en curso.'); const v = numero(r.pendiente == null ? r.valor : r.pendiente), m = moneda(r); exigir(v > 0 && m, 'La cuenta no tiene monto o moneda.'); return { id: r.id, cobrar, p, v, m, c: text(r.concepto || r.categoria, 70) }; }).sort((a, b) => a.p.localeCompare(b.p));
        const bloque = (q, t) => { const x = l.filter(z => z.cobrar === q); return x.length ? `\n${t}: ${sumas(x.map(z => [z.v, z.m]))}\n${x.slice(0, 6).map(z => `- ${z.c || 'Sin concepto'}, ${MES(z.p)}: ${dinero(z.v, z.m)}`).join('\n')}${x.length > 6 ? '\n- y ' + (x.length - 6) + ' más' : ''}` : ''; };
        return { clave: 'tesoreria|' + pais, titulo: 'Cuentas de meses anteriores', motivo: (l.length === 1 ? '1 cuenta abierta' : l.length + ' cuentas abiertas') + ' desde ' + MES(l[0].p), prioridad: 2, sujeto: { id: 'tesoreria-' + pais, nombre: 'Tesorería de ' + PAIS[pais] }, texto: `Revisa con el banco las cuentas que quedaron abiertas.${bloque(true, 'Por cobrar')}${bloque(false, 'Por pagar')}`, revisar: ['Busca cada una en el extracto antes de cerrarla.'], hechos: { c: l.map(z => [z.id, z.v, z.m]) } };
      }
    },
    custodia: {
      nombre: 'Custodia', area: 'administracion', especialidad: 'Archivo administrativo y estados de cuenta', modulo: 'cobros', coleccion: 'carteraPrimas', accion: 'Estado de cuenta atrasado', tope: 15,
      hace: 'Encuentra las aseguradoras cuyo último estado de cuenta tiene más de 35 días.', limite: 'No descarga estados de cuenta y no cambia la cartera.',
      preparar({ registros, aseguradora, ultimoCorte, hoy, pais }) {
        exigir(nombreDe(aseguradora), 'La cartera no tiene una aseguradora.'); exigir(!esPrueba(registros[0]), 'Es un registro de prueba.'); const f = fecha(ultimoCorte); exigir(f, 'No hay una fecha de corte para comparar.'); const d = dias(f, hoy); exigir(d > 35, 'El estado de cuenta está al día.');
        return { clave: text(aseguradora.id, 180) + '|' + pais, titulo: 'Estado de cuenta atrasado', motivo: 'Último corte: ' + enLetras(f), prioridad: d > 65 ? 1 : 2, sujeto: sujeto(aseguradora, aseguradora.id), texto: `Pide a {nombre} el estado de cuenta más reciente. El último que está en la plataforma tiene corte del ${enLetras(f)}, así que la cartera puede mostrar cuotas que ya se pagaron. Cuando llegue, impórtalo en Cobros.`, revisar: ['Comprueba si ya llegó por correo.'], hechos: { f, mes: hoy.slice(0, 7) } };
      }
    },
    docelia: {
      nombre: 'Docelia', area: 'conocimiento', especialidad: 'Expediente documental', modulo: 'polizas', coleccion: 'polizas', accion: 'Expediente incompleto', tope: 15,
      hace: 'Encuentra las pólizas que empezaron en los últimos 60 días y no tienen ningún documento en la ficha del cliente.', limite: 'No sube, no mueve y no borra documentos.',
      preparar({ registros, cliente, aseguradora, hoy }) {
        const p = registros[0], ini = fecha(p.vigenciaInicio); clienteValido(cliente); exigir(!esPrueba(p) && ['vigente', 'porrenovar'].includes(norm(p.estado)) && text(p.numero), 'La póliza no está vigente o no tiene número.'); exigir(ini, 'La póliza no tiene una fecha de inicio válida.');
        const d = dias(ini, hoy); exigir(d >= 3 && d <= 60, 'La póliza no empezó en los últimos 60 días.');
        exigir(!text(p.documentRef || p.policyDocumentRef || p.documentoUrl || p.driveUrl) && ![].concat(cliente.documentos || []).some(x => x && (!text(x.polizaId) || text(x.polizaId) === p.id)), 'El expediente ya tiene documentos.');
        return { clave: text(p.id, 180), titulo: 'Expediente sin documentos', motivo: 'Póliza desde el ' + enLetras(ini) + ', sin documentos', prioridad: d > 30 ? 1 : 2, sujeto: sujeto(cliente, cliente.id), texto: `Completa el expediente de {nombre}. La ${polizaTxt(p, aseguradora)} está vigente desde el ${enLetras(ini)} y no hay documentos en la ficha. Vincula:\n- la póliza emitida\n- la solicitud firmada\n- el comprobante del primer pago, si ya pagó`, revisar: ['Busca primero en el Drive del cliente.'], hechos: { ini } };
      }
    },
    vigilia: {
      nombre: 'Vigilia', area: 'tecnologia', especialidad: 'Integridad y excepciones', modulo: 'polizas', coleccion: 'polizas', accion: 'Datos por corregir', tope: 20,
      hace: 'Encuentra pólizas que figuran vigentes con la fecha vencida o con datos básicos sin completar.', limite: 'No corrige la póliza ni supone el dato que falta.',
      preparar({ registros, cliente, sucesoras, hoy }) {
        const p = registros[0]; exigir(!esPrueba(p) && !esPrueba(cliente), 'Es un registro de prueba.'); exigir(['vigente', 'porrenovar'].includes(norm(p.estado)), 'La póliza no figura vigente.');
        const fin = fecha(p.vigenciaFin), ini = fecha(p.vigenciaInicio), f = []; if (fin && dias(fin, hoy) > 0 && !p.renovadaPor && !(sucesoras || []).length) f.push('figura vigente, pero venció el ' + enLetras(fin)); if (!fin) f.push('no tiene fecha de vencimiento'); if (!ini) f.push('no tiene fecha de inicio'); if (ini && fin && fin <= ini) f.push('el vencimiento es anterior al inicio'); if (!text(p.numero)) f.push('no tiene número'); if (!text(p.aseguradoraId)) f.push('no tiene aseguradora'); if (!moneda(p) && !moneda({ moneda: p.divisa })) f.push('no tiene moneda'); if (!nombreDe(cliente)) f.push('no tiene un cliente vinculado');
        exigir(f.length, 'Los datos de la póliza están completos.');
        return { clave: text(p.id, 180), titulo: 'Datos por corregir', motivo: f[0][0].toUpperCase() + f[0].slice(1), prioridad: f.length > 1 || /venció/.test(f[0]) ? 1 : 2, sujeto: nombreDe(cliente) ? sujeto(cliente, cliente.id) : { id: text(p.id, 180), nombre: text(p.numero) ? 'Póliza ' + text(p.numero, 60) : 'Póliza sin número' }, texto: `Corrige la ${text(p.numero) ? polizaTxt(p) : 'póliza'} de {nombre}:\n${f.map(x => '- ' + x).join('\n')}\nUsa la póliza emitida por la aseguradora como fuente.`, revisar: ['Si se renovó, registra la renovación en lugar de cambiar la fecha.'], hechos: { f } };
      }
    },
    lumina: {
      nombre: 'Lúmina', area: 'marketing', especialidad: 'Contenidos y piezas', modulo: 'marketing', coleccion: 'marketingPieces', accion: 'Pieza por completar', tope: 20, grado: 'marketing', fuente: 'raiz', soloPais: true, servidor: true,
      hace: 'Revisa las piezas de los próximos 7 días y señala lo que falta o espera aprobación.', limite: 'No aprueba, no cambia fechas y no publica.',
      preparar({ registros, faltantes, hoy }) {
        const p = registros[0], f = fecha(p.fecha), d = f ? dias(hoy, f) : -1, t = text(p.titulo || p.codigo, 120); exigir(d >= 0 && d <= 7, 'La pieza no sale en los próximos 7 días.'); exigir(['borrador', 'por_aprobar', 'rechazada'].includes(p.estado), 'La pieza ya está aprobada o programada.');
        const l = faltantes(p), espera = p.estado === 'por_aprobar';
        return { clave: text(p.id, 180), titulo: espera ? 'Pieza por aprobar' : 'Pieza por completar', motivo: 'Sale el ' + enLetras(f) + (l.length ? '; falta ' + y(l) : ''), prioridad: d <= 2 ? 1 : 2, sujeto: { id: text(p.id, 180), nombre: t.replace(/[{}]/g, '') }, texto: `La pieza «{nombre}»${text(p.canal) ? ' para ' + text(p.canal, 60) : ''} sale el ${enLetras(f)}. ${l.length ? 'Falta:\n' + l.map(x => '- ' + x).join('\n') : espera ? 'Tiene sus datos completos y espera la aprobación de Dirección en Marketing.' : 'Tiene sus datos completos: envíala a aprobación en Marketing.'}`, revisar: ['Comprueba que el texto y la imagen correspondan al país.'], hechos: { f, e: p.estado, l } };
      }
    },
    metria: {
      nombre: 'Metria', area: 'marketing', especialidad: 'Resultados y atribución', modulo: 'leads', coleccion: 'negocios', accion: 'Resultados del mes', grupo: 'pais', varios: 500, tope: 2, grado: 'marketing', servidor: true,
      hace: 'Al cerrar cada mes cuenta las oportunidades por canal y cuántas se ganaron.', limite: 'No atribuye una venta sin canal registrado y no cambia oportunidades.',
      preparar({ registros, hoy, pais }) {
        const d = new Date(Date.UTC(Number(hoy.slice(0, 4)), Number(hoy.slice(5, 7)) - 2, 1)).toISOString().slice(0, 7), l = registros.filter(n => !esPrueba(n) && fecha(n.creado).slice(0, 7) === d); exigir(l.length, 'No hubo oportunidades el mes pasado.');
        const m = new Map(); l.forEach(n => { const c = text(n.canal || n.origen, 60) || 'Sin canal registrado', x = m.get(c) || [0, 0]; x[0]++; if (['emitido', 'ganado'].includes(norm(n.etapa))) x[1]++; m.set(c, x); });
        const o = [...m].sort((a, b) => b[1][0] - a[1][0] || a[0].localeCompare(b[0])), sin = (m.get('Sin canal registrado') || [0])[0];
        return { clave: 'mes|' + d + '|' + pais, titulo: 'Resultados de ' + MES(d), motivo: (l.length === 1 ? '1 oportunidad' : l.length + ' oportunidades') + (sin ? ', ' + sin + ' sin canal' : ''), prioridad: 3, sujeto: { id: 'mes-' + d + '-' + pais, nombre: 'Marketing de ' + PAIS[pais] }, texto: `Oportunidades de ${MES(d)} por canal:\n${o.slice(0, 12).map(([c, x]) => `- ${c}: ${x[0]}, ${x[1] === 1 ? '1 ganada' : x[1] + ' ganadas'}`).join('\n')}${sin ? '\nCompleta el canal de las que no lo tienen para saber de dónde llegan.' : ''}`, revisar: ['Las ventas pueden cerrarse después: este conteo es de hoy.'], hechos: { d, t: l.length, sin } };
      }
    },
    seguria: {
      nombre: 'Seguria', area: 'tecnologia', especialidad: 'Permisos y confidencialidad', modulo: 'equipo', coleccion: 'members', accion: 'Acceso por revisar', tope: 15, grado: 'direccion', fuente: 'raiz', soloPais: true, servidor: true,
      hace: 'Revisa las cuentas activas: asesores sin su ficha, cuentas sin país y accesos de personas que ya no están activas.', limite: 'No cambia roles, no bloquea cuentas y nunca lee claves.',
      preparar({ registros, asesor }) {
        const m = registros[0], e = [m.status, m.estado].map(norm).filter(Boolean); exigir(e.length && e.every(x => ['active', 'activo'].includes(x)) && m.active !== false && m.inactivo !== true, 'La cuenta no está activa.');
        const roles = [].concat(m.roles || m.role || []).map(norm), aid = text(m.advisorId || m.asesorId, 180), f = [];
        if (!roles.length) f.push('no tiene un rol asignado'); if (!paises(m).length) f.push('no tiene un país asignado, así que no ve registros');
        if (!aid && roles.length && roles.every(r => r.includes('asesor') || r === 'comercial')) f.push('es asesor y no está vinculada a su ficha, así que no ve su cartera'); if (aid && !asesor) f.push('está vinculada a una ficha de asesor que no existe'); if (asesor && (asesor.activo === false || ['inactivo', 'inactiva', 'retirado', 'suspendido'].includes(norm(asesor.estado)))) f.push('sigue activa, pero la persona figura inactiva en Equipo');
        exigir(f.length, 'El acceso está en orden.'); const n = nombreDe({ nombre: m.nombre || m.displayName || m.name }) || nombreDe(asesor) || 'Cuenta sin nombre';
        return { clave: text(m.id, 180), titulo: 'Acceso por revisar', motivo: 'La cuenta ' + f[0], prioridad: /sigue activa/.test(f.join()) ? 1 : 2, sujeto: { id: text(m.id, 180), nombre: n }, texto: `Revisa la cuenta de {nombre} en Equipo:\n${f.map(x => '- ' + x).join('\n')}`, revisar: ['Confirma con la persona antes de cambiar su acceso.'], hechos: { f } };
      }
    }
  };
  function paises(m) { return [...new Set([].concat(m.countries || [], m.paises || []).map(x => text(x, 8).toUpperCase()))].filter(x => PAIS[x]); }
};
module.exports.GRADOS = GRADOS;
