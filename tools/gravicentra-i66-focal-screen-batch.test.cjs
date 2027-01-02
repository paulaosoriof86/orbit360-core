'use strict';

// Release 5 (the screen batch) is checked at its own source over the version it
// replaced; release 6 (the corrections) likewise; release 7 (the premium layer) at HEAD.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const {execFileSync} = require('node:child_process');
const pkg = require('./gravicentra-i6-6-cloud-build-package.cjs');
const focal = require('./gravicentra-i6-6-focal-hosting-composition.cjs');
const {admitFocalHostingRequest} = require('./gravicentra-i6-6-frontend-preview-authority.cjs');
const repo = path.join(__dirname,'..');
const git = (...args) => execFileSync('git',args,{cwd:repo,maxBuffer:1<<28}).toString().trim();
const AT = '360f9def33cbf6436cf2af29fcf641c6419f20bb';
const jsonOf = (at,file) => JSON.parse(git('cat-file','blob',at+':'+file)), json = file => jsonOf(AT,file);
const readBlob = (at,file) => git('rev-parse',at+':'+file);
const BATCH = require('./gravicentra-i66-frontend-promotion-owner.cjs').screenBatchUnit;
const control = json(pkg.C.control), transport = json(pkg.C.transport);
const accepted = json(transport.currentPhysicalHostingRelease.receipt);
const SERVED = focal.servedTree(repo,transport,accepted);
const changes = json(pkg.C.manifest).changes.filter(row=>BATCH.includes(row.id));

function admission() {
  const pins = [...new Set(changes.flatMap(row=>row.paths.map(p=>p.path)))].filter(p=>p.startsWith('orbit360-platform/')).sort()
    .map(file=>({path:file,before:git('rev-parse',SERVED+':'+file),after:git('rev-parse',AT+':'+file)}));
  const row = {artifactId:1,artifactDigest:'sha256:'+'9'.repeat(64),sourceSha:'a'.repeat(40),buildId:'b'};
  const current = {...row,hostingVersion:'v',generation:4,receiptPath:'r.json',receiptGitBlobSha:'c'.repeat(40)};
  return {request:{schema:'GI_I66_FOCAL_HOSTING_REQUEST_V1',scope:'HOSTING_ONLY',generation:5,changes:changes.map(c=>c.id),
      protectedPreviewRequestVersion:35,previousReceiptBlob:current.receiptGitBlobSha,previousReceiptPath:'r.json'},
    control:{gateState:{gates:{I6:{activeSubgate:'I6.6'}}},currentExecutionDecisionPointer:'current',current},
    transport:{frontendReleaseSequence:4,currentPhysicalHostingRelease:{...row,liveHostingVersion:'v'},frontendPreviewRequest:{version:35},
      forbidBackendFunctionDeploy:true,forbidFirestoreRulesDataAuthWrites:true},
    receipt:{target:{...row,hostingVersion:'v'},generation:4},manifestChanges:structuredClone(changes),pins,
    backendPins:focal.deployedBackendPins(repo,AT,control)};
}

test('the batch is admitted over the callable already deployed in LIVE',()=>{
  const data = admission();
  assert.equal(changes.length,BATCH.length);
  assert.deepEqual(Object.keys(data.backendPins),['functions/cobros-reconciliation-domain.js','functions/payment-inference-engine.js']);
  assert.equal(admitFocalHostingRequest(data),true);
});

test('every first preimage in the receipts is the blob served in LIVE',()=>{
  const first = new Map();
  for (const change of changes) {
    const seal = json(change.receipt);
    for (const pin of focal.sourceReceiptPins(change,seal,AT,readBlob)) {
      if (pin.path.startsWith('orbit360-platform/') && !first.has(pin.path)) first.set(pin.path,pin.beforeBlob);
    }
  }
  for (const pin of admission().pins) assert.equal(first.get(pin.path),pin.before,pin.path);
});

test('a callable that is not fully deployed keeps the screen out',()=>{
  for (const change of [c=>{c.status='PREVIEW_DEPLOYED';},c=>{c.providerStages.LIVE_DEPLOYED.trafficPercent=50;}]) {
    const altered = structuredClone(control); change(altered.i66ScopedFunctionRelease);
    assert.deepEqual(focal.deployedBackendPins(repo,AT,altered),{});
  }
  assert.throws(()=>admitFocalHostingRequest({...admission(),backendPins:{}}),/FOCAL_BACKEND_DEPENDENCY/);
  const old = admission(); old.backendPins['functions/cobros-reconciliation-domain.js']='0'.repeat(40);
  assert.throws(()=>admitFocalHostingRequest(old),/FOCAL_BACKEND_NOT_DEPLOYED/);
});

test('other backend files and other stores stay out',()=>{
  const backend = admission(); backend.manifestChanges[0].paths.push({path:'functions/bootstrap.js',gitBlobSha:'1'.repeat(40)});
  assert.throws(()=>admitFocalHostingRequest(backend),/FOCAL_BACKEND_DEPENDENCY/);
  const store = admission(); store.manifestChanges[0].paths.push({path:'orbit360-platform/data/store.js',gitBlobSha:'1'.repeat(40)});
  assert.throws(()=>admitFocalHostingRequest(store));
});

