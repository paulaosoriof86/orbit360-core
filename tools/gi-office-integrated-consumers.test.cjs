'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const crypto=require('node:crypto').webcrypto;
const {preservesOfficeMarkers}=require('../functions/gi-office-marker-boundary.cjs');
const root=path.resolve(__dirname,'..');
const src=p=>fs.readFileSync(path.join(root,p),'utf8');
const docRef='drive_fixture_1234567890123456';
const fp='a'.repeat(64),rev='1234.000000001',requestId='office_fixture_request_0001';
const baseMarker=(country='GT',id='insurer_fixture',digest='b'.repeat(64))=>({tenantId:'tenant-fixture',pais:country,aseguradoraId:id,documentId:'office_'+digest,sourceHash:digest,fingerprint:fp,actorUidHash:'c'.repeat(64),reasonHash:'d'.repeat(64),role:'admin',requestId,previousRevision:rev,estado:'requiere_validacion',habilitadoCotizador:false,habilitadoComparativo:false});
function harness({country='GT',role='Admin',rows,calls=[],auth=true,ready=true,outcome='ok',view=true,edit=true}={}){
  const id='insurer_fixture',row={id,tenantId:'tenant-fixture',pais:country,nombre:'Aseguradora de prueba',documentos:[{fileId:docRef,documentRef:docRef,nombre:'source.csv'}],docs:[]};
  const u={uid:'uid-fixture',tenantId:'tenant-fixture',roles:[role],countries:[country],productReadOnly:auth};
  const state={role,ready,view,edit,outcome,row,calls};
  const store={get:(col,key)=>col==='aseguradoras'&&key===id?state.row:null,all:col=>col==='aseguradoras'?(rows||[state.row]):[],_productStatus:()=>({tenantId:u.tenantId,serverConfirmedCollections:state.ready?['aseguradoras']:[],snapshotSources:{aseguradoras:state.ready?'server':'cache'},deniedCollections:[],snapshotErrors:{}}),
    insert(){throw Error('FORBIDDEN_STORE_WRITE')},update(){throw Error('FORBIDDEN_STORE_WRITE')}};
  const O={auth:{productUser:u},session:{rol:()=>state.role},route:{key:'ia'},store,access:{can:(_route,action)=>action==='edit'?state.edit:state.view,canView:()=>state.view,scopedStore:()=>store},
    secureResources:{registerDocumentProvider(){}},productRuntimeBrowserProvidersP0:{callFunction:async(name,payload,region)=>{
      calls.push({name,payload,region});
      const body=payload.officeSourceReview;
      if(name.includes('ReadPreview')&&body?.expected.prepare)return {ok:true,code:'BOUND_FILE_REVIEW_ONLY',persistent:false,writeAllowed:false,revision:rev,fingerprint:fp};
      if(name.includes('FinalizePreview')){
        if(state.outcome==='lost')throw Error('ACK_LOST');
        const m=baseMarker(country,id,body.reference.sourceHash);m.requestId=body.confirmation.requestId;
        state.row={...state.row,documentos:[{...state.row.documentos[0],officeSource:m}]};
        return {ok:true,code:'BOUND_SOURCE_CONFIRMED',requestId:body.confirmation.requestId,persistent:true,canonicalReadback:true};
      }
      throw Error('UNEXPECTED_CALL');
    }}};
  const events={};const ctx=vm.createContext({Orbit:O,crypto,TextDecoder,TextEncoder,URL,console,location:{hostname:'ays-orbit-360-lab--office-fixture.web.app',origin:'https://ays-orbit-360-lab--office-fixture.web.app',href:'https://ays-orbit-360-lab--office-fixture.web.app/#/ia'},__ORBIT360_PRODUCT_PUBLIC_CONFIG__:{tenantHint:u.tenantId},document:{addEventListener:(e,fn)=>events[e]=fn},setTimeout:()=>0,setInterval:()=>0,clearInterval:()=>{},File});
  ctx.window=ctx;for(const name of ['document-source-contract-p04','excel-workbook-adapter-p04','document-source-wire-p05','extraction-proposal-p05','document-intelligence-router-p08','recurring-insurance-document-extractor','product-drive-document-provider-p0','office-document-runtime-p0','quote-comparison-contracts-v1203','quote-comparison-contracts-v1203-refinements'])vm.runInContext(src('orbit360-platform/core/'+name+'.js'),ctx,{filename:name+'.js'});
  return {O,state,u,api:O.officeDocumentRuntimeP0,store};
}
const file=(country='GT',insurer='insurer_fixture',name='source.csv')=>new File(['country,insurerId,policyNumber,receiptId,amount\n'+country+','+insurer+',p1,r1,10\n'],name);
async function prepare(h,f=file(),t='reported_payments'){return h.api.prepare(h.api.context('ia',true),'insurer_fixture',docRef,f,t,'Revisión sintética');}
test('GT exact P04/P05/P08/extractor/Drive preview composition; prepare zero finalize, then one authenticated-contract fixture',async()=>{
  const h=harness(),p=await prepare(h);assert.equal(p.ok,true,p.code);assert.equal(p.extraction.rowCount,1);
  assert.equal(p.writeAllowed,false);assert.equal(h.state.calls.length,1);assert.equal(h.state.calls[0].name,'orbit360DocumentDriveReadPreview');
  assert.equal(h.state.calls[0].region,'us-east1');assert.equal(h.state.calls[0].payload.documentRef,undefined);
  assert.equal(h.state.calls[0].payload.officeSourceReview.reference.pais,'GT');
  const r=await h.api.confirm(h.api.context('ia',true),p,'Revisión sintética',true,requestId);assert.equal(r.ok,true,r.code);
  assert.equal(h.state.calls.length,2);assert.equal(h.state.calls[1].name,'orbit360DocumentDriveFinalizePreview');
  assert.equal(h.state.calls[1].payload.officeSourceReview.confirmation.revision,rev);
  assert.equal(h.state.calls[1].payload.officeSourceReview.confirmation.fingerprint,fp);
  const read=h.api.read(h.api.context('ia',false),'insurer_fixture');assert.equal(read.length,1);
  assert.equal(read[0].quoteEnabled,false);assert.equal(read[0].comparisonEnabled,false);
  assert.equal((await h.api.confirm(h.api.context('ia',true),p,'Revisión sintética',true,requestId)).ok,false);
  assert.equal(h.state.calls.length,2);
});
test('CO exact scope and currency, no transfer between countries',async()=>{const h=harness({country:'CO'}),p=await prepare(h,file('CO'));assert.equal(p.ok,true,p.code);assert.equal(p.proposal.reference.pais,'CO');assert.equal(p.extraction.rowCount,1);});
test('foreign country CSV rejected after authenticated prepare, never finalize',async()=>{const h=harness();const p=await prepare(h,file('CO'));assert.equal(p.ok,false);assert.equal(h.state.calls.length,1);});
test('foreign insurer CSV rejected without writer',async()=>{const h=harness();const p=await prepare(h,file('GT','foreign_insurer'));assert.equal(p.ok,false);assert.equal(h.state.calls.length,1);});
test('wrong bound filename rejected before callable',async()=>{const h=harness();assert.equal((await prepare(h,file('GT','insurer_fixture','other.csv'))).ok,false);assert.equal(h.state.calls.length,0);});
test('Operativo is read-only; Asesor no Office metadata; identity, entitlement, cache and no edit deny',()=>{for(const opts of [{role:'Operativo'},{role:'Asesor'},{auth:false},{view:false},{ready:false},{edit:false}]){const h=harness(opts);assert.equal(h.api.context('ia',true),null);}
 const h=harness({role:'Operativo'});h.state.row.documentos[0].officeSource=baseMarker();assert.equal(h.api.read(h.api.context('ia',false),'insurer_fixture').length,1);});
