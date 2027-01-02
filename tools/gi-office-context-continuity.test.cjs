'use strict';
const test=require('node:test'), assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const ref={tenantId:'synthetic-tenant',aseguradoraId:'insurer-fixture',pais:'GT',sourceHash:'a'.repeat(64),fileRef:'synthetic-file-ref-0123456789',documentId:'fixture-document',fileName:'fixture.xlsx'};
const rev='2.000000000', fingerprint='b'.repeat(64);
async function scenario(change,phase="finalize"){
  const user={uid:'synthetic-owner',tenantId:ref.tenantId,roles:['Admin'],countries:['GT'],status:'active',productReadOnly:true};
  const cfg={tenantHint:ref.tenantId};
  const Orbit={session:{rol:()=> 'Admin'},auth:{productUser:user},secureResources:{registerDocumentProvider(){}}};
  let calls=0;
  Orbit.productRuntimeBrowserProvidersP0={callFunction:async(name,payload,region)=>{
    ++calls; assert.equal(region,'us-central1');
    if(name.endsWith('Read')){
      if(phase==='prepare'){await Promise.resolve();change(user,cfg);}
      return {ok:true,code:'BOUND_FILE_REVIEW_ONLY',persistent:false,writeAllowed:false,revision:rev,fingerprint};
    }
    assert.equal(name,'orbit360DocumentDriveFinalize');
    assert.equal(payload.officeSourceReview.confirmation.uid,'synthetic-owner');
    await Promise.resolve();
    change(user,cfg);
    return {ok:true,code:'BOUND_SOURCE_CONFIRMED',requestId:payload.officeSourceReview.confirmation.requestId,persistent:true,canonicalReadback:true,writeAllowed:false};
  }};
  const ctx=vm.createContext({Orbit,window:{Orbit,__ORBIT360_PRODUCT_PUBLIC_CONFIG__:cfg},location:{hostname:'fixture.invalid'},document:{addEventListener(){}},setTimeout(){}});
  for(const file of ['document-source-contract-p04','product-drive-document-provider-p0','document-intelligence-router-p08'])vm.runInContext(fs.readFileSync(path.join(__dirname,'../orbit360-platform/core',file+'.js'),'utf8'),ctx);
  const router=Orbit.documentIntelligenceRouterP08, proposal=await router.prepareBoundSource(ref);
  if(phase==='prepare'){assert.equal(calls,1);return proposal;}
  assert.equal(proposal.ok,true,'fixture must prepare successfully');
  if(phase==='before'){change(user,cfg);}
  const out=await router.confirmBoundSource(proposal,{fingerprint,revision:rev,confirmed:true,reason:'synthetic fixture only',requestId:'residual-context-00001'});
  assert.equal(calls,phase==='before'?1:2,'no extra dispatch or retry');
  return out;
}
for(const [name,change] of [
 ['identity changes in-place while awaiting confirmation',u=>u.uid='other-synthetic-owner'],
 ['tenant context changes during confirmation',(_u,c)=>c.tenantHint='other-synthetic-tenant'],
 ['country scope removed while awaiting confirmation',u=>u.countries=[]],
 ['active role no longer assigned during confirmation',u=>u.roles=[]],
 ['read-only product boundary changes during confirmation',u=>u.productReadOnly=false],
]) test(name,async()=>{const result=await scenario(change); assert.equal(result.ok,false);assert.equal(result.code,'RECONCILE_BEFORE_RETRY')});

for(const [name,change] of [
 ['prepare loses assigned role',u=>u.roles=[]],
 ['prepare loses allowed country',u=>u.countries=[]],
 ['prepare loses product boundary',u=>u.productReadOnly=false],
]) test(name,async()=>{const result=await scenario(change,'prepare');assert.equal(result.ok,false);assert.equal(result.writeAllowed,false)});
test('confirm has lost assigned role before dispatch',async()=>{const result=await scenario(u=>u.roles=[],'before');assert.equal(result.ok,false);assert.equal(result.writeAllowed,false)});
test('unchanged context preserves authenticated readback contract',async()=>{const result=await scenario(()=>{});assert.equal(result.ok,true);assert.equal(result.canonicalReadback,true);assert.equal(result.persistent,true)});

