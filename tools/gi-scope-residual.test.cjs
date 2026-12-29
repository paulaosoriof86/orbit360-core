'use strict';
const {test}=require('node:test'), assert=require('node:assert/strict'), fs=require('node:fs'), vm=require('node:vm'), path=require('node:path');
const root=process.env.GI_SCOPE_ROOT || path.resolve(__dirname,'..');
const orbit={}; const context=vm.createContext({window:{Orbit:orbit},Orbit:orbit,console,Date,Math,Set,Array,String,Object,JSON,Promise});
for (const f of ['document-source-contract-p04.js','document-source-wire-p05.js','extraction-proposal-p05.js']) vm.runInContext(fs.readFileSync(path.join(root,'orbit360-platform/core',f),'utf8'),context,{filename:f});
const p4=orbit.documentSourceContractP04,p5=orbit.documentSourceWireP05;
const base={tenantId:'syn-tenant-a',pais:'GT',aseguradoraId:'syn-insurer-a'};
const admin={id:'synthetic-admin',roles:['admin','asesor'],activeRole:'admin'};
const s=(over={})=>({...base,...over});
const env=(over={},hash='hash-a',id='doc-current')=>p4.createEnvelope({...s(over),id,file:{name:'synthetic.xlsx',hash,fileRef:'fixture:one'},version:'v1'});
const doc=(over={},hash='hash-a',id='foreign-private-id')=>({...s(over),id,sourceHash:hash,ramo:'Autos',producto:'Seguro',tipoFuente:'tarifario_excel',version:'v1'});
const inspect=(over={},hash='hash-a',actor=admin)=>({ok:true,actor,request:s(over),envelope:env(over,hash),sourceProposal:{...s(over),id:'source-new',ramo:'Autos',producto:'Seguro',tipoFuente:'tarifario_excel',version:'v1'}});
const target=(over={},docs=[])=>({id:base.aseguradoraId,tenantId:base.tenantId,pais:base.pais,docs,...over});
const ex=orbit.documentExtractionProposalP05;
const fact={...base,documentId:'synthetic',fileRef:'fixture:x',sourceHash:'hash',versionFuente:'v1',dimensiones:{pais:'GT',ramo:'Autos',producto:'Auto'},concepto:'prima_minima',nombre:'Prima',valor:5,confianza:98,evidencia:{sheet:'A',range:'B2'}};
const prop=ex.normalizeProposal(fact,{},0);
for(const [label,change] of Object.entries({tenant:{tenantId:'B'},country:{dimensiones:{pais:'CO'}},insurer:{aseguradoraId:'other'},missing:{tenantId:''}})){
 test('prior isolation '+label,()=>{const diff=ex.buildDiff([{...prop,...change}], [prop]);assert.equal(diff.rows[0].before,null);assert.equal(diff.writeAllowed,false)});
}
test('same scope prior retained',()=>assert.equal(ex.buildDiff([prop],[prop]).rows[0].action,'omit_same_value'));
test('mixed scope batch held',()=>assert.equal(ex.buildDiff([], [prop,{...prop,tenantId:'B'}]).rows.length,0));
for(const [label,change] of Object.entries({tenant:{tenantId:'B'},country:{pais:'CO'},insurer:{aseguradoraId:'other'},doc:{documentId:'bad'},hash:{sourceHash:'bad'},file:{fileRef:'bad'}})){
 test('provider mismatch '+label,async()=>{const r=await ex.extractWithProvider({...fact,provider:{extractFacts:async()=>[{...fact,...change}]}});assert.equal(r.ok,false);assert.equal(r.proposals.length,0)});
}
test('provider same scope',async()=>{const r=await ex.extractWithProvider({...fact,provider:{extractFacts:async()=>[fact]}});assert.equal(r.ok,true);assert.equal(r.writeAllowed,false)});
test('missing context stops provider',async()=>{let calls=0;const r=await ex.extractWithProvider({...fact,tenantId:'',provider:{extractFacts:async()=>{calls++;return []}}});assert.equal(calls,0);assert.equal(r.ok,false)});
test('mixed tenant cannot confirm',()=>{let diff=ex.buildDiff([], [prop,{...prop,tenantId:'B'}]);assert.equal(ex.buildConfirmedKnowledgePlan(diff,[{proposalId:prop.id,action:'confirm',motivo:'test'}],{}).ok,false)});
test('20 synthetic changes to current state invalidate confirmation',()=>{
 for(let i=0;i<20;i++){
 const insurer=target({},[{...base,id:'src-'+i}]);
 const plan=p5.buildPersistenceDryRun({inspection:inspect(),currentInsurer:insurer,existingDocuments:[]});
 assert.equal(plan.ok,true);assert.equal(plan.writeAllowed,false);
 const confirm=(actor,docs)=>p5.buildConfirmedPlan(plan,{actor,reason:'fixture',confirmed:true,currentDocsFingerprint:p5.fingerprint(docs)});
 assert.equal(confirm(admin,insurer.docs).ok,true);
 assert.equal(confirm({...admin,activeRole:'asesor'},insurer.docs).ok,false);
 assert.equal(confirm(admin,[...insurer.docs,{...base,id:'concurrent'}]).ok,false);
 assert.equal(confirm(admin,insurer.docs).writeAllowed,false);
 }
});
Object.assign(context,{crypto:globalThis.crypto,TextDecoder});
for(const f of ['document-intelligence-router-p08.js','recurring-insurance-document-extractor.js'])
 vm.runInContext(fs.readFileSync(path.join(root,'orbit360-platform/core',f),'utf8'),context,{filename:f});
