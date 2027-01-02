/* Orbit 360 · Guard/owner de detalle + read-model canónico Póliza/Vehículo · v1.199c · 2026-07-31. */
window.Orbit = window.Orbit || {};
Orbit.modules = Orbit.modules || {};
(function () {
  'use strict';
  if (Orbit.__policyVehicleReadModelV1199c) return;
  Orbit.__policyVehicleReadModelV1199c = true;

  const U = Orbit.ui || {};
  const S = () => Orbit.store;
  const canEditVehicle = () => !!(Orbit.policyReceipts && Orbit.policyReceipts.canManagePolicies && Orbit.policyReceipts.canManagePolicies());
  const safe = v => String(v == null ? '' : v).trim();
  const esc = v => U.esc ? U.esc(safe(v)) : safe(v).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  function numberOrNull(v) {
    if (v == null || safe(v) === '') return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  }
  const first = (...values) => { for (const v of values) if (v !== undefined && v !== null && safe(v) !== '') return v; return ''; };
  const finite = numberOrNull;
  const money = (v, cur) => {
    const n = numberOrNull(v);
    if (n == null) return 'Pendiente de completar';
    return U.money ? U.money(n, cur || '') : `${cur || ''} ${n.toLocaleString('es-GT')}`.trim();
  };
  function moneyDetail(v, cur) {
    const n = numberOrNull(v);
    if (n == null) return 'Pendiente de completar';
    const code = safe(cur || '');
    const symbol = code === 'GTQ' ? 'Q' : code === 'COP' ? '$' : code === 'USD' ? 'US$' : code === 'EUR' ? '€' : code;
    return `${symbol} ${n.toLocaleString('es-GT',{minimumFractionDigits:2,maximumFractionDigits:2})}`.trim();
  }
  const fmtDate = v => safe(v) ? (U.fmtDate ? U.fmtDate(v) : safe(v)) : 'Pendiente de completar';
  const shown = v => { const t=safe(v); return (!t || /^(undefined|null)$/i.test(t)) ? 'Pendiente de completar' : t; };
  const badge = status => U.estadoBadge ? U.estadoBadge(status || 'Requiere validación') : `<span class="badge neutral">${esc(status || 'Requiere validación')}</span>`;
  const activePolicy = p => p && (p.estado === 'Vigente' || p.estado === 'Por renovar');
  const renewabilityState = p => {
    if (!p || !Object.prototype.hasOwnProperty.call(p, 'renovable') || p.renovable == null || safe(p.renovable) === '') return 'UNKNOWN';
    const v = safe(p.renovable).toLowerCase();
    if (p.renovable === true || ['true','si','sí','renovable'].includes(v)) return 'YES';
    if (p.renovable === false || ['false','no','no renovable'].includes(v)) return 'NO';
    return 'UNKNOWN';
  };
  const renewabilityLabel = p => {
    const state = renewabilityState(p);
    return state === 'YES' ? 'Renovable' : state === 'NO' ? 'No renovable' : 'Renovabilidad pendiente de validar';
  };
  const renewalWindowDays = 45;
  function daysUntil(v) {
    if (U.daysFromNow) return U.daysFromNow(v);
    if (!safe(v)) return null;
    const d = new Date(safe(v) + 'T00:00:00'), n = new Date(); n.setHours(0,0,0,0);
    return Number.isFinite(d.getTime()) ? Math.ceil((d - n) / 86400000) : null;
  }
  function renewalEligible(p) {
    const d = daysUntil(p && p.vigenciaFin);
    return renewabilityState(p) === 'YES' && activePolicy(p) && !p.renovadaPor && d != null && d >= 0 && d <= renewalWindowDays;
  }
  const renewabilityHtml = p => {
    const state = renewabilityState(p);
    if (state === 'YES') return '<span data-policy-renewability="1">Renovable</span>';
    if (state === 'NO') return '<span data-policy-renewability="1">No renovable</span>';
    // Split the legacy phrase into adjacent text nodes so the unrelated portal copy bridge cannot
    // rewrite this policy-domain semantic while preserving the exact visible sentence.
    return '<span data-policy-renewability="1">Renovabilidad pendiente de <span>validar</span></span>';
  };

  function policyVisual(p) {
    if (!p || typeof p !== 'object') return p;
    const out = Object.assign({}, p);
    const total = numberOrNull(first(p.primaTotal, p.prima, p.totalPrima));
    const net = numberOrNull(first(p.primaNeta, p.neta, p.prima_neta));
    out.primaNeta = net;
    out.primaTotal = total;
    out.prima = total;
    out.formaPago = first(p.formaPago, p.metodoPago);
    out.forma = first(p.forma, p.frecuencia);
    out.conducto = first(p.conducto, p.conductoPago);
    out.gastosEmision = numberOrNull(first(p.gastosEmision, p.gastosExpedicion, p.gastos, p.emision));
    out.gastosFinan = numberOrNull(first(p.gastosFinan, p.gastosFinancieros, p.gastosFinanciamiento, p.recargoFinanciero));
    out.otros = numberOrNull(first(p.otros, p.asistencias, p.otrosGastos));
    out.descuento = numberOrNull(first(p.descuento, p.montoDescuento));
    out.baseGravable = numberOrNull(first(p.baseGravable, p.baseIVA, p.baseImponible));
    out.ivaPct = numberOrNull(first(p.ivaPct, p.impuestoPct, p.tasaIVA));
    out.ivaMonto = numberOrNull(first(p.ivaMonto, p.iva, p.impuestos, p.impuestosIVA));
    out.sumaAsegurada = numberOrNull(first(p.sumaAsegurada, p.valorAsegurado, p.suma));
    out.comAseguradoraPct = numberOrNull(first(p.comAseguradoraPct, p.comisionAseguradoraPct));
    out.comVendedorPct = numberOrNull(first(p.comVendedorPct, p.comisionVendedorPct));
    out.tipoPoliza = first(p.tipoPoliza, p.tipo, 'Individual');
    out.concepto = first(p.concepto, p.descripcionRiesgo, p.descripcion);
    return out;
  }

  function vehicleVisual(v) {
    if (!v || typeof v !== 'object') return v;
    const normalized = Orbit.policyReceipts && typeof Orbit.policyReceipts.normalizeVehicle === 'function' ? Orbit.policyReceipts.normalizeVehicle(v) : Object.assign({}, v);
    normalized.sumaAsegurada = numberOrNull(first(normalized.sumaAsegurada, v.valorAsegurado));
    return normalized;
  }
  function reconciliationTolerance(policy) {
    const country=String(policy&&policy.pais||'').trim().toUpperCase(),currency=String(policy&&policy.moneda||'').trim().toUpperCase();
    if(['GT','GUATEMALA'].includes(country)&&currency==='GTQ')return 0.05;
    // Preserve the existing comparison setting outside the approved GTQ scope.
    // This setting never authorizes a bank/payment allocation.

    try {
      const cfg = Orbit.domainConfig && typeof Orbit.domainConfig.peek === 'function' ? Orbit.domainConfig.peek('reconciliation') : {};
      const n = Number(cfg && cfg.amountTolerance);
      return Number.isFinite(n) && n >= 0 ? n : 0.02;
    } catch (e) { return 0.02; }
  }

  let indexes = null;
  let summaries = new Map();
  function group(rows, key) {
    const m = new Map();
    (rows || []).forEach(row => {
      const k = row && row[key];
      if (!k) return;
      if (!m.has(k)) m.set(k, []);
      m.get(k).push(row);
    });
    return m;
  }
  function rebuildIndexes() {
    if (!S() || typeof S().all !== 'function') return null;
    const clients = S().all('clientes') || [];
    const policies = (S().all('polizas') || []).map(policyVisual);
    const vehicles = (S().all('vehiculos') || []).map(vehicleVisual);
    indexes = {
      clients, clientsById: new Map(clients.filter(row => row && row.id).map(row => [row.id, row])),
      policies, vehicles,
      policiesByClient: group(policies, 'clienteId'),
      vehiclesByClient: group(vehicles, 'clienteId'),
      vehiclesByPolicy: group(vehicles, 'polizaId'),
      cobrosByClient: group(S().all('cobros') || [], 'clienteId'),
      comisionesByClient: group(S().all('comisiones') || [], 'clienteId')
    };
    summaries = new Map();
    return indexes;
  }
  function idx() { return indexes || rebuildIndexes() || {}; }
  function invalidate() { indexes = null; summaries = new Map(); }
  function collectionConfirmed(name) {
    const store=S();
    if (!store || typeof store._productStatus !== 'function') return true;
    const status=store._productStatus() || {}, confirmed=status.serverConfirmedCollections || [];
    return confirmed.indexOf(name) >= 0;
  }
  // A direct policy/vehicle URL must wait for its own protected collection.
  // Falling through to the Cliente 360 owner while that collection is still
  // hydrating incorrectly makes a legitimate policy detail depend on access
  // to the linked client (whose role/country scope may be different).
  function directDetailReadiness(name) {
    const store=S();
    if (!store || typeof store._productStatus !== 'function') return 'ready';
    const status=store._productStatus() || {};
    if ((status.deniedCollections || []).indexOf(name) >= 0 || (status.snapshotErrors || {})[name]) return 'unavailable';
    return (status.serverConfirmedCollections || []).indexOf(name) >= 0 ? 'ready' : 'pending';
  }
  function renderDirectDetailUnavailable(host, kind, state) {
    const policy=kind==='policy';
    const name=policy?'Póliza':'Vehículo';
    if (state==='pending') {
      host.innerHTML='<div class="page"><div class="card pad" data-direct-detail-loading="'+kind+'"><b>Cargando '+name.toLowerCase()+'…</b><div class="muted" style="margin-top:5px">Confirmando la lectura autorizada de este registro.</div></div></div>';
      return;
    }
    host.innerHTML='<div class="page"><div class="card pad" data-direct-detail-unavailable="'+kind+'">'+name+' no disponible en tu alcance.</div></div>';
  }
  function canOpenClientRecord(rawClient) {
    try {
      return !!(rawClient&&Orbit.access&&typeof Orbit.access.canView==='function'&&
        Orbit.access.canView('clientes',rawClient,'cliente360'));
    } catch (_e) { return false; }
  }
  function ensureDetailCollections(names) {
    const store=S();
    if (!store || typeof store._ensureCollections !== 'function') return;
    try { store._ensureCollections(names || []); } catch (e) {}
  }
  function ensurePolicyDetailCollections() {
    const role=String((Orbit.access&&typeof Orbit.access.activeRole==='function'&&Orbit.access.activeRole())||
      (Orbit.session&&typeof Orbit.session.rol==='function'&&Orbit.session.rol())||'')
      .normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,'_');
    const names=['polizas','clientes','vehiculos','recibosEsperados'];
    if(['operativo','direccion','admin','admintenant','admin_tenant','superadmin','super_admin'].includes(role))
      names.push('aseguradoras');
    if(['direccion','admin','admintenant','admin_tenant','superadmin','super_admin'].includes(role))
      names.push('asesores');
    ensureDetailCollections(names);
  }

  function applyVisualAliasesInPlace() {
    if (!S() || typeof S().all !== 'function') return;
    if (S().__productReadOnlyP0 === true) return;
    (S().all('polizas') || []).forEach(p => {
      if (!p || p.__orbitVisualAliasV1199c) return;
      Object.assign(p, policyVisual(p));
      Object.defineProperty(p, '__orbitVisualAliasV1199c', { value: true, configurable: true, enumerable: false });
    });
    (S().all('vehiculos') || []).forEach(v => {
      if (!v || v.__orbitVisualAliasV1199c) return;
      Object.assign(v, vehicleVisual(v));
      Object.defineProperty(v, '__orbitVisualAliasV1199c', { value: true, configurable: true, enumerable: false });
    });
    invalidate();
  }

  const q = Orbit.q || {};
  const originalClientSummary = typeof q.clienteResumen === 'function' ? q.clienteResumen.bind(q) : null;
  // B3-008: core/queries.js owns canonical Cliente360 financial semantics.
  // This visual/detail guard must not replace cartera/receipt-aware summary logic
  // with its legacy cobros-only summary.
  if (originalClientSummary && !q.__clientSummaryV1199c) {
    q.__clientSummaryV1199c = {
      original: originalClientSummary,
      indexed: typeof q.clientesResumenIndex === 'function',
      indexedAll: typeof q.clientesResumenIndex === 'function',
      delegatedToCanonicalQueries: true,
      secondWriter: false
    };
  }

  function section(title, body, cls) {
    return `<section class="card pad ${cls || ''}" style="min-width:0"><div style="font-family:var(--f-display);font-size:17px;font-weight:800;line-height:1.25;margin-bottom:12px">${title}</div>${body}</section>`;
  }
  function field(label, value, opts) {
    const o = opts || {};
    return `<div style="min-width:0"><div style="font-size:12px;font-weight:600;color:var(--ink-2);text-transform:uppercase;letter-spacing:.035em">${esc(label)}</div><div style="font-size:13.5px;font-weight:500;margin-top:3px;line-height:1.42;overflow-wrap:anywhere;${o.mono ? 'font-family:var(--f-mono);font-weight:500;' : ''}">${o.html ? value : esc(shown(value))}</div></div>`;
  }
  function grid(items, cols) {
    return `<div class="orbit-detail-grid" style="display:grid;grid-template-columns:repeat(${cols || 3},minmax(0,1fr));gap:13px 18px">${items.join('')}</div>`;
  }
  const isVehiclePolicy = p => /vehicul|autom[oó]vil|auto individual|motocicleta|flotilla|gr[uú]a/i.test(`${safe(p&&p.ramo)} ${safe(p&&p.subramo)} ${safe(p&&p.producto)}`);
  function policyCompleteness(p, vehicle) {
    const gaps=[];
    if (numberOrNull(p.primaNeta) == null) gaps.push('prima neta');
    if (numberOrNull(p.primaTotal) == null) gaps.push('prima total');
    if (!safe(p.concepto)) gaps.push('riesgo / concepto');
    if (numberOrNull(p.sumaAsegurada) == null) gaps.push('suma asegurada');
    if (isVehiclePolicy(p)) {
      if (!vehicle) gaps.push('vehículo vinculado');
      else {
        const V=vehicleVisual(vehicle);
        if (!safe(V.placa)) gaps.push('placa');
        if (!safe(V.chasis)) gaps.push('chasis');
        if (!safe(V.motor)) gaps.push('motor');
        if (!safe(V.uso)) gaps.push('uso');
      }
    }
    return gaps;
  }
  function humanIssueLabel(value){
    const raw=safe(value),key=raw.trim().toLowerCase();
    const labels={requiere_validacion:'Requiere validación',lineage_ediciones_sin_vinculo:'Histórico de vigencias pendiente de vincular',policy_cuotas:'Calendario definido por cuotas de la póliza',ambiguous_fail_closed:'Requiere revisión de fuente'};
    if(labels[key])return labels[key];
    const cleaned=raw.replace(/<[^>]*>/g,' ').replace(/&lt;[^&]*?&gt;/g,' ').replace(/[<>]/g,' ').replace(/[_-]+/g,' ').replace(/\s+/g,' ').trim();
    return cleaned||'Dato pendiente de validar';
  }
  function qualityBlock(p, vehicle) {
    const pending = [].concat(p.motivosPendientes || p.motivosCalidad || []).filter(Boolean);
    const gaps = policyCompleteness(p, vehicle);
    if (!p.requiereValidacion && !pending.length && !gaps.length) return '<span class="badge ok">Datos principales validados</span>';
    const labels = pending.concat(gaps).slice(0,8).map(x => esc(humanIssueLabel(x)));
    return `<span class="badge warn">Información pendiente de completar</span>${labels.length ? `<div class="muted" style="font-size:12px;margin-top:7px">${labels.join(' · ')}</div>` : ''}`;
  }
  function receiptPlanDenominator(r) {
    const raw=[r&&r.cuota,r&&r.serie,r&&r.numeroReciboFuente].map(x=>safe(x)).find(Boolean)||'';
    const m=raw.match(/(?:^|\s)(\d+)\s*\/\s*(\d+)(?:\s|$)/);
    return m?Number(m[2]):null;
  }
  function receiptPlanOrdinal(r) {
    const values=[r&&r.cuota,r&&r.serie,r&&r.numeroReciboFuente].map(x=>safe(x)).filter(Boolean);
    for(const raw of values){const m=raw.match(/^\s*(\d+)(?:\s*\/\s*\d+)?\s*$/);if(m)return Number(m[1]);}
    return null;
  }
  function receiptBaseInactive(r) {
    const s=String(r&&r.estado||'').trim().toLowerCase();
    return !!(r&&(r.superseded===true||r.calendarActive===false||s==='anulado'||s==='superseded'||s==='reemplazado'));
  }
  function receiptCalendarProjection(policy, rows) {
    const all=[].concat(rows||[]),base=all.filter(r=>!receiptBaseInactive(r)),history=all.filter(receiptBaseInactive);
    const explicit=Number(policy&&policy.cuotas);
    if(Number.isFinite(explicit)&&explicit>0){
      const current=[],replaced=history.slice(),confirmedOrdinals=new Set(base.map(r=>receiptPlanDenominator(r)===explicit?receiptPlanOrdinal(r):null).filter(n=>Number.isFinite(n)&&n>0));
      base.forEach(r=>{const d=receiptPlanDenominator(r),ordinal=receiptPlanOrdinal(r);if(d&&d!==explicit){replaced.push(r);return;}if(!d&&ordinal&&confirmedOrdinals.has(ordinal)){replaced.push(Object.assign({},r,{__calendarShadowReason:'LEGACY_UNDENOMINATED_DUPLICATE'}));return;}current.push(r);});
      return {current,replaced,review:[],authority:'POLICY_CUOTAS',expected:explicit};
    }
    const denoms=[...new Set(base.map(receiptPlanDenominator).filter(n=>Number.isFinite(n)&&n>0))];
    if(denoms.length<=1)return {current:base,replaced:history,review:[],authority:denoms.length?'SINGLE_PHYSICAL_CALENDAR':'NO_DENOMINATOR',expected:denoms[0]||null};
    return {current:base.filter(r=>receiptPlanDenominator(r)==null),replaced:history,review:base.filter(r=>receiptPlanDenominator(r)!=null),authority:'AMBIGUOUS_FAIL_CLOSED',expected:null};
  }
  function receiptScheduleFromRows(policy, all) {
    const rowsAll=[].concat(all||[]),projection=activePolicy(policy)?receiptCalendarProjection(policy,rowsAll):{current:[],replaced:rowsAll,review:[],authority:'POLICY_INACTIVE',expected:0},rows=projection.current;
    const sum=key=>{const vals=rows.map(r=>numberOrNull(r[key])).filter(v=>v!=null);return vals.length?vals.reduce((a,b)=>a+b,0):null;};
    const shadowRows=projection.replaced.filter(r=>r&&r.__calendarShadowReason==='LEGACY_UNDENOMINATED_DUPLICATE');
    return {rows,historicalRows:projection.replaced,reviewRows:projection.review,shadowRows,calendarAuthority:projection.authority,net:sum('primaNeta'),expedition:sum('gastosExpedicion'),finance:sum('gastosFinanciamiento'),sourceAdjustment:sum('descuento'),nonVat:sum('cargoNoGravadoMonto'),iva:sum('impuestosIVA'),total:sum('primaTotal')};
  }
  function receiptSchedule(policyId) {
    const policy=S().get('polizas',policyId)||{},all=(S().all('recibosEsperados') || []).filter(r=>r.polizaId===policyId);
    return receiptScheduleFromRows(policy,all);
  }
  function documentaryScheduleVariance(policy, schedule) {
    const compare=Orbit.primas&&Orbit.primas.documentaryAmountVariance;
    if(typeof compare!=='function')return null;
    const rows=schedule&&schedule.rows||[],country=value=>{
      const key=String(value||'').trim().toUpperCase();
      return key==='GUATEMALA'?'GT':key==='COLOMBIA'?'CO':key;
    },currency=String(policy&&policy.moneda||'').trim().toUpperCase();
    const policyCountry=country(policy&&policy.pais),policyId=String(policy&&policy.id||'');
    const expected=Number(policy&&policy.cuotas)||receiptPlanDenominator(rows[0]);
    const ordinals=rows.map(receiptPlanOrdinal);
    const identityExact=!!policyId&&rows.length>0&&expected===rows.length&&
      new Set(rows.map(r=>r.id)).size===rows.length&&new Set(ordinals).size===rows.length&&
      ordinals.every(n=>Number.isSafeInteger(n)&&n>0&&n<=expected)&&
      !schedule.reviewRows.length&&['POLICY_CUOTAS','SINGLE_PHYSICAL_CALENDAR'].includes(schedule.calendarAuthority)&&
      rows.every(r=>r.id&&String(r.polizaId||'')===policyId&&
        country(r.pais)===policyCountry&&String(r.moneda||'').trim().toUpperCase()===currency&&
        (!r.tenantId||!policy.tenantId||r.tenantId===policy.tenantId)&&
        (!r.clienteId||!policy.clienteId||r.clienteId===policy.clienteId));
    return compare({kind:'CONTRACT_SCHEDULE',country:policyCountry,currency,identityExact,
      original:{amount:numberOrNull(first(policy.primaTotal,policy.prima)),
        sourceRef:String(first(policy.primaFuente,policy.primaSourceRef,policy.sourceDocumentId,policy.sourceRef)||('polizas/'+policyId+'#primaTotal'))},
      documented:{amount:numberOrNull(schedule.total),
        sourceRef:rows.map(r=>'recibosEsperados/'+r.id+'#primaTotal').join(';')}
    });
  }
  function financialIntegrityBatch(policies) {
    const selected=[].concat(policies||[]).filter(p=>p&&p.id),receiptsByPolicy=group(S().all('recibosEsperados')||[],'polizaId'),issues=[];
    selected.forEach(p=>{
      const sch=receiptScheduleFromRows(p,receiptsByPolicy.get(p.id)||[]),total=numberOrNull(first(p.primaTotal,p.prima)),schedule=numberOrNull(sch.total);
      if(total==null||schedule==null)return;
      const variance=documentaryScheduleVariance(p,sch),delta=variance&&variance.differenceAmount!=null?variance.differenceAmount:schedule-total;
      const tol=variance&&variance.eligible?reconciliationTolerance(p):reconciliationTolerance();
      if(variance&&variance.accepted)return;
      if(!(variance&&variance.scopeApproved)&&Math.abs(delta)<=tol)return;
      const explicitSource=first(p.primaFuente,p.primaSource,p.primaSourceRef,p.sourceDocumentId,p.sourceRef,p.importSource,p.fuente);
      const contractualSource=explicitSource?String(explicitSource):(p.primaTotal!=null&&p.primaTotal!==''?'Póliza · prima total':p.prima!=null&&p.prima!==''?'Póliza · prima':'Fuente contractual no identificada');
      let reason='';
      if(variance&&variance.scopeApproved&&!variance.eligible) reason='La identidad, moneda o secuencia del calendario requiere revisión; la tolerancia documental no sustituye esas comprobaciones.';
      else if(sch.reviewRows.length) reason='Hay '+sch.reviewRows.length+' recibo(s) con numeración o plan incompatible pendientes de validar; no forman parte del calendario activo hasta confirmar la fuente.';
      else if(sch.calendarAuthority==='NO_DENOMINATOR') reason='Los recibos activos no confirman una secuencia N/N; valida periodicidad, cantidad de cuotas y montos antes de corregir.';
      else if(sch.calendarAuthority==='AMBIGUOUS_FAIL_CLOSED') reason='Existen calendarios incompatibles y la plataforma no puede elegir uno por inferencia; valida la fuente que gobierna esta vigencia.';
      else if(sch.shadowRows.length) reason='Se excluyeron '+sch.shadowRows.length+' registro(s) histórico(s) duplicado(s); el calendario activo aún '+(delta>0?'supera':'queda por debajo de')+' la prima contractual.';
      else reason='El calendario activo '+(delta>0?'suma más':'suma menos')+' que la prima contractual; valida cuotas y montos contra la fuente antes de modificar.';
      issues.push({p,total,schedule,documentaryVariance:variance,delta:Math.abs(delta)<0.0000001?0:delta,tolerance:tol,receipts:sch.rows.length,rows:sch.rows,reviewRows:sch.reviewRows.length,shadowRows:sch.shadowRows.length,calendarAuthority:sch.calendarAuthority,contractualSource,reason});
    });
    return issues.sort((a,b)=>Math.abs(b.delta)-Math.abs(a.delta));
  }
  function premiumBreakdown(p) {
    const sch=receiptSchedule(p.id);
    return {
      net:numberOrNull(p.primaNeta),
      expedition:numberOrNull(first(p.gastosEmision,p.gastosExpedicion)) ?? sch.expedition,
      finance:numberOrNull(first(p.gastosFinan,p.gastosFinanciamiento)) ?? sch.finance,
      sourceAdjustment:numberOrNull(first(p.descuento,p.montoDescuento)) ?? sch.sourceAdjustment,
      other:numberOrNull(first(p.otros,p.asistencias,p.otrosGastos)),
      nonVat:numberOrNull(p.cargoNoGravadoMonto) ?? sch.nonVat ?? 0,
      taxable:numberOrNull(first(p.baseGravable,p.baseIVA,p.baseImponible)),
      iva:numberOrNull(first(p.ivaMonto,p.iva,p.impuestos,p.impuestosIVA)) ?? sch.iva,
      total:numberOrNull(first(p.primaTotal,p.prima)),
      scheduleTotal:sch.total,
      documentaryVariance:documentaryScheduleVariance(p,sch),
      receipts:sch.rows,
      shadowRows:sch.shadowRows,
      shadowCount:sch.shadowRows.length
    };
  }
  function receiptRows(policyId, cur) {
    const schedule = receiptSchedule(policyId);
    const expected = schedule.rows.slice().sort((a,b) => safe(first(a.fechaLimite,a.vence,a.fechaVencimiento)).localeCompare(safe(first(b.fechaLimite,b.vence,b.fechaVencimiento))));
    const applied = (S().all('cobros') || []).filter(r => r.polizaId === policyId);
    const rows = expected.length ? expected : applied;
    if (!rows.length) return '<div class="muted">Histórico sin calendario de recibos disponible o fuente pendiente de completar.</div>';
    return `<div style="overflow-x:auto"><table class="tbl"><thead><tr><th>Recibo</th><th>Vencimiento</th><th>Límite operativo</th><th class="num">Prima neta</th><th class="num">Expedición</th><th class="num">Financiamiento</th><th class="num">Otros / asistencias</th><th class="num">Descuento / ajuste</th><th class="num">IVA / impuestos</th><th class="num">Cargo no gravado</th><th class="num">Total</th><th>Estado</th></tr></thead><tbody>${rows.map((r, i) => {
      const total = first(r.primaTotal, r.montoTotal, r.monto, r.total);
      const due = first(r.fechaVencimientoContractual, r.vence, r.fechaVencimiento, r.fechaLimite);
      const state = Orbit.q && Orbit.q.expectedReceiptDisplayStatus
        ? Orbit.q.expectedReceiptDisplayStatus(r)
        : first(r.estadoVisual, r.estadoOperativo, r.estado, r.estadoCartera, r.status, 'Pendiente');
      const rid=safe(r.id);
      return `<tr class="${rid?'clickable':''}" ${rid?`onclick="Orbit.receiptsPortfolioProjection&&Orbit.receiptsPortfolioProjection.openReceiptDetail&&Orbit.receiptsPortfolioProjection.openReceiptDetail('${esc(rid)}','${esc(r.clienteId||'')}')"`:''}><td>${esc(first(r.serie, r.numero, r.cuota, i + 1))}</td><td>${esc(fmtDate(due))}</td><td>${esc(fmtDate(r.fechaLimite))}</td><td class="num">${esc(moneyDetail(r.primaNeta, r.moneda || cur))}</td><td class="num">${esc(moneyDetail(r.gastosExpedicion, r.moneda || cur))}</td><td class="num">${esc(moneyDetail(r.gastosFinanciamiento, r.moneda || cur))}</td><td class="num">${esc(moneyDetail(r.otros, r.moneda || cur))}</td><td class="num">${esc(moneyDetail(r.descuento, r.moneda || cur))}</td><td class="num">${esc(moneyDetail(r.impuestosIVA, r.moneda || cur))}</td><td class="num" title="${esc(r.cargoNoGravadoConcepto||'Sin cargo adicional registrado')}">${esc(moneyDetail(r.cargoNoGravadoMonto||0,r.moneda||cur))}</td><td class="num"><b>${esc(moneyDetail(total, r.moneda || cur))}</b></td><td>${badge(state)}</td></tr>`;
    }).join('')}</tbody></table></div>`;
  }
  function vehicleIdentity(item) {
    const v = vehicleVisual(item || {});
    const compact = value => safe(value).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase().replace(/[^A-Z0-9]/g,'');
    const plate = compact(first(v.placa, v.placaNormalizada, v.placaFuente));
    const vin = compact(first(v.vin, v.chasis));
    const engine = compact(v.motor);
    if (plate) return 'PLATE:' + plate;
    if (vin) return 'VIN:' + vin;
    if (engine) return 'ENGINE:' + engine;
    return 'ID:' + safe(item && item.id);
  }
  function vehicleCandidateRank(item) {
    const p = item && item.polizaId ? S().get('polizas', item.polizaId) : null;
    const active = activePolicy(p) ? 1 : 0;
    const end = Date.parse(safe(p && p.vigenciaFin) || '1900-01-01') || 0;
    const start = Date.parse(safe(p && p.vigenciaInicio) || '1900-01-01') || 0;
    return [active, end, start];
  }
  function vehicleCandidates(clientId) {
    const raw = clientId ? (S().all('vehiculos') || []).filter(item => item && String(item.clienteId || '') === String(clientId)) : [];
    const groups = new Map();
    raw.filter(item => item && item.id).forEach(item => {
      const key = vehicleIdentity(item);
      const rank = vehicleCandidateRank(item);
      const current = groups.get(key);
      if (!current || rank[0] > current.rank[0] || (rank[0] === current.rank[0] && rank[1] > current.rank[1]) || (rank[0] === current.rank[0] && rank[1] === current.rank[1] && rank[2] > current.rank[2])) {
        groups.set(key, { item, rank, historyCount: current ? current.historyCount + 1 : 0 });
      } else {
        current.historyCount += 1;
      }
    });
    return Array.from(groups.values()).map(group => {
      const item = group.item, v = vehicleVisual(item), p = item.polizaId ? S().get('polizas', item.polizaId) : null;
      return { raw:item, v, policy:p, identity:vehicleIdentity(item), historyCount:group.historyCount };
    });
  }
  function openVehicleLinker(policyId, clientId) {
    const policy = S().get('polizas', policyId), candidates = vehicleCandidates(clientId);
    if (!policy || !candidates.length || !Orbit.policyReceipts || typeof Orbit.policyReceipts.linkVehicleToPolicy !== 'function') return;
    const canLink=typeof Orbit.policyReceipts.canManagePolicies==='function'&&Orbit.policyReceipts.canManagePolicies();
    let old = document.getElementById('gi-vehicle-linker'); if (old) old.remove();
    const back = document.createElement('div'); back.id='gi-vehicle-linker'; back.className='drawer-back open'; back.style.cssText='display:grid;place-items:center;z-index:240';
    const permissionNote=canLink?'':'<div class="cfg-note" style="margin-top:10px">Tu rol activo es de consulta. Cambia a un rol autorizado para vincular el vehículo; no se creará ninguna gestión.</div>';
    back.innerHTML='<div class="card" style="width:min(720px,96vw);max-height:90vh;overflow:auto;padding:0"><div style="padding:17px 20px;border-bottom:1px solid var(--line);display:flex;justify-content:space-between;gap:12px"><div><small class="muted">Vincular vehículo a esta vigencia</small><b style="display:block;font-family:var(--f-display);font-size:18px">Vincular vehículo a póliza '+esc(policy.numero||'')+'</b><small class="muted">'+esc(fmtDate(policy.vigenciaInicio))+' → '+esc(fmtDate(policy.vigenciaFin))+'</small></div><button class="imp-x" data-close>✕</button></div><div style="padding:18px 20px"><div class="cfg-note">Selecciona el vehículo exacto. Si pertenece a una vigencia anterior, se conservará el historial sin sobrescribirlo y el registro anterior permanecerá intacto.</div>'+permissionNote+'<div style="display:grid;gap:9px;margin-top:12px">'+candidates.map((item,i)=>{const v=item.v,p=item.policy,label=[shown(v.marca),shown(v.linea),shown(v.placa)].join(' · '),ctx=p?('Póliza '+shown(p.numero)+' · '+fmtDate(p.vigenciaInicio)+' → '+fmtDate(p.vigenciaFin)):'Sin póliza directa';return '<label class="card pad" style="display:flex;gap:10px;align-items:flex-start;cursor:pointer"><input type="radio" name="gi-vehicle-choice" value="'+esc(item.raw.id)+'" '+(i===0?'checked':'')+' '+(canLink?'':'disabled')+'><span><b>'+esc(label)+'</b><small class="muted" style="display:block;margin-top:3px">'+esc(ctx)+'</small></span></label>';}).join('')+'</div>'+(canLink?'<label class="ce-l" style="margin-top:12px">Motivo de la vinculación *<textarea class="o-sel" data-reason rows="2" placeholder="Ej. Confirmación del riesgo de la renovación vigente"></textarea></label>':'')+'<div class="hint error" data-error style="display:none"></div></div><div style="padding:14px 20px;border-top:1px solid var(--line);display:flex;justify-content:flex-end;gap:8px"><button class="btn ghost" data-close>Cancelar</button>'+(canLink?'<button class="btn primary" data-save>Vincular vehículo</button>':'')+'</div></div>';
    document.body.appendChild(back);
    back.querySelectorAll('[data-close]').forEach(x=>x.addEventListener('click',()=>back.remove()));
    back.addEventListener('click',e=>{if(e.target===back){e.preventDefault();e.stopPropagation();}});
    const saveButton=back.querySelector('[data-save]'); if(!saveButton)return;
    saveButton.addEventListener('click',async()=>{
      const choice=back.querySelector('input[name="gi-vehicle-choice"]:checked'), reason=back.querySelector('[data-reason]').value.trim(), error=back.querySelector('[data-error]'), save=back.querySelector('[data-save]');
      if(!choice||!reason){error.style.display='';error.textContent='Selecciona el vehículo y registra el motivo.';return;}
      save.disabled=true;save.textContent='Vinculando…';
      const result=await Orbit.policyReceipts.linkVehicleToPolicy(choice.value,policyId,{motivo:reason});
      if(!result||!result.ok){error.style.display='';error.textContent='No fue posible confirmar la vinculación. No se modificó el histórico.';save.disabled=false;save.textContent='Vincular vehículo';return;}
      back.remove(); invalidate(); renderPolicyPage(document.getElementById('host'),policyId); try{U.toast('Vehículo vinculado con readback confirmado.');}catch(e){}
    });
  }

  function vehicleCard(v, cur, policyId, clientId) {
    if (!v) {
      const candidates=vehicleCandidates(clientId);
      if(candidates.length){
        const links=candidates.map(item=>'<a class="btn ghost sm" href="#/cliente360?c='+encodeURIComponent(clientId)+'&v='+encodeURIComponent(item.raw.id)+'">🚘 '+esc([item.v.marca,item.v.linea,item.v.placa].map(shown).join(' · '))+'</a>').join('');
        const canLink=Orbit.policyReceipts&&typeof Orbit.policyReceipts.canManagePolicies==='function'&&Orbit.policyReceipts.canManagePolicies();
        const action=canLink?'<button class="btn primary sm" onclick="Orbit.policyVehicleReadModelV1199c.openVehicleLinker(\''+esc(policyId)+'\',\''+esc(clientId)+'\')">Vincular vehículo a esta póliza</button>':'<span class="badge neutral">Solo consulta · cambia a un rol autorizado para vincular</span>';
        return '<div class="gi-integrity-warning" data-policy-unlinked-vehicle="1"><div><b>🚘 Vehículo pendiente de vincular a esta póliza</b><span>El cliente tiene '+candidates.length+' vehículo(s) relacionado(s) en su expediente. Revísalos y selecciona el que corresponde a esta vigencia; no se vincularán automáticamente.</span><div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px">'+links+'</div></div>'+action+'</div>';
      }
      return '<div class="gi-integrity-warning"><div><b>🚘 Falta vincular el vehículo</b><span>Esta póliza vehicular no tiene un vehículo vinculado a esta vigencia.</span></div></div>';
    }
    const V = vehicleVisual(v);
    return grid([
      field('Marca', V.marca), field('Línea / tipo', V.linea), field('Modelo / año', V.anio),
      field('Placa', V.placa, {mono:true}), field('Inciso', V.inciso), field('Uso', V.uso),
      field('Chasis / VIN', V.chasis, {mono:true}), field('Motor', V.motor, {mono:true}), field('Color', V.color),
      field('Suma asegurada', moneyDetail(V.sumaAsegurada, cur)), field('Concepto', V.concepto), field('Descripción', V.descripcion || V.comentarios)
    ], 3);
  }

  function renderPolicyPage(host, policyId, contextVehicleId) {
    applyVisualAliasesInPlace();
    ensurePolicyDetailCollections();
    const p0 = S().get('polizas', policyId);
    if (!p0) { host.innerHTML = '<div class="page"><div class="card pad">Póliza no disponible.</div></div>'; return; }
    const clientReady=collectionConfirmed('clientes');
    const rawClient=S().get('clientes', p0.clienteId);
    if (!rawClient && !clientReady) {
      host.innerHTML = '<div class="page" data-policy-detail-loading="client"><div class="card pad"><b>Cargando póliza…</b><div class="muted" style="margin-top:5px">Estamos confirmando el cliente y sus relaciones antes de mostrar el detalle.</div></div></div>';
      return;
    }
    const vehiclesReady=collectionConfirmed('vehiculos'), receiptsReady=collectionConfirmed('recibosEsperados');
    const p = policyVisual(p0), cli = rawClient || {}, asg = S().get('aseguradoras', p.aseguradoraId) || {}, ase = S().get('asesores', p.asesorId) || {};
    // The protected policy reader projects only policy-bound, verified public
    // display names. Restricted roles must never read insurer credentials or
    // the full Equipo directory just to render this policy's labels.
    const insurerName = asg.nombre || asg.displayName || p.aseguradoraNombreVerificado || p.aseguradoraFuenteNombre;
    const advisorName = p.asesorNombreVerificado || ase.nombre || ase.displayName || p.asesorFuenteNombre;
    // Policy scope and client scope are independent. A valid policy may link to
    // a client outside this role/country or not present in the authorized read.
    // Never offer a client deep-link that the CRM guard will refuse.
    const clientLinkAllowed=canOpenClientRecord(rawClient);
    const linkedVehicles=vehiclesReady ? (S().all('vehiculos') || []).filter(v => v && safe(v.polizaId) === safe(p.id)) : [];
    const contextVehicle=vehiclesReady&&contextVehicleId?S().get('vehiculos',contextVehicleId):null;
    const vehicle=contextVehicle&&safe(contextVehicle.polizaId)===safe(p.id)?contextVehicle:linkedVehicles[0];
    const siblings=(S().all('polizas')||[]).filter(x=>x&&safe(x.id)!==safe(p.id)&&safe(x.clienteId)===safe(p.clienteId)&&safe(x.numero).toLowerCase()===safe(p.numero).toLowerCase());
    const versionLinks=siblings.map(x=>{const rc=receiptsReady?receiptSchedule(x.id).rows.length:null;return '<a class="btn ghost sm" href="#/cliente360?c='+encodeURIComponent(p.clienteId)+'&p='+encodeURIComponent(x.id)+'">'+esc(fmtDate(x.vigenciaInicio))+' → '+esc(fmtDate(x.vigenciaFin))+' · '+(rc==null?'actualizando recibos':rc+' requerimiento(s) vigente(s)')+'</a>';}).join('');
    const ownReceiptCount=receiptsReady?receiptSchedule(p.id).rows.length:null;
    const receiptContext=ownReceiptCount==null?' · actualizando recibos.':' · '+ownReceiptCount+' requerimiento(s) vigente(s).';
    const versionContext=(contextVehicleId||siblings.length)?'<div class="cfg-note gi-policy-version-context" data-policy-version-context="1">Vigencia seleccionada: <b>'+esc(fmtDate(p.vigenciaInicio))+' → '+esc(fmtDate(p.vigenciaFin))+'</b>'+(contextVehicleId?' · abierta desde el vehículo seleccionado':'')+receiptContext+(siblings.length?'<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px"><span class="muted">Otras vigencias con el mismo número:</span>'+versionLinks+'</div>':'')+'</div>':'';
    const cur = p.moneda || cli.moneda || '';
    const pb = premiumBreakdown(p);
    const ivaLabel = p.ivaPct != null ? `IVA / impuestos (${p.ivaPct}%)` : 'IVA / impuestos';
    const back = `#/cliente360?c=${encodeURIComponent(p.clienteId)}&t=polizas`;
    const clientAction=clientLinkAllowed
      ? `<a class="btn ghost" href="${back}">👤 Cliente 360</a>`
      : '<span class="badge neutral" data-policy-client-unavailable="1">Ficha del cliente fuera de alcance</span>';
    const clientDetailAction=clientLinkAllowed
      ? `<a class="btn ghost" href="${back}">Abrir ficha del cliente</a>`
      : '<div class="cfg-note" data-policy-client-scope-note="1">La póliza está disponible en tu alcance, pero la ficha del cliente no está autorizada o no figura en la lectura confirmada. No se han cambiado países, relaciones ni permisos.</div>';
    const scheduleDelta = receiptsReady && pb.total != null && pb.scheduleTotal != null ? pb.scheduleTotal - pb.total : null;
    const scheduleVariance=pb.documentaryVariance;
    const scheduleTolerance = scheduleVariance&&scheduleVariance.eligible?reconciliationTolerance(p):reconciliationTolerance();
    const scheduleNeedsReview=scheduleDelta!=null&&((scheduleVariance&&scheduleVariance.scopeApproved&&!scheduleVariance.eligible)||
      (!(scheduleVariance&&scheduleVariance.accepted)&&Math.abs(scheduleDelta)>scheduleTolerance));
    const canManage = canEditVehicle();
    const renewAction = renewalEligible(p) ? `<button class="btn primary" onclick="Orbit.policyVehicleReadModelV1199c.startRenewal('${esc(p.id)}')">🔄 Renovar</button>` : '';
    const endosoAction = Orbit.endorsements && Orbit.modules.cliente360 && typeof Orbit.modules.cliente360.endoso === 'function'
      ? '<button class="btn ghost" type="button" data-policy-endoso-request="1">📜 Solicitar endoso</button>' : '';
    const issuedEndosoAction = Orbit.endorsements && Orbit.endorsements.canManage && Orbit.endorsements.canManage() &&
      Orbit.modules.cliente360 && typeof Orbit.modules.cliente360.registrarEndosoEmitido === 'function'
      ? '<button class="btn ghost" type="button" data-policy-endoso-issued="1">Registrar endoso ya emitido</button>' : '';
    const cancellationAction = Orbit.policyReceipts && Orbit.policyReceipts.canRegisterEffectiveCancellation &&
      Orbit.policyReceipts.canRegisterEffectiveCancellation() && Orbit.modules.cliente360 &&
      typeof Orbit.modules.cliente360.registrarCancelacionEfectiva === 'function'
      ? '<button class="btn ghost" type="button" data-policy-cancellation-effective="1">Registrar cancelación efectiva</button>' : '';
    const cancellationRequest = '<button class="btn ghost" type="button" data-policy-cancellation-request="1">Solicitar cancelación</button>';
    const deleteAction = canManage ? `<button class="btn ghost" style="color:var(--danger,var(--red))" onclick="Orbit.policyVehicleReadModelV1199c.deletePolicy('${esc(p.id)}')">Eliminar</button>` : '';
    host.innerHTML = `<div class="page orbit-policy-fullpage" data-policy-fullpage="1" data-policy-context-vehicle="${esc(contextVehicleId||'')}">
      <div class="crumb" style="margin-bottom:14px"><a style="cursor:pointer;color:var(--red)" href="${clientLinkAllowed?back:'#/polizas'}">‹ ${clientLinkAllowed?esc(cli.nombre || 'Cliente 360'):'Pólizas'}</a> / Póliza ${esc(p.numero || '')}</div>
      <div class="card gi-policy-hero" style="overflow:hidden;margin-bottom:16px">
        <div style="padding:20px 22px;background:linear-gradient(120deg,var(--graph),#10141a);display:flex;align-items:flex-start;gap:18px;justify-content:space-between;flex-wrap:wrap">
          <div style="min-width:0;display:flex;gap:14px;align-items:flex-start"><div class="gi-hero-icon">📑</div><div><div class="muted" style="color:rgba(255,255,255,.7);font-size:11px;text-transform:uppercase;letter-spacing:.12em">Póliza · ${esc(p.tipoPoliza)}</div><h2 style="color:#fff;margin:4px 0 3px;font-family:var(--f-display);font-size:24px;overflow-wrap:anywhere">${esc(p.ramo || 'Póliza')} · ${esc(p.producto || p.subramo || 'Detalle')}</h2><div class="mono" style="color:rgba(255,255,255,.86)">${esc(p.numero || 'Número pendiente')} · ${esc(insurerName || 'Aseguradora pendiente')} · ${esc(fmtDate(p.vigenciaInicio))} → ${esc(fmtDate(p.vigenciaFin))}</div></div></div>
          <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">${badge(p.estado)}${renewAction}<button class="btn primary" onclick="Orbit.modules.cliente360.editarPoliza('${esc(p.id)}')">✏️ Editar póliza</button>${endosoAction}${issuedEndosoAction}${cancellationAction}${cancellationRequest}<button class="btn ghost" onclick="Orbit.ciclo&&Orbit.ciclo.solicitarGestion&&Orbit.ciclo.solicitarGestion('${esc(p.clienteId)}','${esc(p.id)}',false,{tipo:'Gestión de póliza',lista:'Gestiones Admin',origen:'Póliza'})">🗂 Gestión</button>${deleteAction}${clientAction}</div>
        </div>
      </div>
      ${versionContext}
      <div class="gi-detail-kpis">
        <div><span>💰 Prima total</span><b>${esc(moneyDetail(pb.total,cur))}</b></div>
        <div><span>🧾 Prima neta</span><b>${esc(moneyDetail(pb.net,cur))}</b></div>
        <div><span>📆 Vigencia</span><b>${esc(fmtDate(p.vigenciaFin))}</b></div>
        <div><span>📚 Recibos</span><b>${receiptsReady ? pb.receipts.length : '…'}</b></div>
      </div>
      <div class="orbit-detail-layout" style="display:grid;grid-template-columns:minmax(0,1.35fr) minmax(320px,.65fr);gap:16px;align-items:start">
        <div style="display:grid;gap:16px;min-width:0">
          ${section('📋 Datos de la póliza', grid([
            field('Cliente / asegurado', cli.nombre || p.aseguradoNombreFuente), field('Aseguradora', insurerName), field('Asesor', advisorName),
            field('N.º de póliza', p.numero, {mono:true}), field('Estado', p.estado), field('País / moneda', `${p.pais || cli.pais || '—'} · ${cur || '—'}`),
            field('Ramo', p.ramo), field('Subramo / producto', p.subramo || p.producto), field('Tipo de póliza', p.tipoPoliza),
            field('Inicio de vigencia', fmtDate(p.vigenciaInicio)), field('Fin de vigencia', fmtDate(p.vigenciaFin)), field('Renovación', renewabilityHtml(p), {html:true}),
            field('Suma asegurada', moneyDetail(p.sumaAsegurada, cur)), field('Concepto / riesgo', p.concepto), field('Calidad de información', vehiclesReady ? qualityBlock(p, vehicle) : '<span class="muted">Actualizando relaciones</span>', {html:true})
          ], 3))}
          ${p.fechaCancelacion || p.cancelacionDocumentoRef ? section('Cancelación efectiva', grid([
            field('Fecha efectiva',fmtDate(p.fechaCancelacion || p.cancellationDate)),
            field('Referencia de la aseguradora',p.referenciaCancelacion),
            field('Motivo',p.motivoCancelacion || p.cancellationReason),
            field('Documento emitido / soporte',p.cancelacionDocumentoRef)
          ],2)) : ''}
          ${section('💰 Prima y condiciones de pago', `<div class="gi-payment-overview">
            <div class="gi-payment-total"><span>Prima total de póliza</span><b>${esc(moneyDetail(pb.total,cur))}</b><small>Valor contractual de la vigencia</small></div>
            <div class="gi-payment-focus"><span>Prima neta</span><b>${esc(moneyDetail(pb.net,cur))}</b><small>Antes de cargos e impuestos</small></div>
            <div class="gi-payment-focus"><span>Calendario vigente</span><b>${receiptsReady ? esc(moneyDetail(pb.scheduleTotal,cur)) : 'Actualizando'}</b><small>${receiptsReady ? pb.receipts.length + ' recibo(s) proyectado(s)' : 'Confirmando calendario'}</small></div>
          </div>
          <div class="gi-payment-subtitle">Desglose de prima</div>
          <div class="orbit-premium-grid gi-premium-contract">${[
            ['Gastos de expedición', pb.expedition], ['Gastos financieros', pb.finance], ['Descuento / ajuste', pb.sourceAdjustment], ['Otros / asistencias', pb.other], ...(pb.taxable == null ? [] : [['Base imponible para IVA', pb.taxable]]), [ivaLabel, pb.iva], ['Cargo no gravado'+(p.cargoNoGravadoConcepto?' · '+p.cargoNoGravadoConcepto:''), pb.nonVat]
          ].map(([k,v])=>`<div class="gi-premium-row"><span>${esc(k)}</span><b>${esc(moneyDetail(v,cur))}</b></div>`).join('')}</div>
          ${p.cargoNoGravadoDocumentRef?`<div class="cfg-note">Documento del cargo no gravado: ${esc(p.cargoNoGravadoDocumentRef)}. No integra la base del IVA ni de la comisión sobre prima neta.</div>`:''}
          ${scheduleNeedsReview?`<div class="badge warn gi-schedule-delta">Diferencia póliza vs calendario: ${esc(moneyDetail(scheduleDelta,cur))} · ${scheduleVariance&&scheduleVariance.scopeApproved&&!scheduleVariance.eligible?'requiere validar identidad, moneda y secuencia del calendario':'supera tolerancia '+esc(moneyDetail(scheduleTolerance,cur))+' y requiere conciliación'}</div>`:''}
          ${scheduleVariance&&scheduleVariance.accepted&&scheduleVariance.differenceCents!==0?`<div class="cfg-note" data-documentary-rounding-variance="1">Variación póliza vs calendario: ${esc(moneyDetail(scheduleVariance.differenceAmount,cur))}, dentro de la tolerancia de ${esc(moneyDetail(0.05,cur))}. Se conservan ambos importes; cada recibo mantiene su obligación original.</div>`:''}
          <div class="gi-payment-subtitle">Condiciones de pago</div>
          <div class="gi-payment-conditions">${grid([
            field('Frecuencia', first(p.frecuencia, p.forma)), field('Forma de pago', p.formaPago), field('Conducto', p.conducto)
          ],3)}</div>`)}
          ${isVehiclePolicy(p) ? section('🚘 Riesgo asegurado / vehículo', vehiclesReady ? vehicleCard(vehicle, cur, p.id, p.clienteId) : '<div class="muted" data-policy-vehicle-loading="1">Actualizando vehículo y relaciones…</div>') : ''}
          ${section('🧾 Recibos y cartera', receiptsReady ? ((pb.shadowCount?'<div class="cfg-note" data-receipt-shadow-exclusion="1" style="margin-bottom:10px"><b>'+pb.shadowCount+' registro(s) legado(s) duplicado(s) excluido(s) del calendario activo.</b> Se conservan en histórico; no se borraron ni se usaron para recalcular la prima.</div>':'')+receiptRows(p.id, cur)) : '<div class="muted" data-policy-receipts-loading="1">Actualizando calendario y cartera…</div>')}
        </div>
        <div style="display:grid;gap:16px;min-width:0">
          ${section('📌 Resumen', `<div style="display:grid;gap:10px">${field('Prima total', moneyDetail(pb.total,cur))}${field('Vigencia', `${fmtDate(p.vigenciaInicio)} → ${fmtDate(p.vigenciaFin)}`)}${field('Forma de pago', p.formaPago)}${field('Estado', p.estado)}</div>`)}
          ${section('🕘 Historial y endosos', (p.historial || []).length ? `<div style="display:grid;gap:10px">${(p.historial || []).slice().reverse().map(e=>`<div style="border-left:2px solid var(--line);padding-left:10px"><b>${esc(first(e.t,e.tipo,'Actualización'))}</b><div class="muted" style="font-size:12px">${esc(fmtDate(e.fecha))}${e.d?' · '+esc(e.d):''}</div></div>`).join('')}</div>` : '<div class="muted">Sin movimientos adicionales registrados.</div>')}
          ${section('⚡ Acciones', `<div style="display:grid;gap:8px">${clientDetailAction}${vehicle ? `<a class="btn ghost" href="#/cliente360?c=${encodeURIComponent(p.clienteId)}&v=${encodeURIComponent(vehicle.id)}">Ver vehículo completo</a>` : ''}</div>`)}
        </div>
      </div>
    </div>`;
    const effectiveCancellation = host.querySelector('[data-policy-cancellation-effective]');
    if (effectiveCancellation) effectiveCancellation.addEventListener('click', () => Orbit.modules.cliente360.registrarCancelacionEfectiva(p.id));
    const requestCancellation = host.querySelector('[data-policy-cancellation-request]');
    if (requestCancellation) requestCancellation.addEventListener('click', () => {
      if (Orbit.ciclo && typeof Orbit.ciclo.solicitarGestion === 'function')
        Orbit.ciclo.solicitarGestion(p.clienteId,p.id,false,{tipo:'Solicitud de cancelación',lista:'Gestiones Admin',origen:'Póliza'});
    });
    const requestEndoso = host.querySelector('[data-policy-endoso-request]');
    if (requestEndoso) requestEndoso.addEventListener('click', () => Orbit.modules.cliente360.endoso(p.id));
    const issuedEndoso = host.querySelector('[data-policy-endoso-issued]');
    if (issuedEndoso) issuedEndoso.addEventListener('click', () => Orbit.modules.cliente360.registrarEndosoEmitido(p.id));
  }

  function renderVehiclePage(host, vehicleId) {
    applyVisualAliasesInPlace();
    ensureDetailCollections(['vehiculos','clientes','polizas']);
    const v0 = S().get('vehiculos', vehicleId);
    if (!v0) { host.innerHTML = '<div class="page"><div class="card pad">Vehículo no disponible.</div></div>'; return; }
    const v = vehicleVisual(v0), p = policyVisual(S().get('polizas', v.polizaId) || {}), rawClient=S().get('clientes', v.clienteId), cli = rawClient || {}, asg = S().get('aseguradoras', v.aseguradoraId || p.aseguradoraId) || {};
    if (!rawClient && !collectionConfirmed('clientes')) {
      host.innerHTML = '<div class="page" data-vehicle-detail-loading="client"><div class="card pad">Confirmando el alcance del cliente y las relaciones del vehículo…</div></div>';
      return;
    }
    const cur = p.moneda || cli.moneda || '';
    const back = `#/cliente360?c=${encodeURIComponent(v.clienteId)}&t=vehiculos`;
    const clientLinkAllowed=canOpenClientRecord(rawClient);
    const vehicleClientAction=clientLinkAllowed
      ? `<a class="btn ghost" href="${back}">👤 Cliente 360</a>`
      : '<span class="badge neutral" data-vehicle-client-unavailable="1">Ficha del cliente fuera de alcance</span>';
    host.innerHTML = `<div class="page orbit-vehicle-fullpage" data-vehicle-fullpage="1">
      <div class="crumb" style="margin-bottom:14px"><a href="${clientLinkAllowed?back:'#/polizas'}" style="color:var(--red)">‹ ${clientLinkAllowed?esc(cli.nombre || 'Cliente 360'):'Pólizas'}</a> / Vehículo</div>
      <div class="card gi-vehicle-hero" style="overflow:hidden;margin-bottom:16px"><div style="padding:20px 22px;background:linear-gradient(120deg,#1f3a5f,#142840);display:flex;justify-content:space-between;gap:16px;align-items:flex-start;flex-wrap:wrap"><div style="display:flex;gap:14px;align-items:flex-start"><div class="gi-hero-icon">🚘</div><div><div style="color:rgba(255,255,255,.68);text-transform:uppercase;letter-spacing:.12em;font-size:11px">Vehículo asegurado</div><h2 style="color:#fff;margin:4px 0;font-family:var(--f-display)">${esc(shown(v.marca))} ${esc(shown(v.linea))} ${esc(shown(v.anio))}</h2><div class="mono" style="color:rgba(255,255,255,.85)">${esc(shown(v.placa))}${p.numero?' · póliza '+esc(p.numero):''}</div></div></div><div style="display:flex;gap:8px;flex-wrap:wrap">${canEditVehicle() ? `<button class="btn primary" onclick="Orbit.modules.cliente360.editarVehiculo('${esc(v.id)}')">✏️ Editar vehículo</button><button class="btn ghost" style="color:var(--danger,var(--red))" onclick="Orbit.policyVehicleReadModelV1199c.deleteVehicle('${esc(v.id)}')">Eliminar</button>` : ''}${vehicleClientAction}</div></div></div>
      <div class="orbit-detail-layout" style="display:grid;grid-template-columns:minmax(0,1.25fr) minmax(300px,.75fr);gap:16px;align-items:start">
        ${section('🚘 Detalle completo del vehículo', vehicleCard(v, cur, v.polizaId, v.clienteId))}
        <div style="display:grid;gap:16px">${section('📑 Póliza vinculada', grid([field('Póliza', p.numero || '—',{mono:true}),field('Aseguradora',asg.nombre || asg.displayName || p.aseguradoraNombreVerificado || '—'),field('Estado',p.estado || '—'),field('Vigencia',`${fmtDate(p.vigenciaInicio)} → ${fmtDate(p.vigenciaFin)}`),field('Prima total',moneyDetail(first(p.primaTotal,p.prima),cur)),field('Suma asegurada',moneyDetail(first(v.sumaAsegurada,p.sumaAsegurada),cur))],2)+`<div style="margin-top:12px;display:flex;gap:8px;flex-wrap:wrap"><a class="btn primary" href="#/cliente360?c=${encodeURIComponent(v.clienteId)}&p=${encodeURIComponent(v.polizaId)}&v=${encodeURIComponent(v.id)}">Abrir póliza completa</a>${canEditVehicle() ? `<button class="btn ghost" onclick="Orbit.modules.cliente360.editarVehiculo('${esc(v.id)}')">Editar vehículo</button>` : ''}</div>`)}</div>
      </div>
    </div>`;
  }

  function startRenewal(policyId) {
    const p = S().get('polizas', policyId);
    if (!p) return;
    if (!renewalEligible(p)) {
      try { U.toast('La acción Renovar se habilita para pólizas renovables dentro de 0–45 días del vencimiento.'); } catch (e) {}
      return;
    }
    const renewals = Orbit.modules && Orbit.modules.renovaciones;
    // Use the approved request-or-firm decision also from the full policy page.
    // Opening this choice must not silently create a proposals management.
    if (renewals && typeof renewals.registrarAceptacion === 'function') return renewals.registrarAceptacion(policyId);
    if (renewals && typeof renewals.solicitarPropuestas === 'function') return renewals.solicitarPropuestas(policyId);
    if (Orbit.ciclo && typeof Orbit.ciclo.managementCreateModal === 'function') {
      return Orbit.ciclo.managementCreateModal({
        clienteId: p.clienteId,
        polizaId: p.id,
        tipo: 'Solicitar condiciones de renovación',
        titulo: 'Renovación · ' + (p.numero || p.id),
        lista: 'Renovaciones / Modif.',
        prioridad: daysUntil(p.vigenciaFin) <= 15 ? 'Alta' : 'Media',
        asesorId: p.asesorId,
        aseguradoraId: p.aseguradoraId,
        vence: p.vigenciaFin,
        proximaAccion: 'Operaciones: solicitar condiciones/propuestas de renovación',
        origen: 'Póliza'
      });
    }
    location.hash = '#/renovaciones';
  }

  async function deletePolicy(policyId) {
    const p = S().get('polizas', policyId); if (!p || !Orbit.recordDelete) return;
    try {
      const result = await Orbit.recordDelete.remove('polizas', policyId, { label: p.numero || policyId });
      if (result && result.ok) { invalidate(); location.hash = '#/cliente360?c=' + encodeURIComponent(p.clienteId) + '&t=polizas'; }
    } catch (error) { try { U.toast('No fue posible confirmar la eliminación de la póliza.'); } catch (e) {} }
  }

  async function deleteVehicle(vehicleId) {
    const v = S().get('vehiculos', vehicleId); if (!v || !Orbit.recordDelete) return;
    const label = [v.marca, v.linea, v.placa].filter(Boolean).join(' · ') || vehicleId;
    try {
      const result = await Orbit.recordDelete.remove('vehiculos', vehicleId, { label });
      if (result && result.ok) { invalidate(); location.hash = '#/cliente360?c=' + encodeURIComponent(v.clienteId) + '&t=vehiculos'; }
    } catch (error) { try { U.toast('No fue posible confirmar la eliminación del vehículo.'); } catch (e) {} }
  }

  function patchClientPremiumLabels() {
    const root=document.getElementById('host'); if(!root) return;
    root.querySelectorAll('.fh-kpi-lab').forEach(el=>{ if(safe(el.textContent)==='Prima anual') el.textContent='Prima total anual vigente'; });
  }

  function installClient360Owner() {
    const mod = Orbit.modules.cliente360;
    if (!mod || mod.__fullpageOwnerV1199c) return false;
    const originalRender = typeof mod.render === 'function' ? mod.render.bind(mod) : null;
    const originalVerPoliza = typeof mod.verPoliza === 'function' ? mod.verPoliza.bind(mod) : null;
    const originalVerVehiculo = typeof mod.verVehiculo === 'function' ? mod.verVehiculo.bind(mod) : null;
    if (!originalRender) return false;
    mod.render = function (host) {
      applyVisualAliasesInPlace();
      const params = (Orbit.route && Orbit.route.params) || {};
      if (params.p) {
        ensurePolicyDetailCollections();
        const state=directDetailReadiness('polizas');
        if (state!=='unavailable' && S().get('polizas', params.p)) renderPolicyPage(host, params.p, params.v || '');
        else renderDirectDetailUnavailable(host, 'policy', state);
        return;
      }
      if (params.v) {
        ensureDetailCollections(['vehiculos','clientes','polizas']);
        const state=directDetailReadiness('vehiculos');
        if (state!=='unavailable' && S().get('vehiculos', params.v)) renderVehiclePage(host, params.v);
        else renderDirectDetailUnavailable(host, 'vehicle', state);
        return;
      }
      const out=originalRender(host);
      setTimeout(()=>{ patchLegacyCards(); patchClientPremiumLabels(); },0);
      return out;
    };
    mod.verPoliza = function (id) {
      const p = S().get('polizas', id);
      if (!p) return originalVerPoliza ? originalVerPoliza(id) : undefined;
      location.hash = `#/cliente360?c=${encodeURIComponent(p.clienteId)}&p=${encodeURIComponent(id)}`;
    };
    mod.verVehiculo = function (id) {
      const v = S().get('vehiculos', id);
      if (!v) return originalVerVehiculo ? originalVerVehiculo(id) : undefined;
      location.hash = `#/cliente360?c=${encodeURIComponent(v.clienteId)}&v=${encodeURIComponent(id)}`;
    };
    mod.__fullpageOwnerV1199c = { originalRender, originalVerPoliza, originalVerVehiculo, fullPagePolicy: true, fullPageVehicle: true, noReadModal: true };
    return true;
  }

  function patchLegacyCards() {
    applyVisualAliasesInPlace();
    // Cliente 360 already owns contextual vehicle actions; do not duplicate them per policy card.
    patchClientPremiumLabels();
  }

  function installCobroGuard() {
    const cob = Orbit.modules.cobros;
    if (!cob || typeof cob.detalle !== 'function' || cob.__detailGuardV1199b) return false;
    const original = cob.detalle.bind(cob);
    cob.detalle = function (id) {
      const out = original(id);
      setTimeout(() => {
        const back = document.getElementById('cob-det');
        if (!back) return;
        back.classList.add('gi-receipt-detail');
        const val = back.querySelector('#cd-val');
        if (!val) return;
        const next = val.cloneNode(true);
        val.replaceWith(next);
        next.addEventListener('click', () => { back.remove(); cob.validarReporte(id); });
      }, 0);
      return out;
    };
    cob.__detailGuardV1199b = { original };
    return true;
  }

  function injectResponsiveContract() {
    if (document.getElementById('orbit-policy-vehicle-responsive-v1199c')) return;
    const style = document.createElement('style');
    style.id = 'orbit-policy-vehicle-responsive-v1199c';
    style.textContent = [
      '.gi-policy-hero,.gi-vehicle-hero{border:1px solid #e7e2de!important;border-radius:20px!important;box-shadow:0 10px 34px rgba(24,28,34,.08)!important}',
      '.gi-policy-hero>div:first-child,.gi-vehicle-hero>div:first-child{background:linear-gradient(135deg,#fff8f8 0%,#f6f3ef 58%,#f2f6fb 100%)!important;color:var(--ink)!important}',
      '.gi-policy-hero h2,.gi-vehicle-hero h2{color:var(--ink)!important;letter-spacing:-.02em}',
      '.gi-policy-hero .muted,.gi-policy-hero .mono,.gi-vehicle-hero .mono,.gi-vehicle-hero>div:first-child>div>div:first-child{color:var(--ink-3)!important}',
      '.gi-policy-hero .btn.ghost,.gi-vehicle-hero .btn.ghost{color:var(--ink)!important;border-color:#ddd7d2!important;background:#fff!important}',
      '.gi-hero-icon{width:48px;height:48px;border-radius:15px;display:grid;place-items:center;background:#fff;border:1px solid #eadfe1;box-shadow:0 6px 18px rgba(197,22,46,.08);font-size:23px;flex:0 0 auto}',
      '.gi-detail-kpis{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px;margin:-4px 0 16px}',
      '.gi-detail-kpis>div{position:relative;padding:13px 15px;border:1px solid #e8e3de;border-radius:15px;background:#fff;box-shadow:0 5px 18px rgba(24,28,34,.04)}',
      '.gi-detail-kpis>div:before{content:"";position:absolute;left:0;top:13px;bottom:13px;width:3px;border-radius:4px;background:var(--red)}',
      '.gi-detail-kpis span{display:block;font-size:10.5px;text-transform:uppercase;letter-spacing:.055em;color:var(--ink-3);font-weight:700}',
      '.gi-detail-kpis b{display:block;margin-top:5px;font-size:17px;font-family:var(--f-display)}',
      '.gi-payment-overview{display:grid;grid-template-columns:1.2fr 1fr 1fr;gap:10px;margin-bottom:16px}',
      '.gi-payment-total,.gi-payment-focus{border:1px solid #e7e2de;border-radius:14px;padding:14px 15px;background:#faf8f5;min-width:0}',
      '.gi-payment-total{background:#fff5f6;border-color:#efc9cf;box-shadow:inset 4px 0 0 var(--red)}',
      '.gi-payment-overview span{display:block;font-size:10.5px;text-transform:uppercase;letter-spacing:.055em;color:var(--ink-3);font-weight:800}',
      '.gi-payment-overview b{display:block;margin-top:6px;font-family:var(--f-display);font-size:21px;line-height:1.15}',
      '.gi-payment-total b{font-size:24px;color:var(--red)}',
      '.gi-payment-overview small{display:block;margin-top:5px;color:var(--ink-3);font-size:11.5px;line-height:1.35}',
      '.gi-payment-subtitle{font-family:var(--f-display);font-size:13.5px;font-weight:800;color:var(--ink);margin:15px 0 8px;padding-top:12px;border-top:1px solid var(--line)}',
      '.gi-payment-conditions{background:#f8f6f3;border:1px solid #ebe6e1;border-radius:14px;padding:12px 14px}',
      '.orbit-policy-fullpage section.card,.orbit-vehicle-fullpage section.card{border-radius:17px!important;border:1px solid #e9e4df!important;box-shadow:0 4px 18px rgba(24,28,34,.035)!important;background:#fff!important}',
      '.orbit-policy-fullpage .tbl thead th{background:#f8f6f3;color:#555d66;font-size:10.5px;letter-spacing:.055em;text-transform:uppercase}',
      '.orbit-policy-fullpage .tbl tbody tr:hover{background:#fff8f8}',
      '.gi-integrity-warning{display:flex;justify-content:space-between;gap:14px;align-items:center;padding:14px;border:1px solid #edd7b5;border-radius:14px;background:#fff9ef}',
      '.gi-integrity-warning b{display:block;color:#805315}.gi-integrity-warning span{display:block;color:var(--ink-3);font-size:12px;margin-top:3px}',
      '#cob-det.gi-receipt-detail>.card{border-radius:20px!important;border:1px solid #e8e3de!important;box-shadow:0 22px 65px rgba(24,28,34,.18)!important;overflow:hidden}',
      '#cob-det.gi-receipt-detail>.card>div:first-child{background:linear-gradient(135deg,#fff8f8,#f6f3ef)!important;border-bottom:1px solid #e8e3de}',
      '#cob-det.gi-receipt-detail>.card>div:first-child .crumb,#cob-det.gi-receipt-detail>.card>div:first-child b,#cob-det.gi-receipt-detail>.card>div:first-child .mono{color:var(--ink)!important}',
      '#cob-det.gi-receipt-detail #cd-x{background:#fff!important;border-color:#ddd7d2!important;color:var(--ink)!important}',
      '#cob-det.gi-receipt-detail .vp-grid{background:#faf8f5;border-radius:14px;padding:12px}',
      '@media(max-width:1050px){.orbit-detail-layout{grid-template-columns:1fr!important}.orbit-detail-grid{grid-template-columns:repeat(2,minmax(0,1fr))!important}.gi-detail-kpis{grid-template-columns:repeat(2,minmax(0,1fr))}.gi-payment-overview{grid-template-columns:1fr 1fr}.gi-payment-total{grid-column:1/-1}}',
      '@media(max-width:680px){.orbit-detail-grid,.orbit-premium-grid,.gi-detail-kpis,.gi-payment-overview{grid-template-columns:1fr!important}.gi-payment-total{grid-column:auto}.orbit-policy-fullpage h2,.orbit-vehicle-fullpage h2{font-size:20px!important}.fichahdr h2{font-size:20px!important;line-height:1.15}.vp-head{position:relative}.page{padding-left:12px!important;padding-right:12px!important}.gi-integrity-warning{align-items:flex-start;flex-direction:column}}'
    ].join('');
    document.head.appendChild(style);
  }

  function install() {
    applyVisualAliasesInPlace();
    installClient360Owner();
    installCobroGuard();
    injectResponsiveContract();
    setTimeout(()=>{patchLegacyCards();patchClientPremiumLabels();}, 0);
  }

  window.addEventListener('hashchange', () => setTimeout(() => { install(); patchLegacyCards(); }, 0));
  window.addEventListener('orbit:store:emit', () => { invalidate(); setTimeout(() => { applyVisualAliasesInPlace(); patchLegacyCards(); }, 0); });
  document.addEventListener('orbit:store', () => { invalidate(); });
  document.addEventListener('orbit:session', () => setTimeout(install, 0));

  Orbit.policyVehicleReadModelV1199c = {
    version: '20260731.1', ownerRevision:'20260731.4-human-visual',
    policyVisual, vehicleVisual, rebuildIndexes, invalidate, numberOrNull, moneyDetail, policyCompleteness, isVehiclePolicy, receiptSchedule, financialIntegrityBatch, premiumBreakdown, reconciliationTolerance, documentaryScheduleVariance, openVehicleLinker, vehicleCandidates, renewalEligible, startRenewal, deletePolicy, deleteVehicle,
    fullPagePolicy: true, fullPageVehicle: true,
    indexedClientSummary: true,
    writesStore: false,
    writesBackend: false,
    canonicalVisualAliasesOnly: true,
    preventsUndefinedNaN: true
  };

  install();
})();

