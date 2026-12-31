'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {execFileSync}=require('node:child_process');
const owner=require('./gravicentra-i6-6-cloud-build-preview.cjs'),pkg=require('./gravicentra-i6-6-cloud-build-package.cjs');
const {C,F,IMPORTS}=owner,copy=x=>structuredClone(x);
const packageId='12345678-1234-4234-8234-123456789035',executionId='22345678-1234-4234-8234-123456789035';
const start='2026-11-25T12:00:00.000Z',end='2026-11-25T12:05:00.000Z';
test('operator GCS read uses the private bucket, exact generation and binary output',async()=>{
  const data=Buffer.from([0,255,13,10]),file='i66/packages/unit/exact.tar.gz',gen='1795898767396418';
  const run=(program,args,options)=>{
    assert.equal(program,'gcloud');
    assert.deepEqual(args,['storage','cat','gs://'+C.bucket+'/'+file+'#'+gen,'--project='+C.projectId]);
    assert.equal(options.encoding,undefined);
    return data;
  };
  const io=await owner.cloudIo({},(name,generation)=>owner.operatorArtifactBytes(name,generation,run));
  assert.deepEqual(await io.bytes(file,gen),data);
  for(const name of ['gs://other/a','i66/a#1','i66/a*','i66/../a','i66//a','i66/./a']){
    assert.throws(()=>owner.operatorArtifactBytes(name,gen,()=>assert.fail()),/PINNED_OPERATOR_OBJECT/);
  }
  for(const v of ['','latest','-1','1#2',1]){
    assert.throws(()=>owner.operatorArtifactBytes(file,v,()=>assert.fail()),/PINNED_OPERATOR_GENERATION/);
  }
});
test('operator GCS read fails on a missing generation without reading the latest object',async()=>{
  let calls=0;
  const io=await owner.cloudIo({},(name,gen)=>owner.operatorArtifactBytes(name,gen,()=>{
    calls++;throw new Error('missing generation');
  }));
  await assert.rejects(async()=>io.bytes('i66/package.tar.gz','123'),/missing generation/);
  assert.equal(calls,1);
});
// All UUIDs/generations/times in this file are synthetic unit-test data. They
// cannot be used as provider execution receipts or operational authorization.
function packagePlan(){
  const workflow=fs.readFileSync(path.join(__dirname,'..',pkg.C.workflow)),blocks=pkg.workflowBlocks(workflow.toString('utf8'));
  return {schema:pkg.C.planSchema,provider:C.provider,scope:pkg.C.scope,repository:C.repository,branch:C.branch,projectId:C.projectId,projectNumber:C.projectNumber,region:C.region,serviceAccount:C.serviceAccount,bucket:C.bucket,
    mechanismSha:'a'.repeat(40),sourceSha:'b'.repeat(40),sourceTreeSha:'c'.repeat(40),requestVersion:35,transportBlob:'d'.repeat(40),manifestBlob:'e'.repeat(40),requestSha256:'f'.repeat(64),
    sourceQa:{headSha:'1'.repeat(40),runId:45548703476,guardRunId:45548703495},pins:Object.fromEntries([pkg.C.tool,pkg.C.test,pkg.C.branding,pkg.C.brandingTest].map(p=>[p,{blob:'2'.repeat(40),sha256:'3'.repeat(64)}])),workflowBlob:pkg.blob(workflow),workflowSha256:pkg.sha(workflow),builderBlob:'4'.repeat(40),blocks:Object.fromEntries(Object.entries(blocks).map(([k,v])=>[k,pkg.sha(v)])),unexecutedGithubBuild:{runId:45549464538,attempt:2},noDeploy:true,realBusinessWrites:0,fullI66ProductionAccepted:false};
}
function plan(){const pp=packagePlan();return {
  schema:C.planSchema,provider:C.provider,scope:C.scope,mode:C.mode,repository:C.repository,branch:C.branch,projectId:C.projectId,projectNumber:C.projectNumber,region:C.region,serviceAccount:C.serviceAccount,bucket:C.bucket,mechanismSha:'5'.repeat(40),sourceSha:pp.sourceSha,requestVersion:35,packagePlan:pp,packageBuildId:packageId,
  packageArtifact:{uri:'gs://'+C.bucket+'/'+pkg.artifactPrefix(pp,packageId)+pkg.F.archive,generation:'10000000000001',sha256:'6'.repeat(64),bytes:1024},
  rollover:{path:C.rollover,sha256:C.rolloverSha256,channelId:C.channel,origin:C.origin},imports:Object.fromEntries(Object.entries(IMPORTS).map(([name,e])=>[name,{uri:'gs://'+C.bucket+'/i66/imports/'+e.artifactId+'.zip',generation:'10000000000002',sha256:e.sha256,bytes:e.bytes}])),
  pins:Object.fromEntries([C.tool,C.test,C.readback,C.readbackTest,C.reuse,pkg.C.tool,pkg.C.test].map(p=>[p,{blob:'7'.repeat(40),sha256:'8'.repeat(64)}])),
  constraints:{builds:0,newChannels:0,deletedChannels:0,liveWrites:0,backendWrites:0,businessWrites:0,authRulesIamWrites:0,signedFunctionalPass:false,productionAccepted:false}};}
