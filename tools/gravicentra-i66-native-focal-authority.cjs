'use strict';
// CD01: a trusted, independently provisioned Cloud Build worker supplies the
// admission file and its immutable digest. Neither the request nor the
// candidate checkout may supply these values. No personal signing key needed.
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const fs=require('node:fs');
const path=require('node:path');
const {execFileSync}=require('node:child_process');
const stable=x=>Array.isArray(x)?x.map(stable):x&&typeof x==='object'?Object.fromEntries(Object.keys(x).sort().map(k=>[k,stable(x[k])])):x;
const sha=x=>crypto.createHash('sha256').update(x).digest('hex');
const hex40=x=>typeof x==='string'&&/^[0-9a-f]{40}$/.test(x);
const hex64=x=>typeof x==='string'&&/^[0-9a-f]{64}$/.test(x);
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(x);
const REPO='paulaosoriof86/orbit360-core',BRANCH='recovery/fase-a-clean-20260831',PROJECT='ays-orbit-360-lab',NUMBER='646761409743';
const BUCKET='ays-orbit360-firestore-private-backup-646761409743';
const TRANSPORT='artifacts/orbit360-recovery/release-control/I6_6_RELEASE_TRANSPORT_CONTROL_20261110.json';
const SCHEMA='GI_CD01_NATIVE_FOCAL_ADMISSION_V1';
const METHOD='NATIVE_AUTHENTICATED_CAS_V1';
// Cloud Build appends runtime fields on terminal builds. They are never part
// of the trusted inline configuration fingerprint.
const stepDigest=steps=>{assert.ok(Array.isArray(steps)&&steps.length>0);return sha(JSON.stringify(stable(steps.map(({status,timing,pullTiming,exitCode,...config})=>config))));};
function validateAdmission(a,{build,principal,account,repoPermissions,plan,mechanismHead,mechanismTree,authorityCommit,authorityTransportBlob,authorityRequest,requestDigest,now=Date.now()}){
  assert.equal(a.schema,SCHEMA);assert.equal(a.repository,REPO);assert.equal(a.branch,BRANCH);assert.equal(a.project,PROJECT);
  assert.equal(a.scope,'HOSTING_ONLY');assert.ok(uuid(a.triggerId)&&uuid(build.id));
  assert.ok(['global','us-central1'].includes(a.region));
  assert.match(a.serviceAccount,/^[a-z][a-z0-9-]{4,28}[a-z0-9]@ays-orbit-360-lab\.iam\.gserviceaccount\.com$/);
  assert.equal(principal,a.serviceAccount,'CD01_NATIVE_EXECUTOR_PRINCIPAL');
  assert.equal(build.serviceAccount,`projects/${PROJECT}/serviceAccounts/${principal}`,'CD01_NATIVE_BUILD_ACCOUNT');
  assert.equal(build.projectId,PROJECT);assert.equal(build.buildTriggerId,a.triggerId,'CD01_NATIVE_TRIGGER');
  assert.equal(build.status,'WORKING','CD01_NATIVE_BUILD_NOT_ACTIVE');
  assert.equal(build.substitutions?.COMMIT_SHA,mechanismHead,'CD01_NATIVE_BUILD_COMMIT');
  assert.equal(build.substitutions?.REPO_FULL_NAME,REPO,'CD01_NATIVE_BUILD_REPOSITORY');
  assert.equal(build.substitutions?.BRANCH_NAME,BRANCH,'CD01_NATIVE_BUILD_BRANCH');
  assert.ok(hex64(a.inlineStepsSha256));
  assert.equal(stepDigest(build.steps),a.inlineStepsSha256,'CD01_NATIVE_INLINE_VERIFIER_DRIFT');
  assert.equal(account.login,a.githubWriterLogin,'CD01_NATIVE_GITHUB_WRITER');
  assert.equal(String(account.id),String(a.githubWriterId),'CD01_NATIVE_GITHUB_WRITER_ID');
  assert.equal(repoPermissions?.push,true,'CD01_NATIVE_GITHUB_NO_PUSH');
  for(const x of [a.mechanismHead,a.mechanismTree,a.authorityHead,a.authorityTree,a.transportBlob])assert.ok(hex40(x),'CD01_NATIVE_GIT_PIN');
  assert.equal(mechanismHead,a.mechanismHead);assert.equal(mechanismTree,a.mechanismTree);
  assert.equal(authorityCommit.sha,a.authorityHead);assert.equal(authorityCommit.commit.tree.sha,a.authorityTree);
  assert.equal(authorityTransportBlob,a.transportBlob);
  assert.ok(hex64(a.requestDigest));assert.equal(requestDigest,a.requestDigest);
  assert.deepEqual(authorityRequest,plan.packagePlan.request,'CD01_NATIVE_AUTHORITY_REQUEST_DRIFT');
  assert.equal(plan.packagePlan.requestDigest,a.requestDigest);
  assert.equal(plan.packagePlan.requestVersion,authorityRequest.generation);
  assert.equal(plan.packageBuildId,a.packageBuildId);assert.ok(uuid(a.packageBuildId)&&uuid(a.previewBuildId));
  assert.deepEqual(plan.packageArtifact,a.packageArtifact,'CD01_NATIVE_ARTIFACT_DRIFT');
  assert.match(a.packageArtifact.uri,new RegExp('^gs://'+BUCKET+'/i66/packages/focal-hosting/'));
  assert.ok(hex64(a.packageArtifact.sha256)&&/^[1-9]\d*$/.test(String(a.packageArtifact.generation)));
  assert.ok(Number.isSafeInteger(a.packageArtifact.bytes)&&a.packageArtifact.bytes>0);
  assert.match(a.previewHostingVersion,/^sites\/ays-orbit-360-lab\/versions\/[A-Za-z0-9_-]+$/);
  assert.equal(a.revoked,false,'CD01_NATIVE_ADMISSION_REVOKED');
  const n=Date.parse(a.notBefore),e=Date.parse(a.expiresAt);
  assert.ok(Number.isFinite(now)&&Number.isFinite(n)&&Number.isFinite(e)&&n<=now&&now<e&&e-n<=24*60*60*1000,'CD01_NATIVE_ADMISSION_EXPIRED');
  return Object.freeze({policy:a,buildId:build.id,principal,accountLogin:account.login,accountId:String(account.id),method:METHOD});
}
function assertRequest(admission,request,previewBuild){
  const a=admission.policy,t=request.target,f=t.focalHosting;
  assert.ok(a.revoked===false&&Date.now()<Date.parse(a.expiresAt),'CD01_NATIVE_ADMISSION_EXPIRED');
  assert.equal(request.scope,'FRONTEND_ONLY');assert.equal(f.schema,'GI_I66_FOCAL_HOSTING_REQUEST_V1');
  assert.equal(f.requestDigest,a.requestDigest);assert.equal(request.generation,f.generation);
  assert.equal(t.artifactDigest,'sha256:'+a.packageArtifact.sha256);
  assert.equal(t.artifactId,a.packageArtifact.uri+'#'+a.packageArtifact.generation);
  assert.equal(t.buildRunId,a.packageBuildId);assert.equal(previewBuild,a.previewBuildId);
  assert.equal(t.hostingVersion,a.previewHostingVersion);
  assert.equal(request.scopeId,a.scopeId);
  if(request.approvalBlob!==undefined)assert.ok(hex40(request.approvalBlob),'CD01_NATIVE_APPROVAL_PIN');
  assert.ok(hex40(request.previousReceiptBlob)&&hex40(request.guardBlob));
  return true;
}
function verifyPacket(packet,commit,retainedOid){
  assert.ok(hex40(retainedOid));assert.equal(commit.sha,retainedOid,'CD01_NATIVE_RETAINED_COMMIT');
  assert.deepEqual(commit.parents?.map(p=>p.sha),[packet.expectedHead],'CD01_NATIVE_EXACT_PARENT');
  assert.equal(commit.commit.tree.sha,packet.expectedTree,'CD01_NATIVE_EXACT_TREE');
  assert.equal(commit.commit.message,packet.headline,'CD01_NATIVE_EXACT_MESSAGE');
  return commit.sha;
}
function packetPrefix(admission,packet,purpose){
  assert.ok(['promotion','disposition'].includes(purpose));
  assert.equal(packet.requestDigest,admission.policy.requestDigest);
  assert.equal(packet.packageBuildId,admission.policy.packageBuildId);
  assert.ok(hex40(packet.expectedHead)&&hex40(packet.expectedTree));
  return 'i66/source-checkpoints/focal-hosting-package/'+packet.requestDigest+'/'+purpose+'/'+packet.expectedHead+'/'+packet.expectedTree+'/';
}
// This is a check inside the trusted launcher; it does not turn the repo into a
// trusted launcher. The fixed launcher must pin the publisher bundle and prevent
// checkout scripts from choosing the file, digest, identity or build config.
function loadAdmission({env=process.env,repo=process.cwd(),gh,git,cloud,plan,requestDigest}){
  for(const k of ['GOOGLE_APPLICATION_CREDENTIALS','CLOUDSDK_AUTH_CREDENTIAL_FILE_OVERRIDE','GCE_METADATA_HOST','GCE_METADATA_IP','GCE_METADATA_ROOT','FIRESTORE_EMULATOR_HOST','FIREBASE_AUTH_EMULATOR_HOST','STORAGE_EMULATOR_HOST'])assert.ok(!env[k],'CD01_NATIVE_IDENTITY_OVERRIDE_'+k);
  const file=env.GRAVICENTRA_CD01_ADMISSION_FILE;
  assert.ok(file&&path.isAbsolute(file)&&fs.realpathSync(file)===file,'CD01_NATIVE_ADMISSION_FILE_REQUIRED');
  assert.ok(!file.startsWith(path.resolve(repo)+'/'),'CD01_NATIVE_ADMISSION_OUTSIDE_CANDIDATE');
  assert.ok(fs.lstatSync(file).isFile()&&!(fs.lstatSync(file).mode&0o222),'CD01_NATIVE_ADMISSION_READ_ONLY');
  const raw=fs.readFileSync(file);assert.ok(hex64(env.GRAVICENTRA_CD01_ADMISSION_SHA256));
  assert.equal(sha(raw),env.GRAVICENTRA_CD01_ADMISSION_SHA256,'CD01_NATIVE_ADMISSION_PIN');
  const a=JSON.parse(raw);const buildId=env.BUILD_ID;assert.ok(uuid(buildId));
  const build=JSON.parse(cloud(['builds','describe',buildId,'--region='+a.region,'--project='+PROJECT,'--format=json']));
  const md=s=>execFileSync('curl',['-fsS','--max-time','10','-H','Metadata-Flavor: Google','http://metadata.google.internal/computeMetadata/v1/'+s],{encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();
  assert.equal(md('project/project-id'),PROJECT);assert.equal(md('project/numeric-project-id'),NUMBER);
  const principal=md('instance/service-accounts/default/email');
  assert.equal(cloud(['auth','list','--filter=status:ACTIVE','--format=value(account)']),principal,'CD01_NATIVE_CLI_PRINCIPAL');
  const mechanismHead=git('rev-parse','HEAD');const mechanismTree=git('rev-parse','HEAD^{tree}');
  const account=gh(['user']),repoPermissions=gh(['repos/'+REPO]).permissions;
  const authorityCommit=gh(['repos/'+REPO+'/commits/'+a.authorityHead]);
  git('merge-base','--is-ancestor',a.authorityHead,mechanismHead);
  const authorityTransportBlob=git('rev-parse',a.authorityHead+':'+TRANSPORT);
  const authorityRequest=JSON.parse(git('cat-file','blob',a.authorityHead+':'+TRANSPORT)).focalHostingRequest;
  return validateAdmission(a,{build,principal,account,repoPermissions,plan,mechanismHead,mechanismTree,authorityCommit,authorityTransportBlob,authorityRequest,requestDigest});
}
function verifyRetainedTransition({admission,packet,commit,retainedOid,receipt,build}){
  const a=admission.policy;
  assert.equal(receipt.schema,'GI_CD01_NATIVE_CAS_RECEIPT_V1');
  assert.equal(receipt.method,METHOD);
  assert.equal(receipt.requestDigest,a.requestDigest);
  assert.equal(receipt.commitOid,retainedOid);
  assert.equal(receipt.expectedHead,packet.expectedHead);
  assert.equal(receipt.expectedTree,packet.expectedTree);
  assert.equal(receipt.packetSha256,sha(JSON.stringify(stable(packet))));
  assert.equal(receipt.executor,a.serviceAccount);
  assert.equal(receipt.writerId,String(a.githubWriterId));
  assert.equal(receipt.buildId,build.id);
  assert.equal(build.projectId,PROJECT);
  assert.equal(build.buildTriggerId,a.triggerId);
  assert.equal(build.serviceAccount,`projects/${PROJECT}/serviceAccounts/${a.serviceAccount}`);
  assert.equal(build.substitutions?.REPO_FULL_NAME,REPO);
  assert.equal(build.substitutions?.BRANCH_NAME,BRANCH);
  assert.equal(stepDigest(build.steps),a.inlineStepsSha256);
  assert.equal(receipt.mechanismHead,build.substitutions?.COMMIT_SHA);
  assert.ok(['WORKING','SUCCESS','FAILURE','TIMEOUT','CANCELLED','INTERNAL_ERROR','EXPIRED'].includes(build.status));
  return verifyPacket(packet,commit,retainedOid);
}
module.exports={SCHEMA,METHOD,stable,sha,stepDigest,validateAdmission,assertRequest,verifyPacket,packetPrefix,loadAdmission,verifyRetainedTransition};
