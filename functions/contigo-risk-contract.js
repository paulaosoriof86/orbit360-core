'use strict';
// Gravicentra Insurance · Administración de riesgos: reglas puras.
// Un solo dominio de riesgos para el equipo y para A&S Contigo. Las escalas son
// ordinales y configurables: ordenan la conversación, no miden frecuencia, pérdida
// esperada ni cobertura. Sin datos suficientes el resultado es «No evaluado», nunca bajo.

class Rechazo extends Error { constructor(code, message) { super(message); this.code = code; } }
const falla = (code, msg) => { throw new Rechazo(code, msg); };
const text = (v, m = 400) => String(v == null ? '' : v).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim().slice(0, m);
const norm = v => text(v, 160).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
const fecha = v => { const s = text(v, 10); if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return ''; const d = new Date(s + 'T12:00:00Z'); return !isNaN(d) && d.toISOString().slice(0, 10) === s ? s : ''; };
const ZONA = { GT: 'America/Guatemala', CO: 'America/Bogota' };
const hoyEn = (pais, iso) => new Intl.DateTimeFormat('en-CA', { timeZone: ZONA[pais] || ZONA.GT, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso));

/* ---- biblioteca: preguntas por actividad, sin nacionalidad ni rasgos personales ---- */
// Recoge las 24 exposiciones de la matriz de integración de A&S Contigo y las preguntas de la maqueta V2.1.
const BIBLIOTECA_VERSION = 'AYS-BR-1';
const G = (id, nombre, tipo, icono, lema, filas) => ({ id, nombre, tipo, icono, lema, items: filas.map(([proceso, evento, pregunta, control, prueba, accion, responsable], i) => ({ id: id + '-' + (i + 1), grupo: id, proceso, evento, pregunta, control, prueba, accion, responsable })) });
const BIBLIOTECA = [
  G('auto', 'Vehículo y viajes', 'persona', 'vehiculos', 'El automóvil y los desplazamientos de cada día', [
    ['Antes de salir', 'Quedarse sin vehículo de un día para otro', '¿Hay otra forma acordada de moverse si el vehículo queda fuera de servicio?', 'Alternativa de transporte acordada', 'Probar la alternativa un día normal', 'Acordar una alternativa de transporte y probarla una vez.', 'Titular'],
    ['En el camino', 'No poder pedir asistencia a tiempo', '¿El número de asistencia se puede consultar sin señal de internet?', 'Contactos de asistencia disponibles sin conexión', 'Buscar el contacto con el teléfono en modo avión', 'Guardar el número de asistencia en el teléfono y en la guantera.', 'Titular'],
    ['Después de un accidente', 'Demorar el reclamo por falta de documentos', '¿Todas las personas que conducen saben qué documentos pedir y a quién llamar?', 'Guía corta dentro del vehículo', 'Repasar los pasos con quienes conducen', 'Dejar en el vehículo la tarjeta del seguro y los pasos a seguir.', 'Titular']
  ]),
  G('hogar', 'Hogar y familia', 'persona', 'patrimonio', 'La casa, la familia y lo que hay dentro', [
    ['Emergencia en casa', 'No lograr reunirse después de una emergencia', '¿La familia tiene un punto de encuentro y uno alterno?', 'Plan familiar con dos puntos de encuentro', 'Hacer un simulacro con toda la familia', 'Acordar dos puntos de encuentro y practicar la salida.', 'Familia'],
    ['Bienes y documentos', 'Perder la prueba de lo que había en casa', '¿Existe un inventario con fotos guardado fuera de la casa?', 'Inventario con copia en otro lugar', 'Abrir la copia desde otro equipo', 'Fotografiar los bienes principales y guardar la copia fuera de casa.', 'Titular'],
    ['Instalaciones', 'Daño por agua, gas o electricidad', '¿Todos saben cerrar el agua, el gas y la electricidad?', 'Revisión periódica de instalaciones', 'Cerrar y abrir cada llave una vez al año', 'Identificar las llaves de paso y revisar las instalaciones.', 'Titular']
  ]),
  G('ingresos', 'Trabajo e ingresos', 'persona', 'maletin', 'Lo que sostiene a la familia cada mes', [
    ['Ingreso principal', 'Dejar de recibir el ingreso principal', '¿Los gastos esenciales están cubiertos si el ingreso se detiene tres meses?', 'Reserva para gastos esenciales', 'Comparar la reserva con los gastos de un trimestre', 'Calcular los gastos esenciales y definir una reserva.', 'Titular'],
    ['Actividad independiente', 'No cumplir una entrega por enfermedad o accidente', '¿Otra persona podría terminar un trabajo en curso con lo que está escrito?', 'Relevo e instrucciones por escrito', 'Entregar un trabajo con apoyo del relevo', 'Escribir los pasos de cada trabajo y acordar un relevo.', 'Titular'],
    ['Información de trabajo', 'Perder los archivos del equipo principal', '¿Se ha recuperado alguna vez un archivo desde la copia?', 'Copia separada y probada', 'Recuperar un archivo de la copia', 'Crear una copia automática y probar que se recupera.', 'Titular']
  ]),
  G('salud_familia', 'Salud y cuidados', 'persona', 'proteccion', 'La atención médica y quien depende de ella', [
    ['Urgencia médica', 'No saber a dónde acudir ni qué autorizar', '¿La familia sabe a qué hospital ir y qué pide la póliza antes de ingresar?', 'Hoja de urgencias con hospital y contactos', 'Llamar al número de asistencia y confirmar los pasos', 'Preparar una hoja de urgencias y compartirla en casa.', 'Familia'],
    ['Personas a cargo', 'Falta de quien cuida a un familiar', '¿Hay una segunda persona que pueda cuidar a quien lo necesita?', 'Relevo de cuidado acordado', 'Practicar un día con el relevo', 'Acordar un relevo y dejarle las indicaciones por escrito.', 'Familia'],
    ['Cambios en la familia', 'Beneficiarios o asegurados desactualizados', '¿Se revisaron los beneficiarios después del último cambio familiar?', 'Revisión anual de beneficiarios', 'Comparar la póliza con la familia de hoy', 'Revisar con el asesor los beneficiarios y asegurados.', 'Titular']
  ]),
  G('viajes', 'Viajes y responsabilidad', 'persona', 'sol', 'Fuera de casa y frente a otras personas', [
    ['Viajes', 'Necesitar ayuda lejos de casa', '¿Está claro en qué países funciona la póliza y a qué número llamar?', 'Documentos y contactos para el viaje', 'Consultar el alcance antes de salir', 'Revisar con el asesor el alcance del seguro antes de viajar.', 'Titular'],
    ['Bienes de otras personas', 'Dañar algo que pertenece a otra persona', '¿Se dejan por escrito las condiciones cuando se reciben bienes ajenos?', 'Constancia de entrega y devolución', 'Revisar la última constancia', 'Registrar la entrega y devolución de bienes ajenos.', 'Titular'],
    ['Vida digital', 'Perder el acceso a fotos, documentos o cuentas', '¿Se puede recuperar la información si se pierde el teléfono?', 'Copia de seguridad y acceso alterno', 'Recuperar un archivo desde otro equipo', 'Activar la copia automática y probarla.', 'Titular']
  ]),
  G('comercio', 'Comercio y distribución', 'empresa', 'caja', 'Del inventario a la entrega', [
    ['Inventario', 'Pérdida de mercadería en una sola bodega', '¿Se sabe cuánto valor hay en cada ubicación en el mes más alto del año?', 'Valor por ubicación actualizado cada mes', 'Comparar un conteo físico con el sistema', 'Registrar el valor máximo por ubicación y conciliarlo.', 'Bodega'],
    ['Despacho', 'Cierre de la bodega principal', '¿Se puede despachar desde otro lugar si la bodega cierra una semana?', 'Punto alterno de despacho', 'Hacer un despacho real desde el punto alterno', 'Definir el punto alterno y probar un despacho.', 'Operaciones'],
    ['Proveedores', 'Falta del producto que más se vende', '¿Hay un segundo proveedor comprobado para la línea principal?', 'Proveedor alterno comprobado', 'Pedir una muestra y medir el tiempo', 'Calificar un segundo proveedor.', 'Compras']
  ]),
  G('logistica', 'Transporte de carga', 'empresa', 'mapa', 'La mercadería en movimiento', [
    ['Cambio de manos', 'Entrega sin constancia de quién recibió', '¿Cada traslado deja nombre, hora y estado de la carga al recibirla?', 'Constancia en cada cambio de manos', 'Reconstruir un traslado terminado', 'Exigir constancia de recepción en cada traslado.', 'Logística'],
    ['Rutas', 'Ruta cerrada o insegura', '¿Hay una ruta alterna aprobada para los destinos principales?', 'Ruta alterna aprobada', 'Hacer un viaje por la ruta alterna', 'Aprobar rutas alternas y medir su tiempo.', 'Despacho'],
    ['Transportistas', 'Carga en manos de un tercero sin respaldo', '¿Se revisó el contrato y el seguro de cada transportista este año?', 'Revisión anual de contratos y seguros', 'Revisar el expediente de un transportista', 'Pedir contrato y seguro vigente a cada transportista.', 'Contratos']
  ]),
  G('industria', 'Industria y producción', 'empresa', 'engranaje', 'La línea que no puede parar', [
    ['Línea crítica', 'Paro del equipo que limita la producción', '¿Está probado cómo producir si ese equipo se detiene?', 'Plan de producción alterna', 'Producir un lote por la vía alterna', 'Documentar y probar la producción alterna.', 'Producción'],
    ['Repuestos', 'Espera larga por un repuesto esencial', '¿Se conoce el plazo real del repuesto que detendría la planta?', 'Repuesto crítico en existencia', 'Contar el repuesto y confirmar su plazo', 'Identificar los repuestos críticos y su plazo.', 'Mantenimiento'],
    ['Incendio y explosión', 'Fuego en planta o bodega', '¿Los sistemas contra incendio se probaron en los últimos doce meses?', 'Mantenimiento de sistemas contra incendio', 'Revisar la constancia de la última prueba', 'Programar la prueba anual y guardar la constancia.', 'Seguridad'],
    ['Calidad por lote', 'Un defecto que llega a varios clientes', '¿Se puede separar un lote completo antes de despacharlo?', 'Trazabilidad por lote', 'Rastrear un lote desde la entrega hasta la materia prima', 'Ensayar el retiro de un lote.', 'Calidad']
  ]),
  G('obra', 'Construcción', 'empresa', 'edificio', 'Cada fase de la obra y sus contratistas', [
    ['Cambio de alcance', 'Obra distinta a la que se aseguró', '¿Los cambios de alcance se avisan antes de ejecutarlos?', 'Registro de cambios aprobado', 'Comparar el avance con el contrato', 'Avisar cada cambio de alcance y registrar su aprobación.', 'Supervisión'],
    ['Contratistas', 'Accidente entre frentes que trabajan a la vez', '¿Hay una revisión diaria de los trabajos que coinciden?', 'Reunión diaria de coordinación', 'Revisar las actas de una semana', 'Asignar quién coordina los frentes simultáneos.', 'Supervisión'],
    ['Terceros', 'Daño a vecinos o a la vía pública', '¿Existe un registro del estado de los inmuebles vecinos antes de iniciar?', 'Acta previa de colindancias', 'Revisar las actas firmadas', 'Levantar actas con fotos antes de iniciar.', 'Dirección de obra'],
    ['Equipo compartido', 'Obra detenida por un solo equipo', '¿Se sabe qué fecha clave depende de un único equipo?', 'Secuencia alterna y equipo sustituto', 'Comparar el cronograma con los equipos disponibles', 'Definir un equipo sustituto para la fecha clave.', 'Supervisión']
  ]),
  G('servicios', 'Servicios profesionales', 'empresa', 'personas', 'El conocimiento y la información de los clientes', [
    ['Personas clave', 'Ausencia de quien dirige la cuenta', '¿Otra persona puede continuar un proyecto con lo que está escrito?', 'Bitácora de decisiones', 'Hacer un relevo de una semana', 'Documentar las cuentas principales y ensayar un relevo.', 'Dirección'],
    ['Información', 'Robo o pérdida de datos de clientes', '¿Los accesos se retiran el mismo día en que alguien se va?', 'Revisión de accesos y doble verificación', 'Revisar los accesos de la última salida', 'Activar doble verificación y revisar accesos.', 'Tecnología'],
    ['Trabajo entregado', 'Reclamo por un error profesional', '¿Una segunda persona revisa el trabajo antes de entregarlo?', 'Revisión por una segunda persona', 'Revisar cinco entregas recientes', 'Definir qué entregas llevan segunda revisión.', 'Operaciones'],
    ['Alcance del contrato', 'Entregar algo distinto a lo que se contrató', '¿Los cambios que pide el cliente se aprueban por escrito?', 'Aprobación escrita de cambios', 'Revisar los cambios de un proyecto terminado', 'Pedir aprobación escrita antes de ejecutar un cambio.', 'Operaciones']
  ]),
  G('flotillas', 'Flotillas', 'empresa', 'tablero', 'Vehículos, conductores y rutas de trabajo', [
    ['Conductores', 'Accidente con un conductor sin habilitación vigente', '¿Se revisa la licencia antes de asignar un vehículo?', 'Revisión de licencias con fecha', 'Revisar las licencias de diez conductores', 'Llevar un control de vencimiento de licencias.', 'Flota'],
    ['Mantenimiento', 'Unidad en la calle con mantenimiento vencido', '¿El despacho bloquea las unidades con mantenimiento vencido?', 'Bloqueo de unidades vencidas', 'Cruzar salidas con mantenimiento', 'Bloquear las salidas de unidades vencidas.', 'Flota'],
    ['Uso del vehículo', 'Uso distinto al que declara la póliza', '¿El uso real de cada unidad coincide con el de la póliza?', 'Revisión trimestral del uso', 'Comparar la lista de unidades con las pólizas', 'Actualizar con el asesor el uso de cada unidad.', 'Administración']
  ]),
  G('clinicas', 'Clínicas y centros de salud', 'empresa', 'birrete', 'La atención que no puede interrumpirse', [
    ['Servicios de apoyo', 'Corte de energía o agua durante la atención', '¿La planta eléctrica se prueba con carga cada mes?', 'Prueba mensual de respaldo', 'Revisar la bitácora de pruebas', 'Programar la prueba mensual y registrar el resultado.', 'Mantenimiento'],
    ['Agenda y expedientes', 'Quedarse sin agenda ni expedientes', '¿Se puede atender un día completo sin el sistema?', 'Procedimiento en papel', 'Trabajar una mañana sin sistema', 'Preparar y ensayar el procedimiento en papel.', 'Administración'],
    ['Responsabilidad', 'Reclamo de un paciente', '¿Cada profesional tiene su respaldo vigente y archivado?', 'Archivo de respaldos profesionales', 'Revisar el expediente de tres profesionales', 'Reunir y revisar los respaldos vigentes.', 'Dirección médica']
  ])
];
const ITEMS = new Map(BIBLIOTECA.flatMap(g => g.items.map(i => [i.id, Object.assign({ grupoNombre: g.nombre, tipo: g.tipo, icono: g.icono }, i)])));