function build(p=plan()){
  const c=owner.configFor(p);return {...c,id:executionId,name:'projects/'+C.projectNumber+'/locations/'+C.region+'/builds/'+executionId,projectId:C.projectId,status:'SUCCESS',source:{gitSource:{url:C.repositoryUrl,revision:p.mechanismSha}},sourceProvenance:{resolvedGitSource:{url:C.repositoryUrl,revision:p.mechanismSha}},
    steps:c.steps.map(s=>({...s,status:'SUCCESS',timing:{startTime:start,endTime:'2026-11-25T12:04:00.000Z'}})),
    artifacts:{objects:{...c.artifacts.objects,location:c.artifacts.objects.location.replace('$BUILD_ID',executionId)}},results:{buildStepImages:['sha256:'+'9'.repeat(64)],numArtifacts:String(Object.keys(F).length),artifactManifest:'gs://'+C.bucket+'/'+owner.prefix(p,executionId)+'artifacts-'+executionId+'.json'},
    createTime:'2026-11-25T11:59:58.000Z',startTime:start,finishTime:end,logUrl:'https://console.cloud.google.com/cloud-build/builds;region='+C.region+'/'+executionId+'?project='+C.projectId};
}
function fixture(){
  const p=plan(),b=build(p),files=Object.fromEntries(Object.values(F).map(n=>[n,Buffer.from('synthetic '+n+'\n')]));
  const origins=[C.origin,'https://ays-orbit-360-lab.web.app','https://app.aysseguros.com'];
  const row=(origin,sourceSha)=>({origin,files:224,manifestSha256:'a'.repeat(64),marker:{sourceSha,buildId:'gi-i66-'+sourceSha.slice(0,12)+'-57f234755dc1'}});
  const before={schema:'GI_I66_CLOUD_BUILD_EXISTING_PREVIEW_BEFORE_V1',status:'PREPARED_READONLY_NOT_ACCEPTED',provider:C.provider,mode:C.mode,buildId:b.id,sourceSha:p.sourceSha,packageBuildId:p.packageBuildId,artifact:p.packageArtifact,channelId:C.channel,previewUrl:C.origin,rollover:p.rollover,providerReuseBasis:owner.reuseBasisRecord(),inventorySha256:'c'.repeat(64),
    backups:Object.fromEntries(['preview','live'].map(label=>[label,{gcs:p.imports[label],zipSha256:IMPORTS[label].sha256,tarSha256:'b'.repeat(64),manifestSha256:'a'.repeat(64)}])),
    readbacks:origins.map((origin,i)=>row(origin,i===0?'a06e5b692595a863a6c6f6b223d895d874abb90e':'65c825b2808a615ca4195bdde6689dbdbe3193b2')),
    previewWrites:0,liveWrites:0,backendWrites:0,businessWrites:0,authRulesIamWrites:0,channelDeletions:0,productAccepted:false,
    durablePreimages:Object.fromEntries(['before.json','historical-imports.json','inventory-before-fresh.json','inventory-before.json'].map(name=>[name,{uri:'gs://'+C.bucket+'/i66/preview-attempts/request-35/'+p.sourceSha+'/'+b.id+'/'+name,generation:'10000000000003',sha256:'d'.repeat(64),bytes:100}]))};
  const rb={schema:'GI_I66_PREVIEW_PACKAGE_READBACK_V1',status:'PASS',stage:'COMPLETE',sourceSha:p.sourceSha,executionProvider:C.provider,buildRunId:p.packageBuildId,artifactId:p.packageArtifact.uri+'#'+p.packageArtifact.generation,artifactDigest:'sha256:'+p.packageArtifact.sha256,previewUrl:C.origin,previewChannel:C.channel,verifiedFiles:224,files:Array.from({length:224},(_,i)=>({path:'synthetic-'+i,status:'PASS'})),live:[{status:'PASS',beforeSha256:'1',afterSha256:'1'},{status:'PASS',beforeSha256:'2',afterSha256:'2'}],appStartupAcceptance:false};
  files[F.before]=Buffer.from(JSON.stringify(before));files[F.readback]=Buffer.from(JSON.stringify(rb));
  const after={schema:'GI_I66_CLOUD_BUILD_EXISTING_PREVIEW_AFTER_V1',status:'EXACT_PREVIEW_REPLACEMENT_READBACK_PASS_NOT_FUNCTIONAL_ACCEPTANCE',provider:C.provider,executionBuildId:b.id,sourceSha:p.sourceSha,packageBuildId:p.packageBuildId,artifact:p.packageArtifact,channelId:C.channel,previewUrl:C.origin,hostingVersion:'sites/ays-orbit-360-lab/versions/synthetic35',providerReuseBasis:owner.reuseBasisRecord(),finalPredeployInventorySha256:'c'.repeat(64),inventoryComparison:{otherChannelsUnchanged:50,targetVersion:'sites/ays-orbit-360-lab/versions/synthetic35'},readbacks:[row(C.origin,p.sourceSha),...before.readbacks.slice(1)],packageReadbackSha256:pkg.sha(files[F.readback]),previewDeployments:1,newChannels:0,deletedChannels:0,liveWrites:0,backendWrites:0,businessWrites:0,authRulesIamWrites:0,signedFunctionalPass:false,productionAccepted:false};
  files[F.after]=Buffer.from(JSON.stringify(after));
  const proof={schema:C.proofSchema,provider:C.provider,scope:C.scope,status:'EXACT_EXISTING_PREVIEW_READBACK_PASS_SIGNED_QA_PENDING',executionBuildId:b.id,sourceSha:p.sourceSha,requestVersion:p.requestVersion,mechanismSha:p.mechanismSha,planSha256:pkg.digest(p),packageBuildId:p.packageBuildId,artifact:p.packageArtifact,channelId:C.channel,previewUrl:C.origin,hostingVersion:after.hostingVersion,
    claim:{bucket:C.bucket,name:owner.lockName(p),generation:'10000000000004'},checks:{mechanism:{status:'PASS',exitCode:0,startedAt:start,endedAt:'2026-11-25T12:01:00.000Z'},deploy:{status:'PASS',exitCode:0,startedAt:'2026-11-25T12:02:00.000Z',endedAt:'2026-11-25T12:03:00.000Z'}},fileHashes:{},previewFiles:224,dualLiveFiles:[224,224],otherChannelsUnchanged:50,constraints:p.constraints};
  const objects={};
  function sync(){for(const [name,value] of [[F.before,before],[F.after,after],[F.readback,rb]])files[name]=Buffer.from(JSON.stringify(value));after.packageReadbackSha256=pkg.sha(files[F.readback]);files[F.after]=Buffer.from(JSON.stringify(after));proof.fileHashes=Object.fromEntries(Object.values(F).filter(n=>n!==F.proof).map(n=>[n,pkg.sha(files[n])]));files[F.proof]=Buffer.from(JSON.stringify(proof));for(const [name,data] of Object.entries(files))objects[name]={bucket:C.bucket,name:owner.prefix(p,b.id)+name,generation:'10000000000005',size:String(data.length),timeCreated:'2026-11-25T12:04:30.000Z'};}
  sync();return {p,b,proof,before,after,rb,files,objects,sync};
}
test('explicit plan reuses one channel and immutable package without build or LIVE grants',()=>{const p=plan();assert.equal(owner.validatePlan(p),p);const c=owner.configFor(p);assert.equal(c.steps.length,1);assert.equal(c.steps[0].id,C.stepId);assert.equal(c.options.machineType,'E2_STANDARD_2');assert.ok(!JSON.stringify(c).includes('GITHUB_ACTIONS'));for(const k of Object.keys(c.substitutions))assert.ok(c.steps[0].env.some(s=>s.includes('$'+k)));});
for(const [label,change] of [
  ['new channel',p=>p.rollover.channelId='gi-i66-rc-123'],['fabricated quota event',p=>p.mode='HTTP_429_ASSUMED'],['new build authority',p=>p.constraints.builds=1],['LIVE permission',p=>p.constraints.liveWrites=1],['deleted channel',p=>p.constraints.deletedChannels=1],['future request',p=>p.requestVersion=36],['package source mismatch',p=>p.sourceSha='f'.repeat(40)],['missing previous backup',p=>delete p.imports.preview],['old inventory artifact',p=>p.imports.inventory.sha256='f'.repeat(64)],['wrong bucket',p=>p.packageArtifact.uri=p.packageArtifact.uri.replace(C.bucket,'other')],['unversioned object',p=>delete p.packageArtifact.generation],['missing test pin',p=>delete p.pins[C.test]],['extra test allowance',p=>p.pins['unknown.cjs']={blob:'a'.repeat(40),sha256:'b'.repeat(64)}],['signed UAT overclaim',p=>p.constraints.signedFunctionalPass=true],['other principal',p=>p.serviceAccount='unknown@serviceaccount.com']
])test('closed Preview plan rejects '+label,()=>{const p=plan();change(p);assert.throws(()=>owner.validatePlan(p));});
test('Cloud artifact identity is a real UUID plus exact GCS object generation',()=>{const p=plan(),a=owner.artifactIdentity(p.sourceSha,p.packageBuildId,p.packageArtifact.uri+'#'+p.packageArtifact.generation,'sha256:'+p.packageArtifact.sha256);assert.equal(a.provider,C.provider);assert.equal(a.requestVersion,35);assert.equal(a.generation,p.packageArtifact.generation);});
for(const [label,args] of [['numeric run',p=>[p.sourceSha,45549464538,p.packageArtifact.uri+'#1','sha256:'+p.packageArtifact.sha256]],['numeric artifact',p=>[p.sourceSha,p.packageBuildId,14987684993,'sha256:'+p.packageArtifact.sha256]],['wrong source',p=>['f'.repeat(40),p.packageBuildId,p.packageArtifact.uri+'#1','sha256:'+p.packageArtifact.sha256]],['no generation',p=>[p.sourceSha,p.packageBuildId,p.packageArtifact.uri,'sha256:'+p.packageArtifact.sha256]],['wrong extension',p=>[p.sourceSha,p.packageBuildId,p.packageArtifact.uri.replace('.tar.gz','.zip')+'#1','sha256:'+p.packageArtifact.sha256]]])test('artifact identity rejects '+label,()=>assert.throws(()=>owner.artifactIdentity(...args(plan()))));
test('native execution proof needs a completed actual step, source and image digest',()=>{const p=plan(),b=build(p);assert.equal(owner.validateBuild(p,b),b);const w=copy(b);w.status='WORKING';delete w.results;delete w.steps[0].status;assert.equal(owner.validateBuild(p,w,{finished:false}),w);assert.throws(()=>owner.validateBuild(p,w));});
for(const [label,change] of [['phase-only success',b=>b.steps=[]],['skipped step',b=>b.steps[0].status='SKIPPED'],['ignored failure',b=>b.steps[0].allowFailure=true],['extra step',b=>b.steps.push(copy(b.steps[0]))],['changed image',b=>b.steps[0].name='node:latest'],['other mechanism',b=>b.source.gitSource.revision='f'.repeat(40)],['global env override',b=>b.options.env=['NODE_OPTIONS=x']],['global volume',b=>b.options.volumes=[{name:'x',path:'/workspace'}]],['secret export',b=>b.availableSecrets={}],['different service account',b=>b.serviceAccount='projects/x/serviceAccounts/other'],['no image digest',b=>b.results.buildStepImages=['node:22']],['zero artifacts',b=>b.results.numArtifacts=0],['post-build step time',b=>b.steps[0].timing.endTime='2026-11-26T12:00:00Z'],['extra artifact publisher',b=>b.artifacts.images=['other']]])test('provider boundary rejects '+label,()=>{const p=plan(),b=build(p);change(b);assert.throws(()=>owner.validateBuild(p,b));});
test('all before/after package, manifests and private provider objects bind one exact Preview',()=>{const f=fixture();const r=owner.validateProof(f.p,f.b,f.files,f.objects);assert.equal(r.proof.status,'EXACT_EXISTING_PREVIEW_READBACK_PASS_SIGNED_QA_PENDING');assert.equal(r.after.productionAccepted,false);});
for(const [label,change] of [
  ['lost backup',f=>delete f.before.backups.live],['no durable inventory',f=>delete f.before.durablePreimages['inventory-before.json']],['wrong retained generation',f=>f.before.durablePreimages['before.json'].generation=''],['other retained UUID',f=>f.before.durablePreimages['before.json'].uri=f.before.durablePreimages['before.json'].uri.replace(executionId,packageId)],
  ['wrong package source',f=>f.proof.sourceSha='f'.repeat(40)],['old package ID',f=>f.proof.packageBuildId='32345678-1234-4234-8234-123456789035'],['rebuild digest',f=>f.proof.artifact={...f.proof.artifact,sha256:'e'.repeat(64)}],['one LIVE not read',f=>f.proof.dualLiveFiles=[224]],['partial Preview',f=>f.rb.verifiedFiles=223],['missed file',f=>f.rb.files.pop()],['failed file',f=>f.rb.files[0].status='HOLD'],['LIVE drift',f=>f.rb.live[1].afterSha256='wrong'],['changed channel',f=>f.after.channelId='gi-i66-rc-7'],['backend deployment',f=>f.after.backendWrites=1],['deleted channel',f=>f.after.deletedChannels=1],['new slot',f=>f.after.newChannels=1],['other channel drift',f=>f.after.inventoryComparison.otherChannelsUnchanged=49],['same old Hosting version',f=>{f.after.hostingVersion='sites/ays-orbit-360-lab/versions/f5d719cc833e26f8';f.after.inventoryComparison.targetVersion=f.after.hostingVersion;f.proof.hostingVersion=f.after.hostingVersion;}],['signed acceptance overclaim',f=>f.after.signedFunctionalPass=true],['missing deploy gate',f=>delete f.proof.checks.deploy],['deploy not executed',f=>f.proof.checks.deploy.status='SKIPPED'],['failing mechanism test',f=>f.proof.checks.mechanism.exitCode=1],['stale test proof',f=>f.proof.checks.mechanism.startedAt='2026-11-24T12:00:00Z']
])test('causal gate rejects '+label,()=>{const f=fixture();change(f);f.sync();assert.throws(()=>owner.validateProof(f.p,f.b,f.files,f.objects));});
test('provider objects overwritten after the actual Build window are rejected',()=>{const f=fixture();f.objects[F.before].timeCreated='2026-11-25T12:06:00Z';assert.throws(()=>owner.validateProof(f.p,f.b,f.files,f.objects),/ARTIFACT_FROM_CURRENT_BUILD/);});
test('overwrite gate requires durable before-state and the one provider claim first',()=>{
  const f=fixture(),claim={bucket:C.bucket,name:owner.lockName(f.p),generation:'10000000000004'};
  assert.equal(owner.assertOverwriteReady(f.p,f.before,claim),true);
  for(const change of [x=>delete x.before.durablePreimages,x=>x.before.readbacks.pop(),x=>x.before.readbacks[0].files=223,x=>x.before.artifact={...x.before.artifact,sha256:'e'.repeat(64)},x=>x.claim.generation='',x=>x.claim.name='other',x=>x.before.channelId='new']){
    const next={before:copy(f.before),claim:copy(claim)};change(next);assert.throws(()=>owner.assertOverwriteReady(f.p,next.before,next.claim));
  }
});
test('final predeploy gate checks branch then fresh inventory and refuses post-retention drift',()=>{
  const calls=[],raw={result:['synthetic raw observed inventory']};let saved;
  const options={branchGuard:()=>{calls.push('branch');return 'actual-head';},inventory:()=>{calls.push('inventory');return raw;},save:x=>{calls.push('save');saved=x;},validate:x=>{calls.push('validate');assert.equal(x,raw);throw Error('I66_CLOUD_PREVIEW_POST_RETENTION_PREIMAGE_DRIFT');},deploy:()=>{calls.push('deploy');}};
  assert.throws(()=>owner.finalPredeployGate(options),/POST_RETENTION_PREIMAGE_DRIFT/);assert.deepEqual(calls,['branch','inventory','save','validate']);assert.equal(saved,raw);
  calls.length=0;options.validate=x=>{calls.push('validate');return 'synthetic-test-basis';};options.deploy=()=>{calls.push('deploy');return 'synthetic-test-deploy';};
  const result=owner.finalPredeployGate(options);assert.deepEqual(calls,['branch','inventory','save','validate','deploy']);assert.equal(result.deployment,'synthetic-test-deploy');
});
test('missing or fabricated 429 reuse basis is rejected without accepting legacy gate execution',()=>{
  for(const change of [f=>delete f.before.providerReuseBasis,f=>f.before.providerReuseBasis.observedNewChannelHttp429ThisExecution=true,f=>f.before.providerReuseBasis.legacyHttp429GuardExecuted=true,f=>f.after.providerReuseBasis.newChannelCapacityClaimed=true,f=>f.after.finalPredeployInventorySha256='e'.repeat(64)]){
    const f=fixture();change(f);f.sync();assert.throws(()=>owner.validateProof(f.p,f.b,f.files,f.objects));
  }
});
test('explicit existing-channel basis rejects a smaller or merely counted unpinned inventory',()=>{
  const p=plan(),a=JSON.parse(fs.readFileSync(path.join(__dirname,'..',C.rollover),'utf8'));
  const rows=[{name:'sites/'+C.projectId+'/channels/live'},...Array.from({length:50},(_,i)=>({name:'sites/'+C.projectId+'/channels/'+(i===0?C.channel:'synthetic-'+i)}))];
  assert.throws(()=>owner.providerReuseBasis(p,a,{status:'success',result:rows.slice(0,50)}),/EXACT_FIFTY_PREVIEW_BOUNDARY/);
  assert.throws(()=>owner.providerReuseBasis(p,a,{status:'success',result:rows}),/AUTHORIZED_INVENTORY_DRIFT/);
  const other=copy(a);other.channel.id='gi-i66-rc-999';assert.throws(()=>owner.providerReuseBasis(p,other,{status:'success',result:rows}),/REUSE_BASIS_CHANNEL/);
});
test('deploy boundary keeps exact existing target and parses stdout separately from warnings',()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'gi-preview-cli-'));try{
    const cli=path.join(dir,'fake-firebase.cjs');fs.writeFileSync(cli,'const a=require("node:assert/strict");a.deepEqual(process.argv.slice(2),'+JSON.stringify(['hosting:channel:deploy',C.channel,'--config','synthetic-config.json','--project',C.projectId,'--expires','7d','--non-interactive','--json'])+');console.error("synthetic warning");console.log(JSON.stringify({status:"success",result:{}}));');
    const result=owner.deployExisting(cli,'synthetic-config.json',dir,process.env,path.join(dir,'deploy.log'));assert.equal(result.exitCode,0);assert.equal(result.status,'PASS');assert.ok(fs.readFileSync(path.join(dir,'deploy.log'),'utf8').includes('synthetic warning'));
  }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
