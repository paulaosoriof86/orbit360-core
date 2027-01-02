'use strict';
// Gravicentra · piloto automático de marketing: planea el mes, vigila y aprende.
// Puro: sin red, sin IA y sin gasto. Propone; aprobar y publicar sigue siendo de una persona.
// Si falta contenido deja el hueco a la vista: nunca inventa el texto de una pieza.
const FUERA_DE_AGENDA = new Set(['reserva', 'diferida', 'rechazada', 'vencida']);
const SALIDA = new Set(['enviando', 'programada', 'por_verificar', 'publicada']);
const CORTO = { 'Facebook': 'FB', 'Instagram Feed': 'IG', 'Instagram Stories': 'IGS', 'Instagram Reels': 'IGR', 'LinkedIn': 'LI', 'WhatsApp': 'WA', 'Email': 'EM', 'TikTok': 'TT', 'YouTube': 'YT' };
// Lo que habla de una fecha, una temporada o un año no se repite solo.
const DE_TEMPORADA = /\b(?:20\d{2}|navid\w*|nochebuena|fin de ano|ano nuevo|semana santa|san valentin|amor y amistad|dia de(?:l| la| los| las)?|independencia|aguinaldo|bono 14|prima de (?:junio|diciembre)|black friday|enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre|hoy|manana|esta semana|este mes|ultimos dias|vence|feriado|vacaciones|temporada|lluvias|invierno|verano)\b/;
const DESCANSO = 120, MAX = 80;
const norm = v => String(v == null ? '' : v).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const dia = (f, n) => new Date(Date.parse(f + 'T00:00:00Z') + (n || 0) * 864e5).toISOString().slice(0, 10);
const entre = (a, b) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 864e5);
const semana = f => new Date(f + 'T00:00:00Z').getUTCDay() || 7; // 1 lunes … 7 domingo
const lunes = f => dia(f, 1 - semana(f));
const agendada = p => Boolean(p.fecha) && !FUERA_DE_AGENDA.has(p.estado);
const via = p => p.pais + '|' + p.canal;
const moda = l => { const n = new Map(); l.forEach(x => n.set(x, (n.get(x) || 0) + 1)); return [...n].sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0]))).map(x => x[0]); };
const dmy = f => Number(f.slice(8)) + '/' + Number(f.slice(5, 7)) + '/' + f.slice(0, 4);
const cuantas = (n, a, b) => n + ' ' + (n === 1 ? a : b);

// Qué días y a qué hora sale cada canal. Si nadie lo ha fijado, se aprende de lo agendado.
function ritmo(piezas, hoy) {
  const desde = dia(hoy, -56), hasta = dia(hoy, 35), por = new Map();
  piezas.filter(p => agendada(p) && p.fecha >= desde && p.fecha <= hasta && p.hora).forEach(p => { const k = via(p); if (!por.has(k)) por.set(k, []); por.get(k).push(p); });
  return [...por].filter(([, l]) => l.length >= 3).sort(([a], [b]) => a.localeCompare(b)).map(([k, l]) => {
    const [pais, canal] = k.split('|'), semanas = new Set(l.map(p => lunes(p.fecha))).size, veces = Math.min(7, Math.max(1, Math.round(l.length / semanas)));
    return { pais, canal, dias: moda(l.map(p => semana(p.fecha))).slice(0, veces).sort(), hora: moda(l.map(p => p.hora))[0] };
  });
}
function ritmoValido(filas, canales, paises) {
  const vistos = new Set(), out = [];
  for (const f of Array.isArray(filas) ? filas.slice(0, 40) : []) {
    const r = { pais: String((f && f.pais) || ''), canal: String((f && f.canal) || ''), dias: [...new Set([].concat((f && f.dias) || []).map(Number))].filter(d => d >= 1 && d <= 7 && Number.isInteger(d)).sort(), hora: String((f && f.hora) || '') };
    if (!paises.includes(r.pais) || !canales.includes(r.canal) || vistos.has(via(r)) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(r.hora)) return null;
    vistos.add(via(r)); if (r.dias.length) out.push(r);
  }
  return out;
}

const puntos = p => { const r = p.resultados; return r ? (Number(r.contactos) || 0) * 20 + (Number(r.interacciones) || 0) * 3 + (Number(r.alcance) || 0) / 100 : 0; };
const repetible = p => p.estado === 'publicada' && p.copy && p.fecha && !DE_TEMPORADA.test(norm([p.titulo, p.copy, p.cta, p.hashtags].join(' ')));