/* ---- método ---- */
const IMPACTOS = { economico: 'Dinero', operacion: 'Operación', personas: 'Personas', legal: 'Legal', reputacion: 'Reputación' };
const METODO_BASE = {
  version: 'AYS-MR-1',
  probabilidad: ['Muy poco frecuente', 'Poco frecuente', 'Ocasional', 'Frecuente', 'Muy frecuente'],
  impacto: ['Mínimo', 'Menor', 'Moderado', 'Mayor', 'Crítico'],
  niveles: [{ id: 'bajo', nombre: 'Bajo' }, { id: 'medio', nombre: 'Medio' }, { id: 'alto', nombre: 'Alto' }, { id: 'critico', nombre: 'Crítico' }],
  // filas: probabilidad; columnas: impacto. Tabla explícita, no producto de números.
  tabla: [[0, 0, 0, 1, 2], [0, 0, 1, 1, 2], [0, 1, 1, 2, 3], [0, 1, 2, 2, 3], [1, 1, 2, 3, 3]],
  revisionMeses: [12, 12, 6, 3]
};
function validarMetodo(m) {
  m = m || {};
  const cinco = (l, n) => { const r = [].concat(l || []).map(x => text(x, 40)); if (r.length !== 5 || r.some(x => !x) || new Set(r.map(norm)).size !== 5) falla('METODO', 'La escala de ' + n + ' necesita cinco nombres distintos.'); return r; };
  const tabla = [].concat(m.tabla || []).map(f => [].concat(f || []).map(Number));
  if (tabla.length !== 5 || tabla.some(f => f.length !== 5 || f.some(x => ![0, 1, 2, 3].includes(x)))) falla('METODO', 'La tabla de prioridad está incompleta.');
  for (let p = 0; p < 5; p++) for (let i = 0; i < 5; i++) if ((p && tabla[p][i] < tabla[p - 1][i]) || (i && tabla[p][i] < tabla[p][i - 1])) falla('METODO', 'La prioridad no puede bajar cuando suben la probabilidad o el impacto.');
  const revisionMeses = [].concat(m.revisionMeses || []).map(Number);
  if (revisionMeses.length !== 4 || revisionMeses.some(x => !Number.isInteger(x) || x < 1 || x > 36)) falla('METODO', 'Indica cada cuántos meses se revisa cada nivel, de 1 a 36.');
  return { probabilidad: cinco(m.probabilidad, 'probabilidad'), impacto: cinco(m.impacto, 'impacto'), niveles: METODO_BASE.niveles, tabla, revisionMeses };
}
const grado = v => { if (v == null || v === '') return null; const n = Number(v); return Number.isInteger(n) && n >= 1 && n <= 5 ? n : falla('GRADO', 'Elige un valor de la escala.'); };
function impactosDe(v) { const o = {}; Object.keys(IMPACTOS).forEach(k => { o[k] = grado(v && v[k]); }); return o; }
const mayor = o => Object.values(o || {}).reduce((a, b) => b != null && (a == null || b > a) ? b : a, null);
// El nivel sale de la tabla del método y del impacto más alto. Sin probabilidad, impacto o motivo: no evaluado.
function nivelDe(ev, metodo) {
  const p = ev && ev.probabilidad, i = mayor(ev && ev.impactos);
  if (p == null || i == null || !text(ev.motivo)) return null;
  return metodo.niveles[metodo.tabla[p - 1][i - 1]].id;
}

