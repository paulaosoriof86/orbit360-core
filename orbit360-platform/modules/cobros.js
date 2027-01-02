/* ============================================================
   Orbit 360 · CRM · Cobros y cartera (vista global)  — NÚCLEO
   Aging de cartera, conciliación y gestión de cobros.
   ============================================================ */
window.Orbit = window.Orbit || {};
Orbit.modules = Orbit.modules || {};
Orbit.modules.cobros = (function () {
  const U = Orbit.ui, q = Orbit.q, K = Orbit.kit, S = () => Orbit.store;
  let st = { fq: '', fest: '', fase: '', sort: 'vence', page: 1 };
  let searchTimer = null;
  let baseCache = null;
  const PAGE_SIZE = 60;
  const PAYMENT_CONTEXT_REFRESH_OWNER = 'ROUTER_STORE_REACTIVE_AND_RECEIPT_PROJECTION';
  const STATE_FILTER_OPTIONS = ['Pagado','Pendiente','Vencido','Pago registrado en SIGA','Por conciliar','Reportado por asesor','Reportado por cliente','Conciliado','Requiere validación','Bloqueado','Anulado'];
  function activeRoleNorm(){try{return String(Orbit.session&&Orbit.session.rol&&Orbit.session.rol()||'').trim().normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,'_');}catch(e){return'';}}
  function advisorRole(){return ['asesor','asesora','asesor_sr','asesora_sr','asesor_jr','asesora_jr','comercial'].includes(activeRoleNorm());}
  function directPaymentRole(){return !advisorRole();}
  function isPreviewHost(){try{return /--/.test(String(location&&location.hostname||''));}catch(e){return false;}}
  function previewSyntheticReceiptId(value){return /^b3004(?:qa|human)_/i.test(String(value||'').trim());}
  function previewCanMutateReceipt(receipt){return !isPreviewHost()||previewSyntheticReceiptId(receipt&&receipt.id);}
  function previewGuard(receipt){
    if(previewCanMutateReceipt(receipt))return true;
    U.toast('Vista previa segura: los registros reales son solo lectura. La prueba de escritura se realiza únicamente sobre el caso QA sintético.');
    return false;
  }
  function qaReceiptId(){
    if(!isPreviewHost())return '';
    try{const id=String(Orbit.route&&Orbit.route.params&&Orbit.route.params.qaReceipt||'').trim();return /^b3004human_/i.test(id)?id:'';}catch(e){return'';}
  }
  function receiptIdOf(row){return String(row&&(row.receiptId||row.reciboId||(row.__portfolioReceipt?row.id:''))||'').replace(/^portfolio:/,'').trim();}
  function qaUnscopedStore(){
    let store=S(),hops=0;
    while(store&&Object.prototype.hasOwnProperty.call(store,'_scopedFor')&&hops<16){store=Object.getPrototypeOf(store);hops+=1;}
    return store||S();
  }
  function qaReceiptSurfaceRow(receiptId){
    const exact=String(receiptId||'').trim();
    if(!isPreviewHost()||!/^b3004human_/i.test(exact))return null;
    const raw=qaUnscopedStore();
    if(!raw||typeof raw.get!=='function')return null;
    const receipt=raw.get('recibosEsperados',exact);
    if(!receipt||String(receipt.id||'')!==exact||receipt.__syntheticHumanQa!==true||String(receipt.__syntheticGate||'')!=='B3-004-R12')return null;
    const policy=raw.get('polizas',receipt.polizaId)||{};
    const client=raw.get('clientes',receipt.clienteId||policy.clienteId)||{};
    const cobroId=String(receipt.cobroId||'').trim();
    const cobro=cobroId?raw.get('cobros',cobroId):null;
    const applied=!!(cobro&&receiptHasAppliedPayment(cobro))||receiptHasAppliedPayment(receipt);
    const source=cobro||receipt;
    const reconciled=source.conciliado===true||String(source.applicationState||'').toUpperCase()==='APPLIED_DIRECT';
    const common={
      receiptId:exact,reciboId:exact,clienteId:receipt.clienteId||policy.clienteId||'',polizaId:receipt.polizaId||'',asesorId:receipt.asesorId||policy.asesorId||'',pais:receipt.pais||policy.pais||client.pais||'',
      cuota:receipt.cuota||receipt.secuencia||receipt.serie||'',monto:receipt.primaTotal!=null?receipt.primaTotal:(receipt.montoTotal!=null?receipt.montoTotal:receipt.monto),moneda:receipt.moneda||policy.moneda||'',
      vence:receipt.fechaLimite||receipt.vence||receipt.fechaVencimiento||'',__qaClientName:String(client.nombre||'QA HUMANA B3-004'),__qaPolicyNumber:String(policy.numero||'QA-HUMANA-B3-004-R12')
    };
    if(applied)return Object.assign({},common,source,{id:(cobro&&cobro.id)||('receipt-payment:'+exact),receiptId:exact,reciboId:exact,__paidReceiptEvidence:true,estado:'Pagado',conciliado:reconciled,applicationState:source.applicationState||'PENDING_APPLICATION',fechaPago:source.fechaPago||source.paidDate||receipt.fechaPago||receipt.paidDate||''});
    return Object.assign({},common,{id:'portfolio:'+exact,__portfolioReceipt:true,estado:String(receipt.estado||'Pendiente'),estadoOperativo:String(receipt.estadoOperativo||'pendiente'),requiereValidacion:false});
  }
  function previewReadonlyRow(c){return isPreviewHost()&&!previewSyntheticReceiptId(receiptIdOf(c));}
  function qaActionStore(receiptId){
    const exact=String(receiptId||'').trim();
    if(!isPreviewHost()||qaReceiptId()!==exact||!/^b3004human_/i.test(exact))return S();
    const raw=qaUnscopedStore();
    if(!raw||typeof raw.get!=='function')return S();
    const receipt=raw.get('recibosEsperados',exact);
    if(!receipt||String(receipt.id||'')!==exact||receipt.__syntheticHumanQa!==true||String(receipt.__syntheticGate||'')!=='B3-004-R12')return S();
    return raw;
  }
  function previewReadonlyBadge(c){return '<span class="badge neutral" data-preview-readonly-row="'+U.esc(receiptIdOf(c))+'">Solo lectura</span>';}
  const CORE_HYDRATION_DEPS = ['cobros', 'clientes', 'polizas'];
  const FINANCIAL_HYDRATION_DEPS = ['recibosEsperados', 'carteraPrimas'];
  const HYDRATION_DEPS = CORE_HYDRATION_DEPS.concat(FINANCIAL_HYDRATION_DEPS);

  const FDEFS = () => [
    { id: 'fq', type: 'search', ph: 'Buscar cliente, póliza o placa…' },
    { id: 'fase', type: 'select', ph: 'Asesor', options: K.asesorOptions() }
  ];
  function stateFilterMenu(){
    const current=st.fest||'Todos';
    return `<div data-cobros-state-filter="1" style="padding:0 14px 12px;border-bottom:1px solid var(--line)"><details id="cobros-state-menu" style="position:relative;display:inline-block"><summary class="o-sel" style="list-style:none;cursor:pointer;min-width:220px;display:flex;align-items:center;justify-content:space-between;gap:12px"><span>Estado: <b>${U.esc(current)}</b></span><span aria-hidden="true">▾</span></summary><div style="position:absolute;z-index:25;top:calc(100% + 6px);left:0;min-width:260px;max-height:320px;overflow:auto;background:var(--card);border:1px solid var(--line);border-radius:var(--r-sm);box-shadow:var(--sh-2);padding:6px"><button class="btn ghost sm" data-cobros-state-value="" style="width:100%;justify-content:flex-start;text-align:left">Todos</button>${STATE_FILTER_OPTIONS.map(v=>`<button class="btn ${st.fest===v?'primary':'ghost'} sm" data-cobros-state-value="${U.esc(v)}" style="width:100%;justify-content:flex-start;text-align:left;margin-top:3px">${U.esc(v)}</button>`).join('')}</div></details></div>`;
  }

  function hydrationState() {
    try { const store=S(); if(store&&typeof store._ensureCollections==='function') store._ensureCollections(HYDRATION_DEPS); } catch(e) {}
    let s = {};
    try { s = S()._productStatus ? (S()._productStatus() || {}) : {}; } catch (e) {}
    const confirmed = [].concat(s.serverConfirmedCollections || []);
    const denied = [].concat(s.deniedCollections || []);
    const errors = s.snapshotErrors && typeof s.snapshotErrors === 'object' ? s.snapshotErrors : {};
    const failed = HYDRATION_DEPS.filter(name => denied.includes(name) || !!errors[name]);
    const missing = HYDRATION_DEPS.filter(name => !confirmed.includes(name) && !failed.includes(name));
    const coreFailed = CORE_HYDRATION_DEPS.filter(name => failed.includes(name)), coreMissing = CORE_HYDRATION_DEPS.filter(name => missing.includes(name));
    const financialFailed = FINANCIAL_HYDRATION_DEPS.filter(name => failed.includes(name)), financialMissing = FINANCIAL_HYDRATION_DEPS.filter(name => missing.includes(name));
    return { ready: missing.length === 0 && failed.length === 0, coreReady: coreMissing.length === 0 && coreFailed.length === 0, financialReady: financialMissing.length === 0 && financialFailed.length === 0, missing, failed, coreMissing, coreFailed, financialMissing, financialFailed, confirmed };
  }

  function buildIndex() {
    const clients = new Map((S().all('clientes') || []).filter(x => x && x.id != null).map(x => [String(x.id), x]));
    const policies = new Map((S().all('polizas') || []).filter(x => x && x.id != null).map(x => [String(x.id), x]));
    const vehicleByPolicy = new Map();
    (st.fq ? (S().all('vehiculos') || []) : []).forEach(v => {
      const pid = String(v && v.polizaId || '');
      if (pid && !vehicleByPolicy.has(pid)) vehicleByPolicy.set(pid, v);
    });
    return { clients, policies, vehicleByPolicy };
  }
  // B4-003 scope isolation: a financial aggregate cannot survive a role,
  // identity, tenant, advisor or country change. Missing auth disables reuse.
  function financialCacheScopeKey(){
    try{
      const auth=Orbit.auth||{},product=auth.productUser||{};
      const current=typeof auth.user==='function'?(auth.user()||{}):{};
      const uid=String(product.uid||current.uid||'').trim();
      if(product.uid&&current.uid&&String(product.uid)!==String(current.uid))return '';
      const tenant=Orbit.tenant&&typeof Orbit.tenant.get==='function'?(Orbit.tenant.get()||{}):{};
      const tenantId=String(tenant.tenantId||tenant.id||product.tenantId||current.tenantId||'').trim();
      const advisorId=String(Orbit.session&&typeof Orbit.session.asesorId==='function'?(Orbit.session.asesorId()||''):'').trim();
      const role=activeRoleNorm();
      if(!uid||!tenantId||!role)return '';
      return JSON.stringify([tenantId,uid,role,advisorId,activeCountry()]);
    }catch(_){return '';}
  }
  function baseModel(reuse){
    const country=activeCountry(),scopeKey=financialCacheScopeKey();
    if(reuse&&scopeKey&&baseCache&&baseCache.scopeKey===scopeKey)return baseCache;
    const idx=buildIndex();
    baseCache={scopeKey,country,idx,cart:q.carteraGlobalPorMoneda(),aging:q.agingVencidoPorMoneda()};
    return baseCache;
  }
  function indexClient(idx, id) { return idx.clients.get(String(id || '')) || null; }
  function indexPolicy(idx, id) { return idx.policies.get(String(id || '')) || null; }
  function activeCountry() {
    const p = String(Orbit.pais || '').trim().toUpperCase();
    return p && p !== 'TODOS' ? p : '';
  }
  function rowCountry(c, idx) {
    if (q && typeof q.policyLinkedCountry === 'function') {
      const canonical = q.policyLinkedCountry(c, idx && idx.clients, idx && idx.policies);
      if (canonical) return canonical;
    }
    const p = indexPolicy(idx, c && c.polizaId);
    const cli = indexClient(idx, c && c.clienteId) || (p ? indexClient(idx, p.clienteId) : null);
    return String((p && p.pais) || (c && c.pais) || (cli && cli.pais) || '').trim().toUpperCase();
  }
  function countryMatches(c, idx) {
    const selected = activeCountry(),country = rowCountry(c, idx);
    // 'TODOS' does not authorize cross-country or unknown-parent records.
    return (country === 'GT' || country === 'CO') && (!selected || country === selected);
  }
  function rowSearchText(c, idx) {
    const cli = indexClient(idx, c && c.clienteId), p = indexPolicy(idx, c && c.polizaId);
    const veh = p ? idx.vehicleByPolicy.get(String(p.id)) : null;
    return ((cli ? cli.nombre : '') + ' ' + (p ? p.numero : '') + ' ' + (veh ? veh.placa || '' : '')).toLowerCase();
  }
  function matchTxt(c, idx) {
    if (st.fase && c.asesorId !== st.fase) return false;
    if (!st.fq) return true;
    return rowSearchText(c, idx).includes(st.fq.toLowerCase());
  }

  function paymentOriginKind(row) {
    try { if (Orbit.reconciliationDomain && typeof Orbit.reconciliationDomain.classifyPaymentOrigin === 'function') return Orbit.reconciliationDomain.classifyPaymentOrigin(row); } catch (e) {}
    const s = String([row && row.evidenceType,row && row.sourceType,row && row.paymentOrigin,row && row.paymentOriginKind,row && row.fuenteAutoridad,row && row.origenAutoridad,row && row.fuenteConciliacion,row && row.authority].filter(Boolean).join('|')).toLowerCase();
    if (/advisor[_ -]?reported|asesor[_ -]?reportado|advisor[_ -]?payment/.test(s)) return 'ADVISOR_REPORTED';
    if (/client[_ -]?reported|client[_ -]?portal|cliente[_ -]?portal/.test(s)) return 'CLIENT_PORTAL';
    if (/cobros[_ -]?realizados|direct[_ -]?payment[_ -]?reported[_ -]?crm|(^|[| _-])(siga|crm)([| _-]|$)/.test(s)) return 'CRM_DIRECT';
    return 'UNKNOWN';
  }

  function receiptHasAppliedPayment(r){
    const state=String(r&&r.estado||'').trim().toLowerCase();
    const paymentState=String(r&&r.paymentState||'').trim().toUpperCase();
    const op=String(r&&r.estadoOperativo||'').trim().toLowerCase().replace(/\s+/g,'_');
    const applicationState=String(r&&r.applicationState||'').trim().toUpperCase();
    const denied=['PAID_REPORTED','PAID_INFERRED','REPORTED_PENDING_OPERATIVE_VALIDATION'].includes(paymentState)||
      ['pago_inferido','pago_reportado','pago_reportado_aplicado','pago_reportado_asesor','pago_reportado_asesor_aplicado','reportado','inferido'].includes(op)||
      !!(r&&(r.inferredPaid===true||r.paidInferred===true||r.pagoReportado===true));
    if(denied)return false;
    return state==='pagado'||state==='conciliado'||paymentState==='PAID_DIRECT'||paymentState==='PAID_CONFIRMED'||
      applicationState==='APPLIED_DIRECT'||!!(r&&r.conciliado===true);
  }
  // A14: one authorized, synchronous read snapshot per render/report. Never
  // retain it in baseCache: role, tenant, hydration and payment updates must
  // be observed even when a local filter reuses only the aggregate model.
  function visibleFinancialRows(includeReceipts) {
    const cobros = S().all('cobros') || [];
    const receipts = includeReceipts ? (S().all('recibosEsperados') || []) : [];
    const receiptsById = new Map();
    receipts.forEach(r => {
      // Match the store's exact key and first-record lookup contract. Do not
      // coerce IDs, infer receipt links or read through an unscoped store.
      const id = r && (r.id || r.uid || r.codigo || r.numero || r.key);
      if (id != null && !receiptsById.has(id)) receiptsById.set(id, r);
    });
    const linked = new Set(cobros.map(c => String(c && (c.reciboId || c.receiptId) || '')).filter(Boolean));
    return { cobros, receipts, receiptsById, linked };
  }
  function receiptPaymentEvidence(idx, readRows) {
    const linked = readRows.linked;
    return readRows.receipts
      .filter(r => {
        if(!r||linked.has(String(r.id||''))) return false;
        const op=String(r.estadoOperativo||'').toLowerCase().replace(/\s+/g,'_');
        const origin=paymentOriginKind(r);
        return receiptHasAppliedPayment(r)||origin==='CRM_DIRECT'||origin==='ADVISOR_REPORTED'||origin==='CLIENT_PORTAL'||['pago_reportado','pago_reportado_asesor'].includes(op);
      })
      .filter(r => countryMatches(r, idx))
      .map(r => {
        const originKind = paymentOriginKind(r);
        const applied = receiptHasAppliedPayment(r);
        const reconciled = r.conciliado === true || String(r.applicationState || '').toUpperCase() === 'APPLIED_DIRECT';
        const crmDirect = originKind === 'CRM_DIRECT';
        const advisorPending = !applied && originKind === 'ADVISOR_REPORTED';
        const clientPending = !applied && originKind === 'CLIENT_PORTAL';
        return {
          id: 'receipt-payment:' + r.id, receiptId: r.id, __receiptPaymentEvidence: true,
          __syntheticQa: r.__syntheticQa === true || r.syntheticQa === true,
          __crmDirectEvidence: crmDirect,
          __paidReceiptEvidence: applied,
          __advisorReportedEvidence: advisorPending,
          __clientReportedEvidence: clientPending,
          __unclassifiedPaymentEvidence: !applied && !crmDirect && !advisorPending && !clientPending,
          paymentOriginKind: originKind,
          clienteId: r.clienteId, polizaId: r.polizaId, asesorId: r.asesorId, pais: rowCountry(r, idx) || r.pais,
          cuota: r.cuota || r.secuencia || r.serie,
          monto: r.primaTotal != null ? r.primaTotal : (r.montoTotal != null ? r.montoTotal : r.monto),
          moneda: r.moneda, vence: r.fechaLimite || r.vence || r.fechaVencimiento,
          fechaPago: r.paidDate || r.fechaPago || r.fechaPagoReportada || '',
          estado: applied ? 'Pagado' : (r.estado || (r.estadoOperativo === 'pendiente_vencido' ? 'Vencido' : 'Pendiente')),
          paymentState: r.paymentState || (applied ? 'PAID_DIRECT' : (crmDirect ? 'SOURCE_PENDING_CONFIRMATION' : (advisorPending ? 'REPORTED_PENDING_OPERATIVE_VALIDATION' : (clientPending ? 'PAID_REPORTED' : 'CONFLICT_REVIEW_REQUIRED')))),
          applicationState: r.applicationState || (reconciled ? 'APPLIED_DIRECT' : 'PENDING_APPLICATION'),
          conciliado: reconciled,
          estadoOperativo: String(r.estadoOperativo || ''), reportado: r.fechaPagoReportada || r.reportado || true
        };
      });
  }
  function reportedRows(idx, readRows) {
    return receiptPaymentEvidence(idx, readRows).filter(c => {
      if (!matchTxt(c, idx)) return false;
      // E4/B4-003: a cancelled expected receipt must never masquerade as an
      // active payment projection in the default list. Keep it inspectable
      // under the explicit "Anulado" filter, matching the Cobros owner and
      // Reportes commercial exclusion contract. Never mutate source data.
      if (c.estado === 'Anulado') return st.fest === 'Anulado';
      if (st.fest === 'Anulado') return false;
      if (!st.fest) return true;
      if (st.fest === 'Pago registrado en SIGA') return c.__crmDirectEvidence;
      if (st.fest === 'Pagado') return c.estado === 'Pagado';
      if (st.fest === 'Por conciliar') return c.estado === 'Pagado' && !c.conciliado;
      if (st.fest === 'Conciliado') return c.estado === 'Pagado' && c.conciliado;
      if (st.fest === 'Reportado por asesor') return c.__advisorReportedEvidence;
      if (st.fest === 'Reportado por cliente') return c.__clientReportedEvidence;
      if (st.fest === 'Requiere validación') return c.__unclassifiedPaymentEvidence;
      return false;
    });
  }

  function portfolioPaymentRows(idx, readRows) {
    const linked = readRows.linked;
    const adapter = Orbit.cobrosCarteraProjectionAdapter;
    const qaReceipt = qaReceiptId();
    const source = qaReceipt
      ? (S().all('carteraPrimas') || []).filter(r => r && r.carteraActiva !== false && String(r.reciboId || r.receiptId || '') === qaReceipt)
      : (adapter && typeof adapter.portfolioRows === 'function'
        ? adapter.portfolioRows(st.fq)
        : (S().all('carteraPrimas') || []).filter(r => r && r.carteraActiva !== false && countryMatches(r, idx)));
    return source.map(r => {
      const receiptId = String(r && (r.reciboId || r.receiptId) || '');
      if (!receiptId || linked.has(receiptId)) return null;
      // The operational facade trims lookup arguments; legacy stores need
      // not. Delegate noncanonical references to their existing read owner.
      const receipt = (receiptId !== receiptId.trim()
        ? S().get('recibosEsperados', receiptId)
        : readRows.receiptsById.get(receiptId)) || r;
      // Do not collapse contradictory origin/expected-receipt evidence.
      const originCountry=rowCountry(r,idx),receiptCountry=rowCountry(receipt,idx);
      if (!['GT','CO'].includes(originCountry) || !['GT','CO'].includes(receiptCountry) || originCountry !== receiptCountry) return null;
      const op = String(receipt.estadoOperativo || r.estadoOperativo || '').trim().toLowerCase();
      if (op === 'pago_reportado') return null;
      // B4-003/Q683: a stored operational flag is not a calendar clock. The
      // financial portfolio is authoritative for exigibility; a linked paid
      // receipt still closes the projection even if its portfolio flag lags.
      // The product's current queries owner always exposes this classifier.
      // Keep the pre-existing read-only projection for older embed callers
      // (and its frozen QA harness) that do not expose it yet.
      const classification=typeof q.portfolioClassification==='function'?q.portfolioClassification(r):null;
      if ((classification && !classification.open) || receiptHasAppliedPayment(receipt)) return null;
      const p = indexPolicy(idx, receipt.polizaId || r.polizaId);
      let estado = classification
        ? (classification.unknownDate ? 'Requiere validación' : (classification.overdue ? 'Vencido' : 'Pendiente'))
        : (op === 'pendiente_vencido' ? 'Vencido' : 'Pendiente');
      let requiereValidacion = false;
      if ((classification && classification.unknownDate) || op === 'requiere_validacion_estado' || op === 'no_pendiente_segun_aseguradora') { estado = 'Requiere validación'; requiereValidacion = true; }
      return {
        id: 'portfolio:' + receiptId, receiptId, __portfolioReceipt: true,
        __syntheticQa: r.__syntheticQa === true || r.syntheticQa === true || receipt.__syntheticQa === true || receipt.syntheticQa === true,
        clienteId: receipt.clienteId || r.clienteId || (p && p.clienteId) || '',
        polizaId: receipt.polizaId || r.polizaId || '',
        asesorId: receipt.asesorId || r.asesorId || (p && p.asesorId) || '',
        pais: rowCountry(receipt, idx) || rowCountry(r, idx) || receipt.pais || r.pais,
        cuota: receipt.cuota || receipt.secuencia || receipt.serie || r.cuota || r.secuencia,
        monto: receipt.primaTotal != null ? receipt.primaTotal : (receipt.montoTotal != null ? receipt.montoTotal : (r.primaTotal != null ? r.primaTotal : (r.montoTotal != null ? r.montoTotal : r.monto))),
        moneda: receipt.moneda || r.moneda,
        vence: classification ? (classification.dueDate || '') : (receipt.fechaLimite || receipt.vence || receipt.fechaVencimiento || r.fechaLimite || r.vence || r.fechaVencimiento),
        estado, requiereValidacion, estadoOperativo: op || 'pendiente'
      };
    }).filter(Boolean).filter(c => {
      if (!countryMatches(c, idx) || !matchTxt(c, idx)) return false;
      if (st.fest === 'Reportado por asesor' || st.fest === 'Reportado por cliente' || st.fest === 'Pago registrado en SIGA' || st.fest === 'Por conciliar' || st.fest === 'Conciliado' || st.fest === 'Bloqueado' || st.fest === 'Anulado' || st.fest === 'Pagado') return false;
      if (st.fest === 'Requiere validación') return c.requiereValidacion === true;
      return !st.fest || c.estado === st.fest;
    }).sort((a, b) => String(a.vence || '').localeCompare(String(b.vence || '')));
  }

  // B4-003: commercial Cobros rows must share the same QA provenance
  // exclusion as financial KPIs. Keep QA source records intact for audit.
  function commercialCobrosRow(c, idx) {
    if (!c) return false;
    const policy = indexPolicy(idx, c.polizaId);
    const client = indexClient(idx, c.clienteId);
    const policyClient = policy ? indexClient(idx, policy.clienteId) : null;
    const isQa = row => {
      if (!row) return false;
      if (q && typeof q.isSyntheticQaRecord === 'function') return q.isSyntheticQaRecord(row);
      return row.__syntheticQa === true || row.syntheticQa === true ||
        /^B2 QA firme(?:\s|$)/i.test(String(row.sourceRef || '').trim());
    };
    return ![c, policy, client, policyClient].some(isQa);
  }

  function rows(idx, readRows) {
    return readRows.cobros.filter(c => {
      if (!countryMatches(c, idx)) return false;
      if (c.estado === 'Anulado' && st.fest !== 'Anulado') return false;
      const estV = estadoValidacion(c);
      if (st.fest === 'Reportado por asesor') return paymentOriginKind(c) === 'ADVISOR_REPORTED' && estV === 'Reportado por asesor' && matchTxt(c, idx);
      if (st.fest === 'Reportado por cliente') return paymentOriginKind(c) === 'CLIENT_PORTAL' && estV === 'Reportado por cliente' && matchTxt(c, idx);
      if (st.fest === 'Pago registrado en SIGA') return paymentOriginKind(c) === 'CRM_DIRECT' && matchTxt(c, idx);
      if (st.fest === 'Por conciliar') return c.estado === 'Pagado' && !c.conciliado && matchTxt(c, idx);
      if (st.fest === 'Conciliado') return c.conciliado && matchTxt(c, idx);
      if (st.fest === 'Requiere validación') return (c.requiereValidacion || estV === 'Requiere validación') && matchTxt(c, idx);
      if (st.fest === 'Bloqueado') return c.estado === 'Bloqueado' && matchTxt(c, idx);
      return matchTxt(c, idx) &&
        (!st.fest || c.estado === st.fest);
    }).sort((a, b) => String(a.vence || '').localeCompare(String(b.vence || '')));
  }

  function paymentProvenanceKind(c) {
    const ps=String(c&&c.paymentState||'').trim().toUpperCase();
    const doi=String(c&&c.directOrInferred||'').trim().toUpperCase();
    if(ps==='PAID_INFERRED'||doi==='INFERRED'||(c&&c.inferredPaid===true)) return 'INFERRED';
    if(ps==='PAID_DIRECT'||doi==='DIRECT') return 'DIRECT';
    return '';
  }

  // Estado de validación visible (no confundir reportado con aplicado)
  function estadoValidacion(c) {
    const provenance=paymentProvenanceKind(c);
    if (provenance === 'INFERRED') return 'Pago inferido';
    if (provenance === 'DIRECT' && c.estado === 'Pagado') return c.conciliado ? 'Pago confirmado' : 'Pagado (por conciliar)';
    if (c.estado === 'Pagado') return c.conciliado ? 'Conciliado' : 'Pagado (por conciliar)';
    if (c.validadoReporte && (c.estado === 'Pendiente' || c.estado === 'Vencido')) return 'Validada (por aplicar)';
    if (c.requiereValidacion) return 'Requiere validación';
    if (c.estado === 'Bloqueado') return 'Bloqueado';
    if (c.reportado && (c.estado === 'Pendiente' || c.estado === 'Vencido')) {
      const origin = paymentOriginKind(c);
      if (origin === 'CRM_DIRECT') return receiptHasAppliedPayment(c) ? 'Pago confirmado según fuente SIGA · pendiente de conciliación' : 'Registro de origen SIGA · pago pendiente de confirmación';
      if (origin === 'ADVISOR_REPORTED') return 'Reportado por asesor';
      if (origin === 'CLIENT_PORTAL') return c.enRevision ? 'En revisión' : 'Reportado por cliente';
      return 'Origen de pago por confirmar';
    }
    return U.text(c.estado, 'Sin estado');
  }
  function badgeValidacion(c) {
    const e = estadoValidacion(c);
    const tone = e === 'Pago inferido' ? 'info' : e === 'Conciliado' ? 'ok' : /Pagado|Pago confirmado|Pago registrado/.test(e) ? 'ok' : e === 'Validada (por aplicar)' ? 'ok' : (e === 'Reportado por cliente' || e === 'Reportado por asesor') ? 'info' : e === 'En revisión' ? 'info' : e === 'Requiere validación' ? 'warn' : e === 'Bloqueado' ? 'danger' : e === 'Vencido' ? 'danger' : 'warn';
    return '<span class="badge ' + tone + '">' + U.esc(U.text(e, 'Sin estado')) + '</span>';
  }
  function safeMoney(value, currency, short) {
    const cur = String(currency || '').trim().toUpperCase() || 'SIN_MONEDA';
    if (cur === 'SIN_MONEDA') return 'Sin moneda · ' + Math.round(Number(value) || 0).toLocaleString('es-GT');
    if (cur === 'GTQ' || cur === 'COP' || cur === 'USD') {
      const n = U.finiteNumber(value);
      const compact = short && n != null && Math.abs(n) >= 100000;
      return (compact ? U.moneyShort(value, cur) : U.money(value, cur)) + ' ' + cur;
    }
    const n = U.finiteNumber(value);
    return cur + ' ' + (n == null ? '—' : Math.round(n).toLocaleString('es-GT'));
  }
  // Keep summary KPIs compact; a transactional amount must retain its cents.
  // COP amounts recorded as whole units stay whole, and missing currency is
  // never silently displayed as quetzales.
  function exactRowMoney(value, currency) {
    const n=U.finiteNumber(value),cur=String(currency||'').trim().toUpperCase();
    if(n==null)return 'Sin monto fuente';
    const decimals=cur==='COP'&&Number.isInteger(n)?0:2;
    const formatted=n.toLocaleString('es-GT',{minimumFractionDigits:decimals,maximumFractionDigits:2});
    const sym=cur==='GTQ'?'Q':cur==='COP'?'$':cur==='USD'?'US$':'';
    return sym?sym+' '+formatted:'Sin moneda · '+formatted;
  }
  function currencyMetric(summary, field) {
    const currencies = (summary && summary.currencies || []).slice();
    if (!currencies.length) return '—';
    const nonZero = currencies.filter(cur => Number(summary.byCurrency[cur] && summary.byCurrency[cur][field] || 0) !== 0);
    const visible = nonZero.length ? nonZero : currencies;
    return '<span data-currency-safe-metric="' + U.esc(field) + '" style="display:grid;gap:2px">' +
      visible.map(cur => '<span style="white-space:nowrap">' + U.esc(safeMoney(summary.byCurrency[cur] && summary.byCurrency[cur][field], cur, true)) + '</span>').join('') +
      '</span>';
  }
  function agingCurrencyBlocks(summary, colors) {
    const currencies = (summary && summary.currencies || []).slice();
    if (!currencies.length) return '<div class="muted" style="font-size:12.5px;margin-top:12px">Sin cartera vencida en el filtro actual.</div>';
    return currencies.map(cur => {
      const buckets = summary.byCurrency[cur] || { '1-30': 0, '31-60': 0, '61-90': 0, '90+': 0 };
      const total = Object.values(buckets).reduce((s, v) => s + (U.finiteNumber(v) || 0), 0);
      const denom = total || 1;
      return '<div data-aging-currency="' + U.esc(cur) + '" style="padding-top:12px' + (currencies.length > 1 ? ';border-top:1px solid var(--line-2)' : '') + '">' +
        '<div style="display:flex;justify-content:space-between;gap:12px;align-items:center"><b style="font-size:12.5px">' + U.esc(cur) + '</b><span class="muted" style="font-size:12px">total ' + U.esc(safeMoney(total, cur, false)) + '</span></div>' +
        '<div style="height:13px;border-radius:99px;overflow:hidden;display:flex;margin:10px 0 10px">' +
          Object.entries(buckets).map(([k, v]) => '<div title="' + U.esc(k) + ' días" style="width:' + ((U.finiteNumber(v) || 0) / denom * 100) + '%;background:' + colors[k] + '"></div>').join('') +
        '</div>' +
        '<div style="display:flex;gap:18px;flex-wrap:wrap">' +
          Object.entries(buckets).map(([k, v]) => '<span style="display:flex;align-items:center;gap:7px;font-size:12.5px"><span class="dot-s" style="background:' + colors[k] + '"></span>' + U.esc(k) + ' d · <b>' + U.esc(safeMoney(v, cur, false)) + '</b></span>').join('') +
        '</div></div>';
    }).join('');
  }

  function render(host, reuseBase) {
    const qaReceipt=qaReceiptId();
    if(qaReceipt){st.fq='';st.fest='';st.fase='';st.page=1;}
    const hyd = hydrationState();
    if (!hyd.coreReady) {
      const blocked = hyd.coreFailed.length > 0;
      host.innerHTML = `<div class="page">
        ${K.bannerFor('cobros', `<button class="btn ghost" onclick="Orbit.modules.cobros.lote()" style="background:rgba(255,255,255,.1);color:#fff;border-color:rgba(255,255,255,.2)">📤 Preparar lote</button>`)}
        <div class="card pad" data-cobros-hydration-loading="1" style="display:grid;gap:8px">
          <b style="font-family:var(--f-display);font-size:15px">${blocked ? 'No fue posible completar la carga de Cobros y cartera' : 'Cargando Cobros y cartera…'}</b>
          <div class="muted" style="font-size:12.5px">${blocked ? 'La lectura quedó bloqueada para: ' + hyd.coreFailed.map(U.esc).join(', ') + '. No se muestran ceros parciales.' : 'Preparando clientes, pólizas y cobros. Recibos y cartera se completan después sin bloquear el listado.'}</div>
        </div>
      </div>`;
      return;
    }

    if (st.fq) { try { const store=S(); if(store&&typeof store._ensureCollections==='function') store._ensureCollections(['vehiculos']); } catch(e) {} }
    const model = hyd.financialReady ? baseModel(reuseBase === true) : {country:activeCountry(),idx:buildIndex(),cart:null,aging:null};
    const idx = model.idx;
    const cart = model.cart;
    const aging = model.aging;
    const porConciliar = hyd.financialReady ? Number(cart.porConciliarCount != null ? cart.porConciliarCount : (cart.currencies || []).reduce((sum, cur) => sum + Number(cart.byCurrency[cur] && cart.byCurrency[cur].porConciliar || 0), 0)) : null;
    const confirmedCount = hyd.financialReady ? Number(cart.confirmedCount || 0) : null;
    const reconciledCount = hyd.financialReady ? Number(cart.reconciledCount || 0) : null;
    const unassignedConfirmedCount = hyd.financialReady ? Number(cart.unassignedConfirmedCount || 0) : 0;
    const unassignedConfirmedBreakdown = hyd.financialReady ? Object.entries(cart.unassignedConfirmedByCurrency || {})
      .map(([currency, value]) => U.esc(safeMoney(value, currency, false))).join(' · ') : '';
    const qaSurfaceRow = qaReceipt ? qaReceiptSurfaceRow(qaReceipt) : null;
    const readRows = qaReceipt ? null : visibleFinancialRows(hyd.financialReady);
    const authoritative = qaReceipt ? [] : rows(idx, readRows).filter(row => commercialCobrosRow(row, idx));
    const portfolioOnly = qaReceipt || !hyd.financialReady ? [] : portfolioPaymentRows(idx, readRows).filter(row => commercialCobrosRow(row, idx));
    const reported = qaReceipt || !hyd.financialReady ? [] : reportedRows(idx, readRows).filter(row => commercialCobrosRow(row, idx));
    const crmDirect = reported.filter(x => x.__crmDirectEvidence), paidReceiptFallback = reported.filter(x => x.__paidReceiptEvidence), advisorReported = reported.filter(x => x.__advisorReportedEvidence), clientReported = reported.filter(x => x.__clientReportedEvidence);
    const allRowsUnfiltered = qaReceipt ? (qaSurfaceRow ? [qaSurfaceRow] : []) : authoritative.concat(portfolioOnly, reported).sort((a, b) => String(a.vence || '').localeCompare(String(b.vence || '')));
    const allRows = qaReceipt ? allRowsUnfiltered.filter(row => receiptIdOf(row) === qaReceipt) : allRowsUnfiltered;
    // Country is a parent relationship, not a currency conversion rule.
    // Keep each source amount/currency unchanged and expose actual conflicts.
    const sourceCurrencyConflicts=allRows.filter(row=>{
      const policy=indexPolicy(idx,row.polizaId);
      const source=String(row.sourceMoneda||row.moneda||'').trim().toUpperCase();
      const parent=String(policy&&(policy.moneda||policy.divisa)||'').trim().toUpperCase();
      return row.currencyValidation==='REQUIERE_VALIDACION'||!!(source&&parent&&source!==parent);
    });
    const sourceCurrencyConflictPairs=Array.from(new Set(sourceCurrencyConflicts.map(row=>{
      const policy=indexPolicy(idx,row.polizaId);
      return 'fuente '+String(row.sourceMoneda||row.moneda||'sin moneda')+' / póliza '+String(policy&&(policy.moneda||policy.divisa)||'por confirmar');
    }))).join(' · ');
    // Visibility contract only: the overdue AMOUNT belongs to Cartera Primas.
    // Compare every visible Vencido row (including projected receipts) by
    // currency, so GTQ overdue cannot conceal a COP mismatch under TODOS.
    const overdueVisibleByCurrency={};
    if(!qaReceipt&&hyd.financialReady)allRows.filter(row=>row.estado==='Vencido').forEach(row=>{
      const policy=indexPolicy(idx,row.polizaId);
      const cur=String(row.moneda||(policy&&(policy.moneda||policy.divisa))||'SIN_MONEDA').trim().toUpperCase()||'SIN_MONEDA';
      overdueVisibleByCurrency[cur]=(overdueVisibleByCurrency[cur]||0)+1;
    });
    const overdueUnmatchedCurrencies=hyd.financialReady?Object.entries(overdueVisibleByCurrency)
      .filter(([cur])=>Number(cart&&cart.byCurrency&&cart.byCurrency[cur]&&cart.byCurrency[cur].venc||0)<=0):[];
    const overdueUnmatchedCount=overdueUnmatchedCurrencies.reduce((sum,[,n])=>sum+n,0);
    const overdueUnmatchedWarning=overdueUnmatchedCount>0;
    const overdueUnmatchedDescription=overdueUnmatchedCurrencies.map(([cur,n])=>cur+': '+n).join(' · ');
    const totalPages = Math.max(1, Math.ceil(allRows.length / PAGE_SIZE));
    if (st.page > totalPages) st.page = totalPages;
    if (st.page < 1) st.page = 1;
    const from = (st.page - 1) * PAGE_SIZE, r = allRows.slice(from, from + PAGE_SIZE);
    st.__count = allRows.length + ' registros' +
      (crmDirect.length ? ' · ' + crmDirect.filter(x=>!x.__paidReceiptEvidence).length + ' registros SIGA por confirmar' : '') +
      (paidReceiptFallback.length ? ' · ' + paidReceiptFallback.length + ' pagos aplicados proyectados' : '') +
      (advisorReported.length ? ' · ' + advisorReported.length + ' reportes de asesor' : '') +
      (clientReported.length ? ' · ' + clientReported.length + ' reportes de cliente' : '') +
      (allRows.length ? ' · ' + (from + 1) + '–' + Math.min(from + PAGE_SIZE, allRows.length) + ' de ' + allRows.length : '');
    const agingCols = { '1-30': '#c9821b', '31-60': '#d9602e', '61-90': '#b5253b', '90+': '#7e1220' };
    const truthAttr = hyd.financialReady ? U.esc(encodeURIComponent(JSON.stringify(cart.byCurrency || {}))) : '';

    host.innerHTML = `<div class="page" data-cobros-core-ready="1" data-cobros-financial-readiness="${hyd.financialReady?'ready':(hyd.financialFailed.length?'unavailable':'pending')}" data-cobros-truth="${truthAttr}" data-cobros-confirmed-count="${confirmedCount==null?'':confirmedCount}" data-cobros-pending-reconcile-count="${porConciliar==null?'':porConciliar}" data-cobros-reconciled-count="${reconciledCount==null?'':reconciledCount}" data-cobros-kpi-small-exact="1">
      ${K.bannerFor('cobros', `<button class="btn ghost" onclick="Orbit.modules.cobros.lote()" style="background:rgba(255,255,255,.1);color:#fff;border-color:rgba(255,255,255,.2)">📤 Preparar lote</button>`)}
      ${isPreviewHost()?'<div class="card pad" data-preview-safe-mode="1" style="margin-bottom:12px;border-left:3px solid var(--info)"><b>Vista previa segura</b><div class="muted" style="margin-top:4px">Los registros reales son solo lectura. Las pruebas de escritura solo se habilitan en el caso QA sintético aislado.</div></div>':''}
      ${qaReceipt?'<div class="card pad" data-b3004-human-qa-mode="1" style="margin-bottom:12px;border-left:3px solid var(--ok)"><b>Prueba QA sintética aislada</b><div class="muted" style="margin-top:4px">Esta vista contiene únicamente el recibo de prueba autorizado; no mezcla clientes reales.</div></div>':''}
      ${K.kpis(hyd.financialReady ? [
        { label: 'Cobros confirmados', onclick: "Orbit.modules.cobros.kpi('confirmed')", val: currencyMetric(cart, 'alDia'), color: 'var(--ok)', foot: confirmedCount + ' pagos confirmados · sin conversión entre monedas', footTone: 'up' },
        { label: 'Pendiente', onclick: "Orbit.modules.cobros.kpi('pending')", val: currencyMetric(cart, 'pend'), color: 'var(--warn)', foot: 'obligaciones por vencer · por moneda' },
        { label: 'Vencido', onclick: "Orbit.modules.cobros.kpi('overdue')", val: currencyMetric(cart, 'venc'), color: 'var(--danger)', foot: 'obligaciones vencidas · por moneda', footTone: 'down' },
        { label: 'Por conciliar', onclick: "Orbit.modules.cobros.kpi('reconcile')", val: porConciliar, color: 'var(--info)', foot: porConciliar + ' de ' + confirmedCount + ' pagos confirmados · ' + reconciledCount + ' conciliados en todo el universo' }
      ] : [
        { label: 'Cobros confirmados', val: 'Actualizando datos', color: 'var(--line)', foot: 'confirmando pagos y recibos' },
        { label: 'Pendiente', val: 'Actualizando datos', color: 'var(--line)', foot: 'confirmando cartera' },
        { label: 'Vencido', val: 'Actualizando datos', color: 'var(--line)', foot: 'confirmando cartera' },
        { label: 'Por conciliar', val: 'Actualizando datos', color: 'var(--line)', foot: 'confirmando pagos' }
      ])}
      ${unassignedConfirmedCount ? `<details class="card gi-cobros-notice" data-cobros-confirmed-country-unassigned="${unassignedConfirmedCount}" style="padding:12px 14px;margin-bottom:14px;border-left:3px solid var(--warn)"><summary><b>Pagos confirmados con país por verificar</b><span class="gi-cobros-note-more">Ver detalles</span></summary><div class="muted" style="font-size:12.5px;margin-top:4px">${unassignedConfirmedCount} pago(s) tienen vínculo de póliza/cliente ausente o contradictorio (${unassignedConfirmedBreakdown||'importe por confirmar'}). Se conservan en el origen y se muestran aquí por separado; no se atribuyen a Guatemala, Colombia ni al total validado hasta reconciliar su relación. No se eliminaron ni convirtieron importes.</div></details>` : ''}
      ${sourceCurrencyConflicts.length ? `<details class="card gi-cobros-notice" data-cobros-currency-source-conflict="${sourceCurrencyConflicts.length}" style="padding:12px 14px;margin-bottom:14px;border-left:3px solid var(--warn)"><summary><b>Moneda fuente por validar</b><span class="gi-cobros-note-more">Ver detalles</span></summary><div class="muted" style="margin-top:4px">${sourceCurrencyConflicts.length} fila(s) tienen moneda distinta de la póliza vinculada o una validación pendiente (${U.esc(sourceCurrencyConflictPairs)}). El listado conserva los importes y monedas de origen; no los convierte ni los cambia por el país seleccionado. Verifica la fuente y su relación antes de interpretar esas filas como saldo validado.</div></details>` : ''}
      ${overdueUnmatchedWarning ? `<details class="card gi-cobros-notice" data-cobros-aging-universe-mismatch="${overdueUnmatchedCount}" data-cobros-aging-mismatch-currencies="${U.esc(overdueUnmatchedCurrencies.map(([cur])=>cur).join(','))}" style="padding:12px 14px;margin-bottom:14px;border-left:3px solid var(--warn)"><summary><b>Cobros vencidos: correspondencia de cartera por confirmar</b><span class="gi-cobros-note-more">Ver detalles</span></summary><div class="muted" style="margin-top:4px">${overdueUnmatchedCount} fila(s) marcadas Vencido en Cobros (${U.esc(overdueUnmatchedDescription)}), pero Cartera Primas no registra importe vencido para esas monedas en el alcance seleccionado. El estado operativo y el saldo financiero son fuentes distintas. Verifica las relaciones por recibo y póliza antes de interpretar esto como deuda, duplicidad o pérdida.</div></details>` : ''}
      ${crmDirect.length ? `<details class="card gi-cobros-notice" data-siga-payments-note="1" style="padding:11px 14px;margin-bottom:14px;border-left:3px solid var(--ok)"><summary><b>${crmDirect.length} registros con origen SIGA</b><span class="gi-cobros-note-more">Ver detalles</span></summary><div class="muted" style="font-size:12px;margin-top:3px">El origen SIGA acredita un reporte, no un pago confirmado. En este subconjunto: <b>${crmDirect.filter(x=>!x.__paidReceiptEvidence).length}</b> pendientes de confirmación; <b>${crmDirect.filter(x=>x.__paidReceiptEvidence&&!x.conciliado).length}</b> confirmados pendientes de conciliación; <b>${crmDirect.filter(x=>x.__paidReceiptEvidence&&x.conciliado).length}</b> confirmados y conciliados.</div></details>` : ''}
      ${advisorReported.length ? `<details class="card gi-cobros-notice" data-advisor-payments-note="1" style="padding:11px 14px;margin-bottom:14px;border-left:3px solid var(--info)"><summary><b>${advisorReported.length} pago(s) reportado(s) por asesor</b><span class="gi-cobros-note-more">Ver detalles</span></summary><div class="muted" style="font-size:12px;margin-top:3px">El reporte no aplica el pago. Operativo valida la correspondencia desde Ops y luego aplica el mismo pago sin duplicarlo.</div></details>` : ''}
      ${clientReported.length ? `<details class="card gi-cobros-notice" data-reported-payments-note="1" style="padding:11px 14px;margin-bottom:14px;border-left:3px solid var(--info)"><summary><b>${clientReported.length} pago(s) reportado(s) realmente desde portal</b><span class="gi-cobros-note-more">Ver detalles</span></summary><div class="muted" style="font-size:12px;margin-top:3px">Cuando el recibo coincide de forma única y válida, el pago se aplica automáticamente. Solo los casos ambiguos o contradictorios quedan para revisión.</div></details>` : ''}

      <div class="card pad" style="margin-bottom:16px">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap">
          <b style="font-family:var(--f-display);font-size:15px">Antigüedad de cartera vencida (aging)</b>
          <span class="muted" style="font-size:12px">País: ${U.esc((aging && aging.country || activeCountry()) === 'TODOS' ? 'Todos los países' : (aging && aging.country || activeCountry()))} · importes separados por moneda</span>
        </div>
        ${hyd.financialReady ? agingCurrencyBlocks(aging, agingCols) : '<div class="muted" data-cobros-aging-pending="1" style="font-size:12.5px;margin-top:12px">Actualizando cartera vencida…</div>'}
      </div>

      <div class="card" style="overflow:visible">
        ${qaReceipt?'':K.filterBar(FDEFS(), st)}
        ${qaReceipt?'':stateFilterMenu()}
        <div style="overflow-x:auto"><table class="tbl">
          <thead><tr><th>Cliente</th><th>Póliza</th><th>Cuota</th><th class="num">Monto</th><th>Vence</th><th>Pago</th><th>Estado</th><th title="Conciliado con Finanzas">Concil.</th><th></th></tr></thead>
          <tbody>${r.map(c => {
            const p = indexPolicy(idx, c.polizaId);
            const previewReadonly = previewReadonlyRow(c), readonlyBadge = previewReadonly ? previewReadonlyBadge(c) : '';
            if (c.__portfolioReceipt) { return `<tr class="clickable" data-row-country="${U.esc(rowCountry(c, idx))}" data-row-client-id="${U.esc(c.clienteId)}" data-row-policy-id="${U.esc(c.polizaId)}" data-portfolio-receipt="${U.esc(c.receiptId)}" onclick="Orbit.receiptsPortfolioProjection&&Orbit.receiptsPortfolioProjection.openReceiptDetail&&Orbit.receiptsPortfolioProjection.openReceiptDetail('${U.esc(c.receiptId)}','${U.esc(c.clienteId)}')"><td>${K.clienteCell(c.clienteId)}</td><td>${p ? '<span class="mono" style="font-size:12px">' + U.esc(U.text(p.numero)) + '</span>' : '—'}</td><td>${U.esc(U.text(c.cuota))}</td><td class="num">${exactRowMoney(c.monto,c.moneda)}</td><td style="font-size:12.5px">${U.fmtDate(c.vence)}</td><td><span class="muted">—</span></td><td>${badgeValidacion(c)}</td><td><span class="muted">—</span></td><td style="text-align:right;white-space:nowrap;position:sticky;right:0;background:var(--surface,#fff);z-index:2">${previewReadonly ? readonlyBadge : (c.requiereValidacion ? '<span class="badge warn">Revisar</span>' : (advisorRole() ? `<button class="btn primary sm" title="Reportar pago para validación operativa" onclick="event.stopPropagation();Orbit.modules.cobros.reportarPago('${U.esc(c.receiptId)}')" data-cobros-action="report">Reportar pago</button>` : `<button class="btn primary sm" title="Aplicar pago a este recibo" onclick="event.stopPropagation();Orbit.modules.cobros.aplicarPago('${U.esc(c.receiptId)}')" data-cobros-action="apply">Aplicar pago</button>`))}</td></tr>`; }
            if (c.__crmDirectEvidence) { return `<tr class="clickable" data-row-country="${U.esc(rowCountry(c, idx))}" data-row-client-id="${U.esc(c.clienteId)}" data-row-policy-id="${U.esc(c.polizaId)}" data-siga-direct-payment="${U.esc(c.receiptId)}" onclick="Orbit.receiptsPortfolioProjection&&Orbit.receiptsPortfolioProjection.openReceiptDetail&&Orbit.receiptsPortfolioProjection.openReceiptDetail('${U.esc(c.receiptId)}','${U.esc(c.clienteId)}')"><td>${K.clienteCell(c.clienteId)}</td><td>${p ? '<span class="mono" style="font-size:12px">' + U.esc(U.text(p.numero)) + '</span>' : '—'}</td><td>${U.esc(U.text(c.cuota))}</td><td class="num">${exactRowMoney(c.monto,c.moneda)}</td><td style="font-size:12.5px">${U.fmtDate(c.vence)}</td><td style="font-size:12.5px">${c.fechaPago ? U.fmtDate(c.fechaPago) : '<span class="muted">No informada</span>'}</td><td><span class="badge ${c.__paidReceiptEvidence?'ok':'warn'}">${c.__paidReceiptEvidence?'Pago confirmado':'Origen SIGA · sin confirmar'}</span></td><td>${c.__paidReceiptEvidence ? (c.conciliado ? '<span class="badge ok">Conciliado</span>' : '<span class="badge warn">Pendiente de conciliación</span>') : '<span class="badge warn">No conciliable hasta confirmar</span>'}</td><td style="text-align:right;white-space:nowrap;position:sticky;right:0;background:var(--surface,#fff);z-index:2">${c.conciliado ? '<span class="badge ok">Conciliado</span>' : (!c.__paidReceiptEvidence ? '<span class="badge warn">Confirmación requerida</span>' : (previewReadonly ? readonlyBadge : `<button class="btn primary sm" title="Conciliar este pago confirmado" onclick="event.stopPropagation();Orbit.modules.cobros.conciliarFactura('${U.esc(c.receiptId)}')" data-cobros-action="reconcile">Conciliar</button>`))}</td></tr>`; }
            if (c.__paidReceiptEvidence) { return `<tr class="clickable" data-row-country="${U.esc(rowCountry(c, idx))}" data-row-client-id="${U.esc(c.clienteId)}" data-row-policy-id="${U.esc(c.polizaId)}" data-paid-receipt-evidence="${U.esc(c.receiptId)}" onclick="Orbit.receiptsPortfolioProjection&&Orbit.receiptsPortfolioProjection.openReceiptDetail&&Orbit.receiptsPortfolioProjection.openReceiptDetail('${U.esc(c.receiptId)}','${U.esc(c.clienteId)}')"><td>${K.clienteCell(c.clienteId)}</td><td>${p ? '<span class="mono" style="font-size:12px">' + U.esc(U.text(p.numero)) + '</span>' : '—'}</td><td>${U.esc(U.text(c.cuota))}</td><td class="num">${exactRowMoney(c.monto,c.moneda)}</td><td style="font-size:12.5px">${U.fmtDate(c.vence)}</td><td style="font-size:12.5px">${c.fechaPago ? U.fmtDate(c.fechaPago) : '<span class="muted">No informada</span>'}</td><td data-payment-provenance="${paymentProvenanceKind(c)==='INFERRED'?'inferred':'direct'}">${paymentProvenanceKind(c)==='INFERRED' ? '<span class="badge info">Pago inferido</span>' : '<span class="badge ok">Pago confirmado</span>'}</td><td>${c.conciliado ? '<span class="badge ok">Conciliado</span>' : '<span class="badge warn">Pendiente de conciliación</span>'}</td><td style="text-align:right;white-space:nowrap;position:sticky;right:0;background:var(--surface,#fff);z-index:2">${c.conciliado ? '<span class="badge ok">Conciliado</span>' : (previewReadonly ? readonlyBadge : `<button class="btn primary sm" title="Conciliar este pago" onclick="event.stopPropagation();Orbit.modules.cobros.conciliarFactura('${U.esc(c.receiptId)}')" data-cobros-action="reconcile">Conciliar</button>`)}</td></tr>`; }
            if (c.__advisorReportedEvidence) { return `<tr class="clickable" data-row-country="${U.esc(rowCountry(c, idx))}" data-row-client-id="${U.esc(c.clienteId)}" data-row-policy-id="${U.esc(c.polizaId)}" data-advisor-reported-payment="${U.esc(c.receiptId)}" onclick="Orbit.receiptsPortfolioProjection&&Orbit.receiptsPortfolioProjection.openReceiptDetail&&Orbit.receiptsPortfolioProjection.openReceiptDetail('${U.esc(c.receiptId)}','${U.esc(c.clienteId)}')"><td>${K.clienteCell(c.clienteId)}</td><td>${p ? '<span class="mono" style="font-size:12px">' + U.esc(U.text(p.numero)) + '</span>' : '—'}</td><td>${U.esc(U.text(c.cuota))}</td><td class="num">${exactRowMoney(c.monto,c.moneda)}</td><td style="font-size:12.5px">${U.fmtDate(c.vence)}</td><td style="font-size:12.5px">${c.fechaPago ? U.fmtDate(c.fechaPago) : '<span class="muted">Reportado</span>'}</td><td><span class="badge info">Pago reportado por asesor · pendiente de validación operativa</span></td><td><span class="badge warn">Pendiente</span></td><td style="text-align:right;white-space:nowrap;position:sticky;right:0;background:var(--surface,#fff);z-index:2">${previewReadonly ? readonlyBadge : (advisorRole() ? '<span class="badge info">Enviado a Ops</span>' : `<button class="btn primary sm" title="Validar y aplicar el pago reportado" onclick="event.stopPropagation();Orbit.modules.cobros.aplicarPago('${U.esc(c.receiptId)}')" data-cobros-action="apply-advisor-report">Validar y aplicar</button>`)}</td></tr>`; }
            if (c.__clientReportedEvidence) { return `<tr class="clickable" data-row-country="${U.esc(rowCountry(c, idx))}" data-row-client-id="${U.esc(c.clienteId)}" data-row-policy-id="${U.esc(c.polizaId)}" data-reported-payment-evidence="${U.esc(c.receiptId)}" onclick="Orbit.receiptsPortfolioProjection&&Orbit.receiptsPortfolioProjection.openReceiptDetail&&Orbit.receiptsPortfolioProjection.openReceiptDetail('${U.esc(c.receiptId)}','${U.esc(c.clienteId)}')"><td>${K.clienteCell(c.clienteId)}</td><td>${p ? '<span class="mono" style="font-size:12px">' + U.esc(U.text(p.numero)) + '</span>' : '—'}</td><td>${U.esc(U.text(c.cuota))}</td><td class="num">${exactRowMoney(c.monto,c.moneda)}</td><td style="font-size:12.5px">${U.fmtDate(c.vence)}</td><td style="font-size:12.5px">${c.fechaPago ? U.fmtDate(c.fechaPago) : '<span class="muted">Reportado</span>'}</td><td><span class="badge info">Pago reportado por cliente · pendiente de aplicar</span></td><td><span class="badge warn">Pendiente</span></td><td style="text-align:right;white-space:nowrap;position:sticky;right:0;background:var(--surface,#fff);z-index:2">${previewReadonly ? readonlyBadge : `<button class="btn primary sm" title="Aplicar el pago reportado" onclick="event.stopPropagation();Orbit.modules.cobros.validarReporte('${U.esc(c.receiptId)}')" data-cobros-action="apply">Aplicar pago</button>`}</td></tr>`; }
            if (c.__unclassifiedPaymentEvidence) { return `<tr data-unclassified-payment-evidence="${U.esc(c.receiptId)}"><td>${K.clienteCell(c.clienteId)}</td><td>${p ? U.esc(U.text(p.numero)) : '—'}</td><td>${U.esc(U.text(c.cuota))}</td><td class="num">${exactRowMoney(c.monto,c.moneda)}</td><td>${U.fmtDate(c.vence)}</td><td>${c.fechaPago ? U.fmtDate(c.fechaPago) : '—'}</td><td><span class="badge warn">Origen de pago por confirmar</span></td><td><span class="badge warn">Revisión</span></td><td></td></tr>`; }

            const aplicable = c.estado === 'Pendiente' || c.estado === 'Vencido';
            return `<tr class="clickable" data-row-country="${U.esc(rowCountry(c, idx))}" data-row-client-id="${U.esc(c.clienteId)}" data-row-policy-id="${U.esc(c.polizaId)}" onclick="Orbit.modules.cobros.detalle('${c.id}')">
              <td>${K.clienteCell(c.clienteId)}</td>
              <td>${p ? `<a class="mono" style="font-size:12px;color:var(--red);cursor:pointer" title="Ver póliza" onclick="event.stopPropagation();Orbit.modules.cliente360.verPoliza('${p.id}')">${U.esc(U.text(p.numero))}</a>` : '<span class="mono" style="font-size:12px">—</span>'}</td>
              <td>${U.esc(U.text(c.cuota))}</td>
              <td class="num">${exactRowMoney(c.monto,c.moneda)}</td>
              <td style="font-size:12.5px">${U.fmtDate(c.vence)}</td>
              <td style="font-size:12.5px">${c.fechaPago ? U.fmtDate(c.fechaPago) : '<span class="muted">—</span>'}</td>
              <td>${badgeValidacion(c)}</td>
              <td>${c.estado === 'Pagado' ? (c.conciliado ? '<span style="color:var(--ok)" title="Confirmado y conciliado con póliza">✓</span>' : '<span style="color:var(--warn)" title="Por conciliar">◷</span>') : '<span class="muted">—</span>'}</td>
              <td style="text-align:right;white-space:nowrap;position:sticky;right:0;background:var(--surface,#fff);z-index:2">${previewReadonly ? readonlyBadge : (c.reportado && paymentOriginKind(c) === 'ADVISOR_REPORTED' && (c.estado === 'Pendiente' || c.estado === 'Vencido') ? (advisorRole() ? '<span class="badge info">Enviado a Ops</span>' : `<button class="btn primary sm" title="Validar y aplicar pago reportado por asesor" onclick="event.stopPropagation();Orbit.modules.cobros.aplicarPago('${c.id}')" data-cobros-action="apply-advisor-report">Validar y aplicar</button>`) : (c.reportado && !c.validadoReporte && paymentOriginKind(c) === 'CLIENT_PORTAL' && (c.estado === 'Pendiente' || c.estado === 'Vencido') ? `<button class="btn primary sm" title="Aplicar pago reportado por el cliente" onclick="event.stopPropagation();Orbit.modules.cobros.validarReporte('${c.id}')" data-cobros-action="apply">Aplicar pago</button>` : (aplicable ? (advisorRole() ? `<button class="btn primary sm" title="Reportar pago para validación operativa" onclick="event.stopPropagation();Orbit.modules.cobros.reportarPago('${c.id}')" data-cobros-action="report">Reportar pago</button>` : `<button class="btn primary sm" title="Aplicar pago" onclick="event.stopPropagation();Orbit.modules.cobros.aplicarPago('${c.id}')" data-cobros-action="apply">Aplicar pago</button>`) : ((c.estado === 'Pagado' && !c.conciliado) ? `<button class="btn primary sm" title="Conciliar pago" onclick="event.stopPropagation();Orbit.modules.cobros.conciliarFactura('${c.id}')" data-cobros-action="reconcile">Conciliar</button>` : ''))))}</td>
            </tr>`;
          }).join('') || `<tr><td colspan="9" class="muted" style="text-align:center;padding:30px">Sin cobros.</td></tr>`}</tbody>
        </table></div>
        ${totalPages > 1 ? `<div data-cobros-pagination="1" style="padding:12px 14px;border-top:1px solid var(--line);display:flex;align-items:center;justify-content:flex-end;gap:8px"><span class="muted" style="font-size:12.5px;margin-right:auto">Página ${st.page} de ${totalPages}</span><button class="btn ghost sm" ${st.page <= 1 ? 'disabled' : ''} onclick="Orbit.modules.cobros.pagina(-1)">‹ Anterior</button><button class="btn ghost sm" ${st.page >= totalPages ? 'disabled' : ''} onclick="Orbit.modules.cobros.pagina(1)">Siguiente ›</button></div>` : ''}
      </div></div>`;

    K.wireFilters(FDEFS(), st, (id, live) => {
      st.page = 1;
      if (live) {
        if (searchTimer) clearTimeout(searchTimer);
        searchTimer = setTimeout(() => {
          searchTimer = null;
          render(host, true);
          const i = document.getElementById('fq');
          if (i) { i.focus(); const v = i.value; i.setSelectionRange(v.length, v.length); }
        }, 180);
      } else {
        render(host, true);
      }
    });
    host.querySelectorAll('[data-cobros-state-value]').forEach(btn=>btn.addEventListener('click',e=>{e.preventDefault();e.stopPropagation();st.fest=btn.getAttribute('data-cobros-state-value')||'';st.page=1;render(host,true);}));
  }

  function pagina(delta) {
    const next = Math.max(1, Number(st.page || 1) + Number(delta || 0));
    if (next === st.page) return;
    st.page = next;
    const host = document.getElementById('host');
    if (host) render(host, true);
  }

  function resolveReceipt(cobroOrId) {
    const c = typeof cobroOrId === 'object' && cobroOrId ? cobroOrId : S().get('cobros', cobroOrId);
    if (!c) return null;
    const directId = c.reciboId || c.receiptId || '';
    if (directId) {
      const direct = S().get('recibosEsperados', directId);
      if (direct) return direct;
    }
    const sameText = (a,b) => String(a == null ? '' : a).trim().toLowerCase() === String(b == null ? '' : b).trim().toLowerCase();
    const amount = x => { const n=Number(x); return Number.isFinite(n)?Math.round(n*100)/100:null; };
    const targetAmount = amount(c.monto);
    const due = String(c.vence || c.fechaLimite || c.fechaVencimiento || '');
    const candidates = (S().all('recibosEsperados') || []).filter(r => {
      if (!r || String(r.polizaId || '') !== String(c.polizaId || '')) return false;
      const ri = r.cuota || r.serie || r.numeroReciboFuente || '';
      if (c.cuota && ri && !sameText(ri,c.cuota)) return false;
      const ra = amount(r.monto != null ? r.monto : (r.montoTotal != null ? r.montoTotal : r.primaTotal));
      if (targetAmount != null && ra != null && Math.abs(targetAmount-ra)>0.01) return false;
      const rd = String(r.vence || r.fechaLimite || r.fechaVencimiento || '');
      if (due && rd && due !== rd) return false;
      return true;
    });
    return candidates.length === 1 ? candidates[0] : null;
  }
  function resolveReceiptId(cobroOrId) { const r=resolveReceipt(cobroOrId); return r && r.id || ''; }
  function paymentContext(cobroOrReceiptId) {
    const rawId = typeof cobroOrReceiptId === 'string' ? cobroOrReceiptId : '';
    const store = rawId ? qaActionStore(rawId) : S();
    let receipt = rawId ? store.get('recibosEsperados', rawId) : null;
    let cobro = typeof cobroOrReceiptId === 'object' && cobroOrReceiptId ? cobroOrReceiptId : (rawId ? store.get('cobros', rawId) : null);
    if (!cobro && receipt) cobro = (store.all('cobros') || []).find(x => String(x && (x.reciboId || x.receiptId) || '') === String(receipt.id)) || null;
    if (!receipt) receipt = store===S()?resolveReceipt(cobro || cobroOrReceiptId):null;
    if (!receipt) return null;
    const portfolio = (store.all('carteraPrimas') || []).find(x => String(x && (x.reciboId || x.receiptId) || '') === String(receipt.id)) || {};
    const p = store.get('polizas', receipt.polizaId || portfolio.polizaId || (cobro && cobro.polizaId)) || {};
    if (!cobro) cobro = {
      id: 'receipt:' + receipt.id,
      reciboId: receipt.id,
      receiptId: receipt.id,
      clienteId: receipt.clienteId || portfolio.clienteId || p.clienteId || '',
      polizaId: receipt.polizaId || portfolio.polizaId || '',
      asesorId: receipt.asesorId || portfolio.asesorId || p.asesorId || '',
      cuota: receipt.cuota || receipt.secuencia || receipt.serie || portfolio.cuota || '',
      monto: receipt.primaTotal != null ? receipt.primaTotal : (receipt.montoTotal != null ? receipt.montoTotal : (portfolio.primaTotal != null ? portfolio.primaTotal : (portfolio.montoTotal != null ? portfolio.montoTotal : portfolio.monto))),
      moneda: receipt.moneda || portfolio.moneda || p.moneda || '',
      vence: receipt.fechaLimite || receipt.vence || receipt.fechaVencimiento || portfolio.fechaLimite || portfolio.vence || portfolio.fechaVencimiento || '',
      estado: 'Pendiente',
      fechaPago: receipt.paidDate || receipt.fechaPago || receipt.fechaPagoReportada || '',
      paidDate: receipt.paidDate || receipt.fechaPago || receipt.fechaPagoReportada || '',
      metodo: receipt.paymentMethod || receipt.metodoPago || ''
    };
    return { cobro, receipt, portfolio };
  }
  async function uploadPaymentDocument(file, kind, cobro, receiptId) {
    if (!file) return '';
    const failure = out => {
      const error = new Error('PAYMENT_DOCUMENT_UPLOAD_NOT_CONFIRMED');
      error.paymentDocument = {
        status: String(out && out.status || 'no_disponible'),
        action: String(out && out.action || '')
      };
      return error;
    };
    const provider = Orbit.productDriveDocumentProviderP0;
    if (!provider || typeof provider.upload !== 'function') throw failure({status:'proveedor_no_disponible'});
    let out;
    try {
      out = await provider.upload(file, {
        documentType: kind,
        clienteId: cobro.clienteId || '',
        polizaId: cobro.polizaId || '',
        receiptId: receiptId || '',
        sourceModule: 'cobros'
      });
    } catch (_) { throw failure({status:'no_disponible'}); }
    if (!out || out.ok !== true || !(out.documentRef || out.driveUrl || out.externalUrl)) throw failure(out);
    return out.documentRef || out.driveUrl || out.externalUrl;
  }
  function paymentDocumentFailureFeedback(error) {
    const info = error && error.paymentDocument || {};
    const messages = {
      tenant_setup_required: 'Drive requiere la conexión administrativa. Dirección o administración puede abrir Clientes 360 → Documentos → Configurar Drive.',
      tenant_connection_invalid: 'La conexión administrativa de Drive necesita revisión por Dirección o administración.',
      sin_permiso: 'Drive no autorizó guardar el archivo. Revisa el acceso al expediente y a su carpeta.',
      sin_referencia: 'No se encontró el expediente o la carpeta de destino en Drive.',
      archivo_demasiado_grande: 'El archivo supera el límite de 15 MB. Selecciona un archivo de menor tamaño.',
      lectura_fallida: 'No fue posible leer el archivo. Selecciónalo de nuevo.',
      proveedor_no_disponible: 'El repositorio documental todavía no está disponible en esta sesión.',
      sin_readback: 'Drive no confirmó el archivo. Verifica el expediente antes de volver a subirlo.',
      no_disponible: 'Drive no confirmó el guardado. Verifica la conexión y el expediente antes de reintentar.'
    };
    const status = Object.prototype.hasOwnProperty.call(messages,info.status) ? info.status : 'no_disponible';
    return {status,message:messages[status]};
  }

  function cobroReceiptBreakdown(c, policy, client, authorizedReceipt) {
    const clean=value=>String(value==null?'':value).trim();
    const numeric=(row,keys)=>{
      for(const key of keys){
        const value=row&&row[key];
        if(!['number','string'].includes(typeof value)||clean(value)==='')continue;
        const n=Number(value);if(Number.isFinite(n))return n;
      }
      return null;
    };
    const refs=[...new Set([c.reciboId,c.receiptId].map(clean).filter(Boolean))];
    let receipt=null;
    if(refs.length===1&&clean(c.polizaId)&&clean(c.clienteId)&&policy&&clean(policy.id)===clean(c.polizaId)&&clean(policy.clienteId)===clean(c.clienteId)){
      const linked=authorizedReceipt,currency=clean(c.moneda).toUpperCase();
      const sameCurrency=row=>!clean(row&&row.moneda)||clean(row.moneda).toUpperCase()===currency;
      const paid=numeric(c,['monto']),total=numeric(linked,['primaTotal','montoTotal','monto']);
      // Only supplement from a linked receipt if the available metadata agrees.
      // The existing scoped store remains responsible for authorizing each read.
      const parties=[c,policy,client,linked].filter(Boolean);
      const agree=(rows,keys,normalize=clean)=>new Set(rows.flatMap(row=>
        keys.map(k=>normalize(row[k])).filter(Boolean))).size<=1;
      const compatible=agree(parties,['tenantId']) &&
        agree(parties,['pais','country'],v=>clean(v).toUpperCase()) &&
        agree([c,policy,linked].filter(Boolean),['aseguradoraId','insurerId']);
      if(compatible&&linked&&clean(linked.id)===refs[0]&&clean(linked.polizaId)===clean(c.polizaId)&&
          clean(linked.clienteId||policy.clienteId)===clean(c.clienteId)&&currency&&sameCurrency(linked)&&sameCurrency(policy)&&
          paid!=null&&total!=null&&Math.round(paid*100)===Math.round(total*100))receipt=linked;
    }
    const component=keys=>{const own=numeric(c,keys);return own==null?numeric(receipt,keys):own;};
    return {neta:component(['neta','primaNeta']),gastosEmision:component(['gastosEmision','gastosExpedicion']),
      gastosFinan:component(['gastosFinan','gastosFinanciamiento']),otros:component(['otros']),iva:component(['iva','impuestosIVA'])};
  }

  /* ---- Detalle del recibo (drawer) — abre el detalle del cobro, no la póliza ---- */
  let detailRequest=0;
  async function detalle(cobroId) {
    const seq=++detailRequest, store=S(), hash=location.hash;
    const previous=document.getElementById('cob-det'); if(previous)previous.remove();
    const result=store&&typeof store.confirmedCobroDetail==='function'
      ? await store.confirmedCobroDetail(cobroId) : null;
    if(seq!==detailRequest||location.hash!==hash)return;
    const member=Orbit.auth&&Orbit.auth.productUser;
    if(!result||!member||member.uid!==result.uid||member.tenantId!==result.tenant||
       Orbit.session.rol()!==result.role||String(Orbit.pais||'').trim().toUpperCase()!==result.country){
      U.toast('El detalle requiere una sesión y datos confirmados.');return;
    }
    const {c,client:cli,policy:p,receipt}=result;
    const asg=q.aseguradora(p.aseguradoraId),ase=q.asesor(c.asesorId);
    const cur=c.moneda, breakdown=cobroReceiptBreakdown(c,p,cli,receipt);
    const m2 = n => n==null ? '<span class="muted">No informado</span>' : U.esc(exactRowMoney(n,cur));
    const TT = k => (Orbit.termino ? Orbit.termino(k, cli && cli.pais) : k);
    const aplicable = c.estado === 'Pendiente' || c.estado === 'Vencido';
    let back = document.getElementById('cob-det'); if (back) back.remove();
    back = document.createElement('div'); back.id = 'cob-det'; back.className = 'drawer-back open';
    back.style.display = 'grid'; back.style.placeItems = 'center';
    const vr = (l, v) => `<div class="vp-row"><span class="vp-l">${l}</span><span class="vp-v">${v}</span></div>`;
    back.innerHTML = `<div class="card" style="width:min(560px,95vw);max-height:92vh;overflow:auto;padding:0">
      <div style="padding:18px 20px;background:linear-gradient(120deg,var(--graph),#10141a);display:flex;justify-content:space-between;align-items:flex-start;gap:12px">
        <div><div class="crumb" style="margin-bottom:4px;color:rgba(255,255,255,.8)">${U.esc(U.text(TT('recibo'), 'Recibo'))} · cuota ${U.esc(U.text(c.cuota))}</div>
          <b style="font-family:var(--f-display);font-size:18px;color:#fff">REC-${c.id.slice(-5).toUpperCase()}</b>
          <div class="mono" style="font-size:12.5px;margin-top:3px;color:rgba(255,255,255,.85)">${cli ? U.esc(cli.nombre) : '—'} · ${p ? U.esc(U.text(p.numero)) : '—'}</div></div>
        <button class="imp-x" id="cd-x" style="background:rgba(255,255,255,.16);border-color:rgba(255,255,255,.3);color:#fff">✕</button>
      </div>
      <div style="padding:18px 20px;display:grid;gap:16px">
        <div class="vp-tags">${badgeValidacion(c)}${c.reportado && (c.estado === 'Pendiente' || c.estado === 'Vencido') ? '<span class="badge info">Soporte: ' + U.esc(c.soporteNombre || 'reportado') + '</span>' : ''}</div>
        <div class="vp-grid">
          ${vr('Aseguradora', asg ? U.esc(asg.nombre) : '—')}${vr('Asesor', ase ? U.esc(ase.nombre) : '—')}
          ${vr('Forma de pago', (p && p.formaPago) || c.metodo || '—')}${vr('Conducto', (p && p.conducto) || '—')}
          ${vr('Vence', U.fmtDate(c.vence))}${vr('Fecha límite', U.fmtDate(c.fechaLimite || c.vence))}
           ${vr('Fecha real de pago', (c.paidDate || c.fechaPago || c.fechaPagoReportada) ? U.fmtDate(c.paidDate || c.fechaPago || c.fechaPagoReportada) : '—')}${vr('Fecha operativa inferida', c.inferredEffectiveDate ? U.fmtDate(c.inferredEffectiveDate) : '—')}${vr('Fecha de aplicación', c.applicationDate ? U.fmtDate(c.applicationDate) : '—')}${vr('Fecha de factura', c.invoiceDate ? U.fmtDate(c.invoiceDate) : '—')}${vr('Número de factura', U.esc(c.invoiceNumber || c.numeroFactura || '—'))}${vr('Soporte de pago', c.paymentSupportDocumentRef ? 'Adjunto' : 'No adjunto')}${vr('Factura / soporte de aplicación', c.invoiceDocumentRef ? 'Adjunta' : 'No adjunta')}
        </div>
        <div class="vp-desglose">
          <div class="vp-sec-t">🧾 Desglose del ${TT('recibo').toLowerCase()}</div>
          <table class="vp-dtbl">
            <tr><td>${TT('prima_neta')}</td><td class="num">${m2(breakdown.neta)}</td></tr>
            <tr><td>Gastos de expedición</td><td class="num">${m2(breakdown.gastosEmision)}</td></tr>
            <tr><td>Gastos financieros</td><td class="num">${m2(breakdown.gastosFinan)}</td></tr>
            <tr><td>Otros / asistencias</td><td class="num">${m2(breakdown.otros)}</td></tr>
            <tr><td>IVA</td><td class="num">${m2(breakdown.iva)}</td></tr>
            <tr class="vp-tot"><td>Total del ${TT('recibo').toLowerCase()}</td><td class="num">${m2(c.monto)}</td></tr>
          </table>
        </div>
        ${c.facturaNombre ? `<div class="cfg-note">📄 Factura adjunta: <b>${U.esc(c.facturaNombre)}</b></div>` : ''}
      </div>
      <div style="padding:14px 20px;border-top:1px solid var(--line);display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap">
        <button class="btn ghost" id="cd-delete" style="margin-right:auto;color:var(--danger,var(--red))">Eliminar</button>
        ${cli ? `<button class="btn ghost" onclick="document.getElementById('cob-det').remove();location.hash='#/cliente360?c=${cli.id}'">👤 Ver cliente</button>` : ''}
        ${p ? `<button class="btn ghost" onclick="document.getElementById('cob-det').remove();Orbit.modules.cliente360.verPoliza('${c.polizaId}')">📑 Ver póliza</button>` : ''}
        ${c.reportado && paymentOriginKind(c) === 'ADVISOR_REPORTED' && aplicable ? (advisorRole() ? '<span class="badge info">Enviado a Ops</span>' : `<button class="btn primary" id="cd-apply" data-cobros-action="apply-advisor-report">Validar y aplicar</button>`) : (c.reportado && paymentOriginKind(c) === 'CLIENT_PORTAL' && aplicable ? `<button class="btn primary" id="cd-val">Aplicar pago reportado</button>` : (aplicable ? (advisorRole() ? `<button class="btn primary" id="cd-report" data-cobros-action="report">Reportar pago</button>` : `<button class="btn primary" id="cd-apply" data-cobros-action="apply">Aplicar pago</button>`) : ''))}
        ${(c.estado === 'Pagado' && directPaymentRole()) ? '<button class="btn ghost" id="cd-fix" data-cobros-action="correct">Corregir pago</button>' : ''}
        ${(c.estado === 'Pagado' && !c.conciliado) ? `<button class="btn primary" id="cd-conc">Conciliar / completar datos</button>` : ''}
      </div>
    </div>`;
    document.body.appendChild(back);
    const close = () => back.remove();
    back.addEventListener('click', e => { if (e.target === back) close(); });
    back.querySelector('#cd-x').addEventListener('click', close);
    const del = back.querySelector('#cd-delete');
    if (del) del.addEventListener('click', async () => {
      if (!Orbit.recordDelete) return U.toast('Eliminación canónica no disponible.');
      del.disabled = true;
      try {
        const result = await Orbit.recordDelete.remove('cobros', cobroId, { label: 'Recibo ' + (c.cuota || c.numero || c.serie || cobroId) });
        if (result && result.ok) { back.remove(); render(document.getElementById('host')); return; }
      } catch (error) {
        U.toast('No fue posible confirmar la eliminación del recibo.');
      }
      del.disabled = false;
    });
    const rp = back.querySelector('#cd-report');
    if (rp) rp.addEventListener('click', () => { back.remove(); reportarPago(cobroId); });
    const ap = back.querySelector('#cd-apply');
    if (ap) ap.addEventListener('click', () => { back.remove(); aplicarPago(cobroId); });
    const av = back.querySelector('#cd-val');
    if (av) av.addEventListener('click', () => { back.remove(); validarReporte(cobroId); });
    const fx = back.querySelector('#cd-fix');
    if (fx) fx.addEventListener('click', () => { back.remove(); corregirPago(cobroId); });
    const cc = back.querySelector('#cd-conc');
    if (cc) cc.addEventListener('click', () => { back.remove(); conciliarFactura(cobroId); });
  }

  /* ---- Registrar aplicación del pago por la aseguradora: factura/fecha/número son enriquecimientos opcionales ---- */
  function conciliarFactura(cobroOrReceiptId) {
    if (!directPaymentRole()) return U.toast('El rol Asesor no puede conciliar pagos.');
    const ctx = paymentContext(cobroOrReceiptId); if (!ctx || !ctx.receipt) return U.toast('No fue posible identificar un único recibo esperado para este cobro.');
    const c = ctx.cobro, receipt = ctx.receipt;
    if(!previewGuard(receipt)) return false;
    let pm = document.getElementById('cob-conc'); if (pm) pm.remove();
    pm = document.createElement('div'); pm.id = 'cob-conc'; pm.className = 'drawer-back open';
    pm.style.cssText = 'display:grid;place-items:center;z-index:210;padding:12px;box-sizing:border-box;overflow:auto';
    pm.innerHTML = '<div class="card" style="width:min(480px,100%);max-height:calc(100dvh - 24px);overflow:auto;padding:0;display:flex;flex-direction:column">'
      + '<div style="padding:16px 20px;background:linear-gradient(120deg,var(--graph),#10141a);display:flex;justify-content:space-between;align-items:center">'
      + '<b style="font-family:var(--f-display);font-size:16px;color:#fff">📄 Registrar aplicación del pago</b>'
      + '<button class="imp-x" id="cc-x" style="background:rgba(255,255,255,.14);border-color:rgba(255,255,255,.25);color:#fff">✕</button></div>'
      + '<div style="padding:18px 20px;display:grid;gap:12px">'
      + '<div class="cfg-note">Puedes completar datos faltantes del <b>pago</b> y de su <b>aplicación por la aseguradora</b>. Se enriquecen sobre el mismo pago; no se crea un duplicado. Los soportes son opcionales.</div>'
      + '<label class="ce-l">Fecha real del pago <span class="muted">(opcional)</span><input id="cc-paid" class="o-sel" type="date" value="' + U.esc(c.paidDate || c.fechaPago || c.fechaPagoReportada || '') + '"></label>'
      + '<label class="ce-l">Método de pago <span class="muted">(opcional)</span><input id="cc-method" class="o-sel" value="' + U.esc(c.paymentMethod || c.metodo || '') + '" placeholder="Opcional"></label>'
      + '<div class="ce-l"><span style="font-size:12.5px;font-weight:600;color:var(--ink-2);margin-bottom:7px;display:block">Soporte del pago <span class="muted">(opcional)</span></span><div style="display:flex;gap:8px;align-items:center"><button class="btn ghost sm" id="cc-pay-btn">⬆ Adjuntar soporte</button><span id="cc-pay-name" class="muted" style="font-size:12px">Sin archivo nuevo</span></div></div>'
      + '<label class="ce-l">Fecha de aplicación por la aseguradora<input id="cc-aplicacion" class="o-sel" type="date" value="' + U.esc(c.applicationDate || '') + '"></label>'
       + '<label class="ce-l">Fecha que aparece en la factura <span class="muted">(opcional)</span><input id="cc-invoice-date" class="o-sel" type="date" value="' + U.esc(c.invoiceDate || '') + '"></label>'
      + '<label class="ce-l">Número de factura<input id="cc-numero" class="o-sel" value="' + U.esc(c.invoiceNumber || c.numeroFactura || '') + '" placeholder="Opcional"></label>'
      + '<div class="ce-l"><span style="font-size:12.5px;font-weight:600;color:var(--ink-2);margin-bottom:7px;display:block">Factura / soporte de aplicación <span class="muted">(opcional)</span></span>'
      + '<div style="display:flex;gap:8px;align-items:center"><button class="btn ghost sm" id="cc-btn">⬆ Adjuntar factura</button><span id="cc-name" class="muted" style="font-size:12px">Sin archivo nuevo</span></div></div>'
      + '</div><div data-cobros-modal-footer="reconcile" style="padding:14px 20px;border-top:1px solid var(--line);display:flex;gap:8px;justify-content:flex-end;align-items:center;flex-wrap:wrap;position:sticky;bottom:0;background:var(--card);z-index:2">'
      + '<span id="cc-save-state" class="muted" aria-live="polite" style="font-size:12px;margin-right:auto"></span><button class="btn ghost" id="cc-cancel">Cancelar</button><button class="btn primary" id="cc-ok">Guardar aplicación</button></div></div>';
    document.body.appendChild(pm);
    let invoiceFile = null, paymentFile = null;
    const close = () => pm.remove();
    pm.addEventListener('click', e => { if (e.target === pm) close(); });
    pm.querySelector('#cc-x').onclick = close; pm.querySelector('#cc-cancel').onclick = close;
    pm.querySelector('#cc-pay-btn').onclick = () => {
      const fi=document.createElement('input'); fi.type='file'; fi.accept='.pdf,image/*';
      fi.onchange=()=>{ paymentFile=fi.files&&fi.files[0]||null; pm.querySelector('#cc-pay-name').textContent=paymentFile?paymentFile.name:'Sin archivo nuevo'; };
      fi.click();
    };
    pm.querySelector('#cc-btn').onclick = () => {
      const fi=document.createElement('input'); fi.type='file'; fi.accept='.pdf,image/*';
      fi.onchange=()=>{ invoiceFile=fi.files&&fi.files[0]||null; pm.querySelector('#cc-name').textContent=invoiceFile?invoiceFile.name:'Sin archivo nuevo'; };
      fi.click();
    };
    pm.querySelector('#cc-ok').onclick = async () => {
      const btn=pm.querySelector('#cc-ok'),state=pm.querySelector('#cc-save-state');
      if (!pm.querySelector('#cc-aplicacion').value && !pm.querySelector('#cc-numero').value.trim() && !invoiceFile &&
          !c.applicationDate && !c.invoiceNumber && !c.numeroFactura && !c.invoiceDocumentRef) {
        if(state)state.textContent='Para conciliar, registra la aplicación de la aseguradora, el número de factura o adjunta la factura. La fecha de factura sola no acredita aplicación.';
        return;
      }
      btn.disabled=true;btn.textContent='Guardando…';pm.setAttribute('aria-busy','true');
      if(state)state.textContent='Guardando documentos y confirmando persistencia…';
      try {
        const [paymentSupportDocumentRef,invoiceDocumentRef] = await Promise.all([
          uploadPaymentDocument(paymentFile,'payment_support',c,receipt.id),
          uploadPaymentDocument(invoiceFile,'insurer_invoice',c,receipt.id)
        ]);
        if(state)state.textContent='Confirmando aplicación y documentos…';
        const domain=Orbit.reconciliationDomain;
        if(!domain||typeof domain.reconcilePayment!=='function') throw new Error('PAYMENT_DOMAIN_UNAVAILABLE');
        // This operation enriches an EXISTING payment with the insurer's
        // application evidence. CRM_DIRECT is the original payment origin,
        // never the enrichment source: the server intentionally rejects a
        // second CRM_DIRECT payment as PAYMENT_ALREADY_APPLIED. It preserves
        // the original provenance when sourceType=insurer_invoice.
        const origin='insurer_invoice';
        const saved=await domain.reconcilePayment(receipt.id,{payload:{
          paymentOriginSource:origin,
          paidDate:pm.querySelector('#cc-paid').value||'',
          paymentMethod:pm.querySelector('#cc-method').value.trim(),
          paymentSupportDocumentRef,
          applicationDate:pm.querySelector('#cc-aplicacion').value||'',
           invoiceDate:pm.querySelector('#cc-invoice-date').value||'',
          invoiceNumber:pm.querySelector('#cc-numero').value.trim(),
          invoiceDocumentRef,
          applicationEvidenceType:'MANUAL_RECONCILIATION'
        }});
        if (!saved || !/^APPLIED_/.test(String(saved.applicationState||''))) throw Error('PAYMENT_RECONCILIATION_READBACK_REQUIRED');
        close(); U.toast(saved.documentLifecycleOk===false?'✓ Aplicación conciliada. Un documento quedó en recuperación controlada.':'✓ Aplicación conciliada y datos confirmados');
        baseCache=null;/* B3-004 R14: router/store reactive owner preserves the active payment context. */
      } catch(error) {
        const feedback=paymentFailureFeedback(error);
        console.error('[Gravicentra][Cobros] Aplicación falló',{
          code:String(error&&(error.code||error.message)||'UNKNOWN'),trace:error&&error.gravicentraPayment||{},
          diagnosticCategory:feedback.code,receiptId:receipt.id||''
        });
        btn.disabled=feedback.uncertain;btn.textContent=feedback.uncertain?'Verifica antes de reintentar':'Guardar aplicación';
        pm.removeAttribute('aria-busy');
        const status=feedback.uncertain
          ?'Resultado no confirmado. Comprueba el estado del mismo recibo antes de repetir; esta pantalla conserva los datos.'
          :'El servidor no aceptó la aplicación. Corrige los datos y vuelve a guardar; esta pantalla conserva los datos.';
        const reference=feedback.requestId?' · Ref. '+feedback.requestId:'';
        if(state)state.textContent=status+' Código: '+feedback.code+reference;
        U.toast((isPreviewHost()?'Preview: ':'')+feedback.message+' Código: '+feedback.code+reference+'. '+status);
      }
    };
  }


  function reportarPago(cobroOrReceiptId) {
    if (!advisorRole()) return U.toast('El rol activo no corresponde a Asesor para reportar este pago.');
    const ctx = paymentContext(cobroOrReceiptId);
    if (!ctx || !ctx.receipt) return U.toast('No fue posible identificar un único recibo esperado para reportar el pago.');
    const c=ctx.cobro, receipt=ctx.receipt;
    if(!previewGuard(receipt)) return false;
    let pm=document.getElementById('cob-report-advisor'); if(pm)pm.remove();
    pm=document.createElement('div');pm.id='cob-report-advisor';pm.className='drawer-back open';pm.style.cssText='display:grid;place-items:center;z-index:210';
    pm.innerHTML='<div class="card" style="width:min(500px,95vw);padding:0;max-height:92vh;overflow:auto">'
      +'<div style="padding:16px 20px;background:linear-gradient(120deg,var(--graph),#10141a);display:flex;justify-content:space-between;align-items:center"><div><div style="font-size:11px;font-weight:700;letter-spacing:.1em;color:rgba(255,255,255,.6);text-transform:uppercase">Cobros · asesor</div><b style="font-family:var(--f-display);font-size:16px;color:#fff">Reportar pago</b></div><button class="imp-x" id="ra-x" style="background:rgba(255,255,255,.14);border-color:rgba(255,255,255,.25);color:#fff">✕</button></div>'
      +'<div style="padding:18px 20px;display:grid;gap:12px"><div class="cfg-note">Este reporte <b>no aplica el pago</b>. Se enviará a Ops para que Operativo valide la correspondencia y aplique el mismo pago. El soporte es opcional.</div>'
      +'<label class="ce-l">Fecha real del pago <span class="muted">(opcional)</span><input id="ra-paid" class="o-sel" type="date" value="'+U.esc(c.paidDate||c.fechaPago||c.fechaPagoReportada||'')+'"></label>'
      +'<label class="ce-l">Método de pago <span class="muted">(opcional)</span><select id="ra-method" class="o-sel"><option value="">Sin especificar</option><option>Transferencia bancaria</option><option>Tarjeta de crédito</option><option>Tarjeta de débito</option><option>Cheque</option><option>Efectivo</option><option>Visa cuotas</option><option>Link de pago</option></select></label>'
      +'<div class="ce-l"><span style="font-size:12.5px;font-weight:600;color:var(--ink-2);display:block;margin-bottom:7px">Soporte del pago <span class="muted">(opcional)</span></span><div style="display:flex;gap:8px;align-items:center"><button class="btn ghost sm" id="ra-support-btn">⬆ Adjuntar soporte</button><span id="ra-support-name" class="muted" style="font-size:12px">Sin archivo</span></div></div>'
      +'<label class="ce-l">Observación <span class="muted">(opcional)</span><textarea id="ra-note" class="o-sel" style="min-height:64px" placeholder="Ej. Cliente envió comprobante por WhatsApp"></textarea></label>'
      +'</div><div style="padding:14px 20px;border-top:1px solid var(--line);display:flex;gap:8px;justify-content:flex-end"><button class="btn ghost" id="ra-cancel">Cancelar</button><button class="btn primary" id="ra-ok">Enviar a Ops</button></div></div>';
    document.body.appendChild(pm);
    let supportFile=null; const close=()=>pm.remove();
    pm.addEventListener('click',e=>{if(e.target===pm)close();});pm.querySelector('#ra-x').onclick=close;pm.querySelector('#ra-cancel').onclick=close;
    pm.querySelector('#ra-support-btn').onclick=()=>{const fi=document.createElement('input');fi.type='file';fi.accept='.pdf,image/*';fi.onchange=()=>{supportFile=fi.files&&fi.files[0]||null;pm.querySelector('#ra-support-name').textContent=supportFile?supportFile.name:'Sin archivo';};fi.click();};
    pm.querySelector('#ra-ok').onclick=async()=>{
      const btn=pm.querySelector('#ra-ok');btn.disabled=true;
      try{
        const domain=Orbit.reconciliationDomain;if(!domain||typeof domain.reportAdvisorPayment!=='function')throw new Error('ADVISOR_PAYMENT_REPORT_DOMAIN_UNAVAILABLE');
        const supportRef=await uploadPaymentDocument(supportFile,'payment_support',c,receipt.id);
        const reported=await domain.reportAdvisorPayment(receipt.id,{payload:{
          paidDate:pm.querySelector('#ra-paid').value||'',
          paymentMethod:pm.querySelector('#ra-method').value||'',
          paymentSupportDocumentRef:supportRef,
          amount:c.monto,
          note:pm.querySelector('#ra-note').value.trim()
        }});
        close();U.toast(reported&&reported.documentLifecycleOk===false?'✓ Pago reportado. El soporte quedó en recuperación controlada.':'✓ Pago reportado y enviado a Ops para validación');
        baseCache=null;/* B3-004 R14: router/store reactive owner preserves the active payment context. */
      }catch(error){
        btn.disabled=false;
        const rawCode=String(error&&(error.code||'')||'').toLowerCase();
        const trace=error&&error.gravicentraPayment||{};
        try{console.warn('[Gravicentra][Cobros] Reporte de asesor rechazado',{
          operation:'report_advisor_payment',code:rawCode||'UNKNOWN',requestId:String(trace.requestId||''),
          receiptId:String(receipt.id||'')
        });}catch(_){}
        const message=rawCode.includes('permission-denied')
          ?'No se pudo reportar: revisa que el recibo esté asignado a tu cartera como Asesor.'
          :rawCode.includes('not-found')
          ?'No se encontró el recibo o la póliza en el servidor. No se registró el reporte.'
          :rawCode.includes('failed-precondition')
          ?'El recibo no cumple una condición para reportar (ya aplicado, monto o país sin validar). Ningún pago se aplicó.'
          :'No fue posible confirmar el reporte a Ops. No se aplicó ningún pago. Reintenta solo después de verificar el estado.';
        U.toast(message);
      }
    };
  }

  /* ---- Compatibilidad: un pago reportado por el cliente se aplica automáticamente si el recibo es único ---- */
  async function validarReporte(cobroId) {
    const ctx = paymentContext(cobroId); if (!ctx) return U.toast('El reporte no tiene un recibo único; requiere revisión de relación, no validación manual del pago.');
    const c = ctx.cobro, receipt = ctx.receipt;
    if (!receipt) return U.toast('El reporte no tiene un recibo único; requiere revisión de relación, no validación manual del pago.');
    if(!previewGuard(receipt)) return false;
    const domain=Orbit.reconciliationDomain;
    if(!domain||typeof domain.reportClientPayment!=='function') return U.toast('Aplicación canónica de pagos no disponible.');
    try {
      await domain.reportClientPayment(receipt.id,{payload:{
        paidDate:c.fechaPagoReportada||c.fechaPago||receipt.fechaPagoReportada||receipt.paidDate||'',
        evidenceAsOfDate:c.reportado||receipt.evidenceAsOfDate||receipt.fechaCorteFuente||'',
        paymentMethod:c.metodoPago||c.metodo||receipt.paymentMethod||receipt.metodoPago||'',
        paymentSupportDocumentRef:c.paymentSupportDocumentRef||receipt.paymentSupportDocumentRef||''
      }});
      U.toast('✓ Pago reportado aplicado');baseCache=null;
      /* B3-004 R14: router/store reactive owner preserves the active payment context. */
    } catch(error) {
      U.toast('No fue posible aplicar el pago reportado.');
    }
  }

  function paymentFailureFeedback(error) {
    const localCode = String(error && error.message || '').trim();
    const preflight = {
      'COBROS_RECONCILIATION_BACKEND_NOT_ACTIVE': 'backend-not-active',
      'PAYMENT_DOMAIN_UNAVAILABLE': 'payment-domain-unavailable',
      'PAYMENT_DOCUMENT_PROVIDER_UNAVAILABLE': 'document-provider-unavailable',
      'PAYMENT_DOCUMENT_UPLOAD_FAILED': 'document-upload-failed'
    };
    const rawCode = String(error && error.code || preflight[localCode] || 'unknown').trim().toLowerCase().replace(/^functions\//, '');
    const code = /^[a-z][a-z-]{0,39}$/.test(rawCode) ? rawCode : 'unknown';
    const uncertain = new Set(['data-loss', 'deadline-exceeded', 'unavailable', 'internal', 'unknown', 'cancelled', 'aborted']).has(code);
    const descriptions = {
      'permission-denied': 'Tu rol o país no está autorizado para aplicar este cobro.',
      'unauthenticated': 'La sesión necesita renovarse antes de operar este cobro.',
      'not-found': 'El recibo o su póliza ya no está disponible; actualiza la ficha.',
      'failed-precondition': 'Los datos del recibo requieren revisión antes de registrar el pago.',
      'invalid-argument': 'El servidor rechazó uno de los datos del cobro; revisa la ficha.',
      'already-exists': 'Ya existe un registro relacionado; verifica antes de repetir.',
      'backend-not-active': 'El servicio de cobros no está habilitado en esta sesión.',
      'payment-domain-unavailable': 'La función de registro de pagos no está disponible en esta pantalla.',
      'document-provider-unavailable': 'El servicio de adjuntos no está disponible; no se envió el pago.',
      'document-upload-failed': 'No se pudo adjuntar el documento; no se envió el pago.',
      'data-loss': 'El servidor no pudo confirmar la lectura posterior al registro.',
      'deadline-exceeded': 'El servidor no confirmó el resultado dentro del plazo.',
      'unavailable': 'El servicio de cobros no respondió; hay que verificar el estado.',
      'internal': 'El servicio de cobros no pudo confirmar el resultado.'
    };
    const reason = code === 'failed-precondition' ? localCode.split(':', 1)[0] : '';
    const messagesByReason = {
      PAYMENT_ALREADY_APPLIED: 'Este recibo ya figura como pagado. Consulta el cobro existente en el historial.',
      PAYMENT_ACTIVE_PORTFOLIO_REQUIRED: 'Falta la obligación activa de cartera vinculada al recibo. Revisa la cartera de esta póliza.',
      PAYMENT_RECEIPT_COBRO_STATE_CONFLICT: 'El estado del recibo difiere del cobro vinculado. Revisa ambos en conciliación.',
      PAYMENT_DETERMINISTIC_COBRO_ID_CONFLICT: 'Existe una referencia de cobro con otra vinculación. Revisa la relación con el recibo.'
    };
    const knownReason = Object.prototype.hasOwnProperty.call(messagesByReason, reason) ? reason : '';
    const message = messagesByReason[knownReason] || descriptions[code] || 'El servicio de cobros no confirmó el resultado.';
    const requestId = String(error && error.gravicentraPayment && error.gravicentraPayment.requestId || '')
      .replace(/[^A-Za-z0-9_-]/g, '').slice(0, 45);
    return { code, uncertain, message, requestId, alreadyApplied: knownReason === 'PAYMENT_ALREADY_APPLIED' };
  }

  function documentaryInputError(message) {
    const error=new Error('PAYMENT_DOCUMENTARY_INPUT');error.code='invalid-argument';error.documentaryMessage=message;return error;
  }
  function inferredPaymentCommand(c,form) {
    const effective=documentaryDay(form.effective,'la cuota inferida'),asOf=documentaryDay(form.asOf,'el corte de la evidencia'),ref=String(form.ref||'').trim(),why=String(form.why||'').trim();
    if(asOf>U.today())throw documentaryInputError('La fecha de corte de la evidencia no puede ser futura.');
    if(ref.length<4)throw documentaryInputError('Indica el documento o la referencia que demuestra que la cuota ya estaba pagada.');
    if(why.length<8)throw documentaryInputError('Explica brevemente por qué se infiere pagada.');
    return {payload:{sourceType:'inference',inferred:true,inferredEffectiveDate:effective,evidenceAsOfDate:asOf,evidenceId:ref,evidenceType:'HISTORICAL_INFERENCE',inferenceRuleId:'PERSON_REVIEWED_HISTORICAL_V1',amount:c.monto},reason:'Pago histórico inferido: '+why};
  }
  function documentaryDay(value,label) {
    const day=String(value||'').trim();
    if(!/^\d{4}-\d\d-\d\d$/.test(day)||!Number.isFinite(Date.parse(day+'T00:00:00Z'))||
      new Date(day+'T00:00:00Z').toISOString().slice(0,10)!==day)
      throw documentaryInputError('Completa una fecha válida para '+label+'.');
    return day;
  }
  function documentaryDriveRef(value) {
    const raw=String(value||'').trim(),id='[A-Za-z0-9_-]{10,180}';
    const direct=new RegExp('^(?:drive:)?('+id+')$').exec(raw);
    if(direct)return 'drive:'+direct[1];
    try {
      const u=new URL(raw),match=new RegExp('^/file/d/('+id+')(?:/view)?$').exec(u.pathname);
      if(u.protocol==='https:'&&u.hostname==='drive.google.com'&&!u.username&&!u.password&&!u.port&&!u.hash&&
        Array.from(u.searchParams.keys()).every(k=>k==='usp')&&match)return 'drive:'+match[1];
    }catch(_){}
    throw documentaryInputError('Indica la referencia o el enlace del documento original en Drive.');
  }
  async function documentaryDigest(value) {
    if(!window.crypto||!window.crypto.subtle)throw documentaryInputError('No se pudo preparar la referencia de control. Recarga la página.');
    const bytes=await window.crypto.subtle.digest('SHA-256',new TextEncoder().encode(value));
    return Array.from(new Uint8Array(bytes)).map(x=>x.toString(16).padStart(2,'0')).join('');
  }
  async function documentaryPaymentCommand(receipt,cobro,values,manualPayload) {
    if(values.sourceType==='manual')return null;
    const kinds={commission_statement:'COMMISSION_STATEMENT_INSTALLMENT_N',insurer_statement:'INSURER_CONFIRMED_PAID_STATEMENT'};
    if(!Object.prototype.hasOwnProperty.call(kinds,values.sourceType))throw documentaryInputError('Selecciona un origen de pago válido.');
    if(values.reviewed!==true)throw documentaryInputError('Confirma que el documento acredita el pago de esta cuota.');
    if(/^PAID_/.test(String(receipt.paymentState||''))||/^pagado$/i.test(String(receipt.estado||''))||receipt.conciliadoPago===true)
      throw documentaryInputError('Este recibo ya figura pagado. Consulta el mismo cobro antes de registrar otro pago.');
    const asOf=documentaryDay(values.evidenceAsOfDate,'el corte del documento'),paid=documentaryDay(manualPayload.paidDate,'el pago real');
    if(paid>asOf)throw documentaryInputError('La fecha real de pago no puede ser posterior al corte del documento.');
    const sourceRef=documentaryDriveRef(values.sourceRef),amount=Number(cobro.monto);
    const aliases=['primaTotal','monto','montoTotal'].filter(k=>receipt[k]!==undefined&&receipt[k]!==null&&receipt[k]!=='');
    if(!Number.isFinite(amount)||amount<=0||Math.abs(amount*100-Math.round(amount*100))>1e-6||!aliases.length||
      aliases.some(k=>!Number.isFinite(Number(receipt[k]))||Math.round(Number(receipt[k])*100)!==Math.round(amount*100)))
      throw documentaryInputError('La prima total del recibo necesita revisión. Este formulario no ajusta importes.');
    const tenantId=String(window.OrbitBackend&&OrbitBackend.tenantId||'').trim();
    if(!tenantId||!receipt.id||!receipt.polizaId)throw documentaryInputError('No se confirmó el recibo y su póliza para esta sesión.');
    const reference=(value,label)=>{const v=String(value||'').trim();if(v&&(!/^[A-Za-z0-9][A-Za-z0-9._:-]{1,179}$/.test(v)||/^propapp_/i.test(v)))
      throw documentaryInputError('La referencia de '+label+' no es válida.');return v;};
    const evidenceId=reference(values.evidenceId,'evidencia')||'docsrc_'+(await documentaryDigest(
      JSON.stringify([tenantId,receipt.id,values.sourceType,sourceRef,paid,Math.round(amount*100)]))).slice(0,40);
    const payload={receiptId:receipt.id,sourceType:values.sourceType,amount,paidDate:paid,actualPaidDateEvidence:true,
      evidenceId,sourceRef,evidenceType:kinds[values.sourceType],evidenceAsOfDate:asOf,paymentSupportDocumentRef:sourceRef};
    for(const field of ['paymentMethod','applicationDate','invoiceDate','invoiceNumber','invoiceDocumentRef'])
      if(String(manualPayload[field]||'').trim())payload[field]=String(manualPayload[field]).trim();
    const requestId=reference(values.requestId,'la operación')||'docpay_'+(await documentaryDigest(JSON.stringify([
      tenantId,receipt.id,payload.sourceType,payload.amount,payload.paidDate,payload.evidenceId,payload.sourceRef,
      payload.evidenceType,payload.evidenceAsOfDate,payload.invoiceNumber||'',payload.paymentMethod||'',
      payload.applicationDate||'',payload.invoiceDate||'',payload.invoiceDocumentRef||'']))).slice(0,40);
    return {requestId,payload,reason:'Pago documental de la cuota revisado contra el original; sin aviso automático al cliente.'};
  }
  function verifyDocumentaryPaymentResult(result,command,receipt) {
    if(!result||result.ok!==true||result.serverOwned!==true||result.portfolioUpdated!==true||
      result.receiptId!==receipt.id||result.policyId!==receipt.polizaId||!result.cobroId||
      result.paymentState!=='PAID_DIRECT'||result.applicationState!=='APPLIED_DIRECT'||result.paidDate!==command.payload.paidDate||
      (result.requestId&&result.requestId!==command.requestId)||
      String(result.invoiceNumber||'')!==String(command.payload.invoiceNumber||'')||
      String(result.applicationDate||'')!==String(command.payload.applicationDate||'')||
      String(result.invoiceDate||'')!==String(command.payload.invoiceDate||'')) {
      const error=new Error('PAYMENT_DOCUMENTARY_READBACK_REQUIRED');error.code='data-loss';
      error.gravicentraPayment={operation:'apply_payment',requestId:command.requestId};throw error;
    }
  }

  /* ---- Registrar pago por el owner canónico: pago y aplicación son hechos distintos ---- */
  function aplicarPago(cobroId) {
    if (!directPaymentRole()) return U.toast('El rol Asesor reporta el pago a Ops; no puede aplicarlo directamente.');
    const ctx = paymentContext(cobroId);
    if(!ctx) return U.toast('No fue posible identificar un único recibo esperado para registrar el pago.');
    const c=ctx.cobro, receipt=ctx.receipt;
    if(!receipt) return U.toast('No fue posible identificar un único recibo esperado para registrar el pago.');
    if(!previewGuard(receipt)) return false;
    const p=S().get('polizas',c.polizaId)||{};
    const cli=S().get('clientes',c.clienteId)||{};
    let pm=document.getElementById('cob-pay');
    if(pm&&pm.getAttribute('aria-busy')==='true')return U.toast('Espera la confirmación del registro que está en curso. Los adjuntos siguen en ese formulario.');
    if(pm)pm.remove();
    pm=document.createElement('div');pm.id='cob-pay';pm.className='drawer-back open';pm.style.cssText='display:grid;place-items:center;z-index:210;padding:12px;box-sizing:border-box;overflow:auto';
    pm.innerHTML='<div class="card" style="width:min(520px,100%);padding:0;max-height:calc(100dvh - 24px);overflow:auto;display:flex;flex-direction:column">'
      +'<div style="padding:16px 20px;background:linear-gradient(120deg,var(--graph),#10141a);display:flex;justify-content:space-between;align-items:center"><div><div style="font-size:11px;font-weight:700;letter-spacing:.1em;color:rgba(255,255,255,.6);text-transform:uppercase">Cobros · registrar pago</div><b style="font-family:var(--f-display);font-size:16px;color:#fff">💳 '+U.money(c.monto,c.moneda)+'</b></div><button class="imp-x" id="pm-x" style="background:rgba(255,255,255,.14);border-color:rgba(255,255,255,.25);color:#fff">✕</button></div>'
      +'<div style="padding:18px 20px;display:grid;gap:12px">'
      +'<div class="cfg-note"><b>Pago</b> y <b>aplicación de la aseguradora</b> son fechas distintas. Adjuntar archivos es opcional. Si seleccionas uno, se conservará en este formulario hasta confirmar su guardado. Si no conoces un dato, puede completarse después sin duplicar el cobro.</div>'
      +'<label class="ce-l">Origen del pago<select id="pm-source" class="o-sel"><option value="manual">Registro manual</option><option value="commission_statement">Planilla de comisiones de la aseguradora</option><option value="insurer_statement">Estado de cuenta con pago confirmado</option><option value="inference">Pago histórico inferido (no suma al recaudo del mes)</option></select></label>'
      +'<section id="pm-inferred" hidden style="display:none;gap:10px"><p class="cfg-note">Úsalo cuando una cuota posterior o un estado de la aseguradora demuestra que esta cuota ya estaba pagada, pero no tienes la fecha real. Descarga la cartera y no cuenta como dinero cobrado este mes ni avisa al cliente. Si después aparece el soporte, usa «Corregir pago» y regístralo con su fecha real.</p>'
      +'<label class="ce-l">Cuota o fecha a la que corresponde<input id="pm-inferred-date" class="o-sel" type="date" value="'+U.esc(receipt.vence||receipt.fechaLimite||'')+'"></label>'
      +'<label class="ce-l">Fecha de corte de la evidencia<input id="pm-inferred-asof" class="o-sel" type="date"></label>'
      +'<label class="ce-l">Documento o referencia que lo demuestra<input id="pm-inferred-ref" class="o-sel" maxlength="180" placeholder="Estado de cuenta, factura de la cuota siguiente…"></label>'
      +'<label class="ce-l">Por qué se infiere pagada<input id="pm-inferred-why" class="o-sel" maxlength="300" placeholder="La cuota 5 está pagada y el estado no muestra saldo anterior"></label></section>'
      +'<section id="pm-documentary" hidden style="display:none;gap:10px"><p class="cfg-note">La fuente debe acreditar el pago de esta cuota por la prima total mostrada; el importe de la comisión no sustituye la prima. Este registro no envía avisos al cliente.</p>'
      +'<label class="ce-l">Documento original en Drive<input id="pm-source-ref" class="o-sel" placeholder="Enlace o referencia del documento"></label>'
      +'<label class="ce-l">Fecha de corte del documento<input id="pm-source-asof" class="o-sel" type="date"></label>'
      +'<details><summary>Referencias de control existentes (opcional)</summary><p class="muted">Si este pago ya tiene una referencia documentada de revisión, conserva la misma. Si se deja en blanco, se prepara automáticamente.</p>'
      +'<label class="ce-l">Referencia de la evidencia<input id="pm-evidence-id" class="o-sel" maxlength="180"></label>'
      +'<label class="ce-l">Referencia de esta operación<input id="pm-request-id" class="o-sel" maxlength="180"></label></details>'
      +'<label style="display:flex;gap:8px;align-items:flex-start"><input id="pm-source-reviewed" type="checkbox">Revisé el original y confirma el pago de esta cuota, su importe y fecha real.</label></section>'
      +'<label class="ce-l" id="pm-paid-row">Fecha real del pago <span id="pm-paid-hint" class="muted">(opcional)</span><input id="pm-paid" class="o-sel" type="date" value="'+U.esc(c.paidDate||c.fechaPago||'')+'"></label>'
      +'<label class="ce-l">Método de pago <span class="muted">(opcional)</span><select id="pm-metodo" class="o-sel"><option value="">Sin especificar</option><option>Transferencia bancaria</option><option>Tarjeta de crédito</option><option>Tarjeta de débito</option><option>Cheque</option><option>Efectivo</option><option>Visa cuotas</option><option>Link de pago</option></select></label>'
      +'<div class="ce-l"><span style="font-size:12.5px;font-weight:600;color:var(--ink-2);display:block;margin-bottom:7px">Soporte del pago del cliente <span class="muted">(opcional)</span></span><div style="display:flex;gap:8px;align-items:center"><button class="btn ghost sm" id="pm-support-btn">⬆ Adjuntar soporte</button><span id="pm-support-name" class="muted" style="font-size:12px">Sin archivo</span></div></div>'
      +'<hr style="border:0;border-top:1px solid var(--line)">'
      +'<label class="ce-l">Fecha de aplicación por la aseguradora <span class="muted">(opcional)</span><input id="pm-app" class="o-sel" type="date" value="'+U.esc(c.applicationDate||'')+'"></label>'
       +'<label class="ce-l">Fecha que aparece en la factura <span class="muted">(opcional)</span><input id="pm-invoice-date" class="o-sel" type="date" value="'+U.esc(c.invoiceDate||'')+'"></label>'
      +'<label class="ce-l">Número de factura <span class="muted">(opcional)</span><input id="pm-invoice-number" class="o-sel" value="'+U.esc(c.invoiceNumber||c.numeroFactura||'')+'"></label>'
      +'<div class="ce-l"><span style="font-size:12.5px;font-weight:600;color:var(--ink-2);display:block;margin-bottom:7px">Factura / soporte de aplicación <span class="muted">(opcional)</span></span><div style="display:flex;gap:8px;align-items:center"><button class="btn ghost sm" id="pm-invoice-btn">⬆ Adjuntar factura</button><span id="pm-invoice-name" class="muted" style="font-size:12px">Sin archivo</span></div></div>'
      +'<label class="ce-l" style="display:flex;align-items:center;gap:8px;flex-direction:row;cursor:pointer"><input id="pm-avisar" type="checkbox" checked style="width:auto"> Avisar al cliente después de registrar</label>'
      +'</div><div data-cobros-modal-footer="apply" style="padding:14px 20px;border-top:1px solid var(--line);display:flex;gap:8px;justify-content:flex-end;align-items:center;flex-wrap:wrap;position:sticky;bottom:0;background:var(--card);z-index:2"><span id="pm-save-state" class="muted" aria-live="polite" style="font-size:12px;margin-right:auto"></span><button class="btn ghost" id="pm-cancel">Cancelar</button><button class="btn primary" id="pm-ok">Registrar pago</button></div></div>';
    document.body.appendChild(pm);
    let supportFile=null,invoiceFile=null;
    const uploadedFiles={payment_support:new Map(),insurer_invoice:new Map()};
    const selectedUpload=async(file,kind)=>{
      if(!file)return '';
      const known=uploadedFiles[kind];
      if(known.has(file))return known.get(file);
      const ref=await uploadPaymentDocument(file,kind,c,receipt.id);
      known.set(file,ref);return ref;
    };
    const uploadedRefs=()=>Object.values(uploadedFiles).flatMap(rows=>Array.from(rows.values()));
    const releaseQuarantinedUploads=error=>{
      const lifecycle=error&&error.gravicentraPayment&&error.gravicentraPayment.documentLifecycle;
      if(!lifecycle||lifecycle.action!=='quarantine')return false;
      const refs=Array.isArray(lifecycle.refs)?lifecycle.refs:[],results=Array.isArray(lifecycle.results)?lifecycle.results:[];
      for(let i=0;i<refs.length;i++)if(results[i]&&results[i].ok===true)
        for(const rows of Object.values(uploadedFiles))for(const [file,ref] of rows)if(ref===refs[i])rows.delete(file);
      return lifecycle.ok!==true;
    };
    const close=()=>{if(pm.getAttribute('aria-busy')!=='true')pm.remove();};
    pm.addEventListener('click',e=>{if(e.target===pm)close();});pm.querySelector('#pm-x').onclick=close;pm.querySelector('#pm-cancel').onclick=close;
    const choose=(id,label,setter)=>{pm.querySelector(id).onclick=()=>{const fi=document.createElement('input');fi.type='file';fi.accept='.pdf,image/*';fi.onchange=()=>{if(pm.getAttribute('aria-busy')==='true')return;const file=fi.files&&fi.files[0]||null;setter(file);pm.querySelector(label).textContent=file?file.name:'Sin archivo';};fi.click();};};
    choose('#pm-support-btn','#pm-support-name',f=>supportFile=f);choose('#pm-invoice-btn','#pm-invoice-name',f=>invoiceFile=f);
    const sourceSelect=pm.querySelector('#pm-source'),notifyBox=pm.querySelector('#pm-avisar');
    let manualNotify=notifyBox.checked,documentaryMode=false;
    sourceSelect.onchange=()=>{
      const inferred=sourceSelect.value==='inference',documentary=sourceSelect.value!=='manual';
      if(documentary&&!documentaryMode)manualNotify=notifyBox.checked;
      // An inferred payment has no real date: the field is not offered.
      pm.querySelector('#pm-inferred').hidden=!inferred;pm.querySelector('#pm-inferred').style.display=inferred?'grid':'none';
      pm.querySelector('#pm-paid-row').style.display=inferred?'none':'';
      pm.querySelector('#pm-documentary').hidden=!documentary||inferred;
      pm.querySelector('#pm-documentary').style.display=documentary&&!inferred?'grid':'none';
      pm.querySelector('#pm-paid-hint').textContent=documentary?'(acreditada por el documento)':'(opcional)';
      pm.querySelector('#pm-support-btn').disabled=documentary;
      if(documentary){supportFile=null;pm.querySelector('#pm-support-name').textContent=inferred?'No aplica a un pago inferido':'Se utiliza el original de Drive';notifyBox.checked=false;}
      else{pm.querySelector('#pm-support-name').textContent='Sin archivo';notifyBox.checked=manualNotify;}
      notifyBox.disabled=documentary;documentaryMode=documentary;
    };
    sourceSelect.onchange();
    pm.querySelector('#pm-ok').onclick=async()=>{
      const btn=pm.querySelector('#pm-ok'),state=pm.querySelector('#pm-save-state');
      if(btn.disabled)return;
      const submittedDocumentary=sourceSelect.value!=='manual';sourceSelect.disabled=true;
      btn.disabled=true;btn.textContent='Guardando…';pm.setAttribute('aria-busy','true');if(state)state.textContent='Guardando documentos…';
      pm.querySelector('#pm-support-btn').disabled=true;pm.querySelector('#pm-invoice-btn').disabled=true;
      try{
        const domain=Orbit.reconciliationDomain;if(!domain||typeof domain.applyPayment!=='function')throw new Error('PAYMENT_DOMAIN_UNAVAILABLE');
        const formValues={sourceType:sourceSelect.value,sourceRef:pm.querySelector('#pm-source-ref').value,
          evidenceAsOfDate:pm.querySelector('#pm-source-asof').value,evidenceId:pm.querySelector('#pm-evidence-id').value,
          requestId:pm.querySelector('#pm-request-id').value,reviewed:pm.querySelector('#pm-source-reviewed').checked};
        const manualDraft={paidDate:pm.querySelector('#pm-paid').value||'',paymentMethod:pm.querySelector('#pm-metodo').value||'',
          applicationDate:pm.querySelector('#pm-app').value||'',invoiceDate:pm.querySelector('#pm-invoice-date').value||'',
          invoiceNumber:pm.querySelector('#pm-invoice-number').value.trim()};
        // Validate the exact documentary request before uploading or calling.
        const inferredCommand=formValues.sourceType==='inference'?inferredPaymentCommand(c,{effective:pm.querySelector('#pm-inferred-date').value,
          asOf:pm.querySelector('#pm-inferred-asof').value,ref:pm.querySelector('#pm-inferred-ref').value,why:pm.querySelector('#pm-inferred-why').value}):null;
        const documentaryDraft=inferredCommand?null:await documentaryPaymentCommand(receipt,c,formValues,manualDraft);
        // Files are optional until selected. Once selected, preserve their
        // confirmed references and stop before the financial command if a
        // document was not confirmed. A retry uploads only the missing file.
        const [supportUpload,invoiceUpload]=await Promise.allSettled([
          selectedUpload(supportFile,'payment_support'),
          selectedUpload(invoiceFile,'insurer_invoice')
        ]);
        const supportRef=supportUpload.status==='fulfilled'?supportUpload.value:'';
        const invoiceRef=invoiceUpload.status==='fulfilled'?invoiceUpload.value:'';
        const pendingEvidence=[];
        if(supportFile&&supportUpload.status==='rejected')pendingEvidence.push({label:'comprobante del cliente',error:supportUpload.reason});
        if(invoiceFile&&invoiceUpload.status==='rejected')pendingEvidence.push({label:'factura de la aseguradora',error:invoiceUpload.reason});
        if(pendingEvidence.length) {
          const details=pendingEvidence.map(item=>item.label+': '+paymentDocumentFailureFeedback(item.error).message).join(' ');
          const saved=uploadedRefs().length?' Los adjuntos ya cargados se conservaron en preparación y no se subirán otra vez.':'';
          const message='No se registró el pago. '+details+' El archivo sigue seleccionado en este formulario.'+saved;
          btn.disabled=false;btn.textContent='Reintentar guardado';pm.removeAttribute('aria-busy');
          if(state)state.textContent=message;U.toast(message);return;
        }
        if(state)state.textContent='Registrando pago y confirmando persistencia…';
        const manualPayload={
          sourceType:'manual',
          paidDate:manualDraft.paidDate,
          paymentMethod:manualDraft.paymentMethod,
          paymentSupportDocumentRef:supportRef,
          applicationDate:manualDraft.applicationDate,
          invoiceDate:manualDraft.invoiceDate,
          invoiceNumber:manualDraft.invoiceNumber,
          invoiceDocumentRef:invoiceRef,
          amount:c.monto
        };
        const documentaryCommand=documentaryDraft?await documentaryPaymentCommand(receipt,c,formValues,{...manualDraft,invoiceDocumentRef:invoiceRef}):null;
        const applied=await domain.applyPayment(receipt.id,documentaryCommand||inferredCommand||{payload:manualPayload});
        if(inferredCommand&&!(applied&&applied.paymentState==='PAID_INFERRED')){const error=new Error('PAYMENT_INFERRED_READBACK_REQUIRED');error.code='data-loss';throw error;}
        if(documentaryCommand)verifyDocumentaryPaymentResult(applied,documentaryCommand,receipt);
        const avisar=!documentaryCommand&&pm.querySelector('#pm-avisar')&&!inferredCommand&&pm.querySelector('#pm-avisar').checked;
        const docsOk=!(applied&&applied.documentLifecycleOk===false);
        const reconciled=!!(applied&&/^APPLIED_/.test(String(applied.applicationState||'')));
        const cartera=applied&&applied.portfolioUpdated===true
          ? ' La obligación quedó pagada y descargada de cartera.'
          : ' Verifica el reflejo de cartera de este requerimiento.';
        const paymentResult=inferredCommand?'✓ Pago histórico inferido registrado. No suma al recaudo del mes.':reconciled
          ? '✓ Pago registrado y conciliado con la aseguradora.'
          : '✓ Pago del cliente registrado. La aplicación por la aseguradora puede conciliarse después; no es un pago pendiente.';
        const documentaryHold=docsOk?'':' El pago sí quedó registrado, pero Drive no confirmó el vínculo final del adjunto. El archivo se conserva en este formulario; revisa el expediente antes de cerrarlo. No registres el pago de nuevo.';
        pm.removeAttribute('aria-busy');baseCache=null;
        if(docsOk)close();
        else{btn.disabled=true;btn.textContent='Pago registrado';if(state)state.textContent=paymentResult+cartera+documentaryHold;}
        U.toast(paymentResult+cartera+documentaryHold);
        if(avisar&&Orbit.notify&&cli&&cli.id){Orbit.notify.pedir(cli.id,{tipo:'Aviso de pago confirmado',icon:'💳',asunto:'Confirmación de pago · póliza '+(p.numero||''),mensaje:'Hola '+(cli.nombre||'')+', registramos tu pago de '+U.money(c.monto,c.moneda)+' (cuota '+(c.cuota||'')+') de la póliza '+(p.numero||'')+'. ¡Gracias por tu confianza!'});}
        /* B3-004 R14: router/store reactive owner preserves the active payment context. */
      } catch (error) {
        if(error.documentaryMessage){sourceSelect.disabled=false;btn.disabled=false;btn.textContent='Registrar pago';pm.removeAttribute('aria-busy');
          if(state)state.textContent=error.documentaryMessage;U.toast(error.documentaryMessage);return;}
        const documentRecoveryRequired=releaseQuarantinedUploads(error);
        const feedback = paymentFailureFeedback(error);
        console.error('[Gravicentra][Cobros] Registrar pago falló', {
          code: String(error && (error.code || error.message) || 'UNKNOWN'),
          trace: error && error.gravicentraPayment || {},
          diagnosticCategory: feedback.code,
          cobroId: c.id || '', receiptId: receipt.id || ''
        });
        btn.disabled = submittedDocumentary&&feedback.uncertain;
        if(((supportFile||invoiceFile)&&feedback.uncertain)||documentRecoveryRequired)btn.disabled=true;
        sourceSelect.disabled=btn.disabled;
        btn.textContent = btn.disabled?'Verifica antes de reintentar':'Registrar pago'; pm.removeAttribute('aria-busy');
        const status = feedback.uncertain
          ? 'Resultado no confirmado. Recarga y comprueba si ya quedó aplicado antes de reintentar.'
          : feedback.alreadyApplied ? 'No se creó un segundo cobro.'
          : documentRecoveryRequired ? 'No se confirmó el pago ni la recuperación documental. Conserva este formulario y verifica el expediente antes de reintentar.'
          : uploadedRefs().length ? 'No se confirmó el pago. Hay adjuntos en preparación; el formulario conserva sus referencias.'
          : 'No se guardó el pago. Los archivos seleccionados se conservan en este formulario.';
        const reference = feedback.requestId ? ' · Ref. ' + feedback.requestId : '';
        if (state) state.textContent = status + ' Código: ' + feedback.code + reference;
        U.toast((isPreviewHost() ? 'Preview: ' : '') + feedback.message + ' Código: ' + feedback.code + reference + '. ' + status);
      } finally {
        const blocked=btn.disabled;
        sourceSelect.disabled=blocked||uploadedRefs().length>0;
        pm.querySelector('#pm-support-btn').disabled=blocked||documentaryMode||!!(supportFile&&uploadedFiles.payment_support.has(supportFile));
        pm.querySelector('#pm-invoice-btn').disabled=blocked||!!(invoiceFile&&uploadedFiles.insurer_invoice.has(invoiceFile));
      }
    };
  }

  /* ---- Corregir un pago mal aplicado: se retira con motivo, la cuota vuelve a cartera y el pago original queda archivado completo ---- */
  const REVERSAL_MESSAGES = {
    PAYMENT_REVERSAL_COMMISSION_SETTLED: 'La comisión de este pago ya se liquidó al asesor. Primero hay que anular esa liquidación en Comisiones.',
    PAYMENT_REVERSAL_CHANGED_SINCE_READ: 'Este pago cambió mientras lo revisabas. Cierra, actualiza la ficha y vuelve a intentarlo.',
    PAYMENT_NOTHING_TO_REVERSE: 'Este recibo no tiene un pago aplicado.',
    PAYMENT_REVERSAL_PORTFOLIO_REQUIRES_REVIEW: 'La obligación de cartera de este recibo tiene otra vinculación. Hay que revisarla antes de retirar el pago.'
  };
  function reversiblePayment(receipt, cobro) {
    if (!receipt) return false;
    const paid = value => /^pagado$/i.test(String(value || '').trim());
    return !!(cobro && cobro.id) || paid(receipt.estado) || /^PAID_/.test(String(receipt.paymentState || '').toUpperCase()) ||
      receipt.conciliado === true || receipt.conciliadoPago === true || !!(receipt.fechaPago || receipt.paidDate || receipt.fechaPagoReportada || receipt.reportado);
  }
  function corregirPago(cobroOrReceiptId, options) {
    options = options || {};
    if (!directPaymentRole()) return U.toast('El rol Asesor no puede corregir pagos. Solicítalo a Operaciones.');
    const ctx = paymentContext(cobroOrReceiptId);
    if (!ctx || !ctx.receipt) return U.toast('No fue posible identificar un único recibo para este pago.');
    const receipt = ctx.receipt, cobro = S().where('cobros', x => x && String(x.reciboId || x.receiptId || '') === String(receipt.id))[0] || null;
    if (!previewGuard(receipt)) return false;
    if (!reversiblePayment(receipt, cobro)) return U.toast(REVERSAL_MESSAGES.PAYMENT_NOTHING_TO_REVERSE);
    const c = ctx.cobro, p = S().get('polizas', receipt.polizaId) || {}, cli = S().get('clientes', receipt.clienteId || p.clienteId) || {};
    const source = cobro || receipt, paidDate = source.paidDate || source.fechaPago || source.fechaPagoReportada || '';
    let pm = document.getElementById('cob-fix');
    if (pm && pm.getAttribute('aria-busy') === 'true') return U.toast('La corrección de un pago está en curso.');
    if (pm) pm.remove();
    pm = document.createElement('div'); pm.id = 'cob-fix'; pm.className = 'drawer-back open';
    pm.style.cssText = 'display:grid;place-items:center;z-index:250;padding:12px;box-sizing:border-box;overflow:auto';
    const row = (label, value) => '<tr><td class="muted">' + label + '</td><td style="text-align:right;font-weight:600">' + value + '</td></tr>';
    pm.innerHTML = '<div class="card" role="dialog" aria-modal="true" aria-label="Corregir pago" style="width:min(520px,100%);padding:0;max-height:calc(100dvh - 24px);overflow:auto">'
      + '<div style="padding:16px 20px;background:linear-gradient(120deg,var(--graph),#10141a);display:flex;justify-content:space-between;align-items:center"><div><div style="font-size:11px;font-weight:700;letter-spacing:.1em;color:rgba(255,255,255,.6);text-transform:uppercase">Cobros · corregir pago</div><b style="font-family:var(--f-display);font-size:16px;color:#fff">' + U.esc(cli.nombre || 'Cliente') + '</b></div><button class="imp-x" data-fix-close aria-label="Cerrar" style="background:rgba(255,255,255,.14);border-color:rgba(255,255,255,.25);color:#fff">✕</button></div>'
      + '<div style="padding:18px 20px;display:grid;gap:14px"><table class="vp-dtbl" data-fix-summary="1">'
      + row('Póliza', U.esc(U.text(p.numero))) + row('Cuota', U.esc(U.text(receipt.serie || receipt.cuota || c.cuota)))
      + row('Importe', U.esc(exactRowMoney(source.monto != null ? source.monto : c.monto, receipt.moneda || c.moneda)))
      + row('Fecha de pago', paidDate ? U.fmtDate(paidDate) : 'No informada') + row('Estado actual', source.conciliado === true ? 'Conciliado' : 'Aplicado, por conciliar') + '</table>'
      + '<div class="cfg-note">El pago se retira de esta cuota y su saldo vuelve a cartera. El registro original se conserva completo, con quién lo corrigió y por qué.</div>'
      + '<fieldset style="border:0;padding:0;margin:0;display:grid;gap:8px"><legend style="font-size:12.5px;font-weight:600;color:var(--ink-2);padding:0;margin-bottom:6px">Después de retirarlo</legend>'
      + '<label style="display:flex;gap:8px;align-items:flex-start;cursor:pointer;font-size:13.5px"><input type="radio" name="fix-next" value="apply" ' + (options.next === 'none' ? '' : 'checked') + '> Registrar el pago otra vez en esta cuota con los datos correctos</label>'
      + '<label style="display:flex;gap:8px;align-items:flex-start;cursor:pointer;font-size:13.5px"><input type="radio" name="fix-next" value="none" ' + (options.next === 'none' ? 'checked' : '') + '> Dejar la cuota pendiente, porque el pago no le corresponde</label></fieldset>'
      + '<label class="ce-l">Motivo de la corrección<textarea data-fix-reason class="o-sel" maxlength="500" style="min-height:64px;resize:vertical;padding:9px 11px" placeholder="Por ejemplo: el pago era de la cuota 3, no de la 2"></textarea></label></div>'
      + '<div style="padding:14px 20px;border-top:1px solid var(--line);display:flex;gap:8px;justify-content:flex-end;align-items:center;flex-wrap:wrap;position:sticky;bottom:0;background:var(--card)"><span data-fix-state class="muted" aria-live="polite" style="margin-right:auto;font-size:12.5px;max-width:280px"></span><button class="btn ghost" data-fix-close>Cancelar</button><button class="btn primary" data-fix-ok>Retirar pago</button></div></div>';
    document.body.appendChild(pm);
    const ok = pm.querySelector('[data-fix-ok]'), state = pm.querySelector('[data-fix-state]');
    const close = () => { if (pm.getAttribute('aria-busy') !== 'true') pm.remove(); };
    pm.addEventListener('click', e => { if (e.target === pm) close(); });
    pm.querySelectorAll('[data-fix-close]').forEach(button => button.addEventListener('click', close));
    ok.onclick = async () => {
      if (ok.disabled) return;
      const reason = pm.querySelector('[data-fix-reason]').value.trim();
      if (reason.length < 5) { state.textContent = 'Escribe el motivo de la corrección.'; return; }
      const next = pm.querySelector('input[name="fix-next"]:checked').value;
      ok.disabled = true; ok.textContent = 'Retirando…'; pm.setAttribute('aria-busy', 'true'); state.textContent = '';
      try {
        const domain = Orbit.reconciliationDomain;
        if (!domain || typeof domain.reversePayment !== 'function') throw new Error('PAYMENT_DOMAIN_UNAVAILABLE');
        const out = await domain.reversePayment(receipt.id, { reason, expectedCobroId: cobro ? cobro.id : '', expectedRevision: receipt.paymentRevision });
        if (!out || out.ok !== true || out.receiptId !== receipt.id || !out.voidedPaymentId) { const e = new Error('PAYMENT_REVERSAL_READBACK_REQUIRED'); e.code = 'data-loss'; throw e; }
        pm.removeAttribute('aria-busy'); pm.remove(); baseCache = null;
        U.toast('✓ Pago retirado. La cuota volvió a cartera y el registro original quedó archivado.'
          + (out.pendingCommissions ? ' Revisa la comisión pendiente de este recibo.' : ''));
        if (next === 'apply') await reapplyWhenReceiptIsOpen(receipt.id);
        else if (typeof options.done === 'function') options.done(out);
      } catch (error) {
        const feedback = paymentFailureFeedback(error), key = String(error && error.message || '').split(':', 1)[0].trim();
        pm.removeAttribute('aria-busy'); ok.disabled = feedback.uncertain; ok.textContent = feedback.uncertain ? 'Verifica antes de reintentar' : 'Retirar pago';
        state.textContent = REVERSAL_MESSAGES[key] || (feedback.uncertain ? 'No se confirmó el resultado. Actualiza la ficha y comprueba la cuota antes de repetir.'
          : feedback.code === 'permission-denied' ? 'Tu rol o país no está autorizado para corregir este pago.'
          : 'No se retiró el pago. ' + (feedback.code === 'failed-precondition' ? 'Los datos del recibo requieren revisión.' : feedback.message));
      }
    };
    return true;
  }
  // The form is filled from the store: wait for the open receipt instead of
  // showing the data of the payment that was just removed.
  async function reapplyWhenReceiptIsOpen(receiptId) {
    for (let i = 0; i < 40; i++) {
      const receipt = S().get('recibosEsperados', receiptId), linked = S().where('cobros', x => x && String(x.reciboId || x.receiptId || '') === String(receiptId))[0];
      if (receipt && !linked && !reversiblePayment(receipt, null)) return aplicarPago(receiptId);
      await new Promise(resolve => setTimeout(resolve, 250));
    }
    U.toast('El pago se retiró. Actualiza la ficha y usa «Aplicar pago» para registrarlo con los datos correctos.');
  }

  function kpi(kind) {
    const ready=hydrationState().financialReady;
    if(!ready)return U.toast('Los indicadores todavía se están actualizando.');
    const confirmed=q.cobrosConfirmadosRows?q.cobrosConfirmadosRows():[];
    const rows=kind==='confirmed'?confirmed:kind==='pending'?(q.carteraPendienteRows?q.carteraPendienteRows():[]):kind==='overdue'?(q.carteraVencidaRows?q.carteraVencidaRows():[]):confirmed.filter(r=>r&&r.conciliado!==true);
    const title=kind==='confirmed'?'Cobros confirmados':kind==='pending'?'Pendiente':kind==='overdue'?'Vencido':'Por conciliar';
    const receipts=new Map((S().all('recibosEsperados')||[]).filter(r=>r&&r.id!=null).map(r=>[String(r.id),r]));
    let back=document.getElementById('cobros-kpi-detail');if(back)back.remove();
    back=document.createElement('div');back.id='cobros-kpi-detail';back.className='drawer-back open';back.style.cssText='display:grid;place-items:center;z-index:110';back.setAttribute('data-row-count',String(rows.length));
    const body=rows.slice(0,300).map(r=>{const rec=receipts.get(String(r.reciboId||r.receiptId||''))||{};const cid=r.clienteId||rec.clienteId||'',cli=S().get('clientes',cid)||{};const p=S().get('polizas',r.polizaId||rec.polizaId)||{};const raw=r.monto!=null?r.monto:r.saldo!=null?r.saldo:rec.primaTotal!=null?rec.primaTotal:rec.montoTotal;const cur=r.moneda||rec.moneda||p.moneda||cli.moneda||'';const due=kind==='confirmed'?(r.fechaPago||r.paidDate||r.inferredEffectiveDate||''):((q.portfolioDue&&q.portfolioDue(r))||(q.portfolioDue&&q.portfolioDue(rec))||'');return `<tr><td>${U.esc(cli.nombre||'—')}</td><td>${U.esc(p.numero||'—')}</td><td>${U.esc(r.cuota||r.secuencia||rec.cuota||rec.secuencia||'—')}</td><td>${U.finiteNumber(raw)==null?'Sin monto fuente':exactRowMoney(raw,cur)}</td><td>${U.fmtDate(due)}</td></tr>`;}).join('');
    back.innerHTML=`<div class="card" style="width:min(860px,96vw);max-height:88vh;overflow:auto;padding:0"><div style="padding:16px 20px;border-bottom:1px solid var(--line);display:flex;justify-content:space-between"><b>${title} · ${rows.length}</b><button class="imp-x" data-close>✕</button></div><div style="overflow-x:auto"><table class="tbl"><thead><tr><th>Cliente</th><th>Póliza</th><th>Cuota</th><th>Monto</th><th>Fecha</th></tr></thead><tbody>${body||'<tr><td colspan="5" class="muted" style="text-align:center;padding:24px">Sin registros.</td></tr>'}</tbody></table></div>${rows.length>300?'<div class="muted" style="padding:10px 20px">Se muestran los primeros 300 registros; usa filtros para acotar el universo.</div>':''}</div>`;
    document.body.appendChild(back);const close=()=>back.remove();back.querySelector('[data-close]').onclick=close;back.onclick=e=>{if(e.target===back)close();};
  }

  /* ---- Preparación de cobro por LOTE (selecciona recibos pendientes/vencidos) ---- */
  function lote() {
    const idx = buildIndex();
    const arr = S().all('cobros').filter(c => (c.estado === 'Pendiente' || c.estado === 'Vencido') && countryMatches(c, idx) && commercialCobrosRow(c, idx)).sort((a, b) => (a.vence || '').localeCompare(b.vence || ''));
    const incl = new Set(arr.map(c => c.id));
    let back = document.getElementById('cob-lote'); if (back) back.remove();
    back = document.createElement('div'); back.id = 'cob-lote'; back.className = 'drawer-back open';
    back.style.display = 'grid'; back.style.placeItems = 'center'; back.style.zIndex = 96;
    function paint() {
      const sel = arr.filter(c => incl.has(c.id));
      const tot = sel.reduce((s, c) => s + q.norm(c.monto, c.moneda), 0);
      back.querySelector('#lo-body').innerHTML = arr.map(c => {
        const cli = S().get('clientes', c.clienteId), p = S().get('polizas', c.polizaId), d = U.daysFromNow(c.vence);
        return `<label class="lote-row ${incl.has(c.id) ? '' : 'off'}">
          <input type="checkbox" data-lo="${c.id}" ${incl.has(c.id) ? 'checked' : ''}>
          <span style="flex:1;min-width:0"><b>${cli ? U.esc(cli.nombre) : '—'}</b> <span class="muted" style="font-size:11.5px">· ${p ? U.esc(U.text(p.numero, '—')) : '—'} · ${U.esc(U.text(c.cuota, '—'))}</span><br><span class="muted" style="font-size:11px">${d == null ? 'Vencimiento pendiente' : d < 0 ? 'venció hace ' + (-d) + 'd' : 'vence en ' + d + 'd'}</span></span>
          <span class="mono">${U.money(c.monto, c.moneda)}</span></label>`;
      }).join('') || '<div class="muted" style="padding:18px;text-align:center">Sin recibos pendientes.</div>';
      back.querySelector('#lo-tot').textContent = U.money(tot, Orbit.q.monedaPais());
      back.querySelector('#lo-n').textContent = sel.length + ' de ' + arr.length + ' recibos';
      back.querySelectorAll('[data-lo]').forEach(x => x.addEventListener('change', () => { x.checked ? incl.add(x.dataset.lo) : incl.delete(x.dataset.lo); paint(); }));
    }
    back.innerHTML = `<div class="card" style="width:min(620px,95vw);max-height:92vh;display:flex;flex-direction:column;padding:0">
      <div style="padding:17px 20px;border-bottom:1px solid var(--line);display:flex;justify-content:space-between;align-items:center"><b style="font-family:var(--f-display);font-size:16px">📤 Preparación de cobro por lote</b><button class="imp-x" id="lo-x">✕</button></div>
      <div class="cfg-note" style="margin:14px 16px 0">Selecciona los recibos para preparar recordatorios. Se registran en el historial y los correos quedan en Correo › Preparados para que los envíes desde tu cuenta. Nada se envía desde aquí.</div>
      <div id="lo-body" style="padding:12px 16px;overflow:auto;flex:1;display:grid;gap:7px"></div>
      <div style="padding:14px 20px;border-top:1px solid var(--line)">
        <div style="display:flex;justify-content:space-between;align-items:baseline;margin-bottom:12px"><span class="muted" id="lo-n"></span><span style="font-family:var(--f-display);font-weight:800;font-size:20px" id="lo-tot"></span></div>
        <div style="display:flex;gap:8px;justify-content:flex-end"><button class="btn ghost" id="lo-cancel">Cancelar</button><button class="btn primary" id="lo-ok">📲 Preparar recordatorios</button></div>
      </div></div>`;
    document.body.appendChild(back);
    const close = () => back.remove();
    back.addEventListener('click', e => { if (e.target === back) close(); });
    back.querySelector('#lo-x').addEventListener('click', close);
    back.querySelector('#lo-cancel').addEventListener('click', close);
    back.querySelector('#lo-ok').addEventListener('click', () => {
      const sel = arr.filter(c => incl.has(c.id)), correos = [];
      sel.forEach(c => {
        const cli = S().get('clientes', c.clienteId), p = S().get('polizas', c.polizaId);
        const msg = Orbit.ia ? Orbit.ia.redactar('cobro', { nombre: cli ? cli.nombre.split(' ')[0] : '', poliza: p ? p.numero : '', monto: U.money(c.monto, c.moneda), vence: U.fmtDate(c.vence) }) : 'Recordatorio de cobro';
        S().insert('actividades', { id: 'act' + Date.now() + Math.floor(Math.random() * 999), clienteId: c.clienteId, asesorId: c.asesorId, tipo: 'sistema', icon: '📤', fecha: Orbit.ui.today(), titulo: 'Recordatorio de cobro preparado', detalle: 'Pendiente de canal conectado · ' + (p ? p.numero : '') + ' · ' + U.money(c.monto, c.moneda) });
        S().update('cobros', c.id, { recordatorioPreparado: Orbit.ui.today() });
        if (cli && cli.email) correos.push({ para: cli.email, asunto: 'Recordatorio de pago · ' + (p ? p.numero : ''), cuerpo: msg, clienteId: c.clienteId, vinculo: { tipo: 'cobro', id: c.id, label: 'Recibo ' + c.cuota } });
      });
      close();
      // Solo se anuncia lo que el servidor confirmó; preparar nunca equivale a enviar.
      const sin = sel.length - correos.length, resto = sin ? ' ' + sin + ' sin correo registrado.' : '';
      if (correos.length && Orbit.correo) Orbit.correo.preparar(correos).then(r => U.toast(r.length + ' correos preparados, sin enviar. Están en Correo › Preparados.' + resto)).catch(e => U.toast('Los recordatorios quedaron en el historial, pero los correos no se pudieron preparar. ' + Orbit.correo.mensaje(e)));
      else U.toast(sel.length + ' recordatorios en el historial.' + resto);
      render(document.getElementById('host'));
    });
    paint();
  }

  // Read-only bridge to Reportes: complete finance universe, independent of
  // the Cobros screen's local filters. Use the authenticated store and
  // canonical policy/country scope, and never expose a partial hydration.
  function reportableRows() {
    const readiness = hydrationState();
    if (!readiness.coreReady || !readiness.financialReady) return null;
    const originalFilters = st;
    try {
      st = { fq: '', fest: '', fase: '', sort: 'vence', page: 1 };
      const idx = buildIndex();
      const readRows = visibleFinancialRows(true);
      return rows(idx, readRows).concat(portfolioPaymentRows(idx, readRows), reportedRows(idx, readRows))
        .filter(row => row && row.estado !== 'Anulado');
    } finally {
      st = originalFilters;
    }
  }

  return { render, detalle, reportarPago, aplicarPago, corregirPago, validarReporte, conciliarFactura, resolveReceiptId, lote, pagina, kpi, reportableRows, reportStatusLabel: estadoValidacion };
})();