function planear({ piezas, mes, hoy, ritmo: filas }) {
  const primero = mes + '-01', dias = new Date(Date.UTC(+mes.slice(0, 4), +mes.slice(5), 0)).getUTCDate(), codigos = new Set(piezas.map(p => p.codigo));
  const agenda = piezas.filter(agendada), usadas = new Set(), titulos = new Map(), propuestas = [], huecos = [];
  const ocupar = (pais, titulo, fecha) => { const k = pais + '|' + norm(titulo); if (!titulos.has(k)) titulos.set(k, []); titulos.get(k).push(fecha); };
  agenda.forEach(p => ocupar(p.pais, p.titulo, p.fecha));
  const fresco = (p, fecha) => !(titulos.get(p.pais + '|' + norm(p.titulo)) || []).some(f => Math.abs(entre(f, fecha)) < DESCANSO);
  const lugares = [];
  for (const r of filas) {
    const mias = agenda.filter(p => via(p) === via(r)), semanas = new Map();
    mias.forEach(p => semanas.set(lunes(p.fecha), (semanas.get(lunes(p.fecha)) || 0) + 1));
    for (let i = 0; i < dias; i++) {
      const f = dia(primero, i), s = lunes(f);
      if (f <= hoy || !r.dias.includes(semana(f)) || mias.some(p => p.fecha === f) || (semanas.get(s) || 0) >= r.dias.length) continue;
      semanas.set(s, (semanas.get(s) || 0) + 1); lugares.push({ pais: r.pais, canal: r.canal, fecha: f, hora: r.hora });
    }
  }
  lugares.sort((a, b) => a.fecha.localeCompare(b.fecha) || a.pais.localeCompare(b.pais) || a.canal.localeCompare(b.canal));
  // Pilares: primero el que menos aparece en ese país cerca de ese mes.
  const pilares = new Map(); for (const p of piezas) if (p.pilar) { const k = p.pais + '|' + p.pilar; if (!pilares.has(k)) pilares.set(k, 0); if (agendada(p) && Math.abs(entre(primero, p.fecha)) <= 45) pilares.set(k, pilares.get(k) + 1); }
  const menosUsado = pais => { const l = [...pilares].filter(([k]) => k.startsWith(pais + '|')).sort((a, b) => a[1] - b[1] || a[0].localeCompare(b[0]))[0]; return l ? l[0].slice(pais.length + 1) : ''; };
  const sumar = (pais, pilar) => { const k = pais + '|' + pilar; if (pilares.has(k)) pilares.set(k, pilares.get(k) + 1); };
  // «De las mejores» solo se dice del tercio de arriba de su canal, con al menos tres medidas.
  const destacada = p => { const l = piezas.filter(q => via(q) === via(p) && puntos(q) > 0).map(puntos).sort((a, b) => b - a); return l.length >= 3 && puntos(p) >= l[Math.ceil(l.length / 3) - 1]; };
  const peso = p => pilares.get(p.pais + '|' + p.pilar) || 0;
  for (const l of lugares.slice(0, MAX)) {
    const codigo = ['AUTO', l.pais, CORTO[l.canal] || l.canal.slice(0, 6).toUpperCase(), l.fecha.replace(/-/g, '')].join('-'), libre = p => via(p) === via(l) && !usadas.has(p.id);
    const reserva = piezas.filter(p => libre(p) && ['reserva', 'diferida'].includes(p.estado) && p.copy && !p.url && fresco(p, l.fecha) && !(DE_TEMPORADA.test(norm([p.titulo, p.copy].join(' '))) && p.fecha && Math.abs(entre(p.fecha, l.fecha)) > 21)).sort((a, b) => peso(a) - peso(b) || (a.fecha || '9').localeCompare(b.fecha || '9') || a.codigo.localeCompare(b.codigo))[0];
    const repetir = !reserva && !codigos.has(codigo) && piezas.filter(p => libre(p) && repetible(p) && entre(p.fecha, l.fecha) >= DESCANSO && fresco(p, l.fecha)).sort((a, b) => puntos(b) - puntos(a) || peso(a) - peso(b) || a.fecha.localeCompare(b.fecha) || a.codigo.localeCompare(b.codigo))[0];
    const p = reserva || repetir;
    if (!p) { const pilar = menosUsado(l.pais); sumar(l.pais, pilar); huecos.push(Object.assign({ codigo, pilar }, l)); continue; }
    usadas.add(p.id); ocupar(p.pais, p.titulo, l.fecha); sumar(p.pais, p.pilar);
    propuestas.push(Object.assign({ tipo: reserva ? 'reserva' : 'repetir', clave: reserva ? p.codigo : codigo, codigo: reserva ? p.codigo : codigo, piezaId: p.id, version: p.version, titulo: p.titulo,
      razon: reserva ? 'Estaba en reserva, con el texto listo.' : 'Salió el ' + dmy(p.fecha) + (destacada(p) ? ' y fue de las que mejor respuesta tuvo' : '') + '. Revisa que siga vigente.' }, l));
  }
  return { mes, propuestas, huecos, recortado: lugares.length > MAX };
}

