'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const qa=require('./gravicentra-i66-screen-batch-role-qa.cjs'),owner=require('./gravicentra-i66-frontend-promotion-owner.cjs');
const target={previewUrl:'https://ays-orbit-360-lab--gi-i66-rc-qa.web.app',sourceSha:'1'.repeat(40),compositionTree:'2'.repeat(40),buildId:'gi-i66-'+'1'.repeat(12)+'-'+'2'.repeat(12),
  artifactDigest:'sha256:'+'3'.repeat(64),hostingVersion:'sites/ays-orbit-360-lab/versions/qa',focalHosting:{requestDigest:'4'.repeat(64)}};
const roles=(origin=target.previewUrl)=>['direccion','operativo'].map((role,i)=>{
  const o={role,actorSha256:String(i+5).repeat(64),country:'GT',tenant:'alianzas-soluciones',authenticated:true,origin,buildId:target.buildId,...Object.fromEntries(qa.CHECKS.map(k=>[k,true]))};
  return {role,actorSha256:o.actorSha256,beforeReload:{...o},afterReload:{...o},fixtureKind:'read-only',protectedReads:9,externalCommunications:0,businessWrites:0};});
const fixed=qa.CHECKS_BY_SCOPE[qa.CORRECTION_SCOPE],corrected=()=>roles().map(r=>{for(const s of ['beforeReload','afterReload'])for(const k of fixed)r[s][k]=true;return r;});
const LIVE='https://app.aysseguros.com',KEY='a'.repeat(64);

