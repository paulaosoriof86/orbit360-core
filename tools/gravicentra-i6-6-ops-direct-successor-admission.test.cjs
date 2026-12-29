'use strict';
// Offline admission contracts. The accepted35 identity and provider responses
// below are synthetic fixtures, never a statement that request35 was executed.
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),crypto=require('node:crypto');
const {execFileSync}=require('node:child_process'),{createRequire}=require('node:module');
const ownerPath='tools/gravicentra-i6-6-frontend-preview-authority.cjs';
const owner=require('./gravicentra-i6-6-frontend-preview-authority.cjs');
const release=require('./gravicentra-i6-6-operational-release-candidate.cjs');
const make=require('./gravicentra-i66-make-release-scope.cjs');
const dir='artifacts/orbit360-recovery/release-control/';
const transportPath=dir+'I6_6_RELEASE_TRANSPORT_CONTROL_20261110.json';
const manifestPath=dir+'I6_6_APPROVED_PRODUCT_DELTA_MANIFEST_20261110.json';
const cpPath=dir+'CONTROL_PLANE.json',statePath='orbit360-platform/docs/recovery/orbit360-recovery-state-v1.json';
const source35='16e3a70baf4e31ef8453173990f32a398c65e59b';
const cache=new Map(),git=(...args)=>{
  const key=JSON.stringify(args);if(!cache.has(key))cache.set(key,execFileSync('git',args,{encoding:'utf8'}));return cache.get(key);
};
const sha=value=>crypto.createHash('sha256').update(value).digest('hex');
const blob=value=>crypto.createHash('sha1').update('blob '+Buffer.byteLength(value)+'\0').update(value).digest('hex');
const clone=value=>JSON.parse(JSON.stringify(value));
const originalTransport=JSON.parse(git('show',source35+':'+transportPath));
const baselineRequest=originalTransport.frontendPreviewRequest;
const originalOwner=git('show',source35+':'+ownerPath);
const baseBlob=(ref,p)=>git('ls-tree','--format=%(objectname)',ref,'--',p).trim()||null;

