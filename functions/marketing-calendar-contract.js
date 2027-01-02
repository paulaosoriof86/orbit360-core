'use strict';
// Gravicentra Insurance · contrato puro del calendario de marketing.
// Sin Firebase ni red: decide qué se guarda, qué exige aprobación y cuándo
// una pieza puede salir. La función y las pruebas usan estas mismas reglas.
const crypto = require('node:crypto');

const SCHEMA = 'gravicentra-marketing-piece-v1';
const ESTADOS = Object.freeze(['borrador', 'por_aprobar', 'aprobada', 'enviando', 'programada', 'por_verificar', 'publicada', 'reserva', 'diferida', 'vencida', 'rechazada']);
const CANALES = Object.freeze(['Facebook', 'Instagram Feed', 'Instagram Stories', 'Instagram Reels', 'LinkedIn', 'WhatsApp', 'Email', 'TikTok', 'YouTube']);
const ZONA = Object.freeze({ GT: { nombre: 'America/Guatemala', utc: -6 }, CO: { nombre: 'America/Bogota', utc: -5 } });
// Cambiar cualquiera de estos campos después de aprobar exige aprobar de nuevo.
const CONTENIDO = Object.freeze(['pais', 'fecha', 'hora', 'canal', 'formato', 'titulo', 'copy', 'cta', 'hashtags', 'medios', 'textoAlternativo']);
const DETALLE = Object.freeze(['audiencia', 'etapa', 'objetivo', 'pilar', 'porQueAhora', 'nota', 'fuente', 'pruebaRequerida']);
const BLOQUEADOS = new Set(['enviando', 'programada', 'por_verificar', 'publicada']);
const LIMITES = Object.freeze({ titulo: 240, copy: 5000, cta: 240, hashtags: 400, textoAlternativo: 1500, formato: 120, audiencia: 200, etapa: 80, objetivo: 120, pilar: 80, porQueAhora: 600, nota: 1000, fuente: 500, pruebaRequerida: 600 });

const texto = (v, max = 400) => String(v == null ? '' : v).replace(/\u0000/g, '').replace(/\r\n?/g, '\n').trim().slice(0, max);
const huella = v => crypto.createHash('sha256').update(JSON.stringify(v)).digest('hex');
class Rechazo extends Error { constructor(code, message) { super(message); this.code = code; } }
const rechazar = (code, message) => { throw new Rechazo(code, message); };

function fechaValida(v) {
  const s = texto(v, 10); if (!s) return '';
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s), d = m && new Date(s + 'T00:00:00Z');
  if (!m || isNaN(d) || d.toISOString().slice(0, 10) !== s) rechazar('FECHA_INVALIDA', 'La fecha no es válida.');
  return s;
}
function horaValida(v) {
  const s = texto(v, 5); if (!s) return '';
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(s)) rechazar('HORA_INVALIDA', 'La hora debe tener el formato 08:30.');
  return s;
}
function enlace(v) {
  const s = texto(v, 600); if (!s) return '';
  let u; try { u = new URL(s); } catch (_) { rechazar('ENLACE_INVALIDO', 'El enlace no es válido.'); }
  if (u.protocol !== 'https:') rechazar('ENLACE_INVALIDO', 'El enlace debe empezar con https.');
  return u.href;
}
// Imagen guardada en Gravicentra. Solo entra por ponerImagen; escribirla a mano no vale.
const PROPIA = /^media:mm_[a-f0-9]{24}\.(?:webp|png|jpg)$/;
function campos(input, propias) {
  const o = input || {}, out = {};
  for (const k of [...CONTENIDO, ...DETALLE]) {
    if (!Object.prototype.hasOwnProperty.call(o, k)) continue;
    if (k === 'pais') { const p = texto(o.pais, 2).toUpperCase(); if (!ZONA[p]) rechazar('PAIS_INVALIDO', 'Elige Guatemala o Colombia.'); out.pais = p; }
    else if (k === 'fecha') out.fecha = fechaValida(o.fecha);
    else if (k === 'hora') out.hora = horaValida(o.hora);
    else if (k === 'canal') { if (!CANALES.includes(o.canal)) rechazar('CANAL_INVALIDO', 'El canal no está en la lista.'); out.canal = o.canal; }
    else if (k === 'medios') { const a = Array.isArray(o.medios) ? o.medios : []; if (a.length > 10) rechazar('MEDIOS_INVALIDOS', 'Máximo 10 archivos por pieza.'); out.medios = a.map(v => PROPIA.test(v) && (propias || []).includes(v) ? v : enlace(v)).filter(Boolean); }
    else out[k] = texto(o[k], LIMITES[k]);
  }
  return out;
}
const codigoValido = v => { const c = texto(v, 80).toUpperCase(); if (!/^[A-Z0-9][A-Z0-9._-]{1,79}$/.test(c)) rechazar('CODIGO_INVALIDO', 'La pieza necesita un código.'); return c; };
const idDe = codigo => 'mk_' + huella(codigo).slice(0, 24);

