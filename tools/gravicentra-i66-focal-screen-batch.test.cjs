'use strict';

// The improvements that LIVE still lacks go out as one screen release over the
// served product, because several share owners and their callable is deployed.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const {execFileSync} = require('node:child_process');
const pkg = require('./gravicentra-i6-6-cloud-build-package.cjs');
const focal = require('./gravicentra-i6-6-focal-hosting-composition.cjs');
const {admitFocalHostingRequest} = require('./gravicentra-i6-6-frontend-preview-authority.cjs');
const repo = path.join(__dirname,'..');
const git = (...args) => execFileSync('git',args,{cwd:repo,maxBuffer:1<<28}).toString().trim();
const json = file => JSON.parse(git('cat-file','blob','HEAD:'+file));
const readBlob = (at,file) => git('rev-parse',at+':'+file);
const SERVED = '65c825b2808a615ca4195bdde6689dbdbe3193b2';
const BATCH = [
  'I6_6_CANONICAL_FUTURE_PENDING_BALANCE_PROOF_20261124',
  'I6_6_STARTUP_PENDING_READ_RETRY_20261124',
  'I6_6_DIRECT_RENEWAL_AND_ISSUED_ENDORSEMENT_ENTRY_20261124',
  'I6_6_R51_DOCUMENTARY_TOLERANCE_AND_CANONICAL_DOCUMENTARY_PAYMENT_UI_20261124',
  'I6_6_SELECTED_PAYMENT_ATTACHMENT_PRESERVATION_20261124',
  'I6_6_EFFECTIVE_CANCELLATION_DIRECT_OR_OPS_20261124',
  'I6_6_DOCUMENTED_HISTORICAL_PAYMENT_SCOPE_20261125',
  'I6_6_ORDEN_Y_DESGLOSE_DE_RECIBOS_20261126',
];
const control = json(pkg.C.control);
const changes = json(pkg.C.manifest).changes.filter(row=>BATCH.includes(row.id));

function admission() {
  const pins = [...new Set(changes.flatMap(row=>row.paths.map(p=>p.path)))].filter(p=>p.startsWith('orbit360-platform/')).sort()
    .map(file=>({path:file,before:git('rev-parse',SERVED+':'+file),after:git('rev-parse','HEAD:'+file)}));
  const row = {artifactId:1,artifactDigest:'sha256:'+'9'.repeat(64),sourceSha:'a'.repeat(40),buildId:'b'};
  const current = {...row,hostingVersion:'v',generation:4,receiptPath:'r.json',receiptGitBlobSha:'c'.repeat(40)};
  return {request:{schema:'GI_I66_FOCAL_HOSTING_REQUEST_V1',scope:'HOSTING_ONLY',generation:5,changes:changes.map(c=>c.id),
      protectedPreviewRequestVersion:35,previousReceiptBlob:current.receiptGitBlobSha,previousReceiptPath:'r.json'},
    control:{gateState:{gates:{I6:{activeSubgate:'I6.6'}}},currentExecutionDecisionPointer:'current',current},
    transport:{frontendReleaseSequence:4,currentPhysicalHostingRelease:{...row,liveHostingVersion:'v'},frontendPreviewRequest:{version:35},
      forbidBackendFunctionDeploy:true,forbidFirestoreRulesDataAuthWrites:true},
    receipt:{target:{...row,hostingVersion:'v'},generation:4},manifestChanges:structuredClone(changes),pins,
    backendPins:focal.deployedBackendPins(repo,'HEAD',control)};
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
    for (const pin of focal.sourceReceiptPins(change,seal,'HEAD',readBlob)) {
      if (pin.path.startsWith('orbit360-platform/') && !first.has(pin.path)) first.set(pin.path,pin.beforeBlob);
    }
  }
  for (const pin of admission().pins) assert.equal(first.get(pin.path),pin.before,pin.path);
});

test('a callable that is not fully deployed keeps the screen out',()=>{
  for (const change of [c=>{c.status='PREVIEW_DEPLOYED';},c=>{c.providerStages.LIVE_DEPLOYED.trafficPercent=50;}]) {
    const altered = structuredClone(control); change(altered.i66ScopedFunctionRelease);
    assert.deepEqual(focal.deployedBackendPins(repo,'HEAD',altered),{});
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
  assert.throws(()=>focal.sourceReceiptPins(change,sealed,'HEAD',()=>'0'.repeat(40)),/FOCAL_EARLIER_RECEIPT_DRIFT/);
  assert.throws(()=>focal.sourceReceiptPins({...change,id:'UNLISTED'},sealed,'HEAD',readBlob));
});