function fixture(){
  const sourceQaHead=blob('synthetic exact successor source'),bytes=new Map();
  const row=p=>{
    const text='offline synthetic successor bytes for '+p+'\n';bytes.set(p,Buffer.from(text));
    return{path:p,beforeGitBlobSha:baseBlob(source35,p),gitBlobSha:blob(text),sha256:sha(text)};
  };
  const proof={baselineFailed:1,baselinePassed:1,baselineReportSha256:sha('synthetic baseline report'),
    candidateFailed:0,candidatePassed:2,candidateReportSha256:sha('synthetic candidate report'),skipped:0};
  const receipt={schema:'GI_I66_OPS_DIRECT_CAUSAL_SUCCESSOR_SOURCE_V1',id:'I6_6_OPS_DIRECT_CAUSAL_SUCCESSOR_20261125',
    gate:'I6.6',status:'SOURCE_CAUSAL_TESTS_PASS_PREVIEW_LIVE_PENDING',
    authority:{kind:'CURRENT_DIRECTION_USER_MESSAGE',date:'2026-11-25',scope:'COMPLETE_EXISTING_OPS_AND_DIRECT_POLICY_WORKFLOWS_WITH_CANONICAL_OWNERS'},
    predecessor:{sourceBaseHead:owner.OPS_DIRECT_SOURCE_BASE,acceptedSourceSha:source35,requestVersion:35,
      acceptanceRequired:'EXISTING_COMMITTED_COMPOSITE_PHYSICAL_GUARD'},
    boundaries:{productOwners:9,backendTargets:5,existingWritersOnly:true,newRoles:false,sourceOnly:true,
      realDataWrites:0,externalMessagesSent:0,runtimeAcceptance:false,sameArtifactPreviewLiveRequired:true},
    runtimeRequirements:{directFormsProfile:owner.DIRECT_FORMS_ASSIGNED_ROLES_PROFILE,previewDirectFormsChecks:63,
      liveDirectFormsChecks:113,financialStagesEachPhase:48,existingManagementOpenResolveReloadReplayRequired:true,
      signedPreview:'PENDING',signedLive:'PENDING'},
    productPaths:owner.OPS_DIRECT_PRODUCT_PATHS.map(row),qaPaths:owner.OPS_DIRECT_QA_PATHS.map(row),
    historicalReceipts:owner.OPS_DIRECT_HISTORY_PATHS.map(p=>({path:p,gitBlobSha:baseBlob(source35,p)})),
    localVerification:{direct:clone(proof),ops:clone(proof),opsReconcile:clone(proof),signedDriverQa:clone(proof)}};
  const current={sourceSha:source35,scope:'COMPOSITE',backendFunctionsChanged:5,generation:4,
    artifactId:12345,artifactDigest:'sha256:'+sha('synthetic artifact35'),buildId:'gi-i66-'+source35.slice(0,12)+'-synthetic',
    receiptPath:dir+'I6_6_FRONTEND_E00004_RECEIPT.json',receiptGitBlobSha:blob('synthetic committed receipt35'),
    hostingVersion:'sites/ays-orbit-360-lab/versions/synthetic35'};
  const request={...clone(baselineRequest),version:36,sourceQaHead,manifestBlob:blob('synthetic successor manifest'),
    sourceQaRunId:123,guardRunId:456,previousReceiptBlob:current.receiptGitBlobSha,
    productPaths:[...owner.OPS_DIRECT_PRODUCT_PATHS],
    opsDirectRecovery:{schema:'GI_I66_OPS_DIRECT_CAUSAL_SUCCESSOR_V1',receiptPath:owner.OPS_DIRECT_RECEIPT_PATH,
      receiptBlob:blob('synthetic pinned causal receipt'),productPathBlobs:Object.fromEntries(receipt.productPaths.map(r=>[r.path,r.gitBlobSha]))}};
  request.backendPathBlobs={...request.backendPathBlobs,'functions/product-ops-leads-domain.js':request.opsDirectRecovery.productPathBlobs['functions/product-ops-leads-domain.js']};
  const transport={...clone(originalTransport),frontendPreviewRequest:request,
    currentPhysicalHostingRelease:{...current,liveHostingVersion:current.hostingVersion},
    lastConsumedFrontendPreviewRequest:clone(baselineRequest),
    lastConsumedOperationalCandidate:{sourceSha:current.sourceSha,artifactDigest:current.artifactDigest}};
  const control={gateState:{gates:{I6:{activeSubgate:'I6.6'}}},currentExecutionDecisionPointer:'i66FrontendReleaseHead',i66FrontendReleaseHead:current};
  const f={request,receipt,transport,current,control,bytes,previous:clone(baselineRequest),sourceQaHead,
    productChanges:[...owner.OPS_DIRECT_PRODUCT_PATHS],pinnedChanges:owner.exactPathUnion(owner.OPS_DIRECT_PRODUCT_PATHS,owner.OPS_DIRECT_DRIVER_PATHS,
      owner.OPS_DIRECT_MECHANISM_QA_PATHS),
    physicalCalls:0,apiCalls:0,failPhysical:false,runFailure:false,skippedJob:false,markerDrift:false,manifestDrift:false,headProductDrift:false};
  f.readBlob=(ref,p)=>{
    if([sourceQaHead,'HEAD'].includes(ref)){
      if(p===owner.OPS_DIRECT_RECEIPT_PATH)return request.opsDirectRecovery.receiptBlob;
      const r=[...receipt.productPaths,...receipt.qaPaths].find(r=>r.path===p);if(r)return r.gitBlobSha;
      if(p===manifestPath)return f.manifestDrift&&ref==='HEAD'?blob('drift'):request.manifestBlob;
      if(p===current.receiptPath)return current.receiptGitBlobSha;
      return baseBlob(source35,p);
    }
    return baseBlob(ref,p);
  };
  f.readJson=(ref,p)=>{
    if([sourceQaHead,'HEAD'].includes(ref)&&p===owner.OPS_DIRECT_RECEIPT_PATH)return receipt;
    return JSON.parse(git('show',ref+':'+p));
  };
  f.readBytes=(ref,p)=>bytes.get(p)||Buffer.from(git('show',source35+':'+p));
  f.io={readBlob:(...args)=>f.readBlob(...args),readJson:(...args)=>f.readJson(...args),readBytes:(...args)=>f.readBytes(...args),
    changedPinnedPaths:()=>[...f.pinnedChanges]};
  return f;
}
function loadAdmission(f,text=fs.readFileSync(ownerPath,'utf8')){
  const baseRequire=createRequire(path.resolve(ownerPath));
  const command=(exe,args,options={})=>{
    assert.equal(exe,'git');let out;
    if(args[0]==='show'){
      const colon=args[1].indexOf(':'),ref=args[1].slice(0,colon),p=args[1].slice(colon+1);
      if(ref==='HEAD^'&&p===transportPath)out=JSON.stringify({...originalTransport,frontendPreviewRequest:f.previous});
      else if([f.sourceQaHead,'HEAD'].includes(ref)&&p===owner.OPS_DIRECT_RECEIPT_PATH)out=JSON.stringify(f.receipt);
      else if([f.sourceQaHead,'HEAD'].includes(ref)&&f.bytes.has(p))out=f.bytes.get(p);
      else out=git(...args);
    }else if(args[0]==='rev-parse'){
      const colon=args[1].indexOf(':');out=f.readBlob(args[1].slice(0,colon),args[1].slice(colon+1));
    }else if(args[0]==='ls-tree')out=f.readBlob(args[2],args[4])||'';
    else if(args[0]==='merge-base')out='';
    else if(args[0]==='diff'){
      if(args[1]==='--quiet'){assert.equal(f.headProductDrift,false,'SYNTHETIC_HEAD_PRODUCT_DRIFT');out='';}
      else out=(args.includes(ownerPath)?f.pinnedChanges:f.productChanges).join('\n');
    }else throw Error('UNEXPECTED_SYNTHETIC_GIT_CALL '+JSON.stringify(args));
    return options.encoding?String(out):Buffer.isBuffer(out)?out:Buffer.from(String(out));
  };
  const sandbox={module:{exports:{}},exports:{},Buffer,process,require:name=>{
    if(name==='node:child_process')return{execFileSync:command};
    if(name==='node:fs')return{...fs,readFileSync:p=>p===cpPath?JSON.stringify(f.control):p===statePath?'{}':fs.readFileSync(p)};
    if(name==='./gravicentra-i66-frontend-control.cjs')return{physicalGuard:(cp,state,tr)=>{
      f.physicalCalls++;assert.equal(cp.currentExecutionDecisionPointer,'i66FrontendReleaseHead');
      assert.equal(tr.frontendPreviewRequest.version,f.request.version);
      assert.equal(f.failPhysical,false,'SYNTHETIC_PHYSICAL_GUARD_REJECTED');return f.current;
    }};
    return baseRequire(name);
  }};
  // Compile in this realm so strict assertions compare actual contract values,
  // not VM-specific Array/Object prototypes from a second realm.
  const execute=vm.runInThisContext('(function(require,module,exports,Buffer,process){\n'+text+'\n})',
    {filename:path.resolve(ownerPath)});
  execute(sandbox.require,sandbox.module,sandbox.exports,Buffer,process);return sandbox.module.exports;
}
async function admit(f,text){
  return loadAdmission(f,text).admitPreview(f.transport,async route=>{
    f.apiCalls++;
    if(route.startsWith('artifacts/'))return{digest:f.current.artifactDigest,workflow_run:{head_sha:f.current.sourceSha}};
    if(route.includes('/jobs?'))return{jobs:[{conclusion:f.skippedJob?'skipped':'success',steps:f.skippedJob?[]:[{number:3,conclusion:'success'}]}]};
    const id=Number(route.split('/')[1]);return{head_sha:f.sourceQaHead,head_branch:'recovery/fase-a-clean-20260831',
      path:'.github/workflows/'+(id===123?'gravicentra-i66-privileged-role-parity-source-qa.yml':'gravicentra-release-lock-sync.yml'),
      status:'completed',conclusion:f.runFailure?'failure':'success'};
  },async()=>({sourceSha:f.markerDrift?'f'.repeat(40):f.current.sourceSha,buildId:f.current.buildId}));
}
const validate=f=>owner.validateOpsDirectSuccessor(f.request,f.current,f.previous,f.transport,f.io);

