/* Gravicentra · Oficina documental — owner integration, metadata only.
 * Single writer: P08 -> existing bound Drive Finalize callable. No Orbit.store writes.
 * Optional dependency chain starts on explicit review, never blocks Login or Inicio.
 */
(function () {
  'use strict';
  window.Orbit = window.Orbit || {};
  const O = window.Orbit;
  const routes = new Set(['aseguradoras','cotizador','comparativo','ia']);
  const internal = new Set(['direccion','superadmin','admin','admintenant','operativo']);
  const clean = v => typeof v === 'string' ? v.trim() : '';
  const roleKey = v => clean(v).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]/g,'');
  const hash = v => /^[a-f0-9]{64}$/.test(clean(v));
  const refId = v => /^[A-Za-z0-9_-]{20,}$/.test(clean(v));
  const reject = code => ({ok:false,code,writeAllowed:false});
  function context(route, write) {
    const u=O.auth?.productUser, role=clean(O.session?.rol?.()), a=O.access, store=O.store;
    if(!routes.has(route)||!u?.uid||u.productReadOnly!==true||!clean(u.tenantId)||
       !internal.has(roleKey(role))||!u.roles?.includes(role)||!Array.isArray(u.countries)||
       a?.can?.(route,'view')!==true||a?.can?.('aseguradoras','view')!==true||
       (write&&(roleKey(role)==='operativo'||a.can('aseguradoras','edit')!==true)))return null;
    const status=store?._productStatus?.();
    if(!status||status.tenantId!==u.tenantId||!status.serverConfirmedCollections?.includes('aseguradoras')||
       status.snapshotSources?.aseguradoras!=='server'||status.deniedCollections?.includes('aseguradoras')||
       status.snapshotErrors?.aseguradoras)return null;
    return {u,role,route,tenantId:u.tenantId,countries:u.countries.slice()};
  }
  function current(c,write) {
    if(!c)return false;
    const n=context(c.route,write);
    return !!n&&n.u===c.u&&n.role===c.role&&n.tenantId===c.tenantId&&
      JSON.stringify(n.countries)===JSON.stringify(c.countries)&&O.route?.key===c.route;
  }
  function allowedRow(c,row){
    return !!row&&clean(row.id)&&row.tenantId===c.tenantId&&['GT','CO'].includes(row.pais)&&
      c.countries.includes(row.pais)&&!row.eliminado&&!row.archivado&&
      O.access.canView('aseguradoras',row,'aseguradoras')===true;
  }
  function insurer(c,id){
    const s=O.access?.scopedStore?.('aseguradoras');
    const row=s?.get?.('aseguradoras',id);
    return allowedRow(c,row)?row:null;
  }
  function linkedDocs(row){
    if(!Array.isArray(row?.documentos))return [];
    return row.documentos.filter(d=>d&&refId(d.fileId)&&d.documentRef===d.fileId&&
      row.documentos.filter(x=>x&&(x.fileId===d.fileId||x.documentRef===d.fileId)).length===1);
  }
  function markerValid(row,d){
    const m=d?.officeSource;
    return !!m&&m.tenantId===row.tenantId&&m.aseguradoraId===row.id&&m.pais===row.pais&&
      !!clean(m.documentId)&&hash(m.sourceHash)&&hash(m.fingerprint)&&hash(m.actorUidHash)&&
      hash(m.reasonHash)&&/^[A-Za-z0-9_-]{16,100}$/.test(m.requestId||'')&&
      /^\d+\.\d{9}$/.test(m.previousRevision||'')&&internal.has(roleKey(m.role))&&
      roleKey(m.role)!=='operativo'&&m.estado==='requiere_validacion'&&
      m.habilitadoCotizador===false&&m.habilitadoComparativo===false;
  }
  // This predicate is independent of the UI. A pending office marker can never
  // be promoted by an existing tariff or manually validated quote.
  function pendingSource(row,...references) {
    const ids=new Set(references.map(clean).filter(Boolean));
    if(!ids.size||!Array.isArray(row?.documentos))return false;
    return row.documentos.some(d=>d?.officeSource&&[d.fileId,d.documentRef,d.id,
      d.officeSource.documentId,d.officeSource.sourceHash].some(v=>ids.has(clean(v))));
  }
  function read(c,id) {
    if(!current(c,false))return [];
    const row=insurer(c,id);
    if(!row)return [];
    return linkedDocs(row).filter(d=>markerValid(row,d)).map(d=>({
      label:clean(d.nombre)||'Documento',documentId:d.officeSource.documentId,
      country:row.pais,status:'requiere_validacion',quoteEnabled:false,comparisonEnabled:false
    }));
  }
  let chain;
  const deps=[
    ['core/document-source-contract-p04.js','documentSourceContractP04'],
    ['core/excel-workbook-adapter-p04.js','excelWorkbookAdapterP04'],
    ['core/document-source-wire-p05.js','documentSourceWireP05'],
    ['core/extraction-proposal-p05.js','documentExtractionProposalP05'],
    ['core/document-intelligence-router-p08.js','documentIntelligenceRouterP08'],
    ['core/recurring-insurance-document-extractor.js','recurringDocumentExtractor']
  ];
  function loadOne([file,key]){
    if(O[key])return Promise.resolve();
    return new Promise((resolve,reject)=>{const s=document.createElement('script');
      s.src=new URL(file+'?v=20261225-office-integral',location.href).href;
      if(new URL(s.src).origin!==location.origin){reject(Error('ORIGIN'));return;}
      s.onload=()=>O[key]?resolve():reject(Error('OWNER_MISSING'));
      s.onerror=()=>reject(Error('OWNER_LOAD_FAILED'));document.head.appendChild(s);
    });
  }
  function ensure(){
    if(!chain)chain=deps.reduce((p,d)=>p.then(()=>loadOne(d)),Promise.resolve())
      .catch(e=>{chain=null;throw e;});
    return chain;
  }
  // The already existing P09/P09b registry and backend bridge are optional
  // and are loaded only for an explicit PDF/Excel review. No external provider.
  const parserVersion='gi-office-p04-p07b-bound-20261225.1';
  let parserChain;
  function ensureParser(){
    if(!parserChain)parserChain=[
      ['core/document-provider-registry-p09.js','documentProviderRegistryP09'],
      ['core/document-provider-bridge-p09b.js','documentProviderBridgeP09b']
    ].reduce((p,d)=>p.then(()=>loadOne(d)),Promise.resolve()).catch(e=>{parserChain=null;throw e;});
    return parserChain;
  }
  async function extractBoundManifest(c,input,proposal){
    if(!current(c,true)||!proposal?.ok||!proposal.reference)return reject('EXTRACTION_SCOPE');
    try{await ensureParser();}catch(_){return current(c,true)?{ok:true,status:'metadata_only',reason:'NATIVE_PARSER_NOT_CONNECTED',rowCount:null}:reject('SESSION_CHANGED');}
    if(!current(c,true))return reject('SESSION_CHANGED');
    const bridge=O.documentProviderBridgeP09b,registry=O.documentProviderRegistryP09,p08=O.documentIntelligenceRouterP08;
    const task=input.mediaKind==='pdf'?'pdf_manifest':'excel_manifest',provider=task==='pdf_manifest'?'deterministic_pdf_p07b':'deterministic_excel_p04';
    const scopedBridge=O.productDriveDocumentProviderP0.officeParserBridge(proposal);
    const status=await bridge.inspectBridge(scopedBridge);
    if(!current(c,true))return reject('SESSION_CHANGED');
    if(status.connected!==true||status.deterministic!==true||status.externalAi!==false||
       status.version!==parserVersion||!status.tasks?.includes(task))return {ok:true,status:'metadata_only',reason:'NATIVE_PARSER_NOT_CONNECTED',rowCount:null};
    const reg=await bridge.registerAvailable({bridge:scopedBridge});
    if(!reg.ok||!current(c,true)||reg.provider?.version!==parserVersion)return reject('PARSER_REGISTRATION_CHANGED');
    const exact=['tenantId','pais','aseguradoraId','documentId','sourceHash','fileRef'];
    const actorUidHash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(c.u.uid)))).map(b=>b.toString(16).padStart(2,'0')).join('');
    if(!current(c,true))return reject('SESSION_CHANGED');
    let summary=null;
    const pipeline=await p08.run(input,{[provider]:{inspect:async request=>{
      if(!current(c,true)||exact.some(k=>request[k]!==proposal.reference[k]))throw Error('EXTRACTION_SCOPE');
      const execution=await registry.execute(task,{...request,reviewFingerprint:proposal.fingerprint,reviewRevision:proposal.revision},{
        tenantConfig:{documentIntelligence:{primary:bridge.PROVIDER_ID,allowExternalAi:false},dataPolicy:{allowExternalAi:false,allowOcr:false}}
      });
      const m=execution?.result,proof=m?.sourceProof,flags=m?.flags;
      if(!current(c,true)||execution?.ok!==true||execution.provider?.version!==parserVersion||!m||
         exact.some(k=>m[k]!==proposal.reference[k])||m.parserVersion!==parserVersion||m.approved!==false||m.enabled!==false||m.writeAllowed!==false||
         !proof?.serverVerified||!clean(proof.receiptId)||proof.actorUidHash!==actorUidHash||proof.reviewFingerprint!==proposal.fingerprint||proof.reviewRevision!==proposal.revision||
         !flags||['containsRawPayload','containsCustomerPayload','containsSecrets','containsBytes','containsBase64','embeddedContentExecuted','macrosExecuted','formulasExecuted','externalLinksFollowed'].some(k=>flags[k]!==false))throw Error('EXTRACTION_SCOPE');
      if(task==='pdf_manifest'){
        if(!Number.isInteger(m.pageCount)||m.pageCount<1||m.pageCount>250||m.pages?.length!==m.pageCount||
           !Number.isInteger(m.contentPageCount)||m.contentPageCount<1||m.contentPageCount>m.pageCount||
           !Number.isInteger(m.textChars)||m.textChars<1)throw Error('PDF_MANIFEST_INCOMPLETE');
        summary={status:m.contentPageCount===m.pageCount?'scoped_manifest':'scoped_manifest_partial',pageCount:m.pageCount,contentPageCount:m.contentPageCount,tableCount:m.tableCount||0,rowCount:null,receiptId:proof.receiptId};
      }else{
        const dry=O.excelWorkbookAdapterP04.buildDryRun({...input,workbook:m.workbook});
        if(!dry.ok||!dry.requiresHumanValidation||dry.writeAllowed!==false||dry.approved!==false||
           !Number.isInteger(m.sheetCount)||m.sheetCount<1||m.sheetCount>200||dry.summary.worksheets!==m.sheetCount||
           !Number.isInteger(m.factCount)||m.factCount<0)throw Error('EXCEL_MANIFEST_INCOMPLETE');
        summary={status:'scoped_manifest',sheetCount:m.sheetCount,factCount:m.factCount,formulaCount:m.formulaCount||0,rowCount:null,receiptId:proof.receiptId};
      }
      // P08 receives bounded structural proof only, never parser payload, raw
      // content or values. The persisted marker remains unchanged.
      return {...Object.fromEntries(exact.map(k=>[k,m[k]])),confidence:0,dimensiones:{pais:m.pais},
        pages:task==='pdf_manifest'?m.pages:[],warnings:['CONOCIMIENTO_REQUIERE_VALIDACION'],
        ...summary};
    }}},{dataPolicy:{allowExternalAi:false,allowOcr:false}});
    if(!current(c,true)||!pipeline?.ok||pipeline.approved!==false||pipeline.enabled!==false||
       pipeline.writeAllowed!==false||pipeline.requiresSecondGateForEnablement!==true||!summary)return reject('EXTRACTION_SCOPE');
    return {ok:true,...summary};
  }
  const actor=c=>({uid:c.u.uid,activeRole:c.role,assignedRoles:c.u.roles});
  async function prepare(c,insurerId,fileRef,file,sourceType,reason){
    if(!current(c,true)||!file||!clean(reason)||clean(reason).length>250||
       !file.size||file.size>15*1024*1024)return reject('REVIEW_DENIED');
    await ensure();
    if(!current(c,true))return reject('SESSION_CHANGED');
    const row=insurer(c,insurerId),d=linkedDocs(row).find(x=>x.fileId===fileRef);
    if(!d||d.officeSource)return reject('BOUND_DOCUMENT_REQUIRED');
    if(clean(d.nombre)&&clean(d.nombre)!==clean(file.name))return reject('FILE_NAME_MISMATCH');
    const p04=O.documentSourceContractP04,p05=O.documentSourceWireP05,p08=O.documentIntelligenceRouterP08,
      extractor=O.recurringDocumentExtractor;
    const sourceHash=await extractor.fileHash(file);
    if(!current(c,true)||!hash(sourceHash))return reject('SESSION_CHANGED');
    const ext=clean(file.name).split('.').pop().toLowerCase();
    if(!['csv','pdf','xlsx','xlsm','xls'].includes(ext))return reject('UNSUPPORTED_FORMAT');
    const scope={tenantId:row.tenantId,pais:row.pais,aseguradoraId:row.id};
    const documentId='office_'+sourceHash;
    const input={...scope,documentId,sourceHash,fileRef,fileName:file.name,sourceFileName:file.name,
      mediaKind:ext==='pdf'?'pdf':'spreadsheet',moneda:p04.defaultCurrency(row.pais),
      file:{name:file.name,hash:sourceHash,fileRef,extension:ext},sourceType,reason};
    const envelope=p04.createEnvelope({...input,id:documentId});
    const request=p05.buildReadRequest(input);
    if(!p04.validateEnvelope(envelope).valid||!p04.sameDocumentScope(envelope,scope)||
       !p05.validateReadRequest(request,actor(c)).valid||!p05.canConfirm(actor(c)))return reject('P04_P05_DENIED');
    // P05 deduplication is checked without executing its historic dry-run writes.
    const existing=linkedDocs(row).filter(x=>markerValid(row,x)).map(x=>({...scope,id:x.officeSource.documentId,
      sourceHash:x.officeSource.sourceHash}));
    const inspected={envelope,request,actor:actor(c),sourceProposal:{...scope,id:documentId,sourceHash,tipoFuente:sourceType,version:'v1'}};
    const action=p05.versionAction(inspected,existing);
    if(action.action==='hold_scope_validation'||action.action==='omit_same_hash')return reject('DUPLICATE_OR_SCOPE');
    const extractionRequest=O.documentExtractionProposalP05.buildExtractionRequest(input);
    if(extractionRequest.tenantId!==scope.tenantId||extractionRequest.aseguradoraId!==scope.aseguradoraId||
       extractionRequest.documentId!==documentId||extractionRequest.sourceHash!==sourceHash)return reject('EXTRACTION_SCOPE');
    const proposal=await p08.prepareBoundSource(input);
    if(!current(c,true)||!proposal?.ok||proposal.reference?.documentId!==documentId||
       proposal.reference?.fileRef!==fileRef||proposal.reference?.sourceHash!==sourceHash||
       !p04.sameDocumentScope(proposal.reference,scope))return reject('BOUND_REVIEW_DENIED');
    let rowCount=null,documentExtraction=null;
    if(ext==='csv'){
      // Only the existing scoped deterministic extractor; no AI, remote OCR,
      // external loaders, raw rows in UI or persistent payload.
      if(!Object.hasOwn(extractor.SCHEMAS,sourceType))return reject('SOURCE_TYPE_REQUIRED');
      const pipeline=await p08.run(input,{deterministic_excel_p04:{inspect:async readRequest=>{
        if(!p04.sameDocumentScope(readRequest,scope)||readRequest.sourceHash!==sourceHash||
           readRequest.documentId!==documentId||readRequest.fileRef!==fileRef)throw Error('EXTRACTION_SCOPE');
        const local=await extractor.extractScopedTable(file,sourceType,proposal.reference);
        if(!current(c,true)||!local?.ok||local.sourceHash!==sourceHash||
           !p04.sameDocumentScope(local,scope)||local.documentId!==documentId||!Array.isArray(local.rows)||!local.rows.length)
          throw Error('EXTRACTION_SCOPE');
        return {...scope,documentId,sourceHash,fileRef,rowCount:local.rows.length,confidence:0,
          warnings:['CONOCIMIENTO_REQUIERE_VALIDACION'],dimensiones:{pais:scope.pais}};
      }}},{dataPolicy:{allowExternalAi:false,allowOcr:false}});
      if(!pipeline?.ok||pipeline.approved!==false||pipeline.enabled!==false||
         pipeline.requiresSecondGateForEnablement!==true||!Number.isInteger(pipeline.manifest?.rowCount)||
         pipeline.manifest.rowCount<1)return reject('EXTRACTION_SCOPE');
      rowCount=pipeline.manifest.rowCount;
    }else if(['pdf','xlsx','xlsm'].includes(ext)){
      documentExtraction=await extractBoundManifest(c,input,proposal);
      if(!documentExtraction.ok)return documentExtraction;
    }else{
      documentExtraction={status:'metadata_only',rowCount:null,reason:'LEGACY_XLS_PARSER_REQUIRED'};
    }
    if(!current(c,true))return reject('SESSION_CHANGED');
    return {ok:true,proposal,extraction:documentExtraction||{status:rowCount===null?'metadata_only':'scoped_table',rowCount},
      writeAllowed:false,requiresSecondGate:true};
  }
  const attempted=new Set();
  async function confirm(c,prepared,reason,confirmed,requestId){
    const p=prepared?.proposal;
    if(!current(c,true)||!prepared?.ok||!p?.ok||confirmed!==true||
       !clean(reason)||clean(reason).length>250||!/^[A-Za-z0-9_-]{16,100}$/.test(requestId||''))return reject('CONFIRMATION_REQUIRED');
    const row=insurer(c,p.reference.aseguradoraId),d=linkedDocs(row).find(x=>x.fileId===p.reference.fileRef);
    if(!d||d.officeSource||p.uid!==c.u.uid||p.role!==c.role)return reject('ALREADY_BOUND_OR_SCOPE');
    const attemptKey=JSON.stringify([c.tenantId,p.reference.pais,p.reference.aseguradoraId,p.reference.fileRef]);
    if(attempted.has(attemptKey))return reject('RECONCILE_BEFORE_RETRY');
    attempted.add(attemptKey);
    const out=await O.documentIntelligenceRouterP08.confirmBoundSource(p,{confirmed:true,
      fingerprint:p.fingerprint,revision:p.revision,reason:clean(reason),requestId});
    if(!current(c,true)||!out?.ok||out.requestId!==requestId||out.canonicalReadback!==true||out.persistent!==true)
      return {...reject('RECONCILE_BEFORE_RETRY'),requestId};
    return {ok:true,requestId,persistent:true,canonicalReadback:true,writeAllowed:false,requiresSecondGate:true};
  }
  const el=(tag,label,cls)=>{const n=document.createElement(tag);if(label)n.textContent=label;if(cls)n.className=cls;return n;};
  function list(panel,c,id){
    const rows=read(c,id); panel.replaceChildren();
    if(!rows.length){panel.append(el('p','No hay marcadores de Oficina confirmados en la lectura actual.','muted'));return;}
    for(const m of rows)panel.append(el('p',m.label+' · '+m.country+' · Requiere validación. No habilitado para Cotizador ni Comparativo.'));
  }
  let deferredMount=null;
  function mount(host,route,fixedId,canWrite){
    if(!host||host.querySelector('[data-office-source-p0]'))return;
    const c=context(route,false);
    if(!c){
      // On-demand hydration for the four actual consumers, not for Inicio/login.
      if(routes.has(route)&&O.auth?.productUser?.productReadOnly===true&&internal.has(roleKey(O.session?.rol?.()))&&
         O.access?.can?.('aseguradoras','view')===true&&O.access?.can?.(route,'view')===true){
        try{
          deferredMount?.();
          const cancel=O.store?.on?.('aseguradoras',()=>{
            if(!host.isConnected||O.route?.key!==route){cancel?.();return;}
            if(context(route,false)){cancel?.();deferredMount=null;mount(host,route,fixedId,canWrite);}
          });
          deferredMount=cancel;O.store?._ensureCollections?.(['aseguradoras']);
        }catch(_){}
      }
      return;
    }
    const rows=(O.access.scopedStore('aseguradoras').all('aseguradoras')||[]).filter(row=>allowedRow(c,row));
    const card=el('section','','card pad');card.dataset.officeSourceP0='1';card.style.margin='12px 0';
    card.append(el('h3','Oficina documental'));
    const selector=el('select','','o-sel');selector.setAttribute('aria-label','Aseguradora');
    selector.append(el('option','Selecciona aseguradora'));selector.options[0].value='';
    for(const r of rows.filter(r=>!fixedId||r.id===fixedId)){
      const opt=el('option',(clean(r.nombre)||r.id)+' · '+r.pais);opt.value=r.id;selector.append(opt);
    }
    if(fixedId)selector.value=fixedId;
    card.append(selector);const view=el('div');view.setAttribute('aria-live','polite');card.append(view);
    let writeBox=null, busy=false, unknown=false;
    function refresh(){
      if(!card.isConnected||!current(c,false)){card.remove();return;}
      list(view,c,selector.value);
      if(writeBox&&!busy&&!unknown)fillDocuments();
    }
    if(canWrite&&context(route,true)){
      writeBox=el('div');const doc=el('select','','o-sel');doc.setAttribute('aria-label','Documento ya vinculado');
      const file=el('input');file.type='file';file.accept='.csv,.pdf,.xlsx,.xlsm,.xls';file.setAttribute('aria-label','Copia exacta del documento original');
      const kind=el('select','','o-sel');kind.setAttribute('aria-label','Tipo de fuente CSV');
      for(const [v,l] of [['','Tipo de fuente CSV'],['receipt_schedule','Recibos esperados'],['reported_payments','Pagos reportados'],['insurer_payment_report','Reporte de pagos'],['portfolio_statement','Cartera'],['commission_statement','Comisiones'],['bank_statement','Estado bancario'],['supporting_document','Documento de soporte']]){const o=el('option',l);o.value=v;kind.append(o);}
      const reason=el('textarea','','o-sel');reason.maxLength=250;reason.placeholder='Motivo de revisión';reason.setAttribute('aria-label','Motivo de revisión');
      const review=el('button','Verificar archivo vinculado','btn ghost sm');review.type='button';
      const ok=el('input');ok.type='checkbox';const label=el('label',' Confirmo registrar solamente el marcador pendiente de validación.');label.prepend(ok);
      const save=el('button','Confirmar revisión','btn primary sm');save.type='button';save.disabled=true;
      const message=el('p','','muted');message.setAttribute('aria-live','polite');
      let prepared=null,epoch=0;
      function reset(){epoch++;prepared=null;ok.checked=false;save.disabled=true;}
      var fillDocuments=()=>{const old=doc.value;doc.replaceChildren();const first=el('option','Documento vinculado en Drive');first.value='';doc.append(first);
        for(const d of linkedDocs(insurer(c,selector.value)).filter(d=>!d.officeSource)){const opt=el('option',clean(d.nombre)||'Documento');opt.value=d.fileId;doc.append(opt);}doc.value=old;
      };
      for(const item of [selector,doc,file,kind,reason])item.addEventListener('change',reset);
      review.onclick=async()=>{if(busy||unknown||!current(c,true))return;reset();busy=true;review.disabled=true;
        const generation=epoch;
        try{const result=await prepare(c,selector.value,doc.value,file.files?.[0],kind.value,reason.value);
          if(!card.isConnected||!current(c,true)||generation!==epoch)return;
          prepared=result;
          const ex=prepared.extraction;
          const detail=ex?.status==='scoped_table'?ex.rowCount+' filas verificadas; ':
            ex?.status==='scoped_manifest'&&ex.pageCount?ex.pageCount+' páginas inspeccionadas con texto; ':
            ex?.status==='scoped_manifest_partial'?ex.contentPageCount+' de '+ex.pageCount+' páginas con texto; requieren OCR las restantes. ':
            ex?.status==='scoped_manifest'&&ex.sheetCount?ex.sheetCount+' hojas inspeccionadas; '+ex.factCount+' hechos candidatos sin validar. ':
            'Metadatos verificados; extracción completa no acreditada. ';
          message.textContent=prepared.ok?detail+'Pendiente de confirmación humana.':'No se pudo verificar el archivo: '+prepared.code;save.disabled=!prepared.ok;
        }catch(_){message.textContent='No se completó la verificación. No se realizó escritura.';}finally{busy=false;review.disabled=unknown;}};
      save.onclick=async()=>{if(busy||unknown||!prepared?.ok||!ok.checked||!current(c,true))return;
        busy=true;save.disabled=true;review.disabled=true;const requestId=crypto.randomUUID();
        try{const out=await confirm(c,prepared,reason.value,ok.checked,requestId);
          if(!out.ok){unknown=true;message.textContent='No reintentar. Reconciliar operación '+requestId+' ('+out.code+').';return;}
          message.textContent='Marcador confirmado en servidor. Requiere validación: no habilita cálculos ni comparaciones.';
          reset();file.value='';refresh();
        }catch(_){unknown=true;message.textContent='Resultado incierto. Reconciliar operación '+requestId+' antes de reintentar.';}
        finally{busy=false;review.disabled=unknown;if(!unknown)fillDocuments();}};
      writeBox.append(doc,el('p','Selecciona la copia exacta del archivo ya vinculado. El análisis CSV es local; PDF/Excel requieren el parser documental autorizado. No se guardan valores extraídos.','muted'),file,kind,reason,review,label,save,message);card.append(writeBox);
    }
    selector.onchange=refresh;host.append(card);refresh();
    // Re-render metadata only on a new authoritative snapshot; do not replace
    // active file inputs or invoke confirm on a snapshot event.
    const unsubscribe=O.store?.on?.('aseguradoras',()=>{if(card.isConnected)refresh();else unsubscribe?.();});
    for(const event of ['orbit:active-role-changed','orbit:session'])document.addEventListener(event,()=>{card.remove();unsubscribe?.();},{once:true});
  }
  document.addEventListener('orbit:route-ready',e=>{
    deferredMount?.();deferredMount=null;
    const route=e.detail?.route;if(!['ia','cotizador','comparativo'].includes(route))return;
    const page=document.querySelector('#host .page');
    if(page)mount(page,route,null,route==='ia');
  });
  O.officeDocumentRuntimeP0=Object.freeze({pendingSource,markerValid,linkedDocs,context,read,prepare,confirm,mount,ensure,extractBoundManifest});
})();