test('a receipt that seals another blob is refused',()=>{
  const change = changes.find(row=>row.id.includes('STARTUP')), seal = json(change.receipt);
  seal.sourcePaths[0].gitBlobSha='0'.repeat(40);
  assert.throws(()=>focal.earlierReceiptPins(change,seal),/FOCAL_RECEIPT_OWNER/);
  const sealed = json(change.receipt);
  assert.throws(()=>focal.sourceReceiptPins(change,sealed,AT,()=>'0'.repeat(40)),/FOCAL_EARLIER_RECEIPT_DRIFT/);
  assert.throws(()=>focal.sourceReceiptPins({...change,id:'UNLISTED'},sealed,AT,readBlob));
});

test('the served tree is rebuilt from the consumed request in a clone that lacks it',()=>{
  const fs = require('node:fs'), os = require('node:os');
  const temp = fs.mkdtempSync(path.join(os.tmpdir(),'gi-served-'));
  try {
    const clone = path.join(temp,'c');
    execFileSync('git',['clone','-q','--no-checkout','--no-tags','--single-branch','file://'+repo,clone],{stdio:'ignore'});
    assert.throws(()=>execFileSync('git',['-C',clone,'cat-file','-e',SERVED],{stdio:'ignore'}));
    assert.equal(focal.servedTree(clone,transport,accepted),SERVED);
  } finally { fs.rmSync(temp,{recursive:true,force:true}); }
  const other = structuredClone(transport); other.lastConsumedFocalHostingRelease.request.changes.push('OTHER');
  assert.throws(()=>focal.servedTree(repo,other,accepted),/FOCAL_SERVED_REQUEST_DRIFT/);
});

test('the corrections release composes over LIVE and keeps the quote screen that LIVE serves',()=>{
  const {correctionUnit} = require('./gravicentra-i66-frontend-promotion-owner.cjs');
  const head = git('rev-parse','187b4bdce7963af52042e2f149b96a14dcf6b881'), now = jsonOf(head,pkg.C.transport), live = jsonOf(head,now.currentPhysicalHostingRelease.receipt);
  const served = focal.servedTree(repo,now,live), change = jsonOf(head,pkg.C.manifest).changes.find(row=>row.id===correctionUnit[0]);
  const pins = jsonOf(head,change.receipt).pins.filter(p=>p.path.startsWith('orbit360-platform/'));
  const other = pins.filter(p=>git('rev-parse',served+':'+p.path)!==p.beforeBlob).map(p=>p.path);
  assert.deepEqual(other,['orbit360-platform/modules/cotizador.js']);
  const backend = focal.deployedBackendPins(repo,head,jsonOf(head,pkg.C.control));
  for (const row of change.paths.filter(p=>p.path.startsWith('functions/'))) assert.equal(backend[row.path],row.gitBlobSha);
  const update = jsonOf(head,'artifacts/orbit360-recovery/release-control/I6_6_CORRECTIONS_FUNCTIONS_UPDATE_20270101.json');
  update.functions[0].sha256='0'.repeat(64);assert.throws(()=>focal.updatedBackendPins(repo,head,update),/SOURCE_DRIFT/);
  update.order='ANY';assert.throws(()=>focal.updatedBackendPins(repo,head,update));
});

test('the premium release starts from the exact files LIVE serves and declares every new one',()=>{
  const {premiumUnit} = require('./gravicentra-i66-frontend-promotion-owner.cjs'), C = pkg.C;
  const now = jsonOf('HEAD',C.transport), live = jsonOf('HEAD',now.currentPhysicalHostingRelease.receipt);
  if (live.generation !== 6) return;
  const served = focal.servedTree(repo,now,live), change = jsonOf('HEAD',C.manifest).changes.find(row=>row.id===premiumUnit[0]);
  const files = new Set(git('ls-tree','-r','--name-only',served).split('\n'));
  const pins = jsonOf('HEAD',change.receipt).pins;
  for (const p of pins) {
    assert.equal(files.has(p.path)?git('rev-parse',served+':'+p.path):focal.ABSENT,p.beforeBlob,p.path);
    assert.equal(git('rev-parse','HEAD:'+p.path),p.afterBlob,p.path);
  }
  const row = live.target, current = {...row,hostingVersion:'v',generation:6,receiptPath:'r.json',receiptGitBlobSha:'c'.repeat(40)};
  const input = () => ({request:{schema:'GI_I66_FOCAL_HOSTING_REQUEST_V1',scope:'HOSTING_ONLY',generation:7,changes:[...premiumUnit],protectedPreviewRequestVersion:35,previousReceiptPath:'r.json',previousReceiptBlob:'c'.repeat(40)},
    control:{gateState:{gates:{I6:{activeSubgate:'I6.6'}}},currentExecutionDecisionPointer:'now',now:current},
    transport:{frontendReleaseSequence:6,currentPhysicalHostingRelease:{...row,liveHostingVersion:'v'},frontendPreviewRequest:{version:35},forbidBackendFunctionDeploy:true,forbidFirestoreRulesDataAuthWrites:true},
    receipt:{target:{...row,hostingVersion:'v'},generation:6},manifestChanges:[structuredClone(change)],
    pins:pins.map(p=>({path:p.path,before:p.beforeBlob,after:p.afterBlob})).sort((a,b)=>a.path < b.path ? -1 : 1)});
  assert.equal(admitFocalHostingRequest(input()),true);
  for (const path of ['orbit360-platform/assets/tenant/x.png','orbit360-platform/docs/x.html','orbit360-platform/assets/premium/v1/../x.js','orbit360-platform/manifest.webmanifest']) {
    const bad = input(); bad.manifestChanges[0].paths.push({path,gitBlobSha:'1'.repeat(40)}); bad.pins.push({path,before:focal.ABSENT,after:'1'.repeat(40)});
    assert.throws(()=>admitFocalHostingRequest(bad));
  }
});
