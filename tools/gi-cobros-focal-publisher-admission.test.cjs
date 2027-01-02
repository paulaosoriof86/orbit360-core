'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {admitFocalHostingRequest: admit} = require('./gravicentra-i6-6-frontend-preview-authority.cjs');
const rows = [
 ['orbit360-platform/data/store-firestore-product-operational-p0.js','0138ba3d11b767d38a664db76e8a4d4b2c948919','743ec7f1776d881fdbd6e54df14d4b3fc4cb60fa'],
 ['orbit360-platform/modules/cobros.js','b7813be360a778cd199579cc3898a0179f2e3c2a','b1646a91623c955e9f1faa75d61ced13f32db458']
];
const id = 'GI_COBROS_FOCAL_FIXTURE_NOT_A_NATIVE_REQUEST';
function fixture() {
 const receiptPath='artifacts/orbit360-recovery/release-control/I6_6_FRONTEND_E00003_RECEIPT.json';
 const previousReceiptBlob='11fdb3bee494541513482666d6215f45cbad0567';
 const physical={artifactId:14873426438,artifactDigest:'sha256:7cb782848a45083047c4899bc30c13bf5be46429607e42597d09342becfc9acc',
   sourceSha:'65c825b2808a615ca4195bdde6689dbdbe3193b2',buildId:'gi-i66-65c825b2808a-57f234755dc1'};
 const hostingVersion='sites/ays-orbit-360-lab/versions/332999a55b189108';
 return {
   request:{schema:'GI_I66_FOCAL_HOSTING_REQUEST_V1',scope:'HOSTING_ONLY',generation:4,previousReceiptPath:receiptPath,
     previousReceiptBlob,protectedPreviewRequestVersion:35,changes:[id]},
   control:{gateState:{gates:{I6:{activeSubgate:'I6.6'}}},currentExecutionDecisionPointer:'current',
     current:{...physical,hostingVersion,generation:3,receiptPath,receiptGitBlobSha:previousReceiptBlob}},
   transport:{frontendReleaseSequence:3,currentPhysicalHostingRelease:{...physical,liveHostingVersion:hostingVersion},
     frontendPreviewRequest:{version:35},forbidBackendFunctionDeploy:true,forbidFirestoreRulesDataAuthWrites:true},
   receipt:{generation:3,target:{...physical,hostingVersion}},
   manifestChanges:[{id,approvedByDirection:true,paths:rows.map(([path,,gitBlobSha])=>({path,gitBlobSha}))}],
   pins:rows.map(([path,before,after])=>({path,before,after}))
 };
}
function dataProjection(f) {
 const [pin]=f.pins;
 const projection={path:pin.path,sourceBefore:'d9b6806958da950f7a3aff28ca8b164220f827d6',
   sourceAfter:'f256d8774a61fed1564b871d94e969b4dfeef695',servedBefore:pin.before,servedAfter:pin.after};
 f.request.servedOwnerProjections=[projection];pin.projection={...projection};
 f.manifestChanges[0].paths[0].gitBlobSha=projection.sourceAfter;
}
test('focal Cobros exact physical pair passes the pure authority predicate; no runtime admission',()=>assert.equal(admit(fixture()),true));
test('only the physically verified SOURCE data projection serves the same pair',()=>{const f=fixture();dataProjection(f);assert.equal(admit(f),true);});
const wrong='f'.repeat(40);
const cases=[
 ['other data owner', f=>{const path='orbit360-platform/data/other.js';f.manifestChanges[0].paths[0].path=path;f.pins[0].path=path;}],
 ['different data SOURCE pin', f=>{f.manifestChanges[0].paths[0].gitBlobSha=wrong;f.pins[0].after=wrong;}],
 ['different physical data preimage', f=>{f.pins[0].before=wrong;}],
 ['missing Cobros companion', f=>{f.manifestChanges[0].paths.pop();f.pins.pop();}],
 ['wrong Cobros companion postimage', f=>{f.manifestChanges[0].paths[1].gitBlobSha=wrong;f.pins[1].after=wrong;}],
 ['wrong Cobros companion preimage', f=>{f.pins[1].before=wrong;}],
 ['additional core owner', f=>{const path='orbit360-platform/core/other.js';f.manifestChanges[0].paths.unshift({path,gitBlobSha:wrong});f.pins.unshift({path,before:'e'.repeat(40),after:wrong});}],
 ['backend dependency', f=>{f.manifestChanges[0].paths.push({path:'functions/other.js',gitBlobSha:wrong});}],
 ['unapproved manifest', f=>{f.manifestChanges[0].approvedByDirection=false;}],
 ['missing manifest', f=>{f.manifestChanges=[];}],
 ['consumed sequence', f=>{f.request.generation=3;}],
 ['different protected reservation', f=>{f.request.protectedPreviewRequestVersion=34;}],
 ['backend enabled', f=>{f.transport.forbidBackendFunctionDeploy=false;}],
 ['data writes enabled', f=>{f.transport.forbidFirestoreRulesDataAuthWrites=false;}],
 ['different physical source despite internally coherent control', f=>{f.control.current.sourceSha=wrong;f.transport.currentPhysicalHostingRelease.sourceSha=wrong;f.receipt.target.sourceSha=wrong;}],
 ['different physical receipt despite internally coherent control', f=>{f.control.current.receiptGitBlobSha=wrong;f.request.previousReceiptBlob=wrong;}],
 ['different physical version despite internally coherent control', f=>{const v='sites/ays-orbit-360-lab/versions/other';f.control.current.hostingVersion=v;f.transport.currentPhysicalHostingRelease.liveHostingVersion=v;f.receipt.target.hostingVersion=v;}],
 ['different physical artifact despite internally coherent control', f=>{const v='sha256:'+'e'.repeat(64);f.control.current.artifactDigest=v;f.transport.currentPhysicalHostingRelease.artifactDigest=v;f.receipt.target.artifactDigest=v;}],
 ['projection sourceBefore drift', f=>{dataProjection(f);f.request.servedOwnerProjections[0].sourceBefore=wrong;f.pins[0].projection.sourceBefore=wrong;}],
 ['alternate SOURCE without required projection', f=>{f.manifestChanges[0].paths[0].gitBlobSha='f256d8774a61fed1564b871d94e969b4dfeef695';}],
 ['unapproved module projection', f=>{const pin=f.pins[1],p={path:pin.path,sourceBefore:pin.before,sourceAfter:pin.after,servedBefore:pin.before,servedAfter:pin.after};f.request.servedOwnerProjections=[p];pin.projection={...p};}],
 ['projection sourceAfter drift', f=>{dataProjection(f);f.request.servedOwnerProjections[0].sourceAfter=wrong;f.pins[0].projection.sourceAfter=wrong;}]
];
for (const [name, mutate] of cases) test('reject Cobros focal '+name,()=>{const f=fixture();mutate(f);assert.throws(()=>admit(f));});
test('an independently approved core-only predicate remains unchanged, no data exception used',()=>{
 const f=fixture(); const path='orbit360-platform/core/independent-fixture.js';
 f.manifestChanges[0].paths=[{path,gitBlobSha:wrong}];f.pins=[{path,before:'e'.repeat(40),after:wrong}];
 assert.equal(admit(f),true);
});
