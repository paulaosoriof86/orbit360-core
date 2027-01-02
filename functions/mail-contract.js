'use strict';
// Gravicentra Insurance · reglas puras del correo recibido: direcciones, texto
// legible, identidad de cada mensaje y validación de lo que llega del navegador.
const crypto = require('node:crypto');

const LIM = Object.freeze({ cuerpo: 60000, destinatarios: 20, adjuntos: 10 * 1024 * 1024, diarios: 150, asunto: 300, extracto: 180, adjunto: 10 * 1024 * 1024, lote: 40, dias: 30, lista: 300, conservar: 180 });
const TIPOS = Object.freeze({ cliente: 'clientes', poliza: 'polizas', reclamo: 'reclamos', aseguradora: 'aseguradoras', negocio: 'negocios', gestion: 'gestiones' });
const sha = v => crypto.createHash('sha256').update(String(v), 'utf8').digest('hex');
const texto = (v, m = 200) => String(v == null ? '' : v).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim().slice(0, m);
const linea = (v, m) => texto(String(v == null ? '' : v).replace(/\s+/g, ' '), m);

class Rechazo extends Error { constructor(code, message) { super(message); this.code = code; } }

function correo(v) {
  const s = texto(v, 254).toLowerCase();
  if (!/^[^\s@<>"(),:;\\[\]]{1,64}@[a-z0-9](?:[a-z0-9-]{0,62}\.)+[a-z]{2,24}$/.test(s.replace(/@(.+)$/, (_, d) => '@' + d))) throw new Rechazo('CORREO_INVALIDO', 'Escribe una dirección de correo completa.');
  return s;
}
const dominio = c => c.split('@')[1];
function servidor(v) {
  const s = texto(v, 253).toLowerCase().replace(/\.$/, '');
  if (!/^(?=.{4,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$/.test(s)) throw new Rechazo('SERVIDOR_INVALIDO', 'Escribe el nombre del servidor de correo, por ejemplo mail.tuempresa.com.');
  return s;
}
// Solo direcciones públicas: el nombre del servidor lo escribe una persona.
function ipPublica(ip) {
  const v = String(ip).toLowerCase();
  const m = v.match(/^(?:::ffff:)?(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
  if (m) {
    const [a, b] = [+m[1], +m[2]];
    return !(a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b < 128) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b < 32) || (a === 192 && (b === 168 || b === 0)) || (a === 198 && (b === 18 || b === 19)));
  }
  return /^[23][0-9a-f]{3}:/.test(v);
}

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', aacute: 'á', eacute: 'é', iacute: 'í', oacute: 'ó', uacute: 'ú', ntilde: 'ñ', Aacute: 'Á', Eacute: 'É', Iacute: 'Í', Oacute: 'Ó', Uacute: 'Ú', Ntilde: 'Ñ', uuml: 'ü', iexcl: '¡', iquest: '¿' };
function deHtml(h) {
  return String(h || '')
    .replace(/<!--[\s\S]*?-->/g, '').replace(/<(style|script|head|title)\b[\s\S]*?<\/\1\s*>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|div|tr|li|h[1-6]|table|blockquote)\s*>/gi, '\n').replace(/<\/t[dh]\s*>/gi, ' ')
    .replace(/<[^>]*>/g, '')
    .replace(/&#(x?)([0-9a-f]{1,6});/gi, (_, x, n) => { const c = parseInt(n, x ? 16 : 10); return c > 8 && c < 0x10ffff && !(c >= 0xd800 && c < 0xe000) ? String.fromCodePoint(c) : ''; })
    .replace(/&([a-z]{2,8});/gi, (t, n) => ENT[n] == null ? t : ENT[n]);
}
const limpio = t => texto(String(t || '').replace(/\r\n?/g, '\n').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n'), LIM.cuerpo);
const extracto = t => linea(t, LIM.extracto);

// Recorre la estructura MIME: un cuerpo legible y los adjuntos con su parte.
function partes(raiz) {
  const r = { plano: null, html: null, adjuntos: [], imagenes: [] };
  (function ver(n) {
    if (!n) return;
    if (Array.isArray(n.childNodes) && n.childNodes.length) { n.childNodes.forEach(ver); return; }
    const tipo = String(n.type || '').toLowerCase(), disp = String(n.disposition || '').toLowerCase();
    const nombre = (n.dispositionParameters && n.dispositionParameters.filename) || (n.parameters && n.parameters.name) || '';
    const parte = n.part || '1';
    if (n.id && disp !== 'attachment' && /^image\/(png|jpe?g|gif|webp)$/.test(tipo)) r.imagenes.push({ parte, cid: String(n.id).replace(/^<|>$/g, ''), tipo, bytes: Number(n.size) || 0 });
    if (disp !== 'attachment' && !nombre && tipo === 'text/plain' && !r.plano) { r.plano = parte; return; }
    if (disp !== 'attachment' && !nombre && tipo === 'text/html' && !r.html) { r.html = parte; return; }
    if (disp === 'attachment' || nombre) r.adjuntos.push({ parte, nombre: linea(nombre, 180) || 'Adjunto', tipo: linea(tipo, 100), bytes: Number(n.size) || 0 });
  })(raiz);
  r.adjuntos = r.adjuntos.slice(0, 30);
  return r;
}

// Direcciones separadas por coma, punto y coma o línea; acepta «Nombre <correo>».
function direcciones(v) {
  const l = [].concat(v || []).join(',').split(/[,;\n]/).map(x => x.trim()).filter(Boolean).map(x => { const m = x.match(/<([^<>]+)>\s*$/); return correo(m ? m[1] : x); });
  return [...new Set(l)];
}

const persona = a => { const x = (a || [])[0] || {}; return { correo: linea(x.address, 254).toLowerCase(), nombre: linea(x.name, 160) }; };
const idMensaje = (carpeta, clave) => sha([carpeta, clave].join('|')).slice(0, 40);
function desdeImap(carpeta, uidValidity, m) {
  const e = m.envelope || {}, de = persona(e.from), para = (e.to || []).concat(e.cc || []).map(x => linea(x.address, 254).toLowerCase()).filter(Boolean).slice(0, 30);
  const f = new Date(e.date || m.internalDate || 0), recibido = new Date(m.internalDate || e.date || 0);
  const fecha = isNaN(recibido) ? (isNaN(f) ? new Date(0) : f) : recibido;
  const messageId = linea(e.messageId, 400), p = partes(m.bodyStructure);
  const cuerpo = limpio(m.cuerpo);
  return {
    id: idMensaje(carpeta, messageId || uidValidity + ':' + m.uid), carpeta, uid: m.uid, uidValidity: String(uidValidity), messageId,
    enRespuestaA: linea(e.inReplyTo, 400), responderA: persona(e.replyTo).correo || de.correo,
    de: de.correo, deNombre: de.nombre, para, asunto: linea(e.subject, LIM.asunto) || '(sin asunto)', fecha: fecha.toISOString(), cuerpo, extracto: extracto(cuerpo), adjuntos: p.adjuntos
  };
}
// El mismo mensaje en dos buzones de la empresa deja un solo registro por ficha.
const idVinculo = (m, tipo, id) => sha([m.messageId || m.id, m.de, tipo, id].join('|')).slice(0, 40);

// Firma de cada persona: datos sueltos. El HTML se arma aquí, nunca llega del navegador.
const LOGO = /^data:image\/(png|jpeg);base64,([A-Za-z0-9+/]+={0,2})$/;
const FIRMA = { despedida: 80, nombre: 120, cargo: 120, empresa: 120, telefono: 60, web: 120 };
function firma(d) {
  d = d && typeof d === 'object' ? d : {}; const r = { activa: d.activa === true, soloImagen: d.soloImagen === true };
  Object.keys(FIRMA).forEach(k => { r[k] = linea(d[k], FIRMA[k]); });
  r.lineas = [].concat(d.lineas || []).slice(0, 6).map(x => linea(x, 200)).filter(Boolean);
  if (r.web && !/^(?:https?:\/\/)?[a-z0-9-]+(?:\.[a-z0-9-]+)+(?:\/[^\s"'<>]*)?$/i.test(r.web)) throw new Rechazo('FIRMA', 'Revisa la página web de tu firma.');
  r.logo = typeof d.logo === 'string' ? d.logo : '';
  if (r.logo) {
    const m = r.logo.length <= 300000 && r.logo.match(LOGO), b = m && Buffer.from(m[2], 'base64');
    if (!m || !(m[1] === 'png' ? b.subarray(0, 4).toString('hex') === '89504e47' : b.subarray(0, 2).toString('hex') === 'ffd8')) throw new Rechazo('FIRMA', 'Esa imagen no se puede usar en la firma. Prueba con otra en PNG o JPG.');
  }
  if (r.soloImagen && !r.logo) throw new Rechazo('FIRMA', 'Elige la imagen de tu firma.');
  if (r.activa && !r.nombre) throw new Rechazo('FIRMA', 'Escribe tu nombre en la firma.');
  return r;
}
const html = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function firmaTexto(f, de) {
  return [f.despedida, f.despedida ? '' : null, f.nombre, f.cargo, f.empresa, f.telefono && 'Tel.: ' + f.telefono, 'Correo: ' + de, f.web && 'Web: ' + f.web, ...f.lineas].filter(x => x || x === '').join('\n');
}
function firmaHtml(f, de) {
  const p = (v, e) => v ? '<div style="' + (e || '') + '">' + v + '</div>' : '', img = (w, h) => f.logo ? '<div style="margin:10px 0"><img src="cid:firma-logo" alt="' + html(f.empresa || f.nombre) + '" style="max-width:' + w + ';' + h + '"></div>' : '';
  return '<div style="margin-top:20px;font-family:\'Segoe UI\',Arial,sans-serif;font-size:14px;line-height:1.5;color:#595959">' + p(html(f.despedida), 'color:#242424;margin-bottom:14px') + (f.soloImagen ? img('100%', 'width:553px') :
    p('<b>' + html(f.nombre) + '</b>') + p(html(f.cargo)) + p(html(f.empresa)) + img('200px', 'max-height:90px') + p(f.telefono && 'Tel.: ' + html(f.telefono)) + p('Correo: <a href="mailto:' + html(de) + '" style="color:#0563c1">' + html(de) + '</a>') +
    p(f.web && 'Web: <a href="' + html(/^https?:/i.test(f.web) ? f.web : 'https://' + f.web) + '" style="color:#0563c1">' + html(f.web) + '</a>') + f.lineas.map(x => p(html(x), 'font-size:11px')).join('')) + '</div>';
}
// El mensaje original va debajo de una respuesta o un reenvío.
function cita(m) {
  if (!m || !m.cuerpo) return null;
  const f = new Date(m.fecha), fecha = isNaN(f) ? '' : new Intl.DateTimeFormat('es-GT', { dateStyle: 'long', timeStyle: 'short', timeZone: 'America/Guatemala' }).format(f);
  return { datos: [['De', linea((m.deNombre && m.deNombre !== m.de ? m.deNombre + ' ' : '') + '<' + m.de + '>', 420)], ['Fecha', fecha], ['Para', (m.para || []).join(', ')], ['Asunto', m.asunto]].filter(x => x[1]), cuerpo: m.cuerpo };
}
function cuerpos({ texto: t, de, firma: f, cita: c }) {
  const bloque = v => '<div>' + html(String(v).replace(/\r\n?/g, '\n')).replace(/ {2}/g, ' &nbsp;').replace(/\n/g, '<br>') + '</div>', l = f && f.logo ? f.logo.match(LOGO) : null;
  return {
    texto: [t, f && firmaTexto(f, de), c && '________________________________\n' + c.datos.map(x => x[0] + ': ' + x[1]).join('\n') + '\n\n' + c.cuerpo].filter(Boolean).join('\n\n'),
    html: '<!doctype html><html lang="es"><head><meta charset="utf-8"></head><body style="font-family:\'Segoe UI\',Arial,sans-serif;font-size:15px;line-height:1.5;color:#242424">' + bloque(t) + (f ? firmaHtml(f, de) : '') + (c ? '<div style="margin-top:22px;padding-top:12px;border-top:1px solid #d1d1d1;font-size:14px">' + c.datos.map(x => '<div><b>' + x[0] + ':</b> ' + html(x[1]) + '</div>').join('') + '<br>' + bloque(c.cuerpo) + '</div>' : '') + '</body></html>',
    logo: l ? { tipo: 'image/' + l[1], datos: Buffer.from(l[2], 'base64') } : null
  };
}

module.exports = Object.freeze({ firma, cita, cuerpos, LIM, TIPOS, Rechazo, sha, texto, linea, correo, dominio, servidor, ipPublica, deHtml, limpio, extracto, partes, direcciones, idMensaje, desdeImap, idVinculo });