/* ---- expediente ---- */
const ESTADOS = { borrador: 'Borrador', en_revision: 'En revisión', validado: 'Validado', compartido: 'Compartido', archivado: 'Archivado' };
const CONTROL = { previsto: 'Por implementar', declarado: 'Declarado', implementado: 'Implementado', verificado: 'Verificado', insuficiente: 'Insuficiente' };
const PROTECCION = { dato_faltante: 'Falta información', por_revisar: 'Por revisar', revisada: 'Revisada', insuficiente: 'Requiere ajuste' };
const TRATAMIENTO = { evitar: 'Evitar', reducir: 'Reducir', transferir: 'Transferir', aceptar: 'Aceptar' };
const ACCION = { pendiente: 'Pendiente', en_curso: 'En curso', hecha: 'Hecha', verificada: 'Verificada', cancelada: 'Cancelada' };
const FUENTE = { cliente: 'Lo indicó el cliente', asesor: 'Lo identificó el asesor', documento: 'Consta en un documento', visita: 'Se vio en una visita' };
const una = (v, mapa, def, qué) => { const k = norm(v); if (!k) return def; if (!Object.hasOwn(mapa, k)) falla('OPCION', 'Revisa ' + qué + '.'); return k; };
const ident = (v, pre, usados) => { let s = text(v, 60); if (!/^[A-Za-z0-9_-]{1,60}$/.test(s)) s = ''; if (!s || usados.has(s)) { let n = usados.size + 1; while (usados.has(pre + n)) n++; s = pre + n; } usados.add(s); return s; };
const lista = (v, max, qué) => { const l = Array.isArray(v) ? v : []; if (l.length > max) falla('DEMASIADOS', `Un expediente admite hasta ${max} ${qué}.`); return l; };
function evaluacion(v) {
  v = v || {};
  return { probabilidad: grado(v.probabilidad), impactos: impactosDe(v.impactos), horizonte: text(v.horizonte, 80), motivo: text(v.motivo, 800), faltantes: text(v.faltantes, 500) };
}
// La evidencia sirve para el riesgo después de controles solo si alguien la verificó y no ha vencido.
const evidenciaVigente = (c, hoy) => c.estado === 'verificado' && !!c.evidencia.descripcion && !!c.evidencia.fecha && c.evidencia.fecha <= hoy && (!c.evidencia.vence || c.evidencia.vence >= hoy);
function limpiar(body, { hoy, polizas, metodo }) {
  body = body || {};
  const ids = new Set(), sub = new Set();
  const riesgos = lista(body.riesgos, 60, 'riesgos').map(r => {
    r = r || {};
    const evento = text(r.evento, 240); if (!evento) falla('EVENTO', 'Cada riesgo necesita decir qué puede pasar.');
    const controles = lista(r.controles, 20, 'controles por riesgo').map(c => {
      const nombre = text(c && c.nombre, 240); if (!nombre) falla('CONTROL', 'Escribe el nombre de cada control.');
      const ev = (c && c.evidencia) || {}, x = { id: ident(c.id, 'c', sub), nombre, responsable: text(c.responsable, 120), estado: una(c.estado, CONTROL, 'declarado', 'el estado del control'), evidencia: { descripcion: text(ev.descripcion, 500), fecha: fecha(ev.fecha), vence: fecha(ev.vence) } };
      if (x.estado === 'verificado' && (!x.evidencia.descripcion || !x.evidencia.fecha)) falla('EVIDENCIA', `Para marcar «${nombre}» como verificado, describe la evidencia y su fecha.`);
      if (x.evidencia.fecha > hoy) falla('EVIDENCIA', 'La fecha de la evidencia no puede ser futura.');
      return x;
    });
    const inherente = evaluacion(r.inherente), residual = evaluacion(r.residual);
    const conResidual = residual.probabilidad != null || mayor(residual.impactos) != null;
    if (conResidual && !controles.some(c => evidenciaVigente(c, hoy))) falla('RESIDUAL', `El riesgo después de controles de «${evento}» necesita al menos un control verificado con evidencia vigente.`);
    if (conResidual && !nivelDe(inherente, metodo)) falla('RESIDUAL', `Evalúa primero «${evento}» sin controles.`);
    const proteccion = lista(r.proteccion, 20, 'pólizas por riesgo').map(p => {
      const polizaId = text(p && p.polizaId, 180); if (!polizas.has(polizaId)) falla('POLIZA', 'Esa póliza no es de este cliente.');
      const doc = (p && p.documento) || {}, x = { id: ident(p.id, 'p', sub), polizaId, estado: una(p.estado, PROTECCION, 'por_revisar', 'la revisión de la póliza'), documento: { nombre: text(doc.nombre, 200), fecha: fecha(doc.fecha) }, nota: text(p.nota, 600), alternativa: text(p.alternativa, 600) };
      // Sin las condiciones a la vista no se afirma que protege ni que no protege.
      if (['revisada', 'insuficiente'].includes(x.estado) && (!x.documento.nombre || !x.documento.fecha || !x.nota)) falla('DOCUMENTO', 'Para cerrar la revisión de una póliza, indica el documento consultado, su fecha y la conclusión.');
      return x;
    });
    const acciones = lista(r.acciones, 20, 'acciones por riesgo').map(a => {
      const accion = text(a && a.accion, 300); if (!accion) falla('ACCION', 'Escribe qué hay que hacer en cada acción.');
      const x = { id: ident(a.id, 'a', sub), accion, tratamiento: una(a.tratamiento, TRATAMIENTO, 'reducir', 'el tratamiento'), responsable: text(a.responsable, 120), fecha: fecha(a.fecha), estado: una(a.estado, ACCION, 'pendiente', 'el estado de la acción'), evidencia: text(a.evidencia, 500), resultado: text(a.resultado, 500) };
      if (x.estado === 'verificada' && !x.resultado) falla('ACCION', `Para verificar «${accion}», escribe qué resultado se comprobó.`);
      return x;
    });
    const origen = text(r.biblioteca, 60);
    return { id: ident(r.id, 'r', ids), biblioteca: ITEMS.has(origen) ? origen : '', lugar: text(r.lugar, 160), proceso: text(r.proceso, 160), causa: text(r.causa, 400), evento, consecuencia: text(r.consecuencia, 400), fuente: una(r.fuente, FUENTE, 'asesor', 'la fuente'), confirmado: r.confirmado === true, inherente, residual, controles, proteccion, acciones, notaInterna: text(r.notaInterna, 1500), proximaRevision: fecha(r.proximaRevision) };
  });
  return { titulo: text(body.titulo, 160) || 'Administración de riesgos', objetivo: text(body.objetivo, 600), alcance: text(body.alcance, 600), periodo: text(body.periodo, 80), tipo: norm(body.tipo) === 'empresa' ? 'empresa' : 'persona', lugares: lista(body.lugares, 30, 'sedes').map(x => text(x, 160)).filter(Boolean), resumen: text(body.resumen, 2000), notasInternas: text(body.notasInternas, 4000), riesgos };
}
function faltaParaValidar(c, metodo) {
  const f = [];
  if (!c.objetivo) f.push('Escribe el objetivo de la revisión.');
  if (!c.alcance) f.push('Escribe el alcance: qué se revisó y qué no.');
  if (!c.riesgos.length) f.push('Agrega al menos un riesgo.');
  c.riesgos.forEach(r => {
    if (!nivelDe(r.inherente, metodo) && !r.inherente.faltantes) f.push(`«${r.evento}»: evalúalo con su motivo o escribe qué información falta.`);
    r.acciones.forEach(a => { if (!['cancelada'].includes(a.estado) && (!a.responsable || !a.fecha)) f.push(`«${a.accion}»: falta el responsable o la fecha.`); });
  });
  return f;
}
const MUEVE = {
  enviar: { de: ['borrador'], a: 'en_revision' }, devolver: { de: ['en_revision'], a: 'borrador', motivo: true, dirige: true },
  validar: { de: ['en_revision'], a: 'validado', dirige: true }, compartir: { de: ['validado'], a: 'compartido', dirige: true },
  retirar: { de: ['compartido'], a: 'validado', dirige: true }, reabrir: { de: ['validado', 'compartido', 'archivado'], a: 'borrador', motivo: true },
  archivar: { de: ['borrador', 'en_revision', 'validado', 'compartido'], a: 'archivado', motivo: true, dirige: true }
};

