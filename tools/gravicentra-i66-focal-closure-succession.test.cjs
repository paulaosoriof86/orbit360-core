'use strict';
// Closing a Hosting-only release while an operational request is still pending.
// Both facts are read from the sealed predecessor commit, not from today's head.
const test=require('node:test'),assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const control=require('./gravicentra-i66-frontend-control.cjs'),release=require('./gravicentra-i6-6-operational-release-candidate.cjs');
const FIRST='8c4acea01f67fe3617d1f79f6a14da3ee2d1bb67',SECOND='414e8d32f95b194055cb81e7080b69f5ee0c148a',{P}=control;
const at=head=>p=>JSON.parse(execFileSync('git',['show',head+':'+p],{cwd:__dirname+'/..',encoding:'utf8',maxBuffer:64*1024*1024}));
const a=c=>c.repeat(40),version='sites/ays-orbit-360-lab/versions/';
function closed(head=FIRST){
  const read=at(head);
  const transport=read(P.transport),request=transport.focalHostingRequest,live=transport.currentPhysicalHostingRelease;
  const requestDigest=require('./gravicentra-i6-6-cloud-build-package.cjs').digest(request),run='6bc7eaf7-d93c-4d89-a57e-40c651d1c196',tree=a('c');
  const focalHosting={schema:request.schema,generation:request.generation,requestDigest,compositionTree:tree};
  const target={executionProvider:'CLOUD_BUILD',sourceSha:request.sourceSha,sourceTree:a('d'),manifestBlob:request.manifestBlob,compositionBlob:a('e'),compositionTree:tree,focalHosting,
    buildId:'gi-i66-'+request.sourceSha.slice(0,12)+'-'+tree.slice(0,12),buildRunId:run,artifactDigest:'sha256:'+'f'.repeat(64),hostingVersion:version+'new',files:224,previewUrl:'https://ays-orbit-360-lab--gi-i66-x.web.app',
    artifactId:'gs://ays-orbit360-firestore-private-backup-646761409743/i66/packages/focal-hosting/'+requestDigest+'/'+request.sourceSha+'/'+run+'/gi-i66-exact-package.tar.gz#1'};
  const journal={generation:request.generation,request:{scope:'FRONTEND_ONLY',scopeId:'INSURER_EDITOR_STATE_PRESERVATION',target,previous:{hostingVersion:live.liveHostingVersion},approvalBlob:a('1')}};
  const body={...journal,phase:'COMMITTED',receipt:{blob:a('2'),commit:a('3'),runId:'r'},liveUi:{receiptBlob:a('4')}};
  return {before:read(P.cp),changes:control.closeFiles(read,journal,body)};
}
test('the pending operational request keeps its next step in every view',()=>{
  const {before,changes}=closed(),cp=changes[P.cp],cursor=cp.i66ActiveRecoveryCursor,progress=changes[cursor.currentEvidencePath];
  const next=before.i66ActiveRecoveryCursor.lastTerminalOperationalAttempt.next;
  for(const value of [cursor.next,cursor.nextAction,cp.nextAction,cp.i66OperationalContinuation20261115.currentWork,changes[P.state].nextAction,
    progress.next,progress.immediateExecution.next,progress.currentSuccessorPlan.releaseNext])assert.equal(value,next);
  assert.equal(cursor.currentEvidenceBlobSha,control.blob(control.serial(progress)));
});
test('the scoped Preview keeps its signed predecessor only across an exact Hosting-only release',()=>{
  const transport=closed().changes[P.transport];
  assert.equal(release.candidateForPhase(transport,'preview').sourceSha,transport.scopedBackendPreviewI66.sourceSha);
  for(const mutate of [t=>{t.currentPhysicalHostingRelease.backendFunctionsChanged=1;},t=>{delete t.lastConsumedFocalHostingRelease;},
    t=>{t.lastConsumedFocalHostingRelease.artifactDigest='sha256:'+'0'.repeat(64);},t=>{t.previousPhysicalHostingRelease.sourceSha=a('9');},
    t=>{delete t.currentPhysicalHostingRelease.focalHosting;}]){
    const t=structuredClone(transport);mutate(t);assert.throws(()=>release.candidateForPhase(t,'preview'));
  }
  assert.throws(()=>release.candidateForPhase(transport,'live'));
});
test('a second Hosting-only release in a row reaches the same signed predecessor through the receipts',()=>{
  const transport=closed(SECOND).changes[P.transport];
  assert.equal(transport.previousPhysicalHostingRelease.focalHosting.generation,4);
  assert.equal(release.candidateForPhase(transport,'preview').sourceSha,transport.scopedBackendPreviewI66.sourceSha);
  for(const mutate of [t=>{t.previousPhysicalHostingRelease.artifactDigest='sha256:'+'0'.repeat(64);},t=>{t.previousPhysicalHostingRelease.focalHosting.generation=3;},
    t=>{t.previousPhysicalHostingRelease.liveHostingVersion=version+'other';},t=>{t.lastConsumedFocalHostingRelease.request.previousReceiptBlob=a('0');},
    t=>{delete t.lastConsumedFocalHostingRelease.request.previousReceiptBlob;},t=>{delete t.previousPhysicalHostingRelease.focalHosting;},
    t=>{t.scopedBackendPreviewI66.currentPhysicalLiveArtifactDigest='sha256:'+'1'.repeat(64);}]){
    const t=structuredClone(transport);mutate(t);assert.throws(()=>release.candidateForPhase(t,'preview'));
  }
});
