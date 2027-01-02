'use strict';
// Lectura de un buzón por IMAP sobre TLS. Abre las carpetas solo para lectura:
// nunca marca, mueve ni borra nada. Lo único que escribe es la copia en Enviados
// de un correo que la persona acaba de enviar.
const dns = require('node:dns').promises;
const C = require('./mail-contract');

async function resolver(host) {
  let ips = [];
  try { ips = await dns.lookup(host, { all: true }); } catch (_) { throw new C.Rechazo('SERVIDOR_NO_RESPONDE', 'No se encontró el servidor de correo ' + host + '.'); }
  if (!ips.length || !ips.every(x => C.ipPublica(x.address))) throw new C.Rechazo('SERVIDOR_INVALIDO', 'Ese servidor de correo no está permitido.');
  return (ips.find(x => x.family === 4) || ips[0]).address;
}

async function abrir({ host, correo, clave }, prueba) {
  const { ImapFlow } = require('imapflow');
  const ip = prueba ? prueba.ip : await resolver(host);
  const c = new ImapFlow({
    host: ip, port: prueba ? prueba.port : 993, secure: true, servername: host, tls: Object.assign({ servername: host, minVersion: 'TLSv1.2' }, prueba && prueba.tls),
    auth: { user: correo, pass: clave }, logger: false, disableAutoIdle: true, connectionTimeout: 15000, greetingTimeout: 10000, socketTimeout: 45000
  });
  c.on('error', () => {});
  try { await c.connect(); } catch (e) {
    try { c.close(); } catch (_) {}
    if (e && e.authenticationFailed) throw new C.Rechazo('CLAVE_RECHAZADA', 'El servidor de correo no aceptó la dirección o la clave.');
    if (/CERT|certificate|altname/i.test(String(e && (e.code || e.message)))) throw new C.Rechazo('CERTIFICADO', 'El certificado del servidor ' + host + ' no corresponde a ese nombre. Revisa el servidor de correo.');
    throw new C.Rechazo('SERVIDOR_NO_RESPONDE', 'El servidor de correo no respondió. Inténtalo de nuevo en unos minutos.');
  }
  const bajar = async (uid, parte, max) => {
    const d = await c.download(String(uid), parte, { uid: true, maxBytes: max + 1 });
    if (!d || !d.content) return null;
    const trozos = []; let n = 0; for await (const t of d.content) { trozos.push(t); n += t.length; if (n > max) { d.content.destroy(); break; } }
    return { datos: Buffer.concat(trozos), cortado: n > max };
  };
  return {
    async carpetas() {
      const l = await c.list(), env = l.find(x => x.specialUse === '\\Sent') || l.find(x => /(^|[./])(sent|enviados|sent items|sent messages)$/i.test(x.path));
      return { recibidos: 'INBOX', enviados: env ? env.path : '' };
    },
    async nuevos(ruta, { uidValidity, ultimoUid, desde, limite }) {
      const b = await c.mailboxOpen(ruta, { readOnly: true }), val = String(b.uidValidity), seguir = val === String(uidValidity || '');
      const base = seguir ? Number(ultimoUid) || 0 : 0;
      let uids = (await c.search(base ? { uid: (base + 1) + ':*' } : { since: desde }, { uid: true })) || [];
      uids = uids.filter(u => u > base).sort((x, y) => x - y);
      const toca = uids.slice(0, limite), mensajes = [];
      if (toca.length) for await (const m of c.fetch(toca.join(','), { uid: true, envelope: true, flags: true, internalDate: true, bodyStructure: true }, { uid: true })) mensajes.push(m);
      for (const m of mensajes) {
        const p = C.partes(m.bodyStructure); m.cuerpo = '';
        for (const k of ['plano', 'html']) {
          if (!p[k] || m.cuerpo) continue;
          const d = await bajar(m.uid, p[k], 200 * 1024), t = d ? d.datos.toString('utf8') : '';
          m.cuerpo = (k === 'html' ? C.deHtml(t) : t).trim();
        }
      }
      // Sin mensajes en la ventana, avanza hasta el último uid existente.
      const ultimo = toca.length ? toca[toca.length - 1] : Math.max(base, seguir ? 0 : Number(b.uidNext || 1) - 1);
      return { uidValidity: val, ultimoUid: ultimo, quedan: uids.length - toca.length, mensajes };
    },
    async parte(ruta, uidValidity, uid, parte, max) {
      const b = await c.mailboxOpen(ruta, { readOnly: true });
      return String(b.uidValidity) === String(uidValidity) ? bajar(uid, parte, max) : null;
    },
    // El diseño del mensaje, con las imágenes que trae dentro. Lo de internet no se descarga.
    async diseno(ruta, uidValidity, uid) {
      const b = await c.mailboxOpen(ruta, { readOnly: true }); if (String(b.uidValidity) !== String(uidValidity)) return null;
      const m = await c.fetchOne(String(uid), { uid: true, bodyStructure: true }, { uid: true }), p = m && m.bodyStructure && C.partes(m.bodyStructure); if (!p || !p.html) return null;
      const d = await bajar(uid, p.html, 1024 * 1024); if (!d || d.cortado) return null;
      let html = d.datos.toString('utf8'), resto = 4 * 1024 * 1024; const usadas = [];
      for (const i of p.imagenes.slice(0, 20)) {
        const refs = ['cid:' + i.cid, 'cid:' + encodeURIComponent(i.cid)].filter(x => html.includes(x)); if (!refs.length || i.bytes > resto * 1.4) continue;
        const a = await bajar(uid, i.parte, resto); if (!a || a.cortado) continue;
        resto -= a.datos.length; usadas.push(i.parte); refs.forEach(x => { html = html.split(x).join('data:' + i.tipo + ';base64,' + a.datos.toString('base64')); });
      }
      return { html, usadas };
    },
    // Deja la copia una sola vez: si el proveedor ya la guardó, no la repite.
    async guardarEnviado(ruta, raw, messageId) {
      await c.mailboxOpen(ruta, { readOnly: true });
      const hay = await c.search({ header: { 'message-id': messageId } }, { uid: true });
      if (!hay || !hay.length) await c.append(ruta, raw, ['\\Seen'], new Date());
    },
    async buscarEnviado(ruta, messageId) { await c.mailboxOpen(ruta, { readOnly: true }); const hay = await c.search({ header: { 'message-id': messageId } }, { uid: true }); return !!(hay && hay.length); },
    async cerrar() { try { await c.logout(); } catch (_) { try { c.close(); } catch (e) {} } }
  };
}
module.exports = { abrir, resolver };