function base(codigo) {
  return { schemaVersion: SCHEMA, id: idDe(codigo), codigo, pais: '', fecha: '', hora: '', canal: '', formato: '', titulo: '', copy: '', cta: '', hashtags: '', medios: [], textoAlternativo: '', audiencia: '', etapa: '', objetivo: '', pilar: '', porQueAhora: '', nota: '', fuente: '', pruebaRequerida: '', estado: 'borrador', proveedor: '', proveedorRef: '', url: '', version: 1, versionImportada: 0, huellaImportada: '', aprobacion: null, origen: 'plataforma' };
}
function crear(input, actor, ahora) {
  const c = campos(input), codigo = codigoValido(input && input.codigo);
  const p = Object.assign(base(codigo), c);
  if (!p.titulo) rechazar('TITULO_REQUERIDO', 'Escribe un título.');
  if (!p.pais) rechazar('PAIS_INVALIDO', 'Elige Guatemala o Colombia.');
  if (!p.canal) rechazar('CANAL_INVALIDO', 'Elige el canal.');
  return Object.assign(p, { creadoPor: actor, creadoEn: ahora, actualizadoPor: actor, actualizadoEn: ahora });
}

// Una fila importada trae hechos de otra herramienta (enlace, referencia), nunca
// una aprobación hecha en Gravicentra.
function deImportacion(fila, actor, ahora) {
  const p = crear(fila, actor, ahora);
  p.origen = 'importacion'; p.url = enlace(fila.url); p.proveedorRef = texto(fila.proveedorRef, 120); p.proveedor = ['Buffer', 'Metricool'].includes(fila.proveedor) ? fila.proveedor : '';
  let e = ESTADOS.includes(fila.estado) ? fila.estado : 'borrador';
  if (e === 'aprobada' || e === 'enviando' || e === 'rechazada') e = 'por_aprobar';
  if (e === 'publicada' && !p.url) e = 'por_verificar';
  if (e === 'programada' && !p.proveedorRef) e = 'por_verificar';
  p.estado = e; p.versionImportada = 1;
  p.huellaImportada = huellaFila(p);
  return p;
}
function huellaFila(p) { return huella([...CONTENIDO, ...DETALLE, 'estado', 'proveedor', 'proveedorRef', 'url'].map(k => p[k] == null ? '' : p[k])); }

// nueva | actualizada | igual | conservada (se trabajó en Gravicentra; manda lo de aquí)
function compararImportacion(actual, nueva) {
  if (!actual) return { resultado: 'nueva', pieza: nueva };
  if (actual.huellaImportada === nueva.huellaImportada) return { resultado: 'igual', pieza: actual };
  if (actual.version !== actual.versionImportada) {
    // La publicación real se reconoce aunque la pieza se haya editado aquí.
    if (nueva.url && !actual.url) return { resultado: 'actualizada', pieza: Object.assign({}, actual, { url: nueva.url, proveedor: nueva.proveedor || actual.proveedor, proveedorRef: nueva.proveedorRef || actual.proveedorRef, estado: 'publicada', huellaImportada: nueva.huellaImportada, actualizadoPor: nueva.actualizadoPor, actualizadoEn: nueva.actualizadoEn }) };
    return { resultado: 'conservada', pieza: actual };
  }
  const v = actual.version + 1;
  return { resultado: 'actualizada', pieza: Object.assign({}, nueva, { creadoPor: actual.creadoPor, creadoEn: actual.creadoEn, version: v, versionImportada: v }) };
}

