/* ============================================================
   Orbit 360 · Módulo CRM · Cliente 360  (NÚCLEO — base de oro)
   El "cerebro" del cliente: todo en un lugar, con desglose por
   póliza, cobro, renovación, comisión e historial.
   Master-detail. Deep-link: #/cliente360?c=cliID
   ============================================================ */
window.Orbit = window.Orbit || {};
Orbit.modules = Orbit.modules || {};
Orbit.modules.cliente360 = (function () {
  const U = Orbit.ui, q = Orbit.q, S = () => Orbit.store;
  // UAT2: render-only alias of existing canonical person/entity values.
  // Do not alter Firestore, identity, filter scope or policy ownership.
  function tipoClienteVisible(value) {
    const raw=String(value==null?'':value).trim();
    const key=raw.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase()
      .replace(/[_-]+/g,' ').replace(/\s+/g,' ');
    if(['natural','persona','persona natural','persona fisica'].includes(key))return 'Persona';
    if(['juridica','juridico','persona juridica','empresa','sociedad'].includes(key))return 'Empresa';
    return raw;
  }
  const esRenovable = p => {
    if (!p || !['vigente','porrenovar'].includes(String(p.estado || '').trim().toLowerCase().replace(/\s+/g,''))) return false;
    const lifecycle = Orbit.renewalLifecycle && typeof Orbit.renewalLifecycle.evaluate === 'function'
      ? Orbit.renewalLifecycle.evaluate(p) : null;
    if (lifecycle) return !lifecycle.terminal && ![
      'LINEAGE_CONFLICTO', 'SUCESORA_DE_FUENTE_PENDIENTE_ENLACE',
      'RENOVADA_DECLARADA_SIN_SUCESORA_VERIFICADA'
    ].includes(lifecycle.reason);
    const outcome = String(p.renovacionEstado || '').trim().toLowerCase().replace(/[\s_-]+/g,'');
    return !p.renovadaPor && !['renovada','norenovada','cerrada','cancelada'].includes(outcome);
  };
  const esVigente = p => p && ['Vigente','Por renovar'].includes(q.policyDisplayStatus(p));
  const policyTotal = p => U.finiteNumber(p && p.primaTotal);

  // B4-003 UAT4: reconcile authorized policy scope against visible clients.
  function visiblePolicyGap(source, ids, role, country, hasFilters) {
    const r=String(role||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
    if(!['direccion','superadmin','admintenant'].includes(r)||country!=='TODOS'||hasFilters)return null;
    const total=Array.isArray(source)?source:[];
    const unmatched=total.filter(p=>p&&!ids.has(String(p.clienteId||'')));
    const active=unmatched.filter(esRenovable),currency={};
    active.forEach(p=>{
      const n=p.primaNeta!=null?p.primaNeta:p.prima;
      if(n==null||String(n).trim()==='')return;
      const val=Number(n);if(!Number.isFinite(val))return;
      const cur=String(p.moneda||p.divisa||'SIN_MONEDA');
      currency[cur]=(currency[cur]||0)+val;
    });
    return {total:total.length,unmatched:unmatched.length,active:active.length,currency};
  }

  const renovabilidad = p => {
    if (!p || !Object.prototype.hasOwnProperty.call(p, 'renovable') || p.renovable == null || String(p.renovable).trim() === '') return 'UNKNOWN';
    if (p.renovable === true || ['true', 'si', 'sí', 'renovable'].includes(String(p.renovable).trim().toLowerCase())) return 'YES';
    if (p.renovable === false || ['false', 'no', 'no renovable'].includes(String(p.renovable).trim().toLowerCase())) return 'NO';
    return 'UNKNOWN';
  };

  let host;
  let filtros = { q: '', pais: '', tipo: '', asesor: '', seg: '' };
  let tab = 'resumen';
  let shownCid = null; // cliente actualmente abierto (para resetear pestaña al cambiar)
  let pendingRouteHydration = null;
  function waitForRoutedClient(cid) {
    const id=String(cid||'').trim(); if(!id) return false;
    if(pendingRouteHydration&&pendingRouteHydration.cid===id) return true;
    if(pendingRouteHydration&&pendingRouteHydration.off){try{pendingRouteHydration.off();}catch(_){}}
    const state={cid:id,tries:0,off:null,timer:null}; pendingRouteHydration=state;
    const finish=()=>{if(state.off){try{state.off();}catch(_){}state.off=null;}if(state.timer){clearInterval(state.timer);state.timer=null;}if(pendingRouteHydration===state)pendingRouteHydration=null;};
    const retry=()=>{
      state.tries+=1;
      const p=(Orbit.route&&Orbit.route.params)||{};
      if(String(p.c||'').trim()!==id){finish();return;}
      if(S().get('clientes',id)){finish();try{render(host);}catch(_){}return;}
      if(state.tries>=80)finish();
    };
    try{if(S()&&typeof S()._ensureCollections==='function')S()._ensureCollections(['clientes','polizas','recibosEsperados','carteraPrimas','cobros']);}catch(_){}
    try{if(S()&&typeof S().on==='function')state.off=S().on('*',()=>retry());}catch(_){}
    state.timer=setInterval(retry,250); retry(); return true;
  }
  const receiptReturnSummaryCache = new Map();
  const RECEIPT_RETURN_DEPS = ['clientes','polizas','cobros','recibosEsperados','carteraPrimas','comisiones','asesores'];
  function receiptReturnReady() {
    try { const store=S(),ps=store&&store._productStatus?store._productStatus():{},confirmed=[].concat(ps.serverConfirmedCollections||[]); return RECEIPT_RETURN_DEPS.every(name=>confirmed.includes(name)); }
    catch(_) { return true; }
  }
  function prepareReceiptReturn(cid) {
    const id=String(cid||'').trim(); if(!id||receiptReturnSummaryCache.has(id)) return false;
    const store=S();
    try { if(store&&typeof store._ensureCollections==='function') store._ensureCollections(RECEIPT_RETURN_DEPS); } catch(_) {}
    const run=()=>{try{if(!receiptReturnReady())return false;const r=q.clienteResumen(id);if(r&&r.cli)receiptReturnSummaryCache.set(id,r);return true;}catch(_){return false;}};
    if(run()) return true;
    if(store&&typeof store.on==='function'){let off=null;off=store.on('*',()=>{if(run()&&off){off();off=null;}});}
    return true;
  }
  function summaryForDetail(cid) {
    const id=String(cid||'').trim();
    if(tab==='recibos'&&receiptReturnSummaryCache.has(id)){const r=receiptReturnSummaryCache.get(id);receiptReturnSummaryCache.delete(id);return r;}
    return q.clienteResumen(cid);
  }
  try{document.addEventListener('orbit:store',e=>{const c=e&&e.detail&&e.detail.collection||'';if(['clientes','polizas','recibosEsperados','carteraPrimas','cobros','comisiones','*'].includes(c))receiptReturnSummaryCache.clear();});document.addEventListener('orbit:session',()=>receiptReturnSummaryCache.clear());}catch(_){};
  const LIST_PAGE_SIZE = 40;
  let listPage = 1;
  let listRenderSeq = 0;
  let listWaitingForReady = false;
  let listReadyTimer = null;
  let advisorListRefreshTimer = null;
  const perfNow = () => (typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now());
  function dataReadiness(names) {
    const store = S();
    if (!store || store.__productReadOnlyP0 !== true || typeof store._productStatus !== 'function') return 'ready';
    const ps = store._productStatus() || {}, confirmed = [].concat(ps.serverConfirmedCollections || []), denied = [].concat(ps.deniedCollections || []), errors = ps.snapshotErrors || {};
    if (names.some(name => denied.includes(name) || !!errors[name])) return 'unavailable';
    return names.every(name => confirmed.includes(name)) ? 'ready' : 'pending';
  }
  function ensureDataCollections(names) { try { const store=S(); if(store&&typeof store._ensureCollections==='function') store._ensureCollections(names); } catch (_) {} }
  const DETAIL_DATA_DEPS = ['clientes','polizas','recibosEsperados','carteraPrimas','cobros','comisiones','asesores','gestiones'];
  function clientListDataReady() {
    const store = S();
    const projectionReady = !!(Orbit.clientProjection && typeof Orbit.clientProjection.withReadBatch === 'function');
    if (!projectionReady) return false;
    if (!store || store.__productReadOnlyP0 !== true || typeof store._productStatus !== 'function') return true;
    const ps = store._productStatus() || {};
    const confirmed = ps.serverConfirmedCollections || [];
    return ['clientes'].every(name => confirmed.includes(name));
  }
  function scheduleClientListReadyRender(delay) {
    if (!listWaitingForReady || listReadyTimer) return;
    listReadyTimer = setTimeout(() => {
      listReadyTimer = null;
      if (!listWaitingForReady || shownCid || !host || !clientListDataReady()) return;
      lista();
    }, Math.max(0, Number(delay) || 0));
  }
  function renderClientListLoading() {
    host.innerHTML = `<div class="page">${Orbit.kit.bannerFor('cliente360', '')}<div class="card pad" data-c360-authoritative-loading="1"><b>Cargando cartera de clientes…</b><div class="muted" style="margin-top:5px">Confirmando clientes y pólizas. Los indicadores financieros se completan en segundo plano sin bloquear la lista.</div></div></div>`;
  }
  function ensureClientNameCaseStyle() {
    if (document.getElementById('c360-client-name-case-style')) return;
    const style = document.createElement('style');
    style.id = 'c360-client-name-case-style';
    style.textContent = '.c360-client-name,#crm-kpi-v1198 [data-client] b{text-transform:uppercase;}';
    document.head.appendChild(style);
  }
  // visibilidad por rol (la comisión de empresa es interna/configurable)
  const ROLE = () => (Orbit.session && Orbit.session.rol && Orbit.session.rol()) || (Orbit.auth && Orbit.auth.user() && Orbit.auth.user().rol) || 'Dirección';
  const ROLE_NORM = () => String(ROLE()||'').trim().normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,'_');
  const advisorRole = () => ['asesor','asesora','asesor_sr','asesora_sr','asesor_jr','asesora_jr','comercial'].includes(ROLE_NORM());
  const verEmpresa = () => ['Dirección', 'Admin', 'Finanzas'].includes(ROLE());
  function sourceCurrencyTotals(rows, amountOf, currencyOf) {
    const totals = {};
    (rows || []).forEach(row => {
      const raw = amountOf(row);
      if (raw == null || String(raw).trim() === '') return;
      const n = U.finiteNumber(raw);
      if (n == null) return;
      const cur = String(currencyOf(row) || 'SIN_MONEDA').trim().toUpperCase() || 'SIN_MONEDA';
      totals[cur] = (totals[cur] || 0) + n;
    });
    return totals;
  }
  function currencyTotalsHtml(totals, short) {
    const pairs = Object.entries(totals || {}).sort(([a], [b]) => a.localeCompare(b));
    if (!pairs.length) return '<span class="muted">Sin importes confirmados</span>';
    return pairs.map(([cur, value]) => '<span data-c360-currency="' + U.esc(cur) + '" style="display:block">' +
      (cur === 'SIN_MONEDA' ? 'Moneda por validar · ' + Number(value).toLocaleString('es-GT') :
        (short ? U.moneyShort(value, cur) : U.money(value, cur)) + ' ' + U.esc(cur)) + '</span>').join('');
  }
  function summaryMoney(r, key, short) {
    const html = currencyTotalsHtml(r && r.porMoneda && r.porMoneda[key], short);
    const unknown = key === 'vencido' ? Number(r && r.carteraVencidaSinMonto || 0) : 0;
    return html + (unknown ? '<span class="badge warn" data-c360-overdue-unverified="' + unknown + '" style="display:block;margin-top:3px">' + unknown + ' obligación(es) con importe o moneda por validar</span>' : '');
  }
  // Estado de validación del cobro (coherente con Cobros): reportado ≠ aplicado
  function cobBadge(c) {
    let e, tone;
    if (c.estado === 'Pagado') { e = c.conciliado ? 'Conciliado' : 'Pagado (por conciliar)'; tone = 'ok'; }
    else if (c.validadoReporte && (c.estado === 'Pendiente' || c.estado === 'Vencido')) { e = 'Validada (por confirmar)'; tone = 'ok'; }
    else if (c.requiereValidacion) { e = 'Requiere validación'; tone = 'warn'; }
    else if (c.estado === 'Bloqueado') { e = 'Bloqueado'; tone = 'danger'; }
    else if (c.reportado && (c.estado === 'Pendiente' || c.estado === 'Vencido')) { e = c.enRevision ? 'En revisión' : 'Reportado por cliente'; tone = 'info'; }
    else if (c.estado === 'Vencido') { e = 'Vencido'; tone = 'danger'; }
    else { e = c.estado || 'Pendiente'; tone = 'warn'; }
    return '<span class="badge ' + tone + '">' + e + '</span>';
  }

  const TABS = ['resumen', 'polizas', 'vehiculos', 'cobros', 'recibos', 'gestiones', 'renovaciones', 'siniestros', 'documentos', 'comisiones', 'correos', 'historial'];
  window.addEventListener('orbit:store:emit', event => {
    if (!listWaitingForReady) return;
    const collection = event && event.detail && event.detail.collection;
    if (!collection || ['*','clientes','polizas','carteraPrimas','cobros','asesores'].includes(collection)) scheduleClientListReadyRender(0);
  });
  // C360's client scope may forbid reading Equipo. The authorized policy
  // projection already carries verified adviser labels; repaint when it arrives
  // rather than leaving an entire Operativo table with permanent dashes.
  window.addEventListener('orbit:store:emit', event => {
    const collection = event && event.detail && event.detail.collection;
    if (!['polizas','asesores'].includes(collection) || listWaitingForReady || shownCid ||
        !host || !host.isConnected || !host.querySelector ||
        !host.querySelector('[data-c360-list-ready]') || advisorListRefreshTimer) return;
    advisorListRefreshTimer = setTimeout(() => {
      advisorListRefreshTimer = null;
      if (!shownCid && host && host.isConnected && /^#\/cliente360(?:[?\/]|$)/.test(location.hash || '')) lista();
    }, 120);
  });
  // Refresh the visible client panel when canonical Ops records arrive or change.
  let managementRefreshTimer=null;
  window.addEventListener('orbit:store:emit',event=>{
    const collection=event&&event.detail&&event.detail.collection;
    if(!['gestiones','actividades','negocios'].includes(collection)||!shownCid||!host||!host.isConnected||managementRefreshTimer)return;
    if(!['resumen','gestiones','historial'].includes(tab))return;
    managementRefreshTimer=setTimeout(()=>{
      managementRefreshTimer=null;
      if(shownCid&&host&&host.isConnected&&document.getElementById('c360-body')){
        try{renderTab(shownCid,summaryForDetail(shownCid));}catch(_){}
      }
    },120);
  });
  window.addEventListener('orbit:lab:canonical-view-hydrated', () => scheduleClientListReadyRender(0));

  // ---------- entry ----------
  function render(h) {
    host = h;
    ensureClientNameCaseStyle();
    const p = (Orbit.route && Orbit.route.params) || {};
    const cid = p.c || null;
    const requested = cid && S().get('clientes', cid);
    if (requested && !clientInCurrentCountry(requested)) {
      shownCid = null;
      tab = 'resumen';
      host.innerHTML = '<div class="page"><div class="card pad">El expediente está fuera del país seleccionado. <a href="#/cliente360">Volver a Clientes 360</a></div></div>';
      return;
    }
    if (cid) ensureDataCollections(DETAIL_DATA_DEPS);
    if (requested) {
      if (requested && String(requested.mergedIntoClientId || '').trim()) {
        const canonicalId = String(requested.mergedIntoClientId || '').trim();
        if (S().get('clientes', canonicalId)) {
          location.hash = '#/cliente360?c=' + encodeURIComponent(canonicalId) + (p.t ? '&t=' + encodeURIComponent(p.t) : '');
          return;
        }
      }
      // al abrir un cliente distinto, o llegar con pestaña explícita, fijar la pestaña
      if (p.t && TABS.includes(p.t)) tab = p.t;
      else if (cid !== shownCid) tab = 'resumen';
      shownCid = cid;
      detalle(cid);
    } else if (cid) {
      shownCid = null;
      host.innerHTML = '<div class="page"><div class="card pad" data-c360-route-loading="1"><b>Cargando cliente…</b><div class="muted" style="margin-top:5px">Estamos preparando el expediente solicitado.</div></div></div>';
      waitForRoutedClient(cid);
    } else {
      shownCid = null;
      lista();
    }
  }

  /* =========================================================
     LISTA (cartera de clientes)
     ========================================================= */
  function clientInCurrentCountry(client) {
    const selected = String(Orbit.pais || 'TODOS').trim().toUpperCase();
    return selected === 'TODOS' || String(client && client.pais || '').trim().toUpperCase() === selected;
  }
  function lista() {
    const f = filtros;
    ensureDataCollections(['clientes','polizas','asesores','carteraPrimas']);
    if (!clientListDataReady()) {
      listWaitingForReady = true;
      renderClientListLoading();
      scheduleClientListReadyRender(250);
      return;
    }
    listWaitingForReady = false;
    const renderStartedAt = perfNow();
    const summaryStartedAt = perfNow();
    // R14: server-confirmed product store is the authoritative base universe.
    // Projection helpers may enrich summaries but may not replace it with an empty/stale snapshot.
    const clientesRaw = S().all('clientes');
    const clientesAll = (clientesRaw || []).filter(c => !(c && (c.fusionado === true || String(c.mergedIntoClientId || '').trim())));
    const globalCountry = String(Orbit.pais || 'TODOS').trim().toUpperCase();
    const clientes = clientesAll.filter(clientInCurrentCountry);
    const policyReadiness = dataReadiness(['polizas']);
    if (policyReadiness === 'pending') ensureDataCollections(['polizas']);
    const policiesRaw = policyReadiness === 'ready' ? S().all('polizas') : [];
    // Cliente 360 is client-centric: once the visible client universe is scoped,
    // include every policy linked to those clients. Policy-country discrepancies
    // remain visible for validation instead of silently dropping client history.
    const policiesForList = policiesRaw;
    const asesores = S().all('asesores');
    // Only names attached to already-authorized policy documents are projected
    // for Operativo; never expand the sensitive Equipo/asesores collection.
    const policyAdvisorLabels = policiesForList.filter(p => p && p.asesorId &&
      typeof p.asesorNombreVerificado === 'string' && p.asesorNombreVerificado.trim())
      .map(p => ({ id: p.asesorId, nombre: p.asesorNombreVerificado }));
    const advisorById = new Map([...policyAdvisorLabels, ...asesores.filter(a => a && a.id != null)]
      .map(a => [a.id, a]));
    const advisorOptions = [...advisorById.values()].sort((a, b) => String(a.nombre || '').localeCompare(String(b.nombre || '')));
    const policyByClient = new Map();
    const addRelated = (map, clientId, row) => {
      if (clientId == null) return;
      let bucket = map.get(clientId);
      if (!bucket) { bucket = []; map.set(clientId, bucket); }
      bucket.push(row);
    };
    policiesForList.forEach(p => { if (p) addRelated(policyByClient, p.clienteId, p); });
    const portfolioReadiness = dataReadiness(['carteraPrimas']);
    if (portfolioReadiness === 'pending') ensureDataCollections(['carteraPrimas']);
    const canonicalSummaryIndex = policyReadiness === 'ready' && portfolioReadiness === 'ready' && q.clientesResumenIndex ? q.clientesResumenIndex() : null;
    const summaryCacheMs = perfNow() - summaryStartedAt;
    const rows = clientes.filter(c =>
      (!f.q || (c.nombre + ' ' + c.email + ' ' + c.identificacion).toLowerCase().includes(f.q.toLowerCase())) &&
      (!f.pais || c.pais === f.pais) &&
      (!f.tipo || tipoClienteVisible(c.tipo) === f.tipo) &&
      (!f.asesor || c.asesorId === f.asesor) &&
      (!f.seg || c.segmento === f.seg)
    );
    // QA fixtures remain browsable as audit records, but do not enter commercial client KPIs.
    const isQaRecord = row => typeof q.isSyntheticQaRecord === 'function' && q.isSyntheticQaRecord(row);
    const commercialClientRows = rows.filter(c => !isQaRecord(c));
    const qaAuditClientCount = rows.length - commercialClientRows.length;
    const kpiClientIds = new Set(commercialClientRows.map(c => String(c && c.id || '')).filter(Boolean));
    const policiesForKpi = policiesForList.filter(p => p && !isQaRecord(p) &&
      !isQaRecord(S().get('clientes', p.clienteId)) && kpiClientIds.has(String(p.clienteId || '')));
    const pageCount = Math.max(1, Math.ceil(rows.length / LIST_PAGE_SIZE));
    if (listPage > pageCount) listPage = pageCount;
    if (listPage < 1) listPage = 1;
    const pageStart = (listPage - 1) * LIST_PAGE_SIZE;
    const visibleRows = rows.slice(pageStart, pageStart + LIST_PAGE_SIZE);
    const resumenDe = c => {
      if (policyReadiness !== 'ready') return { moneda: c ? c.moneda : 'GTQ', nPolizas: null, nVigentes: null, primaAnual: null, pendiente: null, vencido: null, salud: null, readiness: 'pending', policyReadiness };
      const pol = policyByClient.get(c.id) || [];
      const vigentes = pol.filter(esRenovable);
      const primaAnual = vigentes.reduce((s, p) => s + (policyTotal(p) || 0), 0);
      const canonical = canonicalSummaryIndex && canonicalSummaryIndex.get(c.id);
      return canonical || { moneda: c ? c.moneda : 'GTQ', nPolizas: pol.length, nVigentes: vigentes.length, primaAnual,
        porMoneda: { primaAnual: sourceCurrencyTotals(vigentes, p => policyTotal(p), p => p.moneda || p.divisa) },
        pendiente: null, vencido: null, salud: null, readiness: portfolioReadiness, policyReadiness };
    };
    const summaryAggregateStartedAt = perfNow();
    const clientById = new Map(clientes.filter(c => c && c.id != null).map(c => [c.id, c]));
    const primaNetaVigentePorMoneda = {};
    policiesForKpi.forEach(p => {
      if (!esVigente(p)) return;
      const cli = clientById.get(p.clienteId);
      if (!cli) return;
      const neta = U.finiteNumber(p.primaNeta != null ? p.primaNeta : p.prima);
      if (neta == null) return;
      const moneda = String(p.moneda || p.divisa || cli.moneda || 'SIN_MONEDA').trim() || 'SIN_MONEDA';
      primaNetaVigentePorMoneda[moneda] = (primaNetaVigentePorMoneda[moneda] || 0) + neta;
    });
    const primaNetaVigenteKeys = Object.keys(primaNetaVigentePorMoneda);
    const primaNetaVigenteHtml = policyReadiness !== 'ready'
      ? '<span class="muted" data-c360-policy-readiness="' + U.esc(policyReadiness) + '">Actualizando datos</span>'
      : (primaNetaVigenteKeys.sort((a, b) => {
          const rank = x => x === 'GTQ' ? 0 : x === 'COP' ? 1 : 2;
          return rank(a) - rank(b) || a.localeCompare(b);
        }).map(moneda => '<span style="display:block;font-size:' + (primaNetaVigenteKeys.length > 1 ? '14px' : '22px') + '">' + U.esc(moneda) + ' ' + Number(primaNetaVigentePorMoneda[moneda] || 0).toLocaleString('es-GT', { maximumFractionDigits: 0 }) + '</span>').join('') || '<span class="muted">Sin valores</span>');
    const activePolicyCount = policyReadiness === 'ready' ? policiesForKpi.filter(esVigente).length : null;
    const totalPolicyCount = policyReadiness === 'ready' ? policiesForKpi.length : null;
    const renewals45Policies = policyReadiness === 'ready' ? policiesForKpi.filter(p => { const d = U.daysFromNow(p.vigenciaFin); return esRenovable(p) && d != null && d >= 0 && d <= 45; }) : [];
    const renewals45Count = policyReadiness === 'ready' ? renewals45Policies.length : null;
    const selectedRole=Orbit.session&&typeof Orbit.session.rol==='function'?Orbit.session.rol():'';
    const hasFilters=Boolean(f.q||f.pais||f.tipo||f.asesor||f.seg);
    const commercialPoliciesForGap=policiesForList.filter(p=>p && !isQaRecord(p) && !isQaRecord(S().get('clientes',p.clienteId)));
    const policyGap=policyReadiness==='ready'?visiblePolicyGap(commercialPoliciesForGap,kpiClientIds,selectedRole,globalCountry,hasFilters):null;
    const policyGapNote=policyGap&&policyGap.unmatched>0?policyGap.unmatched+' pólizas sin cliente visible':'';
    const summaryAggregateMs = perfNow() - summaryAggregateStartedAt;

    const rowsBuildStartedAt = perfNow();
    const rowsHtml = visibleRows.map(c => {
            const r = resumenDe(c);
            const isQaAudit = isQaRecord(c);
            const ase = advisorById.get(c.asesorId) || null;
            const financialReady = r.salud != null && r.vencido != null;
            const cartera = !financialReady
              ? `<span class="badge neutral" data-c360-list-portfolio-readiness="${portfolioReadiness}">${portfolioReadiness === 'unavailable' ? 'No disponible' : 'Actualizando datos'}</span>`
              : r.carteraVencidaCount > 0 ? `<span class="badge danger">Vencida</span>${summaryMoney(r,'vencido',true)}` : r.pendiente > 0 ? `<span class="badge warn">Por vencer</span>` : `<span class="badge ok">Sin cartera vencida</span>`;
            const salud = financialReady
              ? `<div data-c360-list-health="1" data-readiness="ready" data-value="${r.salud}" style="display:flex;align-items:center;gap:8px"><div class="bar" style="width:54px"><i style="width:${r.salud}%;background:${r.salud >= 70 ? 'linear-gradient(90deg,#1f8a4c,#34b96a)' : r.salud >= 45 ? 'linear-gradient(90deg,#c9821b,#e0a23c)' : 'linear-gradient(90deg,#a01828,#C5162E)'}"></i></div><span class="mono" style="font-size:12px">${r.salud}</span></div>`
              : `<span class="muted" data-c360-list-health="1" data-readiness="${portfolioReadiness}">${portfolioReadiness === 'unavailable' ? 'No disponible' : 'Calculando'}</span>`;
            return `<tr class="clickable" data-c360-qa-audit="${isQaAudit ? '1' : '0'}" onclick="location.hash='#/cliente360?c=${c.id}'">
              <td><div style="display:flex;align-items:center;gap:11px">
                ${U.avatar(c.nombre, tipoClienteVisible(c.tipo) === 'Empresa' ? '#1E2227' : '#C5162E', 'md')}
                <div><div class="c360-client-name" style="font-weight:700">${U.esc(c.nombre)}${isQaAudit ? ' <span class="badge neutral">🧪 QA · solo auditoría</span>' : ''}</div>
                <div class="muted" style="font-size:11.5px">${U.esc(U.text(tipoClienteVisible(c.tipo), 'Pendiente de completar'))} · ${U.esc(U.text(c.ciudad, 'Pendiente de completar'))} · ${U.esc(U.text(c.pais, 'Pendiente de completar'))}</div></div>
              </div></td>
              <td><div style="display:flex;align-items:center;gap:7px"><span class="dot-s" style="background:${ase ? ase.color : '#999'}"></span>${U.esc(ase ? ase.nombre : '—')}</div></td>
              <td class="num">${policyReadiness === 'ready' ? r.nVigentes + '<span class="muted">/' + r.nPolizas + '</span>' : '<span class="muted" data-c360-policy-row-readiness="' + U.esc(policyReadiness) + '">Actualizando</span>'}</td>
              <td class="num">${policyReadiness === 'ready' ? summaryMoney(r,'primaAnual') : '<span class="muted">Actualizando</span>'}</td>
              <td>${cartera}</td>
              <td>${salud}</td>
              <td style="text-align:right;color:var(--ink-3)">›</td>
            </tr>`;
          }).join('');
    const rowsBuildMs = perfNow() - rowsBuildStartedAt;
    const innerHtmlStartedAt = perfNow();

    host.innerHTML = `<div class="page" data-c360-list-ready="1" data-c360-base-authority="server-confirmed-store">
      ${Orbit.kit.bannerFor('cliente360', `<button class="btn primary" onclick="Orbit.modules.cliente360.nuevoCliente()">+ Nuevo cliente</button>`)}

      <div class="kpi-row" data-c360-kpi-scope="${globalCountry}" data-c360-filter-country="${f.pais || ''}" data-c360-kpi-client-count="${commercialClientRows.length}" data-c360-kpi-active-count="${activePolicyCount==null?'':activePolicyCount}" data-c360-kpi-policy-count="${totalPolicyCount==null?'':totalPolicyCount}" data-c360-kpi-renew-count="${renewals45Count==null?'':renewals45Count}" style="grid-template-columns:repeat(4,1fr);margin-bottom:16px">
        <button class="kpi kpi-click" data-c360-kpi="clients" title="Ver clientes del universo actual"><div class="k-accent"></div><div class="k-label">Clientes comerciales</div><div class="k-val">${commercialClientRows.length}</div><div class="k-foot muted">${commercialClientRows.filter(c => tipoClienteVisible(c.tipo) === 'Empresa').length} empresas · ${commercialClientRows.filter(c => tipoClienteVisible(c.tipo) === 'Persona').length} personas ›${qaAuditClientCount ? ' · ' + qaAuditClientCount + ' QA aparte' : ''}</div></button>
        <button class="kpi kpi-click" data-c360-kpi="active" title="Ver pólizas activas"><div class="k-accent" style="background:var(--info)"></div><div class="k-label">Pólizas activas</div><div class="k-val">${policyReadiness === 'ready' ? activePolicyCount : '—'}</div><div class="k-foot muted">${policyReadiness === 'ready' ? 'de ' + totalPolicyCount + ' vinculadas a estos clientes ›' + (policyGapNote ? ' · '+ policyGapNote : '') : 'Actualizando pólizas'}</div></button>
        <button class="kpi kpi-click" data-c360-kpi="premium" title="Ver detalle de prima vigente"><div class="k-accent" style="background:var(--ok)"></div><div class="k-label">Prima neta vigente</div><div class="k-val">${primaNetaVigenteHtml}</div><div class="k-foot muted">Separada por moneda; no se suman GTQ y COP ›</div></button>
        <button class="kpi kpi-click" data-c360-kpi="renewals" title="Ver renovaciones próximas"><div class="k-accent" style="background:var(--warn)"></div><div class="k-label">Vencen ≤45 d</div><div class="k-val">${policyReadiness === 'ready' ? renewals45Count : '—'}</div><div class="k-foot muted">${policyReadiness === 'ready' ? 'requieren gestión ›' : 'Actualizando pólizas'}</div></button>
      </div>

      <div class="card" style="overflow:hidden">
        <div style="display:flex;gap:10px;flex-wrap:wrap;padding:13px 14px;border-bottom:1px solid var(--line);align-items:center">
          <div class="c360-search" style="background:var(--surface);border-color:var(--line);color:var(--ink-3)">
            <span>🔍</span><input id="f-q" placeholder="Buscar cliente, correo, identificación…" value="${U.esc(f.q)}" aria-label="Buscar en Cliente 360">
          </div>
          <select id="f-tipo" class="o-sel"><option value="">Tipo</option><option ${f.tipo === 'Persona' ? 'selected' : ''}>Persona</option><option ${f.tipo === 'Empresa' ? 'selected' : ''}>Empresa</option></select>
          <select id="f-pais" class="o-sel"><option value="">País</option><option value="GT" ${f.pais === 'GT' ? 'selected' : ''}>Guatemala</option><option value="CO" ${f.pais === 'CO' ? 'selected' : ''}>Colombia</option></select>
          <select id="f-seg" class="o-sel"><option value="">Segmento</option>${['Premium', 'Recurrente', 'Estándar', 'Nuevo'].map(s => `<option ${f.seg === s ? 'selected' : ''}>${s}</option>`).join('')}</select>
          <select id="f-ase" class="o-sel"><option value="">Asesor</option>${advisorOptions.map(a => `<option value="${U.esc(a.id)}" ${f.asesor === a.id ? 'selected' : ''}>${U.esc(a.nombre)}</option>`).join('')}</select>
          <span class="muted" style="margin-left:auto;font-size:12.5px">${rows.length} de ${clientes.length}</span>
        </div>
        <div style="overflow-x:auto">
        <table class="tbl">
          <thead><tr><th>Cliente</th><th>Asesor</th><th class="num">Pólizas</th><th class="num">Prima vigente</th><th>Cartera</th><th>Salud</th><th></th></tr></thead>
          <tbody>
          ${rowsHtml}
          ${rows.length === 0 ? `<tr><td colspan="7" style="text-align:center;padding:34px" class="muted">Sin resultados para los filtros aplicados.</td></tr>` : ''}
          </tbody>
        </table>
        </div>
        <div class="c360-pagination" style="display:flex;align-items:center;justify-content:flex-end;gap:8px;padding:12px 14px;border-top:1px solid var(--line);flex-wrap:wrap">
          <span class="muted" style="font-size:12px;margin-right:auto">Mostrando ${visibleRows.length ? pageStart + 1 : 0}–${Math.min(pageStart + visibleRows.length, rows.length)} de ${rows.length}</span>
          <button id="c360-prev" class="btn ghost sm" ${listPage <= 1 ? 'disabled' : ''}>‹ Anterior</button>
          <span class="mono" style="font-size:12px">Página ${listPage} de ${pageCount}</span>
          <button id="c360-next" class="btn ghost sm" ${listPage >= pageCount ? 'disabled' : ''}>Siguiente ›</button>
        </div>
      </div>
    </div>`;

    const innerHtmlMs = perfNow() - innerHtmlStartedAt;
    const showPolicyKpi = kind => {
      if (kind === 'clients') { const table=host.querySelector('.tbl'); if(table)table.scrollIntoView({behavior:'smooth',block:'start'}); return; }
      if (policyReadiness !== 'ready') return c360toast('Las pólizas todavía se están actualizando.');
      const list = kind === 'renewals' ? renewals45Policies : policiesForKpi.filter(esRenovable);
      const title = kind === 'renewals' ? 'Por renovar ≤45 d' : kind === 'premium' ? 'Prima neta vigente' : 'Pólizas activas';
      let back=document.getElementById('c360-kpi-detail');if(back)back.remove();
      back=document.createElement('div');back.id='c360-kpi-detail';back.className='drawer-back open';back.style.cssText='display:grid;place-items:center;z-index:96';back.setAttribute('data-row-count',String(list.length));
    const body=list.slice(0,250).map(p=>{const cli=clientById.get(p.clienteId)||{};const cur=p.moneda||p.divisa||cli.moneda||'';const net=U.finiteNumber(p.primaNeta!=null?p.primaNeta:p.prima);return `<tr class="clickable" data-client="${U.esc(p.clienteId||'')}"><td>${U.esc(cli.nombre||'—')}</td><td>${U.esc(p.numero||'—')}</td><td>${U.esc(p.ramo||p.producto||'—')}</td><td>${net==null?'Sin monto fuente':U.money(net,cur)}</td><td>${U.fmtDate(p.vigenciaFin)}</td><td>${U.esc(q.policyDisplayStatus(p)||'—')}</td></tr>`;}).join('');
      back.innerHTML=`<div class="card" style="width:min(900px,96vw);max-height:88vh;overflow:auto;padding:0"><div style="padding:16px 20px;border-bottom:1px solid var(--line);display:flex;justify-content:space-between"><b>${title} · ${list.length}</b><button class="imp-x" data-close>✕</button></div><div style="overflow-x:auto"><table class="tbl"><thead><tr><th>Cliente</th><th>Póliza</th><th>Ramo</th><th>Prima neta</th><th>Vence</th><th>Estado</th></tr></thead><tbody>${body||'<tr><td colspan="6" class="muted" style="text-align:center;padding:24px">Sin registros.</td></tr>'}</tbody></table></div>${list.length>250?'<div class="muted" style="padding:10px 20px">Se muestran los primeros 250 registros; usa los filtros de la vista para acotar el universo.</div>':''}</div>`;
      document.body.appendChild(back);const close=()=>back.remove();back.querySelector('[data-close]').onclick=close;back.onclick=e=>{if(e.target===back)close();};back.querySelectorAll('[data-client]').forEach(tr=>tr.onclick=()=>{const cid=tr.getAttribute('data-client');close();if(cid)location.hash='#/cliente360?c='+encodeURIComponent(cid);});
    };
    host.querySelectorAll('[data-c360-kpi]').forEach(btn=>btn.addEventListener('click',()=>showPolicyKpi(btn.getAttribute('data-c360-kpi'))));
    const bindingStartedAt = perfNow();
    const reb = () => { tab = 'resumen'; listPage = 1; lista(); };
    bind('f-q', 'input', v => { filtros.q = v; }, true);
    bind('f-tipo', 'change', v => { filtros.tipo = v; reb(); });
    bind('f-pais', 'change', v => { filtros.pais = v; reb(); });
    bind('f-seg', 'change', v => { filtros.seg = v; reb(); });
    bind('f-ase', 'change', v => { filtros.asesor = v; reb(); });
    // búsqueda en vivo sin perder foco
    const qi = document.getElementById('f-q');
    if (qi) qi.addEventListener('input', e => { filtros.q = e.target.value; liveFilter(); });
    const prev = document.getElementById('c360-prev');
    const next = document.getElementById('c360-next');
    if (prev) prev.addEventListener('click', () => { if (listPage > 1) { listPage -= 1; lista(); } });
    if (next) next.addEventListener('click', () => { if (listPage < pageCount) { listPage += 1; lista(); } });
    const bindingsMs = perfNow() - bindingStartedAt;
    const totalMs = perfNow() - renderStartedAt;
    listRenderSeq += 1;
    window.OrbitRuntimeDiagnostics = window.OrbitRuntimeDiagnostics || {};
    OrbitRuntimeDiagnostics.cliente360 = Object.assign({}, OrbitRuntimeDiagnostics.cliente360 || {}, {
      version: '20260817.2-bounded-first-paint',
      renderMs: totalMs,
      list: { bounded: true, batchRead: false, baseAuthority: 'server-confirmed-store', firstPaintSummaryRows: visibleRows.length, firstPaintCommissionRows: 0, firstPaintPolicyRows: policiesForList.length, firstPaintCollectionRows: portfolioReadiness === 'ready' ? (S().all('carteraPrimas') || []).length : 0, policyReadiness, portfolioReadiness, pageSize: LIST_PAGE_SIZE, page: listPage, pageCount, totalRows: clientes.length, filteredRows: rows.length, renderedRows: visibleRows.length, summaryCacheMs, summaryAggregateMs, rowsBuildMs, innerHtmlMs, bindingsMs, totalMs, renderSeq: listRenderSeq, writes: 0 }
    });
  }

  function liveFilter() {
    // re-render manteniendo el input enfocado
    const active = document.activeElement; const val = active && typeof active.value === 'string' ? active.value : (filtros.q || '');
    listPage = 1;
    lista();
    const qi = document.getElementById('f-q');
    if (qi) { qi.focus(); qi.value = val; qi.setSelectionRange(val.length, val.length); }
  }
  function bind(id, ev, fn, skip) {
    const el = document.getElementById(id); if (!el || skip) return;
    el.addEventListener(ev, e => fn(e.target.value));
  }

  /* =========================================================
     DETALLE — el cerebro 360
     ========================================================= */
  function detalle(cid) {
    if (commercialHistorySurfaces().length) ensureDataCollections(['negocios']);
    ensureDataCollections(['actividades']);
    const r = summaryForDetail(cid);
    const rawClient = r.cli;
    const c = Orbit.clientProjection && typeof Orbit.clientProjection.project === 'function'
      ? Orbit.clientProjection.project(rawClient, { policyClientIds: new Set((r.pol || []).map(p => String(p && p.clienteId || '')).filter(Boolean)) })
      : rawClient;
    const verifiedClientAdvisor = (r.pol || []).find(p => p && p.asesorId === c.asesorId &&
      typeof p.asesorNombreVerificado === 'string' && p.asesorNombreVerificado.trim());
    const ase = q.asesor(c.asesorId) || (verifiedClientAdvisor ?
      { id: c.asesorId, nombre: verifiedClientAdvisor.asesorNombreVerificado } : null);
    const tabs = [
      ['resumen', 'Resumen', '📊'], ['polizas', 'Pólizas', '📑'], ['vehiculos', 'Vehículos', '🚗'], ['cobros', 'Cobros', '💳'],
      ['recibos', 'Recibos y pagos', '🧾'], ['gestiones', 'Gestiones', '🗂'], ['renovaciones', 'Renovaciones', '🔄'], ['siniestros', 'Siniestros', '🚨'], ['documentos', 'Documentos', '📎'], ['comisiones', 'Comisiones', '💼'], ['correos', 'Correos', '✉'], ['historial', 'Historial', '📝']
    ];
    const policyReadiness = dataReadiness(['clientes','polizas']);
    const healthReadiness = dataReadiness(['clientes','polizas','carteraPrimas']);
    const paymentReadiness = dataReadiness(['clientes','cobros']);
    const commissionReadiness = dataReadiness(['clientes','comisiones']);
    const healthReady = healthReadiness === 'ready';
    const saludCol = healthReady ? (r.salud >= 70 ? '#1f8a4c' : r.salud >= 45 ? '#c9821b' : '#C5162E') : 'var(--ink-3)';
    const waNum = (c.telefono || '').replace(/[^0-9]/g, '');
    const waMsg = encodeURIComponent('Hola ' + c.nombre.split(' ')[0] + ', te saluda tu asesor.');

    host.innerHTML = `<div class="page">
      <div class="crumb" style="margin-bottom:14px"><a style="cursor:pointer;color:var(--red)" onclick="location.hash='#/cliente360'">‹ Clientes 360</a> / <span class="c360-client-name">${U.esc(c.nombre)}</span></div>

      <!-- HEADER cerebro -->
      <div class="card fichahdr" style="overflow:hidden">
        <div class="fh-top">
          <div class="fh-avwrap">
            ${U.avatar(c.nombre, tipoClienteVisible(c.tipo) === 'Empresa' ? '#1E2227' : '#C5162E', 'lg')}
            <span class="fh-pais">${c.pais === 'GT' ? '🇬🇹' : c.pais === 'CO' ? '🇨🇴' : '🌎'} ${c.pais}</span>
          </div>
          <div style="flex:1;min-width:240px">
            <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
              <h2 class="c360-client-name" style="font-family:var(--f-display);font-weight:800;font-size:25px;letter-spacing:-.02em;margin:0">${U.esc(c.nombre)}</h2>
              <span class="badge ${tipoClienteVisible(c.tipo) === 'Empresa' ? 'info' : 'neutral'}">${U.esc(U.text(tipoClienteVisible(c.tipo), 'Pendiente de completar'))}</span>
              ${c.etiquetas.map(t => `<span class="badge ${t === 'VIP' ? 'danger' : 'neutral'}">${t}</span>`).join('')}
            </div>
            <div class="fh-contact">
              <span class="fh-chip">🆔 ${U.esc(c.identificacion)}</span>
              <a class="fh-chip" style="cursor:pointer" onclick="Orbit.correoCompose({para:'${U.esc(c.email)}',clienteId:'${c.id}',vinculo:{tipo:'cliente',id:'${c.id}',label:'${U.esc(c.nombre)}'}})">✉ ${U.esc(c.email)}</a>
              <span class="fh-chip">📞 ${U.esc(c.telefono)}</span>
              <span class="fh-chip">📍 ${U.esc([c.direccion, c.ciudad, c.departamento].filter(Boolean).join(', ') || c.ciudad)}</span>
              ${c.contactoAlt ? `<span class="fh-chip">👤 Alt: ${U.esc(c.contactoAlt)}</span>` : ''}
            </div>
            <div class="fh-meta">
              <span>Asesor <b style="color:${ase ? ase.color : '#333'}">${U.esc(ase ? ase.nombre : '—')}</b></span>
              <span>Segmento <b>${c.segmento}</b></span>
              <span>Canal <b>${c.canal}</b></span>
              <span>Desde <b>${U.fmtDate(c.fechaAlta)}</b></span>
              ${c.fechaNac ? `<span>Nac. <b>${U.fmtDate(c.fechaNac)}</b></span>` : ''}
            </div>
            <div style="margin-top:11px;display:flex;gap:8px;flex-wrap:wrap">
              ${c.driveLink
                ? `<a href="${U.esc(c.driveLink)}" target="_blank" rel="noopener" class="fh-drive" title="Referencia de carpeta Drive preservada para este cliente">📁 Carpeta Drive vinculada <span style="opacity:.6">↗</span></a>`
                : `<span class="fh-drive ghost" title="La carpeta documental se crea o vincula al guardar el primer documento confirmado en Drive">📁 Drive se vincula al cargar documento</span>`}
              <span class="fh-drive ghost" onclick="Orbit.modules.cliente360.reabrir('${cid}','documentos')">📎 Documentos del cliente</span>
              <span class="fh-drive ghost" onclick="Orbit.importa.openFor('${cid}')">⬇ Importar / actualizar expediente</span>
            </div>
          </div>
          <!-- salud + acciones -->
          <div style="text-align:center;min-width:130px">
            ${healthReady
              ? `<div class="fh-salud" data-c360-health="1" data-readiness="ready" data-value="${r.salud}" style="background:conic-gradient(${saludCol} ${r.salud * 3.6}deg, #ececec ${r.salud * 3.6}deg)"><div class="fh-salud-in"><div style="font-family:var(--f-display);font-weight:800;font-size:27px;color:${saludCol}">${r.salud}</div><div style="font-size:9px;color:var(--ink-3);text-transform:uppercase;letter-spacing:.08em">Salud</div></div></div>`
              : `<div class="fh-salud" data-c360-health="1" data-readiness="${healthReadiness}" style="background:var(--surface)"><div class="fh-salud-in"><div style="font-family:var(--f-display);font-weight:700;font-size:12px;color:var(--ink-3)">${healthReadiness === 'unavailable' ? 'No disponible' : 'Calculando'}</div><div style="font-size:9px;color:var(--ink-3);text-transform:uppercase;letter-spacing:.08em">Salud</div></div></div>`}
            <div style="display:flex;gap:6px;justify-content:center;margin-top:12px;flex-wrap:wrap">
              <a class="btn ghost sm" title="Enviar WhatsApp" href="https://wa.me/${waNum}?text=${waMsg}" target="_blank" rel="noopener" style="color:#1f8a4c">💬 WA</a>
              <button class="btn ghost sm" title="Redactar correo (se asocia al cliente)" onclick="window.__orbitCompose={para:'${U.esc(c.email || '')}',asunto:'',cuerpo:'',clienteId:'${cid}',vinculo:{tipo:'cliente',id:'${cid}',label:'${U.esc(c.nombre)}'}};location.hash='#/correo'" style="color:#2563a8">✉ Correo</button>
              <button class="btn ghost sm" title="Solicitar gestión operativa (Ops)" onclick="Orbit.ciclo.solicitarGestion('${cid}')">🗂 Gestión</button>
              <button class="btn ghost sm" title="Solicitud del cliente (Portal)" onclick="Orbit.ciclo.solicitarGestion('${cid}',null,true)">🙋 Cliente</button>
              ${Orbit.modules.riesgos && (!(Orbit.access && Orbit.access.can) || Orbit.access.can('riesgos', 'view')) ? `<button class="btn ghost sm" title="Expediente de riesgos y acceso al portal A&amp;S Contigo" onclick="Orbit.modules.riesgos.cliente('${cid}')">🛡 Riesgos y portal</button>` : ''}
              <button class="btn primary sm" title="Nuevo negocio del cliente actual: aparece en Leads y en Ops / Inspecciones" onclick="Orbit.ciclo.nuevaOportunidadCliente('${cid}',true)">🔍 Nueva inspección / oportunidad</button>
              ${Orbit.policyReceipts && typeof Orbit.policyReceipts.canManagePolicies === 'function' && Orbit.policyReceipts.canManagePolicies() ? `<button class="btn primary sm" title="Crear póliza vinculada a este cliente" onclick="Orbit.modules.cliente360.nuevaPoliza('${cid}')">+ Crear póliza</button>` : ''}
              <button class="btn primary sm" onclick="Orbit.modules.cliente360.edit('${cid}')">Editar</button>
            </div>
          </div>
        </div>

        <!-- KPI band -->
        <div class="fh-kpis">
          ${kpiMetricCell('Pólizas vigentes', r.nVigentes + ' <small>/ ' + r.nPolizas + '</small>', '', '📑', policyReadiness)}
          ${kpiMetricCell('Prima anual', summaryMoney(r,'primaAnual'), '', '💰', policyReadiness)}
          ${kpiMetricCell('Cobros confirmados', summaryMoney(r,'cobrado'), 'ok', '✅', paymentReadiness)}
          ${kpiMetricCell('Cartera vencida', summaryMoney(r,'vencido'), r.carteraVencidaCount > 0 ? 'danger' : '', '⚠', healthReadiness)}
          ${kpiMetricCell('Comisión generada', summaryMoney(r,'comisionGen'), '', '💼', commissionReadiness)}
        </div>
      </div>

      <!-- tabs -->
      <div class="ficha-tabs-wrap">
        <button class="ftab-prev" id="ftab-prev" aria-label="Ver pestañas anteriores">‹</button>
        <div class="ficha-tabs" id="ficha-tabs">
          ${tabs.map(t => `<div class="ftab ${tab === t[0] ? 'active' : ''}" data-tab="${t[0]}"><span class="fi">${t[2]}</span>${t[1]}</div>`).join('')}
        </div>
        <button class="ftab-more" id="ftab-more" aria-label="Ver más pestañas">›</button>
      </div>
      <div id="c360-body"></div>
    </div>`;

    host.querySelectorAll('.ftab').forEach(el => el.addEventListener('click', () => {
      tab = el.dataset.tab;
      host.querySelectorAll('.ftab').forEach(t => t.classList.toggle('active', t.dataset.tab === tab));
      renderTab(cid, r);
    }));
    wireTabsAffordance();
    renderTab(cid, r);
  }

  /* indicador "hay más" en las pestañas desbordadas */
  function wireTabsAffordance() {
    const wrap = document.querySelector('.ficha-tabs-wrap');
    const strip = document.getElementById('ficha-tabs');
    const more = document.getElementById('ftab-more');
    const prev = document.getElementById('ftab-prev');
    if (!wrap || !strip || !more || !prev) return;
    const upd = () => {
      const overflow = strip.scrollWidth - strip.clientWidth;
      const atEnd = strip.scrollLeft >= overflow - 2;
      wrap.classList.toggle('has-more', overflow > 4 && !atEnd);
      wrap.classList.toggle('has-prev', strip.scrollLeft > 2);
    };
    strip.addEventListener('scroll', upd);
    window.addEventListener('resize', upd);
    more.addEventListener('click', () => strip.scrollBy({ left: strip.clientWidth * 0.7, behavior: 'smooth' }));
    prev.addEventListener('click', () => strip.scrollBy({ left: -strip.clientWidth * 0.7, behavior: 'smooth' }));
    // llevar la pestaña activa a la vista
    const act = strip.querySelector('.ftab.active');
    if (act) { const off = act.offsetLeft - 12; if (off > strip.scrollLeft + strip.clientWidth - act.offsetWidth || off < strip.scrollLeft) strip.scrollLeft = off; }
    setTimeout(upd, 30);
  }

  function kpiCell(label, val, tone, icon, readiness) {
    const col = tone === 'ok' ? 'var(--ok)' : tone === 'danger' ? 'var(--danger)' : 'var(--ink)';
    const ac = tone === 'ok' ? 'var(--ok)' : tone === 'danger' ? 'var(--danger)' : 'var(--red)';
    return `<div class="fh-kpi" data-c360-kpi="${U.esc(label)}" data-readiness="${readiness || 'ready'}"><span class="fh-kpi-ac" style="background:${ac}"></span>
      <div class="fh-kpi-lab">${icon ? `<span>${icon}</span>` : ''}${label}</div>
      <div class="fh-kpi-val" style="color:${col}">${val}</div></div>`;
  }
  function kpiMetricCell(label, val, tone, icon, readiness) {
    if (readiness === 'ready') return kpiCell(label, val, tone, icon, 'ready');
    const state = readiness === 'unavailable' ? 'No disponible' : 'Actualizando datos';
    return `<div class="fh-kpi" data-c360-kpi="${U.esc(label)}" data-readiness="${readiness}"><span class="fh-kpi-ac" style="background:var(--line)"></span><div class="fh-kpi-lab">${icon ? `<span>${icon}</span>` : ''}${label}</div><div class="fh-kpi-val muted" style="font-size:13px">${state}</div></div>`;
  }

  function renderTab(cid, r) {
    const body = document.getElementById('c360-body');
    const coreFinancialReadiness = dataReadiness(['clientes','polizas','carteraPrimas','cobros']);
    if ((tab === 'resumen' || tab === 'cobros') && coreFinancialReadiness !== 'ready') {
      body.innerHTML = `<div class="card pad" data-c360-financial-pending="1" data-readiness="${coreFinancialReadiness}"><b>${coreFinancialReadiness === 'unavailable' ? 'Información no disponible para este acceso' : 'Actualizando datos…'}</b><div class="muted" style="margin-top:5px">Estamos confirmando pólizas, cartera y pagos antes de mostrar un resultado definitivo.</div></div>`;
      return;
    }
    if (tab === 'resumen') body.innerHTML = tabResumen(cid, r);
    else if (tab === 'polizas') body.innerHTML = tabPolizas(cid, r);
    else if (tab === 'vehiculos') body.innerHTML = tabVehiculos(cid, r);
    else if (tab === 'recibos') {
      const ps = S() && typeof S()._productStatus === 'function' ? S()._productStatus() : {};
      const confirmed = ps.serverConfirmedCollections || [];
      const receiptState = dataReadiness(['recibosEsperados','carteraPrimas']);
      if (receiptState !== 'ready') {
        ensureDataCollections(['recibosEsperados','carteraPrimas']);
        body.setAttribute('data-c360-receipts-loading',receiptState);
        body.innerHTML = receiptState === 'unavailable'
          ? '<div class="card pad" data-c360-receipts-unavailable="1" data-readiness="unavailable"><b>No fue posible confirmar recibos y cartera</b><div class="muted" style="margin-top:5px">La lectura autorizada devolvió un error o una restricción. No se muestran cuotas ni saldos provisionales.</div></div>'
          : '<div class="card pad" data-c360-receipts-pending="1" data-readiness="pending"><b>Cargando recibos…</b><div class="muted" style="margin-top:5px">Estamos validando el calendario y la cartera en la fuente canónica.</div></div>';
      } else {
        body.removeAttribute('data-c360-receipts-loading');
        const projection = Orbit.receiptsPortfolioProjection;
        if (projection && typeof projection.renderReceipts === 'function') projection.renderReceipts(cid);
        else { body.innerHTML = tabRecibos(cid, r); wireRecibos(cid); }
      }
    }
    else if (tab === 'cobros') { body.innerHTML = tabCobros(cid, r); wireCobros(cid, r); }
    else if (tab === 'gestiones') { body.innerHTML = tabGestiones(cid); wireGestiones(); }
    else if (tab === 'renovaciones') body.innerHTML = tabRenov(cid, r);
    else if (tab === 'documentos') { body.innerHTML = tabDocumentos(cid, r); wireDocumentos(cid); }
    else if (tab === 'comisiones') body.innerHTML = tabComis(cid, r);
    else if (tab === 'correos') { body.innerHTML = tabCorreos(cid, r); }
    else if (tab === 'siniestros') { body.innerHTML = tabSiniestros(cid, r); }
    else if (tab === 'historial') { body.innerHTML = tabHistorial(cid, r); wireHistorial(cid); }
    for (const button of body.querySelectorAll('[data-c360-negocio]')) {
      button.onclick = () => Orbit.ciclo.openNegocio(button.dataset.c360Negocio);
    }
  }

  /* A single server-owned Ops management appears in Cliente360 and Historial
     without duplicating its business record or inventing an activity write. */
  function gestionesCliente(cid) {
    if(dataReadiness(['gestiones'])!=='ready'||!Orbit.ciclo||typeof Orbit.ciclo.gestiones!=='function')return[];
    return Orbit.ciclo.gestiones({surface:'ops',includeBoardHidden:true})
      .filter(g=>g&&String(g.clienteId||'')===String(cid||''));
  }
  function commercialHistorySurfaces() {
    return ['leads','ops'].filter(surface => Orbit.access?.can?.(surface,'view') === true);
  }

  function commercialHistory(cid, saved) {
    if (!cid || dataReadiness(['negocios']) !== 'ready' || !Orbit.ciclo?.negocios) return [];
    const deals = new Map();
    for (const surface of commercialHistorySurfaces()) {
      for (const deal of Orbit.ciclo.negocios({surface, incArchivado:true})) {
        if (deal.id && deal.clienteId === cid) deals.set(deal.id, deal);
      }
    }
    const events = [];
    for (const deal of deals.values()) {
      const seen = new Set(saved.filter(a => a.negocioId === deal.id && a.eventId).map(a => a.eventId));
      const comments = Array.isArray(deal.comentarios) ? deal.comentarios : [];
      const history = Array.isArray(deal.bitacora) ? deal.bitacora : [];
      const add = (entry, title, detail) => {
        if (!entry || (entry.eventId && seen.has(entry.eventId))) return;
        if (entry.eventId) seen.add(entry.eventId);
        events.push({icon:'🎯', tipo:'negocio', negocioId:deal.id, eventId:entry.eventId,
          fecha:entry.ts || '', actor:entry.actorName || entry.user || '',
          titulo:title || 'Oportunidad', detalle:detail || ''});
      };
      for (const c of comments) {
        if (c) add(c, c.tipo || 'Comentario', c.texto);
      }
      for (const h of history) {
        if (h) add(h, h.campo || 'Oportunidad', h.a);
      }
      if (!history.length && !comments.length && deal.creado) {
        add({ts:deal.creado}, 'Oportunidad creada', deal.etapa);
      }
    }
    return events;
  }

  function commercialEventLink(a) {
    if (!a.negocioId) return '';
    return '<button type="button" class="btn ghost sm" data-c360-negocio="'+U.esc(a.negocioId)+'">Abrir oportunidad</button>';
  }

  function commercialHistoryNotice() {
    if (!commercialHistorySurfaces().length) return '';
    const status = dataReadiness(['negocios']);
    if (status === 'ready') return '';
    return '<p class="muted" role="status">'+(status === 'unavailable'
      ? 'No fue posible consultar el historial de oportunidades.'
      : 'Consultando el historial de oportunidades…')+'</p>';
  }

  function actividadesCliente(cid) {
    const saved=[].concat(q.actividadesDe(cid)||[]);
    const seen=new Set(saved.map(a=>String(a&&a.gestionId||'')).filter(Boolean));
    const managements=gestionesCliente(cid).filter(g=>!seen.has(String(g.id||'')))
      .map(g=>({
        icon:'🗂',tipo:'gestion',gestionId:g.id,asesorId:g.asesorId,
        fecha:String(g.creado||g.actualizado||'').slice(0,10),
        titulo:'Gestión · '+String(g.titulo||g.tipo||'Seguimiento'),
        detalle:String(g.estado||'Pendiente')+' · '+String(g.proximaAccion||'Sin próxima acción')
      }));
    return saved.concat(managements, commercialHistory(cid, saved))
      .sort((a,b)=>String(b.fecha||'').localeCompare(String(a.fecha||'')));
  }
  function tabGestiones(cid) {
    const status=dataReadiness(['gestiones']);
    if(status!=='ready')return '<div class="card pad" data-c360-management-loading="'+U.esc(status)+'"><b>'+
      (status==='unavailable'?'Gestiones no disponibles para este rol':'Confirmando gestiones autorizadas…')+'</b></div>';
    const rows=gestionesCliente(cid).sort((a,b)=>
      Number(a.estado==='Resuelta')-Number(b.estado==='Resuelta')||
      String(a.vence||'9999').localeCompare(String(b.vence||'9999')));
    return '<div class="card" data-c360-managements="1" style="overflow:auto">'+
      '<div style="display:flex;align-items:center;justify-content:space-between;gap:12px;padding:14px 16px"><b>Gestiones del cliente · '+
      rows.length+'</b><button type="button" class="btn primary sm" data-c360-management-new>+ Gestión</button></div>'+
      '<table class="tbl"><thead><tr><th>Gestión</th><th>Póliza</th><th>Responsable</th><th>Estado</th><th>Fecha límite</th><th></th></tr></thead><tbody>'+
      (rows.map(g=>{
        const p=g.polizaId?S().get('polizas',g.polizaId):null,a=q.asesor(g.asesorId)||{};
        return '<tr><td>'+U.esc(g.titulo||g.tipo||'Gestión')+
          '</td><td>'+U.esc(p&&p.numero||'—')+
          '</td><td>'+U.esc(a.nombre||g.asesorNombreVerificado||'Responsable por verificar')+
          '</td><td>'+U.esc(g.estado||'Pendiente')+
          '</td><td>'+U.esc(U.fmtDate(g.vence||''))+
          '</td><td><button type="button" class="btn ghost sm" data-c360-management="'+U.esc(g.id)+'">Abrir</button></td></tr>';
      }).join('')||'<tr><td colspan="6" class="muted" style="text-align:center;padding:18px">Sin gestiones en el alcance del usuario.</td></tr>')+
      '</tbody></table></div>';
  }
  function wireGestiones() {
    const body=document.getElementById('c360-body');if(!body)return;
    body.querySelectorAll('[data-c360-management]').forEach(b=>b.addEventListener('click',()=>{
      if(Orbit.ciclo&&typeof Orbit.ciclo.openGestion==='function')
        Orbit.ciclo.openGestion(b.getAttribute('data-c360-management'));
    }));
    const add=body.querySelector('[data-c360-management-new]');
    if(add)add.addEventListener('click',()=>{
      if(Orbit.ciclo&&typeof Orbit.ciclo.solicitarGestion==='function')
        Orbit.ciclo.solicitarGestion(shownCid);
    });
  }

  /* ---- Resumen (cerebro) ---- */
  function tabResumen(cid, r) {
    const acts = actividadesCliente(cid).slice(0, 4);
    const proxRenov = r.pol.filter(p => p.estado === 'Por renovar').sort((a, b) => String(a.vigenciaFin||'').localeCompare(String(b.vigenciaFin||'')))[0];
    const proxCobro = (q.carteraPendienteDe ? q.carteraPendienteDe(cid) : []).sort((a, b) => String(a.vence||a.fechaVencimiento||a.fechaLimite||'').localeCompare(String(b.vence||b.fechaVencimiento||b.fechaLimite||'')))[0];
    // distribución por ramo
    const porRamo = {};
    r.pol.filter(esRenovable).forEach(p => porRamo[p.ramo] = (porRamo[p.ramo] || 0) + (policyTotal(p) || 0));
    const totalRamo = Object.values(porRamo).reduce((s, v) => s + v, 0) || 1;
    const ramoCols = ['#C5162E', '#1E2227', '#1f3a5f', '#1f8a4c', '#c9821b', '#6b4ea0', '#0f766e'];

    return `<div class="c360-summary-grid" style="display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:16px">
      <!-- col izq -->
      <div style="display:grid;gap:16px">
        <div class="card pad">
          <b style="font-family:var(--f-display);font-size:15px">Próximas acciones</b>
          <div style="margin-top:12px;display:grid;gap:10px">
            ${proxRenov ? actionRow('🔄', 'Renovación', `${proxRenov.ramo} · ${proxRenov.numero}`, U.fmtDate(proxRenov.vigenciaFin), 'warn') : actionRow('✓', 'Sin renovaciones próximas', 'Sin renovación inmediata', '', 'ok')}
            ${proxCobro ? actionRow('💳', 'Próxima cuota', `Cuota ${proxCobro.cuota || proxCobro.secuencia || '—'} · ${proxCobro.monto != null || proxCobro.saldo != null ? U.money(proxCobro.monto != null ? proxCobro.monto : proxCobro.saldo, proxCobro.moneda) : 'Importe por validar'}`, U.fmtDate(proxCobro.vence || proxCobro.fechaVencimiento || proxCobro.fechaLimite), 'info') : actionRow('✓', 'Sin cuotas por vencer', Number(r.carteraVencidaCount||0) > 0 ? 'Existen vencidas para revisar' : 'Sin pendientes futuros', '', Number(r.carteraVencidaCount||0) > 0 ? 'warn' : 'ok')}
            ${Number(r.carteraVencidaCount||0) > 0 ? actionRow('⚠', 'Cartera vencida', summaryMoney(r,'vencido') + ' · requiere gestión', 'urgente', 'danger') : ''}
          </div>
        </div>
        <div class="card pad">
          <b style="font-family:var(--f-display);font-size:15px">Cartera de pólizas por ramo</b>
          <div style="height:11px;border-radius:99px;overflow:hidden;display:flex;margin:14px 0 12px">
            ${Object.entries(porRamo).map(([ramo, v], i) => `<div title="${ramo}" style="width:${v / totalRamo * 100}%;background:${ramoCols[i % ramoCols.length]}"></div>`).join('') || '<div style="width:100%;background:#eee"></div>'}
          </div>
          <div style="display:flex;flex-wrap:wrap;gap:10px">
            ${Object.entries(porRamo).map(([ramo, v], i) => `<span style="display:flex;align-items:center;gap:6px;font-size:12.5px"><span class="dot-s" style="background:${ramoCols[i % ramoCols.length]}"></span>${ramo} · <b>${Math.round(v / totalRamo * 100)}%</b></span>`).join('') || '<span class="muted">Sin pólizas activas</span>'}
          </div>
        </div>
      </div>
      <!-- col der: actividad reciente -->
      <div class="card pad">
        <div style="display:flex;justify-content:space-between;align-items:center">
          <b style="font-family:var(--f-display);font-size:15px">Actividad reciente</b>
          <span class="tab" style="cursor:pointer;font-size:12px" onclick="document.querySelector('.ftab[data-tab=&quot;historial&quot;]').click()">Ver todo →</span>
        </div>
        <div style="margin-top:14px;position:relative;padding-left:6px">
          ${commercialHistoryNotice()}
          ${acts.map(a => `<div style="display:flex;gap:12px;padding-bottom:14px;position:relative">
            <div style="width:30px;height:30px;border-radius:50%;background:var(--surface);border:1px solid var(--line);display:grid;place-items:center;flex-shrink:0">${a.icon}</div>
            <div style="flex:1"><div style="font-size:13.5px;font-weight:600">${U.esc(a.titulo)}</div>
            <div class="muted" style="font-size:12px;margin-top:2px">${U.esc(a.detalle)}</div>
            <div class="muted mono" style="font-size:11px;margin-top:3px">${U.fmtDate(a.fecha)} · ${U.ago(a.fecha)}${a.actor ? ' · '+U.esc(a.actor) : ''}</div>${commercialEventLink(a)}</div>
          </div>`).join('') || '<span class="muted">Sin actividad registrada.</span>'}
        </div>
      </div>
    </div>`;
  }
  function actionRow(ico, t, sub, when, tone) {
    const bg = { warn: 'var(--warn-soft)', info: 'rgba(31,58,95,.08)', danger: 'var(--danger-soft)', ok: 'var(--ok-soft)' }[tone] || 'var(--surface)';
    return `<div style="display:flex;align-items:center;gap:11px;padding:10px 12px;background:${bg};border-radius:var(--r-sm)">
      <span style="font-size:17px">${ico}</span>
      <div style="flex:1"><div style="font-size:13.5px;font-weight:700">${t}</div><div class="muted" style="font-size:12px">${sub}</div></div>
      ${when ? `<span class="mono" style="font-size:12px;color:var(--ink-2)">${when}</span>` : ''}</div>`;
  }

  function policyBusinessRank(p) {
    const s=String(p&&p.estado||'').trim().toLowerCase();
    if (/^(vigente|activa|activo)$/.test(s)) return 0;
    if (s.includes('por renovar') || s==='renovacion pendiente') return 1;
    if (s.includes('cancel') || s.includes('anul')) return 3;
    return 2;
  }
  function policyBusinessDate(p) { return String(p&&p.vigenciaFin||p&&p.vigenciaInicio||''); }
  function orderedClientPolicies(rows) {
    return [].concat(rows||[]).slice().sort((a,b)=>{
      const rank=policyBusinessRank(a)-policyBusinessRank(b);
      if(rank) return rank;
      const date=policyBusinessDate(b).localeCompare(policyBusinessDate(a));
      if(date) return date;
      return String(a&&a.numero||'').localeCompare(String(b&&b.numero||''));
    });
  }

  /* Forma de pago no equivale a frecuencia/cuota (legacy p.forma). */
  function policyPaymentMethod(p){const method=String(p&&p.formaPago||p&&p.metodoPago||'').trim();return method&&!/^(undefined|null)$/i.test(method)?method:'No informada';}
  /* ---- Pólizas ---- */
  function tabPolizas(cid, r) {
    return `<div class="card" style="overflow:hidden"><div style="overflow-x:auto"><table class="tbl">
      <thead><tr><th>Póliza</th><th>Ramo / Producto</th><th>Aseguradora</th><th>Forma de pago</th><th class="num">Prima</th><th>Vigencia</th><th>Estado</th><th></th></tr></thead>
      <tbody>${orderedClientPolicies(r.pol).map(p => {
        const asg = q.aseguradora(p.aseguradoraId);
        return `<tr class="clickable" data-client-policy-row="1" data-policy-id="${U.esc(String(p.id||''))}" onclick="Orbit.modules.cliente360.verPoliza('${p.id}')">
          <td><span class="mono" style="font-size:12.5px;font-weight:600">${p.numero}</span></td>
          <td><b>${p.ramo}</b><div class="muted" style="font-size:12px">${p.producto}</div></td>
          <td><span style="display:flex;align-items:center;gap:7px"><span class="dot-s" style="background:${asg ? asg.color : '#999'}"></span>${U.esc(asg ? asg.nombre : '—')}</span></td>
          <td>${U.esc(policyPaymentMethod(p))}</td>
          <td class="num">${policyTotal(p) == null ? 'Pendiente de completar' : U.money(policyTotal(p), p.moneda)}</td>
          <td style="font-size:12.5px">${U.fmtDate(p.vigenciaInicio)}<div class="muted">→ ${U.fmtDate(p.vigenciaFin)}</div></td>
          <td>${U.estadoBadge(q.policyDisplayStatus(p))}</td>
          <td style="text-align:right;color:var(--ink-3)">›</td>
        </tr>`;
      }).join('')}${r.pol.length === 0 ? '<tr><td colspan="8" class="muted" style="text-align:center;padding:28px">Sin pólizas.</td></tr>' : ''}</tbody>
    </table></div></div>`;
  }

  /* ---- Cobros y cartera ---- */
  function tabCobros(cid, r) {
    const polFil = (window._cobFilPol && window._cobFilPol[cid]) || '';
    const allPolicies = r.pol.slice();
    const cobAll = r.cob.filter(c => {
      const ps = String(c.paymentState || '').toUpperCase();
      return c.estado === 'Pagado' || ps === 'PAID_DIRECT' || ps === 'PAID_REPORTED' || ps === 'PAID_INFERRED';
    });
    const cob = cobAll.filter(c => !polFil || c.polizaId === polFil).sort((a, b) => (b.vence||'').localeCompare(a.vence||''));
    const receiptSource = q.recibosEsperadosDe ? q.recibosEsperadosDe(cid) : S().where('recibosEsperados', x => x && x.clienteId === cid);
    const paymentOriginKind = x => { try { if (Orbit.reconciliationDomain && typeof Orbit.reconciliationDomain.classifyPaymentOrigin === 'function') return Orbit.reconciliationDomain.classifyPaymentOrigin(x); } catch (e) {} return 'UNKNOWN'; };
    const receiptHasAppliedPayment = x => {
      const state=String(x&&x.estado||'').trim().toLowerCase();
      const ps=String(x&&x.paymentState||'').trim().toUpperCase();
      const op=String(x&&x.estadoOperativo||'').trim().toLowerCase();
      return state==='pagado'||ps.startsWith('PAID_')||['pagado','pago_inferido','pago_reportado_aplicado','pago_reportado_asesor_aplicado'].includes(op)||!!(x&&(x.cobroId||x.paidDate||x.fechaPago));
    };
    const linkedReceiptIds = new Set((r.cob||[]).map(c=>String(c&&(c.reciboId||c.receiptId)||'')).filter(Boolean));
    const evidenceAll = (receiptSource || []).filter(x => {
      if(!x||linkedReceiptIds.has(String(x.id||''))) return false;
      const op=String(x.estadoOperativo||'').toLowerCase();
      const origin=paymentOriginKind(x);
      return receiptHasAppliedPayment(x)||origin==='CRM_DIRECT'||['pago_reportado','pago_reportado_asesor'].includes(op);
    });
    const crmDirectAll = evidenceAll.filter(x => paymentOriginKind(x) === 'CRM_DIRECT');
    const paidReceiptAll = evidenceAll.filter(x => paymentOriginKind(x) !== 'CRM_DIRECT' && receiptHasAppliedPayment(x));
    const advisorReportedAll = evidenceAll.filter(x => !receiptHasAppliedPayment(x) && paymentOriginKind(x) === 'ADVISOR_REPORTED');
    const reportedAll = evidenceAll.filter(x => !receiptHasAppliedPayment(x) && paymentOriginKind(x) === 'CLIENT_PORTAL');
    const unknownEvidenceAll = evidenceAll.filter(x => !receiptHasAppliedPayment(x) && paymentOriginKind(x) === 'UNKNOWN');
    const crmDirect = crmDirectAll.filter(x => !polFil || x.polizaId === polFil).sort((a,b) => String(b.fechaPagoReportada||b.fechaPago||'').localeCompare(String(a.fechaPagoReportada||a.fechaPago||'')));
    const paidReceipt = paidReceiptAll.filter(x => !polFil || x.polizaId === polFil).sort((a,b) => String(b.paidDate||b.fechaPago||b.fechaPagoReportada||'').localeCompare(String(a.paidDate||a.fechaPago||a.fechaPagoReportada||'')));
    const advisorReported = advisorReportedAll.filter(x => !polFil || x.polizaId === polFil).sort((a,b) => String(b.fechaPagoReportada||b.fechaPago||'').localeCompare(String(a.fechaPagoReportada||a.fechaPago||'')));
    const reported = reportedAll.filter(x => !polFil || x.polizaId === polFil).sort((a,b) => String(b.fechaPagoReportada||b.fechaPago||'').localeCompare(String(a.fechaPagoReportada||a.fechaPago||'')));
    const unknownEvidence = unknownEvidenceAll.filter(x => !polFil || x.polizaId === polFil);
    const polOptions = '<option value="">Todas las pólizas</option>' + allPolicies.map(p => {
      const ase = S().all('aseguradoras').find(a => a && a.id === p.aseguradoraId);
      const lbl = (p.numero||'—') + ' · ' + (ase ? ase.nombre : '—') + (p.ramo ? ' · '+p.ramo : '');
      return '<option value="' + U.esc(p.id) + '" ' + (polFil === p.id ? 'selected' : '') + '>' + U.esc(lbl) + '</option>';
    }).join('');
    const confirmedRows = cob.map(c => {
      const p = S().get('polizas', c.polizaId);
      return `<tr data-confirmed-cobro="1">
        <td><span class="mono" style="font-size:12px">${p ? p.numero : '—'}</span></td>
        <td>${c.cuota || '—'}</td>
        <td class="num">${U.money(c.monto, c.moneda)}</td>
        <td style="font-size:12.5px">${U.fmtDate(c.vence)}</td>
        <td style="font-size:12.5px">${c.fechaPago ? U.fmtDate(c.fechaPago) : '<span class="muted">—</span>'}</td>
        <td style="font-size:12.5px">${c.metodo || '<span class="muted">—</span>'}</td>
        <td>${cobBadge(c)}</td>
        <td>${c.conciliado ? '<span class="badge ok">Conciliado</span>' : '<span class="badge warn">Pendiente</span>'}</td>
        <td style="text-align:right;white-space:nowrap">${c.conciliado ? '<span class="badge ok">Conciliado</span>' : `<button class="btn primary sm" data-c360-conciliar="${c.id}">Conciliar</button>`}</td>
      </tr>`;
    }).join('');
    const crmDirectRows = crmDirect.map(x => {
      const p = S().get('polizas', x.polizaId);
      const amount = U.finiteNumber(x.primaTotal != null ? x.primaTotal : (x.montoTotal != null ? x.montoTotal : x.monto));
      const paymentDate = x.paidDate || x.fechaPago || x.fechaPagoReportada || '';
      const method = x.paymentMethod || x.metodoPago || x.metodo || x.formaPago || '';
      return `<tr data-siga-direct-payment="1"><td><span class="mono" style="font-size:12px">${p ? p.numero : (x.polizaNumero || '—')}</span></td><td>${U.esc(x.serie || x.cuota || x.numeroReciboFuente || '—')}</td><td class="num">${amount == null ? '<span class="muted">—</span>' : U.money(amount, x.moneda || (p && p.moneda) || r.moneda)}</td><td style="font-size:12.5px">${U.fmtDate(x.fechaLimite || x.vence || x.fechaVencimiento)}</td><td style="font-size:12.5px">${paymentDate ? U.fmtDate(paymentDate) : '<span class="muted">—</span>'}</td><td style="font-size:12.5px">${method ? U.esc(method) : '<span class="muted">—</span>'}</td><td><span class="badge ok">Pago registrado en SIGA</span></td><td><span class="badge warn">Pendiente de conciliación</span></td><td><button class="btn primary sm" data-c360-conciliar-receipt="${U.esc(x.id)}">Conciliar</button></td></tr>`;
    }).join('');
    const paidReceiptRows = paidReceipt.map(x => {
      const p = S().get('polizas', x.polizaId);
      const amount = U.finiteNumber(x.primaTotal != null ? x.primaTotal : (x.montoTotal != null ? x.montoTotal : x.monto));
      const paymentDate = x.paidDate || x.fechaPago || x.fechaPagoReportada || '';
      const method = x.paymentMethod || x.metodoPago || x.metodo || x.formaPago || '';
      const reconciled = x.conciliado === true || String(x.applicationState || '').toUpperCase() === 'APPLIED_DIRECT';
      return `<tr data-paid-receipt-evidence="1">
        <td><span class="mono" style="font-size:12px">${p ? p.numero : (x.polizaNumero || '—')}</span></td>
        <td>${U.esc(x.serie || x.cuota || x.numeroReciboFuente || '—')}</td>
        <td class="num">${amount == null ? '<span class="muted">—</span>' : U.money(amount, x.moneda || (p && p.moneda) || r.moneda)}</td>
        <td style="font-size:12.5px">${U.fmtDate(x.fechaLimite || x.vence || x.fechaVencimiento)}</td>
        <td style="font-size:12.5px">${paymentDate ? U.fmtDate(paymentDate) : '<span class="muted">—</span>'}</td>
        <td style="font-size:12.5px">${method ? U.esc(method) : '<span class="muted">—</span>'}</td>
        <td><span class="badge ok">Pago aplicado</span></td>
        <td>${reconciled ? '<span class="badge ok">Conciliado</span>' : '<span class="badge warn">Pendiente de conciliación</span>'}</td>
        <td>${reconciled ? '<span class="badge ok">Conciliado</span>' : `<button class="btn primary sm" data-c360-conciliar-receipt="${U.esc(x.id)}">Conciliar</button>`}</td>
      </tr>`;
    }).join('');
    const advisorReportedRows = advisorReported.map(x => {
      const p = S().get('polizas', x.polizaId);
      const amount = U.finiteNumber(x.primaTotal != null ? x.primaTotal : (x.montoTotal != null ? x.montoTotal : x.monto));
      const paymentDate = x.fechaPagoReportada || x.fechaPago || '';
      const method = x.metodoPago || x.metodo || x.formaPago || '';
      return `<tr data-advisor-reported-payment="1">
        <td><span class="mono" style="font-size:12px">${p ? p.numero : (x.polizaNumero || '—')}</span></td>
        <td>${U.esc(x.serie || x.cuota || x.numeroReciboFuente || '—')}</td>
        <td class="num">${amount == null ? '<span class="muted">—</span>' : U.money(amount, x.moneda || (p && p.moneda) || r.moneda)}</td>
        <td style="font-size:12.5px">${U.fmtDate(x.fechaLimite || x.vence || x.fechaVencimiento)}</td>
        <td style="font-size:12.5px">${paymentDate ? U.fmtDate(paymentDate) : '<span class="muted">—</span>'}</td>
        <td style="font-size:12.5px">${method ? U.esc(method) : '<span class="muted">—</span>'}</td>
        <td><span class="badge info">Pago reportado por asesor</span></td>
        <td><span class="badge warn">Pendiente de validación operativa</span></td>
        <td>${advisorRole() ? '<span class="badge info">Enviado a Ops</span>' : `<button class="btn primary sm" data-c360-aplicar-reporte="${U.esc(x.id)}">Validar y aplicar</button>`}</td>
      </tr>`;
    }).join('');
    const reportedRows = reported.map(x => {
      const p = S().get('polizas', x.polizaId);
      const amount = U.finiteNumber(x.primaTotal != null ? x.primaTotal : (x.montoTotal != null ? x.montoTotal : x.monto));
      const paymentDate = x.fechaPagoReportada || x.fechaPago || '';
      const method = x.metodoPago || x.metodo || x.formaPago || '';
      return `<tr data-reported-payment-evidence="1">
        <td><span class="mono" style="font-size:12px">${p ? p.numero : (x.polizaNumero || '—')}</span></td>
        <td>${U.esc(x.serie || x.cuota || x.numeroReciboFuente || '—')}</td>
        <td class="num">${amount == null ? '<span class="muted">—</span>' : U.money(amount, x.moneda || (p && p.moneda) || r.moneda)}</td>
        <td style="font-size:12.5px">${U.fmtDate(x.fechaLimite || x.vence || x.fechaVencimiento)}</td>
        <td style="font-size:12.5px">${paymentDate ? U.fmtDate(paymentDate) : '<span class="muted">—</span>'}</td>
        <td style="font-size:12.5px">${method ? U.esc(method) : '<span class="muted">—</span>'}</td>
        <td><span class="badge info">Pago reportado · pendiente de aplicación automática</span></td>
        <td><span class="badge warn">Pendiente</span></td>
        <td><span class="muted">Aplicar desde Recibos y pagos</span></td>
      </tr>`;
    }).join('');
    const unknownRows = unknownEvidence.map(x => { const p=S().get('polizas',x.polizaId); return `<tr data-payment-origin-review="1"><td><span class="mono" style="font-size:12px">${p?p.numero:'—'}</span></td><td>${U.esc(x.serie||x.cuota||'—')}</td><td colspan="5"><span class="badge warn">Origen de pago por confirmar</span></td><td><span class="badge warn">Revisión</span></td><td></td></tr>`; }).join('');
    const visibleRows = confirmedRows + crmDirectRows + paidReceiptRows + advisorReportedRows + reportedRows + unknownRows;
    const noteParts = [];
    if (crmDirect.length) noteParts.push(`<b>${crmDirect.length}</b> pago(s) registrados en SIGA: conservan conciliación automática por lote y también conciliación individual.`);
    if (paidReceipt.length) noteParts.push(`<b>${paidReceipt.length}</b> pago(s) aplicado(s) proyectados desde recibos mientras no exista un cobro visible; no se duplican cuando aparece el cobro canónico.`);
    if (advisorReported.length) noteParts.push(`<b>${advisorReported.length}</b> pago(s) reportado(s) por asesor pendientes de validación operativa en Ops.`);
    if (reported.length) noteParts.push(`<b>${reported.length}</b> pago(s) realmente reportados desde portal pendientes de aplicación automática.`);
    if (unknownEvidence.length) noteParts.push(`<b>${unknownEvidence.length}</b> evidencia(s) con origen por confirmar.`);
    const note = noteParts.join(' ') || 'No hay pagos pendientes de conciliación para el filtro actual.';
    return `<div class="card" data-rp-native-cobros-note="1" style="padding:12px 14px;margin-bottom:12px"><b>Cobros y evidencia de pago</b><div class="muted" style="font-size:12.5px;margin-top:3px">${note} Los cobros confirmados se muestran en la misma tabla y su conciliación se mantiene separada.</div></div>
    <div style="display:flex;align-items:center;gap:10px;margin-bottom:12px"><label style="font-size:12.5px;font-weight:600;color:var(--ink-2)">Filtrar por póliza:</label><select id="cob-pol-fil" class="o-sel" style="max-width:360px;font-size:12.5px">${polOptions}</select></div><div style="display:grid;grid-template-columns:repeat(3,1fr);gap:12px;margin-bottom:14px">
      ${miniStat('Cobrado confirmado', summaryMoney(r,'cobrado'), 'ok')}
      ${miniStat('Cartera por vencer', summaryMoney(r,'pendiente'), 'warn')}
      ${miniStat('Cartera exigible', summaryMoney(r,'vencido'), r.carteraVencidaCount > 0 ? 'danger' : 'ok')}
    </div>
    <div class="card" style="overflow:hidden"><div style="overflow-x:auto"><table class="tbl">
      <thead><tr><th>Póliza</th><th>Cuota</th><th class="num">Monto</th><th>Vence</th><th>Pago</th><th>Método</th><th>Estado</th><th>Conciliación</th><th>Acción</th></tr></thead>
      <tbody>${visibleRows || '<tr><td colspan="9" class="muted" style="text-align:center;padding:28px">Sin cobros ni evidencia de pago para el filtro actual.</td></tr>'}</tbody>
    </table></div>
    <div style="padding:11px 14px;border-top:1px solid var(--line);font-size:12.5px;color:var(--ink-3)">Pago reportado ≠ cobro confirmado. Cobro confirmado ≠ necesariamente conciliado. La conciliación no cambia la fecha real del pago.</div></div>`;
  }

  function wireCobros(cid, r) {
    const body = document.getElementById('c360-body');
    if (!body) return;
    body.querySelectorAll('[data-c360-conciliar-receipt]').forEach(b => {
      if (b.dataset.c360Wired === '1') return;
      b.dataset.c360Wired = '1';
      b.addEventListener('click', e => {
        e.stopPropagation();
        if (Orbit.modules && Orbit.modules.cobros && typeof Orbit.modules.cobros.conciliarFactura === 'function') Orbit.modules.cobros.conciliarFactura(b.dataset.c360ConciliarReceipt);
        else U.toast('Conciliación canónica no disponible.');
      });
    });
    body.querySelectorAll('[data-c360-aplicar-reporte]').forEach(b => {
      if (b.dataset.c360Wired === '1') return;
      b.dataset.c360Wired = '1';
      b.addEventListener('click', e => {
        e.stopPropagation();
        if (Orbit.modules && Orbit.modules.cobros && typeof Orbit.modules.cobros.aplicarPago === 'function') Orbit.modules.cobros.aplicarPago(b.dataset.c360AplicarReporte);
        else U.toast('Aplicación canónica no disponible.');
      });
    });
    body.querySelectorAll('[data-c360-conciliar]').forEach(b => {
      if (b.dataset.c360Wired === '1') return;
      b.dataset.c360Wired = '1';
      b.addEventListener('click', e => {
        e.stopPropagation();
        if (Orbit.modules && Orbit.modules.cobros && typeof Orbit.modules.cobros.conciliarFactura === 'function') Orbit.modules.cobros.conciliarFactura(b.dataset.c360Conciliar);
        else U.toast('Conciliación canónica no disponible.');
      });
    });
    const pf = body.querySelector('#cob-pol-fil');
    if (pf) pf.addEventListener('change', () => {
      window._cobFilPol = window._cobFilPol || {};
      window._cobFilPol[cid] = pf.value;
      body.innerHTML = tabCobros(cid, r);
      wireCobros(cid, r);
    });
  }

  function miniStat(label, val, tone) {
    const col = tone === 'ok' ? 'var(--ok)' : tone === 'warn' ? 'var(--warn)' : tone === 'danger' ? 'var(--danger)' : 'var(--ink)';
    return `<div class="card" style="padding:13px 15px"><div style="font-size:11.5px;color:var(--ink-3);text-transform:uppercase;letter-spacing:.05em;font-weight:600">${label}</div>
      <div style="font-family:var(--f-display);font-weight:800;font-size:20px;margin-top:5px;color:${col}">${val}</div></div>`;
  }

  /* ---- Renovaciones ---- */
  function tabRenov(cid, r) {
    const items = r.pol.filter(esRenovable).slice().sort((a, b) => String(a.vigenciaFin||'').localeCompare(String(b.vigenciaFin||'')));
    return `<div class="card pad">
      <div class="c360-renewals-head">
        <b style="font-family:var(--f-display);font-size:15px">Línea de renovaciones</b>
        <button class="btn ghost sm" onclick="Orbit.ciclo.solicitarGestion('${cid}')">🗂 Solicitar gestión</button>
      </div>
      <div style="margin-top:16px;display:grid;gap:12px">
      ${items.map(p => {
        const d = U.daysFromNow(p.vigenciaFin);
        const estado = q.policyDisplayStatus(p) === 'Vencida' ? 'Vencida' : d != null && d <= 45 ? 'Por renovar' : q.policyDisplayStatus(p);
        const tone = estado === 'Vencida' ? 'danger' : estado === 'Por renovar' ? 'warn' : 'ok';
        const pct = Math.max(2, Math.min(100, 100 - (d / 365 * 100)));
        const gestionable = estado !== 'Vigente';
        return `<div class="c360-renewal-row">
          <div class="c360-renewal-id"><div style="font-weight:700;font-size:13px">${p.ramo}</div><div class="muted mono" style="font-size:11px">${p.numero}</div></div>
          <div class="c360-renewal-progress"><div class="bar"><i style="width:${pct}%;background:${tone === 'danger' ? 'var(--danger)' : tone === 'warn' ? 'linear-gradient(90deg,#c9821b,#e0a23c)' : 'linear-gradient(90deg,#1f8a4c,#34b96a)'}"></i></div></div>
          <div class="c360-renewal-date">${U.fmtDate(p.vigenciaFin)}<div class="muted">${d < 0 ? 'venció hace ' + (-d) + ' d' : 'en ' + d + ' d'}</div></div>
          <div class="c360-renewal-status">${U.estadoBadge(estado)}</div>
          <div class="c360-renewal-actions">
            <button class="btn ${gestionable ? 'primary' : 'ghost'} sm" ${gestionable ? '' : 'disabled style="opacity:.4"'} onclick="Orbit.modules.renovaciones&&Orbit.modules.renovaciones.registrarAceptacion?Orbit.modules.renovaciones.registrarAceptacion('${p.id}'):Orbit.modules.cliente360.renovar('${p.id}')">Renovar</button>
            <button class="btn ghost sm" onclick="Orbit.modules.cliente360.comparativo('${p.id}')" title="Comparar propuesta de renovación vs actual">⚖ Comparar</button>
            <button class="btn ghost sm" onclick="Orbit.ciclo.solicitarGestion('${cid}','${p.id}',false,{tipo:'Solicitar condiciones de renovación',titulo:'Condiciones de renovación · '+String('${p.numero}'),lista:'Renovaciones / Modif.',prioridad:'${d <= 15 ? 'Alta' : 'Media'}',vence:'${p.vigenciaFin || ''}',proximaAccion:'Operaciones: solicitar condiciones de renovación',origen:'Renovaciones',checklist:[{t:'Solicitud recibida en Ops',done:true},{t:'Condiciones solicitadas a aseguradora',done:false},{t:'Respuesta / propuesta recibida',done:false}]})" title="Solicitar condiciones de renovación a la aseguradora">🗂 Gestión</button>
          </div>
        </div>`;
      }).join('') || '<span class="muted">Sin pólizas para renovar.</span>'}
      </div>
    </div>`;
  }

  /* ---- Vehículos (detalle por póliza de auto) ---- */
  function vehicleShown(v) {
    const t=v==null?'':String(v).trim();
    return (!t||/^(undefined|null|\[object Object\])$/i.test(t))?'—':t;
  }
  function vehiclePolicyCompare(a,b) {
    const pa=S().get('polizas',a&&a.polizaId)||{},pb=S().get('polizas',b&&b.polizaId)||{};
    const rank=policyBusinessRank(pa)-policyBusinessRank(pb);
    if(rank) return rank;
    const date=policyBusinessDate(pb).localeCompare(policyBusinessDate(pa));
    if(date) return date;
    return String(a&&a.id||'').localeCompare(String(b&&b.id||''));
  }
  function canonicalVehicle(v) {
    if(!v||typeof v!=='object') return v;
    try {
      const n=Orbit.policyReceipts&&typeof Orbit.policyReceipts.normalizeVehicle==='function' ? Orbit.policyReceipts.normalizeVehicle(v) : null;
      return n?Object.assign({},v,n,{id:v.id,polizaId:v.polizaId,clienteId:v.clienteId,versionOfVehicleId:v.versionOfVehicleId||n.versionOfVehicleId||''}):Object.assign({},v);
    } catch(e) { return Object.assign({},v); }
  }
  function vehicleLineageRoot(v,byId) {
    let root=String(v&&v.id||''),parent=String(v&&v.versionOfVehicleId||''),seen=new Set();
    while(parent&&!seen.has(parent)){seen.add(parent);root=parent;const p=byId.get(parent);parent=String(p&&p.versionOfVehicleId||'');}
    return root;
  }
  function vehiclePlateKey(v) {
    return String(v&&v.placa||'').trim().toUpperCase().replace(/[^A-Z0-9]/g,'');
  }
  function tabVehiculos(cid, r) {
    const rawVs = q.vehiculosDe(cid);
    const vs = rawVs.map(canonicalVehicle);
    if (!vs.length) return `<div class="card pad"><span class="muted">Este cliente no tiene vehículos asegurados.</span></div>`;
    const groups = new Map(), ambiguous=[];
    const byId=new Map(vs.filter(v=>v&&v.id).map(v=>[String(v.id),v]));
    const referenced=new Set(vs.map(v=>String(v&&v.versionOfVehicleId||'')).filter(Boolean));
    vs.forEach(v=>{
      const plate=vehicleShown(v.placa),plateKey=vehiclePlateKey(v),root=vehicleLineageRoot(v,byId),hasLineage=!!String(v&&v.versionOfVehicleId||'')||referenced.has(String(v&&v.id||''));
      const linkedPolicy=S().get('polizas',v.polizaId)||{},linkedCurrent=policyBusinessRank(linkedPolicy)<=1;
      if(!hasLineage&&!plateKey&&!linkedCurrent){ambiguous.push(v);return;}
      const key=plateKey?('plate:'+plateKey):(hasLineage?('lineage:'+root):('current:'+String(v.id||v.polizaId||'')));
      if(!groups.has(key))groups.set(key,[]);groups.get(key).push(v);
    });
    const cards=Array.from(groups.entries()).map(([groupKey,records])=>{
      records.sort(vehiclePolicyCompare);
      const v=records[0],p=S().get('polizas',v.polizaId),historyRecords=records.filter(h=>String(h.id)!==String(v.id));
      const historyLabel='vigencia(s) anterior(es) de este vehículo';
      const history=historyRecords.length?`<details style="margin-top:12px"><summary style="cursor:pointer;font-size:12.5px;font-weight:700;color:var(--ink-2)">${historyRecords.length} ${historyLabel}</summary><div style="display:grid;gap:7px;margin-top:9px">${historyRecords.map(h=>{const hp=S().get('polizas',h.polizaId)||{};return `<div style="padding:8px 10px;border:1px solid var(--line);border-radius:10px;font-size:12px"><b>${U.esc(vehicleShown(h.marca))} ${U.esc(vehicleShown(h.linea))} · ${U.esc(vehicleShown(h.placa))}</b><div class="muted">${U.esc(vehicleShown(hp.numero))} · ${U.fmtDate(hp.vigenciaInicio)} → ${U.fmtDate(hp.vigenciaFin)} · ${U.esc(vehicleShown(hp.estado))}</div><div style="margin-top:6px;display:flex;gap:6px;flex-wrap:wrap"><button class="btn ghost sm" onclick="Orbit.modules.cliente360.verVehiculo('${h.id}')">Ver registro</button><button class="btn ghost sm" onclick="Orbit.modules.cliente360.verPoliza('${h.polizaId}')">Ver póliza</button></div></div>`;}).join('')}</div></details>`:'';
      return `<div class="card pad" data-vehicle-current-card="1" data-vehicle-current-id="${U.esc(String(v.id||''))}" data-vehicle-policy-id="${U.esc(String(v.polizaId||''))}" data-vehicle-plate-key="${U.esc(vehiclePlateKey(v))}" data-vehicle-history-count="${historyRecords.length}"><div style="display:flex;align-items:center;gap:12px;margin-bottom:12px"><span style="width:46px;height:46px;border-radius:11px;background:var(--red-soft);display:grid;place-items:center;font-size:22px">🚗</span><div><b style="font-family:var(--f-display);font-size:16px">${U.esc(vehicleShown(v.marca))} ${U.esc(vehicleShown(v.linea))}</b><div class="muted mono" style="font-size:12px">${U.esc(vehicleShown(v.placa))} · ${U.esc(vehicleShown(v.anio))}</div></div><span class="badge ${p && p.estado === 'Vigente' ? 'ok' : p && p.estado === 'Por renovar' ? 'warn' : 'neutral'}" style="margin-left:auto">${p ? U.esc(vehicleShown(p.estado)) : '—'}</span></div><div style="display:grid;grid-template-columns:1fr 1fr;gap:9px;font-size:12.5px">${vrow('Uso',v.uso)}${vrow('Color',v.color)}${vrow('Chasis (VIN)',v.chasis)}${vrow('Motor',v.motor)}${vrow('Suma asegurada',U.money(v.sumaAsegurada,p?p.moneda:'GTQ'))}${vrow('Póliza',p?p.numero:'—')}</div><div style="margin-top:12px;display:flex;gap:8px;flex-wrap:wrap"><button class="btn ghost sm" onclick="Orbit.modules.cliente360.verVehiculo('${v.id}')">Ver vehículo</button><button class="btn ghost sm" onclick="Orbit.modules.cliente360.editarVehiculo&&Orbit.modules.cliente360.editarVehiculo('${v.id}')">Editar vehículo</button><button class="btn ghost sm" onclick="Orbit.modules.cliente360.verPoliza('${v.polizaId}')">Ver póliza</button><button class="btn ghost sm" onclick="Orbit.importa.open('polizas')">Importar documentos</button></div>${history}</div>`;
    });
    const unresolved=ambiguous.length?`<div class="card pad" data-vehicle-identity-incomplete="1" style="grid-column:1/-1;border-left:3px solid var(--warn)"><b>Pendientes de relacionar o revisar</b><div class="muted" style="margin:5px 0 10px">Estos registros conservan su historial, pero necesitan una relación o identidad suficiente antes de mostrarse como un mismo vehículo.</div><div style="display:grid;gap:7px">${ambiguous.sort(vehiclePolicyCompare).map(h=>{const hp=S().get('polizas',h.polizaId)||{};return `<div style="padding:8px 10px;border:1px solid var(--line);border-radius:10px"><b>${U.esc(vehicleShown(h.marca))} ${U.esc(vehicleShown(h.linea))}</b><div class="muted">${U.esc(vehicleShown(hp.numero))} · ${U.fmtDate(hp.vigenciaInicio)} → ${U.fmtDate(hp.vigenciaFin)} · ${U.esc(vehicleShown(hp.estado))}</div><div style="margin-top:6px;display:flex;gap:6px"><button class="btn ghost sm" onclick="Orbit.modules.cliente360.verVehiculo('${h.id}')">Ver registro</button><button class="btn ghost sm" onclick="Orbit.modules.cliente360.verPoliza('${h.polizaId}')">Ver póliza</button></div></div>`;}).join('')}</div></div>`:'';
    return `<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(320px,1fr));gap:14px">${cards.join('')}${unresolved}</div>`;
  }
  function vrow(k,v){return `<div><div style="font-size:12px;font-weight:600;color:var(--ink-2);text-transform:uppercase;letter-spacing:.035em">${k}</div><div style="font-weight:500;margin-top:2px">${U.esc(vehicleShown(v))}</div></div>`; }

  /* ---- Documentos del cliente · Drive como repositorio documental ---- */
  function tabDocumentos(cid, r) {
    const cli = S().get('clientes', cid) || r.cli || {};
    const docs = Array.isArray(cli.documentos) ? cli.documentos : [];
    const uploadStatus = Orbit.secureResources && Orbit.secureResources.documentUploadStatus
      ? Orbit.secureResources.documentUploadStatus({ entidad: 'cliente', entidadId: cid, clienteId: cid })
      : { available: false, status: 'checking', backendPersistent: true };
    const canManageDocs = !!(Orbit.access && Orbit.access.can && (Orbit.access.can('cliente360','manage_documents') || Orbit.access.can('cliente360','edit')));
    const directUpload = canManageDocs && uploadStatus && uploadStatus.available === true && uploadStatus.uploadAvailable !== false;
    const needsBootstrap = canManageDocs && uploadStatus && uploadStatus.bootstrapRequired === true;
    const cards = docs.map((d, i) => '<div class="card pad" style="display:flex;gap:12px;align-items:center">'
      + '<div style="font-size:24px">📄</div><div style="flex:1;min-width:0"><b style="font-family:var(--f-display);font-size:13.5px">' + U.esc(d.nombre || ('Documento ' + (i + 1))) + '</b>'
      + '<div class="muted" style="font-size:11.5px;margin-top:3px">' + U.esc(d.categoria || 'Expediente') + ' · ' + U.esc(d.origen || 'Drive') + (d.creado ? ' · ' + U.esc(d.creado) : '') + '</div></div>'
      + '<button class="btn ghost sm" data-client-doc="' + i + '">Abrir</button></div>').join('');
    return '<div class="card pad" style="margin-bottom:12px"><div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap">'
      + '<div><b style="font-family:var(--f-display);font-size:16px">📎 Documentos del cliente</b><div class="muted" style="font-size:12px;margin-top:4px">Drive es el repositorio documental; Gravicentra controla el acceso según tu rol y alcance.</div></div>'
      + '<div style="display:flex;gap:8px;flex-wrap:wrap">'
      + (cli.driveLink ? '<a class="btn ghost sm" href="' + U.esc(cli.driveLink) + '" target="_blank" rel="noopener">📁 Abrir en Drive</a>' : '')
      + (canManageDocs ? '<button class="btn ghost sm" data-doc-intelligent>🧠 Importar y extraer datos</button>' : '')
      + (needsBootstrap ? '<button class="btn ghost sm" data-doc-bootstrap>⚙ Configurar Drive</button>' : '')
      + (canManageDocs ? '<button class="btn primary sm" data-doc-upload>' + (directUpload ? '⬆ Cargar documento' : '📎 Cargar documento') + '</button>' : '')
      + '</div></div>'
      + (needsBootstrap ? '<div class="cfg-note" style="margin-top:12px">Drive requiere una configuración administrativa única. Después, los usuarios autorizados trabajarán con el expediente sin conectar cuentas Google.</div>' : '')
      + '</div><div style="display:grid;gap:10px">' + (cards || '<div class="card pad" style="text-align:center;color:var(--ink-2);padding:28px">Todavía no hay documentos con vínculo Drive confirmado en esta ficha.</div>') + '</div>';
  }

  function wireDocumentos(cid) {
    const body = document.getElementById('c360-body');
    if (!body) return;
    const cli = S().get('clientes', cid) || {};
    body.querySelectorAll('[data-client-doc]').forEach(btn => btn.addEventListener('click', () => {
      const d = (Array.isArray(cli.documentos) ? cli.documentos : [])[+btn.dataset.clientDoc];
      if (!d) return;
      if (Orbit.documentViewer && typeof Orbit.documentViewer.open === 'function') Orbit.documentViewer.open(d, { context: { entidad: 'cliente', entidadId: cid, clienteId: cid } });
      else {
        const url = String(d.driveUrl || d.externalUrl || d.url || '').trim();
        if (/^https:\/\/[^\s]+$/i.test(url)) window.open(url, '_blank', 'noopener,noreferrer');
      }
    }));
    async function ensureRepository() {
      const provider = Orbit.productDriveDocumentProviderP0;
      if (!provider || typeof provider.probe !== 'function') { c360toast('El repositorio documental no está disponible.'); return false; }
      const st = await provider.probe(true);
      if (!st || st.available !== true) { c360toast((st && st.message) || 'El repositorio documental no está disponible.'); return false; }
      return true;
    }
    // R84: document provider status resolves asynchronously. If the first render
    // happened while status was still "checking", refresh this tab once when
    // the backend confirms that the tenant needs its one-time Drive bootstrap.
    const driveProvider = Orbit.productDriveDocumentProviderP0;
    const activeDriveRole = (() => {
      try { return String(Orbit.session && Orbit.session.rol ? Orbit.session.rol() : '').trim(); }
      catch (_) { return ''; }
    })();
    const mayBootstrapDrive = /^(Dirección|Direccion|SuperAdmin|AdminTenant|Admin)$/i.test(activeDriveRole);
    if (driveProvider && typeof driveProvider.probe === 'function' && mayBootstrapDrive && !body.querySelector('[data-doc-bootstrap]')) {
      driveProvider.probe(true).then(st => {
        if (!st || st.bootstrapRequired !== true) return;
        if (document.getElementById('c360-body') !== body || tab !== 'documentos') return;
        Orbit.modules.cliente360.reabrir(cid, 'documentos');
      }).catch(() => {});
    }

    const bootstrap = body.querySelector('[data-doc-bootstrap]');
    if (bootstrap) bootstrap.addEventListener('click', async () => {
      const provider = Orbit.productDriveDocumentProviderP0;
      if (!provider || typeof provider.bootstrap !== 'function') { c360toast('La configuración administrativa de Drive no está disponible.'); return; }
      bootstrap.disabled = true;
      const out = await provider.bootstrap();
      bootstrap.disabled = false;
      c360toast((out && out.ok === true) ? 'Drive quedó conectado de forma persistente para el tenant.' : ((out && out.message) || 'No fue posible configurar Drive.'));
      Orbit.modules.cliente360.reabrir(cid, 'documentos');
    });
    const upload = body.querySelector('[data-doc-upload]');
    if (upload) upload.addEventListener('click', async () => {
      if (!(await ensureRepository())) return;
      Orbit.importa.open('documentos', { multi: true, modo: 'documental', scope: { cid, nombre: cli.nombre || 'Cliente' }, onDone: () => Orbit.modules.cliente360.reabrir(cid, 'documentos') });
    });
    const intelligent = body.querySelector('[data-doc-intelligent]');
    if (intelligent) intelligent.addEventListener('click', async () => {
      if (!(await ensureRepository())) return;
      Orbit.importa.open('documentos', { multi: true, modo: 'inteligente', scope: { cid, nombre: cli.nombre || 'Cliente' }, onDone: () => Orbit.modules.cliente360.reabrir(cid, 'documentos') });
    });
  }

  /* ---- Recibos y cobros (filtro por póliza + confirmar cobro) ---- */
  let recPolFiltro = {};  // por cliente: polizaId seleccionada
  function tabRecibos(cid, r) {
    const cobAll = r.cob.slice().sort((a, b) => String(a.vence||'').localeCompare(String(b.vence||'')));
    const polis = S().where('polizas', p => p.clienteId === cid);
    const sel = recPolFiltro[cid] || 'todas';
    const cob = sel === 'todas' ? cobAll : cobAll.filter(c => c.polizaId === sel);
    const pend = cob.filter(c => c.estado === 'Pendiente' || c.estado === 'Vencido');
    const cobradoPorMoneda = sourceCurrencyTotals(cob.filter(c => c.estado === 'Pagado'), c => c.monto,
      c => c.moneda || ((S().get('polizas', c.polizaId) || {}).moneda));
    const ident = (p) => {
      const v = S().where('vehiculos', x => x.polizaId === p.id)[0];
      return v ? ([v.marca,v.linea].filter(x=>x && !/^(undefined|null)$/i.test(String(x).trim())).join(' ') + (v.placa && !/^(undefined|null)$/i.test(String(v.placa).trim()) ? ' · ' + v.placa : '')) : (p.concepto || p.subramo || p.ramo);
    };
    const opts = `<option value="todas" ${sel === 'todas' ? 'selected' : ''}>Todas las pólizas (${cobAll.length})</option>` +
      polis.map(p => `<option value="${p.id}" ${sel === p.id ? 'selected' : ''}>${p.numero} · ${(q.aseguradora(p.aseguradoraId) || {}).nombre || ''} · ${U.esc(ident(p))}</option>`).join('');
    return `<div style="display:grid;grid-template-columns:repeat(3,1fr);gap:12px;margin-bottom:14px">
      ${miniStat('Recibos' + (sel === 'todas' ? ' del cliente' : ' de la póliza'), String(cob.length), '')}
      ${miniStat('Por confirmar', String(pend.length), pend.length ? 'warn' : 'ok')}
      ${miniStat('Confirmado', currencyTotalsHtml(cobradoPorMoneda), 'ok')}
    </div>
    <div class="card" style="overflow:hidden">
      <div style="padding:12px 14px;border-bottom:1px solid var(--line);display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap">
        <b style="font-family:var(--f-display);font-size:15px">Recibos por forma de pago</b>
        <label style="display:flex;align-items:center;gap:7px;font-size:12.5px;color:var(--ink-2)">Póliza:
          <select id="rec-pol-filtro" class="o-sel" style="min-width:240px;padding:6px 10px">${opts}</select></label>
      </div>
      <div style="overflow-x:auto"><table class="tbl">
        <thead><tr><th>Recibo</th><th>Póliza</th><th>Forma de pago</th><th>Cuota</th><th class="num">Monto</th><th>Vence</th><th>Estado</th><th></th></tr></thead>
        <tbody>${cob.map(c => {
          const p = S().get('polizas', c.polizaId);
          const aplicable = c.estado === 'Pendiente' || c.estado === 'Vencido';
          return `<tr class="clickable" onclick="Orbit.modules.cobros.detalle('${c.id}')">
            <td class="mono" style="font-size:12px">REC-${c.id.slice(-5).toUpperCase()}</td>
            <td class="mono" style="font-size:12px">${p ? p.numero : '—'}</td>
            <td>${p ? U.esc(policyPaymentMethod(p)) : '—'}</td>
            <td>${c.cuota}</td>
            <td class="num">${U.money(c.monto, c.moneda)}</td>
            <td style="font-size:12.5px">${U.fmtDate(c.vence)}</td>
            <td>${cobBadge(c)}</td>
            <td style="text-align:right" onclick="event.stopPropagation()">${c.reportado && !c.validadoReporte && aplicable ? `<button class="btn primary sm" data-validar="${c.id}">Aplicar pago</button>` : (aplicable ? `<button class="btn primary sm" data-apply="${c.id}">Aplicar pago</button>` : (c.estado === 'Pagado' ? '<span class="badge ok">Pago aplicado</span>' : '<span class="muted">—</span>'))}</td>
          </tr>`;
        }).join('') || '<tr><td colspan="8" class="muted" style="text-align:center;padding:20px">Sin recibos para esta póliza.</td></tr>'}</tbody>
      </table></div>
      <div style="padding:11px 14px;border-top:1px solid var(--line);font-size:12.5px;color:var(--ink-3)">Filtra por póliza para no mezclar recibos. <b>Aplicar pago</b> usa el mismo comando canónico de Cobros y cartera; clic en la fila abre el detalle. La conciliación del pago se realiza después, en la pestaña Cobros.</div>
    </div>`;
  }
  function wireRecibos(cid) {
    document.querySelectorAll('[data-apply]').forEach(b => b.addEventListener('click', () => aplicarPago(b.dataset.apply, cid)));
    document.querySelectorAll('[data-validar]').forEach(b => b.addEventListener('click', () => { if (Orbit.modules.cobros && Orbit.modules.cobros.validarReporte) Orbit.modules.cobros.validarReporte(b.dataset.validar); }));
    const f = document.getElementById('rec-pol-filtro');
    if (f) f.addEventListener('change', () => { recPolFiltro[cid] = f.value; tab = 'recibos'; detalle(cid); });
  }

  /* ---- Registrar pago: Cliente 360 reutiliza exactamente el owner canónico de Cobros ---- */
  function aplicarPago(cobroId, cid) {
    if (Orbit.modules && Orbit.modules.cobros && typeof Orbit.modules.cobros.aplicarPago === 'function') {
      return Orbit.modules.cobros.aplicarPago(cobroId);
    }
    U.toast('Aplicación canónica de pagos no disponible.');
  }

  /* ---- Comisiones ---- */
  function tabComis(cid, r) {
    const com = r.com.slice().sort((a, b) => String(b.periodo||'').localeCompare(String(a.periodo||'')));
    const tot = com.reduce((s, c) => s + c.monto, 0);
    const liq = com.filter(c => c.estado === 'Liquidada').reduce((s, c) => s + c.monto, 0);
    const vendedor = Math.round(tot * 0.6), empresa = tot - vendedor; // split demo 60/40
    return `<div style="display:grid;grid-template-columns:repeat(${verEmpresa() ? 4 : 3},1fr);gap:12px;margin-bottom:14px">
      ${miniStat('Comisión vendedor', U.money(vendedor, r.moneda), 'ok')}
      ${verEmpresa() ? miniStat('Comisión empresa 🔒', U.money(empresa, r.moneda), '') : ''}
      ${miniStat('Liquidada', U.money(liq, r.moneda), 'ok')}
      ${miniStat('Por liquidar', U.money(tot - liq, r.moneda), 'warn')}
    </div>
    <div class="card" style="padding:11px 14px;margin-bottom:14px;font-size:12.5px;color:var(--ink-3);display:flex;align-items:center;gap:8px">
      <span>🔒</span> La <b>comisión de empresa</b> es información interna; su visibilidad es <b>configurable por rol</b> (hoy ves como <b>${U.esc(ROLE())}</b>). El vendedor solo ve su comisión.
    </div>
    <div class="card" style="padding:11px 14px;margin-bottom:14px;font-size:12.5px;color:var(--ink-2);border-left:3px solid var(--red)">
      <b>Base de cálculo:</b> la comisión se paga sobre <b>prima neta</b> (antes de gastos, impuestos y costos de asistencia) y se <b>causa sobre prima recaudada</b>, no sobre venta. El % por asesor puede ser <b>fijo o variable</b> (se configura en Equipo / Configuración).
    </div>
    <div class="card" style="overflow:hidden"><div style="overflow-x:auto"><table class="tbl">
      <thead><tr><th>Periodo</th><th>Póliza</th><th class="num">Base</th><th class="num">%</th><th class="num">Comisión</th><th>Estado</th></tr></thead>
      <tbody>${com.map(c => {
        const p = S().get('polizas', c.polizaId);
        return `<tr><td class="mono" style="font-size:12.5px">${c.periodo}</td>
          <td><span class="mono" style="font-size:12px">${p ? p.numero : '—'}</span></td>
          <td class="num">${U.money(c.base, c.moneda)}</td>
          <td class="num">${c.pct}%</td>
          <td class="num"><b>${U.money(c.monto, c.moneda)}</b></td>
          <td>${U.estadoBadge(c.estado)}</td></tr>`;
      }).join('')}${com.length === 0 ? '<tr><td colspan="6" class="muted" style="text-align:center;padding:28px">Sin comisiones registradas.</td></tr>' : ''}</tbody>
    </table></div></div>`;
  }

  /* ---- Historial + agregar nota ---- */
  function tabHistorial(cid, r) {
    const acts = actividadesCliente(cid);
    return `<div style="display:grid;grid-template-columns:1.6fr 1fr;gap:16px">
      <div class="card pad">
        <b style="font-family:var(--f-display);font-size:15px">Historial completo</b>
        <div style="margin-top:16px;border-left:2px solid var(--line);padding-left:18px;display:grid;gap:16px">
          ${commercialHistoryNotice()}
          ${acts.map(a => `<div style="position:relative">
            <span style="position:absolute;left:-26px;top:0;width:24px;height:24px;border-radius:50%;background:#fff;border:1px solid var(--line);display:grid;place-items:center;font-size:12px">${a.icon}</span>
            <div style="font-size:13.5px;font-weight:600">${U.esc(a.titulo)}</div>
            <div class="muted" style="font-size:12.5px;margin-top:2px">${U.esc(a.detalle)}</div>
            <div class="muted mono" style="font-size:11px;margin-top:3px">${U.fmtDate(a.fecha)} · ${U.ago(a.fecha)} · ${U.esc(a.actor || (q.asesor(a.asesorId) || {}).nombre || '')}</div>
            ${commercialEventLink(a)}
          </div>`).join('') || '<span class="muted">Sin actividad.</span>'}
        </div>
      </div>
      <div class="card pad" style="align-self:start">
        <b style="font-family:var(--f-display);font-size:15px">Registrar interacción</b>
        <div style="margin-top:12px;display:grid;gap:9px">
          <select id="na-tipo" class="o-sel" style="width:100%">
            <option value="📞|llamada">📞 Llamada</option>
            <option value="💬|whatsapp">💬 WhatsApp</option>
            <option value="✉|email">✉ Correo</option>
            <option value="🤝|reunion">🤝 Reunión</option>
            <option value="📝|nota">📝 Nota</option>
          </select>
          <input id="na-tit" class="o-sel" style="width:100%" placeholder="Título (p. ej. Llamada de seguimiento)">
          <textarea id="na-det" class="o-sel" style="width:100%;min-height:74px;resize:vertical;padding:9px 11px" placeholder="Detalle…"></textarea>
          <button class="btn primary" id="na-save">Agregar al historial</button>
          <div class="muted" style="font-size:11.5px">Queda registrado en el expediente y disponible para Insights y Marketing.</div>
        </div>
      </div>
    </div>`;
  }
  function wireHistorial(cid) {
    const btn = document.getElementById('na-save'); if (!btn) return;
    btn.addEventListener('click', () => {
      const [icon, tipo] = (document.getElementById('na-tipo').value || '📝|nota').split('|');
      const tit = document.getElementById('na-tit').value.trim() || 'Nota';
      const det = document.getElementById('na-det').value.trim() || '—';
      S().insert('actividades', {
        id: 'act' + Date.now(), clienteId: cid, asesorId: S().get('clientes', cid).asesorId,
        tipo, icon, fecha: Orbit.ui.today(), titulo: tit, detalle: det
      });
      detalle(cid);
    });
  }

  /* I6.6: one server-owned, country-scoped advisor roster for Cliente 360.
     Never use the protected/historical asesores store as an assignment selector.
     The source remains Equipos via orbit360AssignableAdvisorRoster. */
  function bindAssignableClientAdvisors(back, selectId, countryEl, saveId, previous) {
    const field=back.querySelector('#'+selectId), save=back.querySelector('#'+saveId);
    const priorId=String(previous?.id||'').trim(),priorCountry=String(previous?.country||'').toUpperCase();
    let sequence=0,ready=false,rows=[],historical=false;
    const allowed=()=>ready&&!!field.value&&
      (rows.some(a=>a.id===field.value) ||
       (historical&&field.value===priorId&&countryEl.value===priorCountry));
    const load=async preferred=>{
      const id=++sequence,country=String(countryEl.value||'').toUpperCase();
      ready=false;rows=[];historical=false;field.disabled=true;save.disabled=true;
      field.dataset.rosterState='loading';
      field.innerHTML='<option value="">Consultando el equipo autorizado…</option>';
      try{
        const api=Orbit.assignableAdvisorRoster;
        if(!api||typeof api.list!=='function'||!['GT','CO'].includes(country))
          throw Error('CANONICAL_ASSIGNABLE_ADVISOR_REQUIRED');
        const response=await api.list(country,{force:true});
        if(!back.isConnected||sequence!==id)return;
        const seen=new Set();
        rows=response.filter(a=>{
          if(!a?.id||!a.nombre||a.assignable!==true||a.roleEligible!==true||a.activo===false||
             ![].concat(a.paises||[]).includes(country)||seen.has(a.id))return false;
          seen.add(a.id);return true;
        });
        field.innerHTML='<option value="">— Seleccionar asesor habilitado —</option>'+
          rows.map(a=>'<option value="'+U.esc(a.id)+'">'+U.esc(a.nombre)+'</option>').join('');
        const wanted=String(preferred||'').trim();
        if(wanted&&rows.some(a=>a.id===wanted))field.value=wanted;
        else if(wanted===priorId&&priorId&&priorCountry===country){
          // Preserve only the same historical assignment, never offer it as a new choice.
          const label=(q.asesor(priorId,country)||{}).nombre||'Asesor histórico';
          field.insertAdjacentHTML('beforeend','<option value="'+U.esc(priorId)+'" data-historical="1">'+
            U.esc(label)+' · asignación histórica</option>');
          field.value=priorId;historical=true;
        }
        ready=true;field.disabled=false;field.dataset.rosterState='ready';
        field.dataset.rosterCountry=country;field.dataset.rosterCount=String(rows.length);
        save.disabled=!allowed();
      }catch(error){
        if(!back.isConnected||sequence!==id)return;
        field.dataset.rosterState='blocked';
        field.innerHTML='<option value="">No se pudo confirmar el equipo; no se guardó ningún cambio</option>';
        field.disabled=true;save.disabled=true;
        try{console.warn('[Gravicentra][Cliente360] CANONICAL_ADVISOR_ROSTER_UNAVAILABLE',{country});}catch(_){}
      }
    };
    field.addEventListener('change',()=>{save.disabled=!allowed();});
    countryEl.addEventListener('change',()=>{void load(countryEl.value===priorCountry?priorId:'');});
    void load(priorId);
    return Object.freeze({allowed,refresh:load});
  }

  /* ---- Editar ficha (modal) ---- */
  // A select without the stored value would show its first option and save it.
  // Keep what the client record has, including an empty value.
  function storedOptions(list, stored) {
    const kept = stored == null ? '' : String(stored);
    const rows = list.map(x => typeof x === 'object' ? { value: String(x.value), label: x.label } : { value: String(x), label: String(x) });
    if (!rows.some(x => x.value === kept)) rows.unshift({ value: kept, label: kept || 'Sin registrar' });
    return rows.map(x => `<option value="${U.esc(x.value)}" ${x.value === kept ? 'selected' : ''}>${U.esc(x.label)}</option>`).join('');
  }
  function markPreviewClientActivity(client, activity, hostname) {
    if (!/^ays-orbit-360-lab--gi-i66-rc-[a-z0-9-]+\.web\.app$/i.test(hostname)) return;
    if (client.__syntheticQa !== true || !/^b4003qa_[A-Za-z0-9._:-]+$/.test(client.id)) return;
    if (activity.clienteId === client.id && activity.id.startsWith('act_cli_edit_' + client.id + '_')) {
      activity.__syntheticQa = true;
    }
  }
  function edit(cid) {
    const c = S().get('clientes', cid); if (!c) return;
    let back = document.getElementById('c360-edit');
    if (back) back.remove();
    back = document.createElement('div');
    back.id = 'c360-edit'; back.className = 'drawer-back open';
    back.style.display = 'grid'; back.style.placeItems = 'center';
    back.innerHTML = `<div class="card" style="width:min(520px,94vw);max-height:90vh;overflow:auto;padding:0">
      <div style="padding:18px 20px;border-bottom:1px solid var(--line);display:flex;justify-content:space-between;align-items:center">
        <b style="font-family:var(--f-display);font-size:17px">Editar ficha del cliente</b>
        <button class="imp-x" id="ce-x">✕</button>
      </div>
      <div style="padding:18px 20px;display:grid;gap:11px">
        ${field('Nombre / Razón social', 'ce-nombre', c.nombre)}
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:11px">
          ${field('Correo', 'ce-email', c.email)}
          ${field('Teléfono', 'ce-tel', c.telefono)}
        </div>
        <label class="ce-l" style="flex-direction:row;align-items:center;gap:8px;font-weight:600"><input type="checkbox" id="ce-cont-chk" ${c.contactoAlt ? 'checked' : ''}> El contacto es diferente al asegurado</label>
        <div id="ce-cont-wrap" style="${c.contactoAlt ? '' : 'display:none'}">${field('Contacto (nombre y teléfono)', 'ce-cont', c.contactoAlt || '')}</div>
        <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:11px">
          <label class="ce-l">País<select id="ce-pais" class="o-sel" style="width:100%">${storedOptions((Orbit.PAISES || []).filter(p => p.id !== 'TODOS').map(p => ({ value: p.id, label: p.label })), c.pais)}</select></label>
          <label class="ce-l">Departamento<select id="ce-depto" class="o-sel" style="width:100%"></select></label>
          <label class="ce-l">Ciudad<select id="ce-ciudad" class="o-sel" style="width:100%"></select></label>
        </div>
        ${field('Dirección', 'ce-dir', c.direccion || '')}
        <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:11px">
          <label class="ce-l">Canal<select id="ce-canal" class="o-sel" style="width:100%">${storedOptions(['Referido', 'Web', 'WhatsApp', 'Campaña', 'Telemarketing', 'Renovación', 'Ops', 'Leads'], c.canal)}</select></label>
          <label class="ce-l">Sexo<select id="ce-sexo" class="o-sel" style="width:100%">${storedOptions([{ value: '', label: '—' }, { value: 'F', label: 'Femenino' }, { value: 'M', label: 'Masculino' }], c.sexo)}</select></label>
          <label class="ce-l">Fecha nac.<input id="ce-nac" type="date" class="o-sel" style="width:100%" value="${c.fechaNac || ''}"></label>
        </div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:11px">
          <label class="ce-l">Asesor<select id="ce-ase" class="o-sel" style="width:100%"><option value="">Consultando el equipo autorizado…</option></select></label>
          <label class="ce-l">Segmento<select id="ce-seg" class="o-sel" style="width:100%">${storedOptions(['Premium', 'Recurrente', 'Estándar', 'Nuevo'], c.segmento)}</select></label>
        </div>
        ${field('Referencia histórica de carpeta Drive (opcional)', 'ce-drive', c.driveLink || '')}
        <label class="ce-l">Notas<textarea id="ce-notas" class="o-sel" style="width:100%;min-height:62px;resize:vertical;padding:9px 11px">${U.esc(c.notas || '')}</textarea></label>
      </div>
      <div style="padding:14px 20px;border-top:1px solid var(--line);display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap">
        <button class="btn ghost" id="ce-delete" style="margin-right:auto;color:var(--danger,var(--red))">Eliminar</button>
        <button class="btn ghost" id="ce-cancel">Cancelar</button>
        <button class="btn primary" id="ce-save">Guardar cambios</button>
      </div>
    </div>`;
    document.body.appendChild(back);
    const closeM = () => back.remove();
    back.addEventListener('click', e => { if (e.target === back) { e.preventDefault(); e.stopPropagation(); c360toast('Usa Guardar cambios o Cancelar para cerrar este formulario.'); } });
    back.querySelector('#ce-x').addEventListener('click', closeM);
    back.querySelector('#ce-cancel').addEventListener('click', closeM);
    const delClient = back.querySelector('#ce-delete');
    if (delClient) delClient.addEventListener('click', async () => {
      if (!Orbit.recordDelete) return c360toast('Eliminación canónica no disponible.');
      delClient.disabled = true;
      try {
        const result = await Orbit.recordDelete.remove('clientes', cid, { label: c.nombre });
        if (result && result.ok) {
          closeM();
          location.hash = '#/cliente360';
          const h = document.getElementById('host');
          if (h) render(h);
          return;
        }
      } catch (error) {
        c360toast('No fue posible confirmar la eliminación.');
      }
      delClient.disabled = false;
    });
    // contacto alterno toggle
    const chk = back.querySelector('#ce-cont-chk');
    chk.addEventListener('change', () => { back.querySelector('#ce-cont-wrap').style.display = chk.checked ? '' : 'none'; });
    // cascada geográfica país → depto → ciudad
    const selPais = back.querySelector('#ce-pais'), selDep = back.querySelector('#ce-depto'), selCiu = back.querySelector('#ce-ciudad');
    function fillDeptos(keepDep, keepCiu) {
      const geo = (Orbit.GEO && Orbit.GEO[selPais.value]) || {};
      selDep.innerHTML = storedOptions(Object.keys(geo), keepDep);
      fillCiudades(keepCiu);
    }
    function fillCiudades(keepCiu) {
      const geo = (Orbit.GEO && Orbit.GEO[selPais.value]) || {};
      selCiu.innerHTML = storedOptions(geo[selDep.value] || [], keepCiu);
    }
    selPais.addEventListener('change', () => fillDeptos());
    selDep.addEventListener('change', () => fillCiudades());
    fillDeptos(c.departamento, c.ciudad);
    const readForm = () => ({
      nombre: val('ce-nombre') || c.nombre,
      email: val('ce-email'), telefono: val('ce-tel'),
      departamento: selDep.value, ciudad: selCiu.value, direccion: val('ce-dir'),
      canal: val('ce-canal'), sexo: val('ce-sexo'), fechaNac: val('ce-nac'), segmento: val('ce-seg'),
      driveLink: val('ce-drive'), notas: val('ce-notas'),
      contactoAlt: chk.checked ? val('ce-cont') : ''
    });
    const opened = readForm();
    const advisorRoster=bindAssignableClientAdvisors(back,'ce-ase',selPais,'ce-save',
      {id:c.asesorId,country:c.pais});
    back.querySelector('#ce-save').addEventListener('click', async () => {
      if(!advisorRoster.allowed())return c360toast('Confirma un asesor habilitado desde Equipo antes de guardar.');
      // Country and advisor scope the write. Every other field travels only if
      // the user changed it in this form.
      const patch = { pais: selPais.value, asesorId: val('ce-ase') }, form = readForm();
      Object.keys(form).forEach(key => { if (form[key] !== opened[key]) patch[key] = form[key]; });
      if (patch.pais !== (c.pais || '')) patch.moneda = patch.pais === 'CO' ? 'COP' : 'GTQ';
      if (Object.keys(patch).length === 2 && patch.pais === (c.pais || '') && patch.asesorId === (c.asesorId || ''))
        return c360toast('No hay cambios para guardar.');
      const opId = 'cli_edit_' + cid + '_' + Date.now().toString(36), save = back.querySelector('#ce-save');
      const activity = { id: 'act_' + opId, clienteId: cid, pais: patch.pais, tenantId: c.tenantId || '', asesorId: patch.asesorId, tipo: 'sistema', icon: '✏', fecha: Orbit.ui.today(), titulo: 'Cliente actualizado', detalle: 'Actualización confirmada desde Cliente 360. Motivo: '+String(back.dataset.pendingAuditReason || 'Corrección operativa'), operacionId: opId };
      markPreviewClientActivity(c, activity, window.location.hostname);
      if (!S().batchDurable) return c360toast('Guardado server-owned no disponible; no se aplicaron cambios.');
      save.disabled = true; save.textContent = 'Guardando…';
      try {
        await S().batchDurable([{ action: 'update', collection: 'clientes', id: cid, payload: patch }, { action: 'insert', collection: 'actividades', id: activity.id, payload: activity }], { requestId: opId, timeoutMs: 20000 });
        closeM(); detalle(cid); c360toast('✓ Cliente actualizado y confirmado.');
      } catch (error) {
        save.disabled = false; save.textContent = 'Guardar cambios'; const localReason=String(error&&error.message||''); const code=String(error&&error.code||(/^[A-Z][A-Z0-9_]{3,95}$/.test(localReason)?localReason:'unavailable')).replace(/[^a-zA-Z0-9/_-]/g,'').slice(0,64); console.warn('[Gravicentra][Cliente360] DURABLE_CLIENT_EDIT_HOLD',{code,collection:'clientes+actividades'}); c360toast('No se confirmó el cambio ('+code+'). El formulario permanece abierto; no se aplicó una actualización parcial.');
      }
    });
  }
  function field(label, id, value) {
    return `<label class="ce-l">${label}<input id="${id}" class="o-sel" style="width:100%" value="${U.esc(value)}"></label>`;
  }
  function val(id) { const el = document.getElementById(id); return el ? el.value.trim() : ''; }

  /* ---- Renovar: modificar No. póliza, aseguradora, prima ---- */
  function renovar(polId) {
    const p = S().get('polizas', polId); if (!p) return;
    const renewal = Orbit.modules && Orbit.modules.renovaciones;
    if (renewal && typeof renewal.registrarAceptacion === 'function') { renewal.registrarAceptacion(polId); return; }
    if (renewal && typeof renewal.solicitarPropuestas === 'function') { renewal.solicitarPropuestas(polId); return; }
    c360toast('La gestión de renovación aún no está disponible. No se modificó la póliza.');
  }

  /* ---- Comparativo inteligente: renovación vs actual ---- */
  function comparativo(polId) {
    const p = S().get('polizas', polId); if (!p) return;
    const asg = q.aseguradora(p.aseguradoraId);
    p.propuestasRenov = p.propuestasRenov || [];
    let back = document.getElementById('c360-edit'); if (back) back.remove();
    back = document.createElement('div'); back.id = 'c360-edit'; back.className = 'drawer-back open';
    back.style.display = 'grid'; back.style.placeItems = 'center';
    document.body.appendChild(back);
    const close = () => back.remove();
    function mejor() {
      // mejor = menor prima entre actual y propuestas
      let best = { id: 'actual', prima: p.prima };
      p.propuestasRenov.forEach(pr => { if (pr.prima > 0 && pr.prima < best.prima) best = { id: pr.id, prima: pr.prima }; });
      return best.id;
    }
    function paint() {
      const props = p.propuestasRenov;
      const bestId = mejor();
      const cols = [{ id: 'actual', asgNombre: (asg ? asg.nombre : 'Actual'), prima: p.prima, suma: p.sumaAsegurada, deducible: p.deducible || '1.0%', asistencia: p.asistencia || 'Básica', actual: true }].concat(props);
      const filas = [
        ['Aseguradora', cols.map(c => `<b>${U.esc(c.asgNombre)}</b>${c.actual ? ' <span class="badge neutral" style="font-size:9px">actual</span>' : ''}`)],
        ['Prima anual', cols.map(c => `${U.money(c.prima, p.moneda)}${c.id === bestId && cols.length > 1 ? ' <span class="badge ok" style="font-size:9px">mejor</span>' : ''}`)],
        ['Suma asegurada', cols.map(c => U.money(c.suma || 0, p.moneda))],
        ['Deducible', cols.map(c => U.esc(c.deducible || '—'))],
        ['Asistencia', cols.map(c => U.esc(c.asistencia || '—'))]
      ];
      back.innerHTML = `<div class="card" style="width:min(760px,96vw);max-height:92vh;overflow:auto;padding:0">
        <div style="padding:18px 20px;border-bottom:1px solid var(--line);display:flex;justify-content:space-between;align-items:center">
          <div><div class="nov-eyebrow">Comparativo de renovación multi-aseguradora</div><b style="font-family:var(--f-display);font-size:17px">${U.esc(p.numero)} · ${p.ramo}</b></div>
          <button class="imp-x" id="cmp-x">✕</button>
        </div>
        <div style="padding:18px 20px">
          <div class="imp-scan" style="margin-bottom:14px"><span class="imp-spark">⚖</span> ${props.length ? ('Comparando <b>' + (cols.length) + ' opciones</b>. La de menor prima está marcada como <b>mejor</b>.') : 'Solicitá propuestas a la misma o a otras aseguradoras y cárgalas para comparar lado a lado.'}</div>
          <div style="overflow-x:auto"><table class="tbl"><tbody>
            ${filas.map((f, ri) => `<tr><td style="font-weight:600;white-space:nowrap">${f[0]}</td>${f[1].map(v => `<td>${v}</td>`).join('')}</tr>`).join('')}
            ${props.length ? `<tr><td></td>${cols.map(c => c.actual ? '<td></td>' : `<td><button class="btn ghost sm cmp-del" data-id="${c.id}">✕ quitar</button></td>`).join('')}</tr>` : ''}
          </tbody></table></div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:16px">
            <button class="btn ghost" id="cmp-add">+ Agregar propuesta</button>
            <button class="btn ghost" id="cmp-pdf">⬇ Cargar propuesta (PDF/imagen)</button>
            <button class="btn ghost" id="cmp-solicitar">🗂 Solicitar a aseguradoras</button>
            <button class="btn primary" id="cmp-enviar" style="margin-left:auto" ${props.length ? '' : 'disabled style="opacity:.4"'}>Preparar comparativo para cliente</button>
          </div>
        </div>
      </div>`;
      back.querySelector('#cmp-x').addEventListener('click', close);
      back.querySelector('#cmp-add').addEventListener('click', addProp);
      back.querySelector('#cmp-pdf').addEventListener('click', () => { Orbit.importa.open('documentos', { scope: { cid: p.clienteId, nombre: (S().get('clientes', p.clienteId) || {}).nombre }, onDone: () => {} }); });
      back.querySelector('#cmp-solicitar').addEventListener('click', () => { Orbit.ciclo.solicitarGestion(p.clienteId, polId); });
      const env = back.querySelector('#cmp-enviar'); if (env && !env.disabled) env.addEventListener('click', () => {
        const cli = S().get('clientes', p.clienteId) || {};
        window.__orbitCompose = { para: cli.email || '', asunto: 'Comparativo de renovación · ' + p.numero, cuerpo: 'Adjunto el comparativo de tu renovación con ' + props.length + ' opción(es).', clienteId: p.clienteId, vinculo: { tipo: 'poliza', id: polId, label: p.numero } };
        location.hash = '#/correo';
        const t = document.createElement('div'); t.className = 'ciclo-toast'; t.textContent = 'Comparativo preparado en Correo; envío real requiere cuenta conectada'; document.body.appendChild(t); setTimeout(() => t.remove(), 2600);
      });
      back.querySelectorAll('.cmp-del').forEach(b => b.addEventListener('click', () => { p.propuestasRenov = p.propuestasRenov.filter(x => x.id !== b.dataset.id); S().update('polizas', polId, { propuestasRenov: p.propuestasRenov }); paint(); }));
    }
    function addProp() {
      const asgs = S().all('aseguradoras').filter(a => a.vinculada !== false);
      let f = document.getElementById('cmp-form'); if (f) f.remove();
      f = document.createElement('div'); f.id = 'cmp-form'; f.className = 'drawer-back open'; f.style.display = 'grid'; f.style.placeItems = 'center'; f.style.zIndex = 98;
      f.innerHTML = `<div class="card" style="width:min(440px,94vw);padding:0">
        <div style="padding:15px 18px;border-bottom:1px solid var(--line);display:flex;justify-content:space-between;align-items:center"><b style="font-family:var(--f-display)">+ Propuesta de renovación</b><button class="imp-x" id="cf-x">✕</button></div>
        <div style="padding:16px 18px;display:grid;gap:10px">
          <label class="ce-l">Aseguradora<select id="cf-asg" class="o-sel">${asgs.map(a => `<option value="${a.id}">${U.esc(a.nombre)}</option>`).join('')}</select></label>
          <div class="cgrid">
            <label class="ce-l">Prima anual<input id="cf-prima" type="number" class="o-sel" value="${Math.round(p.prima * 1.1)}"></label>
            <label class="ce-l">Suma asegurada<input id="cf-suma" type="number" class="o-sel" value="${p.sumaAsegurada || 0}"></label>
            <label class="ce-l">Deducible<input id="cf-ded" class="o-sel" value="1.0%"></label>
            <label class="ce-l">Asistencia<input id="cf-asis" class="o-sel" value="Premium"></label>
          </div>
        </div>
        <div style="padding:13px 18px;border-top:1px solid var(--line);display:flex;gap:8px;justify-content:flex-end"><button class="btn ghost" id="cf-cancel">Cancelar</button><button class="btn primary" id="cf-ok">Agregar</button></div>
      </div>`;
      document.body.appendChild(f);
      const cf = s => f.querySelector(s);
      const closeF = () => f.remove();
      cf('#cf-x').addEventListener('click', closeF); cf('#cf-cancel').addEventListener('click', closeF);
      f.addEventListener('click', e => { if (e.target === f) closeF(); });
      cf('#cf-ok').addEventListener('click', () => {
        const a = S().get('aseguradoras', cf('#cf-asg').value);
        p.propuestasRenov.push({ id: 'pr_' + Date.now().toString(36), aseguradoraId: a.id, asgNombre: a.nombre, prima: +cf('#cf-prima').value || 0, suma: +cf('#cf-suma').value || 0, deducible: cf('#cf-ded').value, asistencia: cf('#cf-asis').value });
        S().update('polizas', polId, { propuestasRenov: p.propuestasRenov });
        closeF(); paint();
      });
    }
    back.addEventListener('click', e => { if (e.target === back) close(); });
    paint();
  }

  /* ---- Detalle de póliza (drawer) ---- */
  function verPoliza(polId) {
    const p = Orbit.store.get('polizas', polId); if (!p) return;
    const cid = p.clienteId, asg = q.aseguradora(p.aseguradoraId);
    const ase = q.asesor(p.asesorId) || (typeof p.asesorNombreVerificado === 'string' && p.asesorNombreVerificado.trim()
      ? { id: p.asesorId, nombre: p.asesorNombreVerificado } : null);
    const veh = q.vehiculoDePoliza(polId);
    const cob = Orbit.store.where('cobros', c => c.polizaId === polId).sort((a, b) => String(a.vence||'').localeCompare(String(b.vence||'')));
    const d = U.daysFromNow(p.vigenciaFin);
    const cur = p.moneda;
    const m2 = (n) => U.money(n, cur);
    // totales del cuadro de recibos
    const sum = (k) => cob.reduce((s, c) => s + (+c[k] || 0), 0);
    let back = document.getElementById('c360-edit'); if (back) back.remove();
    back = document.createElement('div'); back.id = 'c360-edit'; back.className = 'drawer-back open';
    back.style.display = 'grid'; back.style.placeItems = 'center';
    const estBadge = U.estadoBadge(q.policyDisplayStatus(p));
    const renState = renovabilidad(p);
    const renBadge = renState === 'YES' ? '<span class="badge ok">Renovable</span>' : renState === 'NO' ? '<span class="badge neutral">No renovable</span>' : '<span class="badge warn">Renovabilidad pendiente de validar</span>';
    back.innerHTML = `<div class="card" style="width:min(960px,96vw);max-height:92vh;overflow:auto;padding:0">
      <div class="vp-head">
        <div><div class="crumb" style="margin-bottom:4px;color:rgba(255,255,255,.8)">Póliza · ${p.tipoPoliza || 'Individual'}</div>
          <b style="font-family:var(--f-display);font-size:19px;color:#fff">${p.ramo} · ${U.esc(p.producto)}</b>
          <div class="mono" style="font-size:12.5px;margin-top:3px;color:rgba(255,255,255,.85)">${p.numero} · ${asg ? U.esc(asg.nombre) : '—'}</div></div>
        <button class="imp-x" id="vp-x" style="background:rgba(255,255,255,.16);border-color:rgba(255,255,255,.3);color:#fff">✕</button>
      </div>
      <div style="padding:18px 20px;display:grid;gap:16px">
        <div class="vp-tags">${estBadge}${renBadge}${p.multianual ? '<span class="badge info">Multianual</span>' : ''}<span class="badge neutral">${p.contadorRenovaciones || 0} renovaciones</span></div>

        <div class="vp-grid">
          ${vrow('Asesor / vendido por', (ase ? ase.nombre : (p.vendidaPor || '—')))}${vrow('Divisa', p.divisa || p.moneda)}
          ${vrow('Subramo', p.subramo || p.producto)}${vrow('Tipo de póliza', p.tipoPoliza || 'Individual')}
          ${vrow('Vigencia', U.fmtDate(p.vigenciaInicio) + ' → ' + U.fmtDate(p.vigenciaFin))}${vrow('Renueva', d < 0 ? 'venció hace ' + (-d) + ' d' : 'en ' + d + ' d')}
          ${vrow('Suma asegurada', m2(p.sumaAsegurada))}${vrow('Concepto', p.concepto || '—')}
        </div>

        <div class="vp-pay">
          <div class="vp-sec-t">💳 Conducto de pago</div>
          <div class="vp-grid">
            ${vrow('Frecuencia', (p.frecuencia || 'No informada') + ' (' + (cob.length) + (cob.length === 1 ? ' recibo)' : ' recibos)'))}
            ${vrow('Forma de pago', policyPaymentMethod(p) + (p.tarjeta ? ' · ' + p.tarjeta : ''))}
            ${vrow('Conducto', p.conducto || '—')}
            ${vrow('Recargo financiero', (p.gastosFinan > 0 ? p.recargoFinPct + '% · ' + m2(p.gastosFinan) : 'No aplica (contado)'))}
          </div>
        </div>

        <div class="vp-desglose">
          <div class="vp-sec-t">🧾 Desglose de prima</div>
          <table class="vp-dtbl">
            <tr><td>Prima neta</td><td class="num">${m2(p.primaNeta)}</td></tr>
            <tr><td>Gastos de expedición</td><td class="num">${m2(p.gastosEmision)}</td></tr>
            <tr><td>Gastos financieros <span class="muted">(${p.gastosFinan > 0 ? p.recargoFinPct + '%' : '—'})</span></td><td class="num">${m2(p.gastosFinan)}</td></tr>
            <tr><td>Otros / asistencias</td><td class="num">${m2(p.otros)}</td></tr>
            <tr class="vp-sub"><td>Base gravable</td><td class="num">${m2(p.baseGravable)}</td></tr>
            <tr><td>IVA <span class="muted">(${p.ivaPct}%)</span></td><td class="num">${m2(p.ivaMonto)}</td></tr>
            <tr class="vp-tot"><td>Prima total</td><td class="num">${m2(p.prima)}</td></tr>
          </table>
        </div>

        ${coberturaCard(p, veh)}

        <div class="pol-cover">
          <div class="vp-sec-t" style="display:flex;justify-content:space-between;align-items:center">📜 Historial y endosos <button class="btn ghost sm" onclick="Orbit.modules.cliente360.endoso('${polId}')">+ Endoso / gestión</button></div>
          ${histPoliza(p)}
        </div>

        <div>
          <div class="vp-sec-t">📋 Cuadro de recibos</div>
          <div style="overflow-x:auto">
          <table class="tbl vp-rtbl"><thead><tr>
            <th>#</th><th class="num">Neta</th><th class="num">Gastos</th><th class="num">G.Finan</th><th class="num">Otros</th><th class="num">IVA</th><th class="num">Total</th><th>F. límite</th><th>Estado</th>
          </tr></thead>
          <tbody>${cob.map(c => `<tr>
            <td class="mono">${c.cuota}</td>
            <td class="num">${m2(c.neta != null ? c.neta : c.monto)}</td>
            <td class="num">${m2(c.gastosEmision || 0)}</td>
            <td class="num">${m2(c.gastosFinan || 0)}</td>
            <td class="num">${m2(c.otros || 0)}</td>
            <td class="num">${m2(c.iva || 0)}</td>
            <td class="num"><b>${m2(c.monto)}</b></td>
            <td style="font-size:12px">${U.fmtDate(c.fechaLimite || c.vence)}</td>
            <td>${U.estadoBadge(c.estado)}</td></tr>`).join('') || '<tr><td colspan="9" class="muted" style="text-align:center;padding:18px">Sin recibos.</td></tr>'}</tbody>
          <tfoot><tr class="vp-rfoot">
            <td>Total</td><td class="num">${m2(sum('neta'))}</td><td class="num">${m2(sum('gastosEmision'))}</td><td class="num">${m2(sum('gastosFinan'))}</td><td class="num">${m2(sum('otros'))}</td><td class="num">${m2(sum('iva'))}</td><td class="num"><b>${m2(sum('monto'))}</b></td><td colspan="2"></td>
          </tr></tfoot></table>
          </div>
          <div class="muted" style="font-size:11.5px;margin-top:7px">Comisión aseguradora ${p.comAseguradoraPct}% · comisión vendedor ${p.comVendedorPct}% (sobre prima neta). Recibos generados según la forma de pago; el recargo financiero solo aplica en pago fraccionado.</div>
        </div>
      </div>
      <div style="padding:14px 20px;border-top:1px solid var(--line);display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap;position:sticky;bottom:0;background:var(--card)">
        <button class="btn ghost" onclick="Orbit.modules.cliente360.editarPoliza('${polId}')">✏ Editar</button>
        <button class="btn ghost" onclick="Orbit.modules.cliente360.correoPoliza('${polId}')">✉ Correo</button>
        <button class="btn ghost" onclick="Orbit.ciclo.solicitarGestion('${cid}','${polId}')">🗂 Solicitar gestión</button>
        <button class="btn ghost" onclick="Orbit.modules.cliente360.comparativo('${polId}')">⚖ Comparar renovación</button>
        ${renState === 'YES' ? `<button class="btn primary" onclick="Orbit.modules.cliente360.renovar('${polId}')">🔄 Renovar</button>` : ''}
      </div>
    </div>`;
    document.body.appendChild(back);
    const close = () => back.remove();
    back.addEventListener('click', e => { if (e.target === back) close(); });
    back.querySelector('#vp-x').addEventListener('click', close);
  }

  /* ---- Siniestros / Reclamos del cliente ---- */
  function tabSiniestros(cid, r) {
    const arr = Orbit.store.where('reclamos', x => x.clienteId === cid).sort((a, b) => (b.fecha || '').localeCompare(a.fecha || ''));
    const estCol = { 'Pagado': '#1f8a4c', 'Aprobado': '#1f8a4c', 'En análisis': '#c9821b', 'Documentación': '#c9821b', 'Reportado': '#2a6fdb', 'Rechazado': '#C5162E' };
    const head = `<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;flex-wrap:wrap;gap:8px">
      <b style="font-family:var(--f-display);font-size:15px">🚨 Siniestros / Reclamos de ${U.esc(r.cli.nombre)}</b>
      <div style="display:flex;gap:8px">
        <button class="btn ghost sm" onclick="Orbit.importa.open('documentos',{scope:{cid:'${cid}',nombre:'${U.esc(r.cli.nombre)}'},onDone:()=>Orbit.modules.cliente360.reabrir('${cid}','siniestros')})">🧠 Importar bitácora</button>
        <button class="btn primary sm" onclick="Orbit.modules.cliente360.nuevoReclamo('${cid}')">+ Reclamo</button>
      </div>
    </div>`;
    if (!arr.length) return head + `<div class="card pad" style="text-align:center;color:var(--ink-2);padding:30px">Sin siniestros registrados. Podés <b>importar la bitácora</b> que envíe la aseguradora o <b>crear un reclamo manual</b>.</div>`;
    return head + arr.map(s => {
      const pol = Orbit.store.get('polizas', s.polizaId);
      const asg = Orbit.store.get('aseguradoras', s.aseguradoraId);
      const col = estCol[s.estado] || '#6b7280';
      const bit = (s.bitacora || []).map(b => `<div style="display:flex;gap:10px;padding:7px 0;border-top:1px solid var(--line)"><span style="color:var(--ink-3);font-size:11.5px;min-width:120px">${U.esc(b.ts || '')}</span><div><b style="font-size:12.5px">${U.esc(b.t || '')}</b> <span class="muted" style="font-size:11px">· ${U.esc(b.user || '')}</span><div style="font-size:12px;color:var(--ink-2)">${U.esc(b.d || '')}</div></div></div>`).join('');
      const docs = (s.docs || []).map(d => `<span class="mail-chip">📎 ${U.esc(d)}</span>`).join('');
      return `<details class="card" style="overflow:hidden;margin-bottom:10px"><summary style="list-style:none;cursor:pointer;padding:13px 15px;display:flex;align-items:center;gap:12px">
        <span style="font-size:20px">🚨</span>
        <div style="flex:1;min-width:0"><b style="font-family:var(--f-display);font-size:13.5px">${U.esc(s.numero || s.id)} · ${U.esc(s.tipo || '')}</b>
          <div class="muted" style="font-size:11.5px">${pol ? U.esc(pol.numero) : '—'} · ${asg ? U.esc(asg.nombre) : '—'} · ${U.esc(s.fecha || '')}</div></div>
        <span style="font-weight:700;font-size:12px;color:${col};background:${col}1a;padding:3px 10px;border-radius:20px">${U.esc(s.estado || '')}</span>
        <span style="font-weight:700;font-size:13px;min-width:90px;text-align:right">${U.moneyShort(s.montoReclamado || 0, r.cli.moneda)}</span>
      </summary>
      <div style="padding:0 15px 15px">
        <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin:6px 0 12px">
          <div class="mini-stat"><span>Reclamado</span><b>${U.moneyShort(s.montoReclamado || 0, r.cli.moneda)}</b></div>
          <div class="mini-stat"><span>Aprobado</span><b>${U.moneyShort(s.montoAprobado || 0, r.cli.moneda)}</b></div>
          <div class="mini-stat"><span>Actualizado</span><b>${U.esc(s.actualizado || '—')}</b></div>
        </div>
        ${s.descripcion ? `<p style="font-size:13px;color:var(--ink-2);margin:0 0 10px">${U.esc(s.descripcion)}</p>` : ''}
        ${docs ? `<div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px">${docs}</div>` : ''}
        <b style="font-family:var(--f-display);font-size:12.5px">Bitácora</b>${bit || '<div class="muted" style="font-size:12px">Sin movimientos.</div>'}
        <div style="margin-top:10px;display:flex;gap:8px"><button class="btn ghost sm" onclick="Orbit.modules.cliente360.addBitacora('${s.id}','${cid}')">+ Anotar movimiento</button><button class="btn ghost sm" onclick="window.__orbitCompose={para:'',asunto:'${U.esc((s.numero || '') + ' · ' + r.cli.nombre)}',cuerpo:'',clienteId:'${cid}',vinculo:{tipo:'reclamo',id:'${s.id}',label:'${U.esc(s.numero || s.id)}'}};location.hash='#/correo'">✉ Preparar correo aseguradora</button></div>
      </div></details>`;
    }).join('');
  }

  /* ---- Correos del cliente (capa Orbit.correo) ---- */
  function tabCorreos(cid, r) {
    const arr = (Orbit.correo ? Orbit.correo.deCliente(cid) : []).sort((a, b) => (b.fecha + b.hora).localeCompare(a.fecha + a.hora));
    return `<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;flex-wrap:wrap;gap:8px">
      <b style="font-family:var(--f-display);font-size:15px">Correos de ${U.esc(r.cli.nombre)}</b>
      <div style="display:flex;gap:8px"><button class="btn ghost sm" onclick="location.hash='#/correo'">Abrir bandeja</button><button class="btn primary sm" onclick="window.__orbitCompose={para:'${U.esc(r.cli.email || '')}',asunto:'',cuerpo:'',clienteId:'${cid}',vinculo:{tipo:'cliente',id:'${cid}',label:'${U.esc(r.cli.nombre)}'}};location.hash='#/correo'">✏ Redactar</button></div>
    </div>
    ${arr.length ? `<div class="card" style="overflow:hidden"><div style="overflow-x:auto"><table class="tbl">
      <thead><tr><th></th><th>Asunto</th><th>De / Para</th><th>Vínculo</th><th>Fecha</th></tr></thead>
      <tbody>${arr.map(c => `<tr class="clickable" onclick="location.hash='#/correo'">
        <td>${c.direccion === 'entrante' ? '📥' : '📤'}</td>
        <td><b style="font-size:12.5px">${c.leido ? '' : '🔵 '}${U.esc(c.asunto)}</b></td>
        <td style="font-size:12px">${U.esc(c.direccion === 'entrante' ? c.remitenteNombre : c.para)}</td>
        <td>${c.vinculo ? `<span class="badge info" style="font-size:10px">🔗 ${U.esc(c.vinculo.label)}</span>` : '<span class="muted" style="font-size:11px">—</span>'}</td>
        <td style="font-size:12px">${U.fmtDate(c.fecha)}</td></tr>`).join('')}</tbody></table></div></div>`
      : `<div class="card pad" style="text-align:center;color:var(--ink-3)">Sin correos vinculados a este cliente. <a style="color:var(--red);cursor:pointer" onclick="location.hash='#/correo'">Abrir la bandeja</a> para vincular.</div>`}`;
  }

  /* ---- Qué cubre la póliza (según tipo) ---- */
  function coberturaCard(p, veh) {
    if (veh) {
      return `<div class="pol-cover"><div class="vp-sec-t">🚗 Qué cubre · Vehículo</div>
        <b style="font-family:var(--f-display);font-size:15px">${U.esc(veh.marca)} ${U.esc(veh.linea)} ${veh.anio}</b>
        <div class="vp-grid" style="margin-top:9px;font-size:12.5px">${vrow('Placa', veh.placa)}${vrow('Uso', veh.uso)}${vrow('Chasis', veh.chasis)}${vrow('Motor', veh.motor)}</div>
        <div style="margin-top:11px"><button class="btn ghost sm" onclick="Orbit.modules.cliente360.verVehiculo('${veh.id}')">Ver detalle completo del vehículo →</button></div></div>`;
    }
    const tipoBien = { 'Hogar': '🏠 Inmueble', 'Incendio y Líneas Aliadas': '🏠 Inmueble', 'Incendio y Terremoto': '🏠 Inmueble', 'Daños': '🏢 Bien / patrimonio', 'Vida': '👤 Persona asegurada', 'Gastos Médicos': '👪 Grupo asegurado', 'Salud': '👪 Grupo asegurado', 'Fianzas': '📄 Contrato afianzado', 'Cumplimiento': '📄 Contrato', 'Transporte': '📦 Mercancía / carga', 'RC': '⚖ Responsabilidad', 'Responsabilidad Civil': '⚖ Responsabilidad', 'Accidentes': '👤 Persona', 'Accidentes Personales': '👤 Persona' };
    const lbl = tipoBien[p.ramo] || '📋 Bien asegurado';
    return `<div class="pol-cover"><div class="vp-sec-t">${lbl.split(' ')[0]} Qué cubre</div>
      <b style="font-family:var(--f-display);font-size:14px">${lbl.replace(/^\S+\s/, '')}: ${U.esc(p.concepto || p.producto)}</b>
      <div class="vp-grid" style="margin-top:9px;font-size:12.5px">${vrow('Suma asegurada', U.money(p.sumaAsegurada, p.moneda))}${vrow('Subramo', p.subramo || p.producto)}</div>
      <div class="muted" style="font-size:11px;margin-top:8px">El detalle del riesgo (inmueble, grupo familiar, contrato) se administra de forma transversal y se amplía al cargar el documento de la póliza.</div></div>`;
  }

  /* ---- Historial de la póliza (emisión + endosos) ---- */
  function histPoliza(p) {
    const ev = (p.historial || []).slice();
    ev.unshift({ icon: '✳', fecha: p.vigenciaInicio, t: 'Emisión de póliza', d: p.producto + ' · ' + ((q.aseguradora(p.aseguradoraId) || {}).nombre || '') });
    ev.sort((a, b) => (b.fecha || '').localeCompare(a.fecha || ''));
    return `<div class="pol-hist">${ev.map(e => `<div class="pol-hev"><div class="pol-hev-i">${e.icon || '•'}</div><div><div class="pol-hev-t">${U.esc(e.t)}</div><div class="pol-hev-d">${U.fmtDate(e.fecha)}${e.d ? ' · ' + U.esc(e.d) : ''}</div></div></div>`).join('')}</div>`;
  }

  /* ---- Endoso / gestión que modifica la póliza (manual · importar · inteligente) ---- */
  function endoso(polId) {
    const p = S().get('polizas', polId); if (!p) return;
    const tipos = ['Endoso de aumento de suma', 'Endoso de reducción', 'Sustitución de vehículo', 'Cambio de propietario', 'Inclusión de beneficiario', 'Modificación de cobertura', 'Endoso de cancelación parcial'];
    let back = document.getElementById('c360-endoso'); if (back) back.remove();
    back = document.createElement('div'); back.id = 'c360-endoso'; back.className = 'drawer-back open';
    back.style.display = 'grid'; back.style.placeItems = 'center'; back.style.zIndex = 96;
    back.innerHTML = `<div class="card" style="width:min(520px,94vw);max-height:90vh;overflow:auto;padding:0">
      <div style="padding:18px 20px;border-bottom:1px solid var(--line);display:flex;justify-content:space-between;align-items:center">
        <b style="font-family:var(--f-display);font-size:17px">📜 Endoso / gestión · ${p.numero}</b>
        <button class="imp-x" id="en-x">✕</button></div>
      <div style="padding:18px 20px;display:grid;gap:12px">
        <div class="seg"><button class="seg-b active" data-mode="manual">✍ Manual</button><button class="seg-b" data-mode="import">⬇ Importar</button><button class="seg-b" data-mode="ia">✨ Inteligente</button></div>
        <div id="en-import" style="display:none"><div class="cfg-note">Cargá el documento del endoso (PDF/imagen). El extractor leerá tipo, fecha y montos, y <b>señalará lo que no pueda leer</b>. Quedará en el Drive del cliente.</div><input type="file" id="en-file" class="o-sel" style="margin-top:9px"></div>
        <label class="ce-l">Tipo de endoso<select id="en-tipo" class="o-sel">${tipos.map(t => `<option>${t}</option>`).join('')}</select></label>
        <label class="ce-l">Fecha<input id="en-fecha" class="o-sel" type="date" value="${Orbit.ui.today()}"></label>
        <label class="ce-l">Detalle<textarea id="en-det" class="o-sel" style="min-height:56px;resize:vertical;padding:9px 11px" placeholder="Descripción del cambio que aplica a la póliza…"></textarea></label>
        <div class="cfg-note">Queda registrado en el <b>historial de la póliza</b> y del cliente.</div>
      </div>
      <div style="padding:14px 20px;border-top:1px solid var(--line);display:flex;gap:8px;justify-content:flex-end">
        <button class="btn ghost" id="en-cancel">Cancelar</button><button class="btn primary" id="en-ok">Registrar endoso</button></div>
    </div>`;
    document.body.appendChild(back);
    const close = () => back.remove();
    back.addEventListener('click', e => { if (e.target === back) close(); });
    back.querySelector('#en-x').addEventListener('click', close);
    back.querySelector('#en-cancel').addEventListener('click', close);
    back.querySelectorAll('.seg-b').forEach(b => b.addEventListener('click', () => { back.querySelectorAll('.seg-b').forEach(x => x.classList.remove('active')); b.classList.add('active'); back.querySelector('#en-import').style.display = b.dataset.mode === 'import' ? '' : 'none'; }));
    back.querySelector('#en-ok').addEventListener('click', () => {
      const tipo = back.querySelector('#en-tipo').value, fecha = back.querySelector('#en-fecha').value, det = back.querySelector('#en-det').value.trim();
      const hist = (p.historial || []).concat([{ icon: '📜', fecha, t: tipo, d: det || '—' }]);
      S().update('polizas', polId, { historial: hist });
      S().insert('actividades', { id: 'act' + Date.now(), clienteId: p.clienteId, asesorId: p.asesorId, tipo: 'sistema', icon: '📜', fecha, titulo: 'Endoso: ' + tipo + ' · ' + p.numero, detalle: det || '' });
      close(); verPoliza(polId);
    });
  }

  /* ---- Editar póliza (administrable) con auto-cálculo de prima ---- */
  function editarPoliza(polId, focusField) {
    const p = S().get('polizas', polId); if (!p) return;
    const cli = S().get('clientes', p.clienteId), pais = cli ? cli.pais : 'GT';
    const asgs = S().all('aseguradoras').filter(a => a && a.vinculada !== false && (!a.pais || String(a.pais).toUpperCase() === String(pais).toUpperCase()));
    const ramos = Orbit.cat.ramosDe(pais); if (p.ramo && ramos.indexOf(p.ramo) < 0) ramos.push(p.ramo);
    const curRamo = p.ramo || ramos[0];
    const frecs = Object.keys(Orbit.primas.FRECUENCIAS);
    const formas = Orbit.primas.FORMAS_PAGO;
    const subOpts = (ramo) => { const s = Orbit.cat.subramosDe(pais, ramo); if (p.subramo && s.indexOf(p.subramo) < 0) s.push(p.subramo); return s; };
    let back = document.getElementById('c360-edit'); if (back) back.remove();
    back = document.createElement('div'); back.id = 'c360-edit'; back.className = 'drawer-back open';
    back.style.display = 'grid'; back.style.placeItems = 'center';
    back.innerHTML = `<div class="card" style="width:min(680px,95vw);max-height:92vh;overflow:auto;padding:0">
      <div style="padding:18px 20px;border-bottom:1px solid var(--line);display:flex;justify-content:space-between;align-items:center">
        <b style="font-family:var(--f-display);font-size:17px">✏ Editar póliza ${p.numero}</b><button class="imp-x" id="ep-x">✕</button></div>
      <div style="padding:18px 20px;display:grid;gap:13px">
        <div class="cgrid">
          <label class="ce-l">N.º de póliza<input id="ep-num" class="o-sel" value="${U.esc(p.numero)}"></label>
          <label class="ce-l">Cliente <span class="muted">(titular)</span><select id="ep-cli" class="o-sel">${p.clienteId ? '' : '<option value="">— Sin cliente (asignar) —</option>'}${S().all('clientes').map(cc => `<option value="${cc.id}" ${cc.id === p.clienteId ? 'selected' : ''}>${U.esc(cc.nombre)}</option>`).join('')}<option value="__nuevo">➕ Crear cliente nuevo…</option></select></label>
          <label class="ce-l">Aseguradora<select id="ep-asg" class="o-sel">${asgs.map(a => `<option value="${a.id}" ${a.id === p.aseguradoraId ? 'selected' : ''}>${U.esc(a.nombre)}</option>`).join('')}</select></label>
          <label class="ce-l">Ramo <span class="muted">(${pais})</span><select id="ep-ramo" class="o-sel">${ramos.map(r => `<option ${r === curRamo ? 'selected' : ''}>${r}</option>`).join('')}<option value="__otro">➕ Otro…</option></select></label>
          <label class="ce-l">Subramo<select id="ep-sub" class="o-sel">${subOpts(curRamo).map(s => `<option ${s === p.subramo ? 'selected' : ''}>${s}</option>`).join('')}<option value="__otro">➕ Otro…</option></select></label>
          <label class="ce-l">Tipo de póliza<select id="ep-tipo" class="o-sel">${['Individual', 'Colectiva', 'Empresarial', 'Flotilla'].map(t => `<option ${t === p.tipoPoliza ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
          <label class="ce-l">Concepto <span class="muted">(auto)</span><input id="ep-concepto" class="o-sel" value="${U.esc(p.concepto || '')}"></label>
          <label class="ce-l">Asesor que comercializó<select id="ep-ase" class="o-sel">${S().all('asesores').map(a => `<option value="${a.id}" ${a.id === p.asesorId ? 'selected' : ''}>${U.esc(a.nombre)}</option>`).join('')}</select></label>
          <label class="ce-l">Vigencia inicio<input id="ep-vini" class="o-sel" type="date" value="${p.vigenciaInicio}"></label>
          <label class="ce-l">Vigencia fin<input id="ep-vfin" class="o-sel" type="date" value="${p.vigenciaFin}"></label>
          <label class="ce-l">Frecuencia<select id="ep-frec" class="o-sel">${frecs.map(f => `<option ${f === p.frecuencia ? 'selected' : ''}>${f}</option>`).join('')}</select></label>
          <label class="ce-l">Forma de pago<select id="ep-forma" class="o-sel">${formas.map(f => `<option ${f === p.formaPago ? 'selected' : ''}>${f}</option>`).join('')}</select></label>
          <label class="ce-l" id="ep-cuotas-wrap" style="display:none">Cantidad de cuotas<input id="ep-cuotas" class="o-sel" type="number" min="1" max="36" value="${p.cuotas || Orbit.primas.cuotasDe(p.frecuencia)}"></label>
          <label class="ce-l" id="ep-renov-wrap">Renovabilidad<select id="ep-renov" class="o-sel"><option value="UNKNOWN" ${renovabilidad(p)==='UNKNOWN'?'selected':''}>Pendiente de validar</option><option value="YES" ${renovabilidad(p)==='YES'?'selected':''}>Renovable</option><option value="NO" ${renovabilidad(p)==='NO'?'selected':''}>No renovable</option></select><small class="muted" style="display:block;margin-top:4px">Selecciona solo según evidencia de la póliza/fuente; si no es suficiente, conserva Pendiente de validar.</small></label>
          <label class="ce-l">Suma asegurada<input id="ep-suma" class="o-sel" type="number" value="${p.sumaAsegurada}"></label>
        </div>
        <div class="vp-desglose">
          <div class="vp-sec-t">🧾 Cálculo de prima <span class="muted">(${pais} · IVA ${Orbit.primas.cfgPais(pais).iva}%)</span></div>
          <div class="cgrid">
            <label class="ce-l">Prima neta<input id="ep-neta" class="o-sel" type="number" value="${p.primaNeta}"></label>
            <label class="ce-l">Gastos de expedición <span class="muted">(auto ${pais === 'GT' ? '5%' : ''})</span><input id="ep-gem" class="o-sel" type="number" value="${p.gastosEmision}"></label>
            <label class="ce-l">Otros / asistencias<input id="ep-otros" class="o-sel" type="number" value="${p.otros || 0}"></label>
            <label class="ce-l">Recargo financiero
              <div style="display:flex;gap:6px"><select id="ep-recmodo" class="o-sel" style="flex:0 0 90px">${[['pct', '%'], ['valor', 'Valor']].map(o => `<option value="${o[0]}" ${(p.recargoFinModo || 'pct') === o[0] ? 'selected' : ''}>${o[1]}</option>`).join('')}</select><input id="ep-rec" class="o-sel" type="number" value="${(p.recargoFinModo === 'valor') ? (p.gastosFinan || 0) : p.recargoFinPct}" style="flex:1"></div></label>
          </div>
          <table class="vp-dtbl" style="margin-top:10px" id="ep-resumen"></table>
          <label class="ce-l ck" style="margin-top:8px"><input type="checkbox" id="ep-auto" checked> Calcular gastos de expedición e IVA automáticamente</label>
        </div>
      </div>
      <div style="padding:14px 20px;border-top:1px solid var(--line);display:flex;gap:8px;justify-content:flex-end">
        <button class="btn ghost" id="ep-cancel">Cancelar</button><button class="btn primary" id="ep-ok">Guardar cambios</button></div>
    </div>`;
    document.body.appendChild(back);
    if (focusField === 'renovabilidad') setTimeout(()=>{const wrap=back.querySelector('#ep-renov-wrap'),el=back.querySelector('#ep-renov');if(wrap&&wrap.scrollIntoView)wrap.scrollIntoView({block:'center'});if(el)el.focus();},0);
    const close = () => back.remove();
    const $ = s => back.querySelector(s);
    back.addEventListener('click', e => { if (e.target === back) close(); });
    $('#ep-x').addEventListener('click', close); $('#ep-cancel').addEventListener('click', close);
    $('#ep-ramo').addEventListener('change', async () => {
      let r = $('#ep-ramo').value;
      if (r === '__otro') { const nv = await Orbit.ui.prompt('Nuevo ramo para ' + pais + ':', { title: 'Nuevo ramo' }); if (nv) { Orbit.cat.addRamo(pais, nv); r = nv; } else { $('#ep-ramo').value = curRamo; r = curRamo; } }
      $('#ep-sub').innerHTML = Orbit.cat.subramosDe(pais, r).map(s => `<option>${s}</option>`).join('') + '<option value="__otro">➕ Otro…</option>';
    });
    $('#ep-sub').addEventListener('change', async () => { if ($('#ep-sub').value === '__otro') { const nv = await Orbit.ui.prompt('Nuevo subramo:', { title: 'Nuevo subramo' }); const r = $('#ep-ramo').value; if (nv && r !== '__otro') { Orbit.cat.addSubramo(pais, r, nv); $('#ep-sub').innerHTML = Orbit.cat.subramosDe(pais, r).map(s => `<option ${s === nv ? 'selected' : ''}>${s}</option>`).join('') + '<option value="__otro">➕ Otro…</option>'; } else $('#ep-sub').selectedIndex = 0; } });
    function recalc() {
      const auto = $('#ep-auto').checked, neta = +$('#ep-neta').value || 0;
      if (auto && pais === 'GT') $('#ep-gem').value = Orbit.primas.r2(neta * 0.05);
      const fraccionado = Orbit.primas.cuotasDe($('#ep-frec').value) > 1;
      const cw = $('#ep-cuotas-wrap'); if (cw) cw.style.display = fraccionado ? '' : 'none';
      const recModo = $('#ep-recmodo').value;
      const opt = { fraccionado, gastosEmision: +$('#ep-gem').value || 0, otros: +$('#ep-otros').value || 0 };
      if (recModo === 'valor') { const v = +$('#ep-rec').value || 0; opt.recargoFinPct = neta > 0 ? Orbit.primas.r2(v / neta * 100) : 0; }
      else opt.recargoFinPct = +$('#ep-rec').value;
      const dd = Orbit.primas.desglose(neta, pais, opt);
      // concepto automático por patrón: Ramo · Subramo · Tipo
      $('#ep-concepto').value = [$('#ep-ramo').value, $('#ep-sub').value, $('#ep-tipo').value].filter(x => x && x !== '__otro').join(' · ');
      $('#ep-resumen').innerHTML = `
        <tr><td>Prima neta</td><td class="num">${U.money(dd.neta, p.moneda)}</td></tr>
        <tr><td>Gastos de expedición</td><td class="num">${U.money(dd.gastosEmision, p.moneda)}</td></tr>
        <tr><td>Gastos financieros ${dd.gastosFinan > 0 ? '(' + dd.recargoPct + '%)' : ''}</td><td class="num">${U.money(dd.gastosFinan, p.moneda)}</td></tr>
        <tr><td>Otros / asistencias</td><td class="num">${U.money(dd.otros, p.moneda)}</td></tr>
        <tr class="vp-sub"><td>Base gravable</td><td class="num">${U.money(dd.baseGravable, p.moneda)}</td></tr>
        <tr><td>IVA (${dd.ivaPct}%)</td><td class="num">${U.money(dd.iva, p.moneda)}</td></tr>
        <tr class="vp-tot"><td>Prima total</td><td class="num">${U.money(dd.total, p.moneda)}</td></tr>`;
      back._d = dd;
    }
    ['#ep-neta', '#ep-gem', '#ep-otros', '#ep-rec', '#ep-recmodo', '#ep-frec', '#ep-auto', '#ep-tipo', '#ep-cuotas'].forEach(s => { const el = $(s); if (el) el.addEventListener('input', recalc); });
    $('#ep-tipo').addEventListener('change', recalc);
    // crear cliente nuevo desde el selector
    const epCli = $('#ep-cli');
    if (epCli) epCli.addEventListener('change', async () => {
      if (epCli.value === '__nuevo') {
        const nom = await Orbit.ui.prompt('Nombre del nuevo cliente:', { title: 'Nuevo cliente' });
        if (nom) {
          const nid = 'cli_' + Date.now().toString(36);
          S().insert('clientes', { id: nid, nombre: nom, tipo: 'Persona', pais: pais, moneda: pais === 'CO' ? 'COP' : 'GTQ', asesorId: $('#ep-ase') ? $('#ep-ase').value : '', identificacion: '', email: '', telefono: '', fechaAlta: new Date().toISOString().slice(0, 10), etiquetas: [], notas: '', driveLink: '' });
          const o = document.createElement('option'); o.value = nid; o.textContent = nom; o.selected = true; epCli.insertBefore(o, epCli.lastChild);
        } else { epCli.value = p.clienteId || ''; }
      }
    });
    // vigencia fin automática = inicio + 1 año (la renovación es anual)
    const vini = $('#ep-vini'), vfin = $('#ep-vfin');
    if (vini && vfin) vini.addEventListener('change', () => { if (vini.value) { const d = new Date(vini.value); d.setFullYear(d.getFullYear() + 1); vfin.value = d.toISOString().slice(0, 10); } });
    recalc();
    $('#ep-ok').addEventListener('click', () => {
      const dd = back._d, frecuencia = $('#ep-frec').value, formaPago = $('#ep-forma').value;
      const cambioPago = frecuencia !== p.frecuencia || formaPago !== p.formaPago || ((+($('#ep-cuotas') ? $('#ep-cuotas').value : 0)) && (+$('#ep-cuotas').value !== (p.cuotas || Orbit.primas.cuotasDe(p.frecuencia))));
      S().update('polizas', polId, {
        numero: $('#ep-num').value || p.numero, aseguradoraId: $('#ep-asg').value, asesorId: $('#ep-ase').value,
        clienteId: ($('#ep-cli') && $('#ep-cli').value && $('#ep-cli').value !== '__nuevo') ? $('#ep-cli').value : p.clienteId,
        ramo: $('#ep-ramo').value === '__otro' ? p.ramo : $('#ep-ramo').value,
        subramo: $('#ep-sub').value === '__otro' ? p.subramo : $('#ep-sub').value,
        tipoPoliza: $('#ep-tipo').value, concepto: $('#ep-concepto').value,
        vigenciaInicio: $('#ep-vini').value, vigenciaFin: $('#ep-vfin').value,
        frecuencia, forma: frecuencia, formaPago,
        cuotas: (Orbit.primas.cuotasDe(frecuencia) > 1 && $('#ep-cuotas')) ? (Math.max(1, +$('#ep-cuotas').value || Orbit.primas.cuotasDe(frecuencia))) : Orbit.primas.cuotasDe(frecuencia),
        renovable: $('#ep-renov').value === 'YES' ? true : $('#ep-renov').value === 'NO' ? false : null, sumaAsegurada: +$('#ep-suma').value || p.sumaAsegurada,
        recargoFinModo: $('#ep-recmodo').value,
        primaNeta: dd.neta, gastosEmision: dd.gastosEmision, gastosFinan: dd.gastosFinan, otros: dd.otros,
        ivaPct: dd.ivaPct, ivaMonto: dd.iva, recargoFinPct: dd.recargoPct, baseGravable: dd.baseGravable, prima: dd.total, primaTotal: dd.total,
        historial: (p.historial || []).concat([{ icon: '✏', fecha: Orbit.ui.today(), t: 'Edición de póliza', d: 'Datos/prima actualizados' + (cambioPago ? ' · recibos pendientes regenerados' : '') }])
      });
      if (cambioPago) regenerarRecibosPendientes(polId);
      close(); verPoliza(polId);
    });
  }

  /* Regenera SOLO los recibos pendientes/vencidos al cambiar forma de pago; preserva los ya pagados. */
  function regenerarRecibosPendientes(polId) {
    const p = S().get('polizas', polId); if (!p) return;
    const cli = S().get('clientes', p.clienteId), pais = cli ? cli.pais : 'GT';
    const cobs = S().where('cobros', c => c.polizaId === polId);
    const pagados = cobs.filter(c => c.estado === 'Pagado');
    const dd = Orbit.primas.desglose(p.primaNeta, pais, { fraccionado: Orbit.primas.cuotasDe(p.frecuencia) > 1, gastosEmision: p.gastosEmision, otros: p.otros, recargoFinPct: p.recargoFinPct });
    const nuevos = Orbit.primas.recibos(dd, { frecuencia: p.frecuencia, cuotas: p.cuotas, vigenciaInicio: p.vigenciaInicio, comAseguradoraPct: p.comAseguradoraPct, comVendedorPct: p.comVendedorPct });
    // elimina los pendientes/vencidos actuales
    cobs.filter(c => c.estado !== 'Pagado').forEach(c => S().remove && S().remove('cobros', c.id));
    // agrega los nuevos que excedan los ya pagados (continúa la numeración)
    nuevos.slice(pagados.length).forEach((rec, i) => {
      S().insert('cobros', {
        id: 'cob' + Date.now() + (i + ''), polizaId: polId, clienteId: p.clienteId, asesorId: p.asesorId,
        cuota: rec.n, monto: rec.total, moneda: p.moneda, neta: rec.neta, gastosEmision: rec.gastosEmision,
        gastosFinan: rec.gastosFinan, otros: rec.otros, iva: rec.iva, comAseguradora: rec.comAseguradora, comVendedor: rec.comVendedor,
        vence: rec.vence, fechaLimite: rec.fechaLimite, fechaPago: null, estado: 'Pendiente', metodo: null, conducto: p.conducto, conciliado: false
      });
    });
  }

  /* ---- Ver detalle de vehículo (desde la póliza) ---- */
  function verVehiculo(vehId) {
    const v = S().get('vehiculos', vehId); if (!v) return;
    const cur = (S().get('clientes', v.clienteId) || {}).moneda || 'GTQ';
    let back = document.getElementById('c360-veh'); if (back) back.remove();
    back = document.createElement('div'); back.id = 'c360-veh'; back.className = 'drawer-back open';
    back.style.display = 'grid'; back.style.placeItems = 'center'; back.style.zIndex = 96;
    back.innerHTML = `<div class="card" style="width:min(540px,94vw);max-height:90vh;overflow:auto;padding:0">
      <div style="padding:18px 20px;background:linear-gradient(120deg,#1f3a5f,#142840);display:flex;justify-content:space-between;align-items:center">
        <b style="font-family:var(--f-display);font-size:17px;color:#fff">🚗 ${U.esc(v.marca)} ${U.esc(v.linea)} ${v.anio}</b>
        <button class="imp-x" id="vh-x" style="background:rgba(255,255,255,.16);border-color:rgba(255,255,255,.3);color:#fff">✕</button></div>
      <div style="padding:18px 20px;display:grid;gap:14px">
        <div class="vp-grid">
          ${vrow('Placa', v.placa)}${vrow('Uso', v.uso)}${vrow('Color', v.color)}${vrow('Año', v.anio)}
          ${vrow('Chasis / VIN', v.chasis)}${vrow('Motor', v.motor)}${vrow('Suma asegurada', U.money(v.sumaAsegurada, cur))}${vrow('Póliza', (S().get('polizas', v.polizaId) || {}).numero || '—')}
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button class="btn ghost sm" onclick="Orbit.modules.cliente360.verPoliza('${v.polizaId}')">📑 Ver póliza</button>
          <button class="btn ghost sm" onclick="document.getElementById('c360-veh').remove();Orbit.modules.cliente360.endoso('${v.polizaId}')">🔁 Sustituir vehículo (endoso)</button>
        </div>
      </div></div>`;
    document.body.appendChild(back);
    const close = () => back.remove();
    back.addEventListener('click', e => { if (e.target === back) close(); });
    back.querySelector('#vh-x').addEventListener('click', close);
  }

  /* ---- Crear póliza completa (prima + recibos + vehículo si Auto) ---- */
  function nuevaPoliza(clienteId) {
    const clientes = S().all('clientes');
    const cid0 = clienteId || (clientes[0] && clientes[0].id);
    const asgs = S().all('aseguradoras').filter(a => a.vinculada !== false);
    let back = document.getElementById('c360-edit'); if (back) back.remove();
    back = document.createElement('div'); back.id = 'c360-edit'; back.className = 'drawer-back open';
    back.style.display = 'grid'; back.style.placeItems = 'center';
    const frecs = Object.keys(Orbit.primas.FRECUENCIAS), formas = Orbit.primas.FORMAS_PAGO;
    function paisDe(cid) { const c = S().get('clientes', cid); return c ? c.pais : 'GT'; }
    const pais0 = paisDe(cid0), ramos0 = Orbit.cat.ramosDe(pais0);
    back.innerHTML = `<div class="card" style="width:min(680px,95vw);max-height:92vh;overflow:auto;padding:0">
      <div style="padding:18px 20px;border-bottom:1px solid var(--line);display:flex;justify-content:space-between;align-items:center">
        <b style="font-family:var(--f-display);font-size:17px">📑 Nueva póliza</b>
        <div style="display:flex;gap:8px;align-items:center"><button class="btn ghost sm" id="np-imp" title="Importar varias pólizas desde un archivo">⬇ Importar</button><button class="imp-x" id="np-x">✕</button></div>
      </div>
      <div style="padding:18px 20px;display:grid;gap:12px">
        <div class="cgrid">
          <label class="ce-l">Cliente<select id="np-cli" class="o-sel">${clientes.map(c => `<option value="${c.id}" ${c.id === cid0 ? 'selected' : ''}>${U.esc(c.nombre)}</option>`).join('')}</select></label>
          <label class="ce-l">Aseguradora<select id="np-asg" class="o-sel">${asgs.map(a => `<option value="${a.id}">${U.esc(a.nombre)}</option>`).join('')}</select></label>
          <label class="ce-l">Ramo<select id="np-ramo" class="o-sel">${ramos0.map(r => `<option>${r}</option>`).join('')}</select></label>
          <label class="ce-l">Subramo<select id="np-sub" class="o-sel">${Orbit.cat.subramosDe(pais0, ramos0[0]).map(s => `<option>${s}</option>`).join('')}</select></label>
          <label class="ce-l">N.º de póliza<input id="np-num" class="o-sel" placeholder="(auto si vacío)"></label>
          <label class="ce-l">Suma asegurada<input id="np-suma" class="o-sel" type="number" value="0"></label>
          <label class="ce-l">Frecuencia<select id="np-frec" class="o-sel">${frecs.map(f => `<option>${f}</option>`).join('')}</select></label>
          <label class="ce-l">Forma de pago<select id="np-forma" class="o-sel">${formas.map(f => `<option>${f}</option>`).join('')}</select></label>
        </div>
        <div id="np-veh" style="display:none"><div class="cgrid">
          <label class="ce-l">🚗 Marca y línea<input id="np-vmarca" class="o-sel" placeholder="Toyota Hilux"></label>
          <label class="ce-l">Placa<input id="np-vplaca" class="o-sel"></label>
          <label class="ce-l">Año<input id="np-vanio" class="o-sel" type="number" value="2024"></label>
          <label class="ce-l">Uso<input id="np-vuso" class="o-sel" value="Particular"></label>
        </div></div>
        <div class="vp-desglose">
          <div class="vp-sec-t">🧾 Prima <span class="muted" id="np-iva"></span></div>
          <div class="cgrid">
            <label class="ce-l">Prima neta<input id="np-neta" class="o-sel" type="number" value="0"></label>
            <label class="ce-l">Gastos expedición<input id="np-gem" class="o-sel" type="number" value="0"></label>
            <label class="ce-l">Otros / asistencias<input id="np-otros" class="o-sel" type="number" value="0"></label>
            <label class="ce-l">Cantidad de pagos<input id="np-pagos" class="o-sel" type="number" value="1" title="Máximo según aseguradora"></label>
          </div>
          <label class="ce-l" id="np-prorr-wrap" style="margin-top:10px">Cobro de gastos de emisión y recargo<select id="np-prorr" class="o-sel"><option value="todos">Prorratear en todos los recibos</option><option value="1">Cobrar todo en el 1.er recibo</option><option value="2">Cobrar en los 2 primeros recibos</option></select><span class="muted" style="font-size:11px;display:block;margin-top:3px">Algunas aseguradoras no prorratean: cobran emisión/recargo de una vez.</span></label>
          <table class="vp-dtbl" style="margin-top:10px" id="np-resumen"></table>
          <div id="np-recibos" style="margin-top:10px"></div>
        </div>
      </div>
      <div style="padding:14px 20px;border-top:1px solid var(--line);display:flex;gap:8px;justify-content:flex-end">
        <button class="btn ghost" id="np-cancel">Cancelar</button><button class="btn primary" id="np-ok">Crear póliza + recibos</button></div>
    </div>`;
    document.body.appendChild(back);
    const $ = s => back.querySelector(s);
    const close = () => back.remove();
    back.addEventListener('click', e => { if (e.target === back) close(); });
    $('#np-x').addEventListener('click', close); $('#np-cancel').addEventListener('click', close);
    { const ib = $('#np-imp'); if (ib) ib.addEventListener('click', () => { close(); Orbit.importa.open('polizas', { onDone: () => { location.hash = '#/cliente360?c=' + cid0; } }); }); }
    function pais() { return paisDe($('#np-cli').value); }
    function syncRamos() { const rs = Orbit.cat.ramosDe(pais()); $('#np-ramo').innerHTML = rs.map(r => `<option>${r}</option>`).join(''); syncSub(); }
    function syncSub() { $('#np-sub').innerHTML = Orbit.cat.subramosDe(pais(), $('#np-ramo').value).map(s => `<option>${s}</option>`).join(''); $('#np-veh').style.display = /Auto|vM|Veh/i.test($('#np-ramo').value) ? '' : 'none'; }
    $('#np-cli').addEventListener('change', syncRamos);
    $('#np-ramo').addEventListener('change', syncSub);
    function recalc() {
      const prorrEn = (cuotas) => { const v = $('#np-prorr') ? $('#np-prorr').value : 'todos'; return v === 'todos' ? cuotas : Math.min(cuotas, +v || 1); };
      const p = pais(), neta = +$('#np-neta').value || 0, frec = $('#np-frec').value;
      const cuotas = Math.max(1, +$('#np-pagos').value || Orbit.primas.cuotasDe(frec));
      const frac = cuotas > 1;
      const d = Orbit.primas.desglose(neta, p, { fraccionado: frac, gastosEmision: +$('#np-gem').value || 0, otros: +$('#np-otros').value || 0 });
      $('#np-iva').textContent = '(' + p + ' · IVA ' + d.ivaPct + '%)';
      $('#np-resumen').innerHTML = `<tr class="vp-tot"><td>Prima total</td><td class="num">${U.money(d.total, p === 'CO' ? 'COP' : 'GTQ')}</td></tr>`;
      const emisionEn = prorrEn(cuotas), recargoEn = prorrEn(cuotas);
      const recs = Orbit.primas.recibos(d, { frecuencia: frec, cuotas: cuotas, vigenciaInicio: Orbit.ui.today(), emisionEn, recargoEn });
      const usar = recs;
      $('#np-recibos').innerHTML = `<div class="muted" style="font-size:12px;margin-bottom:5px">${cuotas} recibo(s):</div>` + usar.slice(0, cuotas).map(r => `<div style="display:flex;justify-content:space-between;font-size:12px;padding:3px 0;border-bottom:1px dashed var(--line-2)"><span class="mono">${r.n}</span><span>${U.fmtDate(r.vence)}</span><b>${U.money(r.total, p === 'CO' ? 'COP' : 'GTQ')}</b></div>`).join('');
      back._d = d; back._cuotas = cuotas; back._emisionEn = emisionEn; back._recargoEn = recargoEn;
    }
    ['#np-neta', '#np-gem', '#np-otros', '#np-frec', '#np-pagos'].forEach(s => $(s).addEventListener('input', recalc));
    syncSub(); recalc();
    $('#np-ok').addEventListener('click', async () => {
      const cid = $('#np-cli').value, p = pais(), cur = p === 'CO' ? 'COP' : 'GTQ', d = back._d;
      const cli = S().get('clientes', cid), asg = S().get('aseguradoras', $('#np-asg').value);
      const num = $('#np-num').value || ((p === 'GT' ? 'GT-' : 'CO-') + (asg ? asg.id.slice(-2).toUpperCase() : 'XX') + '-' + Math.floor(10000 + Math.random() * 89999));
      const fin = new Date(Orbit.ui.today()); fin.setFullYear(fin.getFullYear() + 1);
      if (!Orbit.policyReceipts || typeof Orbit.policyReceipts.createPolicy !== 'function') return c360toast('Motor operativo de pólizas no disponible; no se creó nada.');
      const vehicle = (/Auto|Veh/i.test($('#np-ramo').value) && $('#np-vmarca').value) ? { marca: $('#np-vmarca').value, linea: '', anio: $('#np-vanio').value, placa: $('#np-vplaca').value, uso: $('#np-vuso').value, chasis: '', motor: '', sumaAsegurada: +$('#np-suma').value || 0 } : null;
      const result = await Orbit.policyReceipts.createPolicy({ id: 'pol_' + Date.now().toString(36), numero: num, clienteId: cid, asesorId: cli && cli.asesorId || '', aseguradoraId: $('#np-asg').value, pais: p, moneda: cur, divisa: cur, ramo: $('#np-ramo').value, subramo: $('#np-sub').value, producto: $('#np-sub').value, tipoPoliza: 'Individual', frecuencia: $('#np-frec').value, forma: $('#np-frec').value, formaPago: $('#np-forma').value, cuotas: back._cuotas, primaNeta: d.neta, gastosEmision: d.gastosEmision, gastosFinan: d.gastosFinan, otros: d.otros, ivaPct: d.ivaPct, ivaMonto: d.iva, recargoFinPct: d.recargoPct, sumaAsegurada: +$('#np-suma').value || 0, comAseguradoraPct: (asg && asg.comisiones && asg.comisiones[$('#np-ramo').value]) || (asg && asg.comisionDefault) || 12, comVendedorPct: 50, concepto: [$('#np-ramo').value, $('#np-sub').value].join(' · '), vigenciaInicio: Orbit.ui.today(), vigenciaFin: fin.toISOString().slice(0, 10), emisionEn: back._emisionEn, recargoEn: back._recargoEn, renovable: true, contadorRenovaciones: 0, estado: 'Vigente', vehiculo: vehicle }, { motivo: 'Alta manual desde Cliente 360' });
      if (!result || !result.ok) return c360toast('No se creó la póliza: ' + ((result && result.errors || []).join(', ') || 'validación operativa'));
      c360toast('✓ Póliza creada con ' + (result.receipts && result.receipts.expected || 0) + ' recibo(s) y cartera separada; sin crear cobros.');
      close(); location.hash = '#/cliente360?c=' + cid; tab = 'polizas'; setTimeout(() => detalle(cid), 30);
    });
  }

  function correoPoliza(polId) {
    const p = S().get('polizas', polId); if (!p) return;
    const cli = S().get('clientes', p.clienteId) || {};
    window.__orbitCompose = {
      para: '', asunto: 'Gestión póliza ' + p.numero + ' · ' + (cli.nombre || ''),
      cuerpo: '', clienteId: p.clienteId, poliza: p.numero,
      vinculo: { tipo: 'poliza', id: polId, label: p.numero }
    };
    location.hash = '#/correo';
  }

  
  function nuevoCliente() {
    const paises = Orbit.PAISES || [{ id: 'GT', label: 'Guatemala' }, { id: 'CO', label: 'Colombia' }];
    const geo = Orbit.GEO || {};
    let back = document.getElementById('cli-nuevo'); if (back) back.remove();
    back = document.createElement('div'); back.id = 'cli-nuevo'; back.className = 'drawer-back open';
    back.style.display = 'grid'; back.style.placeItems = 'center';
    back.innerHTML = `<div class="card" style="width:min(720px,95vw);max-height:92vh;overflow:auto;padding:0">
      <div style="padding:17px 20px;background:linear-gradient(120deg,var(--graph),#10141a);display:flex;justify-content:space-between;align-items:center">
        <b style="font-family:var(--f-display);font-size:17px;color:#fff">🧑‍💼 Nuevo cliente</b><button class="imp-x" id="nc-x" style="background:rgba(255,255,255,.14);border-color:rgba(255,255,255,.25);color:#fff">✕</button></div>
      <div style="padding:18px 20px;display:grid;gap:13px">
        <div class="seg"><button class="seg-b active" data-nm="manual">✍️ Manual</button><button class="seg-b" data-nm="imp">✨ Importar documentos</button></div>
        <div id="nc-imp-note" style="display:none"><div class="cfg-note">Carga DPI, RTU, póliza o cualquier documento — el motor extrae y completa los campos automáticamente. Luego revisa y guarda.</div><button class="btn ghost sm" id="nc-imp-btn">⬆ Seleccionar archivos</button></div>
        <div class="cgrid" id="nc-form">
          <label class="ce-l">Nombre / razón social *<input id="nc-nombre" class="o-sel" placeholder="Nombre completo o razón social"></label>
          <label class="ce-l">Tipo<select id="nc-tipo" class="o-sel"><option>Persona</option><option>Empresa</option></select></label>
          <label class="ce-l">País *<select id="nc-pais" class="o-sel">${paises.map(p => '<option value="' + p.id + '">' + p.label + '</option>').join('')}</select></label>
          <label class="ce-l">Identificación (${Orbit.termino ? Orbit.termino('id_fiscal') : 'ID fiscal'})<input id="nc-id" class="o-sel" placeholder="0000 00000 0000 0"></label>
          <label class="ce-l">Teléfono (WhatsApp) *<input id="nc-tel" class="o-sel" placeholder="+502 1234 5678"></label>
          <label class="ce-l">Correo electrónico<input id="nc-email" class="o-sel" type="email" placeholder="correo@dominio.com"></label>
          <label class="ce-l">Departamento<select id="nc-dep" class="o-sel"><option value="">— Seleccionar —</option></select></label>
          <label class="ce-l">Ciudad / Municipio<select id="nc-ciu" class="o-sel"><option value="">— Seleccionar —</option></select></label>
          <label class="ce-l">Dirección<input id="nc-dir" class="o-sel" placeholder="Calle, zona, colonia..."></label>
          <label class="ce-l">Sexo<select id="nc-sex" class="o-sel"><option value="">—</option><option>Masculino</option><option>Femenino</option><option>No especifica</option></select></label>
          <label class="ce-l">Fecha de nacimiento<input id="nc-nac" class="o-sel" type="date"></label>
          <label class="ce-l">Segmento<select id="nc-seg" class="o-sel">${['Nuevo','Activo','Premium','Inactivo','Prospecto'].map(s=>'<option>'+s+'</option>').join('')}</select></label>
          <label class="ce-l">Canal de ingreso<select id="nc-canal" class="o-sel">${(Orbit.cat.get('canales')||[]).map(c=>'<option>'+c+'</option>').join('')}</select></label>
          <label class="ce-l">Asesor responsable<select id="nc-ase" class="o-sel"><option value="">Consultando el equipo autorizado…</option></select></label>
        </div>
        <label class="ce-l">Notas<textarea id="nc-notas" class="o-sel" style="min-height:54px;resize:vertical;padding:9px 11px" placeholder="Observaciones, referencia, etc."></textarea></label>
      </div>
      <div style="padding:14px 20px;border-top:1px solid var(--line);display:flex;gap:8px;justify-content:flex-end">
        <button class="btn ghost" id="nc-cancel">Cancelar</button>
        <button class="btn primary" id="nc-ok">💾 Crear cliente</button>
      </div></div>`;
    document.body.appendChild(back);
    const $ = s => back.querySelector(s);
    const close = () => back.remove();
    back.addEventListener('click', e => { if (e.target === back) { e.preventDefault(); e.stopPropagation(); c360toast('Usa Crear cliente o Cancelar para cerrar este formulario.'); } });
    $('#nc-x').addEventListener('click', close); $('#nc-cancel').addEventListener('click', close);
    back.querySelectorAll('.seg-b').forEach(b => b.addEventListener('click', () => {
      back.querySelectorAll('.seg-b').forEach(x => x.classList.remove('active')); b.classList.add('active');
      $('#nc-imp-note').style.display = b.dataset.nm === 'imp' ? '' : 'none';
    }));
    const impBtn = $('#nc-imp-btn'); if (impBtn) impBtn.addEventListener('click', () => { close(); Orbit.importa.open('clientes'); });
    const paisSel = $('#nc-pais'), depSel = $('#nc-dep'), ciuSel = $('#nc-ciu');
    function loadGeo() { const ps = paisSel.value, deps = Object.keys(geo[ps]||{}); depSel.innerHTML = '<option value="">— Seleccionar —</option>' + deps.map(d=>'<option>'+d+'</option>').join(''); ciuSel.innerHTML = '<option value="">— Seleccionar —</option>'; }
    depSel.addEventListener('change', () => { const cids = (geo[paisSel.value]||{})[depSel.value]||[]; ciuSel.innerHTML = '<option value="">— Seleccionar —</option>' + cids.map(c=>'<option>'+c+'</option>').join(''); });
    paisSel.addEventListener('change', loadGeo); loadGeo();
    const advisorRoster=bindAssignableClientAdvisors(back,'nc-ase',paisSel,'nc-ok',null);
    $('#nc-ok').addEventListener('click', async () => {
      if(!advisorRoster.allowed())return c360toast('Selecciona un asesor habilitado desde Equipo antes de crear el cliente.');
      const nombre = $('#nc-nombre').value.trim(); if (!nombre) { $('#nc-nombre').focus(); return; }
      const pais = paisSel.value;
      const cli = { id: 'cli' + Date.now().toString().slice(-8), tipo: $('#nc-tipo').value, nombre, identificacion: $('#nc-id').value, pais, moneda: pais==='CO'?'COP':'GTQ', telefono: $('#nc-tel').value, email: $('#nc-email').value, departamento: depSel.value, ciudad: ciuSel.value, direccion: $('#nc-dir').value, sexo: $('#nc-sex').value, fechaNac: $('#nc-nac').value, segmento: $('#nc-seg').value, canal: $('#nc-canal').value, asesorId: $('#nc-ase').value, notas: $('#nc-notas').value, fechaAlta: new Date().toISOString().slice(0,10), etiquetas: ['Nuevo'], encuestasActivas: true };
      const opId = 'cli_create_' + cli.id + '_' + Date.now().toString(36), save = $('#nc-ok');
      const activity = { id: 'act_' + opId, clienteId: cli.id, asesorId: cli.asesorId, tipo: 'sistema', icon: '🧑‍💼', fecha: cli.fechaAlta, titulo: 'Cliente creado', detalle: 'Alta manual confirmada.', operacionId: opId };
      if (!S().batchDurable) return c360toast('Guardado server-owned no disponible; no se creó el cliente.');
      save.disabled = true; save.textContent = 'Guardando…';
      try {
        await S().batchDurable([{ action: 'insert', collection: 'clientes', id: cli.id, payload: cli }, { action: 'insert', collection: 'actividades', id: activity.id, payload: activity }], { requestId: opId, timeoutMs: 20000 });
        close(); location.hash = '#/cliente360?c=' + cli.id; c360toast('✓ Cliente creado y confirmado.');
      } catch (error) {
        save.disabled = false; save.textContent = '💾 Crear cliente'; c360toast('No fue posible confirmar la creación; no se cerró el formulario.');
      }
    });
  }

  function c360toast(msg) { const t = document.createElement('div'); t.className = 'ciclo-toast'; t.textContent = msg; document.body.appendChild(t); setTimeout(() => t.remove(), 2600); }
  function nuevoReclamo(cid) {
    const cli = Orbit.store.get('clientes', cid); if (!cli) return;
    const pols = Orbit.store.where('polizas', p => p.clienteId === cid && p.estado !== 'Cancelada');
    const polOpts = pols.map(p => `<option value="${p.id}">${U.esc(p.numero)} · ${U.esc(p.ramo)}</option>`).join('') || '<option value="">(sin póliza)</option>';
    let back = document.getElementById('c360-edit'); if (back) back.remove();
    back = document.createElement('div'); back.id = 'c360-edit'; back.className = 'drawer-back open';
    back.style.display = 'grid'; back.style.placeItems = 'center'; back.style.zIndex = 96;
    back.innerHTML = `<div class="card" style="width:min(520px,94vw);max-height:92vh;overflow:auto;padding:0">
      <div style="padding:16px 20px;border-bottom:1px solid var(--line);display:flex;justify-content:space-between;align-items:center">
        <b style="font-family:var(--f-display);font-size:16px">🚨 Nuevo reclamo · ${U.esc(cli.nombre)}</b>
        <button class="btn ghost sm" id="nr-x">✕</button></div>
      <div style="padding:18px 20px;display:grid;gap:11px">
        <label class="ce-l">Póliza<select id="nr-pol" class="o-sel" style="width:100%">${polOpts}</select></label>
        <label class="ce-l">Tipo / causa<input id="nr-tipo" class="o-sel" style="width:100%" placeholder="Ej. Colisión, Robo, Hospitalización"></label>
        <label class="ce-l">Monto reclamado<input id="nr-monto" type="number" class="o-sel" style="width:100%" value="0"></label>
        <label class="ce-l">Descripción<textarea id="nr-desc" class="o-sel" style="width:100%;min-height:64px" placeholder="Detalle del siniestro"></textarea></label>
      </div>
      <div style="padding:14px 20px;border-top:1px solid var(--line);display:flex;justify-content:flex-end;gap:8px">
        <button class="btn ghost" id="nr-cancel">Cancelar</button><button class="btn primary" id="nr-ok">Crear reclamo</button></div>
    </div>`;
    document.body.appendChild(back);
    const close = () => back.remove();
    back.querySelector('#nr-x').onclick = close; back.querySelector('#nr-cancel').onclick = close;
    back.addEventListener('click', e => { if (e.target === back) close(); });
    back.querySelector('#nr-ok').onclick = async () => {
      const polId = back.querySelector('#nr-pol').value;
      const pol = Orbit.store.get('polizas', polId);
      if (polId && (!pol || String(pol.clienteId) !== String(cid))) return c360toast('No se verificó la relación de la póliza con el cliente.');
      const canonical = pol || cli;
      const pais = String(canonical.pais || canonical.country || '').toUpperCase();
      const asesorId = String(canonical.asesorId || canonical.advisorId || canonical.ownerAdvisorId || '').trim();
      if (!['GT', 'CO'].includes(pais) || !asesorId) return c360toast('Falta país o asesor canónico del reclamo.');
      const rec = {
        id: 'rec_m' + Date.now().toString(36), polizaId: polId, clienteId: cid,
        aseguradoraId: pol ? pol.aseguradoraId : '', pais, asesorId,
        ramo: pol ? pol.ramo : '', tipo: back.querySelector('#nr-tipo').value || 'Reclamo general',
        estado: 'Reportado', numero: 'SIN-' + Math.floor(10000 + Math.random() * 89999),
        fecha: new Date().toISOString().slice(0, 10), montoReclamado: +back.querySelector('#nr-monto').value || 0, montoAprobado: 0,
        descripcion: back.querySelector('#nr-desc').value || '',
        bitacora: [{ ts: new Date().toISOString().slice(0, 16).replace('T', ' '), user: 'Equipo', t: 'Reclamo registrado', d: 'Creado manualmente desde la ficha del cliente.' }],
        correos: [], docs: [], actualizado: new Date().toISOString().slice(0, 10)
      };
      const save = back.querySelector('#nr-ok'); save.disabled = true;
      try {
        if (typeof Orbit.store.insertDurable !== 'function') throw new Error('Escritura protegida no disponible.');
        await Orbit.store.insertDurable('reclamos', rec);
        c360toast('✓ Reclamo ' + rec.numero + ' creado');
        close(); tab = 'siniestros'; detalle(cid);
      } catch (err) { c360toast('Reclamo no guardado: ' + (err && err.message || 'sin autorización')); }
      finally { save.disabled = false; }
    };
  }
  async function addBitacora(reclamoId, cid) {
    const txt = await Orbit.ui.prompt('Anotar movimiento en la bitácora del reclamo:', { title: 'Bitácora del reclamo' });
    if (!txt) return;
    const rec = Orbit.store.get('reclamos', reclamoId); if (!rec) return;
    const bit = (rec.bitacora || []).concat([{ ts: new Date().toISOString().slice(0, 16).replace('T', ' '), user: 'Equipo', t: 'Actualización', d: txt }]);
    Orbit.store.update('reclamos', reclamoId, { bitacora: bit, actualizado: new Date().toISOString().slice(0, 10) });
    c360toast('✓ Bitácora actualizada');
    tab = 'siniestros'; detalle(cid);
  }

  return { render, edit, renovar, comparativo, verPoliza, editarPoliza, endoso, verVehiculo, correoPoliza, nuevaPoliza, prepareReceiptReturn, reabrir: (cid, t) => { tab = t || 'resumen'; detalle(cid); }, nuevoCliente, nuevoReclamo, addBitacora, renovabilidad };
})();