test('failed deploy never becomes PASS and preserves its actual child exit',()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'gi-preview-cli-hold-'));try{
    const cli=path.join(dir,'fake-firebase.cjs');fs.writeFileSync(cli,'console.error("synthetic denied operation");process.exit(7);');
    assert.throws(()=>owner.deployExisting(cli,'synthetic-config.json',dir,process.env,path.join(dir,'deploy.log')),e=>e.exitCode===7&&e.message==='I66_CLOUD_PREVIEW_DEPLOY_FAILED');assert.ok(fs.readFileSync(path.join(dir,'deploy.log'),'utf8').includes('synthetic denied operation'));
  }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
test('native execution log binds exact package/source/Hosting version once',()=>{const f=fixture(),marker={executionBuildId:f.b.id,packageBuildId:f.p.packageBuildId,sourceSha:f.p.sourceSha,archiveSha256:f.p.packageArtifact.sha256,hostingVersion:f.proof.hostingVersion,scope:C.scope};const line='I66_CLOUD_BUILD_EXISTING_PREVIEW_READY_FOR_PROVIDER_RETENTION '+JSON.stringify(marker)+'\n';assert.equal(owner.validateExecutionLog(f.p,f.b,f.proof,Buffer.from(line)),true);assert.throws(()=>owner.validateExecutionLog(f.p,f.b,f.proof,Buffer.from(line+line)));marker.archiveSha256='f'.repeat(64);assert.throws(()=>owner.validateExecutionLog(f.p,f.b,f.proof,Buffer.from('I66_CLOUD_BUILD_EXISTING_PREVIEW_READY_FOR_PROVIDER_RETENTION '+JSON.stringify(marker))));});
test('existing V7 authority and manifest validators are reused with their sealed constraints',()=>{
  const text=fs.readFileSync(path.join(__dirname,'..',C.rollover),'utf8');assert.equal(pkg.sha(text),C.rolloverSha256);const a=JSON.parse(text);assert.equal(a.constraints.onlyWhenNewChannelQuotaIsExhausted,true);assert.equal(a.successorRequirements.noNewChannelOrGarbageCollectionAuthority,true);
  const source=fs.readFileSync(path.join(__dirname,C.tool.split('/').at(-1)),'utf8');assert.ok(source.includes('reuse.validateChannels(control,receiptText,initial)'));assert.ok(source.includes('reuse.validateAfterInventories(initial,first,final,authorization)'));assert.ok(!source.includes('hosting:channel:create'));assert.ok(!source.includes('hosting:channel:delete'));assert.ok(!source.includes('hosting:clone'));
});
test('archive extraction rejects symlinks before extracting any candidate bytes',()=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'gi-preview-archive-'));try{const input=path.join(root,'input'),out=path.join(root,'out');fs.mkdirSync(input);fs.mkdirSync(out);fs.mkdirSync(path.join(input,'bundle'));fs.mkdirSync(path.join(input,'evidence'));
    for(let i=0;i<224;i++)fs.writeFileSync(path.join(input,'bundle','x'+i+'.js'),'test');fs.symlinkSync('/tmp',path.join(input,'bundle','escape'));const tar=path.join(root,'unsafe.tar.gz');execFileSync('tar',['-czf',tar,'-C',input,'bundle','evidence']);assert.throws(()=>owner.safeUnpack(tar,out),/NO_ARCHIVE_LINKS/);assert.deepEqual(fs.readdirSync(out),[]);
  }finally{fs.rmSync(root,{recursive:true,force:true});}
});