function exigirVersion(p, version) { if (Number(version) !== p.version) rechazar('VERSION_CAMBIO', 'Otra persona cambió esta pieza. Vuelve a abrirla.'); }
function editar(p, patch, version, actor, ahora, nuevas) {
  exigirVersion(p, version);
  const c = campos(patch, [...(p.medios || []), ...(nuevas || [])]), cambia = Object.keys(c).filter(k => JSON.stringify(c[k]) !== JSON.stringify(p[k]));
  const contenido = cambia.filter(k => CONTENIDO.includes(k));
  if (contenido.length && BLOQUEADOS.has(p.estado)) rechazar('PIEZA_BLOQUEADA', p.estado === 'publicada' ? 'Ya está publicada; no se puede cambiar.' : 'Ya está programada fuera de Gravicentra; primero hay que retirarla allí.');
  if (!cambia.length) return p;
  const n = Object.assign({}, p, c, { version: p.version + 1, actualizadoPor: actor, actualizadoEn: ahora });
  if (!n.titulo) rechazar('TITULO_REQUERIDO', 'Escribe un título.');
  if (contenido.length && ['aprobada', 'rechazada'].includes(p.estado)) { n.estado = p.estado === 'aprobada' ? 'por_aprobar' : 'borrador'; n.aprobacion = null; }
  // Una nota interna no invalida lo aprobado.
  else if (p.estado === 'aprobada' && p.aprobacion) n.aprobacion = Object.assign({}, p.aprobacion, { version: n.version });
  return n;
}
function ponerImagen(p, ref, lugar, version, actor, ahora) {
  if (!PROPIA.test(ref)) rechazar('ENLACE_INVALIDO', 'La imagen no es válida.');
  const m = (p.medios || []).slice(), i = lugar == null ? m.length : Number(lugar);
  if (!Number.isInteger(i) || i < 0 || i > m.length || i > 9) rechazar('MEDIOS_INVALIDOS', 'Máximo 10 archivos por pieza.');
  m[i] = ref; return editar(p, { medios: m }, version, actor, ahora, [ref]);
}
function faltantes(p) {
  const f = [];
  if (!p.fecha) f.push('la fecha'); if (!p.hora) f.push('la hora'); if (!p.copy) f.push('el texto');
  if (/^Instagram/.test(p.canal) && !(p.medios || []).length) f.push('la imagen o el video');
  return f;
}
function enviarAAprobacion(p, version, actor, ahora) {
  exigirVersion(p, version);
  if (!['borrador', 'rechazada', 'reserva', 'diferida'].includes(p.estado)) rechazar('ESTADO_NO_PERMITE', 'Esta pieza no está en borrador.');
  if (!p.copy) rechazar('FALTAN_DATOS', 'Falta el texto.');
  return Object.assign({}, p, { estado: 'por_aprobar', aprobacion: null, version: p.version + 1, actualizadoPor: actor, actualizadoEn: ahora });
}
// Lleva una pieza del plan a su día: una reserva con el texto listo, o una que ya funcionó y vuelve a salir.
function agendar(p, lugar, version, actor, ahora) {
  exigirVersion(p, version);
  if (!['reserva', 'diferida'].includes(p.estado)) rechazar('ESTADO_NO_PERMITE', 'Esta pieza ya no está en reserva.');
  const n = editar(p, { fecha: lugar.fecha, hora: lugar.hora, porQueAhora: p.porQueAhora || lugar.razon }, version, actor, ahora);
  return enviarAAprobacion(n, n.version, actor, ahora);
}
function repetir(p, lugar, actor, ahora) {
  if (p.estado !== 'publicada' || !p.copy) rechazar('ESTADO_NO_PERMITE', 'Solo se repite una pieza publicada con su texto.');
  const n = base(codigoValido(lugar.codigo));
  for (const k of [...CONTENIDO, ...DETALLE]) if (!['nota', 'fuente', 'pruebaRequerida'].includes(k)) n[k] = k === 'medios' ? (p.medios || []).slice() : p[k] || '';
  return Object.assign(n, { fecha: fechaValida(lugar.fecha), hora: horaValida(lugar.hora), porQueAhora: texto(lugar.razon, LIMITES.porQueAhora), repiteDe: p.codigo, estado: 'por_aprobar', origen: 'piloto', creadoPor: actor, creadoEn: ahora, actualizadoPor: actor, actualizadoEn: ahora });
}
function medir(p, r, version, actor, ahora) {
  exigirVersion(p, version);
  if (p.estado !== 'publicada') rechazar('ESTADO_NO_PERMITE', 'Solo se miden las piezas publicadas.');
  const resultados = {};
  for (const k of ['alcance', 'interacciones', 'contactos']) { const v = (r || {})[k]; if (v == null || v === '') continue; const n = Number(v); if (!Number.isInteger(n) || n < 0 || n > 1e9) rechazar('RESULTADO_INVALIDO', 'Escribe los resultados con números enteros.'); resultados[k] = n; }
  if (!Object.keys(resultados).length) rechazar('RESULTADO_INVALIDO', 'Escribe al menos un resultado.');
  return Object.assign({}, p, { resultados: Object.assign(resultados, { en: ahora }), version: p.version + 1, actualizadoPor: actor, actualizadoEn: ahora });
}
function instante(p) {
  const z = ZONA[p.pais]; if (!z || !p.fecha || !p.hora) return null;
  const [y, m, d] = p.fecha.split('-').map(Number), [h, mi] = p.hora.split(':').map(Number);
  return new Date(Date.UTC(y, m - 1, d, h - z.utc, mi));
}
function decidir(p, decision, version, actor, ahora, motivo) {
  exigirVersion(p, version);
  const puede = decision === 'retirar' ? p.estado === 'aprobada' : p.estado === 'por_aprobar';
  if (!puede) rechazar('ESTADO_NO_PERMITE', 'Esta pieza ya no espera esa decisión.');
  if (decision === 'aprobar') {
    const f = faltantes(p); if (f.length) rechazar('FALTAN_DATOS', 'Falta ' + f.join(', ') + '.');
    if (instante(p) <= new Date(ahora)) rechazar('FECHA_PASADA', 'La fecha ya pasó; elige otra.');
  } else if (!['rechazar', 'retirar'].includes(decision)) rechazar('DECISION_INVALIDA', 'Decisión no válida.');
  const estado = { aprobar: 'aprobada', rechazar: 'rechazada', retirar: 'por_aprobar' }[decision], v = p.version + 1;
  return Object.assign({}, p, { estado, version: v, aprobacion: { decision, por: actor, en: ahora, version: v, motivo: texto(motivo, 500) }, actualizadoPor: actor, actualizadoEn: ahora });
}

