'use strict';
// Commission invoices issued by the brokerage to insurers (Guatemala, FEL).
// Pure contract: money, identity and certified-XML rules. No I/O.
// It reads what the certifier already certified; it does NOT verify the XML
// digital signatures and never claims to.
const crypto = require('node:crypto');
const SCHEMA = 'gravicentra-commission-invoice-v1';
const IVA_PCT = 12;
const KINDS = Object.freeze({ comision: 'Comisiones', incentivo: 'Incentivo' });
const MAX_XML = 200000;

class InvoiceError extends Error { constructor(code, message) { super(message); this.code = code; } }
const fail = (code, message) => { throw new InvoiceError(code, message); };
const clean = (value, max = 300) => String(value == null ? '' : value).replace(/[\u0000-\u001f]+/g, ' ').trim().slice(0, max);
const sha = value => crypto.createHash('sha256').update(String(value), 'utf8').digest('hex');
const nit = value => clean(value, 40).toUpperCase().replace(/[^0-9K]/g, '');
// SAT modulus-11 check digit. Catches typing errors before anything is issued.
function validNit(value) {
  const id = nit(value);
  if (!/^\d{1,12}[0-9K]$/.test(id)) return false;
  const body = id.slice(0, -1), sum = [...body].reduce((total, digit, i) => total + Number(digit) * (body.length + 1 - i), 0);
  const check = (11 - (sum % 11)) % 11;
  return id.slice(-1) === (check === 10 ? 'K' : String(check));
}
function cents(value, label, { zero = false } = {}) {
  const n = typeof value === 'number' ? value : typeof value === 'string' && /^\d+(\.\d+)?$/.test(value.trim()) ? Number(value) : NaN;
  const out = Math.round((n + Number.EPSILON) * 100);
  if (!Number.isFinite(n) || n < 0 || !Number.isSafeInteger(out) || n > 1e9 || (!zero && out === 0)) fail('AMOUNT_INVALID', `${label}: importe inválido.`);
  return out;
}
const money = value => value / 100;
function period(value) { const p = clean(value, 7); if (!/^20\d{2}-(0[1-9]|1[0-2])$/.test(p)) fail('PERIOD_INVALID', 'Mes inválido.'); return p; }
function date(value, label) {
  const d = clean(value, 10), parsed = new Date(d + 'T00:00:00Z');
  if (!/^20\d{2}-\d{2}-\d{2}$/.test(d) || Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== d) fail('DATE_INVALID', `${label}: fecha inválida.`);
  return d;
}
// IVA is included in the total the insurer's statement asks to invoice.
function split(totalCents) { const base = Math.round(totalCents * 100 / (100 + IVA_PCT)); return { base, iva: totalCents - base }; }

function buildDraft(input, { tenantId, insurer, commissions, sequence }) {
  const kind = clean(input.kind, 20) || 'comision';
  if (!KINDS[kind]) fail('KIND_INVALID', 'Tipo de factura inválido.');
  if (clean(insurer.pais || insurer.country, 8).toUpperCase() !== 'GT') fail('COUNTRY_UNSUPPORTED', 'FEL aplica solo a aseguradoras de Guatemala.');
  const receiverNit = nit(insurer.nit);
  if (!validNit(receiverNit)) fail('INSURER_NIT_INVALID', 'El NIT de la aseguradora falta o no es válido. Corrígelo en su ficha.');
  const currency = clean(input.moneda, 8).toUpperCase();
  if (!['GTQ', 'USD'].includes(currency)) fail('CURRENCY_INVALID', 'Moneda inválida.');
  const periodo = period(input.periodo), total = cents(input.total, 'Total a facturar'), { base, iva } = split(total);
  let commissionBase = 0;
  for (const row of commissions) {
    if (row.aseguradoraId !== insurer.id || clean(row.pais, 8).toUpperCase() !== 'GT' || clean(row.moneda, 8).toUpperCase() !== currency || row.periodo !== periodo)
      fail('COMMISSION_MISMATCH', `La comisión ${row.id} no corresponde a esta aseguradora, mes o moneda.`);
    commissionBase += cents(row.monto, 'Comisión ' + row.id, { zero: true });
  }
  if (kind === 'incentivo' && commissions.length) fail('INCENTIVE_WITH_COMMISSIONS', 'Un incentivo no cubre comisiones de pólizas.');
  const difference = base - commissionBase, reason = clean(input.differenceReason, 300);
  // One cent per line is rounding; anything above needs a stated reason.
  if (kind === 'comision' && Math.abs(difference) > Math.max(5, commissions.length) && reason.length < 5)
    fail('DIFFERENCE_REASON_REQUIRED', `La planilla y las comisiones registradas difieren en ${currency} ${money(Math.abs(difference)).toFixed(2)} sin IVA. Escribe el motivo.`);
  const concepto = clean(input.concepto, 300);
  if (concepto.length < 5) fail('CONCEPT_REQUIRED', 'Escribe el concepto de la factura.');
  const key = [tenantId, insurer.id, periodo, currency, kind, sequence].join('|');
  return {
    id: 'facom_' + sha(key).slice(0, 32), schemaVersion: SCHEMA, tenantId, pais: 'GT', aseguradoraId: insurer.id, kind, periodo, moneda: currency,
    total: money(total), base: money(base), iva: money(iva), ivaPct: IVA_PCT,
    nit: receiverNit, razonSocial: clean(insurer.facturacion && insurer.facturacion.razonSocial || insurer.nombre, 200), concepto,
    comisionIds: commissions.map(row => row.id), comisionesBase: money(commissionBase), diferencia: kind === 'comision' ? money(difference) : 0, motivoDiferencia: reason,
    estado: 'por_emitir', rev: 1
  };
}

