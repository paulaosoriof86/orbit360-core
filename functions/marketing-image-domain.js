'use strict';
// Gravicentra Insurance · imágenes del calendario de marketing.
// Crea la foto con OpenAI, guarda la foto y la pieza montada, y las sirve solo
// a quien puede ver Marketing en ese país. Nace apagado: se enciende en
// tenants/{id}/config/marketing (fotos.enabled), fuera de esta función.
// Aquí nada publica ni aprueba.
const crypto = require('node:crypto');
const { HttpsError } = require('firebase-functions/v2/https');
const C = require('./marketing-calendar-contract');

const TOPE_USD = 30, PARTE = 900000, MAX_FOTO = 4000000, MAX_PIEZA = 2500000, MAX_MINI = 60000, ESPERA_MS = 3 * 60000, CORTE_MS = 50000;
const MEDIDAS = new Set(['1536x1024', '1024x1024', '1024x1536']);
const text = (v, m = 160) => String(v == null ? '' : v).replace(/\u0000/g, '').trim().slice(0, m);
const micro = usd => Math.round(Number(usd) * 1e6);
const mes = iso => new Date(Date.parse(iso) - 6 * 36e5).toISOString().slice(0, 7);

function formato(b) {
  if (b.length > 12 && b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return ['webp', 'image/webp'];
  if (b.length > 8 && b.readUInt32BE(0) === 0x89504e47) return ['png', 'image/png'];
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return ['jpg', 'image/jpeg'];
  return null;
}
function imagen(v, max) {
  const s = String(v || '').replace(/^data:image\/[a-z]+;base64,/, '');
  if (!s || s.length > Math.ceil(max / 3) * 4 + 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(s)) throw new HttpsError('invalid-argument', 'La imagen no es válida o pesa demasiado.');
  const b = Buffer.from(s, 'base64'), f = formato(b); if (!f || b.length > max) throw new HttpsError('invalid-argument', 'Usa una imagen PNG, JPG o WEBP.');
  return { b, ext: f[0], mime: f[1] };
}
function ajustes(cfg) {
  const c = cfg || {}, b = [], porFoto = micro(c.porFotoUsd), limite = Math.min(micro(c.limiteUsd), micro(TOPE_USD));
  if (c.enabled !== true) b.push('La creación de fotos está apagada.');
  else {
    if (!/^projects\/[^/]+\/secrets\/[^/]+\/versions\/[^/]+$/.test(text(c.secretName, 300))) b.push('Falta la clave de OpenAI.');
    if (!(porFoto > 0)) b.push('Falta el costo reservado por foto.');
    if (!(limite > 0)) b.push('Falta el límite mensual.');
  }
  return { bloqueos: b, porFoto, limite, modelo: text(c.modelo, 80) || 'gpt-image-2.6-flare', calidad: ['low', 'medium', 'high'].includes(c.calidad) ? c.calidad : 'medium', secreto: text(c.secretName, 300), precios: c.precios || {} };
}
// Las reglas que no dependen de quien escribe la descripción.
function instruccion(descripcion, pais) {
  return ['Fotografía editorial realista para una empresa de seguros en ' + (pais === 'CO' ? 'Colombia' : 'Guatemala') + '.', 'Escena: ' + descripcion,
    'Personas adultas latinoamericanas naturales y verosímiles, ropa cotidiana, luz natural, encuadre limpio y el sujeto principal centrado.',
    'Sin texto, letras, números, logotipos, marcas de agua, matrículas legibles ni pantallas con contenido. Sin cruces rojas ni emblemas oficiales. No representes a una persona real conocida. Sin heridas, accidentes graves ni dramatismo.'].join('\n');
}
function costoReal(uso, a) {
  const e = Number(uso && uso.input_tokens), s = Number(uso && uso.output_tokens), pe = Number(a.precios.entrada), ps = Number(a.precios.salida);
  return e >= 0 && s > 0 && pe > 0 && ps > 0 ? Math.round(e * pe + s * ps) : a.porFoto;
}

module.exports = function crear({ db, leerSecreto, pedir, ahora, raiz, cambiar, conPais, exigir, leerPieza }) {
  const col = t => raiz(t).collection('marketingMedia'), gasto = (t, m) => raiz(t).collection('marketingSpend').doc(m);
  const config = async t => { const d = await raiz(t).collection('config').doc('marketing').get(); return ajustes(d.exists && d.data().fotos); };
  const marcaRef = t => raiz(t).collection('config').doc('marketingMarca');

  async function estado(t) {
    const [a, g, m] = await Promise.all([config(t), gasto(t, mes(ahora())).get(), marcaRef(t).get()]);
    const usado = (g.exists && g.data().micro) || 0;
    return { fotos: { activo: !a.bloqueos.length, bloqueos: a.bloqueos, gastadoUsd: usado / 1e6, limiteUsd: a.limite > 0 ? a.limite / 1e6 : 0, porFotoUsd: a.porFoto > 0 ? a.porFoto / 1e6 : 0 }, marca: m.exists ? m.data().marca : null };
  }
  function escribir(tx, t, p, tipo, img, mini, extra) {
    const id = 'mm_' + crypto.createHash('sha256').update(p.id + '|' + tipo + '|').update(img.b).digest('hex').slice(0, 24), partes = Math.ceil(img.b.length / PARTE);
    for (let i = 0; i < partes; i++) tx.set(col(t).doc(id).collection('partes').doc(String(i)), { b: img.b.subarray(i * PARTE, (i + 1) * PARTE) });
    tx.set(col(t).doc(id), Object.assign({ schemaVersion: 'gravicentra-marketing-media-v1', id, tenantId: t, piezaId: p.id, pais: p.pais, tipo, mime: img.mime, partes, bytes: img.b.length, mini: mini ? mini.b : null, miniMime: mini ? mini.mime : '', creadoEn: ahora() }, extra));
    return { id, ref: 'media:' + id + '.' + img.ext };
  }
  function editable(s, p, version) {
    conPais(s, p);
    if (C.BLOQUEADOS.has(p.estado)) throw new HttpsError('failed-precondition', 'Esta pieza ya salió o está programada; su imagen no se puede cambiar.');
    if (p.version !== Number(version)) throw new HttpsError('aborted', 'Otra persona cambió esta pieza. Vuelve a abrirla.');
  }

  // Sin confirmar solo dice si se puede y cuánto reservaría.
  async function crearFoto(t, s, d) {
    exigir(s.puede.aprobar, 'Solo Dirección puede crear fotos, porque tienen costo.');
    const [a, p] = await Promise.all([config(t), leerPieza(t, d.id)]); editable(s, p, d.version);
    const descripcion = text(d.descripcion, 1500), medida = MEDIDAS.has(d.medida) ? d.medida : '1536x1024', bloqueos = a.bloqueos.slice();
    if (descripcion.length < 15) bloqueos.push('Describe la escena con un poco más de detalle.');
    const m = mes(ahora()), ref = gasto(t, m);
    if (!bloqueos.length) { const g = await ref.get(), usado = (g.exists && g.data().micro) || 0; if (usado + a.porFoto > a.limite) bloqueos.push('Se alcanzó el límite del mes para crear fotos.'); }
    if (d.confirmar !== true || bloqueos.length) return { creada: false, bloqueos };
    // Cada confirmación en pantalla trae su propio número: repetirla no paga otra foto.
    const intento = text(d.intento, 64); if (!/^[A-Za-z0-9-]{16,64}$/.test(intento)) throw new HttpsError('invalid-argument', 'Vuelve a confirmar la foto.');
    const clave = await leerSecreto(a.secreto), ficha = raiz(t).collection('marketingPhotoRequests').doc(intento);
    // Se reserva antes de llamar: dos clics no pagan dos veces ni rebasan el límite.
    await db.runTransaction(async tx => {
      const [g, ya] = await tx.getAll(ref, ficha), x = g.exists ? g.data() : { micro: 0, enCurso: {} }, previo = (x.enCurso || {})[p.id];
      if (ya.exists) throw new HttpsError('already-exists', 'Esa foto ya se pidió. Búscala entre las fotos de la pieza.');
      if (previo && Date.parse(ahora()) - Date.parse(previo) < ESPERA_MS) throw new HttpsError('failed-precondition', 'Ya se está creando una foto para esta pieza. Espera un momento.');
      if ((x.micro || 0) + a.porFoto > a.limite) throw new HttpsError('resource-exhausted', 'Se alcanzó el límite del mes para crear fotos.');
      tx.set(ficha, { tenantId: t, piezaId: p.id, por: s.uid, en: ahora() });
      tx.set(ref, { mes: m, tenantId: t, micro: (x.micro || 0) + a.porFoto, enCurso: Object.assign({}, x.enCurso, { [p.id]: ahora() }), actualizadoEn: ahora() });
    });
    const cerrar = (tx, g, costo, resultado) => {
      const x = g.data(), enCurso = Object.assign({}, x.enCurso); delete enCurso[p.id];
      tx.set(ref, Object.assign({}, x, { micro: Math.max(0, x.micro - a.porFoto + costo), enCurso, actualizadoEn: ahora() }));
      tx.set(raiz(t).collection('marketingEvents').doc(), { schemaVersion: 'gravicentra-marketing-event-v1', tenantId: t, accion: 'crear_foto', piezaId: p.id, codigo: p.codigo, version: p.version, estado: p.estado, por: s.uid, rol: s.role, en: ahora(), resultado, costoUsd: costo / 1e6, modelo: a.modelo });
    };
    const fin = (costo, resultado) => db.runTransaction(async tx => cerrar(tx, await tx.get(ref), costo, resultado));
    let r, j;
    try {
      r = await pedir('https://api.openai.com/v1/images/generations', { method: 'POST', signal: AbortSignal.timeout(CORTE_MS), headers: { 'content-type': 'application/json', authorization: 'Bearer ' + clave }, body: JSON.stringify({ model: a.modelo, prompt: instruccion(descripcion, p.pais), n: 1, size: medida, quality: a.calidad, output_format: 'webp', output_compression: 85, safety_identifier: crypto.createHash('sha256').update(t + ':' + s.uid).digest('hex') }) });
      j = await r.json();
    } catch (_) { j = null; }
    if (r && r.status >= 400 && r.status < 500) {
      await fin(0, 'rechazada');
      const code = text(j && j.error && j.error.code, 80);
      return { creada: false, bloqueos: [r.status === 401 || r.status === 403 ? 'OpenAI no aceptó la clave o el permiso de la cuenta.' : r.status === 429 ? 'OpenAI no tiene saldo o capacidad en este momento.' : /moderation|policy|safety/.test(code) ? 'OpenAI no aceptó esa descripción. Cámbiala y vuelve a intentar.' : 'OpenAI rechazó la solicitud.'] };
    }
    let img; try { img = imagen(r.status === 200 && j.data[0].b64_json, MAX_FOTO); } catch (_) { img = null; }
    // Resultado incierto: cuenta como gasto y nunca se reintenta solo.
    if (!img) { await fin(a.porFoto, 'incierta'); return { creada: false, incierta: true, bloqueos: ['OpenAI no entregó la foto a tiempo. Se contó en el límite por si la cobró; no se reintentó.'] }; }
    const costo = costoReal(j.usage, a);
    const foto = await db.runTransaction(async tx => { const g = await tx.get(ref), f = escribir(tx, t, p, 'foto', img, null, { origen: 'openai', modelo: a.modelo, descripcion, costoUsd: costo / 1e6, creadoPor: s.uid }); cerrar(tx, g, costo, 'creada'); return f; });
    return { creada: true, bloqueos: [], foto: foto.id, datos: img.b.toString('base64'), mime: img.mime, costoUsd: costo / 1e6 };
  }
  async function fotosDe(t, s, d) {
    const p = await leerPieza(t, d.id); conPais(s, p);
    const q = await col(t).where('piezaId', '==', p.id).get();
    return { imagenes: q.docs.map(x => x.data()).filter(x => x.tipo === 'foto' && x.pais === p.pais).sort((a, b) => b.creadoEn.localeCompare(a.creadoEn)).slice(0, 12).map(x => ({ id: x.id, creadoEn: x.creadoEn, descripcion: x.descripcion || '' })) };
  }
  // Lo montado entra a la pieza con versión nueva: si estaba aprobada, se aprueba otra vez.
  async function guardarImagen(t, s, d) {
    exigir(s.puede.editar, 'Tu rol no puede editar piezas.');
    const img = imagen(d.datos, MAX_PIEZA), mini = imagen(d.mini, MAX_MINI), fotoId = /^mm_[a-f0-9]{24}$/.test(text(d.fotoId)) ? d.fotoId : '';
    return { pieza: await cambiar(t, s, d.id, 'guardar_imagen', (p, tx) => {
      editable(s, p, d.version);
      return C.ponerImagen(p, escribir(tx, t, p, 'pieza', img, mini, { origen: fotoId ? 'montaje_openai' : 'montaje', fotoId, creadoPor: s.uid }).ref, d.lugar, d.version, s.uid, ahora());
    }) };
  }
  async function leer(t, s, d) {
    const ids = [...new Set([].concat(d.ids || []).map(x => text(x, 40)))]; if (!ids.length || ids.length > 6 || !ids.every(x => /^mm_[a-f0-9]{24}$/.test(x))) throw new HttpsError('invalid-argument', 'Pide entre 1 y 6 imágenes.');
    const out = await Promise.all(ids.map(async id => {
      const x = await col(t).doc(id).get(); if (!x.exists || !s.paises.includes(x.data().pais)) return null;
      const m = x.data(); if (d.mini === true && m.mini) return { id, mime: m.miniMime, datos: Buffer.from(m.mini).toString('base64') };
      const ps = await Promise.all(Array.from({ length: m.partes }, (_, i) => col(t).doc(id).collection('partes').doc(String(i)).get()));
      if (ps.some(z => !z.exists)) return null;
      return { id, mime: m.mime, datos: Buffer.concat(ps.map(z => Buffer.from(z.data().b))).toString('base64') };
    }));
    return { imagenes: out.filter(Boolean) };
  }
  // Para entregarla a la red: solo la pieza montada, del mismo país.
  async function bytes(t, ref, pais) {
    const id = (/^media:(mm_[a-f0-9]{24})\./.exec(ref) || [])[1], x = id && await col(t).doc(id).get(); if (!x || !x.exists || x.data().pais !== pais) throw new Error('IMAGEN');
    const ps = await Promise.all(Array.from({ length: x.data().partes }, (_, i) => x.ref.collection('partes').doc(String(i)).get())); if (ps.some(z => !z.exists)) throw new Error('IMAGEN');
    return { mime: x.data().mime, b: Buffer.concat(ps.map(z => Buffer.from(z.data().b))) };
  }
  async function guardarMarca(t, s, d) {
    exigir(s.puede.aprobar, 'Solo Dirección puede cambiar la marca de las piezas.');
    const m = d.marca || {}, color = text(m.color, 7).toUpperCase(); if (!/^#[0-9A-F]{6}$/.test(color)) throw new HttpsError('invalid-argument', 'Elige un color.');
    const marca = { color, pais: {} };
    for (const p of Object.keys(C.ZONA)) {
      const x = (m.pais || {})[p]; if (!x) continue;
      const pie = [].concat(x.pie || []).map(l => text(l, 120)).filter(Boolean).slice(0, 2); if (!pie.length || !x.logo) continue;
      const l = imagen(x.logo, 200000); marca.pais[p] = { pie, logo: 'data:' + l.mime + ';base64,' + l.b.toString('base64') };
    }
    if (!Object.keys(marca.pais).length) throw new HttpsError('invalid-argument', 'Completa el logotipo y el pie legal de al menos un país.');
    await marcaRef(t).set({ marca, actualizadoPor: s.uid, actualizadoEn: ahora() });
    return { marca };
  }
  return { estado, bytes, acciones: { crear_foto: crearFoto, fotos: fotosDe, guardar_imagen: guardarImagen, imagenes: leer, guardar_marca: guardarMarca } };
};
Object.assign(module.exports, { ajustes, instruccion, costoReal, formato });