// Niveles y avisos que ven las dos pantallas; se recalculan siempre en el servidor.
function resumen(c, metodo, hoy) {
  const riesgos = c.riesgos.map(r => {
    const hay = r.controles.some(x => evidenciaVigente(x, hoy)), ini = nivelDe(r.inherente, metodo), res = hay ? nivelDe(r.residual, metodo) : null;
    return { id: r.id, inicial: ini, actual: res, nivel: res || ini, evidenciaVencida: r.controles.some(x => x.estado === 'verificado' && !evidenciaVigente(x, hoy)), revisar: !!r.proximaRevision && r.proximaRevision < hoy };
  });
  const acciones = c.riesgos.flatMap(r => r.acciones), abiertas = acciones.filter(a => ['pendiente', 'en_curso'].includes(a.estado));
  return { riesgos, total: riesgos.length, sinEvaluar: riesgos.filter(r => !r.nivel).length, prioritarios: riesgos.filter(r => ['alto', 'critico'].includes(r.nivel)).length, acciones: acciones.length, abiertas: abiertas.length, vencidas: abiertas.filter(a => a.fecha && a.fecha < hoy).length, porRevisar: c.riesgos.flatMap(r => r.proteccion).filter(p => ['dato_faltante', 'por_revisar'].includes(p.estado)).length, requiereRevision: riesgos.some(r => r.revisar || r.evidenciaVencida) };
}
// Lo que sale hacia el cliente: lista cerrada de campos, referencias opacas y nada interno.
function paraCliente(v, { metodo, hoy, ref, poliza }) {
  const s = resumen(v.contenido, metodo, hoy), nombre = id => id ? metodo.niveles.find(n => n.id === id) : null;
  return {
    revision: v.revision, validado: v.en.slice(0, 10), titulo: v.contenido.titulo, objetivo: v.contenido.objetivo, alcance: v.contenido.alcance, periodo: v.contenido.periodo, resumen: v.contenido.resumen, lugares: v.contenido.lugares, requiereRevision: s.requiereRevision,
    metodo: { probabilidad: metodo.probabilidad, impacto: metodo.impacto, niveles: metodo.niveles, tabla: metodo.tabla },
    riesgos: v.contenido.riesgos.map((r, i) => {
      const n = s.riesgos[i], ev = n.actual ? r.residual : r.inherente, g = ITEMS.get(r.biblioteca);
      return {
        ref: ref('riesgo', r.id), icono: g ? g.icono : 'riesgo', lugar: r.lugar, proceso: r.proceso, causa: r.causa, evento: r.evento, consecuencia: r.consecuencia, fuente: FUENTE[r.fuente], confirmado: r.confirmado,
        nivel: nombre(n.nivel), nivelInicial: nombre(n.inicial), conControles: !!n.actual, probabilidad: n.nivel ? ev.probabilidad : null, impacto: n.nivel ? mayor(ev.impactos) : null, motivo: n.nivel ? ev.motivo : '', faltantes: r.inherente.faltantes, evidenciaVencida: n.evidenciaVencida, proximaRevision: r.proximaRevision,
        controles: r.controles.map(c => ({ nombre: c.nombre, responsable: c.responsable, estado: c.estado, estadoNombre: c.estado === 'verificado' && !evidenciaVigente(c, hoy) ? 'Evidencia vencida' : CONTROL[c.estado], fecha: c.evidencia.fecha })),
        proteccion: r.proteccion.map(p => Object.assign({ estado: p.estado, estadoNombre: PROTECCION[p.estado], documento: p.documento.nombre, fecha: p.documento.fecha, nota: p.nota, alternativa: p.alternativa }, poliza(p.polizaId))),
        acciones: r.acciones.filter(a => a.estado !== 'cancelada').map(a => ({ ref: ref('accion', a.id), accion: a.accion, tratamiento: TRATAMIENTO[a.tratamiento], responsable: a.responsable, fecha: a.fecha, estado: a.estado, estadoNombre: ACCION[a.estado], vencida: ['pendiente', 'en_curso'].includes(a.estado) && !!a.fecha && a.fecha < hoy }))
      };
    })
  };
}

