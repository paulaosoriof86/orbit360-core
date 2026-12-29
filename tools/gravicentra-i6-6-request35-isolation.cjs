'use strict';
// Exact, read-only boundary for the already-compensated request35 Preview.
// This does not admit a retry or create a claim. The original provider verifier
// still owns admission, retained bytes, current compensation and create-once CAS.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {execFileSync,spawnSync}=require('node:child_process');
const os=require('node:os');
const SOURCE='16e3a70baf4e31ef8453173990f32a398c65e59b';
const DIGEST='sha256:1c562090b276b5aee913f9109aed5903f0450ffb582d89e0347a69853c1223ec';
const ARTIFACT='gs://ays-orbit360-firestore-private-backup-646761409743/i66/packages/request-35/'+SOURCE+'/792b85b8-f1fb-4353-9ef8-b9f1e1f94065/gi-i66-exact-package.tar.gz#1795599998078235';
const BUILD='9723b53c-8f8b-4f6e-80b6-960c2fcb8674';
const CLAIM=Object.freeze({uri:'gs://ays-orbit360-firestore-private-backup-646761409743/i66/operational-locks/request-35-preview-'+SOURCE+'-'+DIGEST.slice(7)+'.json',generation:'1795629238200879',sha256:'94dc51ff44392d5f9e65ce15006a631d78fea0f3eab74aa74da016c9cebfd579',bytes:737});
const HOLD='gs://ays-orbit360-firestore-private-backup-646761409743/i66/operational-attempts/'+BUILD+'/hold.json';
const MANIFEST='artifacts/orbit360-recovery/release-control/I6_6_APPROVED_PRODUCT_DELTA_MANIFEST_20261110.json';
const MANIFEST_BLOB='9f77b707660dbd382ba2e70fec52a185f020ba16';
const PINS=Object.freeze([
 ['functions/cobros-reconciliation-domain.js','3d84423fd985841c6f9b230dcf729b41f2512556','f673af776484431295aa7e4b20ae26d3b09eab7e'],
 ['orbit360-platform/core/backend-lab-receipts-portfolio-native-bridge-v20260801.js','1866fd392be49b8506c83d1392092a715b3983dd','108e1787d725a7a0dc2bbde3293c5eb61d04fe52'],
 ['orbit360-platform/core/notify.js','fff4dde919e329e52685c40c42aece4f57bfbdad','baed31a4740b9532230d38d3a283360dd52547e9'],
 ['orbit360-platform/core/quote-comparison-contracts-v1203-refinements.js','8da9767f36f2538145e2a714b1f9fdb77b80078a','7612488cd8bc4d0b4527c595e4fed8cb4c7011b5'],
 ['orbit360-platform/core/quote-comparison-contracts-v1203.js','c3342d5fc94661a9f23563e4b1c644346dd10fb3','8d003a0fe21fdae459a6bae3357fcc3ad4f35509'],
 ['orbit360-platform/modules/cobros.js','e86ea782c6aacf97fe4ab4900ed40dec07537a22','65aae3301eb3f0727389c6874b1f12d9f699d320'],
 ['orbit360-platform/modules/comparativo-v1203-operational-bridge.js','cf3dce3d88f31de23b00dbfe0066831637f2766a','f8b92bd2c34e9459a1ebe803d6a22b5598f5124c'],
 ['orbit360-platform/modules/comparativo.js','982881a4c1e2f95be95428bd3f9f23360a9a2d5f','a1ee870118c9b7a8bd9853839f8c25409813a6c7'],
 ['orbit360-platform/modules/correo.js','6475f4c66c74abdc4224329c37c9a3024b3c4c85','69f87b50ad23ea3cdff9836dd6849e24163e6ec9'],
 ['orbit360-platform/modules/cotizador-v1203-source-gate.js','87882325e73c6e66e5e82fbef4246208a22b719a','ae011c308914932b54d8fc9b839a3c0d7690d0de'],
 ['orbit360-platform/modules/cotizador.js','bed763e25072d7cd59333b6a4a655ba5c32219f8','37351dfc4c22b27cce0e854370d77e2be4510f14']
].map(Object.freeze));
const PATHS=Object.freeze(PINS.map(r=>r[0]).sort());
const need=(v,c)=>assert.ok(v,'I66_NATIVE_OPERATIONAL_NO_PRODUCT_CHANGE_'+c);
const equal=(a,b,c)=>assert.deepEqual(a,b,'I66_NATIVE_OPERATIONAL_NO_PRODUCT_CHANGE_'+c);
const reader=cwd=>(...args)=>execFileSync('git',args,{cwd,stdio:'pipe',maxBuffer:64*1024*1024});
const text=(read,...args)=>String(read(...args)).trimEnd();
const rows=(read,...args)=>String(read(...args)).split('\0').filter(Boolean).sort();
function verifyExactScope(p,phase){
 const r=p.providerBinding?.compensatedRetry;
 equal([phase,p.sourceSha,p.artifactId,p.artifactDigest,p.providerBinding?.requestVersion],['preview',SOURCE,ARTIFACT,DIGEST,35],'EXACT_PREVIEW_RETRY');
 need(r&&r.schema==='GI_I66_COMPENSATED_RETRY_REFERENCE_V1'&&r.admission?.commit,'COMPENSATED_ADMISSION_REQUIRED');
 equal([r.phase,r.requestVersion,r.sourceSha,r.artifactId,r.artifactDigest,r.priorBuildId],['preview',35,SOURCE,ARTIFACT,DIGEST,BUILD],'RETRY_IDENTITY');
 equal(r.priorClaim,CLAIM,'CONSUMED_CLAIM');
 equal([r.hold?.uri,r.hold?.generation,r.hold?.bytes],[HOLD,'1795630563546835',21617],'RETAINED_HOLD');
 need(/^[a-f0-9]{64}$/.test(r.hold?.sha256||''),'HOLD_HASH_REQUIRED');
 equal([p.makeIngressComposite,p.syntheticRecordsOnly,p.noRealFinancialOrCustomerWrites],[true,true,true],'SYNTHETIC_SCOPE');
}
function verifyCommittedDrift(p,{phase,head,productPaths,read}){
 verifyExactScope(p,phase);
 equal(rows(read,'diff','--no-renames','--name-only','-z',SOURCE,head,'--',...productPaths),PATHS,'EXACT_INDEPENDENT_DELTA');
 equal(text(read,'rev-parse',head+':'+MANIFEST),MANIFEST_BLOB,'APPROVED_MANIFEST');
 for(const [file,before,after] of PINS)equal([text(read,'rev-parse',SOURCE+':'+file),text(read,'rev-parse',head+':'+file)],[before,after],'APPROVED_BLOB_'+file);
 return PATHS.slice();
}
function verifyIsolatedWorktree({cwd,source,paths,productPaths,read=reader(cwd),readFile=fs.readFileSync,lstat=fs.lstatSync}){
 // Linked worktree only; never change the authority checkout itself.
 const root=fs.realpathSync(cwd),gitDir=path.resolve(cwd,text(read,'rev-parse','--git-dir')),common=path.resolve(cwd,text(read,'rev-parse','--git-common-dir'));
 equal(fs.realpathSync(text(read,'rev-parse','--show-toplevel')),root,'WORKTREE_ROOT');need(gitDir!==common,'LINKED_WORKTREE_REQUIRED');
 equal(rows(read,'diff','--cached','--name-only','-z','HEAD','--'),[],'INDEX_UNCHANGED');
 equal(rows(read,'diff','--no-renames','--name-only','-z','HEAD','--'),[...paths].sort(),'ONLY_FROZEN_PRODUCT_OVERLAY');
 equal(rows(read,'diff','--no-renames','--name-only','-z',source,'--',...productPaths),[],'FROZEN_PRODUCT_BYTES');
 equal(rows(read,'ls-files','--others','-z','--',...productPaths),[],'NO_UNTRACKED_PRODUCT');
 // Reject flags that could hide modified tracked files from diff.
 const tracked=String(read('ls-files','-v','-z','--',...productPaths)).split('\0').filter(Boolean);
 need(tracked.every(line=>line.startsWith('H ')),'NO_HIDDEN_INDEX_FLAGS');
 for(const file of paths){const full=path.join(root,file);need(lstat(full).isFile()&&!lstat(full).isSymbolicLink(),'REGULAR_FROZEN_FILE');equal(Buffer.from(readFile(full)),Buffer.from(read('show',source+':'+file)),'FROZEN_FILE_BYTES_'+file);}
 return true;
}
function verify(p,{phase,head,cwd,stage,productPaths,read=reader(cwd),readFile=fs.readFileSync}){
 need(stage==='preflight'||stage==='runtime','STAGE');
 const paths=verifyCommittedDrift(p,{phase,head,productPaths,read});
 if(stage==='preflight'){
  equal(rows(read,'diff','--no-renames','--name-only','-z','HEAD','--'),[],'AUTHORITY_WORKTREE_CLEAN');
  equal(rows(read,'diff','--cached','--name-only','-z','HEAD','--'),[],'AUTHORITY_INDEX_CLEAN');
  equal(rows(read,'ls-files','--others','--exclude-standard','-z','--',...productPaths),[],'NO_UNTRACKED_PRODUCT');
 }else verifyIsolatedWorktree({cwd,source:SOURCE,paths,productPaths,read,readFile});
 return {status:stage==='preflight'?'EXACT_INDEPENDENT_DELTA_NOT_RUNTIME_ADMISSION':'FROZEN_PRODUCT_WORKTREE_VERIFIED',paths,sourceSha:SOURCE,artifactDigest:DIGEST};
}
// The only output from this adapter is the original worker's provider artifacts.
// The authoritative checkout is never reset, edited, committed or pushed.
function runFrozenWorker({cwd,authorityHead,source,paths,productPaths,tool,args,outputs,providerDir='.i66-provider',env=process.env,spawn=spawnSync}){
 const authority=fs.realpathSync(cwd),read=reader(authority);
 equal(text(read,'rev-parse','HEAD'),authorityHead,'ORIGINAL_AUTHORITY_HEAD');
 equal(rows(read,'diff','--name-only','-z','HEAD','--'),[],'ORIGINAL_AUTHORITY_CLEAN');
 need(typeof tool==='string'&&/^tools\/[A-Za-z0-9_.-]+\.cjs$/.test(tool),'EXACT_WORKER_PATH');
 need(Array.isArray(outputs)&&new Set(outputs).size===outputs.length&&outputs.every(f=>/^[A-Za-z0-9_.-]+$/.test(f)&&f!=='.'&&f!=='..'),'CLOSED_OUTPUT_NAMES');
 for(const f of outputs)need(!fs.existsSync(path.join(authority,f)),'OUTPUT_ALREADY_EXISTS');
 const sdk=path.join(authority,providerDir);need(fs.statSync(sdk).isDirectory(),'EXISTING_PROVIDER_SDK');
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'gi-i66-request35-isolation-')),work=path.join(root,'checkout');
 let registered=false,result;
 try{
  read('worktree','add','--quiet','--detach',work,authorityHead);registered=true;
  reader(work)('restore','--source='+source,'--worktree','--',...paths);
  verifyIsolatedWorktree({cwd:work,source,paths,productPaths});
  fs.symlinkSync(sdk,path.join(work,providerDir),'dir');
  result=spawn(process.execPath,[path.join(work,tool),...args],{cwd:work,env,stdio:'inherit'});
  // Recheck on both success and failure, before copying only declared outputs.
  verifyIsolatedWorktree({cwd:work,source,paths,productPaths});
  for(const f of outputs){const file=path.join(work,f);if(fs.existsSync(file)){need(fs.lstatSync(file).isFile()&&!fs.lstatSync(file).isSymbolicLink(),'REGULAR_OUTPUT');fs.copyFileSync(file,path.join(authority,f),fs.constants.COPYFILE_EXCL);}}
  need(!result.error&&result.status===0,'ORIGINAL_WORKER_FAILED');return true;
 }finally{
  if(registered)read('worktree','remove','--force',work);
  fs.rmSync(root,{recursive:true,force:true});
  equal(text(read,'rev-parse','HEAD'),authorityHead,'AUTHORITY_HEAD_PRESERVED');
  equal(rows(read,'diff','--name-only','-z','HEAD','--'),[],'AUTHORITY_BYTES_PRESERVED');
 }
}
module.exports={SOURCE,DIGEST,ARTIFACT,BUILD,CLAIM,HOLD,MANIFEST,MANIFEST_BLOB,PINS,PATHS,verifyExactScope,verifyCommittedDrift,verifyIsolatedWorktree,verify,runFrozenWorker};
