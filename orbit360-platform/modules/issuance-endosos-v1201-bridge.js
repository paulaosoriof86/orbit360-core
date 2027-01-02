/* ============================================================
   Orbit 360 · Bridge UX Emisión + Endosos v1.201
   ------------------------------------------------------------
   - Comparativo → Solicitud de emisión en Ops.
   - Propuestas → gestión en Ops; Cotizar es acción separada por rol.
   - Renovar → gestión de renovación aceptada en Ops.
   - Ops decide solicitar emisión o registrar renovación en firme.
   - Endoso solicitado o emitido → mismo dueño canónico con aprobación y auditoría.
   - Ops muestra controles de emisión/endoso en la ficha de gestión.
   ============================================================ */
window.Orbit = window.Orbit || {};
Orbit.modules = Orbit.modules || {};
(function () {
  const I = Orbit.issuance;
  const E = Orbit.endorsements;
  const A = Orbit.access;
  const U = Orbit.ui;
  const S = () => Orbit.store;
  if (!I || !E || !A || Orbit.__issuanceEndorsementsV1201) return;
  Orbit.__issuanceEndorsementsV1201 = true;

  function esc(v) { return U && U.esc ? U.esc(String(v == null ? '' : v)) : String(v || ''); }
  function today() { return U && U.today ? U.today() : new Date().toISOString().slice(0, 10); }
  function plusYear(date) { const d = new Date((date || today()) + 'T00:00:00'); d.setFullYear(d.getFullYear() + 1); return d.toISOString().slice(0, 10); }
  function toast(v) { try { U.toast(v); } catch (e) {} }
  function modal(id, title, body, actions, width, contextLabel) {
    let b = document.getElementById(id); if (b) b.remove();
    b = document.createElement('div'); b.id = id; b.className = 'drawer-back open'; b.style.cssText = 'display:grid;place-items:center;z-index:245';
    b.innerHTML = `<div class="ciclo-card" style="width:min(${width || 720}px,96vw);max-height:92vh;display:flex;flex-direction:column">
      <div class="ciclo-h" style="background:linear-gradient(120deg,#1f3a5f,#142840)">
        <div><div class="ciclo-eyebrow">${esc(contextLabel || "Gestión operativa · Renovaciones")}</div><h2 style="margin:0">${esc(title)}</h2></div>
        <div class="ciclo-h-act"><button class="imp-x" data-close aria-label="Cerrar">✕</button></div>
      </div>
      <div style="padding:18px 20px;overflow:auto;flex:1">${body}</div>
      <div class="ciclo-foot"><div style="margin-left:auto;display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap">${actions || ''}<button class="btn ghost" data-close>Cancelar</button></div></div>
    </div>`;
    document.body.appendChild(b);
    const close = () => b.remove(); b.querySelectorAll('[data-close]').forEach(x => x.onclick = close); b.addEventListener('click', e => { if (e.target === b) { e.preventDefault(); e.stopPropagation(); } });
    return b;
  }
  function frequencyFromPayments(n) { return ({1:'Contado',2:'Semestral',3:'Cuatrimestral',4:'Trimestral',6:'Bimestral',12:'Mensual'})[+n] || (+n > 1 ? 'Mensual' : 'Contado'); }
  function paymentsFromFrequency(f) { const n=Orbit.primas&&Orbit.primas.cuotasDe?+Orbit.primas.cuotasDe(f):0; return n>0?n:1; }
  function renewalDefaultPayments(source) { const expected=paymentsFromFrequency(source&&source.frecuencia||'Contado'), raw=Math.max(0,+(source&&source.cuotas)||0); return raw>0&&raw===expected?raw:expected; }
  function normKey(v) { return String(v == null ? '' : v).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,''); }
  function r2(v) { return Math.round(((+v || 0) + Number.EPSILON) * 100) / 100; }
  function documentedFieldsHtml(prefix, value, renewal) {
    value = value || {};
    const calendar = !renewal && Array.isArray(value.vencimientosDocumentados) && value.vencimientosDocumentados.length
      ? Orbit.primas.formatCalendarioDocumentado(value.vencimientosDocumentados) : '';
    return `<label class="ce-l">Cargo documentado no gravado con IVA<input id="${prefix}-nonvat" type="number" min="0" step="0.01" class="o-sel" value="${esc(value.cargoNoGravadoMonto || 0)}"></label>
      <label class="ce-l">Concepto del cargo no gravado<input id="${prefix}-nonvat-concept" class="o-sel" value="${esc(value.cargoNoGravadoConcepto || '')}"></label>
      <label class="ce-l">Documento del cargo no gravado<input id="${prefix}-nonvat-ref" class="o-sel" value="${esc(!renewal && value.cargoNoGravadoDocumentRef || '')}" placeholder="O usa la póliza emitida confirmada en este formulario"></label>
      <label class="ce-l" style="grid-column:1/-1">Vencimientos del documento<textarea id="${prefix}-documented-calendar" class="o-sel" rows="3" placeholder="1 | AAAA-MM-DD | referencia del documento">${esc(calendar)}</textarea><small>Una línea por recibo: cuota | vencimiento contractual | referencia. Límite operativo opcional como cuarta columna. Las fechas de la vigencia anterior no se copian a la renovación.</small></label>`;
  }
  function documentedFieldsPayload($, prefix, count, documentRef) {
    const value = suffix => String($('#' + prefix + '-' + suffix).value || '').trim();
    const amount = value('nonvat'), concept = value('nonvat-concept'), ref = value('nonvat-ref'), out = {};
    if (Number(amount) !== 0 || concept || ref) Object.assign(out, Orbit.primas.cargoNoGravado({
      cargoNoGravadoMonto: amount, cargoNoGravadoConcepto: concept, cargoNoGravadoDocumentRef: ref || documentRef || ''
    }));
    const calendar = value('documented-calendar');
    if (calendar) out.vencimientosDocumentados = Orbit.primas.parseCalendarioDocumentado(calendar, count);
    return out;
  }
  function validatedRenewalTariff(insurerId, source, payments) {
    const insurer = insurerId ? S().get('aseguradoras', insurerId) : null;
    if (!insurer) return null;
    const rates = insurer.cotTasas || {}, validated = insurer.cotTasasValidadas || {};
    const wanted = [source && source.ramo, source && source.producto, source && source.subramo].map(normKey).filter(Boolean);
    const sameFamily = (a,b) => a===b || (!!a && !!b && (a.includes(b) || b.includes(a))) || (/auto|vehicul/.test(a) && /auto|vehicul/.test(b));
    const key = Object.keys(rates).find(k => wanted.some(w => sameFamily(normKey(k), w)));
    if (!key || validated[key] !== true) return null;
    const cfg = rates[key] || {}, geMap = cfg.gastosEmisionPct || {}, rfMap = cfg.recargoFraccPct || {};
    const country = String(source && source.pais || '').toUpperCase();
    const gePct = Number(geMap[country]);
    const hasGe = Number.isFinite(gePct);
    const hasRf = Object.prototype.hasOwnProperty.call(rfMap, String(payments)) && Number.isFinite(Number(rfMap[payments]));
    return { insurer, key, cfg, hasGe, gePct: hasGe ? gePct : 0, hasRf, recargoPct: hasRf ? Number(rfMap[payments]) : null };
  }
  function documentaryRef(doc) { return String(doc && (doc.documentRef || doc.fileId || doc.archivoRef) || '').trim(); }
  function clientDocumentOptions(client) {
    return (client && Array.isArray(client.documentos) ? client.documentos : [])
      .map(doc => ({ ref: documentaryRef(doc), name: String(doc && (doc.nombre || doc.name) || 'Documento') }))
      .filter(doc => doc.ref);
  }
  async function persistManagementDocuments(request, clientId, existingRef, files, category) {
    const id = request && request.id;
    if (!id) throw Error('DOCUMENT_MANAGEMENT_ID_REQUIRED');
    const attached = [].concat(request.adjuntos || []);
    if (existingRef && !attached.some(x => documentaryRef(x) === existingRef)) {
      const client = S().get('clientes',clientId);
      const opt = clientDocumentOptions(client).find(d => d.ref === existingRef);
      if (!opt) throw Error('DOCUMENT_REFERENCE_NOT_AUTHORIZED_FOR_CLIENT');
      attached.push({documentRef:opt.ref,nombre:opt.name,clienteId,entidad:'gestion',entidadId:id,origen:'Documento cliente'});
    }
    const failed = [];
    for (const file of files) {
      const up = await Orbit.secureResources.uploadDocument(file,{
        entidad:'gestion',entidadId:id,clienteId,polizaId:request.sourcePolicyId || '',
        categoria:category || 'soporte_gestion',nombre:file.name
      });
      if (up && up.ok && (up.documentRef || up.fileId)) {
        const ref = up.documentRef || up.fileId;
        if (!attached.some(x => documentaryRef(x) === ref)) attached.push({
          documentRef:ref,nombre:up.nombre || file.name,driveUrl:up.driveUrl || up.externalUrl || '',
          externalUrl:up.externalUrl || up.driveUrl || '',mimeType:up.mimeType || file.type || '',
          size:file.size,clienteId,entidad:'gestion',entidadId:id,origen:'Drive'
        });
      } else failed.push({nombre:file.name,status:up && up.status || 'error'});
    }
    if (attached.length || failed.length) {
      const offer = Object.assign({},request.acceptedOffer || {});
      if (!offer.documentRef && attached.some(x => documentaryRef(x))) offer.documentRef = documentaryRef(attached.find(x => documentaryRef(x)));
      await S().updateDurable('gestiones',id,{
        adjuntos:attached,acceptedOffer:offer,documentoCargaPendiente:failed.length > 0,
        documentoCargaFallida:failed,actualizado:today()
      });
      const confirmed = S().get('gestiones',id);
      if (!confirmed || attached.some(d => !(confirmed.adjuntos || []).some(x => documentaryRef(x) === documentaryRef(d))))
        throw Error('DOCUMENT_DURABLE_READBACK_REQUIRED');
    }
    return {failed};
  }
  function documentaryUploadReady(files, clientId) {
    if (!files.length) return '';
    if (previewProtectedDriveClient(clientId)) return 'Preview protege expedientes reales. Usa la prueba documental sintética autorizada.';
    const state=Orbit.secureResources && Orbit.secureResources.documentUploadStatus &&
      Orbit.secureResources.documentUploadStatus({entidad:'gestion',clienteId});
    return state && state.available === true && state.uploadAvailable !== false ? '' :
      'Drive no está disponible para confirmar los documentos.';
  }
  function previewProtectedDriveClient(clientId) {
    return /--/.test(String(location.hostname || '')) && !!clientId && !/^b2[-_]/i.test(String(clientId));
  }
  function insurerForQuote(q) {
    const name = String(q && (q.nombre || q.aseguradora) || '').toLowerCase();
    return (S().all('aseguradoras') || []).find(a => a && a.nombre && (a.nombre.toLowerCase() === name || name.includes(a.nombre.toLowerCase()) || a.nombre.toLowerCase().includes(name))) || null;
  }
  function scopedClients() { return A.filter('clientes', S().all('clientes') || [], 'cliente360'); }

  function captureQuoteContext(host) {
    const btn = host && host.querySelector('#cz-comp'); if (!btn || btn.dataset.v1201) return;
    btn.dataset.v1201 = '1';
    btn.addEventListener('click', () => {
      const v = id => { const el = host.querySelector(id); return el ? el.value : ''; };
      const renewal = window.__orbitRenewalContext || {};
      window.__orbitQuoteContext = {
        clienteId: v('#cz-cliid') || renewal.clienteId || '', asesorId: v('#cz-ase') || '',
        pais: v('#cz-pais') || renewal.pais || '', ramo: v('#cz-ramo') || renewal.ramo || '',
        producto: v('#cz-sub') || renewal.producto || '', prospecto: v('#cz-cliente') || '',
        sourcePolicyId: renewal.policyId || '', renewalManagementId: renewal.gestionId || '',
        riesgo: { marca: v('#cz-marca') || v('#cz-marca-t'), linea: v('#cz-linea') || v('#cz-linea-t'), modelo: v('#cz-modelo') || v('#cz-modelo-t'), placa: v('#cz-placa'), anio: v('#cz-anio') }
      };
    }, true);
  }

  function installCotizadorContext() {
    const mod = Orbit.modules.cotizador; if (!mod || !mod.render || mod.__contextV1201) return;
    const original = mod.render.bind(mod);
    mod.render = function (host) { const out = original(host); setTimeout(() => captureQuoteContext(host), 0); return out; };
    mod.__contextV1201 = { original };
  }

  function quoteRows(snapshot) {
    // Use proposals actually shown in Comparativo, including user-edited/PDF rows.
    const proposals = snapshot && Array.isArray(snapshot.ofertas) ? snapshot.ofertas : [];
    return proposals.map((q, i) => {
      const insurer = insurerForQuote(q);
      return { index: i, insurerId: insurer && insurer.id || '', insurerName: insurer && insurer.nombre || q.nombre || q.aseguradora || ('Opción ' + (i + 1)), quote: q };
    });
  }

  async function openAcceptedProposal() {
    if (!I.canManage()) return toast('Tu rol activo no puede crear solicitudes de emisión.');
    try { await Orbit.cat.ensure(); } catch (_) { return toast('No se pudieron confirmar los catálogos del tenant.'); }
    const compared = Orbit.modules.comparativo && typeof Orbit.modules.comparativo.acceptanceSnapshot === 'function'
      ? Orbit.modules.comparativo.acceptanceSnapshot() : null;
    const context = Object.assign({}, window.__orbitQuoteContext || {}, window.__orbitRenewalContext || {},
      compared ? {pais:compared.pais,ramo:compared.ramo,producto:compared.producto} : {});
    const clients = scopedClients();
    const quotes = quoteRows(compared);
    const insurers = (S().all('aseguradoras') || []).filter(a => a.vinculada !== false);
    const selectedClient = clients.some(c => c.id === context.clienteId) ? context.clienteId : '';
    const selectedQuote = null;
    const selectedInsurer = '';
    const q = {};
    const initialCountry = context.pais || ((clients.find(c => c.id === selectedClient) || {}).pais) || 'GT';
    const initialRamo = context.ramo || '';
    const initialProduct = context.producto || '';
    const payments = +(q.fracc || 1) || 1;
    const start = context.sourcePolicyId ? ((S().get('polizas', context.sourcePolicyId) || {}).vigenciaFin || today()) : today();
    const body = `<div class="cfg-note" style="margin-bottom:13px">Registrar la aceptación crea una <b>Solicitud de emisión en Ops</b>. Todavía no crea una póliza ni recibos. La póliza nace únicamente al recibir número y documento reales de la aseguradora.</div><div class="cgrid">
      ${quotes.length ? `<label class="ce-l" style="grid-column:1/-1">Propuesta aceptada *<select id="emi-quote" class="o-sel"><option value="">— Seleccionar la propuesta que el cliente aceptó —</option>${quotes.map(row => `<option value="${row.index}">${esc(row.insurerName)} · ${esc((row.quote && (row.quote.cur || row.quote.moneda)) || (initialCountry === 'CO' ? 'COP' : 'GTQ'))} · ${esc(row.quote && row.quote.total || 0)}</option>`).join('')}</select><small class="muted">Debes elegir expresamente la oferta; no se acepta automáticamente la primera.</small></label>` : '<div class="cfg-note" style="grid-column:1/-1">No hay cotizaciones vinculadas al comparativo. Registra condiciones únicamente con referencia documental validada.</div>'}
      <label class="ce-l">Cliente *<select id="emi-cli" class="o-sel"><option value="">— Seleccionar cliente —</option>${clients.map(c => `<option value="${esc(c.id)}" ${c.id === selectedClient ? 'selected' : ''}>${esc(c.nombre)}</option>`).join('')}</select></label>
      <label class="ce-l">Aseguradora aceptada *<select id="emi-asg" class="o-sel"><option value="">— Seleccionar aseguradora —</option>${insurers.filter(a => !a.pais || a.pais === initialCountry).map(a => `<option value="${esc(a.id)}" ${a.id === selectedInsurer ? 'selected' : ''}>${esc(a.nombre)}</option>`).join('')}</select></label>
      <label class="ce-l">Ramo *<select id="emi-ramo" class="o-sel"><option value="">— Seleccionar ramo —</option></select></label>
      <label class="ce-l">Producto / subramo *<select id="emi-prod" class="o-sel"><option value="">— Seleccionar producto —</option></select></label>
      <label class="ce-l">País *<select id="emi-pais" class="o-sel"><option ${initialCountry === 'GT' ? 'selected' : ''}>GT</option><option ${initialCountry === 'CO' ? 'selected' : ''}>CO</option></select></label>
      <label class="ce-l">Moneda *<select id="emi-mon" class="o-sel"><option ${initialCountry === 'GT' ? 'selected' : ''}>GTQ</option><option ${initialCountry === 'CO' ? 'selected' : ''}>COP</option></select></label>
      <label class="ce-l">Prima neta aceptada *<input id="emi-neta" type="number" class="o-sel" value="${+q.neta || 0}"></label>
      <label class="ce-l">Gastos de emisión<input id="emi-gem" type="number" class="o-sel" value="${+q.gastosEm || 0}"></label>
      <label class="ce-l">Gastos financieros<input id="emi-gfin" type="number" class="o-sel" value="${+q.recargo || 0}"></label>
      <label class="ce-l">IVA / impuestos<input id="emi-iva" type="number" class="o-sel" value="${+q.iva || 0}"></label>
      <label class="ce-l">Prima total aceptada *<input id="emi-total" type="number" class="o-sel" value="${+q.total || 0}"></label>
      <label class="ce-l">Cantidad de pagos<input id="emi-cuotas" type="number" min="1" class="o-sel" value="${payments}"></label>
      <label class="ce-l">Fuente de la oferta<select id="emi-source-type" class="o-sel"><option value="cotizacion_aseguradora">Cotización oficial de aseguradora</option><option value="pdf_validado">PDF / documento validado</option><option value="carga_manual_validada">Carga manual validada</option><option value="tarifa_parametrizada_validada">Tarifa parametrizada validada</option></select></label>
      <label class="ce-l">Referencia cotización / fuente<input id="emi-source" class="o-sel" placeholder="N.º cotización o referencia"></label>
      <label class="ce-l">Documento existente<select id="emi-doc" class="o-sel"><option value="">— Sin documento vinculado todavía —</option></select></label>
      <label class="ce-l" style="grid-column:1/-1">Adjuntar propuestas, aceptación y otros soportes
        <input id="emi-files" type="file" multiple class="o-sel" accept=".pdf,.png,.jpg,.jpeg,.doc,.docx,.xls,.xlsx,.txt,application/pdf,image/*">
        <small class="muted">Los archivos se vinculan a la solicitud canónica de Ops mediante Drive. La Preview protege los expedientes reales.</small>
      </label>
      <label class="ce-l">Inicio estimado<input id="emi-start" type="date" class="o-sel" value="${esc(start)}"></label>
      <label class="ce-l">Fin estimado<input id="emi-end" type="date" class="o-sel" value="${esc(plusYear(start))}"></label>
    </div><label class="ce-l" style="margin-top:12px">Nota operativa<textarea id="emi-note" class="o-sel" style="min-height:64px">${context.sourcePolicyId ? 'Renovación de póliza ' + esc((S().get('polizas', context.sourcePolicyId) || {}).numero || '') : ''}</textarea></label><label style="display:flex;gap:8px;align-items:flex-start;margin-top:12px"><input id="emi-accepted" type="checkbox"><span><b>El cliente confirmó esta opción.</b><small class="muted" style="display:block">La aceptación debe estar soportada por la gestión, correo, documento o registro correspondiente.</small></span></label>`;
    const b = modal('issuance-accepted-v1201','Registrar propuesta aceptada',body,'<button class="btn primary" data-save>Crear solicitud de emisión</button>',820,'Gestión operativa · Comparativo');
    const $ = s => b.querySelector(s);
    const country = $('#emi-pais'), currency = $('#emi-mon');
    const ramo = $('#emi-ramo'), product = $('#emi-prod'), quoteInput = $('#emi-quote'), clientInput = $('#emi-cli');
    const insurerInput = $('#emi-asg');
    const updateInsurerOptions = () => {
      const old = insurerInput.value;
      const rows = insurers.filter(a => !a.pais || a.pais === country.value);
      insurerInput.innerHTML = '<option value="">— Seleccionar aseguradora —</option>' +
        rows.map(a => '<option value="' + esc(a.id) + '">' + esc(a.nombre) + '</option>').join('');
      insurerInput.value = rows.some(a => a.id === old) ? old : '';
    };
    const paint = (node, values, preferred, label) => {
      const rows = [...new Set((values || []).map(v => String(v || '').trim()).filter(Boolean))];
      node.innerHTML = '<option value="">— Seleccionar ' + esc(label) + ' —</option>' + rows.map(v => '<option value="' + esc(v) + '">' + esc(v) + '</option>').join('');
      node.value = rows.includes(preferred) ? preferred : '';
    };
    const updateProducts = preferred => paint(product, Orbit.cat.subramosDe(country.value, ramo.value), preferred || '', 'producto');
    const updateRamos = (preferred, preferredProduct) => {
      paint(ramo, Orbit.cat.ramosDe(country.value), preferred || '', 'ramo');
      updateProducts(preferredProduct || '');
    };
    updateRamos(initialRamo, initialProduct);
    const existingDocs = clientId => clientDocumentOptions(S().get('clientes', clientId));
    const paintDocs = () => {
      const target = $('#emi-doc'), old = target.value;
      target.innerHTML = '<option value="">— Sin documento vinculado todavía —</option>' +
        existingDocs(clientInput.value).map(d => '<option value="' + esc(d.ref) + '">' + esc(d.name) + '</option>').join('');
      target.value = existingDocs(clientInput.value).some(d => d.ref === old) ? old : '';
    };
    paintDocs();
    clientInput.addEventListener('change', () => {
      paintDocs();
      const client = S().get('clientes', clientInput.value);
      if (client && client.pais && ['GT', 'CO'].includes(client.pais)) {
        country.value = client.pais; currency.value = client.pais === 'CO' ? 'COP' : 'GTQ'; updateRamos('', ''); updateInsurerOptions();
      }
    });
    country.onchange = () => { currency.value = country.value === 'CO' ? 'COP' : 'GTQ'; updateRamos('', ''); updateInsurerOptions(); };
    ramo.onchange = () => updateProducts('');
    if (quoteInput) quoteInput.addEventListener('change', () => {
      const row = quotes.find(x => String(x.index) === quoteInput.value);
      if (!row) return;
      const selected = row.quote || {};
      if (row.insurerId && Array.from(insurerInput.options).some(x => x.value === row.insurerId)) insurerInput.value = row.insurerId;
      else $('#emi-asg').value = '';
      updateRamos(selected.ramo || context.ramo || '', selected.producto || selected.subramo || context.producto || '');
      const amounts = {'#emi-neta': selected.neta, '#emi-total': selected.total, '#emi-gem': selected.gastosEm,
        '#emi-gfin': selected.recargo, '#emi-iva': selected.iva, '#emi-cuotas': selected.fracc};
      Object.keys(amounts).forEach(key => { if (amounts[key] != null && Number.isFinite(Number(amounts[key]))) $(key).value = String(amounts[key]); });
      if (selected.cur === 'GTQ' || selected.cur === 'COP') currency.value = selected.cur;
      $('#emi-source').value = String(selected.sourceRef || '').trim();
    });
    b.querySelector('[data-save]').onclick = async () => {
      const saveBtn = b.querySelector('[data-save]'), originalSaveText = saveBtn.textContent;
      if (quoteInput && !quoteInput.value) return toast('Selecciona la cotización realmente aceptada.');
      if (!ramo.value || !product.value) return toast('Selecciona ramo y producto desde el catálogo confirmado.');
      if (!$('#emi-asg').value) return toast('Selecciona la aseguradora aceptada.');
      const files = Array.from($('#emi-files').files || []);
      const clientId = $('#emi-cli').value, client = S().get('clientes', clientId);
      const uploadError = documentaryUploadReady(files, clientId);
      if (uploadError) return toast(uploadError);
      saveBtn.disabled = true; saveBtn.textContent = 'Guardando…';
      try {
      const cuotaN = Math.max(1, +$('#emi-cuotas').value || 1);
      const result = await I.createRequest({
        clienteId, asesorId: client && client.asesorId || context.asesorId, aseguradoraId: $('#emi-asg').value,
        sourcePolicyId: context.sourcePolicyId || '', renewalManagementId: context.renewalManagementId || context.gestionId || '',
        pais: country.value, moneda: currency.value, ramo: $('#emi-ramo').value.trim(), producto: $('#emi-prod').value.trim(),
        acceptedConfirmed: $('#emi-accepted').checked, riesgoActualizado: false,
        nota: $('#emi-note').value.trim(), origen: 'Comparativo',
        acceptedOffer: {
          aseguradoraId: $('#emi-asg').value, pais: country.value, moneda: currency.value,
          ramo: $('#emi-ramo').value.trim(), producto: $('#emi-prod').value.trim(),
          primaNeta: +$('#emi-neta').value || 0, gastosEmision: +$('#emi-gem').value || 0,
          gastosFinan: +$('#emi-gfin').value || 0, ivaMonto: +$('#emi-iva').value || 0,
          primaTotal: +$('#emi-total').value || 0, cuotas: cuotaN, frecuencia: frequencyFromPayments(cuotaN),
          sourceType: $('#emi-source-type').value, sourceRef: $('#emi-source').value.trim(), documentRef: $('#emi-doc').value.trim(),
          vigenciaInicioEstimada: $('#emi-start').value, vigenciaFinEstimada: $('#emi-end').value,
          riskContext: window.__orbitQuoteContext && window.__orbitQuoteContext.riesgo || {}
        }
      }, { motivo: 'Opción aceptada desde Comparativo' });
      if (!result.ok) { saveBtn.disabled = false; saveBtn.textContent = originalSaveText; return toast('No se creó: ' + (result.errors || []).join(', ')); }
      const selectedRef = $('#emi-doc').value.trim();
      const {failed} = await persistManagementDocuments(result.request,clientId,selectedRef,files,'propuesta_aceptada');
      b.remove();
      toast(failed.length ? 'Solicitud creada; algunos archivos siguen pendientes de confirmar en Drive.' : result.reused ? 'La solicitud de emisión ya estaba activa.' : 'Solicitud de emisión creada en Ops.');
      location.hash = '#/ops'; window.__orbitOpenGestion = result.request.id;
      } catch (error) {
        saveBtn.disabled = false; saveBtn.textContent = originalSaveText;
        toast('La operación no terminó con readback completo. Verifica la gestión en Ops antes de reintentar.');
      }
    };
  }

  function enhanceComparativo(host) {
    if (!host || host.querySelector('#cmp-accept-v1201')) return;
    const page = host.querySelector('.page'); if (!page) return;
    const bar = document.createElement('div'); bar.id = 'cmp-accept-v1201'; bar.className = 'card pad'; bar.style.cssText = 'margin-bottom:14px;display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;border-left:3px solid var(--red)';
    bar.innerHTML = `<div><b style="font-family:var(--f-display)">Decisión del cliente</b><div class="muted" style="font-size:12px">Registra la opción aceptada y continúa en Ops. No crea una póliza provisional.</div></div>${I.canManage() ? '<button class="btn primary" data-accept>Registrar opción aceptada</button>' : '<span class="badge neutral">Solo equipo autorizado</span>'}`;
    page.insertBefore(bar, page.children[1] || page.firstChild);
    const btn = bar.querySelector('[data-accept]'); if (btn) btn.onclick = openAcceptedProposal;
  }
  function installComparativo() {
    const mod = Orbit.modules.comparativo; if (!mod || !mod.render || mod.__issuanceV1201) return;
    const original = mod.render.bind(mod);
    mod.render = function (host) { const out = original(host); setTimeout(() => enhanceComparativo(host), 0); return out; };
    mod.__issuanceV1201 = { original };
  }

  function openIssueModal(request) {
    const offer = request.acceptedOffer || {}, source = request.sourcePolicyId ? S().get('polizas', request.sourcePolicyId) : null;
    const start = offer.vigenciaInicioEstimada || (source && source.vigenciaFin) || today();
    const body = `<div class="cfg-note" style="margin-bottom:13px">Completa únicamente con la póliza ya emitida. El número y el documento son obligatorios; al confirmar se crea la póliza, sus recibos y los vínculos de renovación.</div><div class="cgrid">
      <label class="ce-l">Número real de póliza *<input id="iss-num" class="o-sel"></label>
      <label class="ce-l">Documento de póliza emitida *<input id="iss-doc" class="o-sel" placeholder="documentRef"></label>
      <label class="ce-l">Vigencia inicio *<input id="iss-start" type="date" class="o-sel" value="${esc(start)}"></label>
      <label class="ce-l">Vigencia fin *<input id="iss-end" type="date" class="o-sel" value="${esc(plusYear(start))}"></label>
      <label class="ce-l">Frecuencia<select id="iss-freq" class="o-sel">${['Contado','Semestral','Cuatrimestral','Trimestral','Bimestral','Mensual'].map(x => `<option ${x === offer.frecuencia ? 'selected' : ''}>${x}</option>`).join('')}</select></label>
      <label class="ce-l">Cantidad de pagos<input id="iss-payments" type="number" min="1" class="o-sel" value="${+offer.cuotas || 1}"></label>
      <label class="ce-l">Forma de pago<input id="iss-form" class="o-sel" value="${esc(offer.formaPago || '')}"></label>
      <label class="ce-l">Conducto<input id="iss-conduct" class="o-sel" value="${esc(offer.conducto || '')}"></label>
      <label class="ce-l">Prima neta<input id="iss-net" type="number" class="o-sel" value="${+offer.primaNeta || 0}"></label>
      <label class="ce-l">Gastos emisión<input id="iss-gem" type="number" class="o-sel" value="${+offer.gastosEmision || 0}"></label>
      <label class="ce-l">Gastos financieros<input id="iss-gfin" type="number" class="o-sel" value="${+offer.gastosFinan || 0}"></label>
      <label class="ce-l">Otros<input id="iss-other" type="number" class="o-sel" value="${+offer.otros || 0}"></label>
      ${documentedFieldsHtml('iss', offer, false)}
      <label class="ce-l">Referencia aseguradora<input id="iss-source" class="o-sel" value="${esc(offer.sourceRef || '')}"></label>
    </div>`;
    const b = modal('issue-policy-v1201','Registrar emisión real',body,'<button class="btn primary" data-issue>Crear póliza y recibos</button>',760);
    const $ = s => b.querySelector(s);
    b.querySelector('[data-issue]').onclick = async () => {
      const issueBtn = b.querySelector('[data-issue]'), originalText = issueBtn.textContent; issueBtn.disabled = true; issueBtn.textContent = 'Guardando…';
      let documented;
      try { documented = documentedFieldsPayload($, 'iss', +$('#iss-payments').value || 1, $('#iss-doc').value.trim()); }
      catch (error) { issueBtn.disabled = false; issueBtn.textContent = originalText; return toast('Revisa el importe, concepto y documento del cargo no gravado y el calendario completo por recibo. No se creó ninguna póliza.'); }
      const result = await I.issueRequest(request.id, {
        ...documented,
        numero: $('#iss-num').value.trim(), documentRef: $('#iss-doc').value.trim(),
        vigenciaInicio: $('#iss-start').value, vigenciaFin: $('#iss-end').value,
        frecuencia: $('#iss-freq').value, cuotas: +$('#iss-payments').value || 1,
        formaPago: $('#iss-form').value.trim(), conducto: $('#iss-conduct').value.trim(),
        primaNeta: +$('#iss-net').value || 0, gastosEmision: +$('#iss-gem').value || 0,
        gastosFinan: +$('#iss-gfin').value || 0, otros: +$('#iss-other').value || 0,
        sourceRef: $('#iss-source').value.trim()
      }, { motivo: 'Póliza emitida recibida y verificada' });
      if (!result.ok) { issueBtn.disabled = false; issueBtn.textContent = originalText; return toast('No se emitió: ' + (result.errors || []).join(', ')); }
      b.remove(); const base = document.getElementById('ciclo-modal'); if (base) base.remove();
      toast(result.alreadyIssued ? 'La solicitud ya tenía una póliza vinculada.' : 'Póliza y recibos creados correctamente.');
      Orbit.modules.cliente360.verPoliza(result.policy.id);
    };
  }

  function beneficiaryLabel(value, index) {
    if(!value||typeof value!=='object')return String(value==null?'':value);
    const name=value.nombre||value.nombreCompleto||value.name||value.beneficiario||('Beneficiario registrado '+(index+1));
    const percentage=value.porcentaje!=null?value.porcentaje:value.participacion;
    return [name,value.parentesco,percentage!=null&&String(percentage).trim()!==''?String(percentage)+'%':''].filter(Boolean).join(' · ');
  }
  function endorsementProposalFromForm(b, type, policy) {
    if (type === 'sustitucion_vehiculo') return { vehiculoId: (b.querySelector('#end-current') || {}).value || '', nuevoVehiculo: { marca: b.querySelector('#end-marca').value.trim(), linea: b.querySelector('#end-linea').value.trim(), anio: b.querySelector('#end-anio').value, placa: b.querySelector('#end-placa').value.trim(), chasis: b.querySelector('#end-chasis').value.trim(), motor: b.querySelector('#end-motor').value.trim() }, nota: b.querySelector('#end-note').value.trim() };
    if (type === 'beneficiarios') {
      const previous=[].concat(policy&&policy.beneficiarios||[]);
      const values=b.querySelector('#end-benef').value.split(/\n+/).map(x=>x.trim()).filter(Boolean);
      return {beneficiarios:values.map(text=>{
        const matches=previous.filter((value,index)=>beneficiaryLabel(value,index)===text);
        return matches.length===1?matches[0]:text;
      }),nota:b.querySelector('#end-note').value.trim()};
    }
    if (type === 'forma_pago') return { frecuencia: b.querySelector('#end-freq').value, formaPago: b.querySelector('#end-form').value.trim(), cuotas: +b.querySelector('#end-cuotas').value || 1, conducto: b.querySelector('#end-conduct').value.trim(), nota: b.querySelector('#end-note').value.trim() };
    if (type === 'datos_riesgo') return { patch: { direccionRiesgo: b.querySelector('#end-dir').value.trim(), contactoRiesgo: b.querySelector('#end-contact').value.trim(), observacionesRiesgo: b.querySelector('#end-obs').value.trim() }, nota: b.querySelector('#end-note').value.trim() };
    return { nota: b.querySelector('#end-note').value.trim() };
  }
  function endFields(type, policy) {
    if (type === 'sustitucion_vehiculo') {
      const vehicles = (S().all('vehiculos') || []).filter(v => v.polizaId === policy.id && String(v.estado || '').toLowerCase() !== 'histórico');
      return `<div class="cgrid"><label class="ce-l">Vehículo actual<select id="end-current" class="o-sel"><option value="">— Identificar automáticamente —</option>${vehicles.map(v => `<option value="${esc(v.id)}">${esc([v.marca,v.linea,v.placa].filter(Boolean).join(' · '))}</option>`).join('')}</select></label><label class="ce-l">Marca nuevo vehículo<input id="end-marca" class="o-sel"></label><label class="ce-l">Línea<input id="end-linea" class="o-sel"></label><label class="ce-l">Año<input id="end-anio" type="number" class="o-sel"></label><label class="ce-l">Placa<input id="end-placa" class="o-sel"></label><label class="ce-l">Chasis<input id="end-chasis" class="o-sel"></label><label class="ce-l">Motor<input id="end-motor" class="o-sel"></label></div>`;
    }
    if (type === 'beneficiarios') return `<label class="ce-l">Beneficiarios después del endoso<textarea id="end-benef" class="o-sel" style="min-height:100px" placeholder="Uno por línea">${esc([].concat(policy.beneficiarios||[]).map(beneficiaryLabel).join('\n'))}</textarea></label>`;
    if (type === 'forma_pago') return `<div class="cgrid"><label class="ce-l">Frecuencia<select id="end-freq" class="o-sel">${['Contado','Semestral','Cuatrimestral','Trimestral','Bimestral','Mensual'].map(x => `<option ${x===policy.frecuencia?'selected':''}>${x}</option>`).join('')}</select></label><label class="ce-l">Cantidad de pagos<input id="end-cuotas" type="number" min="1" class="o-sel" value="${Math.max(1,+policy.cuotas||1)}"></label><label class="ce-l">Forma de pago<input id="end-form" class="o-sel" value="${esc(policy.formaPago||'')}"></label><label class="ce-l">Conducto<input id="end-conduct" class="o-sel" value="${esc(policy.conducto||'')}"></label></div>`;
    if (type === 'datos_riesgo') return `<div class="cgrid"><label class="ce-l">Dirección del riesgo<input id="end-dir" class="o-sel" value="${esc(policy.direccionRiesgo||'')}"></label><label class="ce-l">Contacto del riesgo<input id="end-contact" class="o-sel" value="${esc(policy.contactoRiesgo||'')}"></label><label class="ce-l">Observaciones<input id="end-obs" class="o-sel" value="${esc(policy.observacionesRiesgo||'')}"></label></div>`;
    return '<div class="cfg-note">Este tipo se gestionará en Ops y no se aplicará automáticamente hasta que el tenant tenga reglas configuradas.</div>';
  }
  function directEndorsementAllowed(type) {
    return E.canManage()&&['sustitucion_vehiculo','beneficiarios','forma_pago','datos_riesgo'].includes(type)&&E.typeDef(type)?.apply===true;
  }
  function sameEndorsementProposal(a,b) {
    const stable=value=>Array.isArray(value)?value.map(stable):value&&typeof value==='object'?Object.fromEntries(Object.keys(value).sort().map(k=>[k,stable(value[k])])):value;
    return JSON.stringify(stable(a||{}))===JSON.stringify(stable(b||{}));
  }
  function openEndorsementRequest(policyId, intent) {
    const policy = S().get('polizas', policyId); if (!policy) return toast('Póliza no encontrada.');
    if (!A.canView('polizas', policy, 'cliente360')) return toast('Póliza fuera de tu alcance.');
    if (intent === 'issued' && !E.canManage()) return toast('Tu rol activo no puede registrar un endoso emitido.');
    const types = E.typeDefs();
    const body = `<div class="cfg-note" style="margin-bottom:12px">Si el endoso aún no fue emitido, crea la solicitud en Ops. Si la aseguradora ya emitió el endoso, revisa los datos heredados y registra el cambio aquí con su soporte, referencia y fecha efectiva.</div><label class="ce-l">Tipo de endoso<select id="end-type" class="o-sel">${types.map(t => `<option value="${esc(t.id)}">${esc(t.label)}</option>`).join('')}</select></label><div id="end-dynamic" style="margin-top:12px"></div><label class="ce-l" style="margin-top:12px">Motivo / detalle<textarea id="end-note" class="o-sel" style="min-height:70px"></textarea></label><label class="ce-l" style="margin-top:10px">Documento inicial / endoso emitido<input id="end-doc" class="o-sel" placeholder="Referencia documental Drive; obligatoria para aplicación directa"></label><div id="end-direct-fields" style="margin-top:12px;display:none"><div class="cgrid"><label class="ce-l">Referencia del endoso emitido *<input id="end-direct-ref" class="o-sel"></label><label class="ce-l">Fecha efectiva *<input id="end-direct-date" type="date" class="o-sel" value="${esc(today())}"></label></div><small class="muted">La aplicación conserva el historial de la póliza y cierra su registro de trazabilidad. La sustitución también conserva el vehículo anterior como histórico.</small></div>`;
    const footer='<button class="btn ghost" data-create>Solicitar endoso en Ops</button>'+
      (E.canManage()?'<button class="btn primary" data-direct>Registrar endoso ya emitido</button>':'');
    const b = modal('endorsement-request-v1201',(intent === 'issued' ? 'Registrar endoso emitido · ' : 'Endoso de póliza · ') + (policy.numero || ''),body,footer,720,'Endosos · Solicitud o registro en firme');
    b.dataset.endorsementIntent = intent === 'issued' ? 'issued' : 'request';
    const type = b.querySelector('#end-type'), dynamic = b.querySelector('#end-dynamic');
    const direct = b.querySelector('[data-direct]'), create = b.querySelector('[data-create]');
    const paint = () => {
      dynamic.innerHTML = endFields(type.value, policy);
      const allowed=directEndorsementAllowed(type.value);
      if(direct)direct.textContent=type.value==='sustitucion_vehiculo'?'Registrar sustitución ya emitida':'Registrar endoso ya emitido';
      if(direct)direct.style.display=allowed?'':'none';
      b.querySelector('#end-direct-fields').style.display=allowed?'':'none';
    };
    type.onchange = paint; paint();
    const submit = async issued => {
      if(create.disabled||direct&&direct.disabled)return;
      if(issued&&!directEndorsementAllowed(type.value))return toast('Tu rol activo o este tipo de endoso no permiten aplicación directa.');
      const doc=b.querySelector('#end-doc').value.trim(),note=b.querySelector('#end-note').value.trim();
      const ref=b.querySelector('#end-direct-ref').value.trim(),date=b.querySelector('#end-direct-date').value;
      if(issued){
        if(!doc||!ref||!date||!note)return toast('Indica documento, referencia, fecha efectiva y motivo del endoso emitido.');
        if(type.value==='sustitucion_vehiculo'){
        const vehicles=(S().all('vehiculos')||[]).filter(v=>v.polizaId===policy.id&&String(v.estado||'').toLowerCase()!=='histórico');
        const selectedCurrent=b.querySelector('#end-current').value;
        if((vehicles.length>1&&!selectedCurrent)||(!vehicles.length&&!policy.vehiculoId))
          return toast('Identifica el vehículo anterior antes de registrar su sustitución.');
        if(![b.querySelector('#end-placa').value,b.querySelector('#end-marca').value,b.querySelector('#end-linea').value,
              b.querySelector('#end-chasis').value,b.querySelector('#end-motor').value].some(x=>String(x||'').trim()))
          return toast('Ingresa la identificación del nuevo vehículo antes de crear la gestión.');
        }
        if(type.value==='beneficiarios'&&!b.querySelector('#end-benef').value.trim())return toast('Indica los beneficiarios que quedan vigentes según el endoso.');
        if(type.value==='forma_pago'&&(!b.querySelector('#end-form').value.trim()||!b.querySelector('#end-conduct').value.trim()||+b.querySelector('#end-cuotas').value<1))return toast('Completa forma de pago, conducto y cantidad de pagos emitidos.');
      }
      create.disabled=true;if(direct)direct.disabled=true;
      try{
        const proposal=endorsementProposalFromForm(b,type.value,policy);
        const result=await E.createRequest(policy.id,type.value,proposal,
          {documentRef:doc,nota:note,motivo:issued?'Endoso ya emitido por la aseguradora':'Solicitud de endoso desde Cliente 360'});
        if(!result.ok)return toast('No se creó: '+(result.errors||[]).join(', '));
        if(issued&&result.reused){
          const saved=result.request;
          if(!sameEndorsementProposal(saved.propuestaCambios,proposal)||saved.documentRef&&saved.documentRef!==doc||
             saved.endorsementStage==='APROBADO_PENDIENTE_APLICACION'&&(saved.referenciaAseguradora!==ref||saved.fechaEfectiva!==date))
            return toast('Ya existe una gestión de este tipo con otros cambios o soporte. Revisa esa gestión antes de aplicar; esta ficha permanece abierta.');
        }
        if(!issued){
          b.remove();toast(result.reused?'Ya existe una gestión activa de este tipo.':'Endoso confirmado en Ops.');
          location.hash='#/ops';window.__orbitOpenGestion=result.request.id;return;
        }
        const applied=await E.apply(result.request.id,{documentedOnly:true,referenciaAseguradora:ref,documentRef:doc,fechaEfectiva:date,motivo:note});
        if(!applied.ok){
          return toast('El endoso aún no quedó confirmado. La ficha conserva tus datos para reintentar la misma operación sin duplicar la gestión.');
        }
        b.remove();toast(applied.alreadyApplied?'El endoso ya estaba aplicado.':'Endoso emitido aplicado y registrado en el historial de la póliza.');
        Orbit.modules.cliente360.verPoliza(applied.policy.id);
      }catch(error){toast('No se confirmó la operación. Revisa la gestión y la póliza antes de repetirla.');}
      finally{create.disabled=false;if(direct)direct.disabled=false;}
    };
    create.onclick=()=>submit(false);
    if(direct)direct.onclick=()=>submit(true);
  }

  const ENDORSEMENT_ERRORS = {
    permiso_endoso_denegado: 'Tu rol activo no puede aplicar endosos.', poliza_no_encontrada: 'La póliza de esta gestión no está disponible.', poliza_fuera_alcance: 'La póliza está fuera de tu alcance.',
    aprobacion_documental_endoso_incompleta: 'Completa la referencia de la aseguradora, el documento aprobado y la fecha efectiva.', endoso_documental_requiere_confirmacion: 'Confirma que el endoso ya fue emitido y que este registro no cambia datos de la póliza.',
    tipo_endoso_requiere_flujo_configurado: 'Este tipo de endoso ya no existe en la configuración.', campos_no_financieros_requeridos: 'La solicitud no trae datos del riesgo para cambiar.',
    correccion_pago_fuera_del_plan: 'El plan nuevo tiene menos recibos que los ya pagados.', correccion_pagos_superan_prima: 'Los pagos aplicados superan la prima total del plan nuevo.',
    correccion_saldo_sin_recibo: 'El plan nuevo no deja recibos abiertos para el saldo que falta.', correccion_recibos_abiertos_sin_saldo: 'Los pagos aplicados ya cubren la prima: el plan nuevo dejaría recibos en cero.',
    correccion_recibos_pagados_repetidos: 'Hay dos recibos pagados con el mismo número de orden. Retira el pago repetido con «Corregir pago».', aplicacion_endoso_no_confirmada: 'El servidor no confirmó la aplicación. Revisa la póliza antes de repetirla.'
  };
  const endorsementErrorText = errors => [].concat(errors || []).map(x => ENDORSEMENT_ERRORS[String(x).split(':')[0]] || 'No fue posible confirmar el endoso (' + String(x).replace(/[^\w:,-]/g, '').slice(0, 80) + ').').join(' ');
  function openApplyEndorsement(request) {
    const documented = !(E.typeDef(request.endorsementType) || {}).apply;
    const body = `<div class="cfg-note" style="margin-bottom:12px">${documented ? 'Este tipo de endoso no cambia datos de la póliza de forma automática. Se registra el documento emitido en su historial y la gestión se cierra.' : ''} Aplica únicamente con aprobación real. El documento y la referencia quedan vinculados a la gestión y a la auditoría.</div><div class="cgrid"><label class="ce-l">Referencia de aseguradora *<input id="enda-ref" class="o-sel"></label><label class="ce-l">Documento de endoso aprobado *<input id="enda-doc" class="o-sel" value="${esc(request.documentRef || '')}"></label><label class="ce-l">Fecha efectiva *<input id="enda-date" type="date" class="o-sel" value="${esc(request.fechaEfectiva || today())}"></label></div><label class="ce-l" style="margin-top:12px">Motivo de aplicación *<textarea id="enda-mot" class="o-sel" style="min-height:64px"></textarea></label>`;
    const b = modal('endorsement-apply-v1201',documented ? 'Registrar endoso emitido' : 'Aplicar endoso aprobado',body + (documented ? '<label style="display:flex;gap:8px;align-items:flex-start;margin-top:12px"><input id="enda-documented" type="checkbox"><span>Confirmo que la aseguradora ya emitió este endoso. Los datos de la póliza que cambien se corrigen aparte.</span></label>' : ''),'<button class="btn primary" data-apply>' + (documented ? 'Registrar y cerrar gestión' : 'Aplicar cambio') + '</button>',620);
    const apply = b.querySelector('[data-apply]');
    apply.onclick = async () => {
      if (apply.disabled) return;
      if (!currentWorkflowManagement(request.id) || !E.canManage()) return toast('La gestión o la póliza ya no están en tu alcance autorizado.');
      apply.disabled = true;
      try {
        const result = await E.apply(request.id, { documentedOnly: documented && b.querySelector('#enda-documented').checked === true, referenciaAseguradora: b.querySelector('#enda-ref').value.trim(), documentRef: b.querySelector('#enda-doc').value.trim(), fechaEfectiva: b.querySelector('#enda-date').value, motivo: b.querySelector('#enda-mot').value.trim() });
        if (!result.ok) return toast('No se aplicó. ' + endorsementErrorText(result.errors));
        b.remove(); const base = document.getElementById('ciclo-modal'); if (base) base.remove();
        toast(result.alreadyApplied ? 'El endoso ya estaba aplicado.' : 'Endoso confirmado y auditado.');
        Orbit.modules.cliente360.verPoliza(result.policy.id);
      } catch (error) { toast('No se confirmó la aplicación del endoso.'); }
      finally { apply.disabled = false; }
    };
  }

  function renewalSource(g) { return S().get('polizas', g && (g.sourcePolicyId || g.polizaId)); }
  function renewalInsurers(source) {
    return (S().all('aseguradoras') || []).filter(a => a && a.vinculada !== false && (!source || !source.pais || !a.pais || a.pais === source.pais || [].concat(a.paises || []).includes(source.pais)));
  }
  function renewalContextFromManagement(g) {
    const p=renewalSource(g)||{},c=S().get('clientes',p.clienteId)||{};
    return {policyId:p.id||g.polizaId||'',clienteId:p.clienteId||g.clienteId||'',gestionId:g.id||'',pais:p.pais||c.pais||'',moneda:p.moneda||'',ramo:p.ramo||g.ramo||'',producto:p.producto||p.subramo||'',renuevaDe:p.id||g.polizaId||''};
  }
  function openRenewalQuoteFromOps(g) {
    if (!I.canManage()) return toast('Tu rol activo no puede cotizar directamente.');
    const ctx=renewalContextFromManagement(g); if(!ctx.policyId)return toast('No se encontró la póliza origen.');
    window.__orbitRenewalContext=ctx; location.hash='#/cotizador?renueva='+encodeURIComponent(ctx.policyId);
  }
  function openProposalApproval(g) {
    const source=renewalSource(g); if(!source)return toast('No se encontró la póliza origen.');
    const body='<div class="cfg-note">Convierte esta gestión de propuestas en una renovación aceptada. Después, Operaciones podrá solicitar emisión o registrar la renovación en firme.</div><label style="display:flex;gap:8px;align-items:flex-start;margin-top:14px"><input id="ops-ren-accepted" type="checkbox"><span><b>El cliente aprobó la renovación.</b><small class="muted" style="display:block">Debe existir soporte de la decisión.</small></span></label><label class="ce-l" style="margin-top:12px">Nota / referencia de aprobación<textarea id="ops-ren-note" class="o-sel" style="min-height:72px"></textarea></label>';
    const b=modal('ops-renewal-approval-v1201','Registrar aprobación del cliente',body,'<button class="btn primary" data-confirm>Confirmar renovación aceptada</button>',620);
    const btn=b.querySelector('[data-confirm]');
    btn.onclick=async()=>{
      if(!b.querySelector('#ops-ren-accepted').checked)return toast('Confirma primero la aprobación del cliente.');
      const original=btn.textContent;btn.disabled=true;btn.textContent='Guardando…';
      try{
        await S().updateDurable('gestiones',g.id,{
          workflowType:'renewal_accepted',renewalAction:'client_approved',acceptedConfirmed:true,
          clientApprovalAt:new Date().toISOString(),clientApprovalNote:b.querySelector('#ops-ren-note').value.trim(),
          tipo:'Renovación aceptada',titulo:'Renovación aceptada · '+(source.numero||''),estado:'Pendiente',
          proximaAccion:'Operaciones: solicitar emisión o registrar renovación en firme',
          nota:b.querySelector('#ops-ren-note').value.trim()||g.nota||'Cliente aprobó la renovación.'
        });
        b.remove();toast('Aprobación registrada.');Orbit.ciclo.openGestion(g.id);
      }catch(e){btn.disabled=false;btn.textContent=original;toast('No fue posible registrar la aprobación.');}
    };
  }
  function openRenewalIssuance(g) {
    if(!I.canManage())return toast('Tu rol activo no puede solicitar emisión.');
    const source=renewalSource(g);if(!source)return toast('No se encontró la póliza origen.');
    const insurers=renewalInsurers(source),client=S().get('clientes',source.clienteId)||{};
    const selected=source.aseguradoraId||((insurers[0]||{}).id||''),payments=Math.max(1,+source.cuotas||1);
    const body=`<div class="cfg-note" style="margin-bottom:12px">El cliente ya aprobó renovar. Esta acción crea una <b>solicitud interna de emisión en Ops</b>; no envía correo ni crea todavía la nueva póliza. Desde Ops se controla el seguimiento hasta recibir la emisión en firme.</div><div class="cgrid">
      <label class="ce-l">Aseguradora aceptada *<select id="reni-asg" class="o-sel">${insurers.map(a=>`<option value="${esc(a.id)}" ${a.id===selected?'selected':''}>${esc(a.nombre)}</option>`).join('')}</select></label>
      <label class="ce-l">Producto / subramo *<input id="reni-prod" class="o-sel" value="${esc(source.producto||source.subramo||'')}"></label>
      <label class="ce-l">Prima neta aceptada *<input id="reni-net" type="number" class="o-sel" value="${+source.primaNeta||0}"></label>
      <label class="ce-l">Prima total aceptada *<input id="reni-total" type="number" class="o-sel" value="${+source.primaTotal||+source.prima||0}"></label>
      <label class="ce-l">Cantidad de pagos<input id="reni-payments" type="number" min="1" class="o-sel" value="${payments}"></label>
      <label class="ce-l">Forma de pago<input id="reni-form" class="o-sel" value="${esc(source.formaPago||'')}"></label>
      <label class="ce-l">Referencia de propuesta / aceptación<input id="reni-source" class="o-sel" placeholder="Cotización, correo, WhatsApp o referencia"></label>
      <label class="ce-l">Documento existente<select id="reni-doc" class="o-sel"><option value="">— Sin documento vinculado —</option>${clientDocumentOptions(client).map(d=>`<option value="${esc(d.ref)}">${esc(d.name)}</option>`).join('')}</select></label>
      <label class="ce-l">Adjuntar propuesta y documentos de aceptación<input type="file" id="reni-files" class="o-sel" multiple accept=".pdf,.png,.jpg,.jpeg,.doc,.docx,.xls,.xlsx,.txt,application/pdf,image/*"><small class="muted">Se vinculan a la gestión en Ops mediante Drive.</small></label>
    </div>`;
    const b=modal('ops-renewal-issuance-v1201','Crear solicitud de emisión en Ops',body,'<button class="btn primary" data-create>Crear solicitud en Ops</button>',740);
    const $=x=>b.querySelector(x),btn=b.querySelector('[data-create]');
    btn.onclick=async()=>{
      const original=btn.textContent, files=Array.from($('#reni-files').files||[]);
      const preflight=documentaryUploadReady(files,source.clienteId);
      if(preflight)return toast(preflight);
      btn.disabled=true;btn.textContent='Guardando…';
      try {
      const insurerId=$('#reni-asg').value,cuotas=Math.max(1,+$('#reni-payments').value||1);
      const result=await I.createRequest({
        clienteId:source.clienteId,asesorId:source.asesorId,aseguradoraId:insurerId,
        sourcePolicyId:source.id,renewalManagementId:g.id,pais:source.pais,moneda:source.moneda,
        ramo:source.ramo,producto:$('#reni-prod').value.trim(),acceptedConfirmed:true,
        nota:g.clientApprovalNote||g.nota||'Renovación aprobada por el cliente.',origen:'Ops · Renovación aceptada',
        acceptedOffer:{aseguradoraId:insurerId,pais:source.pais,moneda:source.moneda,ramo:source.ramo,
          producto:$('#reni-prod').value.trim(),primaNeta:+$('#reni-net').value||0,primaTotal:+$('#reni-total').value||0,
          cuotas,frecuencia:frequencyFromPayments(cuotas),formaPago:$('#reni-form').value.trim(),
          sourceType:'renovacion_aceptada',sourceRef:$('#reni-source').value.trim(),documentRef:$('#reni-doc').value.trim()}
      },{motivo:'Renovación aprobada: solicitar emisión a aseguradora'});
      if(!result.ok){btn.disabled=false;btn.textContent=original;return toast('No se creó: '+(result.errors||[]).join(', '));}
      const docResult=await persistManagementDocuments(result.request,source.clienteId,$('#reni-doc').value.trim(),files,'propuesta_renovacion');
      try{await S().updateDurable('gestiones',g.id,{estado:'En proceso',renewalAction:'issuance_requested',issuanceRequestId:result.request.id,emisionGestionId:result.request.id,proximaAccion:'Esperar emisión de aseguradora'});}catch(e){throw Error('RENEWAL_ORIGIN_LINK_READBACK_REQUIRED');}
      b.remove();const base=document.getElementById('ciclo-modal');if(base)base.remove();
      toast(docResult.failed.length?'Solicitud creada con documentos pendientes de confirmar.':'Solicitud de emisión creada en Ops.');
      location.hash='#/ops';window.__orbitOpenGestion=result.request.id;
      }catch(e){btn.disabled=false;btn.textContent=original;toast('Verifica la gestión en Ops antes de reintentar. No se confirmó toda la operación.');}
    };
  }
  function renewalTermEnd(previousStart, previousEnd, nextStart) {
    function dateOf(value) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(value || '')) return null;
      const date = new Date(value + 'T00:00:00Z');
      return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value ? date : null;
    }
    function addMonths(date, months) {
      const last = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + months + 1, 0));
      last.setUTCDate(Math.min(date.getUTCDate(), last.getUTCDate()));
      return last.toISOString().slice(0, 10);
    }
    const start = dateOf(previousStart), end = dateOf(previousEnd), next = dateOf(nextStart);
    if (!start || !end || !next || end <= start) return '';
    const months = (end.getUTCFullYear() - start.getUTCFullYear()) * 12 + end.getUTCMonth() - start.getUTCMonth();
    if (months > 0 && addMonths(start, months) === previousEnd) return addMonths(next, months);
    return '';
  }
  function openDirectRenewal(g, options) {
    const role=String(Orbit.session&&Orbit.session.rol&&Orbit.session.rol()||'');
    if(!['Dirección','SuperAdmin','AdminTenant','Admin','Operativo'].includes(role)||!I.canManage()||
      !(A.can&&A.can('renovaciones','edit')))return toast('Tu rol activo no puede registrar la renovación.');
    const confirmAcceptance=options&&typeof options.confirmAcceptance==='function'?options.confirmAcceptance:null;
    let approvalPending=!!(g&&g.acceptedConfirmed!==true&&confirmAcceptance);
    if(!g||g.workflowType!=='renewal_accepted'||g.acceptedConfirmed!==true&&!approvalPending)
      return toast('Primero confirma la aceptación del cliente en la gestión canónica.');
    const source=renewalSource(g);if(!source)return toast('No se encontró la póliza origen.');
    if(!A.canView('polizas',source,'renovaciones'))return toast('Póliza fuera de tu alcance.');
    const insurers=renewalInsurers(source),start=source.vigenciaFin||today(),payments=renewalDefaultPayments(source);
    const client=S().get('clientes',source.clienteId)||{};
    const body=`<div class="cfg-note" style="margin-bottom:12px"><b>Póliza anterior ${esc(source.numero || '')}</b> · ${esc(client.nombre || client.nombreCompleto || '')}</div><div class="cfg-note" style="margin-bottom:12px">Usa esta opción cuando la aseguradora ya envió la <b>renovación en firme</b>. Al confirmar se crea una nueva póliza vinculada a la anterior, con sus recibos/cartera; la póliza origen se conserva.</div>
      ${approvalPending?'<div class="cfg-note" style="margin-bottom:12px"><label style="display:flex;gap:9px;align-items:flex-start"><input type="checkbox" id="rend-approval-confirm"><span>Confirmo que el cliente aprobó esta renovación y cuento con soporte verificable.</span></label><label class="ce-l" style="margin-top:10px">Medio o referencia de la aprobación (opcional)<textarea id="rend-approval-note" class="o-sel" rows="2" placeholder="Correo, WhatsApp, aprobación del cliente…"></textarea></label></div>':''}<div class="cgrid">
      <label class="ce-l">Aseguradora *<select id="rend-asg" class="o-sel"><option value="">Selecciona la aseguradora del documento</option>${insurers.map(a=>`<option value="${esc(a.id)}" ${a.id===source.aseguradoraId?'selected':''}>${esc(a.nombre)}</option>`).join('')}</select></label>
      <label class="ce-l">Número de póliza en el documento de renovación *<input id="rend-num" class="o-sel" value="${esc(source.numero || '')}"></label>
      <label class="ce-l">Vigencia inicio *<input id="rend-start" type="date" class="o-sel" value="${esc(start)}"></label>
      <label class="ce-l">Vigencia fin *<input id="rend-end" type="date" class="o-sel" value="${esc(renewalTermEnd(source.vigenciaInicio, source.vigenciaFin, start))}"></label>
      <label class="ce-l">Producto / subramo<input id="rend-prod" class="o-sel" value="${esc(source.producto||source.subramo||'')}"></label>
      <label class="ce-l">Frecuencia<select id="rend-freq" class="o-sel">${['Contado','Semestral','Cuatrimestral','Trimestral','Bimestral','Mensual'].map(x=>`<option ${x===source.frecuencia?'selected':''}>${x}</option>`).join('')}</select></label>
      <label class="ce-l">Cantidad de pagos<input id="rend-payments" type="number" min="1" class="o-sel" value="${payments}"></label>
      <label class="ce-l">Forma de pago<input id="rend-form" class="o-sel" value="${esc(source.formaPago||'')}"></label>
      <label class="ce-l">Conducto<input id="rend-conduct" class="o-sel" value="${esc(source.conducto||'')}"></label>
      <label class="ce-l">Prima neta *<input id="rend-net" type="number" step="0.01" class="o-sel" value="${+source.primaNeta||0}"></label>
      <label class="ce-l">Gastos emisión<input id="rend-gem" type="number" step="0.01" class="o-sel" value="${+source.gastosEmision||0}"></label>
      <label class="ce-l">Gastos financieros<input id="rend-gfin" type="number" step="0.01" class="o-sel" value="${+source.gastosFinan||0}"></label>
      <label class="ce-l">Otros / asistencias<input id="rend-other" type="number" step="0.01" class="o-sel" value="${+source.otros||0}"></label>
      ${documentedFieldsHtml('rend', source, true)}
      <label class="ce-l">IVA / impuestos %<input id="rend-iva" type="number" step="0.01" class="o-sel" value="${source.ivaPct!=null?+source.ivaPct:((Orbit.primas&&Orbit.primas.cfgPais&&Orbit.primas.cfgPais(source.pais,source.ramo).iva)||0)}"></label>
      <label class="ce-l">Prima total calculada<input id="rend-total" class="o-sel" readonly></label>
      <label class="ce-l">Referencia aseguradora<input id="rend-source" class="o-sel" placeholder="N.º propuesta, correo o referencia"></label>
      <label class="ce-l">Soporte de renovación en firme *
        <select id="rend-doc-existing" class="o-sel"><option value="">— Seleccionar documento existente —</option></select>
      </label>
      <label class="ce-l">O cargar póliza / PDF recibido
        <input id="rend-doc-file" type="file" class="o-sel" accept="application/pdf,image/png,image/jpeg,text/plain">
      </label>
      <label class="ce-l">Referencia documental confirmada
        <input id="rend-doc" class="o-sel" placeholder="Se completa con Drive o con una referencia existente">
      </label>
      <div id="rend-doc-note" class="cfg-note" style="grid-column:1/-1">El soporte debe ser la póliza/renovación en firme o el documento emitido por la aseguradora. Gravicentra exige una referencia Drive confirmada antes de crear la nueva vigencia.</div>
      <div id="rend-tariff-note" class="cfg-note" style="grid-column:1/-1"></div>
    </div>`;
    const b=modal('ops-direct-renewal-v1201','Registrar renovación en el sistema',body,'<button class="btn primary" data-create>Crear nueva póliza de renovación</button>',780);
    const $=x=>b.querySelector(x),btn=b.querySelector('[data-create]');
    const endField = $('#rend-end');
    let suggestedEnd = endField.value;
    $('#rend-start').addEventListener('change', () => {
      const keepDocumentedEnd = endField.value && endField.value !== suggestedEnd;
      suggestedEnd = renewalTermEnd(source.vigenciaInicio, source.vigenciaFin, $('#rend-start').value);
      if (!keepDocumentedEnd) endField.value = suggestedEnd;
    });
    const docs=clientDocumentOptions(client),docSelect=$('#rend-doc-existing'),docFile=$('#rend-doc-file'),docInput=$('#rend-doc'),docNote=$('#rend-doc-note'),tariffNote=$('#rend-tariff-note');
    docs.forEach(doc=>{const opt=document.createElement('option');opt.value=doc.ref;opt.textContent=doc.name;docSelect.appendChild(opt);});
    docSelect.addEventListener('change',()=>{if(docSelect.value)docInput.value=docSelect.value;});
    if(previewProtectedDriveClient(source.clienteId)){
      docFile.disabled=true;
      docNote.innerHTML='<b>Preview protege clientes operativos reales.</b> La carga binaria se valida con fixture sintético B2; en producción este mismo control carga a Drive sin pedir cuentas Google al usuario.';
    }
    let paymentsTouched=false;
    const paintTotal=()=>{
      try {
      const net=+$('#rend-net').value||0,gem=+$('#rend-gem').value||0,gfin=+$('#rend-gfin').value||0,other=+$('#rend-other').value||0,iva=+$('#rend-iva').value||0,n=Math.max(1,+$('#rend-payments').value||1);
      const recargo=net>0?gfin/net*100:0;
      const documented=documentedFieldsPayload($,'rend',n,docInput.value.trim());
      const d=Orbit.primas.desglose(net,source.pais,{fraccionado:n>1,gastosEmision:gem,otros:other,recargoFinPct:recargo,ivaPct:iva,...documented});
      $('#rend-total').value=(source.moneda||'')+' '+Number(d.total||0).toLocaleString('es-GT',{minimumFractionDigits:2,maximumFractionDigits:2});
      }catch(error){$('#rend-total').value='Revisa el cargo y el calendario documentados';}
    };
    const applyValidatedTariff=()=>{
      const net=+$('#rend-net').value||0,n=Math.max(1,+$('#rend-payments').value||1),t=validatedRenewalTariff($('#rend-asg').value,source,n);
      if(!t){
        tariffNote.textContent='No hay una tarifa validada para esta aseguradora/ramo; se conservan los valores de la póliza origen y no se inventan cargos.';
        paintTotal();return;
      }
      if(t.hasGe)$('#rend-gem').value=String(r2(net*t.gePct/100));
      if(n===1)$('#rend-gfin').value='0';
      else if(t.hasRf)$('#rend-gfin').value=String(r2(net*t.recargoPct/100));
      tariffNote.textContent='Tarifa validada: '+t.key+' · emisión '+(t.hasGe?t.gePct+'%':'sin % configurado')+' · fraccionamiento '+(n===1?'0%':t.hasRf?t.recargoPct+'% para '+n+' pagos':'sin % configurado para '+n+' pagos')+'. Puedes ajustar el valor si el documento en firme difiere.';
      paintTotal();
    };
    $('#rend-freq').addEventListener('change',()=>{if(!paymentsTouched)$('#rend-payments').value=paymentsFromFrequency($('#rend-freq').value);applyValidatedTariff();});
    $('#rend-payments').addEventListener('input',()=>{paymentsTouched=true;applyValidatedTariff();});
    $('#rend-asg').addEventListener('change',applyValidatedTariff);
    $('#rend-net').addEventListener('input',applyValidatedTariff);
    ['#rend-gem','#rend-gfin','#rend-other','#rend-iva','#rend-nonvat','#rend-nonvat-concept','#rend-nonvat-ref','#rend-documented-calendar','#rend-doc'].forEach(sel=>$(sel).addEventListener('input',paintTotal));
    applyValidatedTariff();
    btn.onclick=async()=>{
      if(btn.disabled)return;
      if(approvalPending&&!$('#rend-approval-confirm').checked)return toast('Confirma la aprobación del cliente antes de guardar.');
      if(!$('#rend-asg').value||!$('#rend-num').value.trim()||!$('#rend-start').value||!$('#rend-end').value)
        return toast('Completa aseguradora, número y vigencias de la renovación en firme.');
      if(!docInput.value.trim()&&!(docFile.files&&docFile.files[0]))return toast('Selecciona o carga el soporte de renovación en firme.');
      const original=btn.textContent;btn.disabled=true;btn.textContent='Guardando…';
      if(approvalPending){
        try{
          const confirmed=await confirmAcceptance(String($('#rend-approval-note').value||'').trim());
          if(!confirmed||!confirmed.id||confirmed.workflowType!=='renewal_accepted'||confirmed.acceptedConfirmed!==true||
            String(confirmed.sourcePolicyId||confirmed.polizaId)!==String(source.id)||!S().get('gestiones',confirmed.id))
            throw new Error('RENEWAL_MANAGEMENT_READBACK_MISSING');
          g=confirmed;approvalPending=false;$('#rend-approval-confirm').disabled=true;$('#rend-approval-note').disabled=true;
        }catch(error){
          btn.disabled=false;btn.textContent=original;
          return toast('No se confirmó la aprobación o su acceso. La ficha permanece abierta; no se creó una póliza.');
        }
      }
      let confirmedDocumentRef=docInput.value.trim();
      const supportFile=docFile.files&&docFile.files[0];
      if(supportFile&&!confirmedDocumentRef){
        try{
        if(!Orbit.secureResources||typeof Orbit.secureResources.uploadDocument!=='function'){btn.disabled=false;btn.textContent=original;return toast('Drive no está disponible para cargar el soporte.');}
        const uploaded=await Orbit.secureResources.uploadDocument(supportFile,{entidad:'gestion',entidadId:g.id,clienteId:source.clienteId,polizaId:source.id,categoria:'renovacion_en_firme',nombre:supportFile.name});
        if(!uploaded||uploaded.ok!==true||!(uploaded.documentRef||uploaded.fileId)){btn.disabled=false;btn.textContent=original;return toast(uploaded&&uploaded.message||'Drive no confirmó el soporte de renovación.');}
        confirmedDocumentRef=uploaded.documentRef||uploaded.fileId;
        docInput.value=confirmedDocumentRef;
        const adjuntos=[].concat(g.adjuntos||[]);
        if(!adjuntos.some(x=>documentaryRef(x)===confirmedDocumentRef)){
          adjuntos.push({id:confirmedDocumentRef,nombre:uploaded.nombre||supportFile.name,documentRef:confirmedDocumentRef,driveUrl:uploaded.driveUrl||uploaded.externalUrl||'',externalUrl:uploaded.externalUrl||uploaded.driveUrl||'',mimeType:uploaded.mimeType||supportFile.type||'',clienteId:source.clienteId,polizaId:source.id,categoria:'renovacion_en_firme',origen:'Google Drive'});
          await S().updateDurable('gestiones',g.id,{adjuntos,documentoCargaPendiente:false,actualizado:today()});
        }
        }catch(error){
          btn.disabled=false;btn.textContent=original;
          return toast('No fue posible confirmar el soporte en Drive. Verifica la conexión documental y reintenta sin duplicar la póliza.');
        }
      }
      if(!confirmedDocumentRef){btn.disabled=false;btn.textContent=original;return toast('Selecciona o carga el soporte de renovación en firme.');}
      let result;
      try{result=await I.createDirectRenewal(g.id,{
        ...documentedFieldsPayload($,'rend',+$('#rend-payments').value||1,confirmedDocumentRef),
        aseguradoraId:$('#rend-asg').value,numero:$('#rend-num').value.trim(),
        vigenciaInicio:$('#rend-start').value,vigenciaFin:$('#rend-end').value,producto:$('#rend-prod').value.trim(),
        frecuencia:$('#rend-freq').value,cuotas:+$('#rend-payments').value||1,formaPago:$('#rend-form').value.trim(),
        conducto:$('#rend-conduct').value.trim(),primaNeta:+$('#rend-net').value||0,gastosEmision:+$('#rend-gem').value||0,
        gastosFinan:+$('#rend-gfin').value||0,otros:+$('#rend-other').value||0,ivaPct:+$('#rend-iva').value||0,sourceRef:$('#rend-source').value.trim(),documentRef:confirmedDocumentRef
      },{motivo:'Renovación en firme recibida y aprobada'});
      }catch(error){btn.disabled=false;btn.textContent=original;return toast('No fue posible confirmar la renovación. Consulta la póliza antes de reintentar.');}
      if(!result.ok){btn.disabled=false;btn.textContent=original;return toast('No se creó: '+(result.errors||[]).join(', '));}
      b.remove();const base=document.getElementById('ciclo-modal');if(base)base.remove();toast(result.alreadyCreated?'La renovación ya estaba registrada.':'Nueva póliza de renovación creada con sus recibos.');Orbit.modules.cliente360.verPoliza(result.policy.id);
    };
  }

  function enhanceGestion(id) {
    const g = S().get('gestiones', id), back = document.getElementById('ciclo-modal');
    if (!g || !back || back.dataset.gestionId && back.dataset.gestionId !== id || back.querySelector('[data-workflow-v1201]')) return;
    const main = back.querySelector('.ciclo-main'); if (!main) return;
    const panel = document.createElement('div'); panel.className = 'ciclo-sec'; panel.dataset.workflowV1201 = '1';
    if (g.workflowType === 'renewal_proposals') {
      const source=renewalSource(g);
      panel.innerHTML=`<div class="ciclo-sec-t">📋 Propuestas de renovación</div><div class="vp-tags"><span class="badge info">En gestión</span></div><div class="vp-grid" style="margin-top:10px"><div class="vp-row"><span class="vp-l">Póliza origen</span><span class="vp-v">${esc(source&&source.numero||g.polizaId||'—')}</span></div><div class="vp-row"><span class="vp-l">Próxima acción</span><span class="vp-v">Solicitar/cargar propuestas, compararlas y retroalimentar al asesor/cliente</span></div></div>${I.canManage()?'<div style="display:flex;gap:7px;flex-wrap:wrap;margin-top:11px"><button class="btn ghost sm" data-ren-quote>Cotizar directamente</button><button class="btn ghost sm" data-ren-compare>Comparar / enviar propuestas</button><button class="btn ghost sm" data-ren-feedback>Registrar retroalimentación</button><button class="btn primary sm" data-ren-approved>Cliente aprobó · renovar</button></div>':'<div class="muted" style="margin-top:10px">El asesor solicitó propuestas; la gestión operativa y la retroalimentación corresponden a Operaciones.</div>'}`;
      const quote=panel.querySelector('[data-ren-quote]');if(quote)quote.onclick=()=>openRenewalQuoteFromOps(g);
      const compare=panel.querySelector('[data-ren-compare]');if(compare)compare.onclick=()=>{window.__orbitRenewalContext=renewalContextFromManagement(g);back.remove();location.hash='#/comparativo';};
      const feedback=panel.querySelector('[data-ren-feedback]');if(feedback)feedback.onclick=()=>{
        const body='<div class="cfg-note">Registra qué propuestas llegaron, qué se compartió y la respuesta del asesor o cliente. El detalle queda en la gestión.</div><label class="ce-l" style="margin-top:12px">Retroalimentación<textarea id="ren-feedback-note" class="o-sel" style="min-height:90px"></textarea></label>';
        const m=modal('ops-renewal-feedback-v1201','Registrar retroalimentación',body,'<button class="btn primary" data-save-feedback>Guardar retroalimentación</button>',620);
        m.querySelector('[data-save-feedback]').onclick=async()=>{const note=m.querySelector('#ren-feedback-note').value.trim();if(!note)return toast('Escribe la retroalimentación.');const checklist=[].concat(g.checklist||[]).map(x=>Object.assign({},x));const idx=checklist.findIndex(x=>/propuestas \/ cotizaciones reales obtenidas/i.test(String(x.t||'')));if(idx>=0)checklist[idx].done=true;const bits=[].concat(g.bitacora||[],[{ts:new Date().toISOString(),user:(Orbit.session&&Orbit.session.rol?Orbit.session.rol():'Equipo'),campo:'Retroalimentación',de:'',a:'Actualizada',origen:'manual',detalle:note}]);try{await S().updateDurable('gestiones',g.id,{nota:note,checklist,bitacora:bits,proximaAccion:'Preparar/enviar comparativo y registrar decisión del cliente'});m.remove();toast('Retroalimentación guardada en Ops.');Orbit.ciclo.openGestion(g.id);}catch(e){toast('No fue posible guardar la retroalimentación.');}};
      };
      const approved=panel.querySelector('[data-ren-approved]');if(approved)approved.onclick=()=>openProposalApproval(g);
    } else if (g.workflowType === 'renewal_accepted') {
      const source=renewalSource(g),policy=(g.directRenewalPolicyId||g.nuevaPolizaId)&&S().get('polizas',g.directRenewalPolicyId||g.nuevaPolizaId);
      panel.innerHTML=`<div class="ciclo-sec-t">✅ Renovación aceptada</div><div class="vp-tags"><span class="badge ok">Cliente aprobó</span>${g.issuanceRequestId?'<span class="badge info">Emisión solicitada</span>':''}</div><div class="vp-grid" style="margin-top:10px"><div class="vp-row"><span class="vp-l">Póliza origen</span><span class="vp-v">${esc(source&&source.numero||g.polizaId||'—')}</span></div><div class="vp-row"><span class="vp-l">Decisión operativa</span><span class="vp-v">${policy?'Renovación ya registrada':g.issuanceRequestId?'Esperando emisión':'Solicitar emisión o registrar renovación en firme'}</span></div></div>${I.canManage()&&!policy?'<div style="display:flex;gap:7px;flex-wrap:wrap;margin-top:11px"><button class="btn ghost sm" data-ren-issuance>Crear solicitud de emisión en Ops</button><button class="btn primary sm" data-ren-direct>Registrar renovación en sistema</button></div>':''}${policy?'<div style="margin-top:11px"><button class="btn primary sm" data-ren-policy>Ver nueva póliza</button></div>':''}`;
      const issuance=panel.querySelector('[data-ren-issuance]');if(issuance)issuance.onclick=()=>openRenewalIssuance(g);
      const direct=panel.querySelector('[data-ren-direct]');if(direct)direct.onclick=()=>openDirectRenewal(g);
      const policyBtn=panel.querySelector('[data-ren-policy]');if(policyBtn)policyBtn.onclick=()=>{back.remove();Orbit.modules.cliente360.verPoliza(policy.id);};
    } else if (g.workflowType === 'issuance_request') {
      const o = g.acceptedOffer || {}, policy = g.policyCreatedId && S().get('polizas', g.policyCreatedId);
      panel.innerHTML = `<div class="ciclo-sec-t">📝 Solicitud de emisión</div><div class="vp-tags"><span class="badge info">${esc(I.stageLabel(g.emissionStage))}</span>${g.requiereValidacion ? '<span class="badge warn">Requiere validación</span>' : '<span class="badge ok">Oferta referenciada</span>'}</div><div class="vp-grid" style="margin-top:10px"><div class="vp-row"><span class="vp-l">Prima aceptada</span><span class="vp-v">${esc(g.moneda)} ${Number(o.primaTotal || 0).toLocaleString('es-GT')}</span></div><div class="vp-row"><span class="vp-l">Fuente</span><span class="vp-v">${esc(o.sourceRef || o.sourceType || 'Pendiente')}</span></div><div class="vp-row"><span class="vp-l">Póliza origen</span><span class="vp-v">${esc((S().get('polizas', g.sourcePolicyId) || {}).numero || 'Nueva emisión')}</span></div><div class="vp-row"><span class="vp-l">Resultado</span><span class="vp-v">${policy ? esc(policy.numero) : 'Aún no crea póliza'}</span></div></div><div style="display:flex;gap:7px;flex-wrap:wrap;margin-top:11px">${g.emissionStage === 'PROPUESTA_ACEPTADA' ? '<button class="btn ghost sm" data-stage="PENDIENTE_DOCUMENTOS">Pendiente documentos</button>' : ''}${g.requiereInspeccion && ['PROPUESTA_ACEPTADA','PENDIENTE_DOCUMENTOS'].includes(g.emissionStage) ? '<button class="btn ghost sm" data-stage="PENDIENTE_INSPECCION">Pasar a inspección</button>' : ''}${['PROPUESTA_ACEPTADA','PENDIENTE_DOCUMENTOS','PENDIENTE_INSPECCION'].includes(g.emissionStage) ? '<button class="btn ghost sm" data-stage="PENDIENTE_EMISION">Lista para emisión</button>' : ''}${!policy && !['CANCELADA','RECHAZADA'].includes(g.emissionStage) && I.canManage() ? '<button class="btn primary sm" data-issue>Registrar emisión real</button>' : ''}${policy ? '<button class="btn primary sm" data-policy>Ver póliza emitida</button>' : ''}</div>`;
      panel.querySelectorAll('[data-stage]').forEach(x => x.onclick = async () => {
        const originalText = x.textContent; x.disabled = true; x.textContent = 'Guardando…';
        const r = await I.advanceRequest(g.id, x.dataset.stage, {}, { motivo: 'Avance operativo desde Ops' });
        if (!r.ok) { x.disabled = false; x.textContent = originalText; return toast((r.errors || []).join(', ')); }
        Orbit.ciclo.openGestion(g.id);
      });
      const issue = panel.querySelector('[data-issue]'); if (issue) issue.onclick = () => openIssueModal(g);
      const policyBtn = panel.querySelector('[data-policy]'); if (policyBtn) policyBtn.onclick = () => { back.remove(); Orbit.modules.cliente360.verPoliza(g.policyCreatedId); };
    } else if (g.workflowType === 'endorsement_request') {
      const def = E.typeDef(g.endorsementType);
      panel.innerHTML = `<div class="ciclo-sec-t">📜 Endoso / modificación</div><div class="vp-tags"><span class="badge info">${esc(g.endorsementStage)}</span>${g.requiereValidacion ? '<span class="badge warn">Documento pendiente</span>' : ''}</div><div class="vp-grid" style="margin-top:10px"><div class="vp-row"><span class="vp-l">Tipo</span><span class="vp-v">${esc(g.endorsementLabel)}</span></div><div class="vp-row"><span class="vp-l">Referencia</span><span class="vp-v">${esc(g.referenciaAseguradora || 'Pendiente')}</span></div><div class="vp-row"><span class="vp-l">Aplicación automática</span><span class="vp-v">${def && def.apply ? 'Disponible con aprobación' : 'No cambia datos: se registra el documento emitido'}</span></div></div>${E.canManage() && g.endorsementStage !== 'APLICADO' ? '<div style="margin-top:11px"><button class="btn primary sm" data-end-apply>'+(def && def.apply ? 'Aplicar endoso aprobado' : 'Registrar endoso emitido y cerrar')+'</button><p class="muted" style="margin:8px 0 0;font-size:12px">La gestión se cierra con este paso. Si el endoso no procede, usa Eliminar y escribe el motivo.</p></div>' : ''}`;
      const apply = panel.querySelector('[data-end-apply]'); if (apply) apply.onclick = () => openApplyEndorsement(g);
      // The server never resolves or archives an endorsement outside its own flow.
      if (g.endorsementStage !== 'APLICADO') back.querySelectorAll('[data-gact="resolver"],[data-gact="archivar"]').forEach(el => { el.style.display = 'none'; });
    } else return;
    main.insertBefore(panel, main.firstChild);
  }

  function installOpsEnhancement() {
    if (!Orbit.ciclo || Orbit.ciclo.__workflowV1201) return;
    const originalOpen = Orbit.ciclo.openGestion && Orbit.ciclo.openGestion.bind(Orbit.ciclo);
    // La ficha nativa de Ops espera catálogos y asesores de forma asíncrona.
    // Inyectar el panel al siguiente tick puede ocurrir ANTES de crear el modal.
    if (originalOpen) Orbit.ciclo.openGestion = async function (id) {
      const out = await originalOpen(id);
      enhanceGestion(id);
      return out;
    };
    const originalWire = Orbit.ciclo.wireCards && Orbit.ciclo.wireCards.bind(Orbit.ciclo);
    if (originalWire) Orbit.ciclo.wireCards = function (host) {
      const out = originalWire(host);
      // Las tarjetas usan una referencia léxica al openGestion nativo, no el
      // método envuelto. Observar la creación del modal evita esa carrera.
      host.querySelectorAll('[data-ges]').forEach(el => el.addEventListener('click', () => {
        const id = el.dataset.ges;
        const g = S().get('gestiones', id);
        if (!g || !['renewal_proposals','renewal_accepted','issuance_request','endorsement_request'].includes(g.workflowType)) return;
        const expectedTitle = String(g.titulo || g.tipo || '').trim();
        const enhanceIfReady = () => {
          const back = document.getElementById('ciclo-modal');
          if (!back || !back.querySelector('.ciclo-main') ||
              back.querySelector('.ciclo-h h2')?.textContent.trim() !== expectedTitle) return false;
          enhanceGestion(id);
          return !!back.querySelector('[data-workflow-v1201]');
        };
        if (enhanceIfReady()) return;
        const watcher = new MutationObserver(() => { if (enhanceIfReady()) watcher.disconnect(); });
        watcher.observe(document.body, { childList: true, subtree: true });
        // Límite de limpieza solamente: el flujo exitoso no espera el timeout.
        setTimeout(() => watcher.disconnect(), 5000);
      }));
      return out;
    };
    Orbit.ciclo.__workflowV1201 = { originalOpen, originalWire };
  }

  function installClientActions() {
    const mod = Orbit.modules.cliente360; if (!mod || mod.__workflowsV1201) return;
    const originalRenew = mod.renovar && mod.renovar.bind(mod);
    const originalEndorse = mod.endoso && mod.endoso.bind(mod);
    mod.renovar = function (policyId) {
      const p = S().get('polizas', policyId); if (!p || !A.canView('polizas', p, 'renovaciones')) return toast('Póliza fuera de tu alcance.');
      if (Orbit.modules.renovaciones && Orbit.modules.renovaciones.registrarAceptacion) return Orbit.modules.renovaciones.registrarAceptacion(policyId);
      return toast('El flujo de renovación no está disponible.');
    };
    mod.endoso = function (policyId) { return openEndorsementRequest(policyId); };
    mod.registrarEndosoEmitido = function (policyId) { return openEndorsementRequest(policyId, 'issued'); };
    mod.__workflowsV1201 = { originalRenew, originalEndorse };
  }

  // Ops and task entrypoints reopen the SAME typed management. Presentation
  // delegates to the existing owners; no inferred type or second request.
  function currentWorkflowManagement(value) {
    const id = typeof value === 'string' ? value : value && value.id;
    const g = id && S().get('gestiones', id);
    if (!g || !['renewal_proposals','renewal_accepted','issuance_request','endorsement_request'].includes(g.workflowType) ||
        !A.canView || !A.canView('gestiones', g, 'ops')) return null;
    const policyId = g.polizaId || g.sourcePolicyId;
    const policy = policyId && S().get('polizas', policyId);
    if (policyId && (!policy || !A.canView('polizas', policy, 'cliente360'))) return null;
    return g;
  }
  Orbit.managementWorkflow = Object.freeze({
    canOpen: value => !!currentWorkflowManagement(value),
    async open(id) {
      if (!currentWorkflowManagement(id) || !Orbit.ciclo || typeof Orbit.ciclo.openGestion !== 'function')
        return { ok:false, reason:'management_workflow_unavailable' };
      await Orbit.ciclo.openGestion(id);
      if (!currentWorkflowManagement(id)) return { ok:false, reason:'management_scope_changed' };
      const back = document.getElementById('ciclo-modal');
      if (!back || back.dataset.gestionId !== id) return { ok:false, reason:'management_view_changed' };
      enhanceGestion(id);
      return { ok:!!back.querySelector('[data-workflow-v1201]'), managementId:id };
    },
    openEndorsement(id) {
      const g = currentWorkflowManagement(id);
      if (!g || g.workflowType !== 'endorsement_request' || !directEndorsementAllowed(g.endorsementType) ||
          !['SOLICITADO','EN_REVISION','APROBADO_PENDIENTE_APLICACION'].includes(g.endorsementStage) ||
          !g.polizaId) return toast('Esta gestión no permite aplicar un endoso en tu alcance actual.');
      return openApplyEndorsement(g);
    }
  });

  installCotizadorContext();
  installComparativo();
  installOpsEnhancement();
  installClientActions();
  // One presentation entry for the already-approved canonical issuance owner;
  // this does not create a second persistence path or duplicate an Ops gestion.
  Orbit.renewalDirect=Object.freeze({open:openDirectRenewal});
  document.addEventListener('orbit:ciclo', () => { if (window.__orbitOpenGestion) { const id = window.__orbitOpenGestion; window.__orbitOpenGestion = ''; setTimeout(() => Orbit.ciclo.openGestion(id), 60); } });
})();