// Additional cases for the accumulated P09b bridge. No parser, Drive or user data
// are exercised here; the fixture models the authenticated callable receipt only.
async function parserScenario(change,phase='during'){
  const user={uid:'synthetic-owner',tenantId:ref.tenantId,roles:['Admin'],countries:['GT'],status:'active',productReadOnly:true};
  const cfg={tenantHint:ref.tenantId};
  const Orbit={session:{rol:()=> 'Admin'},auth:{productUser:user},secureResources:{registerDocumentProvider(){}}};
  const parserStatus={connected:true,version:'gi-office-p04-p07b-bound-20261225.1',deterministic:true,externalAi:false,tasks:['pdf_manifest']};
  let calls=0,proposal;
  Orbit.productRuntimeBrowserProvidersP0={callFunction:async(name,payload,region)=>{
    ++calls;assert.equal(region,'us-central1');assert.equal(name,'orbit360DocumentDriveRead');
    if(!payload.officeSourceReview.extraction)return {ok:true,code:'BOUND_FILE_REVIEW_ONLY',persistent:false,writeAllowed:false,revision:rev,fingerprint,parserStatus};
    assert.equal(payload.officeSourceReview.extraction.task,'pdf_manifest');
    await Promise.resolve();
    if(phase==='during')change(user,cfg,proposal);
    return {ok:true,code:'BOUND_DOCUMENT_MANIFEST_ONLY',persistent:false,writeAllowed:false,manifest:{...ref,pageCount:1}};
  }};
  const ctx=vm.createContext({Orbit,window:{Orbit,__ORBIT360_PRODUCT_PUBLIC_CONFIG__:cfg},location:{hostname:'fixture.invalid'},document:{addEventListener(){}},setTimeout(){}});
  for(const file of ['document-source-contract-p04','product-drive-document-provider-p0','document-intelligence-router-p08'])vm.runInContext(fs.readFileSync(path.join(__dirname,'../orbit360-platform/core',file+'.js'),'utf8'),ctx);
  proposal=await Orbit.documentIntelligenceRouterP08.prepareBoundSource(ref);assert.equal(proposal.ok,true);
  const bridge=Orbit.productDriveDocumentProviderP0.officeParserBridge(proposal);
  if(phase==='before')change(user,cfg,proposal);
  const status=await bridge.status();
  const read={...ref,reviewFingerprint:fingerprint,reviewRevision:rev};
  if(phase==='before'){
    assert.equal(status.connected,false);
    await assert.rejects(bridge.execute('pdf_manifest',read),/EXTRACTION_SCOPE/);
    assert.equal(calls,1);
    return;
  }
  assert.equal(status.connected,true);
  if(phase==='stable'){
    assert.equal((await bridge.execute('pdf_manifest',read)).pageCount,1);
  }else{
    await assert.rejects(bridge.execute('pdf_manifest',read),/EXTRACTION_SCOPE/);
  }
  assert.equal(calls,2);
}
test('P09 continuity: lost assigned role before extraction does not call provider',()=>parserScenario(u=>u.roles=[],'before'));
test('P09 continuity: different user tenant before extraction does not call provider',()=>parserScenario(u=>u.tenantId='other-tenant','before'));
test('P09 continuity: lost assigned role during extraction cannot publish manifest',()=>parserScenario(u=>u.roles=[]));
test('P09 continuity: changed member tenant during extraction cannot publish manifest',()=>parserScenario(u=>u.tenantId='other-tenant'));
test('P09 continuity: in-place identity and proposal mutation cannot publish manifest',()=>parserScenario((u,_c,p)=>{u.uid='other-user';p.uid='other-user';}));
test('P09 continuity: stable context retains original extraction result',()=>parserScenario(()=>{},'stable'));