test('the publisher accepts a complete report in Preview and in LIVE',()=>{
  assert.equal(owner.focalRoleProof(qa.reportOf(target,'preview',null,roles()),'preview',target,null,qa.SCOPE).result,'PASS');
  assert.equal(owner.focalRoleProof(qa.reportOf(target,'live',KEY,roles(LIVE)),'live',target,KEY,qa.SCOPE).result,'PASS');
});
test('one failed check, one attempted write or one missing role is refused',()=>{
  for(const change of [...qa.CHECKS.map(k=>r=>{r[1].afterReload[k]=false;}),r=>{r[0].businessWrites=1;},r=>{r[0].protectedReads=0;},r=>{r.pop();}]){
    const r=roles();change(r);const report=qa.reportOf(target,'preview',null,r);
    assert.equal(report.result,'FAIL');assert.throws(()=>owner.focalRoleProof(report,'preview',target,null,qa.SCOPE));
  }
});
test('evidence of one scope cannot certify another',()=>{
  const report=qa.reportOf(target,'preview',null,roles());
  for(const scope of ['INSURER_EDITOR_STATE_PRESERVATION','COTIZADOR_COMPARATIVO_DESTINATARIO','OTHER'])assert.throws(()=>owner.focalRoleProof(report,'preview',target,null,scope));
});
test('only the exact batch has this scope',()=>{
  const batch=owner.screenBatchUnit;
  assert.equal(owner.focalUnitScope(batch),qa.SCOPE);assert.equal(owner.focalUnitScope([...batch].reverse()),qa.SCOPE);
  assert.throws(()=>owner.focalUnitScope(batch.slice(1)));assert.throws(()=>owner.focalUnitScope([...batch,'OTHER']));
});
test('the corrections release needs its own checks besides the earlier ones',()=>{
  const S=qa.CORRECTION_SCOPE;assert.equal(owner.focalUnitScope(owner.correctionUnit),S);assert.equal(fixed.length,qa.CHECKS.length+3);
  assert.equal(owner.focalRoleProof(qa.reportOf(target,'preview',null,corrected(),S),'preview',target,null,S).result,'PASS');
  for(const k of fixed){const r=corrected();r[0].afterReload[k]=false;const report=qa.reportOf(target,'preview',null,r,S);assert.equal(report.result,'FAIL');assert.throws(()=>owner.focalRoleProof(report,'preview',target,null,S));}
  const old=qa.reportOf(target,'preview',null,roles());assert.throws(()=>owner.focalRoleProof(old,'preview',target,null,S));
  const fresh={...request,generation:6,changes:[...owner.correctionUnit]};
  assert.equal(read({...observed,focalHosting:{requestDigest:pkg.digest(fresh)}},fresh).scope,S);
});
test('the premium release needs every earlier check and its own',()=>{
  const S=qa.PREMIUM_SCOPE,all=qa.CHECKS_BY_SCOPE[S];assert.equal(owner.focalUnitScope(owner.premiumUnit),S);assert.equal(all.length,fixed.length+3);
  const rows=()=>roles().map(r=>{for(const s of ['beforeReload','afterReload'])for(const k of all)r[s][k]=true;return r;});
  assert.equal(owner.focalRoleProof(qa.reportOf(target,'preview',null,rows(),S),'preview',target,null,S).result,'PASS');
  for(const k of all){const r=rows();r[1].beforeReload[k]=false;assert.equal(qa.reportOf(target,'preview',null,r,S).result,'FAIL');}
  assert.throws(()=>owner.focalRoleProof(qa.reportOf(target,'preview',null,corrected(),qa.CORRECTION_SCOPE),'preview',target,null,S));
});
test('later releases also measure the windows',()=>{
  const S=qa.WINDOWS_SCOPE,all=qa.CHECKS_BY_SCOPE[S];for(const u of owner.windowsUnits)assert.equal(owner.focalUnitScope([u]),S);
  assert.throws(()=>owner.focalUnitScope(owner.windowsUnits));assert.equal(all.length,qa.CHECKS_BY_SCOPE[qa.PREMIUM_SCOPE].length+2);
  const rows=()=>roles().map(r=>{for(const s of ['beforeReload','afterReload'])for(const k of all)r[s][k]=true;return r;});
  assert.equal(owner.focalRoleProof(qa.reportOf(target,'preview',null,rows(),S),'preview',target,null,S).result,'PASS');
  for(const k of ['windowsFitScreen','tabsComplete']){const r=rows();r[0].beforeReload[k]=false;assert.equal(qa.reportOf(target,'preview',null,r,S).result,'FAIL');}
});
test('the registered release and its parts have a role check; any other mixture is refused',()=>{
  const A=owner.windowsUnits[1],B='I6_6_RECEIPT_AND_CLAIM_CHECKS_20270102';assert.equal(owner.focalUnitScope([A,B]),qa.WINDOWS_SCOPE);
  for(const bad of [[B],[B,A],[A,B,B],[A,'OTHER'],[A,A]])assert.throws(()=>owner.focalUnitScope(bad),/FOCAL_UNSUPPORTED_PRODUCT_SCOPE/);
  const transport=JSON.parse(require('node:fs').readFileSync(require('node:path').join(__dirname,'..',require('./gravicentra-i6-6-cloud-build-package.cjs').C.transport),'utf8'));
  assert.ok(owner.focalUnitScope(transport.focalHostingRequest.changes));
});
test('only known reads pass through the browser',()=>{
  const yes=[['orbit360ScopedPolicyRead',{mode:'list'}],['orbit360TenantDomainConfig',{action:'get'}],['orbit360GetAdvisorOpsInbox',{}],['orbit360ProvisionTeamAccess',{operation:'sync_self_auth_state'}]];
  const no=[['orbit360ProductOperationalCommand',{mutations:[{}]}],['orbit360ProductOperationalCommandPreview',{}],['orbit360TenantDomainConfig',{action:'save'}],['orbit360TenantBranding',{}],['orbit360ScopedPolicyRead',{mutations:[]}],
    ['orbit360ProvisionTeamAccess',{operation:'invite'}],['orbit360CobrosReconciliationCommand',{}],['orbit360DocumentDriveUpload',{}],['orbit360ScopedPolicyRead',undefined]];
  for(const [n,d] of yes)assert.equal(qa.isRead(n,d),true,n);for(const [n,d] of no)assert.equal(qa.isRead(n,d),false,n);
});
const obs=require('./gravicentra-i66-screen-batch-role-observer.cjs'),pkg=require('./gravicentra-i6-6-cloud-build-package.cjs');
const request={schema:'GI_I66_FOCAL_HOSTING_REQUEST_V1',generation:5,sourceSha:target.sourceSha,changes:[...owner.screenBatchUnit]};
const observed={...target,previewBuildId:'12345678-1234-4234-8234-123456789abc',focalHosting:{requestDigest:pkg.digest(request)}};
const read=(t,r=request)=>obs.targetFrom({GI_ROLE_QA_TARGET:JSON.stringify(t)},r);
test('the observer accepts only the release that its own checkout requests',()=>{
  const t=read(observed);assert.equal(t.generation,5);
  assert.equal(obs.prefixOf(t),`i66/source-checkpoints/focal-hosting-package/${pkg.digest(request)}/runtime/${observed.previewBuildId}/`);
  assert.equal(obs.attestation(t,'preview',null,{}).requestDigest,pkg.digest(request));
  assert.throws(()=>read(observed,{...request,generation:6}));assert.throws(()=>read(observed,{...request,changes:request.changes.slice(1)}));
  assert.throws(()=>read({...observed,previewBuildId:'../x'}));assert.throws(()=>read({...observed,sourceSha:'9'.repeat(40)}));assert.throws(()=>read(observed,null));
});
