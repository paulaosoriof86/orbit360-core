/* Gravicentra Insurance · Product operational write facade P0 · Iteration 2 · 2026-09-01
   Read authority remains store-firestore-product-readonly-p0.
   Browser Firestore is read-only; all durable writes cross server-owned Firebase Functions.
   negocios/gestiones keep the semantic Ops/Leads owner. No LAB, seed, localStorage or silent fallback. */
(function(){
  'use strict';
  window.Orbit=window.Orbit||{};
  var VERSION='fase-a-i2-product-operational-write-20260930.5-r8-receipt-scope-owner';
  var GENERAL_COMMAND='orbit360ProductOperationalCommand';
  var GENERAL_PREVIEW_COMMAND='orbit360ProductOperationalCommandPreview';
  var GOALS_PREVIEW_COMMAND='orbit360ProductOperationalCommandGoalsPreview';
  var WORKFLOW_COMMAND='orbit360OpsLeadsCommand';
  var WORKFLOW_PREVIEW_COMMAND='orbit360OpsLeadsCommandPreview';
  var META_QA_CONTRACT='gravicentra-metas-preview-session-v1',META_QA_PERIOD='QA-B4-003';
  var SERVER_EMISSION_GUARD='__ORBIT_SERVER_EMISSION_PENDING__';
  var base=null, facade=null, provider=null, installed=false;
  var listeners=[], pending={}, pendingExpected={}, deleted={}, prefOverlay={};
  var metaPreviewCache={};
  var advisorCorrectionPreviews={};
  var state={ready:false,failClosed:true,pending:0,committed:0,failed:0,lastError:'',lastCommittedAt:'',tenantId:'',version:VERSION};

  var SURFACE=Object.freeze({
    clientes:'cliente360',
    aseguradoras:'aseguradoras',
    polizas:'polizas',
    vehiculos:'polizas',
    recibosEsperados:'cobros',
    carteraPrimas:'cobros',
    cobros:'cobros',
    negocios:'leads',
    gestiones:'ops',
    reclamos:'siniestros',
    finmovs:'conciliaciones',
    tareas:'ops',
    cancelaciones:'cancelaciones',
    comisiones:'comisiones',
    actividades:'cliente360',
    asesores:'equipo',
    metas:'equipo',
    auditoria:'equipo'
  });

  function text(v){return String(v==null?'':v).trim();}
  function clone(v){try{return JSON.parse(JSON.stringify(v));}catch(e){return v&&typeof v==='object'?Object.assign({},v):v;}}
  function idOf(row){return row&&(row.id||row.uid||row.codigo||row.numero||row.key);}
  function error(code){var e=new Error(code);e.code=code;state.lastError=code;throw e;}
  function member(){
    var m=Orbit.auth&&Orbit.auth.productUser;
    if(!m||m.productReadOnly!==true||!text(m.uid)||!text(m.tenantId)||!Array.isArray(m.roles)||!m.roles.length)error('PRODUCT_WRITE_MEMBERSHIP_REQUIRED');
    var role=text(m.activeRole);
    try{if(Orbit.session&&typeof Orbit.session.rol==='function')role=text(Orbit.session.rol())||role;}catch(e){}
    if(m.roles.indexOf(role)<0)error('PRODUCT_WRITE_MEMBERSHIP_REQUIRED');
    return Object.assign({},m,{activeRole:role});
  }
  function signedContext(p,m){
    // The read-only membership and the Firebase signed-in principal must be
    // the SAME actor. After a tab switches account or Auth is still restoring,
    // do not authorize a write under a stale productUser projection.
    return p.initialize().then(function(ctx){
      if(!ctx||!ctx.auth)throw new Error('PRODUCT_WRITE_AUTH_CONTEXT_MISSING');
      var signed=ctx.auth.currentUser;
      if(signed){
        if(text(signed.uid)!==text(m.uid))throw new Error('PRODUCT_WRITE_AUTH_CONTEXT_MISMATCH');
        return ctx;
      }
      if(typeof ctx.auth.authStateReady!=='function')throw new Error('PRODUCT_WRITE_AUTH_CONTEXT_MISMATCH');
      var timeout=null;
      return Promise.race([
        Promise.resolve().then(function(){return ctx.auth.authStateReady();}),
        new Promise(function(_,reject){timeout=setTimeout(function(){reject(new Error('PRODUCT_WRITE_AUTH_RESTORE_TIMEOUT'));},3500);})
      ]).then(function(){
        if(!ctx.auth.currentUser||text(ctx.auth.currentUser.uid)!==text(m.uid))
          throw new Error('PRODUCT_WRITE_AUTH_CONTEXT_MISMATCH');
        return ctx;
      }).finally(function(){if(timeout)clearTimeout(timeout);});
    });
  }
  function moduleFor(collection){
    var moduleKey=SURFACE[collection];
    if(!moduleKey)error('PRODUCT_WRITE_COLLECTION_NOT_AUTHORIZED');
    return moduleKey;
  }
  // A manual calendar task has no policy/client parent. Bind it to a real
  // authorized country and advisor BEFORE the optimistic write is exposed.
  // Never turn a multi-country "TODOS" selection into an implicit GT write.
  function scopedManualTask(row,m){
    if(text(row.polizaId||row.policyId||row.clienteId||row.clientId))return row;
    var allowed=[].concat(m.countries||[]).map(function(x){return text(x).toUpperCase();})
      .filter(function(x){return x==='GT'||x==='CO';});
    var declared=text(row.pais||row.country).toUpperCase();
    var chosen=text(Orbit.pais).toUpperCase();
    var country=declared||((chosen==='GT'||chosen==='CO')?chosen:'');
    if(!country&&allowed.length===1)country=allowed[0];
    if(!country||allowed.indexOf(country)<0)error('PRODUCT_TASK_COUNTRY_SELECTION_REQUIRED');
    var advisor=text(row.asesorId||row.advisorId||m.advisorId);
    if(!advisor)error('PRODUCT_TASK_ADVISOR_REQUIRED');
    row.pais=country;row.asesorId=advisor;
    return row;
  }
  function scopedMutationRow(collection,row,m){
    if(collection==='tareas')scopedManualTask(row,m);
    if(collection==='finmovs'){
      var country=text(row.pais||row.country).toUpperCase();
      var allowed=[].concat(m.countries||[]).map(function(x){return text(x).toUpperCase();});
      if((country!=='GT'&&country!=='CO')||allowed.indexOf(country)<0)error('PRODUCT_FINMOV_COUNTRY_REQUIRED');
    }
    return row;
  }
  function sensitiveInsurerPatch(collection,payload){
    if(collection!=='aseguradoras'||!payload||typeof payload!=='object')return false;
    return Object.keys(payload).some(function(k){return /(pass(word)?|contrasena|contraseña|secret|token|credential|credencial|username|usuario|login)/i.test(k);});
  }
  function authorize(collection,action,row,actualPatch){
    var moduleKey=moduleFor(collection);
    // A legacy insurer may already carry old top-level credential fields.
    // Authorize record scope on the full row, but validate secrets only in
    // the proposed durable delta. Unchanged historical fields are never sent
    // by insurerWritePayload and must not block a non-secret update.
    if(action!=='remove'&&sensitiveInsurerPatch(collection,actualPatch===undefined?row:actualPatch))
      error('PRODUCT_WRITE_SECURE_INSURER_OWNER_REQUIRED');
    if(!Orbit.access||typeof Orbit.access.can!=='function')error('PRODUCT_WRITE_ACCESS_OWNER_MISSING');
    var accessAction=action==='insert'?'create':'edit',m=member(),activeRole=text(m.activeRole).toLowerCase();
    var advisorSelfService=collection==='gestiones'&&action==='insert'&&/asesor|comercial/.test(activeRole)&&text(row&&row.asesorId)===text(m.advisorId);
    if(!advisorSelfService&&Orbit.access.can(moduleKey,accessAction)!==true)error('PRODUCT_WRITE_ACCESS_DENIED');
    if(row&&typeof Orbit.access.canAccessRecord==='function'&&Orbit.access.canAccessRecord(row,moduleKey,{collection:collection})!==true)error('PRODUCT_WRITE_RECORD_SCOPE_DENIED');
    return true;
  }
  function emit(collection){
    listeners.slice().forEach(function(fn){try{fn(collection||'*');}catch(e){}});
    try{document.dispatchEvent(new CustomEvent('orbit:store',{detail:{collection:collection||'*',operationalWrite:true}}));}catch(e){}
  }
  function pendingBucket(collection){return pending[collection]||(pending[collection]={});}
  function expectationBucket(collection){return pendingExpected[collection]||(pendingExpected[collection]={});}
  function deletedBucket(collection){return deleted[collection]||(deleted[collection]={});}
  function expectedPatch(input,collection){
    var out={},src=clone(input)||{};
    Object.keys(src).forEach(function(k){
      if(collection==='aseguradoras'&&(k==='actividad'||k==='actividadTotal'||k==='__syntheticQa'))return;
      // Server owns the durable hide timestamp and signed actor identity.
      // Comparing client-side display-role spelling against signed canonical
      // role leaves a stale optimistic overlay even after a successful commit.
      if(collection==='gestiones'&&['opsBoardHiddenAt','opsBoardHiddenByRole','opsBoardHiddenByUid','opsBoardHiddenByName'].includes(k))return;
      // The resolution owner appends the signed actor/result audit entry.
      if(collection==='gestiones'&&text(src.estado)==='Resuelta'&&k==='bitacora')return;
      if(k==='updatedAt'||k==='updatedByUid'||k==='updatedByEmail'||k==='createdAt'||k==='ownerUid'||k==='ownerEmail'||k==='tenantId'||k==='canonicalDocumentId'||k==='legacyDataId')return;
      out[k]=clone(src[k]);
    });
    return out;
  }
  function sameValue(a,b){
    if(a===b)return true;
    try{return JSON.stringify(a)===JSON.stringify(b);}catch(e){return false;}
  }
  // Command maps and the signed resolution are JSON objects, not ordered text.
  // Keep array order, types, keys and values exact; only map-key order may differ.
  function sameResolutionValue(a,b){
    if(a===b)return true;
    if(!a||!b||typeof a!=='object'||typeof b!=='object'||Array.isArray(a)!==Array.isArray(b))return false;
    if(Array.isArray(a))return a.length===b.length&&a.every(function(value,index){return sameResolutionValue(value,b[index]);});
    var ak=Object.keys(a).sort(),bk=Object.keys(b).sort();
    return ak.length===bk.length&&ak.every(function(key,index){return key===bk[index]&&sameResolutionValue(a[key],b[key]);});
  }
  function baseMatchesExpectation(row,expectation){
    if(!expectation)return false;
    if(expectation.awaitingResolutionReadback===true)return false;
    if(expectation.kind==='insert')return !!row;
    if(expectation.kind==='update'){
      if(!row)return false;
      var patch=expectation.patch||{};
      return Object.keys(patch).every(function(k){return k==='resolutionRequest'||k==='resolution'||expectation.resolutionReadbackVerified===true&&k==='bitacora'?sameResolutionValue(row[k],patch[k]):sameValue(row[k],patch[k]);})&&
        (!expectation.insurerActivityEventId||[].concat(row.actividad||[]).some(function(entry){return entry&&entry.eventId===expectation.insurerActivityEventId&&entry.serverOwned===true;}));
    }
    if(expectation.kind==='soft-remove')return !!row&&row.archivado===true;
    return false;
  }
  function setPending(collection,id,row,expectation,prior){
    pendingBucket(collection)[id]=clone(row);
    expectationBucket(collection)[id]=clone(expectation)||null;
    if(collection==='gestiones'&&prior&&text(prior.estado)!=='Resuelta'&&text(row&&row.estado)==='Resuelta'&&expectationBucket(collection)[id])
      expectationBucket(collection)[id].awaitingResolutionReadback=true;
    delete deletedBucket(collection)[id];
  }
  function clearPending(collection,id){
    delete (pending[collection]||{})[id];
    delete (pendingExpected[collection]||{})[id];
  }
  function reconcile(collection){
    var cols=collection&&collection!=='*'?[collection]:Array.from(new Set(Object.keys(pending).concat(Object.keys(deleted))));
    cols.forEach(function(c){
      var pendingIds=Object.keys(pending[c]||{}), deletedIds=Object.keys(deleted[c]||{});
      if(!pendingIds.length&&!deletedIds.length)return;
      var rows=base.all(c)||[], ids={};rows.forEach(function(r){var id=text(idOf(r));if(id)ids[id]=r;});
      pendingIds.forEach(function(id){
        var expectation=(pendingExpected[c]||{})[id];
        if(baseMatchesExpectation(ids[id],expectation))clearPending(c,id);
      });
      deletedIds.forEach(function(id){if(!ids[id])delete deleted[c][id];});
    });
  }
  function isSoftDeleted(row){
    if(!row||typeof row!=='object')return false;
    var state=text(row.estado||row.status).toLowerCase();
    return row.deleted===true||row.eliminado===true||state==='eliminado'||state==='deleted';
  }
  function visibleRows(rows,collection){
    // The explicitly marked Metas Preview fixture must not become an
    // institutional goal in Inicio, Insights or another business projection.
    return (rows||[]).filter(function(row){return !isSoftDeleted(row)&&!(collection==='metas'&&row&&(row.__metasPreviewQa===true||row.mes===META_QA_PERIOD||row.periodo===META_QA_PERIOD));});
  }
  function mergedAll(collection){
    var pendingIds=Object.keys(pending[collection]||{}), deletedIds=Object.keys(deleted[collection]||{});
    if(!pendingIds.length&&!deletedIds.length)return visibleRows(base.all(collection)||[],collection);
    var map={};
    (base.all(collection)||[]).forEach(function(row){var id=text(idOf(row));if(id)map[id]=clone(row);});
    pendingIds.forEach(function(id){map[id]=clone(pending[collection][id]);});
    deletedIds.forEach(function(id){delete map[id];});
    return visibleRows(Object.keys(map).map(function(id){return map[id];}),collection);
  }
  function metaPreviewFixtures(){
    if(!isB2PreviewHost())return [];
    var m;try{m=member();}catch(e){return [];}
    if(!['direccion','superadmin','super_admin','admintenant','admin_tenant','admin'].includes(text(m.activeRole).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase()))return [];
    var rows=metaPreviewCache[metaPreviewCacheKey(m)]||{},countries=[].concat(m.countries||[]).map(function(c){return text(c).toUpperCase();});
    return Object.keys(rows).map(function(id){return rows[id];}).filter(function(row){
      return row&&row.__syntheticQa===true&&row.__metasPreviewQa===true&&
        text(row.__metasPreviewActorUid)===text(m.uid)&&countries.includes(text(row.pais).toUpperCase())&&
        /^b4003qa_metas_[A-Za-z0-9_-]{8,64}_(?:prima|recaudo)$/.test(text(idOf(row)))&&!isSoftDeleted(row);
    }).map(clone);
  }
  function metaPreviewCacheKey(m){return [m.tenantId,m.uid,m.activeRole].map(text).join('|');}
  function metaPreviewContext(q,operations){
    if(!isB2PreviewHost())error('METAS_PREVIEW_CONTEXT_FORBIDDEN_ON_LIVE');
    q=q||{};
    var context={version:q.version,operation:text(q.operation),pais:text(q.pais),periodo:text(q.periodo)};
    if(text(q.runId))context.runId=text(q.runId);
    if(context.version!==1||!operations.includes(context.operation)||!['GT','CO'].includes(context.pais)||context.periodo!==META_QA_PERIOD||((context.operation!=='inspect'||context.runId)&&!/^[A-Za-z0-9_-]{8,64}$/.test(context.runId||'')))error('METAS_PREVIEW_CONTEXT_INVALID');
    return context;
  }
  function acceptMetaPreviewResponse(result,context,m,readOnly){
    var proof=result&&result.metaPreviewQa;
    if(!proof||proof.version!==1||proof.contractVersion!==META_QA_CONTRACT||proof.restoreSupported!==true||text(proof.actorUid)!==text(m.uid)||proof.pais!==context.pais||proof.periodo!==META_QA_PERIOD||(context.runId&&proof.runId!==context.runId)||(readOnly&&result.readOnly!==true))error('METAS_PREVIEW_SERVER_CONTRACT_REQUIRED');
    if(context.operation==='probe')return clone(proof);
    if(!['none','active','restored'].includes(proof.status)||!Array.isArray(proof.fixtures)||!Array.isArray(proof.fixtureIds))error('METAS_PREVIEW_SERVER_STATE_INVALID');
    if(context.operation==='write'&&proof.status!=='active'||context.operation==='restore'&&proof.status!=='restored')error('METAS_PREVIEW_SERVER_STATE_INVALID');
    var verified={};
    proof.fixtures.forEach(function(row){
      var id=text(idOf(row));
      if(!row||!['prima','recaudo'].includes(row.tipo)||id!=='b4003qa_metas_'+proof.runId+'_'+row.tipo||row.__syntheticQa!==true||row.__metasPreviewQa!==true||row.__metasPreviewRunId!==proof.runId||row.__metasPreviewActorUid!==m.uid||row.pais!==context.pais||row.mes!==META_QA_PERIOD||row.periodo!==META_QA_PERIOD||!Number.isFinite(row.valor)||row.valor<0||text(row.asesorId||row.advisorId)||!proof.fixtureIds.includes(id))error('METAS_PREVIEW_SERVER_FIXTURE_INVALID');
      verified[id]=clone(row);
    });
    var key=metaPreviewCacheKey(m),cache=Object.assign({},metaPreviewCache[key]||{});
    if(context.operation==='inspect')Object.keys(cache).forEach(function(id){if(cache[id].pais===context.pais)delete cache[id];});
    if(proof.status==='restored')Object.keys(cache).forEach(function(id){if(cache[id].__metasPreviewRunId===proof.runId)delete cache[id];});
    Object.assign(cache,verified);metaPreviewCache[key]=cache;
    return clone(proof);
  }
  function metaPreviewQaRead(input,operation){
    var context,m;
    try{context=metaPreviewContext(Object.assign({},input,{operation:operation}),['probe','inspect']);m=member();}catch(e){return Promise.reject(e);}
    return signedContext(provider,m).then(function(ctx){
      if(provider.browserFirestoreWriteAuthorized!==false||provider.serverWriteTransport!=='firebase-functions'||provider.noFallback!==true)error('PRODUCT_WRITE_SERVER_TRANSPORT_REQUIRED');
      return provider.callFunction(previewGeneralCommand(),{tenantId:m.tenantId,activeRole:m.activeRole,metaPreviewQa:context,mutations:[]},'us-east1');
    }).then(function(result){return acceptMetaPreviewResponse(result,context,m,true);});
  }
  function get(collection,id){
    id=text(id);
    if((deleted[collection]||{})[id])return null;
    var optimistic=(pending[collection]||{})[id];
    if(optimistic)return isSoftDeleted(optimistic)?null:clone(optimistic);
    if(collection==='metas'){var fixture=metaPreviewFixtures().find(function(row){return text(idOf(row))===id;});if(fixture)return fixture;}
    var durable=base.get(collection,id);
    return isSoftDeleted(durable)?null:durable;
  }
  function where(collection,fieldOrPredicate,opOrValue,maybeValue){
    var rows=mergedAll(collection);
    if(typeof fieldOrPredicate==='function')return rows.filter(fieldOrPredicate).map(clone);
    if(fieldOrPredicate&&typeof fieldOrPredicate==='object')return rows.filter(function(row){return Object.keys(fieldOrPredicate).every(function(k){return row&&row[k]===fieldOrPredicate[k];});}).map(clone);
    var op=arguments.length>=4?opOrValue:'==', value=arguments.length>=4?maybeValue:opOrValue, field=fieldOrPredicate;
    return rows.filter(function(row){if(!row)return false;if(op==='=='||op==='=')return row[field]===value;if(op==='!=')return row[field]!==value;if(op==='>')return row[field]>value;if(op==='>=')return row[field]>=value;if(op==='<')return row[field]<value;if(op==='<=')return row[field]<=value;if(op==='array-contains')return Array.isArray(row[field])&&row[field].indexOf(value)>=0;return false;}).map(clone);
  }
  function find(collection,predicate){var rows=typeof predicate==='function'?mergedAll(collection).filter(predicate):where(collection,predicate);return rows.length?clone(rows[0]):null;}
  function workflowOperation(action,collection,prior,row){
    if(collection==='negocios'){
      if(action==='insert')return'create_business';
      if(action==='remove'||(prior&&prior.archivado!==true&&row&&row.archivado===true))return'archive_business';
      if(action==='update'&&prior&&row&&text(prior.etapa)!==text(row.etapa))return'transition_business';
      return'update_business';
    }
    if(collection==='gestiones'){
      if(action==='insert'){
        var origin=text(row&&row.origen).toLowerCase();
        return /portal|solicitud del cliente/.test(origin)?'portal_request':'create_management';
      }
      if(action==='remove'||(prior&&prior.archivado!==true&&row&&row.archivado===true))return'archive_management';
      if(action==='update'&&prior&&prior.opsBoardHidden!==true&&row&&row.opsBoardHidden===true)return'hide_management_card';
      // Endoso closure requires the Ops state guard to verify the already
      // committed policy marker. Generic resolve_management bypasses it.
      if(action==='update'&&prior&&row&&row.workflowType==='endorsement_request'&&row.endorsementStage==='APLICADO')return'update_management';
      if(action==='update'&&prior&&row&&text(prior.estado)!=='Resuelta'&&text(row.estado)==='Resuelta')return'resolve_management';
      if(action==='update'&&prior&&row&&text(prior.estado)==='Resuelta'&&text(row.estado)!=='Resuelta')return'reopen_management';
      if(action==='update'&&prior&&row&&text(prior.asesorId)!==text(row.asesorId))return'assign_management';
      return'update_management';
    }
    return'';
  }
  function isB2PreviewHost(){
    try{
      var legacy=/^ays-orbit-360-lab--gi-i(?:3|61|65-b[1-4])-[a-z0-9-]+\.web\.app$/i.test(String(location&&location.hostname||''));
      var runtime=Orbit.productRuntimeBrowserProvidersP0;
      return legacy||!!(runtime&&typeof runtime.protectedHostMode==='function'&&runtime.protectedHostMode()==='preview');
    }catch(e){return false;}
  }
  function previewGeneralCommand(){
    return isB2PreviewHost()&&/^ays-orbit-360-lab--gi-i65-b4-(?:goals|e4|rc)-[a-z0-9-]+\.web\.app$/i.test(String(location&&location.hostname||''))&&(window.__ORBIT360_PRODUCT_PUBLIC_CONFIG__||{}).goalParticipationPreviewCandidate===true
      ?GOALS_PREVIEW_COMMAND:GENERAL_PREVIEW_COMMAND;
  }
  function workflowReason(operation,prior,row){
    if(operation==='transition_business')return'Transición de negocio '+text(prior&&prior.etapa)+' → '+text(row&&row.etapa);
    if(operation==='create_business')return'Creación de negocio desde Orbit.store';
    if(operation==='archive_business')return'Archivo de negocio desde Orbit.store';
    if(operation==='create_management')return'Creación de gestión desde Orbit.store';
    if(operation==='archive_management')return'Archivo de gestión desde Orbit.store';
    if(operation==='hide_management_card')return text(row&&row.opsBoardHiddenReason)||'Retiro visual auditado de endoso aplicado del tablero Ops';
    if(operation==='resolve_management')return'Resolución de gestión desde Orbit.store';
    if(operation==='reopen_management')return'Reapertura de gestión desde Orbit.store';
    if(operation==='assign_management')return'Asignación de gestión desde Orbit.store';
    if(operation==='portal_request')return'Solicitud de gestión desde Portal del Cliente';
    return operation.indexOf('business')>=0?'Actualización de negocio desde Orbit.store':'Actualización de gestión desde Orbit.store';
  }
  function callDurable(action,collection,id,payload,prior){
    var m=member(), p=provider, workflow=collection==='negocios'||collection==='gestiones';
    var closingManagement=collection==='gestiones'&&payload&&text(payload.estado)==='Resuelta'&&(!prior||text(prior.estado)!=='Resuelta');
    var closureExpectation=closingManagement&&(pendingExpected[collection]||{})[id];
    if(closureExpectation)closureExpectation.awaitingResolutionReadback=true;
    state.pending+=1;state.tenantId=text(m.tenantId);state.lastError='';
    return signedContext(p,m).then(function(ctx){
      if(p.browserFirestoreWriteAuthorized!==false||p.serverWriteTransport!=='firebase-functions'||p.noFallback!==true||typeof p.callFunction!=='function')throw new Error('PRODUCT_WRITE_SERVER_TRANSPORT_REQUIRED');
      if(workflow){
        var operation=workflowOperation(action,collection,prior,payload||prior||{});
        if(!operation)throw new Error('PRODUCT_WRITE_WORKFLOW_OPERATION_UNRESOLVED');
        var previewWorkflow=isB2PreviewHost();
        return p.callFunction(previewWorkflow?WORKFLOW_PREVIEW_COMMAND:WORKFLOW_COMMAND,{tenantId:m.tenantId,activeRole:m.activeRole,operation:operation,entityId:id,payload:clone(payload)||{},reason:workflowReason(operation,prior,payload)},previewWorkflow?'us-east1':'us-central1');
      }
      var previewGeneral=isB2PreviewHost();
      var mutation={action:action,collection:collection,id:id,payload:action==='remove'?null:clone(payload)};
      if(collection==='aseguradoras'&&action!=='remove'){
        mutation.auditReason=insurerAuditReason(payload,prior);
        mutation.payload=insurerWritePayload(action,payload,prior);
      }
      return p.callFunction(previewGeneral?previewGeneralCommand():GENERAL_COMMAND,{tenantId:m.tenantId,activeRole:m.activeRole,mutations:[mutation]},previewGeneral?'us-east1':'us-central1');
    }).then(function(result){
      if(!workflow||action==='insert')requireServerReadback(result,[{collection:collection,id:id,action:action}]);
      var resolutionProjection=null;
      if(closingManagement){
        requireServerReadback(result,[{collection:collection,id:id,action:action}]);
        var resolution=result&&result.resolutionReadback;
        if(!resolution||resolution.verified!==true||resolution.activityExists!==true||
           text(resolution.managementId)!==id||text(resolution.estado)!=='Resuelta'||
           text(resolution.clienteId)!==text(payload.clienteId)||!text(resolution.resultado)||
           !text(resolution.actorUid)||!text(resolution.requestId)||!text(resolution.activityId)||text(resolution.proximaAccion)!=='Cerrada'||
           payload.resolutionRequest&&text(resolution.kind)!==text(payload.resolutionRequest.kind)||
           payload.resolutionRequest&&text(payload.resolutionRequest.policyId)&&text(resolution.policyId)!==text(payload.resolutionRequest.policyId)||
           payload.resolutionRequest&&text(payload.resolutionRequest.operationManagementId)&&text(resolution.operationManagementId)!==text(payload.resolutionRequest.operationManagementId))
          throw new Error('OPS_RESOLUTION_DURABLE_READBACK_REQUIRED');
        if(pending[collection]&&pending[collection][id]){
          var proof={};
          ['version','kind','policyId','sourcePolicyId','operationManagementId','documentRef','claimId','claimState','policyMutationClaimed',
           'verified','requestId','actorUid','actorName','actorRole','verifiedAt','activityId'].forEach(function(key){proof[key]=clone(resolution[key]);});
          resolutionProjection={resolution:clone(proof),estado:'Resuelta',resultado:text(resolution.resultado),
            proximaAccion:text(resolution.proximaAccion),bitacora:clone(resolution.bitacora)||[]};
          ['policyCreatedId','policyUpdatedId','nuevaPolizaId','directRenewalPolicyId','emissionStage','endorsementStage'].forEach(function(key){
            if(text(resolution[key]))resolutionProjection[key]=text(resolution[key]);
          });
        }
      }
      if(workflow&&collection==='gestiones'&&payload&&payload.workflowType==='endorsement_request'){
        var ep=result&&result.endorsementReadback;
        if(!ep||ep.workflowType!=='endorsement_request'||text(ep.policyId)!==text(payload.polizaId)||
           text(ep.endorsementKey)!==text(payload.endorsementKey)||
           text(ep.endorsementStage)!==(resolution&&resolution.kind==='endorsement'?'APLICADO':text(payload.endorsementStage))||
           text(ep.documentRef)!==text(payload.documentRef)||
           text(ep.referenciaAseguradora)!==text(payload.referenciaAseguradora))
          throw new Error('ENDOSO_CANONICAL_SERVER_READBACK_REQUIRED');
      }
      if(collection==='aseguradoras'&&action!=='remove')acceptInsurerActivity(result,{collection:collection,id:id,action:action});
      if(workflow&&payload&&payload.deleted===true){
        var dr=result&&result.deleteAuditReadback||null;
        if(!dr||dr.deleted!==true||dr.eliminado!==true||dr.archivado!==true||text(dr.deleteReason)!==text(payload.deleteReason||payload.motivoEliminacion)||!text(dr.deletedAt))throw new Error('PRODUCT_WORKFLOW_DELETE_DURABLE_READBACK_REQUIRED');
      }
      if(workflow&&collection==='gestiones'&&prior&&prior.opsBoardHidden!==true&&payload&&payload.opsBoardHidden===true){
        var bh=result&&result.opsBoardHideReadback||null;
        if(!bh||bh.opsBoardHidden!==true||!bh.opsBoardHiddenAtPresent||
           text(bh.opsBoardHiddenReason)!==text(payload.opsBoardHiddenReason)||
           bh.deletedPreserved!==true||bh.archivedPreserved!==true||
           text(bh.policyId)!==text(payload.polizaId))
          throw new Error('OPS_BOARD_HIDE_SERVER_READBACK_REQUIRED');
      }
      if(workflow&&collection==='gestiones'&&(action==='insert'||action==='update')&&payload&&Array.isArray(payload.adjuntos)){
        var docKey=function(x){if(!x||typeof x!=='object')return text(x);return text(x.documentRef||x.fileId||x.archivoRef||x.driveUrl||x.externalUrl||x.url);};
        var wanted=payload.adjuntos.map(docKey).filter(Boolean).sort();
        var got=result&&result.managementDocumentReadback&&Array.isArray(result.managementDocumentReadback.documentRefs)?result.managementDocumentReadback.documentRefs.map(text).filter(Boolean).sort():null;
        if(!got||JSON.stringify(wanted)!==JSON.stringify(got))throw new Error('PRODUCT_WORKFLOW_DOCUMENT_DURABLE_READBACK_REQUIRED');
        if(Object.prototype.hasOwnProperty.call(payload,'documentoCargaPendiente')&&!!payload.documentoCargaPendiente!==!!result.managementDocumentReadback.documentoCargaPendiente)throw new Error('PRODUCT_WORKFLOW_DOCUMENT_PENDING_READBACK_MISMATCH');
        if(Array.isArray(payload.documentoCargaFallida)&&payload.documentoCargaFallida.length!==Number(result.managementDocumentReadback.documentoCargaFallidaCount||0))throw new Error('PRODUCT_WORKFLOW_DOCUMENT_FAILURE_READBACK_MISMATCH');
      }
      if(workflow&&(collection==='negocios'||collection==='gestiones')&&action==='update'&&payload&&prior&&Array.isArray(payload.comentarios)){
        var priorComments=[].concat(prior.comentarios||[]),nextComments=[].concat(payload.comentarios||[]);
        if(nextComments.length>priorComments.length){
          var wantedComment=nextComments[nextComments.length-1]||{},confirmedComment=result&&result.collaborationReadback||null;
          if(!confirmedComment||
             text(confirmedComment.eventId)!==text(wantedComment.eventId)||
             text(confirmedComment.texto)!==text(wantedComment.texto)||
             text(confirmedComment.tipo)!==text(wantedComment.tipo)||
             text(confirmedComment.direction)!==text(wantedComment.direction)||
             !text(confirmedComment.actorUid)||!text(confirmedComment.actorName)||
             text(confirmedComment.actorName).indexOf('@')>=0)
            throw new Error('PRODUCT_WORKFLOW_COLLABORATION_DURABLE_READBACK_REQUIRED');
          if(pending[collection]&&pending[collection][id]){
            var pendingComments=[].concat(pending[collection][id].comentarios||[]);
            if(pendingComments.length)pendingComments[pendingComments.length-1]=clone(confirmedComment);
            pending[collection][id].comentarios=pendingComments;
          }
        }
      }
      // Accept server-owned closure fields only after every durable readback
      // validator above has passed. A matching snapshot before this ack must
      // not discard the pending command; a later one must match the proof too.
      if(resolutionProjection&&pending[collection]&&pending[collection][id]){
        Object.assign(pending[collection][id],clone(resolutionProjection));
        var confirmedExpectation=(pendingExpected[collection]||{})[id];
        if(confirmedExpectation&&confirmedExpectation.kind==='update'){
          confirmedExpectation.patch=Object.assign({},confirmedExpectation.patch||{},clone(resolutionProjection));
          confirmedExpectation.awaitingResolutionReadback=false;
          confirmedExpectation.resolutionReadbackVerified=true;
        }
        reconcile(collection);
      }
      state.pending=Math.max(0,state.pending-1);state.committed+=1;state.lastCommittedAt=new Date().toISOString();state.lastError='';
      if(collection==='negocios'&&result&&result.projection&&text(result.projection.clientId)&&pending[collection]&&pending[collection][id]&&pending[collection][id].clienteIdCreado===SERVER_EMISSION_GUARD){pending[collection][id].clienteIdCreado=text(result.projection.clientId);pending[collection][id].clienteId=pending[collection][id].clienteId||text(result.projection.clientId);}
      try{window.dispatchEvent(new CustomEvent('orbit:operational-write:committed',{detail:{collection:collection,id:id,action:action,version:VERSION,serverOwned:true,canonicalReadback:!workflow}}));}catch(e){}
      return result||true;
    }).catch(function(e){
      state.pending=Math.max(0,state.pending-1);state.failed+=1;state.lastError=text(e&&e.message||e)||'PRODUCT_WRITE_FAILED';
      clearPending(collection,id);delete (deleted[collection]||{})[id];emit(collection);
      try{window.dispatchEvent(new CustomEvent('orbit:operational-write:failed',{detail:{collection:collection,id:id,action:action,error:state.lastError,version:VERSION}}));}catch(_e){}
      throw e;
    });
  }
  function requireServerReadback(result,targets){
    targets=[].concat(targets||[]);
    if(!result||result.canonicalReadback!==true||Number(result.canonicalReadbackCount)!==targets.length||!Array.isArray(result.readback))throw new Error('PRODUCT_SERVER_CANONICAL_READBACK_REQUIRED');
    targets.forEach(function(target){
      var match=result.readback.find(function(row){return text(row&&row.collection)===text(target.collection)&&text(row&&row.id)===text(target.id)&&text(row&&row.action)===text(target.action);});
      if(!match)throw new Error('PRODUCT_SERVER_CANONICAL_READBACK_TARGET_MISSING:'+text(target.collection)+'/'+text(target.id));
      if(target.action==='remove'&&match.exists!==false)throw new Error('PRODUCT_SERVER_CANONICAL_DELETE_NOT_CONFIRMED:'+text(target.collection)+'/'+text(target.id));
      if(target.action!=='remove'&&match.exists!==true)throw new Error('PRODUCT_SERVER_CANONICAL_WRITE_NOT_CONFIRMED:'+text(target.collection)+'/'+text(target.id));
    });
    return result.readback;
  }
  function insurerAuditReason(payload,prior){
    var incoming=payload&&Array.isArray(payload.actividad)&&payload.actividad[0];
    var previous=prior&&Array.isArray(prior.actividad)&&prior.actividad[0];
    return incoming&&!sameValue(incoming,previous)&&typeof incoming.motivo==='string'?incoming.motivo:'';
  }
  function insurerWritePayload(action,payload,prior){
    var clean={};
    Object.keys(payload||{}).forEach(function(key){
      if(key==='actividad'||key==='actividadTotal'||key==='canonicalDocumentId'||key==='legacyDataId')return;
      if(action==='update'&&key!=='__syntheticQa'&&sameValue(payload[key],prior&&prior[key]))return;
      clean[key]=clone(payload[key]);
    });
    return clean;
  }
  function acceptInsurerActivity(result,target){
    var readback=result&&Array.isArray(result.readback)&&result.readback.find(function(row){return row&&row.collection==='aseguradoras'&&row.id===target.id&&row.action===target.action;});
    var proof=readback&&readback.insurerActivity;
    if(!proof||proof.version!==1||proof.serverOwned!==true||!Array.isArray(proof.rows)||proof.rows.length>60||!Number.isInteger(proof.total)||proof.total<proof.rows.length||
       (proof.eventId!==null&&(!text(proof.eventId)||!proof.rows.some(function(row){return row&&row.eventId===proof.eventId&&row.serverOwned===true;}))))
      error('PRODUCT_INSURER_ACTIVITY_READBACK_REQUIRED');
    var row=(pending.aseguradoras||{})[target.id];
    if(row){
      row.actividad=clone(proof.rows);row.actividadTotal=proof.total;
      var expectation=(pendingExpected.aseguradoras||{})[target.id];
      if(expectation&&proof.eventId)expectation.insurerActivityEventId=proof.eventId;
    }
    emit('aseguradoras');
  }
  function batchDurable(mutations,options){
    options=options||{};
    if(!Array.isArray(mutations)||!mutations.length||mutations.length>80)return Promise.reject(new Error('PRODUCT_BATCH_INVALID'));
    if(options.policyRenewabilityOnly===true){
      var policyMutations=mutations.filter(function(m){return m&&m.collection==='polizas';});
      var activityMutations=mutations.filter(function(m){return m&&m.collection==='actividades';});
      var policyPatch=policyMutations[0]&&policyMutations[0].payload;
      if(mutations.length!==2||policyMutations.length!==1||activityMutations.length!==1||
         policyMutations[0].action!=='update'||activityMutations[0].action!=='insert'||
         !policyPatch||Object.keys(policyPatch).length!==1||
         !Object.prototype.hasOwnProperty.call(policyPatch,'renovable')||
         ![true,false,null].includes(policyPatch.renovable)){
        return Promise.reject(new Error('PRODUCT_RENEWABILITY_PATCH_CONTRACT_INVALID'));
      }
    }
    if(options.policyCancellationOnly===true){
      if(['Dirección','SuperAdmin','AdminTenant','Admin','Operativo'].indexOf(member().activeRole)<0)
        return Promise.reject(new Error('PRODUCT_POLICY_CANCELLATION_ROLE_DENIED'));
      var cancellationPolicies=mutations.filter(function(m){return m&&m.collection==='polizas';});
      var cancellationActivities=mutations.filter(function(m){return m&&m.collection==='actividades';});
      var cancellationPatch=cancellationPolicies[0]&&cancellationPolicies[0].payload;
      var cancellationKeys=['estado','fechaCancelacion','motivoCancelacion','cancelacionDocumentoRef','referenciaCancelacion'];
      if(mutations.length!==2||cancellationPolicies.length!==1||cancellationActivities.length!==1||
         cancellationPolicies[0].action!=='update'||cancellationActivities[0].action!=='insert'||
         !cancellationPatch||cancellationPatch.estado!=='Cancelada'||
         Object.keys(cancellationPatch).length!==cancellationKeys.length||
         cancellationKeys.some(function(k){return typeof cancellationPatch[k]!=='string'||!text(cancellationPatch[k]);})||
         Object.keys(cancellationPatch).some(function(k){return cancellationKeys.indexOf(k)<0;})||
         text(cancellationActivities[0].payload&&cancellationActivities[0].payload.polizaId)!==text(cancellationPolicies[0].id)){
        return Promise.reject(new Error('PRODUCT_POLICY_CANCELLATION_PATCH_CONTRACT_INVALID'));
      }
    }
    if(options.policyMetadataOnly===true){
      var metadataPolicies=mutations.filter(function(m){return m&&m.collection==='polizas';});
      var metadataActivities=mutations.filter(function(m){return m&&m.collection==='actividades';});
      var metadataPatch=metadataPolicies[0]&&metadataPolicies[0].payload;
      if(mutations.length!==2||metadataPolicies.length!==1||metadataActivities.length!==1||
         metadataPolicies[0].action!=='update'||metadataActivities[0].action!=='insert'||
         !metadataPatch||!text(metadataPatch.asesorId)||
         Object.keys(metadataPatch).some(function(k){return k!=='asesorId'&&k!=='renovable';})||
         (Object.prototype.hasOwnProperty.call(metadataPatch,'renovable')&&![true,false,null].includes(metadataPatch.renovable))){
        return Promise.reject(new Error('PRODUCT_POLICY_METADATA_PATCH_CONTRACT_INVALID'));
      }
    }
    var m=member(),seen={},prepared=[],backups=[],serverCommitted=false,previewBatch=isB2PreviewHost(),metaPreviewQa=null;
    var syntheticId=function(v){return /(?:^|_)(?:b3004qa|b4003qa)_[A-Za-z0-9._:-]+$/i.test(text(v));};
    var rootSynthetic=previewBatch?mutations.find(function(x){
      if(text(x&&x.collection)!=='polizas'||!syntheticId(x&&(x.id||(x.payload&&x.payload.id))))return false;
      if(x.payload&&x.payload.__syntheticQa===true)return true;
      // A narrow metadata patch intentionally omits the full policy, including
      // its QA flag. Reuse only an already marked, uniquely prefixed fixture.
      var prior=(options.policyMetadataOnly===true||options.policyCancellationOnly===true)&&x.action==='update'?get('polizas',x.id):null;
      return !!(prior&&prior.__syntheticQa===true);
    }):null;
    var linkedSynthetic=function(payload){return !!payload&&['id','polizaId','clienteId','reciboId'].some(function(k){return syntheticId(payload[k]);});};
    try{
      if(options.metaPreviewQa){
        metaPreviewQa=metaPreviewContext(options.metaPreviewQa,['write','restore']);
      }
      mutations.forEach(function(input){
        var action=text(input&&input.action),collection=text(input&&input.collection),id=text(input&&input.id),payload=clone(input&&input.payload)||null;
        // Protected directory projections omit QA-only metadata. Reassert this
        // Preview-only marker for synthetic insurer updates; never for real IDs.
        if(previewBatch&&collection==='aseguradoras'&&action==='update'&&syntheticId(id)&&payload){
          payload.__syntheticQa=true;
        }
        if(rootSynthetic&&action!=='remove'&&payload&&(syntheticId(id)||linkedSynthetic(payload))){
          payload.__syntheticQa=true;
          if(action==='insert'&&!syntheticId(id)&&['actividades','vehiculos'].includes(collection)&&linkedSynthetic(payload)){
            id='b4003qa_'+collection+'_'+text(id).replace(/[^A-Za-z0-9._:-]+/g,'_').slice(-140);
            payload.id=id;
          }
        }
        if(!['insert','update','remove'].includes(action)||!collection||!id)error('PRODUCT_BATCH_MUTATION_INVALID');
        var key=collection+'|'+id;if(seen[key])error('PRODUCT_BATCH_DUPLICATE_TARGET');seen[key]=true;
        var prior=get(collection,id),row=null,auditReason;
        if(collection==='aseguradoras'&&action!=='remove'){
          auditReason=input.auditReason===undefined?insurerAuditReason(payload,prior):input.auditReason;
          if(typeof auditReason!=='string')error('PRODUCT_INSURER_AUDIT_REASON_INVALID');
          payload=insurerWritePayload(action,payload,prior);
        }
        if(action==='insert'){if(prior)error('PRODUCT_BATCH_INSERT_ALREADY_EXISTS');row=payload||{};row.id=id;row.tenantId=text(m.tenantId);row.createdAt=row.createdAt||new Date().toISOString();row.updatedAt=new Date().toISOString();row.ownerUid=row.ownerUid||text(m.uid);row.ownerEmail=row.ownerEmail||text(m.email);scopedMutationRow(collection,row,m);authorize(collection,'insert',row);}
        else if(action==='update'){if(!prior)error('PRODUCT_BATCH_UPDATE_NOT_FOUND');row=Object.assign({},prior,payload||{},{id:id,tenantId:text(m.tenantId),updatedAt:new Date().toISOString(),updatedByUid:text(m.uid),updatedByEmail:text(m.email)});scopedMutationRow(collection,row,m);authorize(collection,'update',row,payload);}
        else{if(!prior)error('PRODUCT_BATCH_REMOVE_NOT_FOUND');authorize(collection,'remove',prior);}
        var pb=pendingBucket(collection),eb=expectationBucket(collection),db=deletedBucket(collection);
        backups.push({collection:collection,id:id,pendingHad:Object.prototype.hasOwnProperty.call(pb,id),pendingValue:clone(pb[id]),expectationHad:Object.prototype.hasOwnProperty.call(eb,id),expectationValue:clone(eb[id]),deletedHad:Object.prototype.hasOwnProperty.call(db,id),deletedValue:db[id]});
        prepared.push({action:action,collection:collection,id:id,row:row,prior:prior,payload:payload,auditReason:auditReason,expected:action==='insert'?{kind:'insert'}:action==='update'?{kind:'update',patch:expectedPatch(payload||{},collection)}:null});
      });
      prepared.forEach(function(x){if(x.action==='remove'){deletedBucket(x.collection)[x.id]=true;clearPending(x.collection,x.id);}else{setPending(x.collection,x.id,x.row,x.expected);}});
      [...new Set(prepared.map(function(x){return x.collection;}))].forEach(emit);
    }catch(e){return Promise.reject(e);}
    state.pending+=prepared.length;state.tenantId=text(m.tenantId);state.lastError='';
    return signedContext(provider,m).then(function(ctx){
      if(provider.browserFirestoreWriteAuthorized!==false||provider.serverWriteTransport!=='firebase-functions'||provider.noFallback!==true||typeof provider.callFunction!=='function')throw new Error('PRODUCT_WRITE_SERVER_TRANSPORT_REQUIRED');
      var requestId=text(options.requestId)||('batch_'+Date.now()+'_'+Math.random().toString(36).slice(2,8));
      var previewGeneral=isB2PreviewHost();
      var input={tenantId:m.tenantId,activeRole:m.activeRole,requestId:requestId,mutations:prepared.map(function(x){
        // For existing insurer obligations, transmit only the changed fields. The server merges the patch in a Firestore transaction with the latest row; a cached complete row could erase concurrent LIVE changes.
        var preserveConcurrentFields=x.action==='update'&&(x.collection==='recibosEsperados'||x.collection==='carteraPrimas')||
          (x.action==='update'&&x.collection==='polizas'&&options.policyRenewabilityOnly===true)||
          (x.action==='update'&&x.collection==='polizas'&&options.policyMetadataOnly===true)||
          (x.action==='update'&&x.collection==='polizas'&&options.policyCancellationOnly===true);
        var mutation={action:x.action,collection:x.collection,id:x.id,payload:x.action==='remove'?null:clone(preserveConcurrentFields?x.payload:x.row)};
        if(x.collection==='polizas'&&x.action==='update'&&options.policyRenewabilityOnly===true){
          mutation.expectedBefore={renovable:x.prior&&Object.prototype.hasOwnProperty.call(x.prior,'renovable')?clone(x.prior.renovable):null};
        }
        if(x.collection==='polizas'&&x.action==='update'&&options.policyMetadataOnly===true){
          mutation.expectedBefore={asesorId:text(x.prior&&x.prior.asesorId)};
          if(Object.prototype.hasOwnProperty.call(x.payload,'renovable'))
            mutation.expectedBefore.renovable=x.prior&&Object.prototype.hasOwnProperty.call(x.prior,'renovable')?clone(x.prior.renovable):null;
        }
        if(x.collection==='aseguradoras'&&x.action!=='remove'){
          mutation.payload=x.action==='update'?clone(x.payload):insurerWritePayload(x.action,x.row,x.prior);
          mutation.auditReason=x.auditReason;
        }
        return mutation;
      })};
      if(metaPreviewQa)input.metaPreviewQa=metaPreviewQa;
      return provider.callFunction(previewGeneral?previewGeneralCommand():GENERAL_COMMAND,input,previewGeneral?'us-east1':'us-central1');
    }).then(function(result){
      serverCommitted=true;
      var targets=prepared.map(function(x){return{collection:x.collection,id:x.id,action:x.action};});
      var readback=requireServerReadback(result,targets);
      prepared.filter(function(x){return x.collection==='aseguradoras'&&x.action!=='remove';}).forEach(function(x){acceptInsurerActivity(result,x);});
      if(metaPreviewQa){
        acceptMetaPreviewResponse(result,metaPreviewQa,m,false);
        prepared.filter(function(x){return x.collection==='metas';}).forEach(function(x){clearPending(x.collection,x.id);});
      }
      state.pending=Math.max(0,state.pending-prepared.length);state.committed+=prepared.length;state.lastCommittedAt=new Date().toISOString();state.lastError='';
      prepared.forEach(function(x){try{window.dispatchEvent(new CustomEvent('orbit:operational-write:committed',{detail:{collection:x.collection,id:x.id,action:x.action,version:VERSION,serverOwned:true,batch:true,canonicalReadback:true}}));}catch(e){}});
      return {ok:true,serverOwned:true,canonicalReadback:true,mutationCount:prepared.length,result:result||{},readback:readback};
    }).catch(function(e){
      state.pending=Math.max(0,state.pending-prepared.length);state.failed+=1;state.lastError=text(e&&e.message||e)||'PRODUCT_BATCH_FAILED';
      if(!serverCommitted){backups.forEach(function(b){var pb=pendingBucket(b.collection),eb=expectationBucket(b.collection),db=deletedBucket(b.collection);if(b.pendingHad)pb[b.id]=clone(b.pendingValue);else delete pb[b.id];if(b.expectationHad)eb[b.id]=clone(b.expectationValue);else delete eb[b.id];if(b.deletedHad)db[b.id]=b.deletedValue;else delete db[b.id];});[...new Set(prepared.map(function(x){return x.collection;}))].forEach(emit);}
      prepared.forEach(function(x){try{window.dispatchEvent(new CustomEvent('orbit:operational-write:failed',{detail:{collection:x.collection,id:x.id,action:x.action,error:state.lastError,version:VERSION,batch:true,serverCommitted:serverCommitted}}));}catch(_e){}});
      throw e;
    });
  }
  function insert(collection,payload){
    var row=clone(payload)||{}, m=member();
    if(!row.id)row.id=collection+'_'+Date.now()+'_'+Math.random().toString(36).slice(2,8);
    row.tenantId=text(m.tenantId);row.createdAt=row.createdAt||new Date().toISOString();row.updatedAt=new Date().toISOString();row.ownerUid=row.ownerUid||text(m.uid);row.ownerEmail=row.ownerEmail||text(m.email);
    scopedMutationRow(collection,row,m);authorize(collection,'insert',row);
    setPending(collection,row.id,row,{kind:'insert'});emit(collection);
    callDurable('insert',collection,row.id,row,null).catch(function(){});
    return clone(row);
  }
  function update(collection,id,patch){
    id=text(id);if(!id)error('PRODUCT_WRITE_ID_REQUIRED');
    var prior=get(collection,id);if(!prior)error('PRODUCT_WRITE_RECORD_NOT_FOUND');
    var m=member(), row=Object.assign({},prior,clone(patch)||{},{id:id,tenantId:text(m.tenantId),updatedAt:new Date().toISOString(),updatedByUid:text(m.uid),updatedByEmail:text(m.email)});
    scopedMutationRow(collection,row,m);authorize(collection,'update',row,collection==='aseguradoras'?insurerWritePayload('update',row,prior):undefined);
    var optimistic=clone(row);
    if(collection==='negocios'&&text(prior.etapa)!=='emitido'&&text(row.etapa)==='emitido'&&!text(row.clienteIdCreado))optimistic.clienteIdCreado=text(row.clienteId)||SERVER_EMISSION_GUARD;
    setPending(collection,id,optimistic,{kind:'update',patch:expectedPatch(patch||{},collection)},prior);emit(collection);
    callDurable('update',collection,id,row,prior).catch(function(){});
    return clone(row);
  }
  function remove(collection,id){
    id=text(id);if(!id)error('PRODUCT_WRITE_ID_REQUIRED');
    var prior=get(collection,id);if(!prior)error('PRODUCT_WRITE_RECORD_NOT_FOUND');
    if(collection==='finmovs')error('PRODUCT_FINMOV_PHYSICAL_DELETE_FORBIDDEN');
    authorize(collection,'remove',prior);
    if(collection==='negocios'||collection==='gestiones'){
      var row=Object.assign({},prior,{archivado:true,updatedAt:new Date().toISOString()});
      setPending(collection,id,row,{kind:'soft-remove'});emit(collection);
      callDurable('remove',collection,id,row,prior).catch(function(){});
      return true;
    }
    deletedBucket(collection)[id]=true;clearPending(collection,id);emit(collection);
    callDurable('remove',collection,id,null,prior).catch(function(){});
    return true;
  }
  function insertDurable(collection,payload){
    var row=clone(payload)||{},m=member();
    if(!row.id)row.id=collection+'_'+Date.now()+'_'+Math.random().toString(36).slice(2,8);
    row.tenantId=text(m.tenantId);row.createdAt=row.createdAt||new Date().toISOString();row.updatedAt=new Date().toISOString();row.ownerUid=row.ownerUid||text(m.uid);row.ownerEmail=row.ownerEmail||text(m.email);
    scopedMutationRow(collection,row,m);authorize(collection,'insert',row);setPending(collection,row.id,row,{kind:'insert'});emit(collection);
    return callDurable('insert',collection,row.id,row,null).then(function(){return clone(row);});
  }
  function updateDurable(collection,id,patch){
    id=text(id);if(!id)error('PRODUCT_WRITE_ID_REQUIRED');
    var prior=get(collection,id);if(!prior)error('PRODUCT_WRITE_RECORD_NOT_FOUND');
    var m=member(),row=Object.assign({},prior,clone(patch)||{},{id:id,tenantId:text(m.tenantId),updatedAt:new Date().toISOString(),updatedByUid:text(m.uid),updatedByEmail:text(m.email)});
    scopedMutationRow(collection,row,m);authorize(collection,'update',row,collection==='aseguradoras'?insurerWritePayload('update',row,prior):undefined);setPending(collection,id,row,{kind:'update',patch:expectedPatch(patch||{},collection)},prior);emit(collection);
    return callDurable('update',collection,id,row,prior).then(function(){return clone(row);});
  }
  // Explicit administrative classification is the only real-data write available
  // from an isolated B4 Preview. All ordinary Preview mutations remain synthetic.
  // The server is the final role/scope/participation authority and audits changes.
  function classifyAdvisorDurable(id,classification,explicitRealDataConsent){
    var m,prior,patch,role;
    try{
      if(explicitRealDataConsent!==true)error('PRODUCT_TEAM_REAL_DATA_CONFIRMATION_REQUIRED');
      m=member();id=text(id);role=text(m.activeRole).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
      if(!['direccion','superadmin','super_admin'].includes(role))error('PRODUCT_TEAM_CLASSIFICATION_ROLE_DENIED');
      if(!id||!classification||typeof classification!=='object'||Object.keys(classification).some(function(k){return !['tipoVinculacion','participaMetas'].includes(k);}))error('PRODUCT_TEAM_CLASSIFICATION_FIELDS_INVALID');
      if(!['interno','freelance','sin_clasificar'].includes(classification.tipoVinculacion)||typeof classification.participaMetas!=='boolean'||(classification.tipoVinculacion!=='freelance'&&classification.participaMetas))error('PRODUCT_TEAM_CLASSIFICATION_INVALID');
      prior=get('asesores',id);
      if(!prior||prior.projectionOnly===true||text(prior.canonicalDocumentId||prior.id)!==id)error('PRODUCT_TEAM_CANONICAL_ADVISOR_REQUIRED');
      patch={tipoVinculacion:classification.tipoVinculacion,participaMetas:classification.participaMetas};
      authorize('asesores','update',Object.assign({},prior,patch));
    }catch(e){return Promise.reject(e);}
    state.pending+=1;state.tenantId=text(m.tenantId);state.lastError='';
    return signedContext(provider,m).then(function(ctx){
      if(provider.browserFirestoreWriteAuthorized!==false||provider.serverWriteTransport!=='firebase-functions'||provider.noFallback!==true||typeof provider.callFunction!=='function')error('PRODUCT_WRITE_SERVER_TRANSPORT_REQUIRED');
      // This deliberate owner-authorized path uses the real, signed operational
      // command even on Preview. No other collection or payload is eligible.
      return provider.callFunction(GENERAL_COMMAND,{tenantId:m.tenantId,activeRole:m.activeRole,
        mutations:[{action:'update',collection:'asesores',id:id,payload:clone(patch)}]},'us-central1');
    }).then(function(result){
      requireServerReadback(result,[{action:'update',collection:'asesores',id:id}]);
      // Publish only the acknowledged classification through the shared store.
      // Keep it until canonical hydration contains the same two fields.
      setPending('asesores',id,Object.assign({},get('asesores',id)||prior,patch),{kind:'update',patch:expectedPatch(patch,'asesores')});
      emit('asesores');
      state.pending=Math.max(0,state.pending-1);state.committed+=1;state.lastCommittedAt=new Date().toISOString();state.lastError='';
      try{window.dispatchEvent(new CustomEvent('orbit:operational-write:committed',{detail:{collection:'asesores',id:id,action:'update',classificationOnly:true,serverOwned:true,canonicalReadback:true}}));}catch(e){}
      return {ok:true,classificationOnly:true,canonicalReadback:true,id:id};
    }).catch(function(e){
      state.pending=Math.max(0,state.pending-1);state.failed+=1;state.lastError=text(e&&e.message||e)||'PRODUCT_TEAM_CLASSIFICATION_FAILED';
      throw e;
    });
  }
  function removeDurable(collection,id){
    id=text(id);if(!id)error('PRODUCT_WRITE_ID_REQUIRED');
    var prior=get(collection,id);if(!prior)error('PRODUCT_WRITE_RECORD_NOT_FOUND');
    if(collection==='finmovs')error('PRODUCT_FINMOV_PHYSICAL_DELETE_FORBIDDEN');
    authorize(collection,'remove',prior);deletedBucket(collection)[id]=true;clearPending(collection,id);emit(collection);
    return callDurable('remove',collection,id,null,prior).then(function(){return true;});
  }
  function correctAdvisorAssignment(spec,options){
    options=options||{};
    var m=member(),input=clone(spec)||{},schema='gravicentra-advisor-assignment-correction-v1';
    var allowed=['version','operation','clientId','policyIds','updateClient','targetAdvisorId','reason','sourceAuthority','expectedBefore','expectedPreviewDigest'];
    var role=text(m.activeRole).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
    var preserved=['recibosEsperados','carteraPrimas','cobros','comisiones','finmovs','vehiculos'];
    var validId=function(value){return typeof value==='string'&&/^[A-Za-z0-9][A-Za-z0-9._:-]{1,255}$/.test(value);};
    var validDigest=function(value){return typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);};
    function stable(value){return Array.isArray(value)?value.map(stable):value&&typeof value==='object'?Object.fromEntries(Object.keys(value).sort().map(function(key){return[key,stable(value[key])];})):value;}
    function same(left,right){return JSON.stringify(stable(left))===JSON.stringify(stable(right));}
    function rowDigest(row){
      if(!window.crypto||!window.crypto.subtle||typeof TextEncoder!=='function')return Promise.reject(new Error('CORRECTION_DIGEST_BROWSER_UNAVAILABLE'));
      return window.crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(stable(row)))).then(function(bytes){
        return Array.from(new Uint8Array(bytes),function(value){return value.toString(16).padStart(2,'0');}).join('');
      });
    }
    if(role!=='direccion')return Promise.reject(new Error('CORRECTION_DIRECTION_REQUIRED'));
    if(Object.keys(input).some(function(key){return allowed.indexOf(key)<0;})||input.version!==1||
       ['preview','commit'].indexOf(input.operation)<0||typeof input.updateClient!=='boolean'||
       !validId(input.clientId)||!validId(input.targetAdvisorId)||!Array.isArray(input.policyIds)||
       !input.policyIds.length||input.policyIds.length+(input.updateClient?1:0)>20||
       input.policyIds.some(function(id){return!validId(id);})||new Set(input.policyIds).size!==input.policyIds.length)
      return Promise.reject(new Error('CORRECTION_CONTRACT_INVALID'));
    if(!Orbit.access||Orbit.access.can('polizas','edit')!==true||input.updateClient&&Orbit.access.can('cliente360','edit')!==true)
      return Promise.reject(new Error('CORRECTION_ACCESS_DENIED'));
    input.policyIds=input.policyIds.slice().sort();
    input.reason=text(input.reason);
    var source=input.sourceAuthority;
    if(!source||typeof source!=='object'||Array.isArray(source)||Object.keys(source).some(function(key){return['decisionRef','sourceReference','sourceSha256','lineRef','period'].indexOf(key)<0;}))
      return Promise.reject(new Error('CORRECTION_SOURCE_REQUIRED'));
    input.sourceAuthority={decisionRef:text(source.decisionRef),sourceReference:text(source.sourceReference),
      sourceSha256:text(source.sourceSha256).toLowerCase(),lineRef:text(source.lineRef),period:text(source.period)};
    var intent={clientId:input.clientId,policyIds:input.policyIds,updateClient:input.updateClient,
      targetAdvisorId:input.targetAdvisorId,reason:input.reason,sourceAuthority:input.sourceAuthority};
    var cachePrefix=m.tenantId+'|'+m.uid+'|',cached=input.operation==='commit'?advisorCorrectionPreviews[cachePrefix+input.expectedPreviewDigest]:null;
    if(input.operation==='commit'&&(!cached||!same(cached.intent,intent)||!same(cached.expectedBefore,input.expectedBefore)))
      return Promise.reject(new Error('CORRECTION_PREVIEW_REQUIRED'));
    return signedContext(provider,m).then(function(){
      var preview=isB2PreviewHost(),payload={tenantId:m.tenantId,activeRole:m.activeRole,advisorAssignmentCorrection:input};
      if(text(options.requestId))payload.requestId=text(options.requestId);
      return provider.callFunction(preview?previewGeneralCommand():GENERAL_COMMAND,payload,preview?'us-east1':'us-central1');
    }).then(async function(result){
      var current=member();
      if(current.uid!==m.uid||current.tenantId!==m.tenantId||current.activeRole!==m.activeRole)
        throw new Error('CORRECTION_ACTOR_CHANGED');
      if(!result||result.ok!==true||result.serverOwned!==true||result.schemaVersion!==schema||result.tenantId!==m.tenantId||
         result.actorUid!==m.uid||result.financialWrites!==0||result.historicalAssignmentsPreserved!==true||
         !validDigest(result.previewDigest)||!validDigest(result.payloadDigest)||!same(result.intent,intent)||
         !Array.isArray(result.expectedBefore)||!Array.isArray(result.changes)||!result.changes.length||
         !result.preservationFingerprints)
        throw new Error('CORRECTION_SERVER_PROOF_REQUIRED');
      var wanted=['clientes|'+input.clientId].concat(input.policyIds.map(function(id){return'polizas|'+id;})).sort();
      var beforeKeys=result.expectedBefore.map(function(row){return text(row.collection)+'|'+text(row.id);}).sort();
      if(!same(wanted,beforeKeys)||new Set(beforeKeys).size!==beforeKeys.length||result.expectedBefore.some(function(row){return!validDigest(row.recordDigest)||typeof row.asesorId!=='string';}))
        throw new Error('CORRECTION_PREIMAGE_TARGET_MISMATCH');
      if(preserved.some(function(collection){var proof=result.preservationFingerprints[collection];return!proof||!Number.isInteger(proof.count)||proof.count<0||!validDigest(proof.digest);}))
        throw new Error('CORRECTION_PRESERVATION_PROOF_REQUIRED');
      var changeKeys=new Set();
      result.changes.forEach(function(change){
        var key=text(change.collection)+'|'+text(change.id),before=result.expectedBefore.find(function(row){return row.collection===change.collection&&row.id===change.id;});
        if(!before||changeKeys.has(key)||(change.collection==='clientes'&&!input.updateClient)||
           change.fromAdvisorId!==before.asesorId||change.toAdvisorId!==input.targetAdvisorId||
           change.beforeDigest!==before.recordDigest||!same(change.patch,{asesorId:input.targetAdvisorId})||
           !validDigest(change.afterDigest)||!validDigest(change.protectedDigest))
          throw new Error('CORRECTION_CHANGE_PROOF_MISMATCH');
        changeKeys.add(key);
      });
      if(input.operation==='preview'){
        if(result.readOnly!==true||result.committed===true)throw new Error('CORRECTION_PREVIEW_NOT_READONLY');
        advisorCorrectionPreviews[cachePrefix+result.previewDigest]=clone(result);
        var keys=Object.keys(advisorCorrectionPreviews);if(keys.length>20)delete advisorCorrectionPreviews[keys[0]];
        return result;
      }
      if(result.committed!==true||result.canonicalReadback!==true||result.preservationVerified!==true||
         result.previewDigest!==input.expectedPreviewDigest||!same(result.expectedBefore,cached.expectedBefore)||
         !same(result.changes,cached.changes)||!same(result.preservationFingerprints,cached.preservationFingerprints)||
         !Array.isArray(result.readback))throw new Error('CORRECTION_READBACK_REQUIRED');
      var afterKeys=result.readback.map(function(row){return text(row.collection)+'|'+text(row.id);}).sort();
      if(!same(afterKeys,wanted)||new Set(afterKeys).size!==afterKeys.length)throw new Error('CORRECTION_READBACK_TARGET_MISMATCH');
      for(var proof of result.readback){
        var row=proof.record,before=result.expectedBefore.find(function(item){return item.collection===proof.collection&&item.id===proof.id;}),
          change=result.changes.find(function(item){return item.collection===proof.collection&&item.id===proof.id;});
        if(!row||row.id!==proof.id||(row.tenantId&&row.tenantId!==m.tenantId)||
           proof.collection==='polizas'&&row.clienteId!==input.clientId||
           await rowDigest(row)!==(change?change.afterDigest:before.recordDigest))
          throw new Error('CORRECTION_READBACK_RECORD_MISMATCH');
        if(change){
          var protectedRow=clone(row);delete protectedRow.asesorId;
          if(row.asesorId!==input.targetAdvisorId||await rowDigest(protectedRow)!==change.protectedDigest)
            throw new Error('CORRECTION_PROTECTED_FIELDS_CHANGED');
        }
      }
      // No optimistic correction. Publish only the fully verified canonical
      // records; the original reader still owns reload and future hydration.
      result.changes.forEach(function(change){
        var row=result.readback.find(function(proof){return proof.collection===change.collection&&proof.id===change.id;}).record;
        setPending(change.collection,change.id,clone(row),{kind:'update',patch:{asesorId:input.targetAdvisorId}});
      });
      Array.from(new Set(result.changes.map(function(change){return change.collection;}))).forEach(emit);
      return result;
    });
  }
  // Commission invoices have one server owner: no optimistic row, no generic
  // write. Each answer is the record the server committed.
  function commissionInvoice(spec){
    var m=member(),input=Object.assign({},spec||{},{version:1});
    if(!Orbit.access||Orbit.access.can('conciliaciones',input.operation==='list'||input.operation==='xml'?'view':'create')!==true)
      return Promise.reject(new Error('Tu rol no tiene acceso a las facturas de comisión.'));
    return signedContext(provider,m).then(function(){
      var preview=isB2PreviewHost();
      return provider.callFunction(preview?previewGeneralCommand():GENERAL_COMMAND,
        {tenantId:m.tenantId,activeRole:m.activeRole,commissionInvoice:input},preview?'us-east1':'us-central1');
    }).then(function(result){
      var list=input.operation==='list',rows=result&&(list?result.invoices:[result.invoice]);
      if(!result||result.ok!==true||result.serverOwned!==true||result.schemaVersion!=='gravicentra-commission-invoice-v1'||
         result.operation!==input.operation||!Array.isArray(rows)||rows.some(function(row){return !row||!row.id||row.tenantId!==m.tenantId;}))
        throw new Error('El servidor no confirmó la factura. Recarga antes de reintentar.');
      if(result.movement){setPending('finmovs',result.movement.id,clone(result.movement),{kind:'insert'});emit('finmovs');}
      return result;
    });
  }
  function prepareAdvisorPayables(spec){
    var m=member(),input=clone(spec)||{};
    function sameComponents(left,right){
      return left.sourceComponentsDigest===right.sourceComponentsDigest&&
        JSON.stringify(left.sourceComponents||null)===JSON.stringify(right.sourceComponents||null);
    }
    if(input.version!==1||['preview','prepare'].indexOf(input.operation)<0)return Promise.reject(new Error('ADVISOR_PAYABLE_CONTRACT_REQUIRED'));
    if(!Orbit.access||Orbit.access.can('comisiones','create')!==true||Orbit.access.can('conciliaciones','create')!==true)
      return Promise.reject(new Error('ADVISOR_PAYABLE_ACCESS_DENIED'));
    return signedContext(provider,m).then(function(){
      var preview=isB2PreviewHost();
      return provider.callFunction(preview?previewGeneralCommand():GENERAL_COMMAND,
        {tenantId:m.tenantId,activeRole:m.activeRole,advisorPayable:input},preview?'us-east1':'us-central1');
    }).then(function(result){
      if(!result||result.ok!==true||result.serverOwned!==true||result.schemaVersion!=='gravicentra-advisor-commission-payable-v1'||
         result.advisorId!==input.advisorId||result.financialPayments!==0||result.bankMovements!==0||!Array.isArray(result.payables))
        throw new Error('ADVISOR_PAYABLE_SERVER_PROOF_REQUIRED');
      if(result.payables.some(function(row){return row.asesorId!==input.advisorId||row.tenantId!==m.tenantId;}))
        throw new Error('ADVISOR_PAYABLE_SERVER_SCOPE_MISMATCH');
      if(input.operation==='prepare'){
        if(result.committed!==true||result.canonicalReadback!==true||!Array.isArray(result.readback)||result.readback.length!==result.payables.length)
          throw new Error('ADVISOR_PAYABLE_CANONICAL_READBACK_REQUIRED');
        result.payables.forEach(function(row){
          var proof=result.readback.find(function(r){return r.collection==='finmovs'&&r.id===row.id&&r.exists===true&&r.financialDigest===row.financialDigest&&r.estado===row.estado&&r.pendiente===row.pendiente&&sameComponents(r,row);});
          if(!proof)throw new Error('ADVISOR_PAYABLE_ROW_READBACK_MISSING');
        });
        if(!Array.isArray(result.commissions)||!Array.isArray(result.commissionReadback)||
           result.commissions.length!==result.payables.length||result.commissionReadback.length!==result.payables.length)
          throw new Error('ADVISOR_COMMISSION_CANONICAL_READBACK_REQUIRED');
        var commissionIds=new Set();
        result.commissions.forEach(function(row){
          var payable=result.payables.find(function(p){return p.comisionId===row.id&&p.id===row.cxpAsesorId;});
          var proof=result.commissionReadback.find(function(r){return r.collection==='comisiones'&&r.id===row.id&&r.exists===true&&
            r.financialDigest===row.financialDigest&&r.cxpAsesorId===row.cxpAsesorId&&r.monto===row.monto&&r.montoAsesor===row.montoAsesor&&r.base===row.base&&r.pct===row.pct&&sameComponents(r,row);});
          if(!payable||!proof||commissionIds.has(row.id)||row.tenantId!==m.tenantId||row.asesorId!==input.advisorId||
             row.financialDigest!==payable.financialDigest||row.polizaId!==payable.polizaId||row.clienteId!==payable.clienteId||
             row.moneda!==payable.moneda||row.pais!==payable.pais||row.monto!==payable.comisionOrdinariaAcreditada||
             row.montoAsesor!==payable.valor||row.pctAsesor!==payable.pctAsesor||row.base!==payable.base||row.pct!==payable.pct||!sameComponents(row,payable))
            throw new Error('ADVISOR_COMMISSION_ROW_READBACK_MISSING');
          commissionIds.add(row.id);
        });
        // No optimistic creation. Only a server-committed and reread row enters
        // the shared projection; a reload still uses the protected reader.
        result.commissions.forEach(function(row){setPending('comisiones',row.id,clone(row),{kind:'insert'});});
        result.payables.forEach(function(row){setPending('finmovs',row.id,clone(row),{kind:'insert'});});
        emit('comisiones');
        emit('finmovs');
      }
      return result;
    });
  }
  function status(){
    var bs=base&&typeof base._productStatus==='function'?base._productStatus():{};
    return Object.assign({},state,{ready:installed===true&&bs.ready===true&&bs.status==='ready-read-only',readAuthority:'store-firestore-product-readonly-p0',writeAuthority:'product-operational-write-p0',writeTransport:'firebase-functions',generalCommand:GENERAL_COMMAND,generalPreviewCommand:previewGeneralCommand(),workflowCommand:WORKFLOW_COMMAND,browserFirestoreWriteAuthorized:false,workflowSemanticOwner:true,urlTenantAllowed:false,labModeAllowed:false,seedFallback:false,localStorageBusinessPersistence:false,pendingReconcile:'expected-field-match',noFallback:true});
  }
  // Read-only drawer: use the authenticated principal and durable reader, never pending rows.
  async function confirmedCobroDetail(id){
    try{
      const m=member(), ctx=await signedContext(provider,m), fresh=member();
      const A=Orbit.access, session=Orbit.session, st=base._productStatus();
      if(!id||!installed||!ctx.auth.currentUser||text(ctx.auth.currentUser.uid)!==m.uid||
         fresh.uid!==m.uid||fresh.tenantId!==m.tenantId||fresh.activeRole!==m.activeRole||
         !A||!session||!session.canSee('cobros')||!A.can('cobros','view')||
         !st.ready||st.tenantId!==m.tenantId||st.status!=='ready-read-only'||!st.noFallback)return null;
      const countries=fresh.countries, selected=text(Orbit.pais).toUpperCase();
      const read=(collection,key)=>{
        if(!key||!st.serverConfirmedCollections.includes(collection)||st.snapshotSources[collection]!=='server'||
           st.deniedCollections.includes(collection)||st.snapshotErrors[collection]||
           (pending[collection]||{})[key]||(deleted[collection]||{})[key])return null;
        const row=base.get(collection,key);
        // Older imported rows can lack tenantId or pais. The server already scoped them:
        // a stored value must agree, a missing one is taken from the linked policy below.
        if(!row||text(row.id)!==key||isSoftDeleted(row)||(row.tenantId&&row.tenantId!==m.tenantId)||
           !Array.isArray(countries)||(row.pais&&(!countries.includes(row.pais)||
           (selected&&selected!=='TODOS'&&row.pais!==selected)))||
           !A.canView(collection,row,'cobros'))return null;
        return row;
      };
      const c=read('cobros',text(id));
      if(!c)return null;
      const policy=read('polizas',text(c.polizaId)),client=read('clientes',text(c.clienteId));
      if(!policy||!client||policy.clienteId!==client.id)return null;
      const country=text(c.pais||policy.pais||client.pais),agrees=function(row){return !row.pais||row.pais===country;};
      if(!country||!countries.includes(country)||(selected&&selected!=='TODOS'&&country!==selected)||!agrees(policy)||!agrees(client))return null;
      const ids=[...new Set([c.reciboId,c.receiptId].map(text).filter(Boolean))];
      let receipt=ids.length===1?read('recibosEsperados',ids[0]):null;
      if(receipt&&(receipt.polizaId!==policy.id||receipt.clienteId!==client.id||!agrees(receipt)||
         !text(c.moneda)||receipt.moneda!==c.moneda||policy.moneda!==c.moneda))receipt=null;
      return {c,policy,client,receipt,uid:m.uid,role:m.activeRole,tenant:m.tenantId,country:selected};
    }catch(_){return null;}
  }
  function install(readStore){
    if(installed)return status();
    if(!readStore||readStore.__productReadOnlyP0!==true||typeof readStore._productStatus!=='function')error('PRODUCT_WRITE_READ_AUTHORITY_INVALID');
    var bs=readStore._productStatus();
    if(bs.ready!==true||bs.status!=='ready-read-only'||bs.noFallback!==true||bs.writeEnabled!==false)error('PRODUCT_WRITE_READ_AUTHORITY_NOT_READY');
    provider=Orbit.productRuntimeBrowserProvidersP0;
    if(!provider||typeof provider.initialize!=='function'||typeof provider.callFunction!=='function'||provider.browserFirestoreWriteAuthorized!==false||provider.serverWriteTransport!=='firebase-functions'||provider.noFallback!==true)error('PRODUCT_WRITE_PROVIDER_MISSING_OR_UNSAFE');
    member();
    base=readStore;
    if(typeof base.on==='function')base.on('*',function(changed){reconcile(changed);emit(changed);});
    facade={
      confirmedCobroDetail:confirmedCobroDetail,all:mergedAll,get:get,where:where,find:find,insert:insert,update:update,remove:remove,
      insertDurable:insertDurable,updateDurable:updateDurable,removeDurable:removeDurable,batchDurable:batchDurable,
      classifyAdvisorDurable:classifyAdvisorDurable,
      correctAdvisorAssignment:correctAdvisorAssignment,
      prepareAdvisorPayables:prepareAdvisorPayables,
      commissionInvoice:commissionInvoice,
      metaPreviewEnabled:isB2PreviewHost,metaPreviewFixtures:metaPreviewFixtures,
      metaPreviewQaProbe:function(input){return metaPreviewQaRead(input,'probe');},metaPreviewQaInspect:function(input){return metaPreviewQaRead(input,'inspect');},
      on:function(collection,callback){if(typeof collection==='function'){callback=collection;}if(typeof callback!=='function')return function(){};listeners.push(callback);return function(){listeners=listeners.filter(function(x){return x!==callback;});};},
      subscribe:function(collection,callback){return facade.on(collection,callback);},
      _subscribe:function(collection,callback){return facade.on(collection,callback);},
      _emit:emit,
      pref:function(k,def){return Object.prototype.hasOwnProperty.call(prefOverlay,k)?clone(prefOverlay[k]):(base.pref?base.pref(k,def):def);},
      setPref:function(k,v){prefOverlay[k]=clone(v);return clone(v);},
      init:function(){return facade;},
      reseed:function(){return error('PRODUCT_WRITE_RESEED_FORBIDDEN');},
      raw:function(){var out=base.raw?base.raw():{};out.__operationalWrite=status();return out;},
      _productStatus:function(){var out=base._productStatus();out.operationalWriteAdapter=true;out.operationalWriteReady=true;out.workflowSemanticOwner=true;return out;},
      // Preserve the underlying protected-read authority for UI readiness.
      // Otherwise Aseguradoras can misreport an invalidated role cache as 0/0.
      _protectedCandidate:base._protectedCandidate===true,
      _operationalWriteStatus:status,
      _refreshPolicyRelated:typeof base._refreshPolicyRelated!=='function'?undefined:function(policyId,names){
        return base._refreshPolicyRelated(policyId,names).then(function(out){
          // The server rows just read replace this screen's earlier local copies.
          out.collections.forEach(function(c){
            var mine=Object.keys(pending[c]||{}).filter(function(id){return text((pending[c][id]||{}).polizaId)===text(policyId);});
            mine.forEach(function(id){clearPending(c,id);});if(mine.length)emit(c);
          });return out;
        });
      },
      _ensureCollections:function(names){if(typeof base._ensureCollections!=='function')error('PRODUCT_READ_HYDRATION_ENSURE_MISSING');return base._ensureCollections(names);},
      __productHydrationRequiredOptionalP0:base.__productHydrationRequiredOptionalP0||null,
      _detachSnapshots:base._detachSnapshots?base._detachSnapshots.bind(base):function(){},
      __productReadOnlyP0:true,
      __productOperationalWriteP0:true
    };
    Orbit.store=facade;installed=true;state.ready=true;state.tenantId=text(member().tenantId);state.lastError='';
    try{window.dispatchEvent(new CustomEvent('orbit:operational-write:ready',{detail:status()}));}catch(e){}
    return status();
  }
  window.Orbit.productOperationalWriteP0=Object.freeze({VERSION:VERSION,install:install,status:status,failClosed:true,noFallback:true,urlTenantAllowed:false,labModeAllowed:false,writeTransport:'firebase-functions',workflowSemanticOwner:true});
})();

