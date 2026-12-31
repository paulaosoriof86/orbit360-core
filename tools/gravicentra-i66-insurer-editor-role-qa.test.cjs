'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const qa=require('./gravicentra-i66-insurer-editor-role-qa.cjs'),obs=require('./gravicentra-i66-insurer-editor-role-observer.cjs');
const owner=require('./gravicentra-i66-frontend-promotion-owner.cjs');
const copy=x=>JSON.parse(JSON.stringify(x)),id='i66qa_asg_b4003qa_direccion_abc1';
function sample(){
  const f=qa.fixture(id,'direccion'),contactos=copy(f.contactos);contactos[0].tel='999';
  const row={id,pais:'GT',nombre:f.nombre,observaciones:'Después',logo:f.logo,contactos,portales:[{...f.portales[0],responsable:'Responsable ficticio'}]};
  return {row,fixture:f,payloads:{note:{observaciones:'Después'},contact:{contactos:copy(contactos)},portal:{}},credentialCalls:0,wire:'',editor:true};
}
const target={previewUrl:'https://ays-orbit-360-lab--gi-i66-rc-qa.web.app',sourceSha:'1'.repeat(40),compositionTree:'2'.repeat(40),
  buildId:'gi-i66-'+'1'.repeat(12)+'-'+'2'.repeat(12),artifactDigest:'sha256:'+'3'.repeat(64),hostingVersion:'sites/ays-orbit-360-lab/versions/qa',
  focalHosting:{requestDigest:'a04f3f676ababc78d2040c54c3c51f8e4f1aa5094a0d7760e8aa820b14b35880'}};
test('every check passes on the expected record',()=>assert.ok(Object.values(qa.checksOf(sample())).every(Boolean)));
for(const [name,key,change] of [
  ['hidden contact source erased','uneditedContactMetadataPreserved',s=>delete s.payloads.contact.contactos[1].provenance],
  ['unedited contact changed','uneditedContactMetadataPreserved',s=>{s.row.contactos[1].email='x';}],
  ['logo sent with another field','legacyLogoAllowsOtherFieldEdit',s=>{s.payloads.note.logo='';}],
  ['cleared password reached the server','clearedCredentialStaysPending',s=>{s.wire=qa.SENTINEL;}],
  ['credential command used','removedPortalCredentialExcluded',s=>{s.credentialCalls=1;}],
  ['removed portal still stored','removedPortalCredentialExcluded',s=>s.row.portales.push(s.fixture.portales[1])],
  ['record missing on the server','serverReadbackMatches',s=>{s.row=null;}]])
  test('detects: '+name,()=>{const s=sample();change(s);assert.equal(qa.checksOf(s)[key],false);});
function roles(){return ['direccion','operativo'].map((role,i)=>{const o={role,actorSha256:String(i+5).repeat(64),country:'GT',tenant:qa.TENANT,authenticated:true,origin:target.previewUrl,buildId:target.buildId,recordSha256:'a'.repeat(64),...qa.checksOf(sample())};
  return {role,actorSha256:o.actorSha256,fixtureId:'i66qa_asg_b4003qa_'+role+'_x',mutationReceiptSha256:String(i+7).repeat(64),beforeReload:o,afterReload:{...o},fixtureKind:'synthetic',externalCommunications:0,businessWrites:0,cleanupReadback:true,deniedRoleWrite:true,deniedCountryWrite:true,realCredentialsUsed:false};});}
const verify=r=>owner.focalRoleProof(r,'preview',target,null,'INSURER_EDITOR_STATE_PRESERVATION');
test('the publisher accepts the report',()=>{const r=qa.reportOf(target,'preview',null,roles());assert.equal(r.result,'PASS');assert.equal(verify(r),r);});
test('a pending cleanup or an allowed foreign write cannot pass',()=>{for(const k of ['cleanupReadback','deniedRoleWrite','deniedCountryWrite']){const x=roles();x[1][k]=false;const r=qa.reportOf(target,'preview',null,x);assert.equal(r.result,'FAIL');assert.throws(()=>verify(r));}});
test('only the Preview channel and the LIVE domain are valid origins',()=>{assert.equal(qa.commandFor(qa.LIVE).phase,'live');for(const o of ['https://example.com','https://ays-orbit-360-lab.web.app','http://app.aysseguros.com'])assert.throws(()=>qa.commandFor(o));});
test('only the two disposable accounts are accepted, and they leave the environment',()=>{
  const ok={direccion:{email:'i66qa-direccion-a1@example.invalid',password:'x'.repeat(24)},operativo:{email:'i66qa-operativo-a1@example.invalid',password:'y'.repeat(24)}};
  const env={GI_ROLE_QA_ACCOUNTS:JSON.stringify(ok)};assert.deepEqual(obs.accountsFrom(env),ok);assert.equal(env.GI_ROLE_QA_ACCOUNTS,undefined);
  const real=copy(ok);real.direccion.email='persona@aysseguros.com';assert.throws(()=>obs.accountsFrom({GI_ROLE_QA_ACCOUNTS:JSON.stringify(real)}));
});
test('a target for another package is refused',()=>{assert.deepEqual(obs.targetFrom({GI_ROLE_QA_TARGET:JSON.stringify(target)}),target);assert.throws(()=>obs.targetFrom({GI_ROLE_QA_TARGET:JSON.stringify({...target,focalHosting:{requestDigest:'0'.repeat(64)}})}));});