// Lo que necesita a una persona, de más a menos urgente.
function revisar({ piezas, hoy, ritmo: filas }) {
  const a = [], poner = (nivel, tipo, texto, p) => a.push({ nivel, tipo, texto, piezaId: p ? p.id : '', fecha: p ? p.fecha : '' }), pronto = f => f >= hoy && entre(hoy, f) <= 4;
  for (const p of piezas) {
    if (!p.fecha) continue;
    const cuando = p.fecha === hoy ? 'hoy' : p.fecha === dia(hoy, 1) ? 'mañana' : 'el ' + dmy(p.fecha);
    if (p.estado === 'por_aprobar' && p.fecha < hoy) poner(1, 'paso', 'Su fecha pasó sin aprobarse. Elige otra.', p);
    else if (p.estado === 'por_aprobar' && pronto(p.fecha)) poner(1, 'aprobar', 'Sale ' + cuando + ' y espera aprobación.', p);
    else if (p.estado === 'aprobada' && p.fecha < hoy) poner(1, 'no_programada', 'Está aprobada, pero su fecha pasó sin programarse.', p);
    else if (p.estado === 'aprobada' && pronto(p.fecha)) poner(1, 'programar', 'Está aprobada para ' + cuando + ' y falta programarla.', p);
    else if (['borrador', 'rechazada'].includes(p.estado) && pronto(p.fecha)) poner(2, 'terminar', 'Sale ' + cuando + ' y sigue sin terminar.', p);
    else if (['programada', 'por_verificar', 'enviando'].includes(p.estado) && p.fecha < hoy) poner(2, 'comprobar', 'Debió salir ' + (p.fecha === dia(hoy, -1) ? 'ayer' : cuando) + '. Falta su enlace.', p);
    const viva = agendada(p) && !SALIDA.has(p.estado) && p.fecha >= hoy && entre(hoy, p.fecha) <= 21;
    if (viva && p.copy && !(p.medios || []).length && p.canal !== 'Email' && p.canal !== 'WhatsApp') poner(2, 'imagen', 'Falta la imagen.', p);
    if (viva && (p.medios || []).length && !p.textoAlternativo) poner(3, 'alternativo', 'Falta describir la imagen para quien no la ve.', p);
    if (p.estado === 'publicada' && !p.resultados && entre(p.fecha, hoy) >= 7 && entre(p.fecha, hoy) <= 45) poner(3, 'medir', 'Lleva una semana publicada. Anota sus resultados.', p);
  }
  const futuras = piezas.filter(p => agendada(p) && p.fecha >= hoy), sitio = new Map();
  for (const p of futuras) { const k = via(p) + '|' + p.fecha + '|' + p.hora; if (p.hora && sitio.has(k) && !(SALIDA.has(p.estado) && SALIDA.has(sitio.get(k).estado))) poner(2, 'choque', 'Coincide en canal, fecha y hora con «' + sitio.get(k).titulo + '».', SALIDA.has(p.estado) ? sitio.get(k) : p); else sitio.set(k, p); }
  const meses = [hoy.slice(0, 7)]; if (+hoy.slice(8) >= 15) meses.push(dia(hoy.slice(0, 8) + '28', 5).slice(0, 7));
  for (const m of meses) { const r = planear({ piezas, mes: m, hoy, ritmo: filas }), n = r.huecos.length + r.propuestas.length; if (n) a.push({ nivel: 3, tipo: 'huecos', texto: cuantas(n, 'día sin pieza', 'días sin pieza') + ' según tu ritmo.', piezaId: '', fecha: '', mes: m }); }
  return a.sort((x, y) => x.nivel - y.nivel || (x.fecha || '9').localeCompare(y.fecha || '9'));
}

// Con menos de tres piezas medidas en un grupo no se saca ninguna conclusión.
function aprender(piezas) {
  const l = piezas.filter(p => p.estado === 'publicada' && p.resultados), suma = (x, k) => x.reduce((n, p) => n + (Number(p.resultados[k]) || 0), 0);
  const grupo = f => { const m = new Map(); l.forEach(p => { const k = f(p); if (!k) return; if (!m.has(k)) m.set(k, []); m.get(k).push(p); }); return [...m].filter(([, x]) => x.length >= 3).map(([nombre, x]) => ({ nombre, piezas: x.length, alcance: Math.round(suma(x, 'alcance') / x.length), interacciones: Math.round(suma(x, 'interacciones') / x.length * 10) / 10, contactos: Math.round(suma(x, 'contactos') / x.length * 10) / 10, puntos: x.reduce((n, p) => n + puntos(p), 0) / x.length })).sort((a, b) => b.puntos - a.puntos || a.nombre.localeCompare(b.nombre)); };
  return { publicadas: piezas.filter(p => p.estado === 'publicada').length, medidas: l.length, alcance: suma(l, 'alcance'), interacciones: suma(l, 'interacciones'), contactos: suma(l, 'contactos'), canales: grupo(p => p.canal), pilares: grupo(p => p.pilar), dias: grupo(p => String(semana(p.fecha))), mejores: l.slice().sort((a, b) => puntos(b) - puntos(a) || a.codigo.localeCompare(b.codigo)).slice(0, 5).filter(p => puntos(p) > 0).map(p => p.id) };
}
module.exports = Object.freeze({ ritmo, ritmoValido, planear, revisar, aprender });