const route=orbit.documentIntelligenceRouterP08;
const request={...base,documentId:'S',fileName:'a.xlsx',fileRef:'fixture:x',sourceHash:'x',reason:'QA'};
for(const [name,change] of Object.entries({country:{pais:''},insurer:{aseguradoraId:''},tenant:{tenantId:''},inconsistent:{country:'CO'}}))
 test('P08 before provider '+name,async()=>{let calls=0;const r=await route.run({...request,...change},{deterministic_excel_p04:{inspect:async()=>{calls++;return {}}}});assert.equal(calls,0);assert.equal(r.ok,false)});
for(const pais of ['GT','CO']) test('P08 manifest '+pais,async()=>{
 const r=await route.run(request,{deterministic_excel_p04:{inspect:async()=>({...request,pais})}});
 assert.equal(r.ok,pais==='GT');assert.equal(r.writeAllowed,false);
});
for(const [name,raw] of Object.entries({ok:'GT,A,T,one',country:'CO,A,T,two',insurer:'GT,B,T,two',tenant:'GT,A,U,two',mix:'GT,A,T,one\nCO,A,T,two',hash:'GT,A,T,three'}))
 test('scoped import '+name,async()=>{
 const file=new File(['country,insurerId,tenantId,policyNumber\n'+raw],'data.csv');
 const e=orbit.recurringDocumentExtractor;
 const r=await e.extractScopedTable(file,'receipt_schedule',{...request,tenantId:'T',aseguradoraId:'A',sourceHash:name==='hash'?'bad':await e.fileHash(file)});
 assert.equal(r.ok,name==='ok');assert.equal(r.rows.length,name==='ok'?1:0);assert.equal(r.writesStore,false);
});
const {review}=require('../functions/gi-document-source-preconditions.cjs');
for(const [label,delta] of Object.entries({ok:{},revoked:{revoked:true},cross:{reference:{...request,pais:'CO'}},stale:{revision:'v2'},concurrent:{docs:[base]},replay:{hashAbsent:false},duplicate:{documentAbsent:false},wrongUid:{uid:'other'},denied:{},anonymous:{}}))
 test('server contract '+label,async()=>{
 const tx={}, prior={docs:[],revision:'v1'};
 const res=await review({tx,verifyIdToken:async(t,check)=>{assert.equal(check,true);return {uid:label==='anonymous'?'':'A'}},
 readInTransaction:async x=>{assert.equal(x,tx);return {...prior,uid:'A',reference:request,revoked:false,documentAbsent:true,hashAbsent:true,...delta}},
 authorize:async()=>label!=='denied'},'synthetic',{...request,actor:admin},prior);
 assert.equal(res.ok,label==='ok');assert.equal(res.writeAllowed,false);
});
