'use strict';
// Envío de un correo desde el buzón de una persona, por SMTP sobre TLS.
// Nunca reintenta: devuelve 'aceptado' o 'incierto' (la conexión se cortó después
// de entregar el mensaje), y lanza Rechazo solo cuando es seguro que no salió.
const C = require('./mail-contract');
const { resolver } = require('./mail-imap');

const MODO = { secure: true, port: 465 };

async function componer(m) {
  const MailComposer = (x => x.default || x.MailComposer || x)(require('nodemailer/lib/mail-composer'));
  const nodo = new MailComposer({
    from: { name: m.nombre || '', address: m.de }, to: m.para, cc: m.cc || [], subject: m.asunto, text: m.cuerpo, html: m.html || undefined, messageId: m.messageId, date: new Date(m.fecha || Date.now()),
    inReplyTo: m.enRespuestaA || undefined, references: (m.referencias || []).filter(Boolean), disableUrlAccess: true, disableFileAccess: true, newline: '\r\n',
    attachments: (m.logo ? [{ filename: m.logo.tipo === 'image/png' ? 'logo.png' : 'logo.jpg', contentType: m.logo.tipo, content: m.logo.datos, cid: 'firma-logo', contentDisposition: 'inline' }] : []).concat((m.adjuntos || []).map(a => ({ filename: a.nombre, contentType: a.tipo || 'application/octet-stream', content: a.datos, contentDisposition: 'attachment' })))
  }).compile();
  // La copia oculta viaja solo en el sobre, no en el mensaje.
  return { raw: await nodo.build(), sobre: { from: m.de, to: [...new Set([...m.para, ...(m.cc || []), ...(m.cco || [])])] } };
}

async function conexion({ host, correo, clave }, prueba) {
  const SMTPConnection = (x => x.default || x.SMTPConnection || x)(require('nodemailer/lib/smtp-connection'));
  const ip = prueba ? prueba.ip : await resolver(host);
  const c = new SMTPConnection(Object.assign({ host: ip, servername: host, name: C.dominio(correo), connectionTimeout: 15000, greetingTimeout: 10000, socketTimeout: 60000, tls: Object.assign({ servername: host, minVersion: 'TLSv1.2' }, prueba && prueba.tls) }, MODO, prueba && { port: prueba.port }));
  const paso = f => new Promise((ok, no) => { const fin = e => { c.removeListener('error', fin); e ? no(e) : ok(); }; c.once('error', fin); f(fin); });
  c.on('error', () => {});
  try { await paso(f => c.connect(() => f())); } catch (e) {
    c.close(); if (/CERT|certificate|altname/i.test(String(e.code) + e.message)) throw new C.Rechazo('CERTIFICADO', 'El certificado del servidor de salida ' + host + ' no corresponde a ese nombre.');
    throw new C.Rechazo('SERVIDOR_NO_RESPONDE', 'El servidor de salida no respondió. El correo no se envió.');
  }
  try { await paso(f => c.login({ user: correo, pass: clave }, f)); } catch (e) {
    c.close(); if (e.code === 'EAUTH' && e.responseCode) throw new C.Rechazo('CLAVE_RECHAZADA', 'El servidor de salida no aceptó la dirección o la clave. El correo no se envió.');
    throw new C.Rechazo('SERVIDOR_NO_RESPONDE', 'El servidor de salida no respondió. El correo no se envió.');
  }
  return c;
}
// Comprueba que el buzón puede enviar, sin enviar nada.
async function comprobar(cuenta, prueba) { (await conexion(cuenta, prueba)).quit(); }

async function enviar(cuenta, { raw, sobre }, prueba) {
  const c = await conexion(cuenta, prueba);
  return new Promise((ok, no) => {
    let listo = false; const fin = f => { if (listo) return; listo = true; try { c.quit(); } catch (_) {} f(); };
    c.once('error', () => fin(() => ok({ estado: 'incierto', rechazados: [] }))); c.once('end', () => fin(() => ok({ estado: 'incierto', rechazados: [] })));
    c.send(sobre, raw, (e, info) => fin(() => {
      if (!e) return ok({ estado: 'aceptado', rechazados: (info.rejected || []).map(String) });
      // Solo una respuesta explícita del servidor demuestra que no lo aceptó.
      if (e.responseCode >= 400 || e.code === 'EENVELOPE') return no(new C.Rechazo('NO_ACEPTADO', 'El servidor no aceptó el correo' + (e.rejected && e.rejected.length ? ' para ' + e.rejected.join(', ') : '') + '. No se envió.'));
      return ok({ estado: 'incierto', rechazados: [] });
    }));
  });
}
module.exports = { componer, comprobar, enviar };