function scopedPreviewFixture(){
  const source='1'.repeat(40),mechanism='2'.repeat(40),compositionTree='3'.repeat(40);
  const request={schema:'GI_I66_FOCAL_HOSTING_REQUEST_V1',scope:'HOSTING_ONLY',sourceSha:source,generation:4};
  const requestDigest=pkg.digest(request),baselineVersion='sites/'+C.projectId+'/versions/previous';
  const pp={schema:'GI_I66_FOCAL_HOSTING_PACKAGE_V1',sourceSha:source,sourceTreeSha:'4'.repeat(40),compositionTree,
    mechanismSha:mechanism,request,requestDigest,requestVersion:4,baseline:{hostingVersion:baselineVersion,files:224}};
  const channel='gi-i66-e4-'+requestDigest.slice(0,12),id='aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
  const p={schema:owner.focalPreviewSchema,provider:C.provider,scope:'HOSTING_PREVIEW_ONLY',mechanismSha:mechanism,sourceSha:source,
    requestVersion:4,packagePlan:pp,packageBuildId:id,channel,packageArtifact:{uri:'gs://'+C.bucket+'/i66/packages/focal-hosting/'+requestDigest+'/'+source+'/'+id+'/'+pkg.F.archive,generation:'10',sha256:'7'.repeat(64),bytes:1024}};
  const row=(id,version,url)=>({name:'sites/'+C.projectId+'/channels/'+id,url,release:{version:{name:'sites/'+C.projectId+'/versions/'+version}}});
  const before={channels:[row('live','previous','https://'+C.projectId+'.web.app'),row(C.channel,'protected',C.origin)]};
  const origin='https://'+C.projectId+'--'+channel+'-abc.web.app';
  const next=row(channel,'next',origin),after={channels:[...structuredClone(before.channels),next]};
  const b={id:'eeeeeeee-dddd-4ccc-8bbb-aaaaaaaaaaaa'};
  const proof={schema:'GI_I66_FOCAL_HOSTING_PREVIEW_PROOF_V1',executionBuildId:b.id,packageBuildId:id,planDigest:pkg.digest(p),
    requestDigest,compositionTree,packageArtifact:p.packageArtifact,origin,hostingVersion:next.release.version.name,buildId:'gi-focal-fixture',
    siteManifestSha256:'8'.repeat(64),scope:p.scope,claimBuildId:b.id,claim:{uri:'gs://'+C.bucket+'/'+owner.lockName(p),generation:'20',sha256:'9'.repeat(64),bytes:120}};
  const read={origin,files:224,manifestSha256:proof.siteManifestSha256,marker:{sourceSha:source,buildId:proof.buildId}};
  return {p,b,before,after,proof,read};
}
test('native focal Preview uses a dedicated artifact, claim, channel and provider proof',()=>{
  const {p,b,before,after,proof,read}=scopedPreviewFixture();
  const cfg=owner.configFor(p);
  assert.deepEqual(cfg.tags,['i66-focal-hosting-preview','i66-focal-e4']);
  assert.ok(!JSON.stringify(cfg).includes('request-35/'));
  assert.match(cfg.artifacts.objects.location,/preview\/focal-hosting\//);
  assert.equal(owner.checkFocalProof(p,b,proof,before,after,read),proof);
});
for(const [name,modify] of Object.entries({
  'request35 channel':x=>x.p.channel=C.channel,
  'request35 archive':x=>x.p.packageArtifact.uri=x.p.packageArtifact.uri.replace('focal-hosting/'+x.p.packagePlan.requestDigest,'request-35'),
  'drifting LIVE predecessor':x=>x.before.channels[0].release.version.name+='foreign',
  'a protected channel change':x=>x.after.channels[1].expireTime='changed',
  'a pre-existing focal channel without ownership':x=>x.before.channels.push(x.after.channels[2]),
  'an incomplete provider inventory':x=>x.before.nextPageToken='more',
  'a substituted preview host':x=>{x.after.channels[2].url=x.read.origin=x.proof.origin=C.origin;},
  'a different package generation':x=>x.proof.packageArtifact={...x.p.packageArtifact,generation:'11'},
  'a missing served file':x=>x.read.files--,
  'a foreign claim':x=>x.proof.claim.uri=x.proof.claim.uri.replace('focal-hosting','request-35')
}))test('focal Preview rejects '+name,()=>{
  const x=scopedPreviewFixture();modify(x);
  assert.throws(()=>{owner.validatePlan(x.p);owner.checkFocalProof(x.p,x.b,x.proof,x.before,x.after,x.read);});
});
test('an uncertain focal Preview reuses physical bytes or reserves one identical retry only after a terminal failure',()=>{
  const {p,b,before,after}=scopedPreviewFixture();
  const claim={schema:'GI_I66_FOCAL_PREVIEW_CLAIM_V1',planDigest:pkg.digest(p),buildId:b.id,
    requestDigest:p.packagePlan.requestDigest,channel:p.channel,packageBuildId:p.packageBuildId,packageArtifact:p.packageArtifact,before};
  const ended={id:b.id,status:'FAILURE',finishTime:'2026-11-27T12:10:00Z'};
  const dry=(raw,original=ended,log='worker terminated before creating the channel',sealed=claim)=>
    owner.focalRecoveryAction(p,sealed,owner.focalInventory(p,raw),original,log);
  assert.equal(dry(after),'READBACK_EXISTING');assert.equal(dry(before),'RESERVE_IDENTICAL_RETRY');
  assert.throws(()=>dry(before,{...ended,status:'WORKING'}),/TERMINAL_ORIGINAL/);
  assert.throws(()=>dry(before,{...ended,status:'SUCCESS'}),/TERMINAL_ORIGINAL/);
  assert.throws(()=>dry(before,ended,'HTTP Error: 429, channel quota'),/QUOTA/);
  assert.throws(()=>dry(after,ended,'',{...claim,buildId:'different'}),/ORIGINAL_BUILD/);
  const partial=structuredClone(after);delete partial.channels[2].release;
  assert.throws(()=>dry(partial),/PARTIAL_CHANNEL/);
});

test('focal protected origin selects the real runtime Preview transport and preserves the earlier claim',()=>{
  const f=scopedPreviewFixture(), old=f.p;
  const p={...old,schema:owner.protectedPreviewSchema,channel:old.channel.replace('gi-i66-','gi-i66-rc-'),
    previousPreview:{buildId:f.b.id,mechanismSha:old.mechanismSha,proofDigest:pkg.digest(f.proof),version:f.proof.hostingVersion}};
  owner.validatePlan(p);
  assert.notEqual(owner.lockName(p),owner.lockName(old));
  assert.deepEqual(p.packageArtifact,old.packageArtifact);
  const runtime=fs.readFileSync(path.join(__dirname,'../orbit360-platform/core/product-runtime-browser-providers-p0.js'),'utf8');
  function mode(channel){
    const w={Orbit:{},location:{hostname:C.projectId+'--'+channel+'-abc.web.app'}};
    require('node:vm').runInNewContext(runtime,{window:w,Orbit:w.Orbit});
    return [w.Orbit.productRuntimeBrowserProvidersP0.protectedHostMode(),w.Orbit.productRuntimeBrowserProvidersP0.isI66PreviewHost()];
  }
  assert.deepEqual(mode(old.channel),['',false]);
  assert.deepEqual(mode(p.channel),['preview',true]);
  assert.ok(owner.focalInventory(p,f.after).others.some(r=>r.id===old.channel));
  assert.throws(()=>owner.focalInventory(p,f.before),/PRIOR_CHANNEL_PREIMAGE/);
  assert.throws(()=>owner.focalInventory({...p,previousPreview:null},f.after),/PRIOR_CHANNEL_PREIMAGE/);
  assert.throws(()=>owner.validatePlan({...p,channel:old.channel}),/FOCAL_CHANNEL/);
  assert.throws(()=>owner.validatePlan({...p,channel:C.channel}),/FOCAL_CHANNEL/);
  assert.throws(()=>owner.validatePlan({...p,previousPreview:{...p.previousPreview,proofDigest:'bad'}}),/FOCAL_PRIOR_PROOF/);
});

function successionFixture(){
  const f=scopedPreviewFixture(),proofSha='6'.repeat(64),origin=f.proof.origin.replace('-abc.','-def.');
  const channel={...f.after.channels[2],url:origin,expireTime:'2027-01-07T21:34:10Z',release:{...f.after.channels[2].release,name:'sites/'+C.projectId+'/channels/'+f.p.channel+'/releases/2'}};
  const record={schema:'GI_I66_FOCAL_PREVIEW_ORIGIN_SUCCESSION_V1',requestDigest:f.p.packagePlan.requestDigest,packageBuildId:f.p.packageBuildId,
    previewBuildId:f.b.id,proofSha256:proofSha,channel:f.p.channel,hostingVersion:f.proof.hostingVersion,liveHostingVersion:f.p.packagePlan.baseline.hostingVersion,
    priorOrigin:f.proof.origin,origin,release:channel.release.name,expireTime:channel.expireTime,files:224,siteManifestSha256:f.proof.siteManifestSha256};
  return {...f,proofSha,channel,record,now:Date.parse('2027-01-01T00:00:00Z')};
}
test('a recreated focal channel succeeds the retained origin only through its exact sealed record',()=>{
  const x=successionFixture();
  assert.equal(owner.focalOriginSuccession(x.p,x.proof,x.proofSha,x.channel,x.record,x.now),x.record.origin);
});
for(const [name,modify] of Object.entries({
  'another request':x=>x.record.requestDigest='0'.repeat(64),
  'another retained proof':x=>x.proofSha='5'.repeat(64),
  'another prior origin':x=>x.record.priorOrigin=x.record.priorOrigin.replace('-abc.','-xyz.'),
  'another Hosting version':x=>x.channel.release.version={name:x.channel.release.version.name+'x'},
  'a later release on the same channel':x=>x.channel.release.name+='9',
  'an unrecorded provider host':x=>x.channel.url=x.channel.url.replace('-def.','-ghi.'),
  'a foreign host':x=>{x.record.origin=x.channel.url='https://app.aysseguros.com';},
  'a missing file count':x=>x.record.files--,
  'an extended channel lifetime':x=>x.channel.expireTime='2028-01-01T00:00:00Z',
  'an expired channel':x=>x.now=Date.parse('2027-01-08T00:00:00Z'),
  'an absent channel':x=>x.channel=undefined
}))test('focal origin succession rejects '+name,()=>{
  const x=successionFixture();modify(x);
  assert.throws(()=>owner.focalOriginSuccession(x.p,x.proof,x.proofSha,x.channel,x.record,x.now));
});
test('focal origin succession records stay sealed and unlisted requests keep the original origin guard',()=>{
  const x=successionFixture();
  assert.throws(()=>owner.sealedOriginSuccession(x.p),/FOCAL_INDEPENDENT_ORIGIN/);
  for(const ref of owner.FOCAL_ORIGIN_SUCCESSIONS)assert.equal(pkg.sha(fs.readFileSync(path.join(__dirname,'..',ref.path))),ref.sha256);
});
