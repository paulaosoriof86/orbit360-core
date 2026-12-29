'use strict';
// Contract tests for newly added confirmation path. The database and token provider are test doubles.
const test=require('node:test'),assert=require('node:assert/strict');
const {check,finalizeBound}=require('../functions/gi-office-bound-review.cjs');
async function fixture(pais='GT'){
 const tenantId='test-tenant',uid='test-user',fileId='test-file-123456789012345678',folder='folder',sourceHash='a'.repeat(64);
 const member={tenantId,uid,roles:['Admin'],countries:[pais],status:'active'};
 const reference={tenantId,aseguradoraId:'a',pais,sourceHash,fileRef:fileId,documentId:'item'};
 const body={reference,expected:{prepare:true}};
 const request={auth:{uid},data:{officeSourceReview:body},rawRequest:{headers:{authorization:'Bearer fixture'}}};
 const row={id:'a',pais,tenantId,driveFolderId:folder,documentos:[{fileId,documentRef:fileId,nombre:'fixture'},{fileId:'other'}]};
 const state={row,version:1,writes:0,member,body};
 const snap=()=>({exists:true,data:()=>structuredClone(row),updateTime:{seconds:state.version,nanoseconds:0}});
 const ref={get:async()=>state.lost?{exists:false}:snap()};
 const actor={uid,member:structuredClone(member),accessConfig:{},activeRole:'Admin'};
 const authorized={tenantId,fileId,target:{entityType:'aseguradora',insurerId:'a',ref,actor}};
 const auth={verifyIdToken:async(token,revoke)=>{assert.equal(revoke,true);return {uid,giActiveRole:'Admin'}}};
 const db={collection:()=>({doc:()=>({collection:key=>({doc:()=>key})})}),runTransaction:async(fn,opts)=>{
   let pending;
   const r=await fn({get:async k=>k===ref?snap():{exists:true,data:()=>k==='members'?member:{}},
    update:(dest,patch,pre)=>{assert.equal(dest,ref);assert.equal(opts.maxAttempts,1);assert.deepEqual(Object.keys(patch),['documentos']);pending={patch,pre}}});
   if(pending){
    if(state.race)state.version++;
    if(pending.pre.lastUpdateTime.seconds!==state.version)throw Error('CAS');
    Object.assign(row,pending.patch);state.writes++;state.version++;
   }
   return r;
 }};
 const args={request,authorized,sourceHash,db,auth,domain:{withinScope:()=>true},folder};
 const prior=await check(args);
 assert.equal(prior.ok,true);assert.equal(state.writes,0);
 body.expected={revision:prior.revision,revisionOnly:true};
 body.confirmation={confirmed:true,reason:'Test only',uid,revision:prior.revision,fingerprint:prior.fingerprint,requestId:'request-0000000001'};
 return {...args,state,commit:()=>finalizeBound(args)};
}
for(const country of ['GT','CO'])test(country+' preserves binding, confirms once and reads back',async()=>{
 const x=await fixture(country),a=await x.commit();
 assert.equal(a.canonicalReadback,true);assert.equal(a.persistent,true);
 const [one,two]=x.state.row.documentos;
 assert.equal(one.nombre,'fixture');assert.deepEqual(two,{fileId:'other'});
 assert.equal(one.officeSource.habilitadoCotizador,false);assert.equal(one.officeSource.habilitadoComparativo,false);
 assert.equal((await x.commit()).ok,false);assert.equal(x.state.writes,1);
});
for(const [label,alter] of Object.entries({
 stale:s=>s.version++,revoked:s=>s.member.status='suspended',different:s=>s.body.reference.documentId='another',
 unconfirmed:s=>s.body.confirmation.confirmed=false,changed:s=>s.body.confirmation.fingerprint='b'.repeat(64),
 duplicate:s=>s.row.documentos.push({...s.row.documentos[0]}),unbound:s=>s.row.documentos=[],
 cross:s=>s.row.tenantId='other',missing:s=>delete s.body.confirmation,folder:s=>s.row.driveFolderId='new',
 replay:s=>s.row.documentos[1].officeSource={sourceHash:'a'.repeat(64)}
}))test(label,async()=>{const x=await fixture();alter(x.state);assert.equal((await x.commit()).ok,false);assert.equal(x.state.writes,0)});
test('CAS conflict no transaction retry',async()=>{const x=await fixture();x.state.race=true;await assert.rejects(x.commit(),/CAS/);assert.equal(x.state.writes,0)});
test('missing readback remains unknown',async()=>{const x=await fixture();x.state.lost=true;await assert.rejects(x.commit(),/OUTCOME_UNKNOWN/);assert.equal(x.state.writes,1)});
const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
for(const mode of ['confirmed','preview','changed','uncertain'])test('P08 → Drive '+mode,async()=>{
 const x=await fixture(), member={...x.state.member,productReadOnly:true};
 const Orbit={session:{rol:()=> 'Admin'},auth:{productUser:member},secureResources:{registerDocumentProvider(){}}};
 const calls=[];
 Orbit.productRuntimeBrowserProvidersP0={callFunction:async(name,payload,region)=>{
   calls.push(name);assert.equal(region,mode==='preview'?'us-east1':'us-central1');
   assert.equal(payload.documentRef,undefined);
   x.request.data=JSON.parse(JSON.stringify(payload));
   if(name.includes('Read')){
    const a=await check(x);
    return {...a,code:'BOUND_FILE_REVIEW_ONLY',persistent:false};
   }
   assert.equal(name,'orbit360DocumentDriveFinalize'+(mode==='preview'?'Preview':''));
   const result=await x.commit();
   if(mode==='uncertain')throw Error('lost response');
   return result;
 }};
 const ctx=vm.createContext({Orbit,window:{Orbit,__ORBIT360_PRODUCT_PUBLIC_CONFIG__:{tenantHint:member.tenantId}},
   location:{hostname:mode==='preview'?'test--preview.invalid':'test.invalid'},document:{addEventListener(){}},setTimeout(){}});
 for(const f of ['document-source-contract-p04','product-drive-document-provider-p0','document-intelligence-router-p08'])
  vm.runInContext(fs.readFileSync(path.join(__dirname,'../orbit360-platform/core',f+'.js'),'utf8'),ctx);
 const router=Orbit.documentIntelligenceRouterP08;
 const proposal=await router.prepareBoundSource({...x.state.body.reference,fileName:'test.xlsx'});
 assert.equal(proposal.ok,true);assert.equal(x.state.writes,0);
 if(mode==='changed')member.uid='different';
 const result=await router.confirmBoundSource(proposal,x.state.body.confirmation);
 assert.equal(calls.length,mode==='changed'?1:2);assert.equal(x.state.writes,mode==='changed'?0:1);
 assert.equal(result.ok,mode==='confirmed'||mode==='preview');
 if(mode==='uncertain')assert.equal(result.code,'RECONCILE_BEFORE_RETRY');
});
