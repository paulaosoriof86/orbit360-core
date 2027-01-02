'use strict';
// Executes the complete canonical callable against a transactional Firestore
// double. No credentials, network calls, runtime acceptance or production writes.
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const source=fs.readFileSync(path.join(__dirname,'../functions/product-ops-leads-domain.js'),'utf8');
const roleOwner=require('../functions/product-active-role-contract');
const clone=value=>value==null?value:JSON.parse(JSON.stringify(value));
const tenant='ops-resolution-test',management='gestion-existing';
function harness(){
  const documents=new Map(),writes=[];let rejectCommit=false;
  const rowPath=(collection,id)=>`tenants/${tenant}/data/${collection}/items/${id}`;
  const put=(collection,id,data)=>documents.set(rowPath(collection,id),clone({id,tenantId:tenant,...data}));
  const get=(collection,id)=>clone(documents.get(rowPath(collection,id)));
  const snap=value=>({exists:value!=null,data:()=>clone(value)});
  class Ref{
    constructor(p){this.path=p;} collection(k){return new Ref(this.path+'/'+k);}
    doc(k){return new Ref(this.path+'/'+k);}get parent(){return new Ref(this.path.slice(0,this.path.lastIndexOf('/')));}
    where(field,op,value){assert.equal(op,'==');const q=new Ref(this.path);q.filter={field,value};return q;}
    limit(n){this.max=n;return this;}
    async get(){if(this.filter)return{docs:[...documents.entries()].filter(([p,v])=>p.startsWith(this.path+'/')&&v[this.filter.field]===this.filter.value).slice(0,this.max||100).map(([,v])=>snap(v))};return snap(documents.get(this.path));}
  }
  const db={collection:k=>new Ref(k),runTransaction:async fn=>{
    const pending=[];
    const result=await fn({get:ref=>{assert.equal(pending.length,0,'read before any transaction write');return ref.get();},
      set:(ref,data,options)=>pending.push({path:ref.path,data:clone(data),merge:options?.merge===true})});
    if(rejectCommit){rejectCommit=false;throw Error('SYNTHETIC_COMMIT_INTERRUPTED');}
    for(const w of pending){documents.set(w.path,w.merge?{...documents.get(w.path),...w.data}:w.data);writes.push(w);}
    return result;
  }};
  class HttpsError extends Error{constructor(code,message){super(message);this.code=code;}}
  const sandbox={exports:{},process:{env:{}},require:name=>{
    if(name==='node:crypto')return require(name);
    if(name==='firebase-admin/app')return{getApps:()=>[],initializeApp:()=>({})};
    if(name==='firebase-admin/firestore')return{getFirestore:()=>db,FieldValue:{serverTimestamp:()=> '2026-11-25T00:00:00Z'}};
    if(name==='firebase-functions/v2/https')return{HttpsError,onCall:(_o,fn)=>fn};
    if(name==='firebase-functions/v2/scheduler')return{onSchedule:(_o,fn)=>fn};
    if(name==='./product-active-role-contract')return roleOwner;
    throw Error('Unexpected import: '+name);
  }};
  vm.runInNewContext(source,sandbox,{filename:'product-ops-leads-domain.js',timeout:2000});
  for(const [uid,role,countries,advisor] of [['operator','Operativo',['GT'],'advisor-one'],['direction','Dirección',['GT'],'advisor-one'],['advisor','Asesor',['GT'],'advisor-two'],['operator-co','Operativo',['CO'],'advisor-one']])
    documents.set(`tenants/${tenant}/members/${uid}`,{tenantId:tenant,uid,status:'active',roles:[role],activeRole:role,
      nombre:'Persona de prueba',advisorId:advisor,countries,dataScopes:{modules:{ops:role==='Asesor'?'propios':'todos'}}});
  put('clientes','client-one',{pais:'GT',asesorId:'advisor-one'});
  put('polizas','policy-source',{clienteId:'client-one',asesorId:'advisor-one',pais:'GT',numero:'POL-TEST',estado:'Vigente'});
  put('gestiones',management,{clienteId:'client-one',polizaId:'policy-source',asesorId:'advisor-one',pais:'GT',
    tipo:'Gestión',titulo:'Gestión existente',estado:'Pendiente',bitacora:[],previewWrite:true});
  const call=(payload,operation='resolve_management',uid='operator',requestId='resolve-stable')=>{
    const member=documents.get(`tenants/${tenant}/members/${uid}`);
    return sandbox.exports.orbit360OpsLeadsCommand({auth:{uid,token:{name:'Persona de prueba'}},data:{
      tenantId:tenant,activeRole:member.activeRole,operation,entityId:management,payload,requestId,reason:'Resultado de gestión verificado'}});
  };
  return{put,get,documents,writes,call,rejectNextCommit:()=>{rejectCommit=true;}};
}
test('empty closure and Estado=Resuelta bypass are rejected without any writes',async()=>{
  for(const operation of ['resolve_management','update_management','assign_management']){
    const h=harness();await assert.rejects(()=>h.call({estado:'Resuelta',asesorId:'advisor-one'},operation),/OPS_RESOLUTION_RESULT_REQUIRED/);
    assert.equal(h.get('gestiones',management).estado,'Pendiente');assert.equal(h.writes.length,0);
  }
});
test('administrative closure records a human result and one linked activity; identical retry writes nothing',async()=>{
  const h=harness(),payload={estado:'Resuelta',resultado:'Documentos recibidos y archivados; póliza sin modificación.',
    resolutionRequest:{kind:'administrative',policyId:'',operationManagementId:''}};
  const result=await h.call(payload);assert.equal(result.canonicalReadback,true);
  assert.equal(result.resolutionReadback.kind,'administrative');assert.equal(result.resolutionReadback.policyMutationClaimed,false);
  const saved=h.get('gestiones',management);assert.equal(saved.estado,'Resuelta');assert.equal(saved.resolution.actorUid,'operator');
  const activity=h.get('actividades',saved.resolution.activityId);assert.equal(activity.gestionId,management);
  assert.equal(activity.clienteId,'client-one');assert.equal(activity.resolutionKind,'administrative');
  assert.equal(saved.bitacora.at(-1).campo,'Resolución');
  const count=h.writes.length;assert.equal((await h.call(payload)).reused,true);assert.equal(h.writes.length,count);
  assert.equal(h.get('polizas','policy-source').estado,'Vigente');
});
test('renewal cannot close on a note, a forged result or a different client',async()=>{
  const h=harness();h.put('gestiones',management,{...h.get('gestiones',management),workflowType:'renewal_accepted',sourcePolicyId:'policy-source',acceptedConfirmed:true});
  await assert.rejects(()=>h.call({resultado:'Renovación creada'}),/OPS_RESOLUTION_POLICY_REQUIRED/);
  h.put('polizas','policy-child',{clienteId:'client-other',asesorId:'advisor-one',pais:'GT',numero:'NEW',documentRef:'doc-issued',renuevaDe:'policy-source',gestionRenovacionId:management});
  await assert.rejects(()=>h.call({nuevaPolizaId:'policy-child',resultado:'Renovación creada'}),/OPS_RESOLUTION_POLICY_SCOPE_MISMATCH/);
  assert.equal(h.writes.length,0);
});
test('policy committed plus Ops failure resumes same management without repeating policy effect',async()=>{
  const h=harness();h.put('gestiones',management,{...h.get('gestiones',management),workflowType:'renewal_accepted',sourcePolicyId:'policy-source',acceptedConfirmed:true});
  h.put('polizas','policy-source',{...h.get('polizas','policy-source'),renovadaPor:'policy-child',renovacionGestionId:management});
  h.put('polizas','policy-child',{clienteId:'client-one',asesorId:'advisor-one',pais:'GT',numero:'NEW',documentRef:'doc-issued',renuevaDe:'policy-source',gestionRenovacionId:management});
  const policies=JSON.stringify([h.get('polizas','policy-source'),h.get('polizas','policy-child')]);
  const payload={estado:'Resuelta',resultado:'Renovación ya registrada, cierre retomado.',resolutionRequest:{kind:'renewal',policyId:'policy-child',operationManagementId:management}};
  h.rejectNextCommit();await assert.rejects(()=>h.call(payload),/SYNTHETIC_COMMIT_INTERRUPTED/);
  assert.equal(h.get('gestiones',management).estado,'Pendiente');
  const result=await h.call(payload);assert.equal(result.resolutionReadback.policyId,'policy-child');
  assert.equal(h.get('gestiones',management).nuevaPolizaId,'policy-child');
  assert.equal(JSON.stringify([h.get('polizas','policy-source'),h.get('polizas','policy-child')]),policies);
  assert.equal(h.writes.some(w=>/\/polizas\//.test(w.path)),false);
  const count=h.writes.length;assert.equal((await h.call(payload)).reused,true);assert.equal(h.writes.length,count);
});
test('issuance requires the canonical policy-to-management link and documentary result',async()=>{
  const h=harness();h.put('gestiones',management,{...h.get('gestiones',management),workflowType:'issuance_request',emissionStage:'PENDIENTE_EMISION'});
  h.put('polizas','policy-issued',{clienteId:'client-one',asesorId:'advisor-one',pais:'GT',numero:'ISSUED',documentRef:'issued-doc',solicitudEmisionId:'other-management'});
  const payload={estado:'Resuelta',resultado:'Emisión registrada.',resolutionRequest:{kind:'issuance',policyId:'policy-issued',operationManagementId:management}};
  await assert.rejects(()=>h.call(payload),/OPS_RESOLUTION_ISSUANCE_LINK_REQUIRED/);
  h.put('polizas','policy-issued',{...h.get('polizas','policy-issued'),solicitudEmisionId:management});
  const result=await h.call(payload);assert.equal(result.resolutionReadback.kind,'issuance');
  assert.equal(h.get('gestiones',management).policyCreatedId,'policy-issued');assert.equal(h.get('gestiones',management).emissionStage,'EMITIDA');
});
test('cancellation requires actual documented Cancelada policy, not a management note',async()=>{
  const h=harness(),payload={estado:'Resuelta',resultado:'Cancelación emitida confirmada.',resolutionRequest:{kind:'cancellation',policyId:'policy-source',operationManagementId:''}};
  await assert.rejects(()=>h.call(payload),/OPS_RESOLUTION_CANCELLATION_PROOF_REQUIRED/);
  h.put('polizas','policy-source',{...h.get('polizas','policy-source'),estado:'Cancelada',fechaCancelacion:'2026-07-20',motivoCancelacion:'Solicitud asegurado',referenciaCancelacion:'CANCEL-01',cancelacionDocumentoRef:'document-issued'});
  const result=await h.call(payload);assert.equal(result.resolutionReadback.kind,'cancellation');
  assert.equal(h.writes.some(w=>/\/polizas\//.test(w.path)),false);
});
test('endorsement closes the original ID only after the existing policy application marker; retries do not reapply',async()=>{
  const h=harness();h.put('gestiones',management,{...h.get('gestiones',management),workflowType:'endorsement_request',
    endorsementKey:tenant+'|policy-source|beneficiario',endorsementType:'beneficiario',endorsementStage:'APROBADO_PENDIENTE_APLICACION',
    documentRef:'endorsement-issued',referenciaAseguradora:'ENDORSEMENT-1',fechaEfectiva:'2026-07-21'});
  const payload={estado:'Resuelta',resultado:'Endoso ya aplicado, cierre retomado.',resolutionRequest:{kind:'endorsement',policyId:'policy-source',operationManagementId:management}};
  await assert.rejects(()=>h.call(payload),/OPS_RESOLUTION_ENDORSEMENT_PROOF_REQUIRED/);
  h.put('polizas','policy-source',{...h.get('polizas','policy-source'),ultimoEndosoId:management,historial:[{gestionId:management,t:'Endoso aplicado'}]});
  const policy=JSON.stringify(h.get('polizas','policy-source'));
  const out=await h.call(payload);assert.equal(out.resolutionReadback.kind,'endorsement');
  assert.equal(h.get('gestiones',management).endorsementStage,'APLICADO');
  assert.equal(JSON.stringify(h.get('polizas','policy-source')),policy);
  const count=h.writes.length;await h.call(payload);assert.equal(h.writes.length,count);
});
test('generic management can explicitly link an already-completed operation without replacing its ID',async()=>{
  const h=harness();h.put('gestiones','issued-owner',{...h.get('gestiones',management),id:'issued-owner',workflowType:'issuance_request',estado:'Resuelta',emissionStage:'EMITIDA',policyCreatedId:'issued-policy'});
  h.put('polizas','issued-policy',{clienteId:'client-one',asesorId:'advisor-one',pais:'GT',numero:'ISSUED',documentRef:'document-issued',solicitudEmisionId:'issued-owner'});
  const out=await h.call({resultado:'Resultado emitido vinculado a la solicitud original.',resolutionRequest:{kind:'issuance',policyId:'issued-policy',operationManagementId:'issued-owner'}});
  assert.equal(out.entityId,management);assert.equal(h.get('gestiones',management).resolution.operationManagementId,'issued-owner');
  assert.equal(h.writes.some(w=>w.path.endsWith('/gestiones/items/issued-owner')),false);
});
test('payload cannot switch workflow to bypass policy proof or cross country during closure',async()=>{
  const h=harness();h.put('gestiones',management,{...h.get('gestiones',management),workflowType:'renewal_accepted'});
  await assert.rejects(()=>h.call({estado:'Resuelta',workflowType:'general',resultado:'Sólo una nota.'}),/OPS_RESOLUTION_WORKFLOW_OWNER_IMMUTABLE/);
  const other=harness();await assert.rejects(()=>other.call({estado:'Resuelta',pais:'CO',resultado:'Resultado de otro país.'}),e=>e.code==='permission-denied');
  assert.equal(h.writes.length,0);assert.equal(other.writes.length,0);
});
test('role and country denial remain enforced before closure; old Resuelta is never upgraded by an ordinary edit',async()=>{
  for(const uid of ['advisor','operator-co']){
    const h=harness();await assert.rejects(()=>h.call({estado:'Resuelta',resultado:'Resultado administrativo válido.'},'resolve_management',uid),e=>e.code==='permission-denied');
    assert.equal(h.writes.length,0);
  }
  const h=harness();h.put('gestiones',management,{...h.get('gestiones',management),estado:'Resuelta'});
  await h.call({nota:'Nota posterior, sin recertificar el cierre.'},'update_management');
  assert.equal(h.get('gestiones',management).resolution,undefined);
});
test('legitimate issuance rejection/cancellation requires its owner transition and reason and claims no policy effect',async()=>{
  for(const stage of ['CANCELADA','RECHAZADA']){
    const h=harness();h.put('gestiones',management,{...h.get('gestiones',management),workflowType:'issuance_request',emissionStage:'PENDIENTE_EMISION'});
    await assert.rejects(()=>h.call({estado:'Resuelta',emissionStage:stage}),/OPS_RESOLUTION_RESULT_REQUIRED/);
    const out=await h.call({estado:'Resuelta',emissionStage:stage,resultado:'Decisión documentada del solicitante.',resolutionRequest:{kind:'issuance_terminal',policyId:'',operationManagementId:management}});
    assert.equal(out.resolutionReadback.kind,'issuance_terminal');assert.equal(out.resolutionReadback.policyMutationClaimed,false);
    assert.equal(h.get('polizas','policy-source').estado,'Vigente');
    const applied=harness();applied.put('gestiones',management,{...applied.get('gestiones',management),workflowType:'issuance_request',emissionStage:'PENDIENTE_EMISION'});
    applied.put('polizas','already-issued',{clienteId:'client-one',pais:'GT',solicitudEmisionId:management});
    await assert.rejects(()=>applied.call({estado:'Resuelta',emissionStage:stage,resultado:'Intento de cancelar después de emitir.'}),/OPS_RESOLUTION_ISSUANCE_ALREADY_APPLIED/);
  }
});
test('claim follow-up resolves only after canonical final state, identity and reason are persisted',async()=>{
  const h=harness();h.put('gestiones',management,{...h.get('gestiones',management),reclamoId:'claim-one'});
  h.put('reclamos','claim-one',{clienteId:'client-one',polizaId:'policy-source',pais:'GT',estado:'En trámite'});
  const payload={estado:'Resuelta',resultado:'Seguimiento terminado con respuesta documentada.',resolutionRequest:{kind:'claim_followup',policyId:'',operationManagementId:''}};
  await assert.rejects(()=>h.call(payload),/OPS_RESOLUTION_FINAL_CLAIM_READBACK_REQUIRED/);
  h.put('reclamos','claim-one',{...h.get('reclamos','claim-one'),estado:'Rechazado',motivoEstadoFinal:'Respuesta documentada de aseguradora.'});
  const out=await h.call(payload);assert.equal(out.resolutionReadback.claimId,'claim-one');assert.equal(out.resolutionReadback.policyMutationClaimed,false);
  assert.equal(h.writes.some(w=>/\/(reclamos|polizas)\//.test(w.path)),false);
});

// Couple the real callable with the real pending/expectedPatch/reconcile owner.
// The base reader advances only when the test delivers a canonical snapshot.
function resolutionTransport(before,patch,response,waitForAck){
  const facade=fs.readFileSync(path.join(__dirname,'../orbit360-platform/data/store-firestore-product-operational-p0.js'),'utf8');
  const between=(start,end)=>facade.slice(facade.indexOf(start),facade.indexOf(end,facade.indexOf(start)+start.length));
  let baseRow=clone(before);
  const c={clone,text:x=>String(x??'').trim(),pending:{},pendingExpected:{},deleted:{},
    state:{pending:0,committed:0,failed:0},base:{all:()=>[clone(baseRow)]},idOf:x=>x.id,
    member:()=>({tenantId:tenant,activeRole:'operativo'}),
    provider:{browserFirestoreWriteAuthorized:false,serverWriteTransport:'firebase-functions',noFallback:true,
      callFunction:async()=>{if(waitForAck)await waitForAck;return clone(response);}},
    signedContext:async()=>({}),workflowOperation:()=> 'resolve_management',workflowReason:()=> 'Resultado verificado',
    isB2PreviewHost:()=>false,WORKFLOW_COMMAND:'orbit360OpsLeadsCommand',WORKFLOW_PREVIEW_COMMAND:'orbit360OpsLeadsCommandPreview',
    emit(){},window:{dispatchEvent(){}},CustomEvent:class{},VERSION:'synthetic-test'};
  vm.createContext(c);
  vm.runInContext(between('  function pendingBucket(','  function isSoftDeleted(')+
    between('  function callDurable(','  function insurerAuditReason(')+
    '\nthis.enqueue=setPending;this.expected=expectedPatch;this.ack=callDurable;this.sync=reconcile;',c);
  const payload={...clone(before),...clone(patch)};
  c.enqueue('gestiones',management,payload,{kind:'update',patch:c.expected(patch,'gestiones')},before);
  return{context:c,pending:()=>!!c.pending.gestiones?.[management],
    acknowledge:()=>c.ack('update','gestiones',management,payload,before),
    snapshot:row=>{baseRow=clone(row);c.sync('gestiones');}};
}
test('real resolution ack reconciles administrative and terminal issuance snapshots despite object-key order and server-owned next action',async()=>{
  for(const terminal of [false,true]){
    const h=harness();
    if(terminal)h.put('gestiones',management,{...h.get('gestiones',management),workflowType:'issuance_request',emissionStage:'PENDIENTE_EMISION'});
    const before=h.get('gestiones',management),patch={estado:'Resuelta',resultado:'Resultado documentado de solicitud.',
      resolutionRequest:{kind:terminal?'issuance_terminal':'administrative',policyId:'',operationManagementId:terminal?management:''}};
    if(terminal)Object.assign(patch,{emissionStage:'CANCELADA',proximaAccion:'Cerrar gestión'});
    const result=await h.call(patch),server=h.get('gestiones',management),writes=h.writes.length;
    assert.notEqual(JSON.stringify(patch.resolutionRequest),JSON.stringify(server.resolutionRequest));
    const t=resolutionTransport(before,patch,result);await t.acknowledge();
    assert.equal(t.pending(),true,'ack alone cannot replace the canonical subscription snapshot');
    assert.equal(t.context.pending.gestiones[management].proximaAccion,'Cerrada');
    const equivalent=clone(server);
    equivalent.resolution=Object.fromEntries(Object.entries(equivalent.resolution).reverse());
    equivalent.bitacora=equivalent.bitacora.map(entry=>Object.fromEntries(Object.entries(entry).reverse()));
    t.snapshot(equivalent);assert.equal(t.pending(),false);assert.equal(Object.keys(t.context.pendingExpected.gestiones).length,0);
    assert.equal(h.get('gestiones',management).resolution.verified,true);
    assert.equal(h.get('actividades',server.resolution.activityId).gestionId,management);
    assert.equal(h.writes.length,writes,'reconciliation is read-only and never repeats the operation');
  }
});
test('canonical snapshot cannot clear a closing command until its own durable acknowledgement passes',async()=>{
  const h=harness(),before=h.get('gestiones',management),patch={estado:'Resuelta',resultado:'Respuesta administrativa documentada.',resolutionRequest:{kind:'administrative'}};
  const response=await h.call(patch),server=h.get('gestiones',management);let release;
  const gate=new Promise(resolve=>{release=resolve;}),t=resolutionTransport(before,patch,response,gate);
  const ack=t.acknowledge();t.snapshot(server);assert.equal(t.pending(),true);
  release();await ack;assert.equal(t.pending(),false);assert.equal(t.context.state.committed,1);
});
test('reconciliation never accepts different command identity or a snapshot without the acknowledged signed proof',async()=>{
  const h=harness(),before=h.get('gestiones',management),patch={estado:'Resuelta',resultado:'Respuesta administrativa documentada.',
    resolutionRequest:{kind:'administrative',policyId:'',operationManagementId:''}};
  const response=await h.call(patch),server=h.get('gestiones',management),t=resolutionTransport(before,patch,response);
  await t.acknowledge();
  for(const field of ['kind','policyId','operationManagementId']){
    const wrong=clone(server);wrong.resolutionRequest[field]='different';t.snapshot(wrong);assert.equal(t.pending(),true,field);
  }
  const unsigned=clone(server);delete unsigned.resolution;t.snapshot(unsigned);assert.equal(t.pending(),true);
  const otherProof=clone(server);otherProof.resolution.requestId='different';t.snapshot(otherProof);assert.equal(t.pending(),true);
  t.snapshot(server);assert.equal(t.pending(),false);
});
test('durable resolution ack rejects mismatched policy or operation identity before exposing server projection',async()=>{
  const h=harness();h.put('gestiones',management,{...h.get('gestiones',management),workflowType:'issuance_request',emissionStage:'PENDIENTE_EMISION'});
  h.put('polizas','policy-issued',{clienteId:'client-one',asesorId:'advisor-one',pais:'GT',numero:'ISSUED',documentRef:'issued-doc',solicitudEmisionId:management});
  const before=h.get('gestiones',management),patch={estado:'Resuelta',resultado:'Emisión registrada.',
    resolutionRequest:{kind:'issuance',policyId:'policy-issued',operationManagementId:management}};
  const response=await h.call(patch);
  for(const field of ['kind','policyId','operationManagementId','proximaAccion']){
    const wrong=clone(response);wrong.resolutionReadback[field]='different';
    const t=resolutionTransport(before,patch,wrong);
    await assert.rejects(()=>t.acknowledge(),/OPS_RESOLUTION_DURABLE_READBACK_REQUIRED/);
    assert.equal(t.context.state.committed,0);assert.equal(t.context.state.failed,1);assert.equal(t.pending(),false);
  }
});