test('same offline post-35 successor fails original admission and passes the corrected owner with every outer gate retained',async()=>{
  const before=fixture();await assert.rejects(()=>admit(before,originalOwner),/I66_STARTUP_PENDING_BACKEND_PINS_CHANGED|I66_STARTUP_ACCEPTED_PREDECESSOR_DRIFT/);
  const after=fixture();assert.equal(await admit(after),true);assert.equal(after.physicalCalls,1);assert.equal(after.apiCalls,5);
});
test('historical request35 is an unchanged NOOP and never invokes the new physical or source path',async()=>{
  const f=fixture();f.transport.frontendPreviewRequest=clone(baselineRequest);assert.equal(await admit(f),false);assert.equal(f.physicalCalls,0);assert.equal(f.apiCalls,0);
});
test('closed successor covers all nine owners including claims and terminal issuance and preserves all original receipts',()=>{
  const f=fixture();assert.deepEqual(validate(f),owner.OPS_DIRECT_PRODUCT_PATHS);
  assert.ok(validate(f).includes('orbit360-platform/modules/siniestros.js'));
  assert.ok(validate(f).includes('orbit360-platform/core/issuance-workflow-v1201.js'));
  assert.deepEqual(f.request.directFormsRecovery,baselineRequest.directFormsRecovery);
  assert.deepEqual(f.request.financialRecovery,baselineRequest.financialRecovery);
  assert.deepEqual(f.request.cancellationRecovery,baselineRequest.cancellationRecovery);
});
for(const [name,change] of [
  ['unaccepted E3 source',f=>{f.current.sourceSha='65c825b2808a615ca4195bdde6689dbdbe3193b2';}],
  ['frontend-only predecessor',f=>{f.current.scope='FRONTEND_ONLY';}],
  ['four-function predecessor',f=>{f.current.backendFunctionsChanged=4;}],
  ['unconsumed request35',f=>{delete f.transport.lastConsumedFrontendPreviewRequest;}],
  ['different consumed artifact',f=>{f.transport.lastConsumedOperationalCandidate.artifactDigest='sha256:'+'f'.repeat(64);}],
  ['arbitrary receipt path',f=>{f.request.opsDirectRecovery.receiptPath=dir+'UNRELATED.json';}],
  ['additional product owner',f=>{f.request.opsDirectRecovery.productPathBlobs['orbit360-platform/modules/correo.js']='a'.repeat(40);}],
  ['omitted claims owner',f=>{delete f.request.opsDirectRecovery.productPathBlobs['orbit360-platform/modules/siniestros.js'];}],
  ['omitted terminal issuance owner',f=>{f.receipt.productPaths=f.receipt.productPaths.filter(r=>!r.path.includes('issuance-workflow'));}],
  ['weakened assigned-role profile',f=>{f.request.directFormsQaProfile='LEGACY';}],
  ['removed cancellation QA',f=>{delete f.request.cancellationRecoveryQa;}],
  ['real writes grant',f=>{f.request.realDataWritesAllowed=true;}],
  ['extra backend mutation',f=>{f.request.backendPathBlobs['functions/bootstrap.js']='f'.repeat(40);}],
  ['preimage substitution',f=>{f.receipt.productPaths[0].beforeGitBlobSha='f'.repeat(40);}],
  ['invented new owner',f=>{f.receipt.productPaths[0].beforeGitBlobSha=null;}],
  ['unverified byte hash',f=>{f.receipt.productPaths[0].sha256='f'.repeat(64);}],
  ['missing published receipt',f=>{f.receipt.historicalReceipts.pop();}],
  ['rewritten historical receipt',f=>{const read=f.readBlob;f.readBlob=(ref,p)=>ref==='HEAD'&&p===owner.OPS_DIRECT_HISTORY_PATHS[0]?'f'.repeat(40):read(ref,p);}],
  ['unrelated release owner',f=>{f.pinnedChanges.push('tools/gravicentra-i6-6-operational-release-candidate.cjs');f.pinnedChanges.sort();}],
  ['missing signed cleanup correction',f=>{f.pinnedChanges=f.pinnedChanges.filter(p=>p!==owner.OPS_DIRECT_DRIVER_PATHS[0]);}],
  ['runtime acceptance claim',f=>{f.receipt.boundaries.runtimeAcceptance=true;}],
  ['reduced 63-check Preview gate',f=>{f.receipt.runtimeRequirements.previewDirectFormsChecks=44;}],
  ['reduced 113-check LIVE gate',f=>{f.receipt.runtimeRequirements.liveDirectFormsChecks=66;}],
  ['removed 48-stage financial gate',f=>{f.receipt.runtimeRequirements.financialStagesEachPhase=0;}],
  ['unreproduced baseline',f=>{f.receipt.localVerification.ops.baselineFailed=0;}],
  ['failed source tests',f=>{f.receipt.localVerification.direct.candidateFailed=1;}],
  ['missing signed-driver source proof',f=>{delete f.receipt.localVerification.signedDriverQa;}],
  ['skipped source tests',f=>{f.receipt.localVerification.ops.skipped=1;}]
])test('successor admission rejects '+name,()=>{const f=fixture();change(f);assert.throws(()=>validate(f));});
test('same exact pending successor may retry without altering product, QA or inherited scope',()=>{
  const f=fixture();f.previous=clone(f.request);f.request.version=37;assert.deepEqual(validate(f),owner.OPS_DIRECT_PRODUCT_PATHS);
  f.previous.opsDirectRecovery.receiptBlob='a'.repeat(40);assert.throws(()=>validate(f),/RETRY_EXTENSION_CHANGED/);
});
for(const [name,change] of [
  ['physical guard rejection',f=>{f.failPhysical=true;}],
  ['source QA failure',f=>{f.runFailure=true;}],
  ['phase-only skipped QA job',f=>{f.skippedJob=true;}],
  ['served LIVE marker drift',f=>{f.markerDrift=true;}],
  ['manifest drift',f=>{f.manifestDrift=true;}],
  ['post-QA product drift',f=>{f.headProductDrift=true;}],
  ['additional product in git diff',f=>{f.productChanges.push('functions/unrelated.js');f.productChanges.sort();}],
  ['request version skip',f=>{f.request.version=37;}]
])test('full admission retains '+name,async()=>{const f=fixture();change(f);await assert.rejects(()=>admit(f));});

