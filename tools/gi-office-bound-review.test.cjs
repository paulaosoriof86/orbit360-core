'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {check}=require('../functions/gi-office-bound-review.cjs');
function setup(){
 const tenantId='fixture-tenant',fileId='fixture-file',uid='synthetic-admin',folder='fixture-folder',sourceHash='a'.repeat(64);
 const member={tenantId,uid,roles:['Admin'],countries:['GT'],status:'active'};
 const reference={tenantId,pais:'GT',aseguradoraId:'i',sourceHash,documentId:'new',fileRef:fileId};
 const expected={revision:'2.000000003',docs:[]};
 const request={auth:{uid},data:{officeSourceReview:{reference,expected}},rawRequest:{headers:{authorization:'Bearer fixture'}}};
 const row={id:'i',tenantId,pais:'GT',driveFolderId:folder,docs:[],documentos:[{documentRef:fileId,fileId}]};
 const actor={member:structuredClone(member),uid,activeRole:'Admin',accessConfig:{}};
 const authorized={tenantId,fileId,target:{actor,insurerId:'i',entityType:'aseguradora',ref:'insurer'}};
 const records={members:member,access:{},insurer:row};
 const tenant={collection:k=>({doc:()=>k==='config'?'access':k})};
 const db={collection:()=>({doc:()=>tenant}),runTransaction:async(fn,opts)=>{
   assert.equal(opts.readOnly,true);
   return fn({get:async k=>({exists:!!records[k],data:()=>records[k],updateTime:{seconds:2,nanoseconds:3}})});
 }};
 const auth={verifyIdToken:async(t,r)=>{assert.equal(t,'fixture');assert.equal(r,true);return {uid,giActiveRole:'Admin'}}};
 const args={request,authorized,sourceHash,folder,db,auth,domain:{withinScope:()=>true}};
 return {args,actor,row,reference,member,expected,auth};
}
test('bound file validation produces no write permission or bytes',async()=>{
 const out=await check(setup().args);assert.deepEqual(out,{ok:true,code:'PRECONDITIONS_ONLY',writeAllowed:false});
});
for(const [label,change] of Object.entries({
 revoked:t=>t.auth.verifyIdToken=async()=>{throw Error('REVOKED')},uid:t=>t.args.request.auth.uid='other',
 suspended:t=>t.member.status='suspended',folder:t=>t.row.driveFolderId='other',tenant:t=>t.row.tenantId='other',
 country:t=>t.reference.pais='CO',insurer:t=>t.reference.aseguradoraId='other',hash:t=>t.reference.sourceHash='bad',
 unbound:t=>t.row.documentos=[],revision:t=>t.expected.revision='1',drift:t=>t.row.docs.push({id:'more'}),
 writer:t=>t.args.domain.withinScope=()=>false,role:t=>t.actor.activeRole='Operativo',
 duplicate:t=>{const item={id:'old',tenantId:t.row.tenantId,pais:'GT',aseguradoraId:'i',sourceHash:t.args.sourceHash};t.row.docs=[item];t.expected.docs=[item]}
}))test(label,async()=>{const t=setup();change(t);const out=await check(t.args).catch(e=>{if(label!=='revoked'&&label!=='role')throw e;return {ok:false}});assert.equal(out.ok,false)});
const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
for(const mode of ['review','country','tenant','mismatch','legacy','revoked','preview']){
 test('P08 bound route '+mode,async()=>{
  const {reference:input,expected}=setup();
  input.fileRef='abcdefghijklmnopqrstu';input.fileName='fixture.xlsx';
  const Orbit={auth:{productUser:{uid:'fixture',productReadOnly:true,roles:['Admin'],countries:['GT'],tenantId:input.tenantId}},
    session:{rol:()=> 'Admin'},secureResources:{registerDocumentProvider(){}}};
  const calls=[];
  Orbit.productRuntimeBrowserProvidersP0={callFunction:async(name,data,region)=>{
    calls.push({name,data,region});
    if(mode==='revoked')Orbit.auth.productUser=null;
    return {ok:true,code:'BOUND_FILE_REVIEW_ONLY',persistent:false,writeAllowed:false,base64:mode==='legacy'?'unexpected':null};
  }};
  const ctx=vm.createContext({window:{Orbit,__ORBIT360_PRODUCT_PUBLIC_CONFIG__:{tenantHint:input.tenantId}},Orbit,
    location:{hostname:mode==='preview'?'fixture--preview.invalid':'fixture.invalid'},document:{addEventListener(){}},setTimeout(){}});
  for(const f of ['document-source-contract-p04','product-drive-document-provider-p0','document-intelligence-router-p08'])
   vm.runInContext(fs.readFileSync(path.join(__dirname,'../orbit360-platform/core',f+'.js'),'utf8'),ctx);
  if(mode==='tenant')input.tenantId='other';
  if(mode==='country')input.pais='CO';
  if(mode==='mismatch')input.country='CO';
  const out=await Orbit.documentIntelligenceRouterP08.reviewBoundSource(input,expected);
  assert.equal(out.ok,['review','preview'].includes(mode));assert.equal(out.writeAllowed,false);
  assert.equal(calls.length,['tenant','country','mismatch'].includes(mode)?0:1);
  if(calls.length){
   assert.equal(calls[0].name,'orbit360DocumentDriveRead'+(mode==='preview'?'Preview':''));
   assert.equal(calls[0].data.documentRef,undefined);
   assert.equal(calls[0].data.officeSourceReview.reference.fileRef,input.fileRef);
  }
 });
}