// Cierra lo que salió (o no) fuera de Gravicentra con lo que Dirección comprobó.
function conciliar(p, datos, version, actor, ahora) {
  exigirVersion(p, version);
  if (!['programada', 'por_verificar', 'enviando'].includes(p.estado)) rechazar('ESTADO_NO_PERMITE', 'Esta pieza no espera comprobación.');
  const url = enlace(datos && datos.url), v = p.version + 1, n = { version: v, actualizadoPor: actor, actualizadoEn: ahora };
  if (url) return Object.assign({}, p, n, { url, estado: 'publicada' });
  if (datos && datos.noSalio === true) return Object.assign({}, p, n, { estado: 'por_aprobar', aprobacion: null, proveedor: '', proveedorRef: '' });
  return rechazar('ENLACE_REQUERIDO', 'Pega el enlace de la publicación.');
}

// Canales que se programan por Buffer. La configuración empieza apagada.
const POR_BUFFER = Object.freeze(['Facebook', 'LinkedIn', 'Instagram Feed', 'Instagram Stories']);
function revisarEnvio(p, config, ahora) {
  const c = config || {}, b = [];
  if (c.enabled !== true) b.push('El envío a Buffer está apagado.');
  if (p.estado !== 'aprobada' || !p.aprobacion || p.aprobacion.decision !== 'aprobar' || p.aprobacion.version !== p.version) b.push('La pieza no está aprobada.');
  const medios = p.medios || [];
  if (!POR_BUFFER.includes(p.canal)) b.push((p.canal || 'Este canal') + ' se programa a mano.');
  if (medios.some(m => /\.(mp4|webm|mov)(\?|$)/i.test(m))) b.push('Los videos se programan directo en Buffer.');
  if (p.canal === 'Instagram Stories' && medios.length > 1) b.push('Una historia lleva una sola imagen.');
  const canal = c.channels && c.channels[p.pais + ':' + p.canal];
  if (!canal) b.push('Falta elegir la cuenta de ' + p.canal + ' ' + p.pais + '.');
  const t = instante(p); if (!t || t <= new Date(ahora)) b.push('La fecha ya pasó.');
  if (p.proveedorRef || p.url) b.push('Ya tiene una salida registrada.');
  if (medios.length && !c.organizationId) b.push('Falta la organización de Buffer para subir la imagen.');
  return { listo: !b.length, bloqueos: b, canalId: canal || '', saleEn: t ? t.toISOString() : '' };
}
function textoFinal(p) { return [p.copy, p.cta && !p.copy.includes(p.cta) ? p.cta : '', p.hashtags].filter(Boolean).join('\n\n'); }
function solicitudBuffer(p, canalId, saleEn, assetIds) {
  const input = { text: textoFinal(p), channelId: canalId, schedulingType: 'automatic', mode: 'customScheduled', dueAt: saleEn };
  if (assetIds && assetIds.length) input.assets = assetIds.map(id => ({ image: Object.assign({ id }, p.textoAlternativo ? { metadata: { altText: p.textoAlternativo } } : {}) }));
  if (p.canal === 'Facebook') input.metadata = { facebook: { type: 'post' } };
  if (/^Instagram/.test(p.canal)) input.metadata = { instagram: p.canal === 'Instagram Stories' ? { type: 'story', shouldShareToFeed: false } : { type: 'post', shouldShareToFeed: true } };
  return { query: 'mutation Crear($input: CreatePostInput!) { createPost(input: $input) { ... on PostActionSuccess { post { id } } ... on MutationError { message } } }', variables: { input } };
}

