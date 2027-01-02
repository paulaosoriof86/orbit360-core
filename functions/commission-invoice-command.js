'use strict';
// Server owner of commission invoices. Reached only through the signed
// operational callable; `facturas` stays closed to generic writes and to the
// browser. It never issues, certifies or annuls anything before SAT.
const contract = require('./commission-invoice-contract');
const MAX_ROWS = 2000;
const OPERATIONS = new Set(['list', 'prepare', 'registerDte', 'collect', 'void', 'xml']);

module.exports = function create({ db, HttpsError, authorize, withinScope, canonicalRef, eventRef, now, cleanId, isFinanceActor, today }) {
  const fail = (code, message, reason) => { throw new HttpsError(code, message, reason ? { reason } : undefined); };
  const checked = run => {
    try { return run(); }
    catch (error) { if (error && error.name !== 'HttpsError' && error.code && error instanceof contract.InvoiceError) fail('failed-precondition', error.message, error.code); throw error; }
  };
  const items = (tenantId, collection) => db.collection('tenants').doc(tenantId).collection('data').doc(collection).collection('items');
  const xmlRef = (tenantId, id) => db.collection('tenants').doc(tenantId).collection('commissionInvoiceXml').doc(id);
  const publicRow = row => { const out = Object.assign({}, row); for (const key of ['createdAt', 'updatedAt']) delete out[key]; return out; };
  async function rowsOf(reader, tenantId) {
    const snap = await reader(items(tenantId, 'facturas').limit(MAX_ROWS + 1));
    if (snap.docs.length > MAX_ROWS) fail('resource-exhausted', 'Hay demasiadas facturas para leerlas de una vez.');
    return snap.docs.map(doc => Object.assign({}, doc.data(), { id: doc.id })).filter(row => row.schemaVersion === contract.SCHEMA);
  }

  return async function execute(request, previewOnly) {
    const input = request.data || {}, spec = input.commissionInvoice || {}, operation = String(spec.operation || '');
    if ([].concat(input.mutations || []).length || spec.version !== 1 || !OPERATIONS.has(operation)) fail('invalid-argument', 'Solicitud de factura inválida.');
    const tenantId = cleanId(input.tenantId, 'tenantId');
    const actor = await authorize(request, tenantId, [{ collection: 'facturas' }]);
    if (!isFinanceActor(actor.activeRole)) fail('permission-denied', 'Las facturas requieren un rol de Finanzas o Dirección.');
    const allowed = row => withinScope(actor, 'facturas', 'conciliaciones', row) && (!previewOnly || row.__syntheticQa === true);
    const done = (invoice, extra) => Object.assign({ ok: true, serverOwned: true, schemaVersion: contract.SCHEMA, operation, invoice: publicRow(invoice) }, extra);

    if (operation === 'list') {
      const rows = (await rowsOf(query => query.get(), tenantId)).filter(allowed);
      return { ok: true, serverOwned: true, schemaVersion: contract.SCHEMA, operation, invoices: rows.map(publicRow) };
    }
    const event = (tx, action, invoice, detail) => tx.set(eventRef(tenantId, 'facom_' + contract.sha([tenantId, invoice.id, action, invoice.rev].join('|')).slice(0, 28)),
      Object.assign({ schemaVersion: contract.SCHEMA, tenantId, actorUid: actor.uid, activeRole: actor.activeRole, action: 'commission_invoice_' + action, invoiceId: invoice.id, rev: invoice.rev, createdAt: now() }, detail));
    const log = (row, t) => [...(row.bitacora || []), { ts: today(), t, uid: actor.uid }].slice(-50);
    const save = (tx, ref, before, patch, text) => {
      const after = Object.assign({}, before, patch, { rev: before.rev + 1, bitacora: log(before, text), updatedByUid: actor.uid });
      tx.set(ref, Object.assign({}, after, { updatedAt: now() }));
      return after;
    };

    if (operation === 'prepare') {
      const insurerId = cleanId(spec.aseguradoraId, 'aseguradoraId'), ids = [].concat(spec.comisionIds || []).map(id => cleanId(id, 'comisionId'));
      if (ids.length > 300 || new Set(ids).size !== ids.length) fail('invalid-argument', 'Lista de comisiones inválida.');
      const invoice = await db.runTransaction(async tx => {
        const insurerSnap = await tx.get(canonicalRef(tenantId, 'aseguradoras', insurerId));
        if (!insurerSnap.exists) fail('not-found', 'Aseguradora no encontrada.');
        const insurer = Object.assign({}, insurerSnap.data(), { id: insurerId });
        if ((insurer.tenantId && insurer.tenantId !== tenantId) || !withinScope(actor, 'aseguradoras', 'aseguradoras', insurer)) fail('permission-denied', 'Aseguradora fuera de tu alcance.');
        if (previewOnly && insurer.__syntheticQa !== true) fail('permission-denied', 'Preview solo admite aseguradoras sintéticas.');
        const commissions = [];
        for (const id of ids) {
          const snap = await tx.get(canonicalRef(tenantId, 'comisiones', id));
          if (!snap.exists) fail('not-found', 'Comisión no encontrada: ' + id);
          const row = Object.assign({}, snap.data(), { id });
          if ((row.tenantId && row.tenantId !== tenantId) || !withinScope(actor, 'comisiones', 'comisiones', row)) fail('permission-denied', 'Comisión fuera de tu alcance.');
          commissions.push(row);
        }
        const existing = await rowsOf(query => tx.get(query), tenantId), active = existing.filter(row => row.estado !== 'anulada');
        const same = row => row.aseguradoraId === insurerId && row.periodo === spec.periodo && row.moneda === String(spec.moneda || '').toUpperCase() && row.kind === (spec.kind || 'comision');
        if (active.some(same)) fail('already-exists', 'Ya existe una factura de este tipo para la aseguradora y el mes.', 'INVOICE_ALREADY_EXISTS');
        const used = new Set(active.flatMap(row => row.comisionIds || [])), repeated = ids.filter(id => used.has(id));
        if (repeated.length) fail('failed-precondition', repeated.length + ' comisiones ya están en otra factura.', 'COMMISSION_ALREADY_INVOICED');
        const draft = checked(() => contract.buildDraft(spec, { tenantId, insurer, commissions, sequence: existing.filter(same).length + 1 }));
        Object.assign(draft, { bitacora: log({}, 'Borrador preparado'), createdByUid: actor.uid }, previewOnly ? { __syntheticQa: true } : {});
        if (!allowed(draft)) fail('permission-denied', 'Tu alcance no permite facturar en este país.');
        tx.set(canonicalRef(tenantId, 'facturas', draft.id), Object.assign({}, draft, { createdAt: now(), updatedAt: now() }));
        event(tx, 'prepare', draft, { total: draft.total, moneda: draft.moneda });
        return draft;
      });
      return done(invoice);
    }

    const id = cleanId(spec.id, 'id'), ref = canonicalRef(tenantId, 'facturas', id);
    const current = async reader => {
      const snap = await reader(ref), row = snap.exists ? Object.assign({}, snap.data(), { id }) : null;
      if (!row || row.schemaVersion !== contract.SCHEMA) fail('not-found', 'Factura no encontrada.');
      if (!allowed(row)) fail('permission-denied', 'Factura fuera de tu alcance.');
      return row;
    };
    const fresh = row => { if (spec.rev !== row.rev) fail('aborted', 'La factura cambió en otra sesión. Recárgala antes de continuar.', 'INVOICE_CHANGED'); };

    if (operation === 'xml') {
      const row = await current(r => r.get()), snap = await xmlRef(tenantId, id).get();
      if (!snap.exists) fail('not-found', 'Esta factura no tiene XML guardado.');
      const xml = snap.data().xml;
      if (!row.dte || contract.sha(xml) !== row.dte.xmlSha256) fail('data-loss', 'El XML guardado no coincide con la factura.');
      return done(row, { xml });
    }
    if (operation === 'registerDte') {
      const xml = String(spec.xml || ''), dte = checked(() => contract.readDte(xml));
      let reused = false;
      const invoice = await db.runTransaction(async tx => {
        const row = await current(r => tx.get(r)), rows = await rowsOf(query => tx.get(query), tenantId);
        if (row.dte) { if (row.dte.autorizacion === dte.autorizacion && row.dte.xmlSha256 === dte.xmlSha256) { reused = true; return row; } fail('failed-precondition', 'La factura ya tiene otro XML registrado.', 'DTE_ALREADY_REGISTERED'); }
        if (row.estado !== 'por_emitir') fail('failed-precondition', 'La factura ya no es un borrador.', 'STATE_INVALID');
        fresh(row);
        if (rows.some(other => other.id !== id && other.dte && other.dte.autorizacion === dte.autorizacion)) fail('already-exists', 'Ese XML ya está registrado en otra factura.', 'DTE_DUPLICATE');
        // The first registered invoice fixes the issuer; later ones must match.
        const issuers = [...new Set(rows.filter(other => other.dte && (other.__syntheticQa === true) === (row.__syntheticQa === true)).map(other => other.dte.nitEmisor))];
        checked(() => contract.matchDte(row, dte, issuers[0]));
        const after = save(tx, ref, row, { estado: 'por_cobrar', dte, fecha: dte.fecha, numero: dte.serie + '-' + dte.numero }, 'Factura certificada registrada');
        tx.set(xmlRef(tenantId, id), { tenantId, invoiceId: id, xml, sha256: dte.xmlSha256, createdByUid: actor.uid, createdAt: now() });
        event(tx, 'register_dte', after, { autorizacion: dte.autorizacion, xmlSha256: dte.xmlSha256 });
        return after;
      });
      return done(invoice, { reused, signatureVerified: false });
    }
    if (operation === 'collect') {
      let movement = null;
      const invoice = await db.runTransaction(async tx => {
        const row = await current(r => tx.get(r));
        if (row.estado !== 'por_cobrar' || !row.dte) fail('failed-precondition', row.estado === 'cobrada' ? 'La factura ya está cobrada.' : 'Solo se cobra una factura certificada.', 'STATE_INVALID');
        fresh(row);
        const cobro = checked(() => contract.collection(row, spec.cobro || {}, today())), movementId = 'fmv_' + id, movementRef = canonicalRef(tenantId, 'finmovs', movementId);
        if ((await tx.get(movementRef)).exists) fail('failed-precondition', 'Ya existe un ingreso para esta factura.', 'MOVEMENT_EXISTS');
        const after = save(tx, ref, row, { estado: 'cobrada', fechaCobro: cobro.fecha, cobro: Object.assign(cobro, { movimientoId: cobro.deposito ? movementId : '' }) }, 'Cobro registrado');
        // Cash is only what reached the bank; withholdings are tax credits.
        if (cobro.deposito) {
          movement = Object.assign({ id: movementId, schemaVersion: contract.SCHEMA, tenantId, pais: row.pais, moneda: row.moneda, periodo: cobro.fecha.slice(0, 7), dia: Number(cobro.fecha.slice(8, 10)),
            tipo: 'ingreso', clase: 'Comisión cobrada', categoria: 'Comisión cobrada', concepto: 'Cobro factura ' + row.numero + ' · ' + row.razonSocial, valor: cobro.deposito, estado: 'recaudado',
            aseguradoraId: row.aseguradoraId, facturaId: id, facturaNum: row.numero, totalFactura: row.total, retencionIsr: cobro.retencionIsr, retencionIva: cobro.retencionIva, banco: cobro.banco, refBanco: cobro.ref },
          row.__syntheticQa === true ? { __syntheticQa: true } : {});
          tx.set(movementRef, Object.assign({}, movement, { createdAt: now(), createdByUid: actor.uid, updatedAt: now(), updatedByUid: actor.uid }));
        }
        event(tx, 'collect', after, { deposito: cobro.deposito, retencionIsr: cobro.retencionIsr, retencionIva: cobro.retencionIva });
        return after;
      });
      return done(invoice, { movement });
    }
    // void: discards a draft, or records an annulment ALREADY made before SAT.
    const motivo = contract.clean(spec.motivo, 300);
    if (motivo.length < 5) fail('invalid-argument', 'Escribe el motivo.');
    const invoice = await db.runTransaction(async tx => {
      const row = await current(r => tx.get(r));
      if (!['por_emitir', 'por_cobrar'].includes(row.estado)) fail('failed-precondition', 'Una factura cobrada o anulada no se puede anular aquí.', 'STATE_INVALID');
      fresh(row);
      let anulacion = { motivo, certificada: false };
      if (row.dte) {
        if (spec.anuladaEnSat !== true) fail('failed-precondition', 'Anúlala primero en la SAT y luego confírmalo aquí.', 'SAT_ANNULMENT_REQUIRED');
        const fecha = checked(() => contract.date(spec.fechaAnulacion, 'Anulación'));
        if (fecha < row.dte.fecha || fecha > today()) fail('invalid-argument', 'Fecha de anulación inválida.');
        anulacion = { motivo, certificada: true, fecha };
      }
      const after = save(tx, ref, row, { estado: 'anulada', anulacion }, row.dte ? 'Anulación en la SAT registrada' : 'Borrador descartado');
      event(tx, 'void', after, { certificada: !!row.dte });
      return after;
    });
    return done(invoice);
  };
};