// Future accepted-release fixtures below are offline only. No actual COMMITTED35
// receipt, inventory, artifact, provider run or publication is asserted here.
const reusePath='tools/gravicentra-i6-6-preview-channel-reuse-guard.cjs';
const rollover=require('./gravicentra-i6-6-preview-channel-reuse-guard.cjs').technicalRollover;
function committedRolloverFixture(version=35){
  const f=fixture(),acceptedSource=version===35?source35:blob('synthetic later accepted source '+version);
  const acceptedRef=blob('synthetic committed governance snapshot '+version);
  const cp=clone(f.control),state={offlineCommitted:true},accepted=clone(originalTransport);
  const priorPin=originalTransport.currentTechnicalPreviewRollover;
  const priorText=git('show',source35+':'+priorPin.receiptPath),prior=JSON.parse(priorText);
  const receiptPath=dir+'I6_6_COMMITTED_CHANNEL_SUCCESSOR_E00004_20261125.json';
  const proofPath=dir+'I6_6_FRONTEND_E00004_LIVE_PROOF.json';
  const head={...f.current,sourceSha:acceptedSource,previewUrl:prior.channel.origin,hostedFilesEachOrigin:224};
  cp.i66FrontendReleaseHead=head;
  const consumed={...clone(baselineRequest),version};
  const target={...head,previewChannel:prior.channel.id,files:224,buildRunId:98765};
  const liveProof={headSha:blob('synthetic accepted live workflow head'),recordedAtUtc:'2026-11-25T01:00:00.000Z'};
  const acceptedReceipt={target,runId:98766,liveProof:{path:proofPath}};
  accepted.lastConsumedFrontendPreviewRequest=clone(consumed);
  accepted.lastConsumedOperationalCandidate={sourceSha:acceptedSource,artifactDigest:head.artifactDigest,
    previewChannelId:prior.channel.id,previewUrl:prior.channel.origin};
  const control={...clone(f.transport),lastConsumedFrontendPreviewRequest:clone(consumed),
    lastConsumedOperationalCandidate:clone(accepted.lastConsumedOperationalCandidate)};
  control.frontendPreviewRequest.version=version+1;
  const inventory={status:'success',result:[
    {channelId:prior.channel.id,createTime:prior.channel.createdAt,expireTime:'2099-01-01T00:00:00Z',release:{version:{name:head.hostingVersion,status:'FINALIZED'}}},
    {channelId:'live',release:{version:{name:head.hostingVersion,status:'FINALIZED'}}},
    {channelId:'unchanged-historical',release:{version:{name:'sites/ays-orbit-360-lab/versions/unchanged',status:'FINALIZED'}}}
  ]};
  const rawBytes=Buffer.from(JSON.stringify(inventory));
  const evidence={runId:99881,runAttempt:2,jobId:99882,workflowHeadSha:blob('synthetic inventory workflow head'),
    workflowPath:'.github/workflows/gravicentra-i66-preview-channel-inventory-readonly.yml',
    inventoryStepName:'List Hosting channel metadata only without any mutations',inventoryStepNumber:5,
    rawInventoryMember:'gi-channels-before.json',artifactId:99883,artifactDigest:'sha256:'+sha('synthetic archive'),
    rawInventorySha256:sha(rawBytes),orderedChannelMetadataSha256:rollover.inventoryDigest(inventory),totalChannels:3,
    readWindowStartUtc:'2026-11-25T01:01:00.000Z',observedAtUtc:'2026-11-25T01:01:01.000Z',
    inventoryReadWrites:0,wholeRunAccepted:false,freshRuntimeInventoryRequiredAgain:true};
  const backup={sourceSha:acceptedSource,buildRunId:target.buildRunId,buildRunAttempt:2,artifactId:head.artifactId,
    artifactDigest:head.artifactDigest,expectedSiteFileCount:224,receiptPath:head.receiptPath,receiptGitBlobSha:head.receiptGitBlobSha};
  const archived=new Map([[cpPath,JSON.stringify(cp)],[statePath,JSON.stringify(state)],[transportPath,JSON.stringify(accepted)],
    [head.receiptPath,JSON.stringify(acceptedReceipt)],[proofPath,JSON.stringify(liveProof)],[priorPin.receiptPath,priorText],
    [evidence.workflowPath,'synthetic pinned readonly inventory workflow']]);
  const a={schema:'GI_I66_CURRENT_TECHNICAL_PREVIEW_ROLLOVER_V1',profile:rollover.committedChannelProfile,
    status:'AUTHORIZED_COMMITTED_SAME_CHANNEL_SUCCESSOR_AFTER_QUOTA_ONLY',gate:'I6.6',phase:'PREVIEW',
    repository:'paulaosoriof86/orbit360-core',branch:'recovery/fase-a-clean-20260831',projectId:'ays-orbit-360-lab',
    sourceBaseHead:acceptedSource,acceptedControl:{headSha:acceptedRef,controlPlaneBlob:blob(archived.get(cpPath)),
      recoveryStateBlob:blob(archived.get(statePath)),transportBlob:blob(archived.get(transportPath))},
    acceptedRequestVersion:version,successorRequestVersion:version+1,
    successorRequestScopeSha256:rollover.requestScopeDigest(control.frontendPreviewRequest),acceptedAtUtc:liveProof.recordedAtUtc,
    priorRolloverReceipt:{path:priorPin.receiptPath,gitBlobSha:blob(priorText),sha256:sha(priorText)},
    channel:{...prior.channel,expectedVersion:head.hostingVersion},expectedNewSiteFileCount:224,
    previousCandidate:{...backup,purpose:'RECOVERABLE_ACCEPTED_PREVIEW_AND_LIVE_BACKUP',productAccepted:true,
      releaseEligibleByThisReceipt:false,wholeBuildConclusionRequired:'success'},
    protectedLive:{...backup,version:head.hostingVersion,liveRunId:acceptedReceipt.runId,liveRunAttempt:1,
      liveRunHeadSha:liveProof.headSha,liveWorkflowPath:'.github/workflows/gravicentra-i66-privileged-role-exact-live-promotion.yml',
      origins:['https://ays-orbit-360-lab.web.app','https://app.aysseguros.com']},
    executionAuthority:{kind:'EXISTING_I66_CONTINUE_CORRECT_TEST_AND_PUBLISH_SCOPE',newLegalConsentGrantUsedForHosting:false,mustStopOnBeforeStateDrift:true},
    constraints:{onlyWhenNewChannelQuotaIsExhausted:true,backupBeforeOverwrite:true,readbackBeforeAndAfter:true,
      sameNewImmutableArtifact:true,noLiveChanges:true,noOtherChannelChanges:true,noChannelDeletion:true,
      noBackendChanges:true,noBusinessDataWrites:true,noRulesAuthIamChanges:true,stopOnIdentityDrift:true},
    freshInventoryEvidence:evidence};
  const result={a,control,head,archived,rawBytes,inventory,physicalCalls:0,failPhysical:false,gitCalls:[],
    run:{id:evidence.runId,run_attempt:evidence.runAttempt,head_sha:evidence.workflowHeadSha,head_branch:a.branch,
      path:evidence.workflowPath,status:'completed',conclusion:'failure'},
    jobs:{jobs:[{id:evidence.jobId,conclusion:'failure',steps:[{number:5,name:evidence.inventoryStepName,conclusion:'success',
      started_at:evidence.readWindowStartUtc,completed_at:evidence.observedAtUtc},{number:6,conclusion:'failure'}]}]},
    artifact:{id:evidence.artifactId,digest:evidence.artifactDigest,expired:false,
      name:'gi-i66-preview-channel-inventory-readonly-'+evidence.runId,
      workflow_run:{id:evidence.runId,head_sha:evidence.workflowHeadSha,head_branch:a.branch}},archiveDigest:evidence.artifactDigest};
  result.refresh=()=>{
    result.text=JSON.stringify(a);control.currentTechnicalPreviewRollover={profile:a.profile,receiptPath,
      receiptGitBlobSha:blob(result.text),receiptSha256:sha(result.text)};
  };
  result.io={
    git:(...args)=>{result.gitCalls.push(args);if(result.failAncestry)throw Error('synthetic ancestry rejected');return '';},
    readText:p=>p===receiptPath?result.text:archived.get(p),
    readAt:(ref,p)=>{
      if(ref===acceptedRef)return archived.get(p);
      if(ref===acceptedSource&&p===transportPath)return JSON.stringify({...originalTransport,frontendPreviewRequest:consumed});
      if([f.sourceQaHead,'HEAD'].includes(ref)&&p===receiptPath)return result.text;
      if(ref===evidence.workflowHeadSha&&p===evidence.workflowPath)return archived.get(p);
      throw Error('unexpected synthetic historical read '+ref+':'+p);
    },
    physicalGuard:(_cp,_state,_tr,io)=>{result.physicalCalls++;assert.equal(result.failPhysical,false,'synthetic COMMITTED proof rejected');
      assert.ok(io.readFileSync(head.receiptPath));return head;}
  };
  result.refresh();return result;
}
const validateRollover=f=>{f.refresh();return rollover.validateAuthorization(f.control,f.text,f.io);};
test('same future committed same-channel transition is refused by the old owner and admitted only with two physical proofs',()=>{
  const f=committedRolloverFixture(),baseline=git('show',source35+':'+reusePath),module={exports:{}};
  vm.runInThisContext('(function(require,module,exports,__dirname,process){'+baseline+'\n})')(
    createRequire(path.resolve(reusePath)),module,module.exports,path.resolve('tools'),process);
  assert.throws(()=>module.exports.technicalRollover.validateAuthorization(f.control,f.text,f.io));
  assert.deepEqual(validateRollover(f),f.a);assert.equal(f.physicalCalls,2);
  assert.ok(f.gitCalls.some(args=>args.includes(source35)));
  const candidatePin=rollover.committedChannelCandidatePin(f.control.currentTechnicalPreviewRollover,f.io);
  assert.deepEqual(rollover.validateCandidateReuse({previewRollover:candidatePin,previewChannelId:f.a.channel.id,
    previewUrl:f.a.channel.origin,sourceSha:blob('synthetic new source'),buildRunId:99884},f.io),candidatePin);
});
test('committed transition derives the next request from the consumed accepted request, without a request36 literal',()=>{
  const f=committedRolloverFixture(41);assert.equal(validateRollover(f).successorRequestVersion,42);
});
for(const [name,change]of[
  ['a status without COMMITTED proof',f=>{f.failPhysical=true;}],
  ['pre-35 physical generation',f=>{f.head.generation=3;}],
  ['different accepted-control preimage',f=>{f.a.acceptedControl.controlPlaneBlob='f'.repeat(40);}],
  ['missing real inventory',f=>{delete f.a.freshInventoryEvidence;}],
  ['inventory predating acceptance',f=>{f.a.freshInventoryEvidence.readWindowStartUtc='2026-11-24T00:00:00Z';}],
  ['false whole-run inventory PASS',f=>{f.a.freshInventoryEvidence.wholeRunAccepted=true;}],
  ['another channel',f=>{f.a.channel.id='gi-i66-unrelated';}],
  ['stale accepted hosting version',f=>{f.a.channel.expectedVersion='sites/ays-orbit-360-lab/versions/stale';}],
  ['historical E3 used as new protected release',f=>{f.a.protectedLive.sourceSha='65c825b2808a615ca4195bdde6689dbdbe3193b2';}],
  ['request version skip',f=>{f.control.frontendPreviewRequest.version+=1;}],
  ['consumed accepted request drift',f=>{f.control.lastConsumedFrontendPreviewRequest.reason='changed';}],
  ['changed product scope after receipt',f=>{f.control.frontendPreviewRequest.productPaths.pop();}],
  ['a deletion grant',f=>{f.a.constraints.noChannelDeletion=false;}],
  ['a concurrent backend authorization',f=>{f.control.scopedBackendPreviewI66={};}],
  ['a real-data grant',f=>{f.control.frontendPreviewRequest.realDataWritesAllowed=true;}],
  ['foreign source lineage',f=>{f.failAncestry=true;}],
  ['historical rollover receipt replacement',f=>{f.a.priorRolloverReceipt.gitBlobSha='f'.repeat(40);}],
  ['unverified release reused as backup',f=>{f.a.previousCandidate.productAccepted=false;}]
])test('same-channel successor refuses '+name,()=>{const f=committedRolloverFixture();change(f);assert.throws(()=>validateRollover(f));});
test('signed inventory accepts only the proven GET and archive, while preserving the failed overall run',()=>{
  const f=committedRolloverFixture();validateRollover(f);
  const result=rollover.validateCommittedInventoryEvidence(f.a,f);
  assert.equal(result.status,'SIGNED_POST_ACCEPTANCE_INVENTORY_PROVEN');assert.equal(result.wholeRunAccepted,false);
  assert.equal(f.run.conclusion,'failure');assert.equal(result.cloudWrites,0);
});
for(const [name,change]of[
  ['skipped GET',f=>{f.jobs.jobs[0].steps[0].conclusion='skipped';}],
  ['wrong artifact source',f=>{f.artifact.workflow_run.head_sha='f'.repeat(40);}],
  ['changed archive bytes',f=>{f.archiveDigest='sha256:'+'f'.repeat(64);}],
  ['missing raw preimage',f=>{f.rawBytes=Buffer.from('{}');}],
  ['expired backup evidence',f=>{f.artifact.expired=true;}],
  ['another job',f=>{f.jobs.jobs[0].id+=1;}],
  ['another GET time',f=>{f.jobs.jobs[0].steps[0].started_at='2026-11-24T00:00:00Z';}],
  ['different complete inventory',f=>{f.a.freshInventoryEvidence.orderedChannelMetadataSha256='f'.repeat(64);}]
])test('post-acceptance inventory proof rejects '+name,()=>{const f=committedRolloverFixture();change(f);
  assert.throws(()=>rollover.validateCommittedInventoryEvidence(f.a,f));});