/* ---- autoevaluación del cliente ---- */
const RESPUESTAS = { si: 'Sí', en_parte: 'En parte', no: 'No', no_se: 'No lo sé', no_aplica: 'No aplica' };
function autoevaluacion(d) {
  const grupos = [...new Set([].concat(d.grupos || []).map(x => text(x, 40)))]; if (!grupos.length || grupos.some(g => !BIBLIOTECA.some(b => b.id === g))) falla('GRUPOS', 'Elige al menos un tema para revisar.');
  const respuestas = {}, notas = {}; Object.entries(d.respuestas || {}).forEach(([k, v]) => { const i = ITEMS.get(k); if (!i || !grupos.includes(i.grupo)) return; if (!Object.hasOwn(RESPUESTAS, v)) falla('RESPUESTA', 'Revisa las respuestas.'); respuestas[k] = v; const n = text(d.notas && d.notas[k], 600); if (n) notas[k] = n; });
  const total = grupos.reduce((a, g) => a + BIBLIOTECA.find(b => b.id === g).items.length, 0);
  return { grupos, respuestas, notas, total, contestadas: Object.keys(respuestas).length, completa: Object.keys(respuestas).length === total };
}
// Convierte la autoevaluación en un borrador para el asesor: son declaraciones, no evaluaciones.
function borradorDesde(auto, tipo) {
  return Object.entries(auto.respuestas).filter(([, v]) => v !== 'no_aplica').map(([k, v]) => {
    const i = ITEMS.get(k), nota = auto.notas && auto.notas[k];
    return { biblioteca: k, proceso: i.grupoNombre + ' · ' + i.proceso, evento: i.evento, fuente: 'cliente', confirmado: false, inherente: { faltantes: v === 'no_se' ? 'El cliente no conoce este dato. Falta confirmarlo.' : 'Falta confirmar y evaluar lo que indicó el cliente.' },
      controles: ['si', 'en_parte'].includes(v) ? [{ nombre: i.control, responsable: i.responsable, estado: 'declarado' }] : [], acciones: [], notaInterna: `Respuesta del cliente: ${RESPUESTAS[v]}.` + (nota ? ' ' + nota : '') };
  });
}

module.exports = { Rechazo, falla, text, norm, fecha, hoyEn, ZONA, BIBLIOTECA, BIBLIOTECA_VERSION, ITEMS, IMPACTOS, METODO_BASE, validarMetodo, nivelDe, mayor, ESTADOS, CONTROL, PROTECCION, TRATAMIENTO, ACCION, FUENTE, RESPUESTAS, MUEVE, limpiar, faltaParaValidar, resumen, paraCliente, autoevaluacion, borradorDesde, evidenciaVigente };