test('stale role/route denies confirmation without call; no marker leaked',async()=>{const h=harness(),p=await prepare(h);assert.equal(p.ok,true,p.code);const c=h.api.context('ia',true);h.state.role='Operativo';assert.equal((await h.api.confirm(c,p,'x',true,requestId)).ok,false);assert.equal(h.state.calls.length,1);assert.equal(h.api.read(c,'insurer_fixture').length,0);});
test('lost acknowledgement: one attempt, requires reconciliation, no replay',async()=>{const h=harness({outcome:'lost'}),p=await prepare(h),c=h.api.context('ia',true);assert.equal(p.ok,true,p.code);const a=await h.api.confirm(c,p,'x',true,requestId);assert.equal(a.code,'RECONCILE_BEFORE_RETRY');const b=await h.api.confirm(c,p,'x',true,'office_fixture_request_0002');assert.equal(b.code,'RECONCILE_BEFORE_RETRY');assert.equal(h.state.calls.length,2);});
test('PDF metadata-only proof explicitly not full extraction',async()=>{const h=harness();h.state.row.documentos[0].nombre='source.pdf';const p=await prepare(h,new File(['%PDF-1.4'],'source.pdf'),'');assert.equal(p.ok,true,p.code);assert.equal(p.extraction.status,'metadata_only');assert.equal(p.extraction.rowCount,null);});
test('duplicate binding and existing marker cannot be prepared again',async()=>{const h=harness();h.state.row.documentos.push({...h.state.row.documentos[0]});assert.equal((await prepare(h)).ok,false);assert.equal(h.state.calls.length,0);h.state.row.documentos.pop();h.state.row.documentos[0].officeSource=baseMarker();assert.equal((await prepare(h)).ok,false);});
test('GT/CO/tenant markers and duplicated file denied from projections',()=>{const h=harness();const c=h.api.context('ia',false);for(const bad of [{...baseMarker(),pais:'CO'},{...baseMarker(),tenantId:'other'},{...baseMarker(),aseguradoraId:'other'},{...baseMarker(),habilitadoCotizador:true},{...baseMarker(),habilitadoComparativo:true}]){h.state.row.documentos[0].officeSource=bad;assert.equal(h.api.read(c,'insurer_fixture').length,0);}h.state.row.documentos[0].officeSource=baseMarker();h.state.row.documentos.push({...h.state.row.documentos[0]});assert.equal(h.api.read(c,'insurer_fixture').length,0);});
test('each consumer reads same exact marker and blocked gate does not affect unrelated source',()=>{
 const h=harness();h.state.row.documentos[0].officeSource=baseMarker();
 for(const route of ['ia','aseguradoras','cotizador','comparativo']){h.O.route.key=route;const r=h.api.read(h.api.context(route,false),'insurer_fixture');assert.equal(r.length,1);assert.equal(r[0].documentId,baseMarker().documentId);assert.equal(r[0].quoteEnabled,false);}
 const q={tenantId:h.u.tenantId,aseguradoraId:'insurer_fixture',pais:'GT',moneda:'GTQ',ramo:'Auto',producto:'Auto',clienteId:'fixture',primaNeta:100,primaTotal:112,fuenteDocumentoId:baseMarker().documentId,sourceRef:docRef,versionFuente:'v1',confirmacionHumana:true,estadoValidacion:'validado',cotizacionOrigen:'manual_asistida'};
 const checked=h.O.quoteContracts.validateQuote(q,{requireValidated:true});assert.ok(checked.errors.includes('fuente_oficina_requiere_segundo_gate'));
 assert.equal(h.O.quoteContracts.recommendation([q], 'precio').ok,false);
 assert.equal(h.api.pendingSource(h.state.row,'unrelated'),false);
});
test('general writer rejects marker creation, mutation, removal and duplicate canonical binding; leaves unrelated edits unchanged',()=>{
 const d={fileId:docRef,documentRef:docRef,officeSource:baseMarker()},before={documentos:[d]};
 assert.equal(preservesOfficeMarkers(undefined,{documentos:[d]},'insert'),false);
 assert.equal(preservesOfficeMarkers(before,{documentos:[]},'update'),false);
 assert.equal(preservesOfficeMarkers(before,{documentos:[{...d,officeSource:{...d.officeSource,habilitadoCotizador:true}}]},'update'),false);
 assert.equal(preservesOfficeMarkers(before,{documentos:[d,d]},'update'),false);
 assert.equal(preservesOfficeMarkers(before,{'documentos.0.officeSource':{}},'update'),false);
 assert.equal(preservesOfficeMarkers(before,{nombre:'Cambio autorizado'},'update'),true);
 assert.equal(preservesOfficeMarkers(before,{documentos:[{...d,nombre:'nombre nuevo'}]},'update'),true);
 assert.equal(preservesOfficeMarkers({documentos:[]},{documentos:[{nombre:'otro'}]},'update'),true);
});
test('product entrypoint loads owner before quote contracts, actual insurer documents tab mounts owner; original writer single path remains',()=>{
 const index=src('orbit360-platform/index.html'),asg=src('orbit360-platform/modules/aseguradoras.js'),server=src('functions/product-operational-domain.js');
 assert.ok(index.indexOf('core/office-document-runtime-p0.js')<index.indexOf('core/quote-comparison-contracts-v1203.js'));
 assert.ok(index.includes('core/office-document-runtime-p0.js'));assert.ok(asg.includes("mount(body,'aseguradoras',id,true)"));
 assert.ok(server.includes("preservesOfficeMarkers(before,mutation.payload,mutation.action)"));
 assert.ok(src('functions/gi-office-bound-review.cjs').includes('tx.update(target.ref,{documentos}'));
});
