'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),path=require('node:path');
const {execFileSync}=require('node:child_process');
const planner=require('./gravicentra-i6-6-focal-hosting-composition.cjs');
const authority=require('./gravicentra-i6-6-frontend-preview-authority.cjs');
const repo=process.env.GI_COBROS_PROJECTION_REPO||path.resolve(__dirname,'..');
const pData={path:'orbit360-platform/data/store-firestore-product-operational-p0.js',sourceBefore:'d9b6806958da950f7a3aff28ca8b164220f827d6',sourceAfter:'f256d8774a61fed1564b871d94e969b4dfeef695',servedBefore:'0138ba3d11b767d38a664db76e8a4d4b2c948919',servedAfter:'743ec7f1776d881fdbd6e54df14d4b3fc4cb60fa'};
const pModule={path:'orbit360-platform/modules/cobros.js',sourceBefore:'65aae3301eb3f0727389c6874b1f12d9f699d320',sourceAfter:'57aa6cd3425782962cd4e1fc10b5801d202957e5',servedBefore:'b7813be360a778cd199579cc3898a0179f2e3c2a',servedAfter:'b1646a91623c955e9f1faa75d61ced13f32db458'};
const read=id=>execFileSync('git',['cat-file','blob',id],{cwd:repo,maxBuffer:64*1024*1024});
const one=p=>planner.projectedOwner(repo,p.path,read(p.sourceAfter),read(p.servedBefore),p);
const wrong='f'.repeat(40),id='I6_6_COBROS_AUTHENTICATED_DETAIL_20261225';
function input() {
 const receiptPath='artifacts/orbit360-recovery/release-control/I6_6_FRONTEND_E00003_RECEIPT.json';
 const previousReceiptBlob='11fdb3bee494541513482666d6215f45cbad0567';
 const physical={artifactId:14873426438,artifactDigest:'sha256:7cb782848a45083047c4899bc30c13bf5be46429607e42597d09342becfc9acc',sourceSha:'65c825b2808a615ca4195bdde6689dbdbe3193b2',buildId:'gi-i66-65c825b2808a-57f234755dc1'};
 const hostingVersion='sites/ays-orbit-360-lab/versions/332999a55b189108';
 const rows=[pData,pModule].map(x=>({...x}));
 return {request:{schema:'GI_I66_FOCAL_HOSTING_REQUEST_V1',scope:'HOSTING_ONLY',generation:4,previousReceiptPath:receiptPath,previousReceiptBlob,protectedPreviewRequestVersion:35,changes:[id],servedOwnerProjections:rows},
 control:{gateState:{gates:{I6:{activeSubgate:'I6.6'}}},currentExecutionDecisionPointer:'current',current:{...physical,hostingVersion,generation:3,receiptPath,receiptGitBlobSha:previousReceiptBlob}},
 transport:{frontendReleaseSequence:3,currentPhysicalHostingRelease:{...physical,liveHostingVersion:hostingVersion},frontendPreviewRequest:{version:35},forbidBackendFunctionDeploy:true,forbidFirestoreRulesDataAuthWrites:true},
 receipt:{generation:3,target:{...physical,hostingVersion}},
 manifestChanges:[{id,approvedByDirection:true,paths:rows.map(x=>({path:x.path,gitBlobSha:x.sourceAfter}))}],
 pins:rows.map(x=>({path:x.path,before:x.servedBefore,after:x.servedAfter,projection:{...x}}))};
}
test('original planner yields exact unchanged physical Cobros blob using selective canonical checkpoint',()=>assert.deepEqual(one(pModule),read(pModule.servedAfter)));
test('original planner composes the two canonical owners into the exact retained physical pair and authority accepts both',()=>{
 const f=input();assert.deepEqual(one(pData),read(pData.servedAfter));assert.deepEqual(one(pModule),read(pModule.servedAfter));assert.equal(authority.admitFocalHostingRequest(f),true);
});
test('selective module owner cannot be attached to a different approved change',()=>{
 const f=input();f.request.changes=['UNRELATED'];f.manifestChanges[0].id='UNRELATED';assert.throws(()=>authority.admitFocalHostingRequest(f),/SELECTIVE_CHANGE/);
});
test('selective module owner requires exact canonical data companion, not a direct data pin',()=>{
 const f=input();f.request.servedOwnerProjections.shift();delete f.pins[0].projection;f.manifestChanges[0].paths[0].gitBlobSha=pData.servedAfter;assert.throws(()=>authority.admitFocalHostingRequest(f),/CANONICAL_DATA_PROJECTION_REQUIRED/);
});
for (const k of ['sourceBefore','sourceAfter','servedBefore','servedAfter'])test('mutated selective module '+k+' rejected even if the signed projection is internally coherent',()=>{
 const f=input();f.request.servedOwnerProjections[1][k]=wrong;f.pins[1].projection[k]=wrong;
 if(k==='sourceAfter')f.manifestChanges[0].paths[1].gitBlobSha=wrong;
 if(k==='servedBefore')f.pins[1].before=wrong;
 if(k==='servedAfter')f.pins[1].after=wrong;
 assert.throws(()=>authority.admitFocalHostingRequest(f));
});
test('planner refuses mutated canonical bytes before selective reconstruction',()=>{
 const b=Buffer.concat([read(pModule.sourceAfter),Buffer.from('\n')]);assert.throws(()=>planner.projectedOwner(repo,pModule.path,b,read(pModule.servedBefore),pModule),/FOCAL_PROJECTION_SOURCE/);
});
test('planner refuses mutated served bytes before selective reconstruction',()=>{
 const b=Buffer.concat([read(pModule.servedBefore),Buffer.from('\n')]);assert.throws(()=>planner.projectedOwner(repo,pModule.path,read(pModule.sourceAfter),b,pModule),/FOCAL_PROJECTION_SERVED/);
});
test('planner refuses substituted projected physical hash for otherwise exact checkpoint bytes',()=>{
 assert.throws(()=>planner.projectedOwner(repo,pModule.path,read(pModule.sourceAfter),read(pModule.servedBefore),{...pModule,servedAfter:wrong}));
});