/* Minimal, strict XML reader: elements, attributes, text and CDATA.
   DTDs are rejected, so no entity can be declared or expanded. */
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const decode = s => s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (_, e) => {
  if (e[0] !== '#') { if (!ENT[e]) fail('XML_INVALID', 'El XML contiene una entidad no permitida.'); return ENT[e]; }
  const code = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : Number(e.slice(1));
  if (!(code > 0 && code <= 0x10ffff)) fail('XML_INVALID', 'El XML no es válido.');
  return String.fromCodePoint(code);
});
function parseXml(source) {
  const xml = String(source == null ? '' : source).replace(/^\uFEFF/, '');
  if (!xml.trim() || Buffer.byteLength(xml, 'utf8') > MAX_XML) fail('XML_SIZE', 'El XML está vacío o supera 200 KB.');
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) fail('XML_DTD', 'El XML contiene definiciones no permitidas.');
  const root = { name: '', attrs: {}, children: [], text: '' }, stack = [root];
  const token = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[([\s\S]*?)\]\]>|<\/([^\s>]+)\s*>|<([^\s/>!?]+)((?:\s+[^\s=>/]+\s*=\s*(?:"[^"<]*"|'[^'<]*'))*)\s*(\/?)>|([^<]+)/g;
  let at = 0, match;
  while ((match = token.exec(xml))) {
    if (match.index !== at) fail('XML_INVALID', 'El XML no es válido.');
    at = token.lastIndex;
    const top = stack[stack.length - 1];
    if (match[1] !== undefined) top.text += match[1];
    else if (match[2]) { if (stack.length < 2 || top.tag !== match[2]) fail('XML_INVALID', 'El XML no es válido.'); stack.pop(); }
    else if (match[3]) {
      const node = { tag: match[3], name: match[3].split(':').pop(), attrs: {}, children: [], text: '' };
      for (const a of match[4].matchAll(/([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) node.attrs[a[1].split(':').pop()] = decode(a[2] ?? a[3]);
      top.children.push(node);
      if (!match[5]) { if (stack.length > 60) fail('XML_INVALID', 'El XML no es válido.'); stack.push(node); }
    } else if (match[6]) top.text += decode(match[6]);
  }
  if (at !== xml.length || stack.length !== 1 || root.children.length !== 1 || root.text.trim()) fail('XML_INVALID', 'El XML no es válido.');
  return root.children[0];
}
function only(node, path) {
  let current = node;
  for (const name of path.split('/')) {
    const found = current.children.filter(child => child.name === name);
    if (found.length !== 1) fail('DTE_STRUCTURE', `El archivo no es una factura FEL certificada (${name}).`);
    current = found[0];
  }
  return current;
}
function readDte(source) {
  const root = parseXml(source);
  if (root.name !== 'GTDocumento') fail('DTE_STRUCTURE', 'El archivo no es un documento FEL de Guatemala.');
  const dte = only(root, 'SAT/DTE'), data = only(dte, 'DatosEmision'), general = only(data, 'DatosGenerales').attrs;
  const cert = only(dte, 'Certificacion'), auth = only(cert, 'NumeroAutorizacion'), uuid = clean(auth.text, 60).toUpperCase();
  if (!/^[0-9A-F]{8}(-[0-9A-F]{4}){3}-[0-9A-F]{12}$/.test(uuid) || !clean(auth.attrs.Serie, 40) || !/^\d{1,20}$/.test(clean(auth.attrs.Numero, 40)))
    fail('DTE_NOT_CERTIFIED', 'El XML no tiene autorización de certificación.');
  const totals = only(data, 'Totales'), taxes = totals.children.filter(c => c.name === 'TotalImpuestos').flatMap(c => c.children);
  const iva = taxes.filter(t => t.attrs.NombreCorto === 'IVA').reduce((sum, t) => sum + cents(t.attrs.TotalMontoImpuesto, 'IVA', { zero: true }), 0);
  const issued = clean(general.FechaHoraEmision, 40);
  return {
    tipo: clean(general.Tipo, 10), moneda: clean(general.CodigoMoneda, 8).toUpperCase(), fecha: date(issued.slice(0, 10), 'Emisión'), fechaHoraEmision: issued,
    nitEmisor: nit(only(data, 'Emisor').attrs.NITEmisor), nombreEmisor: clean(only(data, 'Emisor').attrs.NombreEmisor, 200), nitReceptor: nit(only(data, 'Receptor').attrs.IDReceptor),
    total: money(cents(clean(only(totals, 'GranTotal').text, 40), 'Total')), iva: money(iva),
    autorizacion: uuid, serie: clean(auth.attrs.Serie, 40), numero: clean(auth.attrs.Numero, 40),
    nitCertificador: nit(only(cert, 'NITCertificador').text), certificador: clean(only(cert, 'NombreCertificador').text, 200), fechaHoraCertificacion: clean(only(cert, 'FechaHoraCertificacion').text, 40),
    xmlSha256: sha(source)
  };
}
function matchDte(invoice, dte, issuerNit) {
  const problems = [];
  if (!['FACT', 'FCAM'].includes(dte.tipo)) problems.push(`es un documento ${dte.tipo || 'sin tipo'}, no una factura`);
  if (dte.nitReceptor !== invoice.nit) problems.push('el NIT de la aseguradora no coincide');
  if (!validNit(dte.nitEmisor)) problems.push('el NIT del emisor no es válido');
  if (issuerNit && dte.nitEmisor !== nit(issuerNit)) problems.push('la emitió otra empresa');
  if (dte.moneda !== invoice.moneda) problems.push('la moneda no coincide');
  if (Math.abs(cents(dte.total, 'Total') - cents(invoice.total, 'Total')) > 1) problems.push(`el total es ${dte.moneda} ${dte.total.toFixed(2)} y el borrador dice ${invoice.total.toFixed(2)}`);
  else if (Math.abs(cents(dte.iva, 'IVA', { zero: true }) - cents(invoice.iva, 'IVA', { zero: true })) > 1) problems.push('el IVA no coincide');
  if (problems.length) fail('DTE_MISMATCH', 'El XML no corresponde a este borrador: ' + problems.join('; ') + '.');
}
function collection(invoice, input, today) {
  const fecha = date(input.fecha, 'Cobro');
  if (fecha > today) fail('DATE_FUTURE', 'La fecha de cobro no puede ser futura.');
  if (fecha < invoice.dte.fecha) fail('DATE_BEFORE_INVOICE', 'El cobro no puede ser anterior a la factura.');
  const deposito = cents(input.deposito, 'Depósito', { zero: true }), isr = cents(input.retencionIsr || 0, 'Retención de ISR', { zero: true }), iva = cents(input.retencionIva || 0, 'Retención de IVA', { zero: true });
  const total = cents(invoice.total, 'Total');
  if (deposito + isr + iva !== total) fail('COLLECTION_UNBALANCED', `El depósito más las retenciones suman ${money(deposito + isr + iva).toFixed(2)} y la factura es de ${money(total).toFixed(2)}.`);
  const banco = clean(input.banco, 120), ref = clean(input.ref, 120);
  if (deposito && (!banco || !ref)) fail('DEPOSIT_REFERENCE_REQUIRED', 'Indica el banco y el número de depósito.');
  return { fecha, deposito: money(deposito), retencionIsr: money(isr), retencionIva: money(iva), constanciaIsr: clean(input.constanciaIsr, 120), constanciaIva: clean(input.constanciaIva, 120), banco, ref };
}
module.exports = { SCHEMA, IVA_PCT, KINDS, InvoiceError, nit, validNit, split, buildDraft, parseXml, readDte, matchDte, collection, clean, sha, date };
