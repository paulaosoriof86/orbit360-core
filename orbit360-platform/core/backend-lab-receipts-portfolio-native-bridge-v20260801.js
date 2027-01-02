/* ============================================================
   Orbit 360 · Recibos/Cartera · bridge visual nativo 2026-08-01

   Propósito:
   - Consumir exclusivamente Orbit.store como propietario de lectura.
   - No abrir listeners Firestore ni mantener caches paralelos.
   - Conservar las proyecciones de Cliente 360 y Pólizas.
   - Mantener Recibos, Cartera y Cobros como conceptos separados.
   ============================================================ */
(function(){
  'use strict';
  var w=window; w.Orbit=w.Orbit||{};
  var tenant='';
  function tenantId(){
    try{
      var ps=Orbit.store&&typeof Orbit.store._productStatus==='function'?Orbit.store._productStatus():{};
      return clean(ps&&ps.tenantId)||clean(Orbit.auth&&Orbit.auth.productUser&&Orbit.auth.productUser.tenantId)||clean(tenant);
    }catch(e){return clean(tenant);}
  }

  var wrappedQuery=false,wrappedClient=false,wrappedPolicies=false;
  var recFilter={};
  var receiptClassIndex=null,reconcileScheduled=false,directReceiptTimer=null;
  var status={
    version:'9.2.0-native-store',
    ownerRevision:'20260801-canonical-single-read-owner',
    tenantId:'',
    readOnly:true,
    directFirestoreListeners:0,
    parallelCache:false,
    storeOwner:'Orbit.store',
    counts:{recibosEsperados:0,carteraPrimas:0},
    owners:{store:false,query:false,client:false,policies:false},
    ready:false,
    errors:{}
  };

  var clean=function(v){return String(v==null?'':v).trim();};
  var low=function(v){return clean(v).toLowerCase();};
  var num=function(v){var n=Number(v);return Number.isFinite(n)?n:0;};
  var numberOrNull=function(v){if(v==null||clean(v)==='')return null;var n=Number(v);return Number.isFinite(n)?n:null;};
  var clone=function(v){try{return JSON.parse(JSON.stringify(v));}catch(e){return v;}};
  var amount=function(r){return num(r&&((r.primaTotal!=null?r.primaTotal:(r.montoTotal!=null?r.montoTotal:(r.montoFuente!=null?r.montoFuente:r.monto)))));};
  // Read the canonical date/classification. Persisted future flags are a
  // historical sync snapshot and cannot overrule a calendar day that passed.
  var dueDate=function(r){return Orbit.q&&typeof Orbit.q.portfolioDue==='function'?Orbit.q.portfolioDue(r):'';};
  var portfolioClass=function(r){return Orbit.q&&typeof Orbit.q.portfolioClassification==='function'?Orbit.q.portfolioClassification(r):{open:false,future:false,overdue:false,unknownDate:true};};
  var receiptClass=function(r){return Orbit.q&&typeof Orbit.q.expectedReceiptClassification==='function'?Orbit.q.expectedReceiptClassification(r):{open:false,future:false,overdue:false,unknownDate:true};};
  var isFuture=function(r){return portfolioClass(r).future===true;};
  var legacyHistorical=function(r){return !!(r&&((r.historicalExigible===true)||clean(r.carteraTipo)==='cartera_historica_exigible'||clean(r.exigibilidad)==='historica_exigible'));};
  function planDenominator(r){var raw=[r&&r.cuota,r&&r.serie,r&&r.numeroReciboFuente].map(clean).find(Boolean)||'',m=raw.match(/(?:^|\s)(\d+)\s*\/\s*(\d+)(?:\s|$)/);return m?Number(m[2]):null;}
  function baseReceiptInactive(r){var s=low(r&&r.estado);return !!(r&&(r.superseded===true||r.calendarActive===false||s==='anulado'||s==='superseded'||s==='reemplazado'));}
  function rebuildReceiptClassIndex(){
    var byPolicy=Object.create(null),policyExplicit=Object.create(null),classById=Object.create(null);
    var policies=Orbit.store&&Orbit.store.all?Orbit.store.all('polizas')||[]:[],rows=Orbit.store&&Orbit.store.all?Orbit.store.all('recibosEsperados')||[]:[];
    policies.forEach(function(p){var id=clean(p&&p.id);if(id)policyExplicit[id]=Number(p&&p.cuotas);});
    rows.forEach(function(r){
      var id=clean(r&&r.id),pid=clean(r&&r.polizaId);
      if(baseReceiptInactive(r)){if(id)classById[id]='history';return;}
      if(!byPolicy[pid])byPolicy[pid]=[];
      byPolicy[pid].push(r);
    });
    Object.keys(byPolicy).forEach(function(pid){
      var group=byPolicy[pid],explicit=policyExplicit[pid],denoms=[...new Set(group.map(planDenominator).filter(function(n){return Number.isFinite(n)&&n>0;}))];
      group.forEach(function(r){
        var id=clean(r&&r.id),d=planDenominator(r),kind;
        if(Number.isFinite(explicit)&&explicit>0)kind=d&&d!==explicit?'history':'current';
        else kind=denoms.length<=1?'current':(d?'review':'current');
        if(id)classById[id]=kind;
      });
    });
    receiptClassIndex={classById:classById,policyExplicit:policyExplicit,byPolicy:byPolicy};
    return receiptClassIndex;
  }
  function invalidateReceiptClassIndex(){receiptClassIndex=null;}
  function calendarClassReceipt(r){
    if(!r)return'history';if(baseReceiptInactive(r))return'history';
    var linkedPolicy=Orbit.store&&Orbit.store.get?Orbit.store.get('polizas',r.polizaId):null;
    if(linkedPolicy&&linkedPolicy.id&&!activePolicy(linkedPolicy))return'history';
    var idx=receiptClassIndex||rebuildReceiptClassIndex(),id=clean(r&&r.id);
    if(id&&Object.prototype.hasOwnProperty.call(idx.classById,id))return idx.classById[id];
    var pid=clean(r&&r.polizaId),explicit=idx.policyExplicit[pid],d=planDenominator(r),group=idx.byPolicy[pid]||[];
    if(Number.isFinite(explicit)&&explicit>0)return d&&d!==explicit?'history':'current';
    var denoms=[...new Set(group.map(planDenominator).filter(function(n){return Number.isFinite(n)&&n>0;}))];
    if(denoms.length<=1)return'current';return d?'review':'current';
  }
  function calendarClass(r){
    if(!r)return'history';if(legacyHistorical(r))return'history';
    if(r.reciboId){var rec=Orbit.store&&Orbit.store.get?Orbit.store.get('recibosEsperados',r.reciboId):null;return rec?calendarClassReceipt(rec):'review';}
    return calendarClassReceipt(r);
  }
  var isHistorical=function(r){return calendarClass(r)==='history';};
  var isCalendarReview=function(r){return calendarClass(r)==='review';};
  function esc(v){try{return Orbit.ui&&Orbit.ui.esc?Orbit.ui.esc(v):clean(v).replace(/[&<>"']/g,function(ch){return({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[ch];});}catch(e){return clean(v);}}
  function money(v,cur){try{return Orbit.ui&&Orbit.ui.money?Orbit.ui.money(v,cur||'GTQ'):(cur||'GTQ')+' '+num(v).toFixed(2);}catch(e){return (cur||'GTQ')+' '+num(v).toFixed(2);}}
  function moneyDetail(v,cur){var n=numberOrNull(v);if(n==null)return'Pendiente de completar';var code=clean(cur||'GTQ'),symbol=code==='GTQ'?'Q':code==='COP'?'$':code==='USD'?'US$':code==='EUR'?'€':code;try{return symbol+' '+n.toLocaleString('es-GT',{minimumFractionDigits:2,maximumFractionDigits:2});}catch(e){return symbol+' '+n.toFixed(2);}}
  function fmtDate(v){try{return Orbit.ui&&Orbit.ui.fmtDate?Orbit.ui.fmtDate(v):clean(v);}catch(e){return clean(v);}}
  function originalCurrency(r){
    var p=Orbit.store&&Orbit.store.get?Orbit.store.get('polizas',r&&r.polizaId):null;
    var own=clean(r&&r.moneda).toUpperCase(),linked=clean(p&&(p.moneda||p.divisa)).toUpperCase();
    return own&&linked&&own!==linked?'SIN_MONEDA':own||linked||'SIN_MONEDA';
  }
  function sumByCurrency(rows,valueOf){
    var by=Object.create(null);
    (rows||[]).forEach(function(r){
      var raw=typeof valueOf==='function'?valueOf(r):(r&&(r.primaTotal!=null?r.primaTotal:(r.montoTotal!=null?r.montoTotal:(r.montoFuente!=null?r.montoFuente:r.monto))));
      var n=numberOrNull(raw);
      if(n==null)return;
      var currency=originalCurrency(r);by[currency]=(by[currency]||0)+n;
    });
    return by;
  }
  function homogeneousAmount(by){var keys=Object.keys(by);return keys.length===0?0:keys.length===1?by[keys[0]]:null;}
  function currencySummaryHtml(by){
    var entries=Object.keys(by||{}).sort();if(!entries.length)return'<span class="muted">Sin importe acreditado</span>';
    return entries.map(function(cur){var n=by[cur],label=cur==='SIN_MONEDA'?'Moneda por validar · '+n.toFixed(2):moneyDetail(n,cur)+' '+cur;return'<div data-rp-currency="'+esc(cur)+'">'+esc(label)+'</div>';}).join('');
  }

  function storeReady(){
    var S=Orbit.store,T=tenantId(),paths=Orbit.tenantCanonicalPathsP0;
    if(!S||typeof S.all!=='function'||typeof S.get!=='function'||typeof S.where!=='function'||!T)return false;
    try{
      var ps=typeof S._productStatus==='function'?S._productStatus():{};
      if(S.__productReadOnlyP0!==true||ps.tenantId!==T||!paths||typeof paths.dataCollectionPath!=='function')return false;
      var a=paths.dataCollectionPath(T,'recibosEsperados');
      var b=paths.dataCollectionPath(T,'carteraPrimas');
      status.tenantId=T;
      return /tenants\/[^/]+\/data\/recibosEsperados\/items$/.test(a||'')&&/tenants\/[^/]+\/data\/carteraPrimas\/items$/.test(b||'');
    }catch(e){return false;}
  }

  function refreshStatus(){
    status.owners.store=storeReady();
    try{
      status.counts.recibosEsperados=storeReady()?(Orbit.store.all('recibosEsperados')||[]).length:0;
      status.counts.carteraPrimas=storeReady()?(Orbit.store.all('carteraPrimas')||[]).length:0;
    }catch(e){
      status.errors.store=clean(e&&e.message||e).slice(0,160);
    }
    status.ready=status.owners.store&&status.owners.query&&status.owners.client&&status.owners.policies;
  }

  function isPaymentReconciled(r){
    if(!r)return false;
    var app=String(r.applicationState||'').trim().toUpperCase();
    var state=low(r.estadoConciliacion||r.estadoConciliado||'');
    if(app==='PENDING_APPLICATION')return false;
    return r.conciliado===true||app==='APPLIED_DIRECT'||state==='conciliado'||state==='cobro conciliado'||state==='cobro_conciliado';
  }
  function paymentOriginKind(r){
    try{if(Orbit.reconciliationDomain&&typeof Orbit.reconciliationDomain.classifyPaymentOrigin==='function')return Orbit.reconciliationDomain.classifyPaymentOrigin(r);}catch(e){}
    var source=low([r&&r.evidenceType,r&&r.sourceType,r&&r.paymentOrigin,r&&r.paymentOriginKind,r&&r.fuenteAutoridad,r&&r.origenAutoridad,r&&r.fuenteConciliacion,r&&r.authority].filter(Boolean).join('|'));
    if(/advisor[_ -]?reported|asesor[_ -]?reportado|advisor[_ -]?payment/.test(source))return'ADVISOR_REPORTED';
    if(/client[_ -]?reported|client[_ -]?portal|cliente[_ -]?portal/.test(source))return'CLIENT_PORTAL';
    if(/cobros[_ -]?realizados|direct[_ -]?payment[_ -]?reported[_ -]?crm|(^|[| _-])(siga|crm)([| _-]|$)/.test(source))return'CRM_DIRECT';
    return'UNKNOWN';
  }
  function hasInsurerAuthority(r){
    if(!r)return false;
    var source=low(r.fuenteAutoridad||r.origenAutoridad||r.fuenteConciliacion||'');
    return !!source&&source!=='siga'&&source.indexOf('crm')<0;
  }
  function isPortfolioReconciled(r){
    if(!r)return false;
    if(r.saldoConciliado===true||low(r.estadoConciliacionSaldo)==='conciliado_con_aseguradora')return true;
    return hasInsurerAuthority(r)&&!!clean(r.matchQuality)&&!!clean(r.sourceRef)&&r.requiereValidacion!==true;
  }
  function reconciliationLabel(r,portfolio){
    if(isPaymentReconciled(r))return{t:'Cobro conciliado',c:'ok'};
    if(isPortfolioReconciled(portfolio))return{t:'Cartera conciliada con aseguradora',c:'ok'};
    if(r&&low(r.estadoOperativo)==='pago_reportado'){
      var origin=paymentOriginKind(r);
      if(origin==='CRM_DIRECT')return{t:'Pago registrado en SIGA · pendiente de conciliación',c:'ok'};
      if(origin==='ADVISOR_REPORTED')return{t:'Pago reportado por asesor · pendiente de validación operativa',c:'info'};
      if(origin==='CLIENT_PORTAL')return{t:'Pago reportado por cliente · pendiente de aplicar',c:'info'};
      return{t:'Origen de pago por confirmar',c:'warn'};
    }
    if(r&&low(r.estadoOperativo)==='requiere_validacion_estado')return{t:'Requiere validación',c:'warn'};
    return{t:'Pendiente de conciliación',c:'warn'};
  }
  function activePolicy(p){return !!(p&&(p.estado==='Vigente'||p.estado==='Por renovar'));}
  function paymentProvenanceKind(r,payment){
    var evidence=payment&&clean(payment.id)?payment:r;
    var ps=String(evidence&&evidence.paymentState||'').trim().toUpperCase();
    var doi=String(evidence&&evidence.directOrInferred||'').trim().toUpperCase();
    if(ps==='PAID_INFERRED'||doi==='INFERRED'||(evidence&&evidence.inferredPaid===true))return'INFERRED';
    if(ps==='PAID_DIRECT'||doi==='DIRECT')return'DIRECT';
    return'';
  }
  function stateLabel(r,payment){
    var evidence=payment&&clean(payment.id)?payment:r;
    var provenance=paymentProvenanceKind(r,payment);
    var app=String((payment&&payment.applicationState)||(r&&r.applicationState)||'').trim().toUpperCase();
    if(provenance==='INFERRED')return{t:'Pago inferido',c:'info'};
    if(provenance==='DIRECT')return{t:'Pago confirmado',c:'ok'};
    if(app==='PENDING_APPLICATION')return{t:'Pago aplicado · pendiente de conciliación',c:'warn'};
    if(isPaymentReconciled(evidence))return{t:'Cobro conciliado',c:'ok'};
    var s=clean(r&&r.estadoOperativo);
    if(s==='pago_reportado'||s==='pago_reportado_asesor'){
      var origin=paymentOriginKind(r);
      if(origin==='CRM_DIRECT')return{t:'Pago registrado en SIGA · pendiente de conciliación',c:'ok'};
      if(origin==='CLIENT_PORTAL')return{t:'Pago reportado por cliente · pendiente de aplicar',c:'info'};
      return{t:'Origen de pago por confirmar',c:'warn'};
    }
    if(s==='no_pendiente_segun_aseguradora')return{t:'Sin saldo pendiente según aseguradora',c:'ok'};
    if(s==='requiere_validacion_estado')return{t:'Requiere validación',c:'warn'};
    var calendar=receiptClass(r);
    if(calendar.overdue)return{t:'Vencido',c:'danger'};
    if(calendar.future)return{t:calendar.daysRemaining===0?'Vence hoy':'Por vencer',c:'warn'};
    if(calendar.unknownDate&&calendar.open)return{t:'Fecha por validar',c:'warn'};
    return{t:s||'Pendiente',c:'warn'};
  }
  function linkedCobro(receiptId){
    var id=clean(receiptId);if(!id)return null;
    return (Orbit.store.all('cobros')||[]).find(function(c){return clean(c&&(c.reciboId||c.receiptId))===id;})||null;
  }
  function directReceiptId(){try{return clean(Orbit.route&&Orbit.route.params&&(Orbit.route.params.r||Orbit.route.params.receiptId||Orbit.route.params.receipt)||'');}catch(e){return'';}}
  function receiptDocumentHtml(label,ref,kind){
    var id=clean(ref);if(!id)return'<div><div style="font-size:12px;font-weight:600;color:var(--ink-2);text-transform:uppercase;letter-spacing:.035em">'+esc(label)+'</div><div style="font-size:13.5px;font-weight:500;line-height:1.42;margin-top:3px">No adjunto</div></div>';
    return'<div data-rp-document="'+esc(kind)+'"><div style="font-size:12px;font-weight:600;color:var(--ink-2);text-transform:uppercase;letter-spacing:.035em">'+esc(label)+'</div><div style="display:flex;align-items:center;gap:7px;flex-wrap:wrap;margin-top:5px"><span class="badge ok">Adjunto</span><button class="btn ghost sm" type="button" data-rp-document-view="'+esc(kind)+'" data-rp-document-ref="'+esc(id)+'">Ver</button><button class="btn ghost sm" type="button" data-rp-document-download="'+esc(kind)+'" data-rp-document-ref="'+esc(id)+'">Descargar</button></div></div>';
  }
  function receiptDocumentContext(r,p,c,kind){return{clienteId:clean(r&&r.clienteId||c&&c.id),polizaId:clean(r&&r.polizaId||p&&p.id),receiptId:clean(r&&r.id),sourceModule:'cobros',documentType:kind};}
  function receiptOrdinalLabel(r){return clean(r&&(r.serie||r.cuota||r.numeroReciboFuente||r.secuencia))||'Numeración pendiente';}
  function ensureReceiptResponsiveStyles(){
    if(document.getElementById('rp-responsive-receipt-layout'))return;
    var style=document.createElement('style');style.id='rp-responsive-receipt-layout';
    style.textContent='#rp-edit-receipt [data-rp-edit-receipt-card]{width:min(760px,calc(100vw - 16px))!important;max-height:calc(100dvh - 16px)!important}#rp-edit-receipt .cgrid{grid-template-columns:repeat(2,minmax(0,1fr))!important}#rp-edit-receipt .ce-l,#rp-edit-receipt .o-sel,.orbit-receipt-fullpage [data-rp-detail-layout]>*{min-width:0}#rp-edit-receipt .o-sel{width:100%;box-sizing:border-box}.orbit-receipt-fullpage [data-rp-detail-layout]{min-width:0}.orbit-receipt-fullpage [data-rp-detail-values]>*{min-width:0;overflow-wrap:anywhere}@media(max-width:900px){.orbit-receipt-fullpage [data-rp-detail-layout]{grid-template-columns:minmax(0,1fr)!important}}@media(max-width:620px){#rp-edit-receipt .cgrid{grid-template-columns:minmax(0,1fr)!important}.orbit-receipt-fullpage [data-rp-detail-values]{grid-template-columns:minmax(0,1fr)!important}.orbit-receipt-fullpage [data-rp-receipt-hero]{padding:16px!important}.orbit-receipt-fullpage [data-rp-receipt-hero] h2{font-size:20px!important;overflow-wrap:anywhere}}';
    (document.head||document.documentElement).appendChild(style);
  }
  async function openReceiptDocument(ref,ctx,label){
    var provider=Orbit.productDriveDocumentProviderP0;if(!provider||typeof provider.resolve!=='function'){try{Orbit.ui.toast('Repositorio documental no disponible.');}catch(e){}return false;}
    var old=document.getElementById('rp-document-viewer');if(old)old.remove();
    var back=document.createElement('div');back.id='rp-document-viewer';back.className='drawer-back open';back.style.cssText='display:grid;place-items:center;z-index:260;padding:10px;box-sizing:border-box';
    back.innerHTML='<div class="card" style="width:min(920px,100%);height:min(86dvh,760px);padding:0;display:flex;flex-direction:column;overflow:hidden"><div style="padding:13px 16px;border-bottom:1px solid var(--line);display:flex;align-items:center;gap:10px"><b style="flex:1">'+esc(label)+'</b><button class="imp-x" data-rp-doc-close>✕</button></div><div data-rp-doc-body style="flex:1;min-height:0;display:grid;place-items:center;padding:12px;overflow:auto"><span class="muted">Abriendo documento…</span></div></div>';
    document.body.appendChild(back);
    var blobUrl='',close=function(){try{if(blobUrl)URL.revokeObjectURL(blobUrl);}catch(e){}back.remove();};back.querySelector('[data-rp-doc-close]').onclick=close;back.addEventListener('click',function(e){if(e.target===back)close();});
    var out=await provider.resolve(ref,ctx),body=back.querySelector('[data-rp-doc-body]');
    if(!out||out.ok!==true||!out.previewUrl){body.innerHTML='<div class="muted">No fue posible abrir este documento. Puedes intentar descargarlo.</div>';return false;}
    blobUrl=out.previewUrl;var mime=clean(out.mimeType).toLowerCase();
    if(mime.indexOf('image/')===0){body.innerHTML='<img src="'+esc(blobUrl)+'" alt="'+esc(label)+'" style="max-width:100%;max-height:100%;object-fit:contain">';return true;}
    if(mime==='application/pdf'){
      body.innerHTML='<div data-rp-pdf-preview="1" data-rp-pdf-mode="new-tab" style="width:100%;min-height:60dvh;display:grid;place-items:center;padding:24px;box-sizing:border-box"><div style="max-width:560px;text-align:center"><div style="font-weight:700;margin-bottom:8px">Documento PDF disponible</div><div class="muted" style="line-height:1.5;margin-bottom:16px">Para asegurar compatibilidad con el navegador, este PDF se abre en una pestaña independiente.</div><button class="btn primary" type="button" data-rp-pdf-open>Abrir PDF en una pestaña</button></div></div>';
      var openPdf=body.querySelector('[data-rp-pdf-open]');if(openPdf)openPdf.onclick=function(){try{window.open(blobUrl,'_blank','noopener,noreferrer');}catch(e){}};
      return true;
    }
    body.innerHTML='<iframe src="'+esc(blobUrl)+'" title="'+esc(label)+'" style="border:0;width:100%;height:100%;min-height:60dvh"></iframe>';
    return true;
  }
  function wireReceiptDocuments(target,r,p,c){
    if(!target)return;var ctxBase=function(kind){return receiptDocumentContext(r,p,c,kind);};
    target.querySelectorAll('[data-rp-document-view]').forEach(function(btn){btn.addEventListener('click',async function(e){e.preventDefault();e.stopPropagation();btn.disabled=true;try{await openReceiptDocument(btn.getAttribute('data-rp-document-ref'),ctxBase(btn.getAttribute('data-rp-document-view')),btn.getAttribute('data-rp-document-view')==='insurer_invoice'?'Factura / soporte de aplicación':'Soporte de pago');}finally{btn.disabled=false;}});});
    target.querySelectorAll('[data-rp-document-download]').forEach(function(btn){btn.addEventListener('click',async function(e){e.preventDefault();e.stopPropagation();var provider=Orbit.productDriveDocumentProviderP0;if(!provider||typeof provider.download!=='function')return;btn.disabled=true;var original=btn.textContent;btn.textContent='Descargando…';try{var out=await provider.download(btn.getAttribute('data-rp-document-ref'),ctxBase(btn.getAttribute('data-rp-document-download')));if(!out||out.ok!==true)Orbit.ui&&Orbit.ui.toast&&Orbit.ui.toast('No fue posible descargar el documento.');}finally{btn.disabled=false;btn.textContent=original;}});});
  }
  function advisorRole(){try{var role=String(Orbit.session&&Orbit.session.rol&&Orbit.session.rol()||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,'_');return['asesor','asesora','asesor_sr','asesora_sr','asesor_jr','asesora_jr','comercial'].indexOf(role)>=0;}catch(e){return false;}}
  function receiptAction(r){
    var c=linkedCobro(r&&r.id),op=low(r&&r.estadoOperativo),paid=!!(c&&(low(c.estado)==='pagado'||c.paymentState==='PAID_DIRECT'||c.paymentState==='PAID_REPORTED'||c.paymentState==='PAID_INFERRED'));
    if(paid){if(advisorRole())return{kind:'applied',label:'Pago aplicado'};var applied=(c&&c.conciliado===true)||String(c&&c.applicationState||'').toUpperCase()==='APPLIED_DIRECT';return applied?{kind:'enrich',label:'Completar datos del pago'}:{kind:'reconcile',label:'Conciliar / completar datos'};}
    if(op==='requiere_validacion_estado'||op==='no_pendiente_segun_aseguradora')return{kind:'review',label:'Revisar'};
    if(op==='pago_reportado'||op==='pago_reportado_asesor'){
      var origin=paymentOriginKind(r);
      if(origin==='CRM_DIRECT')return{kind:'crm_direct',label:'Conciliar'};
      if(origin==='ADVISOR_REPORTED')return advisorRole()?{kind:'advisor_sent',label:'Enviado a Ops'}:{kind:'advisor_validate',label:'Validar y aplicar'};
      if(origin==='CLIENT_PORTAL')return{kind:'reported',label:'Aplicar pago'};
      return{kind:'review',label:'Revisar origen'};
    }
    return advisorRole()?{kind:'advisor_report',label:'Reportar pago'}:{kind:'apply',label:'Aplicar pago'};
  }
  function invokeReceiptPayment(receiptId,reported,advisorReport){
    var mod=Orbit.modules&&Orbit.modules.cobros;
    if(advisorReport&&mod&&typeof mod.reportarPago==='function')return mod.reportarPago(receiptId);
    if(reported&&mod&&typeof mod.validarReporte==='function')return mod.validarReporte(receiptId);
    if(mod&&typeof mod.aplicarPago==='function')return mod.aplicarPago(receiptId);
    try{Orbit.ui&&Orbit.ui.toast&&Orbit.ui.toast('Aplicación canónica de pagos no disponible.');}catch(e){}
  }
  function invokeReceiptReconciliation(receiptId){
    var mod=Orbit.modules&&Orbit.modules.cobros,c=linkedCobro(receiptId);
    if(mod&&typeof mod.conciliarFactura==='function')return mod.conciliarFactura(receiptId);
    try{Orbit.ui&&Orbit.ui.toast&&Orbit.ui.toast('Conciliación canónica no disponible.');}catch(e){}
  }
  function actionHtml(r){
    var a=receiptAction(r),id=esc(r&&r.id);
    if(a.kind==='applied')return'<span class="badge ok">Pago aplicado</span>';
    if(a.kind==='crm_direct'||a.kind==='reconcile'||a.kind==='enrich')return'<button class="btn primary sm" data-rp-reconcile-payment="'+id+'">'+a.label+'</button>';
    if(a.kind==='advisor_sent')return'<span class="badge info">Enviado a Ops</span>';
    if(a.kind==='review')return'<span class="badge warn">Revisar</span>';
    return'<button class="btn primary sm" data-rp-apply-payment="'+id+'" data-rp-reported="'+(a.kind==='reported'?'1':'0')+'" data-rp-advisor-report="'+(a.kind==='advisor_report'?'1':'0')+'">'+a.label+'</button>';
  }

  // Presentation delegates financial authority to the canonical query owner.
  // A retained nominal premium is not an open balance; an unknown balance is
  // never replaced with the receipt total or silently displayed as zero.
  function currentPortfolioBalance(row,context){
    var q=Orbit.q;
    if(!row||!q||typeof q.portfolioOpen!=='function')return{open:null,value:null,source:'UNVERIFIED'};
    var open=q.portfolioOpen(row);
    if(!open)return{open:false,value:0,source:'CLOSED_OBLIGATION'};
    if(typeof q.portfolioAmountProof!=='function')return{open:true,value:null,source:'UNVERIFIED'};
    var ctx=context||(typeof q.portfolioAmountContext==='function'?q.portfolioAmountContext():null),proof=q.portfolioAmountProof(row,ctx);
    return{open:true,value:numberOrNull(proof&&proof.value),source:clean(proof&&proof.source)||'UNVERIFIED'};
  }

  function portfolioSummary(cid){
    var rows=Orbit.store.where('carteraPrimas',function(r){return r&&r.clienteId===cid;}),historical=rows.filter(function(r){return isHistorical(r)&&portfolioClass(r).open;}),review=rows.filter(isCalendarReview),active=rows.filter(function(r){return calendarClass(r)==='current'&&portfolioClass(r).open;});
    var future=active.filter(isFuture),due=active.filter(function(r){return portfolioClass(r).overdue;}),undated=active.filter(function(r){return portfolioClass(r).unknownDate;});
    var reconciled=active.filter(isPortfolioReconciled);
    var context=Orbit.q&&typeof Orbit.q.portfolioAmountContext==='function'?Orbit.q.portfolioAmountContext():null;
    var balanceOf=function(row){return currentPortfolioBalance(row,context).value;};
    var futureByCurrency=sumByCurrency(future,balanceOf),dueByCurrency=sumByCurrency(due,balanceOf),historicalByCurrency=sumByCurrency(historical,balanceOf),reviewByCurrency=sumByCurrency(review,balanceOf),reconciledByCurrency=sumByCurrency(reconciled,balanceOf),activeByCurrency=sumByCurrency(active,balanceOf),undatedByCurrency=sumByCurrency(undated,balanceOf);
    return{rows:rows,future:future,due:due,undated:undated,historical:historical,review:review,active:active,reconciled:reconciled,
      futureByCurrency:futureByCurrency,dueByCurrency:dueByCurrency,undatedByCurrency:undatedByCurrency,historicalByCurrency:historicalByCurrency,reviewByCurrency:reviewByCurrency,reconciledByCurrency:reconciledByCurrency,activeByCurrency:activeByCurrency,
      futureAmount:homogeneousAmount(futureByCurrency),dueAmount:homogeneousAmount(dueByCurrency),historicalAmount:homogeneousAmount(historicalByCurrency),reviewAmount:homogeneousAmount(reviewByCurrency),reconciledAmount:homogeneousAmount(reconciledByCurrency),totalAmount:homogeneousAmount(activeByCurrency)};
  }

  function markSummaryApplied(r){
    if(!r||typeof r!=='object')return r;
    try{Object.defineProperty(r,'__orbitRpNativeSummaryApplied',{value:true,configurable:true,enumerable:false});}catch(e){}
    return r;
  }

  function installQueryProjection(){
    if(!storeReady()||!Orbit.q||typeof Orbit.q.clienteResumen!=='function')return false;
    var q=Orbit.q;
    q.recibosEsperadosDe=function(cid){return Orbit.store.where('recibosEsperados',function(r){return r&&r.clienteId===cid&&calendarClassReceipt(r)==='current';});};
    q.recibosHistoricosDe=function(cid){return Orbit.store.where('recibosEsperados',function(r){return r&&r.clienteId===cid&&calendarClassReceipt(r)==='history';});};
    q.recibosRevisionDe=function(cid){return Orbit.store.where('recibosEsperados',function(r){return r&&r.clienteId===cid&&calendarClassReceipt(r)==='review';});};
    q.carteraPrimasDe=function(cid){return Orbit.store.where('carteraPrimas',function(r){return r&&r.clienteId===cid;});};
    q.carteraPrimasResumenDe=portfolioSummary;
    if(q.__rpNativeClienteResumenOwner!==q.clienteResumen){
      var base=q.clienteResumen.bind(q);
      var projected=function(cid){
        var r=base(cid);if(r&&r.__orbitRpNativeSummaryApplied===true)return r;
        r=r||{};var p=portfolioSummary(cid),rec=q.recibosEsperadosDe(cid);
        r.recibosEsperados=rec;r.carteraPrimas=p.rows;r.carteraActiva=p.active;r.carteraHistorica=p.historical;
        r.carteraFutura=p.future;r.carteraExigible=p.due;r.carteraConciliada=p.reconciled;
        r.carteraHistoricaMonto=p.historicalAmount;
        r.carteraConciliadaMonto=p.reconciledAmount;r.carteraTotal=p.totalAmount;
        // Financial health belongs to the canonical Cliente 360 read-model.
        return markSummaryApplied(r);
      };
      q.clienteResumen=projected;q.__rpNativeClienteResumenOwner=projected;
    }
    wrappedQuery=q.__rpNativeClienteResumenOwner===q.clienteResumen;
    status.owners.query=wrappedQuery;
    return wrappedQuery;
  }

  function activeClientId(){try{return Orbit.route&&Orbit.route.params&&Orbit.route.params.c||'';}catch(e){return'';}}
  // I6.5/B4-003: this bridge owns receipts presentation, never Cliente 360
  // canonical summary KPIs. It must not relabel or aggregate currencies here.
  function patchHeader(cid){return false;}
  function policyLabel(p){var a=Orbit.store.get('aseguradoras',p.aseguradoraId)||{};return clean(p.numero||'—')+(a.nombre?' · '+clean(a.nombre):'');}
  function receiptStateNote(r,portfolio,payment){
    var provenance=paymentProvenanceKind(r,payment),evidence=payment&&clean(payment.id)?payment:r;
    if(provenance==='INFERRED')return'Pago inferido a partir de evidencia autoritativa. La fecha real de pago no se inventa; la conciliación se muestra como una dimensión separada.';
    if(isPaymentReconciled(evidence))return'Este pago confirmado ya fue conciliado contra fuentes autoritativas.';
    if(provenance==='DIRECT')return'El pago está confirmado. Su aplicación o conciliación con la aseguradora se controla por separado.';
    if(isPortfolioReconciled(portfolio)&&portfolioClass(portfolio).open)return'El saldo pendiente fue conciliado contra la fuente de autoridad de la aseguradora. Esto confirma cartera; no equivale a un pago.';
    var s=clean(r&&r.estadoOperativo);
    if(s==='pago_reportado'){
      var origin=paymentOriginKind(r);
      if(origin==='CRM_DIRECT')return'Pago histórico registrado en SIGA. Es evidencia directa de pago y no requiere aplicación manual; queda pendiente de conciliación canónica.';
      if(origin==='CLIENT_PORTAL')return'Existe evidencia de pago reportado por el cliente. Si la coincidencia es única y válida, se aplica automáticamente; los casos ambiguos quedan para revisión.';
      return'Existe evidencia de pago, pero su origen debe resolverse antes de materializar o conciliar.';
    }
    if(s==='no_pendiente_segun_aseguradora')return'La aseguradora no reporta saldo pendiente; la ausencia de saldo no crea por sí sola un cobro conciliado.';
    if(s==='requiere_validacion_estado')return'El estado requiere validación antes de cualquier conciliación.';
    return'Este registro pertenece al calendario de recibos; los cobros conciliados se administran por separado.';
  }
  function businessSourceRef(v){
    var t=clean(v);
    if(!t||/^(I\d|GRAVICENTRA_|ORBIT_|MATCH_|SEED_|VALIDATOR_|OWNER_)/i.test(t)||/^[A-Z0-9_]{14,}$/.test(t))return'';
    return t;
  }
  function businessMatch(v){
    var s=low(v);
    if(!s)return'';
    if(/exact|high|alta|confirmed|confirmad/.test(s))return'Coincidencia confirmada';
    if(/prob|medium|media|review|revis/.test(s))return'Coincidencia por revisar';
    if(/low|baja|conflict|ambigu/.test(s))return'Requiere revisión';
    return'';
  }
  // A plan with applied payments stays editable: the editor itself keeps every paid receipt.
  // Only a missing permission or an unconfirmed read stops it here.
  function planBlockReason(policyId,receiptId){
    var domain=Orbit.policyReceipts, store=Orbit.store;
    var pending='Sin confirmar · revisa los recibos y cobros antes de editar';
    try{
      if(!policyId || !receiptId || !domain || !domain.canManagePolicies())return 'Sin permiso para editar el plan';
      var status=store._productStatus && store._productStatus();
      var collections=['recibosEsperados','cobros'];
      if(store._productStatus && collections.some(function(key){
        return !status || !(status.serverConfirmedCollections||[]).includes(key) ||
          (status.deniedCollections||[]).includes(key) || (status.snapshotErrors||{})[key];
      }))return pending;
      var receipt=store.get('recibosEsperados',receiptId);
      if(!receipt || receipt.polizaId!==policyId || !store.get('polizas',policyId))return pending;
      return '';
    }catch(_){return pending;}
  }
  function bindPlanEdit(button,policyId,receiptId,beforeOpen){
    function refresh(){
      var reason=planBlockReason(policyId,receiptId);
      button.disabled=!!reason;
      button.textContent=reason || 'Editar plan de recibos';
      return !reason;
    }
    refresh();
    button.addEventListener('click',function(){
      if(!refresh())return;
      var mod=Orbit.modules&&Orbit.modules.cliente360;
      if(!mod || typeof mod.editarPoliza!=='function')return;
      if(beforeOpen)beforeOpen();
      mod.editarPoliza(policyId);
    });
  }
  function receiptLockedForEdit(r){
    if(Orbit.policyReceipts && typeof Orbit.policyReceipts.receiptEditLocked==='function' && Orbit.policyReceipts.receiptEditLocked(r))return true;
    var op=low(r&&r.estadoOperativo);return !!(r&&(r.fechaPago||r.conciliado===true||r.conciliadoPago===true||op==='pago_reportado'||clean(r.fechaPagoReportada)||clean(r.reportado)||low(r.estado)==='pagado'||low(r.estado)==='conciliado'));
  }
  // The engine retains a callable/transport code, never display its raw message.
  // This diagnostic does not imply that a failed or unconfirmed write was applied.
  function receiptEditFailureText(out){
    var localCodes=['permiso_poliza_denegado','contrato_atomico_no_disponible','recibo_no_encontrado','recibo_con_evidencia_pago_protegido','motivo_requerido','poliza_no_encontrada','recibo_fecha_invalida','recibo_edit_readback_missing','recibo_edit_commit_failed','condicion_contractual_editar_desde_poliza'];
    var transportCodes=['PRODUCT_BATCH_INVALID','PRODUCT_BATCH_MUTATION_INVALID','PRODUCT_BATCH_DUPLICATE_TARGET','PRODUCT_BATCH_INSERT_ALREADY_EXISTS','PRODUCT_BATCH_UPDATE_NOT_FOUND','PRODUCT_BATCH_REMOVE_NOT_FOUND','PRODUCT_WRITE_MEMBERSHIP_REQUIRED','PRODUCT_WRITE_AUTH_CONTEXT_MISSING','PRODUCT_WRITE_AUTH_CONTEXT_MISMATCH','PRODUCT_WRITE_AUTH_RESTORE_TIMEOUT','PRODUCT_WRITE_ACCESS_OWNER_MISSING','PRODUCT_WRITE_ACCESS_DENIED','PRODUCT_WRITE_RECORD_SCOPE_DENIED','PRODUCT_WRITE_COLLECTION_NOT_AUTHORIZED','PRODUCT_WRITE_SERVER_TRANSPORT_REQUIRED','PRODUCT_SERVER_CANONICAL_READBACK_REQUIRED','PRODUCT_RUNTIME_NOT_CONFIGURED','PROTECTED_READ_CANDIDATE_DISABLED','PROTECTED_READ_HOST_DENIED'];
    var callableCodes=['cancelled','unknown','invalid-argument','deadline-exceeded','not-found','already-exists','permission-denied','resource-exhausted','failed-precondition','aborted','out-of-range','unimplemented','internal','unavailable','data-loss','unauthenticated'];
    var readbackCodes=['PRODUCT_SERVER_CANONICAL_READBACK_TARGET_MISSING','PRODUCT_SERVER_CANONICAL_DELETE_NOT_CONFIRMED','PRODUCT_SERVER_CANONICAL_WRITE_NOT_CONFIRMED'];
    var errors=out&&Array.isArray(out.errors)?out.errors.slice(0,4):[],safeErrors=[];
    errors.forEach(function(value){
      if(typeof value!=='string')return;
      if(localCodes.indexOf(value)>=0&&safeErrors.indexOf(value)<0)safeErrors.push(value);
      else if(/^recibo_valor_invalido:(primaNeta|gastosExpedicion|gastosFinanciamiento|descuento|impuestosIVA|primaTotal)(?![\s\S])/.test(value)&&safeErrors.indexOf('recibo_valor_invalido')<0)safeErrors.push('recibo_valor_invalido');
    });
    var raw=out&&typeof out.error==='string'?out.error:'',code='ERROR_NO_CLASIFICADO';
    if(transportCodes.indexOf(raw)>=0)code=raw;
    else if(callableCodes.indexOf(raw.replace(/^functions\//,''))>=0)code=raw;
    else readbackCodes.forEach(function(value){if(raw===value||raw.indexOf(value+':')===0)code=value;});
    var op=out&&typeof out.operationId==='string'&&/^recedit_[a-z0-9]{8,12}_[a-z0-9]{1,5}(?![\s\S])/.test(out.operationId)?out.operationId:'';
    return 'No fue posible actualizar este recibo: '+(safeErrors.join(', ')||'recibo_edit_no_confirmado')+'. Código: '+code+'.'+(op?' Operación: '+op+'.':'')+' Revisa el recibo antes de reintentar; esta respuesta no confirma que el cambio se haya aplicado.';
  }
  function editReceipt(receiptId,cid){
    var r=Orbit.store.get('recibosEsperados',receiptId);if(!r)return false;
    if(receiptLockedForEdit(r)){try{Orbit.ui.toast('La edición está bloqueada porque este recibo tiene un pago. Usa «Corregir pago» para retirarlo y después edita el recibo.');}catch(e){}return false;}
    if(!Orbit.policyReceipts||typeof Orbit.policyReceipts.updateReceipt!=='function')return false;
    ensureReceiptResponsiveStyles();
    var cur=r.moneda||(Orbit.store.get('polizas',r.polizaId)||{}).moneda||'GTQ',old=document.getElementById('rp-edit-receipt');if(old)old.remove();
    var back=document.createElement('div');back.id='rp-edit-receipt';back.className='drawer-back open';back.style.cssText='display:grid;place-items:center;z-index:245';
    var val=function(v){return v==null?'':String(v);},n=function(v){var x=numberOrNull(v);return x==null?'':String(x);};
    // Read compatible receipt aliases without changing the stored record.
    // A documented zero takes precedence over an older nonzero alias.
    var receiptValue=function(keys){for(var i=0;i<keys.length;i++){var value=r[keys[i]];if(value!=null&&clean(value)!=='')return value;}return null;};
    var displayed={primaNeta:receiptValue(['primaNeta','neta']),gastosExpedicion:receiptValue(['gastosExpedicion','gastosEmision']),gastosFinanciamiento:receiptValue(['gastosFinanciamiento','gastosFinan']),impuestosIVA:receiptValue(['impuestosIVA','iva']),primaTotal:receiptValue(['primaTotal','montoTotal','monto'])};
    var documentedNote='<div class="cfg-note" data-rp-documented-terms="1"><b>Cargo no gravado: '+esc(moneyDetail(r.cargoNoGravadoMonto||0,cur))+'</b>'+(r.cargoNoGravadoConcepto?' · '+esc(r.cargoNoGravadoConcepto):'')+(r.cargoNoGravadoDocumentRef?'<br>Documento: '+esc(r.cargoNoGravadoDocumentRef):'')+(r.fechaVencimientoContractual?'<br>Vencimiento contractual: '+esc(fmtDate(r.fechaVencimientoContractual))+' · '+esc(r.vencimientoDocumentRef||''):'')+'<br>El cargo y el calendario contractual se corrigen desde el plan de la póliza, con su documento. La fecha límite operativa de este recibo es independiente.<br><button type="button" class="btn ghost sm" data-rp-edit-contract>Editar plan de recibos</button></div>';
    back.innerHTML=`<div class="card" data-rp-edit-receipt-card="1" style="width:min(760px,96vw);max-height:92vh;overflow:auto;padding:0"><div style="padding:17px 20px;border-bottom:1px solid var(--line);display:flex;justify-content:space-between;gap:12px"><div><small class="muted">Edición individual controlada</small><b style="display:block;font-family:var(--f-display);font-size:18px">Recibo ${esc(receiptOrdinalLabel(r))}</b><small class="muted">Solo cambia este recibo; no modifica los recibos hermanos.</small></div><button class="imp-x" data-rp-close>✕</button></div><div style="padding:18px 20px;display:grid;gap:12px"><div class="cfg-note">Los recibos pagados, conciliados o con pago reportado están protegidos. Si el total deja de coincidir con la póliza, la diferencia seguirá visible para conciliación.</div>${documentedNote}<div class="cgrid"><label class="ce-l">Serie / cuota interna<input class="o-sel" data-rp-serie value="${esc(val(r.serie||r.cuota))}"></label><label class="ce-l">Número de requerimiento de aseguradora<input class="o-sel" data-rp-source-receipt value="${esc(val(r.numeroReciboFuente))}"></label><label class="ce-l">Fecha límite operativa<input type="date" class="o-sel" data-rp-due value="${esc(dueDate(r))}"></label><label class="ce-l">Prima neta<input type="number" step="0.01" class="o-sel" data-rp-net value="${esc(n(displayed.primaNeta))}"></label><label class="ce-l">Gastos expedición<input type="number" step="0.01" class="o-sel" data-rp-exp value="${esc(n(displayed.gastosExpedicion))}"></label><label class="ce-l">Gastos financieros<input type="number" step="0.01" class="o-sel" data-rp-fin value="${esc(n(displayed.gastosFinanciamiento))}"></label><label class="ce-l">Descuento / ajuste<input type="number" step="0.01" class="o-sel" data-rp-adj value="${esc(n(r.descuento))}"></label><label class="ce-l">IVA / impuestos<input type="number" step="0.01" class="o-sel" data-rp-tax value="${esc(n(displayed.impuestosIVA))}"></label><label class="ce-l">Total del recibo<input type="number" step="0.01" class="o-sel" data-rp-total value="${esc(n(displayed.primaTotal))}"></label></div><label class="ce-l">Motivo del cambio *<textarea class="o-sel" data-rp-reason rows="2" placeholder="Describe por qué se corrige este recibo"></textarea></label><div class="hint error" data-rp-error style="display:none"></div></div><div style="padding:14px 20px;border-top:1px solid var(--line);display:flex;justify-content:flex-end;gap:8px"><button class="btn ghost" data-rp-close>Cancelar</button><button class="btn primary" data-rp-save>Guardar recibo</button></div></div>`;
    document.body.appendChild(back);var close=function(){back.remove();};back.querySelectorAll('[data-rp-close]').forEach(function(x){x.addEventListener('click',close);});
    var contractButton=back.querySelector('[data-rp-edit-contract]');
    if(contractButton)bindPlanEdit(contractButton,r.polizaId,receiptId,close);
    var editFields=[['serie','[data-rp-serie]',false],['numeroReciboFuente','[data-rp-source-receipt]',false],['fechaLimite','[data-rp-due]',false],['primaNeta','[data-rp-net]',true],['gastosExpedicion','[data-rp-exp]',true],['gastosFinanciamiento','[data-rp-fin]',true],['descuento','[data-rp-adj]',true],['impuestosIVA','[data-rp-tax]',true],['primaTotal','[data-rp-total]',true]];
    var initialValues={};editFields.forEach(function(field){initialValues[field[0]]=clean(back.querySelector(field[1]).value);});
    back.querySelector('[data-rp-save]').addEventListener('click',async function(){
      var error=back.querySelector('[data-rp-error]'),reason=clean(back.querySelector('[data-rp-reason]').value),save=back.querySelector('[data-rp-save]');
      if(reason.length<5){error.style.display='';error.textContent='Indica un motivo claro de al menos 5 caracteres.';return;}
      var patch={};
      for(var i=0;i<editFields.length;i++){
        var field=editFields[i],raw=clean(back.querySelector(field[1]).value),initial=initialValues[field[0]];
        if(raw===initial)continue;
        if(field[2]){
          if(raw===''||!Number.isFinite(Number(raw))){error.style.display='';error.textContent='Completa los importes modificados con un número. Para cero, escribe 0.';return;}
          if(initial!==''&&Number(raw)===Number(initial))continue;
          patch[field[0]]=Number(raw);
        }else patch[field[0]]=raw;
      }
      if(!Object.keys(patch).length){error.style.display='';error.textContent='No hay cambios en los datos del recibo.';return;}
      save.disabled=true;save.textContent='Guardando…';
      var out=await Orbit.policyReceipts.updateReceipt(receiptId,patch,{motivo:reason});
      if(!out||out.ok!==true){error.style.display='';error.textContent=receiptEditFailureText(out);save.disabled=false;save.textContent='Guardar recibo';return;}
      close();renderReceiptDetail(receiptId,cid||r.clienteId);try{Orbit.ui.toast('Recibo actualizado y confirmado en servidor.');}catch(e){}
    });
    return true;
  }

  function renderReceiptDetail(receiptId,cid){
    var r=Orbit.store.get('recibosEsperados',receiptId);if(!r)return false;
    ensureReceiptResponsiveStyles();
    var p=Orbit.store.get('polizas',r.polizaId)||{},c=Orbit.store.get('clientes',cid||r.clienteId)||{},v=Orbit.store.where('vehiculos',function(x){return x&&x.polizaId===r.polizaId;})[0]||{},portfolio=Orbit.store.where('carteraPrimas',function(x){return x&&x.reciboId===r.id;})[0]||null,payment=linkedCobro(r.id)||{},cur=r.moneda||p.moneda||c.moneda||'GTQ',st=stateLabel(r,payment),rec=reconciliationLabel(payment&&clean(payment.id)?payment:r,portfolio),target=document.getElementById('c360-body')||document.getElementById('host');if(!target)return false;
    var paidDate=payment.paidDate||payment.fechaPago||r.paidDate||r.fechaPago||r.fechaPagoReportada||'',applicationDate=payment.applicationDate||r.applicationDate||'',invoiceNumber=payment.invoiceNumber||payment.numeroFactura||r.invoiceNumber||r.numeroFactura||'',paymentSupportRef=payment.paymentSupportDocumentRef||r.paymentSupportDocumentRef||'',invoiceDocumentRef=payment.invoiceDocumentRef||r.invoiceDocumentRef||'';
    var back='#/cliente360?c='+encodeURIComponent(cid||r.clienteId||p.clienteId||'')+'&t=recibos';
    var cell=function(k,val){var shown=val==null||clean(val)===''||/^(undefined|null)$/i.test(clean(val))?'Pendiente de completar':val;return'<div><div style="font-size:12px;font-weight:600;color:var(--ink-2);text-transform:uppercase;letter-spacing:.035em">'+esc(k)+'</div><div style="font-size:13.5px;font-weight:500;line-height:1.42;margin-top:3px">'+esc(shown)+'</div></div>';};
    var provenance=paymentProvenanceKind(r,payment);
    var balance=currentPortfolioBalance(portfolio),balanceState=balance.open===false?'closed':balance.value==null?'unverified':'open',balanceText=balance.value==null?'Importe por verificar':moneyDetail(balance.value,cur);
    var badgeRows=[st];if(payment&&clean(payment.id)&&rec&&clean(rec.t)!==clean(st.t))badgeRows.push(rec);
    var badges=badgeRows.filter(Boolean).map(function(x){return'<span class="badge '+x.c+'">'+esc(x.t)+'</span>';}).join('');
    var asOf=payment.evidenceAsOfDate||(payment.inferenceProvenance&&payment.inferenceProvenance.evidenceAsOfDate)||(portfolio&&portfolio.fechaCorteFuente)||r.fechaCorteFuente||'';
    var sourceRef=businessSourceRef(payment.sourceRef||payment.evidenceId||(payment.inferenceProvenance&&payment.inferenceProvenance.sourceRef)||(payment.inferenceProvenance&&payment.inferenceProvenance.evidenceId)||(portfolio&&portfolio.sourceRef)||r.sourceRef||'');
    var match=businessMatch((portfolio&&portfolio.matchQuality)||r.matchQuality||'');
    var operationalAsOf=asOf?cell('Datos actualizados al',fmtDate(asOf)):'';
    var inf=payment.inferenceProvenance||{},anchor=payment.anchorInstallment||inf.anchorInstallment||'',rule=payment.inferenceRuleId||inf.inferenceRuleId||'',confidence=payment.confidence||inf.confidence||'';
    var ruleLabel=rule==='INVOICE_CONTIGUOUS_PRIOR'?'Factura/recibo de aseguradora · cuotas anteriores':rule==='INSURER_PENDING_FROM_CONTIGUOUS_PRIOR'?'Estado de cuenta de aseguradora · cuotas anteriores':rule==='COMMISSION_CONTIGUOUS_PRIOR'?'Planilla de comisiones · cuotas anteriores':rule;
    var trace=[provenance?cell('Tipo de pago',provenance==='INFERRED'?'Inferido':'Directo/confirmado'):'',sourceRef?cell('Documento / evidencia de origen',sourceRef):'',anchor?cell('Cuota ancla',String(anchor)):'',ruleLabel?cell('Regla de inferencia',ruleLabel):'',asOf?cell('Evidencia al',fmtDate(asOf)):'',confidence?cell('Confianza',String(confidence).toUpperCase()==='HIGH'?'Alta':confidence):'',match?cell('Validación de coincidencia',match):''].filter(Boolean).join('');
    if(!trace)trace='<div class="muted">Sin detalles técnicos adicionales.</div>';
    var vehicle=[v.marca,v.linea,v.placa].filter(function(x){return x&&!/^(undefined|null)$/i.test(clean(x));}).join(' ');var canEditPlan=!!(p&&p.id&&Orbit.policyReceipts&&typeof Orbit.policyReceipts.canManagePolicies==='function'&&Orbit.policyReceipts.canManagePolicies());
    target.innerHTML='<div class="page orbit-receipt-fullpage" data-rp-receipt-detail="1" data-rp-receipt-detail-id="'+esc(r.id)+'" data-rp-owner="v920">'
      +'<div class="crumb" style="margin-bottom:14px"><a href="'+back+'" data-rp-back-local="1" style="color:var(--red)">‹ Volver a Recibos y pagos</a> / Recibo '+esc(receiptOrdinalLabel(r))+'</div>'
      +'<div class="card" style="overflow:hidden;margin-bottom:16px;border-left:4px solid var(--red)"><div data-rp-receipt-hero="1" style="padding:20px 22px;background:linear-gradient(135deg,#fff7f8 0%,#f7f4f0 68%,#f4f7fb 100%);display:flex;justify-content:space-between;align-items:flex-start;gap:16px;flex-wrap:wrap"><div><div class="muted" style="font-size:11px;text-transform:uppercase;letter-spacing:.12em">🧾 Recibo esperado · '+esc(receiptOrdinalLabel(r))+'</div><h2 style="color:var(--ink);margin:4px 0;font-family:var(--f-display);font-size:24px;font-weight:800">Póliza '+esc(r.polizaNumero||p.numero||'—')+'</h2><div style="color:var(--ink-2)">'+esc(vehicle||p.ramo||'')+'</div></div><span data-rp-hero-status="1" class="badge '+st.c+'" style="align-self:flex-start;flex:0 0 auto;margin-top:2px">'+esc(st.t)+'</span></div></div>'
      +'<div class="orbit-detail-layout" data-rp-detail-layout="1" style="display:grid;grid-template-columns:minmax(0,1.2fr) minmax(300px,.8fr);gap:16px"><section class="card pad"><h3 style="margin-top:0;font-size:17px;font-weight:800">🧾 Desglose del recibo</h3><div class="orbit-detail-grid" data-rp-detail-values="1" style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px">'
      +cell('Prima neta',moneyDetail(r.primaNeta,cur))+cell('Gastos de expedición',moneyDetail(r.gastosExpedicion,cur))+cell('Gastos financieros',moneyDetail(r.gastosFinanciamiento,cur))+cell('Otros / asistencias',moneyDetail(r.otros,cur))+cell('Cargo no gravado'+(r.cargoNoGravadoConcepto?' · '+r.cargoNoGravadoConcepto:''),moneyDetail(r.cargoNoGravadoMonto||0,cur))+(r.cargoNoGravadoDocumentRef?cell('Documento del cargo no gravado',r.cargoNoGravadoDocumentRef):'')+cell('Descuento / ajuste',moneyDetail(r.descuento,cur))+cell('IVA / impuestos',moneyDetail(r.impuestosIVA,cur))+cell('Prima total',moneyDetail(r.primaTotal!=null?r.primaTotal:(r.montoTotal!=null?r.montoTotal:r.monto),cur))+cell(r.fechaVencimientoContractual?'Vencimiento contractual documentado':'Vencimiento de cuota',fmtDate(r.fechaVencimientoContractual||r.vence))+(r.vencimientoDocumentRef?cell('Documento del vencimiento',r.vencimientoDocumentRef):'')+cell('Fecha límite operativa',fmtDate(dueDate(r)))+cell('Fecha real de pago',paidDate?fmtDate(paidDate):'No informada')+cell('Fecha operativa inferida',r.inferredEffectiveDate?fmtDate(r.inferredEffectiveDate):'No aplica')+cell('Fecha de aplicación',applicationDate?fmtDate(applicationDate):'Pendiente / no informada')+cell('Número de factura',invoiceNumber||'No informado')+receiptDocumentHtml('Soporte de pago',paymentSupportRef,'payment_support')+receiptDocumentHtml('Factura / soporte de aplicación',invoiceDocumentRef,'insurer_invoice')
      +'</div></section><div style="display:grid;gap:16px"><section class="card pad"><h3 style="margin-top:0;font-size:17px;font-weight:800">🔎 Estado del recibo</h3><div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px">'+badges+'</div>'+(provenance==='INFERRED'?'<div data-rp-payment-provenance="inferred" class="cfg-note" style="margin-bottom:10px"><b>Pago inferido</b> · fecha real de pago no informada'+(sourceRef?' · evidencia: '+esc(sourceRef):'')+'</div>':'')+'<div class="muted" style="line-height:1.5">'+esc(receiptStateNote(r,portfolio,payment))+'</div>'
      +'<div data-rp-current-balance="'+balanceState+'" style="margin-top:10px">Saldo pendiente: <span style="font-weight:600">'+esc(balanceText)+'</span></div>'
      +(balance.open===false?'<div class="muted" style="font-size:12px;margin-top:4px">La obligación está cerrada; el importe original del recibo se conserva como histórico.</div>':'')
      +'</section><section class="card pad"><h3 style="margin-top:0;font-size:17px;font-weight:800">📅 Información del registro</h3><div class="orbit-detail-grid" style="display:grid;grid-template-columns:1fr;gap:12px">'+(operationalAsOf||'<div class="muted">Sin fecha adicional reportada.</div>')+'</div><details class="gi-technical-origin" style="margin-top:14px"><summary>Detalles de origen y auditoría</summary><div class="orbit-detail-grid" style="display:grid;grid-template-columns:1fr;gap:12px;margin-top:12px">'+trace+'</div></details></section></div></div></div>';
    wireReceiptDocuments(target,r,p,c);
    var clientIdForBack=clean(cid||r.clienteId||p.clienteId),cliente360Mod=Orbit.modules&&Orbit.modules.cliente360;if(target.id==='host'&&clientIdForBack&&cliente360Mod&&typeof cliente360Mod.prepareReceiptReturn==='function')cliente360Mod.prepareReceiptReturn(clientIdForBack);var backLocal=target.querySelector('[data-rp-back-local="1"]');if(backLocal)backLocal.addEventListener('click',function(e){var clientId=clean(cid||r.clienteId||p.clienteId),body=document.getElementById('c360-body'),mod=Orbit.modules&&Orbit.modules.cliente360;if(clientId&&body&&target===body){e.preventDefault();e.stopPropagation();var t0=(window.performance&&performance.now)?performance.now():Date.now();renderReceipts(clientId);var t1=(window.performance&&performance.now)?performance.now():Date.now();window.OrbitRuntimeDiagnostics=window.OrbitRuntimeDiagnostics||{};OrbitRuntimeDiagnostics.receiptsBack={mode:'local_receipts_body',renderMs:Math.max(0,t1-t0),clientId:clientId,writes:0,fullCliente360Rebuild:false,routerReload:false};return;}if(clientId&&mod&&typeof mod.reabrir==='function'){e.preventDefault();e.stopPropagation();var f0=(window.performance&&performance.now)?performance.now():Date.now();mod.reabrir(clientId,'recibos');try{history.replaceState(history.state||null,'',back);}catch(_){}var f1=(window.performance&&performance.now)?performance.now():Date.now();window.OrbitRuntimeDiagnostics=window.OrbitRuntimeDiagnostics||{};OrbitRuntimeDiagnostics.receiptsBack={mode:'prefetched_cliente360_receipts',renderMs:Math.max(0,f1-f0),clientId:clientId,writes:0,fullCliente360Rebuild:true,summaryPrefetched:true,routerReload:false};}});
    var statusEl=target.querySelector('[data-rp-hero-status="1"]'),paymentAction=receiptAction(r);
    if(statusEl&&['apply','reported','advisor_report','advisor_validate','crm_direct','reconcile','enrich'].indexOf(paymentAction.kind)>=0){
      var paymentButton=document.createElement('button');paymentButton.className='btn primary sm';paymentButton.setAttribute('data-rp-detail-payment-action','1');paymentButton.style.marginLeft='8px';paymentButton.textContent=paymentAction.label;
      if(['crm_direct','reconcile','enrich'].indexOf(paymentAction.kind)>=0)paymentButton.addEventListener('click',function(){invokeReceiptReconciliation(r.id);});
      else paymentButton.addEventListener('click',function(){invokeReceiptPayment(r.id,paymentAction.kind==='reported',paymentAction.kind==='advisor_report');});
      statusEl.parentElement&&statusEl.parentElement.appendChild(paymentButton);
    }
    var cobrosMod=Orbit.modules&&Orbit.modules.cobros;
    if(statusEl&&statusEl.parentElement&&receiptLockedForEdit(r)&&!advisorRole()&&cobrosMod&&typeof cobrosMod.corregirPago==='function'){
      var fixButton=document.createElement('button');fixButton.className='btn ghost sm';fixButton.setAttribute('data-rp-correct-payment','1');fixButton.style.marginLeft='8px';fixButton.textContent='Corregir pago';
      fixButton.addEventListener('click',function(){cobrosMod.corregirPago(r.id,{done:function(){renderReceiptDetail(r.id,cid||r.clienteId);}});});
      statusEl.parentElement.appendChild(fixButton);
    }
    if(canEditPlan){var statusEl=target.querySelector('[data-rp-hero-status="1"]');if(statusEl){var parent=statusEl.parentElement,locked=receiptLockedForEdit(r),edit=document.createElement('button');edit.className='btn primary sm';edit.setAttribute('data-rp-edit-receipt','1');edit.textContent=locked?'🔒 Para editar, primero corrige el pago':'✏ Editar este recibo';edit.style.marginLeft='8px';edit.disabled=locked;if(!locked)edit.addEventListener('click',function(){editReceipt(r.id,cid||r.clienteId);});parent&&parent.appendChild(edit);if(Orbit.recordDelete&&typeof Orbit.recordDelete.can==='function'&&Orbit.recordDelete.can('recibosEsperados',r)){var del=document.createElement('button');del.className='btn ghost sm';del.setAttribute('data-rp-delete-receipt','1');del.style.marginLeft='8px';del.style.color='var(--danger,var(--red))';del.textContent=locked?'Eliminar bloqueado':'Eliminar';del.disabled=locked;if(!locked)del.addEventListener('click',async function(){var out=await Orbit.recordDelete.remove('recibosEsperados',r.id,{label:'Recibo '+(r.serie||r.cuota||r.id)});if(out&&out.ok){var clientId=clean(cid||r.clienteId||p.clienteId),mod=Orbit.modules&&Orbit.modules.cliente360;if(clientId&&mod&&typeof mod.reabrir==='function')mod.reabrir(clientId,'recibos');else location.hash=back;}});parent&&parent.appendChild(del);}var btn=document.createElement('button');btn.className='btn ghost sm';btn.style.marginLeft='8px';bindPlanEdit(btn,p.id,r.id);parent&&parent.appendChild(btn);}}
    return true;
  }
  function openReceiptDetail(receiptId,cid){
    var ok=renderReceiptDetail(receiptId,cid);if(!ok)return false;
    var r=Orbit.store.get('recibosEsperados',receiptId)||{},clientId=clean(cid||r.clienteId);
    if(clientId){var direct='#/cliente360?c='+encodeURIComponent(clientId)+'&t=recibos&r='+encodeURIComponent(receiptId);try{history.replaceState(history.state||null,'',direct);}catch(e){}}
    return true;
  }
  function wireReceiptRows(body,cid){if(!body)return;body.querySelectorAll('[data-rp-receipt-id]').forEach(function(row){if(row.dataset.rpWired==='1')return;row.dataset.rpWired='1';row.addEventListener('click',function(){openReceiptDetail(row.getAttribute('data-rp-receipt-id'),cid);});});body.querySelectorAll('[data-rp-apply-payment]').forEach(function(btn){if(btn.dataset.rpActionWired==='1')return;btn.dataset.rpActionWired='1';btn.addEventListener('click',function(e){e.stopPropagation();invokeReceiptPayment(btn.getAttribute('data-rp-apply-payment'),btn.getAttribute('data-rp-reported')==='1',btn.getAttribute('data-rp-advisor-report')==='1');});});body.querySelectorAll('[data-rp-reconcile-payment]').forEach(function(btn){if(btn.dataset.rpActionWired==='1')return;btn.dataset.rpActionWired='1';btn.addEventListener('click',function(e){e.stopPropagation();invokeReceiptReconciliation(btn.getAttribute('data-rp-reconcile-payment'));});});}

  function renderReceipts(cid){
    var body=document.getElementById('c360-body');if(!body||!Orbit.q||!Orbit.q.recibosEsperadosDe)return;
    var ps=Orbit.store&&typeof Orbit.store._productStatus==='function'?Orbit.store._productStatus():{},confirmed=ps.serverConfirmedCollections||[];
    if(confirmed.indexOf('recibosEsperados')<0||confirmed.indexOf('carteraPrimas')<0){body.setAttribute('data-rp-native-owner','v920');body.setAttribute('data-rp-loading','1');body.innerHTML='<div class="card pad"><b>Cargando recibos y cartera…</b><div class="muted" style="margin-top:5px">Validando el calendario y la cartera en la fuente canónica.</div></div>';return;}
    body.removeAttribute('data-rp-loading');
    var receipts=Orbit.q.recibosEsperadosDe(cid).slice().sort(function(a,b){return dueDate(a).localeCompare(dueDate(b));}),receiptHistory=(Orbit.q.recibosHistoricosDe?Orbit.q.recibosHistoricosDe(cid):[]),receiptReview=(Orbit.q.recibosRevisionDe?Orbit.q.recibosRevisionDe(cid):[]);
    var portfolio=Orbit.q.carteraPrimasDe(cid),byReceipt={};portfolio.forEach(function(x){byReceipt[x.reciboId]=x;});
    body.setAttribute('data-rp-native-owner','v920');
    body.setAttribute('data-rp-receipt-count',String(receipts.length));
    body.setAttribute('data-rp-receipt-history-count',String(receiptHistory.length));
    body.setAttribute('data-rp-receipt-review-count',String(receiptReview.length));
    body.setAttribute('data-rp-portfolio-count',String(portfolio.length));
    var policies=Orbit.store.where('polizas',function(p){return p&&p.clienteId===cid;}).filter(activePolicy);
    var selected=recFilter[cid]||'todas';if(selected!=='todas'&&!policies.some(function(p){return p.id===selected;})){selected='todas';recFilter[cid]='todas';}var shown=selected==='todas'?receipts:receipts.filter(function(r){return r.polizaId===selected;});
    var ps=portfolioSummary(cid),cur=(Orbit.store.get('clientes',cid)||{}).moneda||'GTQ';
    var opts='<option value="todas">Todas las pólizas</option>'+policies.map(function(p){return'<option value="'+esc(p.id)+'" '+(selected===p.id?'selected':'')+'>'+esc(policyLabel(p))+'</option>';}).join('');
    var rows=shown.map(function(r){
      var c=byReceipt[r.id]||null,p=Orbit.store.get('polizas',r.polizaId)||{},v=Orbit.store.where('vehiculos',function(x){return x&&x.polizaId===r.polizaId;})[0];
      var st=stateLabel(r,c),kind='Calendario vigente';
      var veh=v?[v.marca,v.linea,v.placa].filter(Boolean).join(' '):'';
      return'<tr class="clickable" data-rp-receipt-id="'+esc(r.id)+'"><td><b>'+esc(r.polizaNumero||p.numero||'—')+'</b><div class="muted" style="font-size:11px">'+esc(veh||p.ramo||'')+'</div></td><td><span class="badge neutral">'+kind+'</span></td><td>'+esc(receiptOrdinalLabel(r))+'</td><td>'+fmtDate(r.vence)+'</td><td>'+fmtDate(dueDate(r))+'</td><td class="num">'+currencySummaryHtml(sumByCurrency([r]))+'</td><td><span class="badge '+st.c+'">'+esc(st.t)+'</span></td><td class="rp-action-cell" style="text-align:right;white-space:nowrap;position:sticky;right:0;background:var(--surface,#fff);z-index:2">'+actionHtml(r)+'</td></tr>';
    }).join('');
    body.innerHTML='<div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:12px"><label style="font-size:12.5px;font-weight:600;color:var(--ink-2)">Filtrar por póliza:</label><select id="rp-native-policy" class="o-sel" style="max-width:360px">'+opts+'</select><span class="muted" style="margin-left:auto;font-size:12px">'+shown.length+' de '+receipts.length+' requerimientos vigentes</span></div><div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:12px;margin-bottom:14px"><div class="mini-stat"><div class="muted">Por vencer</div><b>'+currencySummaryHtml(ps.futureByCurrency)+'</b></div><div class="mini-stat"><div class="muted">Exigible</div><b>'+currencySummaryHtml(ps.dueByCurrency)+'</b></div><div class="mini-stat"><div class="muted">Histórica exigible</div><b>'+currencySummaryHtml(ps.historicalByCurrency)+'</b></div><div class="mini-stat"><div class="muted">En cartera</div><b>'+ps.active.length+'</b></div></div>'+(ps.undated.length?'<div class="cfg-note" data-rp-unknown-date="1" style="margin-bottom:12px">'+ps.undated.length+' obligación(es) sin fecha límite válida. Se conservan en cartera, pendientes de revisión, sin clasificarlas como futuras o vencidas.</div>':'')+(receiptReview.length?'<div class="card pad" data-rp-calendar-review="1" style="border-left:3px solid var(--warn);margin-bottom:12px"><b>Calendario requiere revisión</b><div class="muted" style="margin-top:4px">Hay '+receiptReview.length+' requerimiento(s) de calendarios incompatibles sin autoridad contractual suficiente. No se cuentan como cartera vigente hasta resolverlos.</div></div>':'')+(receiptHistory.length?'<div class="muted" data-rp-calendar-history-count style="font-size:12px;margin:0 0 10px">Historial de calendarios: '+receiptHistory.length+' requerimiento(s) anteriores conservados.</div>':'')+'<div class="card" style="overflow:hidden"><div style="overflow-x:auto"><table class="tbl" data-rp-receipts-table="1"><thead><tr><th>Póliza / riesgo</th><th>Tipo</th><th>Serie / recibo</th><th>Vencimiento de cuota</th><th>Fecha límite</th><th class="num">Monto</th><th>Estado</th><th class="rp-action-cell" style="position:sticky;right:0;background:var(--surface,#fff);z-index:2">Acción</th></tr></thead><tbody>'+(rows||'<tr><td colspan="8" class="muted" style="text-align:center;padding:24px">No hay recibos esperados registrados para este cliente.</td></tr>')+'</tbody></table></div><div style="padding:11px 14px;border-top:1px solid var(--line);font-size:12.5px;color:var(--ink-3)">En Recibos y pagos solo se aplica el pago. La conciliación se realiza después, en la pestaña Cobros.</div></div>';
    var sel=body.querySelector('#rp-native-policy');if(sel)sel.addEventListener('change',function(){recFilter[cid]=sel.value;renderReceipts(cid);});
    wireReceiptRows(body,cid);
  }

  function patchCobros(cid){
    var body=document.getElementById('c360-body');if(!body)return;
    var applied=Orbit.store.where('cobros',function(c){return c&&c.clienteId===cid;});
    var reported=Orbit.store.where('recibosEsperados',function(r){return r&&r.clienteId===cid&&low(r.estadoOperativo)==='pago_reportado';});
    var reconciled=applied.filter(isPaymentReconciled);
    if(body.querySelector('[data-rp-native-cobros-note]'))return;
    var note=document.createElement('div');note.setAttribute('data-rp-native-cobros-note','1');note.className='card';note.style.cssText='padding:12px 14px;margin-bottom:12px';
    var appliedText=applied.length?reconciled.length+' de '+applied.length+' cobros confirmados están conciliados.':'No hay cobros confirmados para este cliente.';
    var reportedText=reported.length?' Hay '+reported.length+' pago(s) reportado(s). Los reportes con coincidencia única y válida usan aplicación automática; solo los ambiguos o contradictorios quedan para revisión.':'';
    note.innerHTML='<b>Cobros y evidencia de pago</b><div class="muted" style="font-size:12.5px;margin-top:3px">'+appliedText+reportedText+' Cartera conciliada representa saldo pendiente confirmado, no pago.</div>';
    body.insertBefore(note,body.firstChild);
  }

  function ensureDirectReceiptRoute(){
    var cid=activeClientId(),receiptId=directReceiptId();
    if(!cid||!receiptId||!storeReady())return false;
    var existing=document.querySelector('[data-rp-receipt-detail-id="'+receiptId.replace(/"/g,'')+'"]');if(existing)return true;
    var client=Orbit.store.get('clientes',cid),receipt=Orbit.store.get('recibosEsperados',receiptId);
    if(!client||!receipt||clean(receipt.clienteId)!==clean(cid))return false;
    var body=document.getElementById('c360-body'),mod=Orbit.modules&&Orbit.modules.cliente360;
    if(!body&&mod&&typeof mod.reabrir==='function'){mod.reabrir(cid,'recibos');body=document.getElementById('c360-body');}
    if(!body)return false;
    return renderReceiptDetail(receiptId,cid)===true;
  }

  function watchDirectReceiptRoute(){
    if(directReceiptTimer){clearInterval(directReceiptTimer);directReceiptTimer=null;}
    var cid=activeClientId(),receiptId=directReceiptId();if(!cid||!receiptId)return false;
    var attempts=0,started=(w.performance&&performance.now)?performance.now():Date.now();
    var tick=function(){
      attempts+=1;
      if(!directReceiptId()||activeClientId()!==cid){if(directReceiptTimer){clearInterval(directReceiptTimer);directReceiptTimer=null;}return;}
      if(ensureDirectReceiptRoute()){
        if(directReceiptTimer){clearInterval(directReceiptTimer);directReceiptTimer=null;}
        w.OrbitRuntimeDiagnostics=w.OrbitRuntimeDiagnostics||{};
        OrbitRuntimeDiagnostics.directReceiptHydration={status:'opened',clientId:cid,receiptId:receiptId,attempts:attempts,elapsedMs:Math.max(0,((w.performance&&performance.now)?performance.now():Date.now())-started),writes:0};
        return;
      }
      if(attempts>=150){
        if(directReceiptTimer){clearInterval(directReceiptTimer);directReceiptTimer=null;}
        w.OrbitRuntimeDiagnostics=w.OrbitRuntimeDiagnostics||{};
        OrbitRuntimeDiagnostics.directReceiptHydration={status:'timeout',clientId:cid,receiptId:receiptId,attempts:attempts,elapsedMs:Math.max(0,((w.performance&&performance.now)?performance.now():Date.now())-started),writes:0};
      }
    };
    tick();if(!document.querySelector('[data-rp-receipt-detail-id="'+receiptId.replace(/"/g,'')+'"]'))directReceiptTimer=setInterval(tick,100);
    return true;
  }

  function patchClient(host){
    var cid=activeClientId();if(!cid||!host)return;patchHeader(cid);
    host.querySelectorAll('.ftab').forEach(function(el){
      if(el.dataset.rpNative==='1')return;el.dataset.rpNative='1';
      el.addEventListener('click',function(){patchHeader(cid);if(el.dataset.tab==='recibos')renderReceipts(cid);else if(el.dataset.tab==='cobros')patchCobros(cid);});
    });
    var active=host.querySelector('.ftab.active'),directId=directReceiptId();
    if(active&&active.dataset.tab==='recibos'){if(directId)renderReceiptDetail(directId,cid);else renderReceipts(cid);}else if(active&&active.dataset.tab==='cobros')patchCobros(cid);
  }

  function patchPolicyDrawer(id){
    var drawer=document.getElementById('pol-desg');if(!drawer)return;
    var p=Orbit.store.get('polizas',id)||{},allReceipts=Orbit.store.where('recibosEsperados',function(r){return r&&r.polizaId===id;}),receipts=allReceipts.filter(function(r){return calendarClassReceipt(r)==='current';}),receiptReview=allReceipts.filter(function(r){return calendarClassReceipt(r)==='review';});
    var portfolio=Orbit.store.where('carteraPrimas',function(r){return r&&r.polizaId===id;}),hist=portfolio.filter(isHistorical),cur=p.moneda||'GTQ';
    drawer.querySelectorAll('.badge').forEach(function(b){var t=clean(b.textContent);if(t==='Genera cartera')b.textContent='Genera calendario';else if(t==='Histórico (sin cartera)')b.textContent=hist.length?'Histórico · saldo exigible':'Histórico · sin saldo exigible';});
    var headings=Array.from(drawer.querySelectorAll('div')).filter(function(d){return clean(d.textContent).indexOf('🧾 Recibos generados (')===0&&d.children.length===0;});
    var h=headings[0];if(!h)return;h.textContent='🧾 Recibos esperados vigentes ('+receipts.length+')'+(receiptReview.length?' · revisión pendiente: '+receiptReview.length:'');
    var next=h.nextElementSibling;if(!next)return;
    var html=receipts.slice(0,24).map(function(r){var st=stateLabel(r),c=portfolio.find(function(x){return x&&x.reciboId===r.id;})||null,rs=reconciliationLabel(r,c);return'<tr class="clickable" data-rp-receipt-id="'+esc(r.id)+'"><td>'+esc(r.serie||'—')+'</td><td class="num">'+currencySummaryHtml(sumByCurrency([r]))+'</td><td>'+fmtDate(r.vence)+'</td><td>'+fmtDate(dueDate(r))+'</td><td><span class="badge '+st.c+'">'+esc(st.t)+'</span></td><td><span class="badge '+rs.c+'">'+esc(rs.t)+'</span></td></tr>';}).join('');
    next.outerHTML=receipts.length?'<div style="overflow-x:auto"><table class="tbl"><thead><tr><th>Serie</th><th class="num">Monto</th><th>Vencimiento de cuota</th><th>Fecha límite</th><th>Estado</th><th>Conciliación</th></tr></thead><tbody>'+html+'</tbody></table></div>':'<div class="muted" style="font-size:12.5px">Sin recibos esperados registrados.</div>';
    wireReceiptRows(drawer,p.clienteId);
  }

  function installVisualBridges(){
    if(!wrappedQuery)return false;
    var mod=Orbit.modules&&Orbit.modules.cliente360;
    if(mod&&typeof mod.render==='function'){
      if(mod.__rpNativeRenderOwner!==mod.render){var cr=mod.render.bind(mod),clientWrapper=function(host){var out=cr(host);patchClient(host);return out;};mod.render=clientWrapper;mod.__rpNativeRenderOwner=clientWrapper;}
      wrappedClient=mod.__rpNativeRenderOwner===mod.render;
    }else wrappedClient=false;
    var pol=Orbit.modules&&Orbit.modules.polizas;
    if(pol&&typeof pol.verDesglose==='function'){
      if(pol.__rpNativePolicyOwner!==pol.verDesglose){var pd=pol.verDesglose.bind(pol),policyWrapper=function(id){var out=pd(id);setTimeout(function(){patchPolicyDrawer(id);},0);return out;};pol.verDesglose=policyWrapper;pol.__rpNativePolicyOwner=policyWrapper;}
      wrappedPolicies=pol.__rpNativePolicyOwner===pol.verDesglose;
    }else wrappedPolicies=false;
    status.owners.client=wrappedClient;status.owners.policies=wrappedPolicies;refreshStatus();
    return wrappedClient&&wrappedPolicies;
  }

  function reconcileOwners(){installQueryProjection();installVisualBridges();refreshStatus();setTimeout(function(){try{var h=document.getElementById('mod-host')||document.getElementById('host');patchClient(h);ensureDirectReceiptRoute();}catch(e){}},0);}
  function scheduleReconcile(delay){
    if(reconcileScheduled)return;
    reconcileScheduled=true;
    setTimeout(function(){reconcileScheduled=false;reconcileOwners();},Math.max(0,Number(delay)||0));
  }
  function boot(){
    reconcileOwners();watchDirectReceiptRoute();
    setTimeout(function(){scheduleReconcile(0);watchDirectReceiptRoute();},100);
    setTimeout(function(){if(!status.ready)scheduleReconcile(0);watchDirectReceiptRoute();},1000);
  }

  w.addEventListener('hashchange',function(){scheduleReconcile(0);watchDirectReceiptRoute();});
  w.addEventListener('orbit:lab:canonical-view-hydrated',function(){scheduleReconcile(0);});
  w.addEventListener('orbit:store:emit',function(event){
    var c=event&&event.detail&&event.detail.collection||'';
    if(c==='recibosEsperados'||c==='polizas'||c==='*')invalidateReceiptClassIndex();
    if(['recibosEsperados','carteraPrimas','polizas','vehiculos','clientes','aseguradoras','cobros','*'].indexOf(c)>=0)scheduleReconcile(0);
  });
  try{document.addEventListener('orbit:store',function(event){
    var c=event&&event.detail&&event.detail.collection||'';
    if(c==='recibosEsperados'||c==='polizas'||c==='*')invalidateReceiptClassIndex();
    if(['recibosEsperados','carteraPrimas','polizas','vehiculos','clientes','aseguradoras','cobros','*'].indexOf(c)>=0)scheduleReconcile(0);
  });}catch(e){}
  try{document.addEventListener('orbit:session',function(){scheduleReconcile(0);});}catch(e){}

  Orbit.receiptsPortfolioProjectionV920={
    status:function(){refreshStatus();return clone(status);},
    amount:amount,dueDate:dueDate,stateLabel:stateLabel,isHistorical:isHistorical,isFuture:isFuture,
    isPaymentReconciled:isPaymentReconciled,isPortfolioReconciled:isPortfolioReconciled,
    reconciliationLabel:reconciliationLabel,portfolioSummary:portfolioSummary,
    renderReceipts:renderReceipts,renderReceiptDetail:renderReceiptDetail,openReceiptDetail:openReceiptDetail,editReceipt:editReceipt,
    reconcileOwners:reconcileOwners
  };
  Orbit.receiptsPortfolioProjection=Orbit.receiptsPortfolioProjectionV920;
  boot();
})();