// Lo que Buffer cuenta de una salida: si ya está en la red, su enlace; si falló, el motivo.
const consultaBuffer = id => ({ query: 'query Salida { post(input: { id: ' + JSON.stringify(String(id).replace(/[^A-Za-z0-9]/g, '')) + ' }) { id status sentAt externalLink error { message } metrics { type value } } }' });
function deBuffer(p, post, ahora) {
  const n = { actualizadoPor: 'buffer', actualizadoEn: ahora, version: p.version + 1 }; let url = ''; try { url = enlace(post.externalLink); } catch (_) { url = ''; }
  const v = k => { const m = (post.metrics || []).filter(x => k.includes(x.type) && Number(x.value) >= 0); return m.length ? m : null; };
  const a = v(['reach']) || v(['impressions']) || v(['views']), i = v(['reactions', 'comments', 'shares', 'saves', 'reposts']), medidas = {};
  if (a) medidas.alcance = Math.round(a[0].value); if (i) medidas.interacciones = Math.round(i.reduce((s, x) => s + Number(x.value), 0));
  const r = Object.keys(medidas).length ? Object.assign({}, p.resultados, medidas) : null, mismos = r && p.resultados && ['alcance', 'interacciones'].every(k => r[k] === p.resultados[k]);
  if (url && p.estado !== 'publicada') return Object.assign({}, p, n, { estado: 'publicada', url, resultadoEnvio: 'Buffer confirmó la salida.' }, r ? { resultados: Object.assign(r, { en: ahora }) } : {});
  if (p.estado === 'publicada') return r && !mismos ? Object.assign({}, p, n, { resultados: Object.assign(r, { en: ahora }) }) : p;
  if (post.error && post.error.message) { const t = texto('Buffer no pudo publicarla: ' + post.error.message, 500); return p.estado === 'por_verificar' && p.resultadoEnvio === t ? p : Object.assign({}, p, n, { estado: 'por_verificar', resultadoEnvio: t }); }
  return p;
}

module.exports = Object.freeze({ SCHEMA, ESTADOS, CANALES, ZONA, CONTENIDO, BLOQUEADOS, Rechazo, idDe, codigoValido, crear, deImportacion, compararImportacion, editar, ponerImagen, enviarAAprobacion, decidir, conciliar, faltantes, agendar, repetir, medir, PROPIA, consultaBuffer, deBuffer, instante, revisarEnvio, textoFinal, solicitudBuffer });
