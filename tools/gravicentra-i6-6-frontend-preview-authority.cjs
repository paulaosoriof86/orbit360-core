'use strict';
const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const fs = require('node:fs');
const makeScope=require('./gravicentra-i66-make-release-scope.cjs');
const dir = 'artifacts/orbit360-recovery/release-control/';
const transportPath = dir+'I6_6_RELEASE_TRANSPORT_CONTROL_20261110.json';
const manifest = dir+'I6_6_APPROVED_PRODUCT_DELTA_MANIFEST_20261110.json';
const branch = 'recovery/fase-a-clean-20260831';
const git = (...args) => execFileSync('git',args,{encoding:'utf8'}).trim();
const STARTUP_RECEIPT_PATH=dir+'I6_6_STARTUP_PENDING_READ_RETRY_CAUSAL_SOURCE_20261124.json';
const STARTUP_TEST_PATH='tools/gravicentra-i6-6-startup-pending-read-retry.test.cjs';
const STARTUP_PATHS=Object.freeze([
  'orbit360-platform/core/product-hydration-required-optional-p0.js',
  'orbit360-platform/data/store-firestore-product-readonly-p0.js'
]);
const DIRECT_FORMS_RECEIPT_PATH=dir+'I6_6_DIRECT_RENEWAL_AND_ISSUED_ENDORSEMENT_CAUSAL_SOURCE_20261124.json';
const DIRECT_FORMS_RECEIPT_BLOB='844dac30f829bbac5b5a1b4f960cf2d41de03061';
const DIRECT_FORMS_QA_REVISION_RECEIPT_PATH=dir+'I6_6_DIRECT_FORMS_LEGAL_READINESS_AND_PERSONAL_AUTHORITY_CAUSAL_SOURCE_20261124.json';
const DIRECT_FORMS_QA_REVISION_RECEIPT_BLOB='70207f0c0dce31b1412744a9f679ae6734e513a4'; // sealed after composing existing QA owners
const DIRECT_FORMS_QA_REVISION_SOURCE_BASE='74ae28c6e6e6b40f845567c9b00738a58307b3cb';
const DIRECT_FORMS_QA_CHANGED_PATHS=Object.freeze([
  '.github/workflows/gravicentra-i66-privileged-role-three-function-preview-uat.yml',
  'tools/gravicentra-i6-6-carlos-paula-live-direct-renewal-synthetic-uat.cjs',
  'tools/gravicentra-i6-6-direct-forms-signed-driver.test.cjs',
  'tools/gravicentra-i6-6-operational-release-candidate.cjs',
  'tools/gravicentra-i6-6-preview-failure-diagnostics-retention.test.cjs'
]);
const DIRECT_FORMS_PATHS=Object.freeze([
  'orbit360-platform/modules/issuance-endosos-v1201-bridge.js',
  'orbit360-platform/modules/renewals-v1200-operational-bridge.js'
]);
const DIRECT_FORMS_QA_PATHS=Object.freeze([
  'tools/gravicentra-i6-6-carlos-paula-live-direct-renewal-synthetic-uat.cjs',
  'tools/gravicentra-i6-6-direct-forms-signed-driver.test.cjs',
  'tools/gravicentra-i6-6-issued-endorsement-direct-entry.test.cjs',
  'tools/gravicentra-i6-6-operational-renewal-entry.test.cjs',
  'tools/gravicentra-i6-6-ops-activity-direct-vehicle-endorsement.test.cjs',
  'tools/gravicentra-i6-6-renewal-direct-form-entry.test.cjs'
]);

const DIRECT_FORMS_QA_REVISION_PATHS=Object.freeze([...new Set([...DIRECT_FORMS_QA_PATHS,...DIRECT_FORMS_QA_CHANGED_PATHS])].sort());
// Explicit successors retain the published source322 receipts and product
// preimages. No historical receipt is rewritten by a new composition.
const COMPOSED_PUBLISHED_SOURCE='32229710311b6fc8fdb01d1e00c95ced32d2ebf8';
const DIRECT_FORMS_ASSIGNED_ROLES_RECEIPT_PATH=dir+'I6_6_DIRECT_FORMS_ASSIGNED_ROLES_AND_INSURER_EDITOR_CAUSAL_SOURCE_20261124.json';
const DIRECT_FORMS_ASSIGNED_ROLES_RECEIPT_BLOB='539a1c4be0635588f5c7ec187320a78ce4b91927';
const DIRECT_FORMS_ASSIGNED_ROLES_PROFILE='PAULA_ASSIGNED_ROLES_EFFECTIVE_FORMS_V1';
const DIRECT_FORMS_ASSIGNED_ROLES_CHANGED_QA=Object.freeze([
  'tools/gravicentra-i6-6-carlos-paula-live-direct-renewal-synthetic-uat.cjs',
  'tools/gravicentra-i6-6-direct-forms-signed-driver.test.cjs',
  'tools/gravicentra-i6-6-operational-release-candidate.cjs'
]);
const DIRECT_FORMS_ASSIGNED_ROLES_PREDECESSOR=Object.freeze({repositoryHead:COMPOSED_PUBLISHED_SOURCE,
  receiptPath:DIRECT_FORMS_QA_REVISION_RECEIPT_PATH,receiptBlob:DIRECT_FORMS_QA_REVISION_RECEIPT_BLOB,
  scope:'ASSIGNED_ROLES_QA_AND_INSURER_EDITOR_PRODUCT_ORIGINAL_DIRECT_FORMS_PRESERVED'});
const DIRECT_FORMS_INSURER_EDITOR_PATH='orbit360-platform/modules/aseguradoras.js';
const DIRECT_FORMS_INSURER_EDITOR_TEST_PATH='tools/gravicentra-i6-6-insurer-credential-placeholder-integrity.test.cjs';
const DIRECT_FORMS_INSURER_EDITOR_RECEIPT_PATH=dir+'I6_6_INSURER_EDITOR_STATE_PRESERVATION_CAUSAL_SOURCE_20261124.json';
function validatePublishedPredecessor(receipt,expected,request,{readBlob,readJson},preservedKeys){
  assert.deepEqual(receipt.supersedes,expected,'I66_PUBLISHED_PREDECESSOR_EXACT_REFERENCE_REQUIRED');
  assert.equal(typeof readJson,'function','I66_PUBLISHED_PREDECESSOR_READ_REQUIRED');
  for(const ref of [expected.repositoryHead,request.sourceQaHead,'HEAD']){
    assert.equal(readBlob(ref,expected.receiptPath),expected.receiptBlob,'I66_PUBLISHED_PREDECESSOR_RECEIPT_DRIFT');
    if(expected.qaReceiptPath)assert.equal(readBlob(ref,expected.qaReceiptPath),expected.qaReceiptBlob,'I66_PUBLISHED_PREDECESSOR_QA_RECEIPT_DRIFT');
  }
  const previous=readJson(expected.repositoryHead,expected.receiptPath);
  for(const key of preservedKeys)assert.deepEqual(receipt[key],previous[key],'I66_PUBLISHED_PREDECESSOR_PRESERVED_FIELD_'+key);
  return previous;
}
function validateAssignedRolesInsurerRevision(receipt,original,request,{readBlob,readJson}){
  const previous=validatePublishedPredecessor(receipt,DIRECT_FORMS_ASSIGNED_ROLES_PREDECESSOR,request,{readBlob,readJson},[
    'schema','status','gate','noBackendChanges','noPermissionChanges','realDataWrites','liveDeploys',
    'legalAcceptanceExecutions','personalDecisionPresent','causalEvidence','conditionalCancellationProfile'
  ]);
  assert.equal(receipt.schema,'GI_I66_DIRECT_FORMS_LEGAL_READINESS_AND_PERSONAL_AUTHORITY_CAUSAL_QA_V1');
  assert.equal(receipt.classification,'PRODUCT_AND_QA');assert.equal(receipt.productBytesUnchanged,false);
  assert.equal(receipt.originalDirectFormsProductBytesUnchanged,true);
  assert.equal(receipt.qaSourceBase,COMPOSED_PUBLISHED_SOURCE,'I66_ASSIGNED_ROLES_PUBLISHED_QA_PREIMAGE_REQUIRED');
  assert.deepEqual(receipt.driverContract,{previewChecks:44,liveChecks:66,personalAuthorizationSeparateFromFunctionalChecks:true,directionScopeUnchanged:true,
    profile:DIRECT_FORMS_ASSIGNED_ROLES_PROFILE,assignedRoles:['direccion','operativo'],sameActorUidRequired:true,
    directionAcceptanceOwnerUnchanged:true,cancellationRecoveryPreserved:true,legacyCarlosProfilePreserved:true},'I66_ASSIGNED_ROLES_EXACT_DRIVER_CONTRACT');
  assert.equal(request.directFormsQaProfile,DIRECT_FORMS_ASSIGNED_ROLES_PROFILE,'I66_ASSIGNED_ROLES_REQUEST_PROFILE_REQUIRED');
  assert.ok(request.cancellationRecovery&&request.financialRecovery,'I66_ASSIGNED_ROLES_EXISTING_COMPOSITION_REQUIRED');
  validateCancellationQaBinding(request.cancellationRecoveryQa);validateFinancialQaBinding(request.financialRecoveryQa);
  assert.deepEqual(receipt.tests.failureDiagnosticRetention,previous.tests.failureDiagnosticRetention,'I66_ASSIGNED_ROLES_RETENTION_PROOF_CHANGED');
  const test=receipt.tests.signedDriverContracts;
  assert.ok(Number.isSafeInteger(test?.pass)&&test.pass>0,'I66_ASSIGNED_ROLES_SOURCE_TEST_REQUIRED');
  assert.equal(test.fail,0);assert.equal(test.skip,0);assert.match(test.reportSha256||'',/^[a-f0-9]{64}$/);
  assert.equal(receipt.tests.signedUi,'PENDING');assert.equal(receipt.tests.published,false);
  const source=receipt.files.filter(x=>DIRECT_FORMS_PATHS.includes(x.path)),qa=receipt.files.filter(x=>!DIRECT_FORMS_PATHS.includes(x.path));
  assert.deepEqual(source,original.files.filter(x=>DIRECT_FORMS_PATHS.includes(x.path)),'I66_ASSIGNED_ROLES_ORIGINAL_PRODUCT_CHANGED');
  assert.deepEqual(qa.map(x=>x.path).sort(),DIRECT_FORMS_QA_REVISION_PATHS,'I66_ASSIGNED_ROLES_EXACT_QA_PATHS');
  const oldQa=previous.files.filter(x=>!DIRECT_FORMS_PATHS.includes(x.path));
  assert.deepEqual(receipt.previousQaFiles,oldQa,'I66_ASSIGNED_ROLES_PUBLISHED_QA_ROWS_DRIFT');
  for(const row of receipt.previousQaFiles){
    assert.equal(readBlob(COMPOSED_PUBLISHED_SOURCE,row.path),row.gitBlobSha,'I66_ASSIGNED_ROLES_PUBLISHED_QA_PREIMAGE_DRIFT');
    const next=qa.find(x=>x.path===row.path);
    if(DIRECT_FORMS_ASSIGNED_ROLES_CHANGED_QA.includes(row.path))assert.notEqual(next.gitBlobSha,row.gitBlobSha,'I66_ASSIGNED_ROLES_CAUSAL_QA_CHANGE_REQUIRED');
    else assert.deepEqual(next,row,'I66_ASSIGNED_ROLES_UNRELATED_QA_CHANGE');
  }
  return qa;
}
function validatePreservedDirectFormsProducts(request,currentSource,previousRequest,io){
  const previous=previousRequest.directFormsRecovery,previousPaths=Object.keys(previous?.productPathBlobs||{}).sort();
  if(previousPaths.length===DIRECT_FORMS_PATHS.length&&previous?.receiptPath!==DIRECT_FORMS_ASSIGNED_ROLES_RECEIPT_PATH&&previousRequest.directFormsQaProfile===undefined){
    assert.deepEqual(previousPaths,DIRECT_FORMS_PATHS,'I66_EXISTING_TWO_DIRECT_FORM_PREIMAGES_REQUIRED');
  }else{
    // A retry may retain the already requested three-owner successor, but cannot
    // add a path, replace any product, change its receipt, or drop the QA profile.
    assert.deepEqual(previousPaths,exactPathUnion(DIRECT_FORMS_PATHS,[DIRECT_FORMS_INSURER_EDITOR_PATH]),'I66_DIRECT_FORMS_CONTINUITY_EXACT_THREE_PREIMAGES_REQUIRED');
    assert.equal(previous.schema,'GI_I66_DIRECT_FORMS_RECOVERY_PREVIEW_EXTENSION_V1','I66_DIRECT_FORMS_CONTINUITY_SCHEMA_DRIFT');
    assert.equal(previous.receiptPath,DIRECT_FORMS_ASSIGNED_ROLES_RECEIPT_PATH,'I66_DIRECT_FORMS_CONTINUITY_RECEIPT_PATH_DRIFT');
    assert.equal(previous.receiptBlob,DIRECT_FORMS_ASSIGNED_ROLES_RECEIPT_BLOB,'I66_DIRECT_FORMS_CONTINUITY_RECEIPT_PIN_DRIFT');
    assert.equal(previousRequest.directFormsQaProfile,DIRECT_FORMS_ASSIGNED_ROLES_PROFILE,'I66_DIRECT_FORMS_CONTINUITY_PREVIOUS_PROFILE_DRIFT');
    assert.deepEqual(request.directFormsRecovery,previous,'I66_DIRECT_FORMS_CONTINUITY_EXTENSION_CHANGED');
    assert.equal(request.directFormsQaProfile,previousRequest.directFormsQaProfile,'I66_DIRECT_FORMS_CONTINUITY_PROFILE_CHANGED');
  }
  for(const p of DIRECT_FORMS_PATHS)assert.equal(request.directFormsRecovery.productPathBlobs?.[p],previous.productPathBlobs[p],'I66_FINANCIAL_DIRECT_FORMS_PRODUCT_CHANGED');
  if(request.directFormsRecovery.receiptPath===DIRECT_FORMS_ASSIGNED_ROLES_RECEIPT_PATH||request.directFormsQaProfile!==undefined||Object.keys(request.directFormsRecovery.productPathBlobs).length!==DIRECT_FORMS_PATHS.length)
    validateDirectFormsRecovery(request,currentSource,previousRequest,io);
}

const DIRECT_FORMS_INSURER_FINDINGS=Object.freeze([
  'UNCHANGED_LEGACY_LOGO_BLOCKS_OTHER_FIELD','CONTACT_UNEDITED_SOURCE_METADATA_REMOVED',
  'EXPLICITLY_CLEARED_PASSWORD_REMAINS_PENDING','DELETED_PORTAL_PENDING_CREDENTIAL_STILL_IMPORTED'
]);
function validateInsurerEditorReceipt(receipt,sourceQaHead,currentSource,readBlob){
  assert.deepEqual(Object.keys(receipt||{}).sort(),['boundaries','causalFindingIds','evidence','id','notes','preimages','productPaths','runtimeAcceptance','schema','sourceOnly','status','testPaths','tests'].sort(),'I66_INSURER_EDITOR_CLOSED_CAUSAL_RECEIPT');
  assert.equal(receipt.schema,'GI_I66_INSURER_EDITOR_STATE_PRESERVATION_CAUSAL_SOURCE_V1');
  assert.equal(receipt.id,'I6_6_INSURER_EDITOR_STATE_PRESERVATION_20261124');
  assert.equal(receipt.status,'SOURCE_VERIFIED_NOT_SIGNED_PREVIEW_OR_LIVE');
  assert.equal(receipt.sourceOnly,true);assert.equal(receipt.runtimeAcceptance,false,'I66_INSURER_EDITOR_SOURCE_NOT_RUNTIME_ACCEPTANCE');
  assert.deepEqual(receipt.causalFindingIds,DIRECT_FORMS_INSURER_FINDINGS,'I66_INSURER_EDITOR_EXACT_CAUSAL_FINDINGS_REQUIRED');
  assert.deepEqual(receipt.preimages,{physicalE3SourceSha:currentSource,priorSource28Sha:DIRECT_FORMS_QA_REVISION_SOURCE_BASE,sameProductAndTestBlobsAtBothSources:true},'I66_INSURER_EDITOR_PREIMAGE_SOURCE_DRIFT');
  assert.deepEqual(receipt.productPaths?.map(x=>x.path),[DIRECT_FORMS_INSURER_EDITOR_PATH],'I66_INSURER_EDITOR_EXACT_ONE_PRODUCT_OWNER');
  assert.deepEqual(receipt.testPaths?.map(x=>x.path),[DIRECT_FORMS_INSURER_EDITOR_TEST_PATH],'I66_INSURER_EDITOR_EXACT_EXISTING_TEST_OWNER');
  for(const row of [...receipt.productPaths,...receipt.testPaths]){
    assert.deepEqual(Object.keys(row).sort(),['beforeGitBlobSha','bytes','gitBlobSha','path','sha256'],'I66_INSURER_EDITOR_EXACT_SOURCE_ROW');
    for(const k of ['gitBlobSha','beforeGitBlobSha'])assert.match(row[k]||'',/^[a-f0-9]{40}$/);assert.match(row.sha256||'',/^[a-f0-9]{64}$/);
    assert.ok(Number.isSafeInteger(row.bytes)&&row.bytes>0);assert.notEqual(row.gitBlobSha,row.beforeGitBlobSha,'I66_INSURER_EDITOR_CAUSAL_CHANGE_REQUIRED');
    for(const r of [currentSource,DIRECT_FORMS_QA_REVISION_SOURCE_BASE])assert.equal(readBlob(r,row.path),row.beforeGitBlobSha,'I66_INSURER_EDITOR_CAUSAL_PREIMAGE_DRIFT');
    for(const r of [sourceQaHead,'HEAD'])assert.equal(readBlob(r,row.path),row.gitBlobSha,'I66_INSURER_EDITOR_FINAL_SOURCE_DRIFT');
  }
  const t=receipt.tests;
  assert.deepEqual(Object.keys(t||{}).sort(),['baselineCases','baselineFailed','baselinePassed','cancelled','candidateCases','candidateFailed','candidatePassed','existingStaticGuardsPassed','networkRequests','realCredentialsUsed','realWrites','skipped'].sort(),'I66_INSURER_EDITOR_CLOSED_TEST_PROOF');
  for(const k of ['candidateCases','candidatePassed','baselineCases','baselinePassed','baselineFailed','existingStaticGuardsPassed'])assert.ok(Number.isSafeInteger(t[k])&&t[k]>0,'I66_INSURER_EDITOR_ACTUAL_CAUSAL_TEST_REQUIRED');
  assert.equal(t.candidateCases,t.candidatePassed);assert.equal(t.baselineCases,t.baselinePassed+t.baselineFailed);assert.equal(t.baselineCases,t.candidateCases);
  for(const k of ['candidateFailed','skipped','cancelled','networkRequests','realWrites'])assert.equal(t[k],0,'I66_INSURER_EDITOR_SOURCE_TEST_BOUNDARY');
  assert.equal(t.realCredentialsUsed,false,'I66_INSURER_EDITOR_SYNTHETIC_SOURCE_TEST_REQUIRED');
  const files={candidate:'editor-regression-attempt1.tap',baseline:'editor-baseline-negative.tap',originalRepro:'source-review.json',freshShapeReadback:'insurer-server-shape-fresh-20261124.log'};
  assert.deepEqual(Object.keys(receipt.evidence||{}).sort(),Object.keys(files).sort(),'I66_INSURER_EDITOR_EXACT_EVIDENCE_SET');
  for(const [key,name] of Object.entries(files)){
    const e=receipt.evidence[key],extra=key==='freshShapeReadback'?['containsOnlyShapeEvidence','doesNotMeasureExposure']:[];
    assert.deepEqual(Object.keys(e||{}).sort(),['fileName','gitBlobSha','sha256','bytes',...extra].sort(),'I66_INSURER_EDITOR_CLOSED_EVIDENCE_ROW');
    assert.equal(e.fileName,name);assert.match(e.gitBlobSha||'',/^[a-f0-9]{40}$/);assert.match(e.sha256||'',/^[a-f0-9]{64}$/);assert.ok(Number.isSafeInteger(e.bytes)&&e.bytes>0);
    for(const k of extra)assert.equal(e[k],true,'I66_INSURER_EDITOR_SHAPE_EVIDENCE_BOUNDARY');
  }
  assert.deepEqual(receipt.boundaries,{productOwners:1,backendOwnersAdded:0,functionTargetsAdded:0,fiveExistingReleaseTargetsPreserved:true,authOrRoleChanges:0,realFinancialWrites:0,sameArtifactPreviewLiveStillRequired:true,incidentAttributedToReportedActor:false,realExposureCountKnown:false},'I66_INSURER_EDITOR_BOUNDARY_DRIFT');
  assert.ok(Array.isArray(receipt.notes)&&receipt.notes.every(x=>typeof x==='string'),'I66_INSURER_EDITOR_NOTES_SCHEMA');
}

function validateInsurerEditorSource(revision,request,currentSource,{readBlob,readJson}){
  assert.ok(request.cancellationRecovery&&request.financialRecovery,'I66_INSURER_EDITOR_REQUIRES_REVIEWED_COMPOSITION');
  const ref=revision.insurerEditorRecovery;
  assert.deepEqual(Object.keys(ref||{}).sort(),['receiptBlob','receiptPath'],'I66_INSURER_EDITOR_CLOSED_SUPPLEMENT_REQUIRED');
  assert.equal(ref.receiptPath,DIRECT_FORMS_INSURER_EDITOR_RECEIPT_PATH,'I66_INSURER_EDITOR_EXACT_RECEIPT_PATH');
  assert.match(ref.receiptBlob||'',/^[a-f0-9]{40}$/,'I66_INSURER_EDITOR_EXACT_RECEIPT_PIN');
  for(const r of [request.sourceQaHead,'HEAD'])assert.equal(readBlob(r,ref.receiptPath),ref.receiptBlob,'I66_INSURER_EDITOR_CAUSAL_RECEIPT_SOURCE_DRIFT');
  const receipt=readJson(request.sourceQaHead,ref.receiptPath);
  validateInsurerEditorReceipt(receipt,request.sourceQaHead,currentSource,readBlob);
  assert.equal(request.directFormsRecovery.productPathBlobs[DIRECT_FORMS_INSURER_EDITOR_PATH],receipt.productPaths[0].gitBlobSha,'I66_INSURER_EDITOR_REQUEST_POSTIMAGE_DRIFT');
  return [DIRECT_FORMS_INSURER_EDITOR_PATH];
}

function validateDirectFormsQaRevision(receipt,original,{readBlob}){
  assert.equal(receipt.schema,'GI_I66_DIRECT_FORMS_LEGAL_READINESS_AND_PERSONAL_AUTHORITY_CAUSAL_QA_V1');
  assert.equal(receipt.status,'SOURCE_CAUSAL_QA_PASS_NO_PERSONAL_CONSENT_SIGNED_PREVIEW_LIVE_PENDING');
  assert.equal(receipt.gate,'I6.6');assert.equal(receipt.classification,'QA_ONLY');
  assert.deepEqual(receipt.supersedes,{receiptPath:DIRECT_FORMS_RECEIPT_PATH,receiptBlob:DIRECT_FORMS_RECEIPT_BLOB,scope:'QA_ONLY'});
  assert.equal(receipt.qaSourceBase,DIRECT_FORMS_QA_REVISION_SOURCE_BASE,'I66_DIRECT_FORMS_QA_PREIMAGE_SOURCE_DRIFT');
  for(const k of ['productBytesUnchanged','noBackendChanges','noPermissionChanges'])assert.equal(receipt[k],true,'I66_DIRECT_FORMS_QA_BOUNDARY_'+k);
  for(const k of ['realDataWrites','liveDeploys','legalAcceptanceExecutions'])assert.equal(receipt[k],0,'I66_DIRECT_FORMS_QA_BOUNDARY_'+k);
  assert.equal(receipt.personalDecisionPresent,false,'I66_DIRECT_FORMS_QA_CANNOT_DECLARE_PERSONAL_CONSENT');
  assert.deepEqual(receipt.causalEvidence,{sourceSchedulingRaceReproduced:true,actualRunInterceptorObserved:false,actualRunHitTestRetained:false,
    signedPreviewRunId:45465410675,readinessWaitsForCanonicalGate:true,normalClickOnly:true,personalAuthorityRequiredBeforeBackendMutation:true});
  assert.deepEqual(receipt.driverContract,{previewChecks:44,liveChecks:66,personalAuthorizationSeparateFromFunctionalChecks:true,directionScopeUnchanged:true});
  for(const k of ['signedDriverContracts','failureDiagnosticRetention']){
    const result=receipt.tests?.[k];assert.ok(Number.isSafeInteger(result?.pass)&&result.pass>0,'I66_DIRECT_FORMS_QA_REVISION_TEST_REQUIRED');
    assert.equal(result.fail,0,'I66_DIRECT_FORMS_QA_REVISION_TEST_FAILED');assert.equal(result.skip,0,'I66_DIRECT_FORMS_QA_REVISION_TEST_SKIPPED');
    assert.match(result.reportSha256||'',/^[a-f0-9]{64}$/,'I66_DIRECT_FORMS_QA_REVISION_TEST_REPORT_PIN');
  }
  assert.equal(receipt.tests?.signedUi,'PENDING');assert.equal(receipt.tests?.published,false);
  assert.ok(Array.isArray(receipt.files)&&Array.isArray(receipt.previousQaFiles),'I66_DIRECT_FORMS_QA_REVISION_ROWS_REQUIRED');
  const source=receipt.files.filter(x=>DIRECT_FORMS_PATHS.includes(x.path)),qa=receipt.files.filter(x=>!DIRECT_FORMS_PATHS.includes(x.path));
  assert.deepEqual(source,original.files.filter(x=>DIRECT_FORMS_PATHS.includes(x.path)),'I66_DIRECT_FORMS_QA_REVISION_PRODUCT_CHANGED');
  assert.deepEqual(qa.map(x=>x.path).sort(),DIRECT_FORMS_QA_REVISION_PATHS,'I66_DIRECT_FORMS_QA_REVISION_EXACT_PATHS');
  assert.deepEqual(receipt.previousQaFiles.map(x=>x.path).sort(),DIRECT_FORMS_QA_REVISION_PATHS,'I66_DIRECT_FORMS_QA_REVISION_PREIMAGE_PATHS');
  for(const previous of receipt.previousQaFiles){
    assert.deepEqual(Object.keys(previous).sort(),['gitBlobSha','path','sha256'],'I66_DIRECT_FORMS_QA_PREIMAGE_ROW');
    assert.match(previous.gitBlobSha||'',/^[a-f0-9]{40}$/);assert.match(previous.sha256||'',/^[a-f0-9]{64}$/);
    assert.equal(readBlob(receipt.qaSourceBase,previous.path),previous.gitBlobSha,'I66_DIRECT_FORMS_QA_PREIMAGE_DRIFT');
    const originalRow=original.files.find(x=>x.path===previous.path);
    if(originalRow)assert.deepEqual(previous,originalRow,'I66_DIRECT_FORMS_ORIGINAL_QA_PREIMAGE_CHANGED');
    const next=qa.find(x=>x.path===previous.path);
    if(DIRECT_FORMS_QA_CHANGED_PATHS.includes(previous.path))assert.notEqual(next.gitBlobSha,previous.gitBlobSha,'I66_DIRECT_FORMS_QA_CAUSAL_CHANGE_REQUIRED');
    else assert.deepEqual(next,previous,'I66_DIRECT_FORMS_UNRELATED_QA_REVISION');
  }
  return qa;
}

// A causal successor may retain the exact undeployed Make backend while
// correcting these two existing startup owners. This does not widen either
// the ordinary frontend path class or the historical Make request contract.
function validateStartupRecovery(request,currentSource,previousRequest,{readBlob,readJson}) {
  if(!Object.hasOwn(request,'startupRecovery'))return [];
  assert.equal(request.mode,makeScope.REQUEST_MODE,'I66_STARTUP_EXISTING_MAKE_COMPOSITION_REQUIRED');
  const extension=request.startupRecovery;
  assert.ok(extension&&typeof extension==='object'&&!Array.isArray(extension),'I66_STARTUP_EXTENSION_REQUIRED');
  assert.deepEqual(Object.keys(extension).sort(),['productPathBlobs','receiptBlob','receiptPath','schema'],
    'I66_STARTUP_EXACT_EXTENSION_FIELDS_REQUIRED');
  assert.equal(extension.schema,'GI_I66_STARTUP_RECOVERY_PREVIEW_EXTENSION_V1');
  assert.equal(extension.receiptPath,STARTUP_RECEIPT_PATH,'I66_STARTUP_EXACT_RECEIPT_REQUIRED');
  assert.match(extension.receiptBlob||'',/^[a-f0-9]{40}$/,'I66_STARTUP_RECEIPT_PIN_REQUIRED');
  assert.deepEqual(Object.keys(extension.productPathBlobs||{}).sort(),STARTUP_PATHS,'I66_STARTUP_EXACT_PATHS_REQUIRED');
  assert.equal(previousRequest?.mode,makeScope.REQUEST_MODE,'I66_STARTUP_PREVIOUS_MAKE_REQUEST_REQUIRED');
  assert.deepEqual(request.backendPathBlobs,previousRequest.backendPathBlobs,'I66_STARTUP_PENDING_BACKEND_PINS_CHANGED');
  for(const ref of [request.sourceQaHead,'HEAD'])
    assert.equal(readBlob(ref,STARTUP_RECEIPT_PATH),extension.receiptBlob,'I66_STARTUP_RECEIPT_SOURCE_DRIFT');
  const receipt=readJson(request.sourceQaHead,STARTUP_RECEIPT_PATH);
  assert.equal(receipt.schema,'GI_I66_STARTUP_PENDING_READ_RETRY_CAUSAL_SOURCE_V1');
  for(const field of ['noBackendChanges','noDataWrites','noPermissionChanges'])
    assert.equal(receipt[field],true,'I66_STARTUP_SCOPE_BOUNDARY_'+field);
  assert.equal(receipt.maxRetries,1,'I66_STARTUP_RETRY_COUNT_CHANGED');
  assert.equal(receipt.retryDelayMs,1200,'I66_STARTUP_RETRY_DELAY_CHANGED');
  assert.equal(receipt.snapshotTimeoutChanged,false,'I66_STARTUP_SNAPSHOT_TIMEOUT_CHANGED');
  assert.ok(Array.isArray(receipt.sourcePaths),'I66_STARTUP_RECEIPT_PATHS_REQUIRED');
  assert.deepEqual(receipt.sourcePaths.map(row=>row.path).sort(),STARTUP_PATHS,'I66_STARTUP_RECEIPT_SCOPE_DRIFT');
  for(const row of receipt.sourcePaths){
    assert.deepEqual(Object.keys(row).sort(),['gitBlobSha','path','previousGitBlobSha'],'I66_STARTUP_EXACT_SOURCE_ROW_REQUIRED');
    assert.match(row.gitBlobSha||'',/^[a-f0-9]{40}$/);assert.match(row.previousGitBlobSha||'',/^[a-f0-9]{40}$/);
    assert.notEqual(row.gitBlobSha,row.previousGitBlobSha,'I66_STARTUP_CAUSAL_SOURCE_CHANGE_REQUIRED');
    assert.equal(extension.productPathBlobs[row.path],row.gitBlobSha,'I66_STARTUP_REQUEST_BLOB_DRIFT');
    assert.equal(readBlob(currentSource,row.path),row.previousGitBlobSha,'I66_STARTUP_ACCEPTED_PREDECESSOR_DRIFT');
    for(const ref of [request.sourceQaHead,'HEAD'])
      assert.equal(readBlob(ref,row.path),row.gitBlobSha,'I66_STARTUP_PRODUCT_SOURCE_DRIFT');
  }
  const proof=receipt.causalTest;
  assert.equal(proof?.path,STARTUP_TEST_PATH,'I66_STARTUP_EXACT_CAUSAL_TEST_REQUIRED');
  assert.match(proof.gitBlobSha||'',/^[a-f0-9]{40}$/,'I66_STARTUP_CAUSAL_TEST_PIN_REQUIRED');
  assert.ok(Number.isSafeInteger(proof.passed)&&proof.passed>0,'I66_STARTUP_CAUSAL_TEST_NOT_PASSED');
  assert.ok(Number.isSafeInteger(proof.baselineFailures)&&proof.baselineFailures>0,'I66_STARTUP_BASELINE_NOT_REPRODUCED');
  for(const ref of [request.sourceQaHead,'HEAD'])
    assert.equal(readBlob(ref,STARTUP_TEST_PATH),proof.gitBlobSha,'I66_STARTUP_CAUSAL_TEST_SOURCE_DRIFT');
  return [...STARTUP_PATHS];
}

// A separate closed extension admits only the two reported direct-form owners.
// It preserves the exact pending Make/startup composition and does not change
// how an older request without this extension is interpreted.
function validateDirectFormsRecovery(request,currentSource,previousRequest,{readBlob,readJson}) {
  if(!Object.hasOwn(request,'directFormsRecovery'))return [];
  assert.equal(request.mode,makeScope.REQUEST_MODE,'I66_DIRECT_FORMS_EXISTING_MAKE_COMPOSITION_REQUIRED');
  assert.match(request.sourceQaHead||'',/^[a-f0-9]{40}$/,'I66_DIRECT_FORMS_SOURCE_QA_PIN_REQUIRED');
  const extension=request.directFormsRecovery;
  assert.ok(extension&&typeof extension==='object'&&!Array.isArray(extension),'I66_DIRECT_FORMS_EXTENSION_REQUIRED');
  assert.deepEqual(Object.keys(extension).sort(),['productPathBlobs','receiptBlob','receiptPath','schema'],
    'I66_DIRECT_FORMS_EXACT_EXTENSION_FIELDS_REQUIRED');
  assert.equal(extension.schema,'GI_I66_DIRECT_FORMS_RECOVERY_PREVIEW_EXTENSION_V1');
  const assigned=extension.receiptPath===DIRECT_FORMS_ASSIGNED_ROLES_RECEIPT_PATH;
  const revised=assigned||extension.receiptPath===DIRECT_FORMS_QA_REVISION_RECEIPT_PATH;
  assert.equal(extension.receiptPath,assigned?DIRECT_FORMS_ASSIGNED_ROLES_RECEIPT_PATH:revised?DIRECT_FORMS_QA_REVISION_RECEIPT_PATH:DIRECT_FORMS_RECEIPT_PATH,'I66_DIRECT_FORMS_EXACT_RECEIPT_REQUIRED');
  assert.equal(extension.receiptBlob,assigned?DIRECT_FORMS_ASSIGNED_ROLES_RECEIPT_BLOB:revised?DIRECT_FORMS_QA_REVISION_RECEIPT_BLOB:DIRECT_FORMS_RECEIPT_BLOB,'I66_DIRECT_FORMS_EXACT_RECEIPT_PIN_REQUIRED');
  if(!assigned)assert.deepEqual(Object.keys(extension.productPathBlobs||{}).sort(),DIRECT_FORMS_PATHS,'I66_DIRECT_FORMS_EXACT_PATHS_REQUIRED');
  assert.equal(previousRequest?.mode,makeScope.REQUEST_MODE,'I66_DIRECT_FORMS_PREVIOUS_MAKE_REQUEST_REQUIRED');
  assert.deepEqual(request.backendPaths,previousRequest.backendPaths,'I66_DIRECT_FORMS_PENDING_BACKEND_PATHS_CHANGED');
  assert.deepEqual(request.backendPathBlobs,previousRequest.backendPathBlobs,'I66_DIRECT_FORMS_PENDING_BACKEND_PINS_CHANGED');
  assert.ok(previousRequest.startupRecovery,'I66_DIRECT_FORMS_EXISTING_STARTUP_REQUIRED');
  assert.deepEqual(request.startupRecovery,previousRequest.startupRecovery,'I66_DIRECT_FORMS_STARTUP_RECOVERY_CHANGED');
  for(const ref of [request.sourceQaHead,'HEAD'])
    assert.equal(readBlob(ref,extension.receiptPath),extension.receiptBlob,'I66_DIRECT_FORMS_RECEIPT_SOURCE_DRIFT');
  const receipt=readJson(request.sourceQaHead,DIRECT_FORMS_RECEIPT_PATH);
  let revisedQaRows=null,insurerPaths=[];
  if(revised){
    for(const ref of [request.sourceQaHead,'HEAD'])assert.equal(readBlob(ref,DIRECT_FORMS_RECEIPT_PATH),DIRECT_FORMS_RECEIPT_BLOB,'I66_DIRECT_FORMS_ORIGINAL_RECEIPT_SOURCE_DRIFT');
    const revision=readJson(request.sourceQaHead,extension.receiptPath);
    if(assigned){
      revisedQaRows=validateAssignedRolesInsurerRevision(revision,receipt,request,{readBlob,readJson});
      insurerPaths=validateInsurerEditorSource(revision,request,currentSource,{readBlob,readJson});
    }else revisedQaRows=validateDirectFormsQaRevision(revision,receipt,{readBlob});
  }
  if(!assigned)assert.equal(request.directFormsQaProfile,undefined,'I66_ASSIGNED_ROLES_PROFILE_REQUIRES_EXACT_SUCCESSOR');
  const admittedProductPaths=exactPathUnion(DIRECT_FORMS_PATHS,insurerPaths);
  assert.deepEqual(Object.keys(extension.productPathBlobs||{}).sort(),admittedProductPaths,'I66_DIRECT_FORMS_EXACT_PATHS_REQUIRED');
  assert.equal(receipt.schema,'GI_I66_DIRECT_RENEWAL_AND_ISSUED_ENDORSEMENT_CAUSAL_SOURCE_QA_V1');
  assert.equal(receipt.status,'SOURCE_FOCAL_REGRESSION_PASS_SIGNED_PREVIEW_LIVE_PENDING');
  assert.equal(receipt.gate,'I6.6');assert.equal(receipt.classification,'PRODUCT');
  assert.match(receipt.sourceBase||'',/^[a-f0-9]{40}$/,'I66_DIRECT_FORMS_CAUSAL_BASE_REQUIRED');
  assert.equal(receipt.realDataWrites,0,'I66_DIRECT_FORMS_SOURCE_REAL_WRITES');
  assert.equal(receipt.liveDeploys,0,'I66_DIRECT_FORMS_SOURCE_LIVE_DEPLOY');
  assert.equal(receipt.tests?.renewalBaselineNewSuite?.expectedFailureReproduced,true,'I66_DIRECT_FORMS_CAUSAL_FAILURE_REQUIRED');
  assert.ok(Number.isSafeInteger(receipt.tests?.renewalBaselineNewSuite?.fail)&&receipt.tests.renewalBaselineNewSuite.fail>0,'I66_DIRECT_FORMS_BASELINE_NOT_REPRODUCED');
  for(const name of ['combinedSource','canonicalEndorsementDurableContract','signedDriverContracts']){
    const result=receipt.tests?.[name];assert.ok(Number.isSafeInteger(result?.pass)&&result.pass>0,'I66_DIRECT_FORMS_SOURCE_TEST_NOT_PASSED');
    assert.equal(result.fail,0,'I66_DIRECT_FORMS_SOURCE_TEST_FAILED');
  }
  assert.equal(receipt.tests?.signedUi,'PENDING');assert.equal(receipt.tests?.published,false);
  assert.ok(Array.isArray(receipt.files),'I66_DIRECT_FORMS_RECEIPT_FILES_REQUIRED');
  const sourceRows=receipt.files.filter(row=>row.path?.startsWith('orbit360-platform/'));
  assert.deepEqual(sourceRows.map(row=>row.path).sort(),DIRECT_FORMS_PATHS,'I66_DIRECT_FORMS_RECEIPT_SCOPE_DRIFT');
  const qaRows=revisedQaRows||receipt.files.filter(row=>row.path?.startsWith('tools/'));
  assert.deepEqual(qaRows.map(row=>row.path).sort(),revised?DIRECT_FORMS_QA_REVISION_PATHS:DIRECT_FORMS_QA_PATHS,'I66_DIRECT_FORMS_EXACT_QA_PATHS_REQUIRED');
  for(const row of [...sourceRows,...qaRows]){
    assert.deepEqual(Object.keys(row).sort(),['gitBlobSha','path','sha256'],'I66_DIRECT_FORMS_EXACT_SOURCE_ROW_REQUIRED');
    assert.match(row.gitBlobSha||'',/^[a-f0-9]{40}$/);assert.match(row.sha256||'',/^[a-f0-9]{64}$/);
    for(const ref of [request.sourceQaHead,'HEAD'])
      assert.equal(readBlob(ref,row.path),row.gitBlobSha,'I66_DIRECT_FORMS_PRODUCT_OR_QA_SOURCE_DRIFT');
    if(DIRECT_FORMS_PATHS.includes(row.path)){
      assert.equal(extension.productPathBlobs[row.path],row.gitBlobSha,'I66_DIRECT_FORMS_REQUEST_BLOB_DRIFT');
      const predecessor=readBlob(receipt.sourceBase,row.path);
      assert.notEqual(row.gitBlobSha,predecessor,'I66_DIRECT_FORMS_CAUSAL_SOURCE_CHANGE_REQUIRED');
      assert.equal(readBlob(currentSource,row.path),predecessor,'I66_DIRECT_FORMS_ACCEPTED_PREDECESSOR_DRIFT');
    }
  }
  return admittedProductPaths;
}

const FINANCIAL_RECEIPT_PATH=dir+'I6_6_R51_DOCUMENTARY_PAYMENT_FINANCIAL_RECOVERY_SOURCE_20261124.json';
const FINANCIAL_AUTHORITY_PATH=dir+'I6_6_DIRECTION_URGENT_COMPLETION_TOLERANCE_AND_DIRECT_RENEWAL_20261124.json';
const FINANCIAL_PATHS=Object.freeze([
  'functions/cobros-reconciliation-domain.js','functions/payment-inference-engine.js','orbit360-platform/core/primas.js',
  'orbit360-platform/modules/cobros.js','orbit360-platform/modules/config-domain-v20260804-bridge.js','orbit360-platform/modules/policy-receipts-v1199-detail-guard.js'
]);
const FINANCIAL_QA_PROFILE='I66_R51_DOCUMENTARY_PAYMENT_UI_SIGNED_QA_V1';
const FINANCIAL_SUCCESSOR_RECEIPT_PATH=dir+'I6_6_R51_ASSIGNED_ROLES_INSURER_FINANCIAL_RECOVERY_SOURCE_20261124.json';
const FINANCIAL_SUCCESSOR_PREDECESSOR=Object.freeze({repositoryHead:COMPOSED_PUBLISHED_SOURCE,receiptPath:FINANCIAL_RECEIPT_PATH,
  receiptBlob:'60fcca730463b28892f715a27dd89b20be255805',qaReceiptPath:dir+'I6_6_R51_DOCUMENTARY_PAYMENT_AND_ADMISSION_QA_20261124.json',
  qaReceiptBlob:'9e21e7e71dc927da3546a34e60971f901eafe2b6',scope:'QA_COMPOSITION_ONLY_FINANCIAL_PRODUCT_BYTES_PRESERVED'});
function validateFinancialQaBinding(binding){
  assert.deepEqual(Object.keys(binding||{}).sort(),['profile','receiptBlob','receiptPath'],'I66_FINANCIAL_EXACT_QA_BINDING');
  assert.equal(binding.profile,FINANCIAL_QA_PROFILE,'I66_FINANCIAL_PROFILE_DRIFT');assert.match(binding.receiptBlob||'',/^[a-f0-9]{40}$/,'I66_FINANCIAL_RECEIPT_BLOB');
  assert.ok([FINANCIAL_RECEIPT_PATH,FINANCIAL_SUCCESSOR_RECEIPT_PATH].includes(binding.receiptPath),'I66_FINANCIAL_CLOSED_QA_RECEIPT_PATH');
  return binding;
}
const FINANCIAL_QA_PATHS=Object.freeze([
  '.github/workflows/gravicentra-i66-privileged-role-parity-source-qa.yml',
  'tools/gravicentra-i6-6-cobros-payment-failure-category.test.cjs','tools/gravicentra-i6-6-composite-preview-admission.test.cjs',
  'tools/gravicentra-i6-6-documentary-payment-ui.test.cjs','tools/gravicentra-i6-6-frontend-preview-authority.cjs',
  'tools/gravicentra-i6-6-operational-release-candidate.cjs','tools/gravicentra-i6-6-proposal-application-signed-uat.cjs',
  'tools/gravicentra-i6-6-proposal-application-signed-uat.test.cjs','tools/gravicentra-i6-6-r51-documentary-variance.test.cjs',
  'tools/gravicentra-i6-6-r51-payment-application-preservation.test.cjs'
]);
function validateFinancialRecovery(request,currentSource,previousRequest,{readBlob,readJson}){
  if(!Object.hasOwn(request,'financialRecovery'))return [];
  const extension=request.financialRecovery;
  assert.equal(request.mode,makeScope.REQUEST_MODE,'I66_FINANCIAL_EXISTING_MAKE_COMPOSITION_REQUIRED');
  assert.match(request.sourceQaHead||'',/^[a-f0-9]{40}$/,'I66_FINANCIAL_SOURCE_QA_PIN_REQUIRED');
  assert.deepEqual(Object.keys(extension||{}).sort(),['productPathBlobs','receiptBlob','receiptPath','schema'],'I66_FINANCIAL_EXACT_EXTENSION_REQUIRED');
  assert.equal(extension.schema,'GI_I66_R51_FINANCIAL_RECOVERY_PREVIEW_EXTENSION_V1');
  assert.ok([FINANCIAL_RECEIPT_PATH,FINANCIAL_SUCCESSOR_RECEIPT_PATH].includes(extension.receiptPath),'I66_FINANCIAL_CLOSED_RECEIPT_PATH');assert.match(extension.receiptBlob||'',/^[a-f0-9]{40}$/);
  assert.deepEqual(Object.keys(extension.productPathBlobs||{}).sort(),FINANCIAL_PATHS,'I66_FINANCIAL_EXACT_SIX_OWNERS_REQUIRED');
  validateFinancialQaBinding(request.financialRecoveryQa);
  assert.deepEqual(request.financialRecoveryQa,{profile:FINANCIAL_QA_PROFILE,receiptPath:extension.receiptPath,receiptBlob:extension.receiptBlob},'I66_FINANCIAL_SIGNED_UI_QA_REQUIRED');
  assert.equal(previousRequest?.mode,makeScope.REQUEST_MODE,'I66_FINANCIAL_PENDING_MAKE_REQUEST_REQUIRED');
  assert.deepEqual(request.backendPaths,previousRequest.backendPaths,'I66_FINANCIAL_PENDING_MAKE_PATHS_CHANGED');
  assert.deepEqual(request.backendPathBlobs,previousRequest.backendPathBlobs,'I66_FINANCIAL_PENDING_MAKE_PINS_CHANGED');
  assert.deepEqual(request.backendPaths,makeScope.SOURCE_PATHS,'I66_FINANCIAL_MAKE_SCOPE_WIDENED');
  assert.equal(request.fiveFunctionExactPreviewRequired,true,'I66_FINANCIAL_FIVE_TARGETS_REQUIRED');
  assert.equal(request.backendLiveDeployAllowed,false);assert.equal(request.realDataWritesAllowed,false);
  assert.ok(request.startupRecovery&&request.directFormsRecovery,'I66_FINANCIAL_EXISTING_URGENT_OWNERS_REQUIRED');
  assert.deepEqual(request.startupRecovery,previousRequest.startupRecovery,'I66_FINANCIAL_STARTUP_COMPOSITION_CHANGED');
  validatePreservedDirectFormsProducts(request,currentSource,previousRequest,{readBlob,readJson});
  for(const ref of [request.sourceQaHead,'HEAD'])assert.equal(readBlob(ref,extension.receiptPath),extension.receiptBlob,'I66_FINANCIAL_RECEIPT_DRIFT');
  const receipt=readJson(request.sourceQaHead,extension.receiptPath);
  if(extension.receiptPath===FINANCIAL_SUCCESSOR_RECEIPT_PATH){
    validatePublishedPredecessor(receipt,FINANCIAL_SUCCESSOR_PREDECESSOR,request,{readBlob,readJson},['schema','status','gate','classification','authority','priorToleranceAuthority','semantics','boundaries','productPaths']);
    assert.equal(request.directFormsQaProfile,DIRECT_FORMS_ASSIGNED_ROLES_PROFILE,'I66_FINANCIAL_SUCCESSOR_ASSIGNED_ROLES_PROFILE_REQUIRED');
  }
  assert.equal(receipt.schema,'GI_I66_R51_DOCUMENTARY_PAYMENT_FINANCIAL_RECOVERY_SOURCE_V1');
  assert.equal(receipt.status,'SOURCE_FOCAL_REGRESSION_PASS_SIGNED_PREVIEW_LIVE_PENDING');assert.equal(receipt.gate,'I6.6');assert.equal(receipt.classification,'PRODUCT');
  assert.equal(receipt.authority?.path,FINANCIAL_AUTHORITY_PATH);assert.match(receipt.authority?.gitBlobSha||'',/^[a-f0-9]{40}$/);
  for(const ref of [request.sourceQaHead,'HEAD'])assert.equal(readBlob(ref,FINANCIAL_AUTHORITY_PATH),receipt.authority.gitBlobSha,'I66_FINANCIAL_R51_AUTHORITY_DRIFT');
  const authority=readJson(request.sourceQaHead,FINANCIAL_AUTHORITY_PATH);
  assert.equal(authority.schema,'GI_I66_DIRECTION_URGENT_COMPLETION_DECISION_V1');assert.equal(authority.status,'AUTHORIZED_WORK_REQUIRES_EXACT_EXECUTION_PROOFS');
  for(const key of ['extendPreviouslyApprovedToleranceToAllInsurersAndCases','completePendingApplicationThroughCanonicalWriter'])assert.equal(authority.decisions?.[key],true,'I66_FINANCIAL_DIRECTION_SCOPE_REQUIRED');
  const tolerance=authority.decisions.priorToleranceAuthority;assert.deepEqual(receipt.priorToleranceAuthority,tolerance,'I66_FINANCIAL_ORIGINAL_TOLERANCE_AUTHORITY_REQUIRED');
  for(const ref of [request.sourceQaHead,'HEAD'])assert.equal(readBlob(ref,tolerance.path),tolerance.gitBlobSha,'I66_FINANCIAL_ORIGINAL_TOLERANCE_DRIFT');
  assert.deepEqual(receipt.semantics,{country:'GT',currency:'GTQ',documentaryVarianceCents:5,allInsurers:true,
    realPaymentAmountDateOriginPreserved:true,paymentObligationMismatchHeld:true,bankSettlementExact:true,identityCountryCurrencyExact:true,
    noInventedPayments:true,noAutomaticCustomerNotice:true},'I66_FINANCIAL_SEMANTICS_DRIFT');
  assert.deepEqual(receipt.boundaries,{productOwners:6,backendTargets:5,realDataWrites:0,authOrRoleChanges:0,bankMutations:0,deployments:0,
    signedPreview:'PENDING',signedLive:'PENDING'},'I66_FINANCIAL_SOURCE_BOUNDARIES_DRIFT');
  assert.deepEqual(receipt.productPaths?.map(row=>row.path),FINANCIAL_PATHS,'I66_FINANCIAL_RECEIPT_EXACT_PATHS_REQUIRED');
  for(const row of receipt.productPaths){
    assert.deepEqual(Object.keys(row).sort(),['gitBlobSha','path','previousGitBlobSha','sha256']);
    assert.match(row.gitBlobSha||'',/^[a-f0-9]{40}$/);assert.match(row.previousGitBlobSha||'',/^[a-f0-9]{40}$/);assert.match(row.sha256||'',/^[a-f0-9]{64}$/);
    assert.notEqual(row.gitBlobSha,row.previousGitBlobSha);assert.equal(extension.productPathBlobs[row.path],row.gitBlobSha);
    assert.equal(readBlob(currentSource,row.path),row.previousGitBlobSha,'I66_FINANCIAL_ACCEPTED_PREDECESSOR_DRIFT');
    for(const ref of [request.sourceQaHead,'HEAD'])assert.equal(readBlob(ref,row.path),row.gitBlobSha,'I66_FINANCIAL_PRODUCT_SOURCE_DRIFT');
  }
  assert.deepEqual(receipt.qaPaths?.map(row=>row.path),FINANCIAL_QA_PATHS,'I66_FINANCIAL_EXACT_QA_OWNERS_REQUIRED');
  for(const row of receipt.qaPaths){
    assert.deepEqual(Object.keys(row).sort(),['gitBlobSha','path','sha256']);assert.match(row.gitBlobSha||'',/^[a-f0-9]{40}$/);assert.match(row.sha256||'',/^[a-f0-9]{64}$/);
    assert.ok(row.path.startsWith('tools/')||row.path==='.github/workflows/gravicentra-i66-privileged-role-parity-source-qa.yml','I66_FINANCIAL_QA_PATH_FORBIDDEN');
    for(const ref of [request.sourceQaHead,'HEAD'])assert.equal(readBlob(ref,row.path),row.gitBlobSha,'I66_FINANCIAL_QA_SOURCE_DRIFT');
  }
  assert.ok(Number.isSafeInteger(receipt.localVerification?.passed)&&receipt.localVerification.passed>0);
  assert.equal(receipt.localVerification.failed,0);assert.equal(receipt.localVerification.skipped,0);
  return [...FINANCIAL_PATHS];
}
// The reported effective-cancellation defect has a separate closed scope. Its
// shared detail owner must carry the same final blob in the financial receipt;
// this does not extend FINANCIAL_PATHS or grant a new backend/role permission.
const CANCELLATION_RECEIPT_PATH=dir+'I6_6_EFFECTIVE_CANCELLATION_DIRECT_OR_OPS_CAUSAL_SOURCE_20261124.json';
const CANCELLATION_TEST_PATH='tools/gravicentra-i6-6-effective-cancellation-direct-form.test.cjs';
const CANCELLATION_QA_PROFILE='I66_EFFECTIVE_CANCELLATION_UI_SIGNED_QA_V1';
const CANCELLATION_SUCCESSOR_RECEIPT_PATH=dir+'I6_6_EFFECTIVE_CANCELLATION_ASSIGNED_ROLES_CAUSAL_SOURCE_20261124.json';
const CANCELLATION_SUCCESSOR_PREDECESSOR=Object.freeze({repositoryHead:COMPOSED_PUBLISHED_SOURCE,receiptPath:CANCELLATION_RECEIPT_PATH,
  receiptBlob:'4dc8fe03cee4545a5b93db9816222b6e50fad66c',scope:'QA_COMPOSITION_ONLY_CANCELLATION_PRODUCT_BYTES_PRESERVED'});
function validateCancellationQaBinding(binding){
  assert.deepEqual(Object.keys(binding||{}).sort(),['profile','receiptBlob','receiptPath'],'I66_CANCELLATION_EXACT_QA_BINDING_REQUIRED');
  assert.equal(binding.profile,CANCELLATION_QA_PROFILE,'I66_CANCELLATION_PROFILE_DRIFT');assert.match(binding.receiptBlob||'',/^[a-f0-9]{40}$/,'I66_CANCELLATION_RECEIPT_BLOB');
  assert.ok([CANCELLATION_RECEIPT_PATH,CANCELLATION_SUCCESSOR_RECEIPT_PATH].includes(binding.receiptPath),'I66_CANCELLATION_RECEIPT_DRIFT');
  return binding;
}
const CANCELLATION_SOURCE_QA_PATH='.github/workflows/gravicentra-i66-privileged-role-parity-source-qa.yml';
const CANCELLATION_PATHS=Object.freeze([
  'orbit360-platform/core/policy-receipts-engine.js',
  'orbit360-platform/data/store-firestore-product-operational-p0.js',
  'orbit360-platform/modules/policy-receipts-v1199-bridge.js',
  'orbit360-platform/modules/policy-receipts-v1199-detail-guard.js'
]);
const CANCELLATION_QA_PATHS=Object.freeze([
  '.github/workflows/gravicentra-i66-privileged-role-exact-live-promotion.yml',
  CANCELLATION_SOURCE_QA_PATH,
  '.github/workflows/gravicentra-i66-privileged-role-three-function-preview-uat.yml',
  'tools/gravicentra-i6-6-carlos-paula-live-direct-renewal-synthetic-uat.cjs',
  'tools/gravicentra-i6-6-composite-preview-admission.test.cjs',
  'tools/gravicentra-i6-6-direct-forms-signed-driver.test.cjs',
  CANCELLATION_TEST_PATH,
  'tools/gravicentra-i6-6-frontend-preview-authority.cjs',
  'tools/gravicentra-i6-6-operational-release-candidate.cjs'
]);
const CANCELLATION_AUTHORITY=Object.freeze({
  kind:'CURRENT_DIRECTION_USER_MESSAGE',date:'2026-11-24',
  instructionExcerpt:'reporte qué cancelaciones también estaba mandando a Ops en vez de cancelar en firme. Pedí que todas las gestiones con póliza se deben poder hacer tanto directamente como solicita la gestión por Ops',
  effectiveCancellationDirect:true,requestViaOpsPreserved:true,existingPolicyWriteAuthorityOnly:true,
  publicationInstruction:'Pero cuando yo te dé hallazgos tienes que solucionarlos y publicarlos de una vez.'
});
const exactPathUnion=(...groups)=>[...new Set(groups.flat())].sort();
function validateCancellationRecovery(request,currentSource,previousRequest,{readBlob,readJson,readText}){
  if(!Object.hasOwn(request,'cancellationRecovery'))return [];
  const extension=request.cancellationRecovery;
  assert.equal(request.mode,makeScope.REQUEST_MODE,'I66_CANCELLATION_EXISTING_MAKE_COMPOSITION_REQUIRED');
  assert.match(request.sourceQaHead||'',/^[a-f0-9]{40}$/,'I66_CANCELLATION_SOURCE_QA_PIN_REQUIRED');
  assert.deepEqual(Object.keys(extension||{}).sort(),['productPathBlobs','receiptBlob','receiptPath','schema'],'I66_CANCELLATION_EXACT_EXTENSION_REQUIRED');
  assert.equal(extension.schema,'GI_I66_EFFECTIVE_CANCELLATION_PREVIEW_EXTENSION_V1');
  assert.ok([CANCELLATION_RECEIPT_PATH,CANCELLATION_SUCCESSOR_RECEIPT_PATH].includes(extension.receiptPath),'I66_CANCELLATION_EXACT_RECEIPT_REQUIRED');
  assert.match(extension.receiptBlob||'',/^[a-f0-9]{40}$/,'I66_CANCELLATION_RECEIPT_PIN_REQUIRED');
  assert.deepEqual(Object.keys(extension.productPathBlobs||{}).sort(),CANCELLATION_PATHS,'I66_CANCELLATION_EXACT_FOUR_OWNERS_REQUIRED');
  validateCancellationQaBinding(request.cancellationRecoveryQa);
  assert.deepEqual(request.cancellationRecoveryQa,{profile:CANCELLATION_QA_PROFILE,receiptPath:extension.receiptPath,receiptBlob:extension.receiptBlob},'I66_CANCELLATION_SIGNED_UI_QA_REQUIRED');
  assert.equal(previousRequest?.mode,makeScope.REQUEST_MODE,'I66_CANCELLATION_PENDING_MAKE_REQUEST_REQUIRED');
  assert.deepEqual(request.backendPaths,previousRequest.backendPaths,'I66_CANCELLATION_PENDING_MAKE_PATHS_CHANGED');
  assert.deepEqual(request.backendPathBlobs,previousRequest.backendPathBlobs,'I66_CANCELLATION_PENDING_MAKE_PINS_CHANGED');
  assert.deepEqual(request.backendPaths,makeScope.SOURCE_PATHS,'I66_CANCELLATION_MAKE_SCOPE_WIDENED');
  assert.equal(request.fiveFunctionExactPreviewRequired,true,'I66_CANCELLATION_FIVE_TARGETS_REQUIRED');
  assert.equal(request.backendLiveDeployAllowed,false);assert.equal(request.realDataWritesAllowed,false);
  assert.ok(request.startupRecovery&&request.directFormsRecovery&&request.financialRecovery,'I66_CANCELLATION_EXISTING_COMPOSITION_REQUIRED');
  assert.deepEqual(request.startupRecovery,previousRequest.startupRecovery,'I66_CANCELLATION_STARTUP_COMPOSITION_CHANGED');
  validatePreservedDirectFormsProducts(request,currentSource,previousRequest,{readBlob,readJson});
  for(const p of CANCELLATION_PATHS.filter(p=>FINANCIAL_PATHS.includes(p)))
    assert.equal(extension.productPathBlobs[p],request.financialRecovery.productPathBlobs?.[p],'I66_CANCELLATION_SHARED_FINANCIAL_OWNER_DRIFT');
  for(const ref of [request.sourceQaHead,'HEAD'])assert.equal(readBlob(ref,extension.receiptPath),extension.receiptBlob,'I66_CANCELLATION_RECEIPT_DRIFT');
  const receipt=readJson(request.sourceQaHead,extension.receiptPath);
  if(extension.receiptPath===CANCELLATION_SUCCESSOR_RECEIPT_PATH){
    validatePublishedPredecessor(receipt,CANCELLATION_SUCCESSOR_PREDECESSOR,request,{readBlob,readJson},['schema','status','gate','classification','authority','semantics','boundaries','runtimeRequirement','productPaths']);
    assert.equal(request.directFormsQaProfile,DIRECT_FORMS_ASSIGNED_ROLES_PROFILE,'I66_CANCELLATION_SUCCESSOR_ASSIGNED_ROLES_PROFILE_REQUIRED');
  }
  assert.equal(receipt.schema,'GI_I66_EFFECTIVE_CANCELLATION_DIRECT_OR_OPS_CAUSAL_SOURCE_V1');
  assert.equal(receipt.status,'SOURCE_FOCAL_REGRESSION_PASS_SIGNED_PREVIEW_LIVE_PENDING');
  assert.equal(receipt.gate,'I6.6');assert.equal(receipt.classification,'PRODUCT');
  assert.deepEqual(receipt.authority,CANCELLATION_AUTHORITY,'I66_CANCELLATION_CURRENT_DIRECTION_SCOPE_REQUIRED');
  assert.deepEqual(receipt.semantics,{country:'GT',directEffectiveCancellation:true,requestViaOpsPreserved:true,
    existingPolicyWriteAuthorityOnly:true,documentReferenceMotiveDateRequired:true,effectiveConfirmationRequired:true,
    sparseCanonicalPolicyWrite:true,canonicalServerReadbackRequired:true,idempotentReplay:true,
    policyFinancialFactsPreserved:true,receiptAndPaymentWrites:0,noAutomaticCustomerNotice:true},'I66_CANCELLATION_SEMANTICS_DRIFT');
  assert.deepEqual(receipt.boundaries,{productOwners:4,newBackendOwners:0,backendTargets:5,realDataWrites:0,
    authOrRoleChanges:0,bankMutations:0,deployments:0,signedPreview:'PENDING',signedLive:'PENDING'},'I66_CANCELLATION_SOURCE_BOUNDARIES_DRIFT');
  assert.deepEqual(receipt.runtimeRequirement,{profile:CANCELLATION_QA_PROFILE,preview:'SYNTHETIC_FORM_NO_CANONICAL_WRITE',
    live:'SYNTHETIC_CANONICAL_READBACK_RELOAD_REPLAY_FINANCIAL_PRESERVATION_CLEANUP',signedPreview:'PENDING',signedLive:'PENDING'},'I66_CANCELLATION_SIGNED_RUNTIME_PROOF_REQUIRED');
  assert.deepEqual(receipt.productPaths?.map(row=>row.path),CANCELLATION_PATHS,'I66_CANCELLATION_RECEIPT_EXACT_PATHS_REQUIRED');
  for(const row of receipt.productPaths){
    assert.deepEqual(Object.keys(row).sort(),['gitBlobSha','path','previousGitBlobSha','sha256']);
    assert.match(row.gitBlobSha||'',/^[a-f0-9]{40}$/);assert.match(row.previousGitBlobSha||'',/^[a-f0-9]{40}$/);assert.match(row.sha256||'',/^[a-f0-9]{64}$/);
    assert.notEqual(row.gitBlobSha,row.previousGitBlobSha,'I66_CANCELLATION_CAUSAL_SOURCE_CHANGE_REQUIRED');
    assert.equal(extension.productPathBlobs[row.path],row.gitBlobSha,'I66_CANCELLATION_REQUEST_BLOB_DRIFT');
    assert.equal(readBlob(currentSource,row.path),row.previousGitBlobSha,'I66_CANCELLATION_ACCEPTED_PREDECESSOR_DRIFT');
    for(const ref of [request.sourceQaHead,'HEAD'])assert.equal(readBlob(ref,row.path),row.gitBlobSha,'I66_CANCELLATION_PRODUCT_SOURCE_DRIFT');
  }
  assert.deepEqual(receipt.qaPaths?.map(row=>row.path),CANCELLATION_QA_PATHS,'I66_CANCELLATION_EXACT_QA_OWNERS_REQUIRED');
  for(const row of receipt.qaPaths){
    assert.deepEqual(Object.keys(row).sort(),['gitBlobSha','path','sha256']);
    assert.match(row.gitBlobSha||'',/^[a-f0-9]{40}$/);assert.match(row.sha256||'',/^[a-f0-9]{64}$/);
    for(const ref of [request.sourceQaHead,'HEAD'])assert.equal(readBlob(ref,row.path),row.gitBlobSha,'I66_CANCELLATION_QA_SOURCE_DRIFT');
  }
  assert.equal(typeof readText,'function','I66_CANCELLATION_SIGNED_TEST_INVOCATION_REQUIRED');
  const escapedTest=CANCELLATION_TEST_PATH.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
  assert.match(readText(request.sourceQaHead,CANCELLATION_SOURCE_QA_PATH),new RegExp('^\\s+node --test [^\\n]*'+escapedTest+'(?:\\s|$)','m'),'I66_CANCELLATION_SIGNED_TEST_INVOCATION_REQUIRED');
  const proof=receipt.localVerification;
  assert.deepEqual(proof?.tests?.map(row=>row.path),['tools/gravicentra-i6-6-composite-preview-admission.test.cjs',CANCELLATION_TEST_PATH],'I66_CANCELLATION_EXACT_LOCAL_PROOFS_REQUIRED');
  for(const result of proof.tests){
    assert.ok(Number.isSafeInteger(result.passed)&&result.passed>0,'I66_CANCELLATION_LOCAL_TEST_NOT_PASSED');
    assert.equal(result.failed,0,'I66_CANCELLATION_LOCAL_TEST_FAILED');assert.equal(result.skipped,0,'I66_CANCELLATION_LOCAL_TEST_SKIPPED');
    assert.match(result.reportSha256||'',/^[a-f0-9]{64}$/,'I66_CANCELLATION_LOCAL_REPORT_PIN_REQUIRED');
  }
  assert.equal(proof.passed,proof.tests.reduce((sum,row)=>sum+row.passed,0));
  assert.equal(proof.failed,0);assert.equal(proof.skipped,0);
  return [...CANCELLATION_PATHS];
}
function previewRequestTransition(request, previousRequest) {
  if (JSON.stringify(request) === JSON.stringify(previousRequest)) return false;
  assert.ok(Number.isSafeInteger(request?.version) && request.version > 0,
    'PREVIEW_REQUEST_VERSION_INVALID');
  assert.equal(request.version,(previousRequest?.version || 0)+1,'PREVIEW_REQUEST_VERSION_DRIFT');
  return true;
}

// The pending request35 must reach its existing COMMITTED five-target release
// before this bounded product successor can be admitted. Its published receipts
// remain immutable evidence of that epoch; the linked receipt below owns only
// the reported Ops/direct-entry changes and their exact source tests.
const OPS_DIRECT_SOURCE_BASE='02ab462c1b999456859af68dab3fcabbcfd777c2';
const OPS_DIRECT_ACCEPTED_SOURCE='16e3a70baf4e31ef8453173990f32a398c65e59b';
const OPS_DIRECT_RECEIPT_PATH=dir+'I6_6_OPS_DIRECT_CAUSAL_SUCCESSOR_SOURCE_20261125.json';
const OPS_DIRECT_PRODUCT_PATHS=Object.freeze([
  'functions/product-ops-leads-domain.js',
  'orbit360-platform/core/ciclo.js',
  'orbit360-platform/core/issuance-workflow-v1201.js',
  'orbit360-platform/data/store-firestore-product-operational-p0.js',
  'orbit360-platform/modules/issuance-endosos-v1201-bridge.js',
  'orbit360-platform/modules/issuance-endosos-v1201-refinements.js',
  'orbit360-platform/modules/ops-workflows-v1201-bridge.js',
  'orbit360-platform/modules/policy-receipts-v1199-detail-guard.js',
  'orbit360-platform/modules/siniestros.js'
]);
const OPS_DIRECT_TEST_PATHS=Object.freeze([
  'tools/gravicentra-i6-6-issued-endorsement-direct-entry.test.cjs',
  'tools/gravicentra-i6-6-ops-direct-successor-admission.test.cjs',
  'tools/gravicentra-i6-6-ops-resolution-signed-proof.test.cjs',
  'tools/gravicentra-i6-6-ops-resolution-ui.test.cjs',
  'tools/gravicentra-i6-6-ops-resolution.test.cjs',
  'tools/gravicentra-i6-6-renewal-direct-form-entry.test.cjs'
]);
const OPS_DIRECT_DRIVER_PATHS=Object.freeze([
  'tools/gravicentra-i6-6-carlos-paula-live-synthetic-ops-leads-uat.cjs',
  'tools/gravicentra-i6-6-carlos-real-signed-synthetic-preview-uat.cjs'
]);
const OPS_DIRECT_MECHANISM_QA_PATHS=Object.freeze([
  '.github/workflows/gravicentra-i66-privileged-role-parity-source-qa.yml',
  'tools/gravicentra-i6-6-composite-preview-admission.test.cjs',
  'tools/gravicentra-i6-6-frontend-preview-authority.cjs',
  'tools/gravicentra-i6-6-preview-channel-reuse-guard.cjs'
]);
const OPS_DIRECT_QA_PATHS=Object.freeze(exactPathUnion(
  OPS_DIRECT_MECHANISM_QA_PATHS,
  OPS_DIRECT_TEST_PATHS,OPS_DIRECT_DRIVER_PATHS));
const OPS_DIRECT_INHERITED_FIELDS=Object.freeze([
  'mode','backendPaths','backendPreviewRequired','backendLiveDeployAllowed','fiveFunctionExactPreviewRequired',
  'scopeContractBlob','balanceCorrection','realDataWritesAllowed','realCustomerWritesAllowed',
  'liveDeployAuthorized','releaseAfterPreviewAllowed','startupRecovery','directFormsRecovery','directFormsQa',
  'directFormsQaProfile','financialRecovery','financialRecoveryQa','cancellationRecovery','cancellationRecoveryQa'
]);
const OPS_DIRECT_HISTORY_PATHS=Object.freeze(exactPathUnion([
  STARTUP_RECEIPT_PATH,DIRECT_FORMS_RECEIPT_PATH,DIRECT_FORMS_QA_REVISION_RECEIPT_PATH,
  DIRECT_FORMS_ASSIGNED_ROLES_RECEIPT_PATH,DIRECT_FORMS_INSURER_EDITOR_RECEIPT_PATH,
  FINANCIAL_RECEIPT_PATH,FINANCIAL_SUCCESSOR_RECEIPT_PATH,FINANCIAL_AUTHORITY_PATH,
  CANCELLATION_RECEIPT_PATH,CANCELLATION_SUCCESSOR_RECEIPT_PATH,
  makeScope.CONTRACT_PATH,makeScope.BALANCE_RECEIPT_PATH
]));
function validateOpsDirectSuccessor(request,current,previousRequest,transport,{readBlob,readJson,readBytes,changedPinnedPaths}){
  if(!Object.hasOwn(request,'opsDirectRecovery'))return null;
  assert.equal(request.mode,makeScope.REQUEST_MODE,'I66_OPS_DIRECT_EXISTING_COMPOSITION_REQUIRED');
  assert.equal(current.sourceSha,OPS_DIRECT_ACCEPTED_SOURCE,'I66_OPS_DIRECT_COMMITTED_REQUEST35_REQUIRED');
  assert.equal(current.scope,'COMPOSITE','I66_OPS_DIRECT_COMMITTED_COMPOSITE_REQUIRED');
  assert.equal(current.backendFunctionsChanged,5,'I66_OPS_DIRECT_FIVE_ACCEPTED_TARGETS_REQUIRED');
  const predecessor=readJson(OPS_DIRECT_ACCEPTED_SOURCE,transportPath).frontendPreviewRequest;
  assert.equal(predecessor.version,35,'I66_OPS_DIRECT_EXACT_PREDECESSOR_REQUEST');
  assert.deepEqual(transport.lastConsumedFrontendPreviewRequest,predecessor,'I66_OPS_DIRECT_REQUEST35_NOT_CONSUMED');
  assert.equal(transport.lastConsumedOperationalCandidate?.sourceSha,current.sourceSha,'I66_OPS_DIRECT_ACCEPTED_CANDIDATE_DRIFT');
  assert.equal(transport.lastConsumedOperationalCandidate?.artifactDigest,current.artifactDigest,'I66_OPS_DIRECT_ACCEPTED_ARTIFACT_DRIFT');
  const extension=request.opsDirectRecovery;
  assert.deepEqual(Object.keys(extension||{}).sort(),['productPathBlobs','receiptBlob','receiptPath','schema'],'I66_OPS_DIRECT_CLOSED_EXTENSION_REQUIRED');
  assert.equal(extension.schema,'GI_I66_OPS_DIRECT_CAUSAL_SUCCESSOR_V1');
  assert.equal(extension.receiptPath,OPS_DIRECT_RECEIPT_PATH,'I66_OPS_DIRECT_EXACT_RECEIPT_REQUIRED');
  assert.match(extension.receiptBlob||'',/^[a-f0-9]{40}$/,'I66_OPS_DIRECT_RECEIPT_PIN_REQUIRED');
  assert.deepEqual(Object.keys(extension.productPathBlobs||{}).sort(),OPS_DIRECT_PRODUCT_PATHS,'I66_OPS_DIRECT_EXACT_PRODUCT_SCOPE_REQUIRED');
  if(previousRequest?.version===35)assert.deepEqual(previousRequest,predecessor,'I66_OPS_DIRECT_PREDECESSOR_REQUEST_DRIFT');
  else {
    assert.ok(Number.isSafeInteger(previousRequest?.version)&&previousRequest.version>35,'I66_OPS_DIRECT_PREDECESSOR_VERSION_REQUIRED');
    assert.deepEqual(previousRequest.opsDirectRecovery,extension,'I66_OPS_DIRECT_RETRY_EXTENSION_CHANGED');
    assert.deepEqual(previousRequest.backendPathBlobs,request.backendPathBlobs,'I66_OPS_DIRECT_RETRY_BACKEND_CHANGED');
    for(const field of OPS_DIRECT_INHERITED_FIELDS)
      assert.deepEqual(previousRequest[field],predecessor[field],'I66_OPS_DIRECT_RETRY_INHERITED_'+field);
  }
  for(const field of OPS_DIRECT_INHERITED_FIELDS)
    assert.deepEqual(request[field],predecessor[field],'I66_OPS_DIRECT_INHERITED_'+field);
  for(const ref of [request.sourceQaHead,'HEAD'])
    assert.equal(readBlob(ref,OPS_DIRECT_RECEIPT_PATH),extension.receiptBlob,'I66_OPS_DIRECT_RECEIPT_SOURCE_DRIFT');
  const receipt=readJson(request.sourceQaHead,OPS_DIRECT_RECEIPT_PATH);
  assert.deepEqual(Object.keys(receipt||{}).sort(),['authority','boundaries','gate','historicalReceipts','id','localVerification',
    'predecessor','productPaths','qaPaths','runtimeRequirements','schema','status'].sort(),'I66_OPS_DIRECT_CLOSED_RECEIPT_REQUIRED');
  assert.equal(receipt.schema,'GI_I66_OPS_DIRECT_CAUSAL_SUCCESSOR_SOURCE_V1');
  assert.equal(receipt.id,'I6_6_OPS_DIRECT_CAUSAL_SUCCESSOR_20261125');
  assert.equal(receipt.gate,'I6.6');
  assert.equal(receipt.status,'SOURCE_CAUSAL_TESTS_PASS_PREVIEW_LIVE_PENDING');
  assert.deepEqual(receipt.predecessor,{sourceBaseHead:OPS_DIRECT_SOURCE_BASE,acceptedSourceSha:OPS_DIRECT_ACCEPTED_SOURCE,
    requestVersion:35,acceptanceRequired:'EXISTING_COMMITTED_COMPOSITE_PHYSICAL_GUARD'},'I66_OPS_DIRECT_PREDECESSOR_DRIFT');
  assert.deepEqual(receipt.authority,{kind:'CURRENT_DIRECTION_USER_MESSAGE',date:'2026-11-25',
    scope:'COMPLETE_EXISTING_OPS_AND_DIRECT_POLICY_WORKFLOWS_WITH_CANONICAL_OWNERS'},'I66_OPS_DIRECT_AUTHORITY_SCOPE_DRIFT');
  assert.deepEqual(receipt.boundaries,{productOwners:9,backendTargets:5,existingWritersOnly:true,newRoles:false,
    sourceOnly:true,realDataWrites:0,externalMessagesSent:0,runtimeAcceptance:false,sameArtifactPreviewLiveRequired:true},
    'I66_OPS_DIRECT_BOUNDARY_DRIFT');
  assert.deepEqual(receipt.runtimeRequirements,{directFormsProfile:DIRECT_FORMS_ASSIGNED_ROLES_PROFILE,
    previewDirectFormsChecks:63,liveDirectFormsChecks:113,financialStagesEachPhase:48,
    existingManagementOpenResolveReloadReplayRequired:true,signedPreview:'PENDING',signedLive:'PENDING'},
    'I66_OPS_DIRECT_RUNTIME_GATES_REQUIRED');
  assert.deepEqual(receipt.productPaths?.map(row=>row.path),OPS_DIRECT_PRODUCT_PATHS,'I66_OPS_DIRECT_PRODUCT_ROWS_DRIFT');
  assert.deepEqual(receipt.qaPaths?.map(row=>row.path),OPS_DIRECT_QA_PATHS,'I66_OPS_DIRECT_QA_ROWS_DRIFT');
  assert.equal(typeof readBytes,'function','I66_OPS_DIRECT_BYTE_PROOF_REQUIRED');
  for(const row of [...receipt.productPaths,...receipt.qaPaths]){
    assert.deepEqual(Object.keys(row).sort(),['beforeGitBlobSha','gitBlobSha','path','sha256'],'I66_OPS_DIRECT_CLOSED_SOURCE_ROW');
    assert.match(row.gitBlobSha||'',/^[a-f0-9]{40}$/);assert.match(row.sha256||'',/^[a-f0-9]{64}$/);
    if(row.beforeGitBlobSha!==null)assert.match(row.beforeGitBlobSha||'',/^[a-f0-9]{40}$/);
    if(OPS_DIRECT_PRODUCT_PATHS.includes(row.path))assert.notEqual(row.beforeGitBlobSha,null,'I66_OPS_DIRECT_EXISTING_OWNER_REQUIRED');
    assert.notEqual(row.gitBlobSha,row.beforeGitBlobSha,'I66_OPS_DIRECT_CAUSAL_SOURCE_CHANGE_REQUIRED');
    for(const ref of [OPS_DIRECT_SOURCE_BASE,OPS_DIRECT_ACCEPTED_SOURCE])
      assert.equal(readBlob(ref,row.path),row.beforeGitBlobSha,'I66_OPS_DIRECT_PREIMAGE_DRIFT');
    for(const ref of [request.sourceQaHead,'HEAD']){
      assert.equal(readBlob(ref,row.path),row.gitBlobSha,'I66_OPS_DIRECT_POSTIMAGE_DRIFT');
      const bytes=readBytes(ref,row.path);
      assert.equal(require('node:crypto').createHash('sha256').update(bytes).digest('hex'),row.sha256,'I66_OPS_DIRECT_BYTE_DIGEST_DRIFT');
    }
    if(OPS_DIRECT_PRODUCT_PATHS.includes(row.path))assert.equal(extension.productPathBlobs[row.path],row.gitBlobSha,'I66_OPS_DIRECT_REQUEST_POSTIMAGE_DRIFT');
  }
  const opsPath='functions/product-ops-leads-domain.js';
  assert.deepEqual(request.backendPathBlobs,{...predecessor.backendPathBlobs,[opsPath]:extension.productPathBlobs[opsPath]},
    'I66_OPS_DIRECT_ONLY_EXISTING_OPS_BACKEND_MAY_CHANGE');
  assert.deepEqual(receipt.historicalReceipts?.map(row=>row.path),OPS_DIRECT_HISTORY_PATHS,'I66_OPS_DIRECT_EXACT_HISTORY_REQUIRED');
  for(const row of receipt.historicalReceipts){
    assert.deepEqual(Object.keys(row).sort(),['gitBlobSha','path']);assert.match(row.gitBlobSha||'',/^[a-f0-9]{40}$/);
    for(const ref of [OPS_DIRECT_ACCEPTED_SOURCE,OPS_DIRECT_SOURCE_BASE,request.sourceQaHead,'HEAD'])
      assert.equal(readBlob(ref,row.path),row.gitBlobSha,'I66_OPS_DIRECT_PUBLISHED_HISTORY_CHANGED');
  }
  assert.equal(typeof changedPinnedPaths,'function','I66_OPS_DIRECT_PINNED_DIFF_REQUIRED');
  assert.deepEqual(changedPinnedPaths(OPS_DIRECT_ACCEPTED_SOURCE,request.sourceQaHead),
    exactPathUnion(OPS_DIRECT_PRODUCT_PATHS,OPS_DIRECT_DRIVER_PATHS,OPS_DIRECT_MECHANISM_QA_PATHS),
    'I66_OPS_DIRECT_UNRELATED_RELEASE_OR_QA_CHANGE');
  const proof=receipt.localVerification;
  assert.deepEqual(Object.keys(proof||{}).sort(),['direct','ops','opsReconcile','signedDriverQa'],'I66_OPS_DIRECT_ALL_CAUSAL_PROOFS_REQUIRED');
  for(const result of Object.values(proof)){
    assert.deepEqual(Object.keys(result||{}).sort(),['baselineFailed','baselinePassed','baselineReportSha256',
      'candidateFailed','candidatePassed','candidateReportSha256','skipped'],'I66_OPS_DIRECT_CLOSED_TEST_PROOF');
    assert.ok(Number.isSafeInteger(result.baselineFailed)&&result.baselineFailed>0,'I66_OPS_DIRECT_REPRODUCED_FAILURE_REQUIRED');
    assert.ok(Number.isSafeInteger(result.baselinePassed)&&result.baselinePassed>=0);
    assert.ok(Number.isSafeInteger(result.candidatePassed)&&result.candidatePassed>0,'I66_OPS_DIRECT_SOURCE_TEST_PASS_REQUIRED');
    assert.equal(result.candidateFailed,0);assert.equal(result.skipped,0);
    for(const key of ['baselineReportSha256','candidateReportSha256'])assert.match(result[key]||'',/^[a-f0-9]{64}$/);
  }
  return [...OPS_DIRECT_PRODUCT_PATHS];
}

const historicalPaymentUnit=Object.freeze({
  name:'documented-historical-payment',
  target:'orbit360CobrosReconciliationCommand',
  region:'us-central1',
  roles:['Dirección','Operativo'],
  changedOwners:['functions/cobros-reconciliation-domain.js','functions/payment-inference-engine.js'],
  closure:['b4-003-scoped-access-boundary.js','cobros-ledger-contract.js','cobros-reconciliation-domain.js',
    'cobros-source-intake-v2.js','payment-inference-engine.js','product-active-role-contract.js','proposal-application-boundary.js'],
  packagePaths:['bootstrap.js','index.js','package-lock.json','package.json'],
  tests:['tools/gravicentra-i6-6-r51-documentary-variance.test.cjs','tools/gravicentra-i6-6-r51-payment-application-preservation.test.cjs','tools/gravicentra-i6-6-siga-historical-payment-reconciliation.test.cjs'],
  requires:['firebase-auth','firestore','cloud-functions','existing-hosting'],
  providerBindingSchema:'GI_I66_SCOPED_FUNCTION_PACKAGE_V1'
});
function validateFunctionalUnitSuccessor(binding,current,readBlob) {
  const c=historicalPaymentUnit;
  assert.deepEqual(Object.keys(binding||{}).sort(),['schema','scope','unit','dependencies','targets','roles','owners','sourcePins','sourceQa','predecessor','releaseEpoch'].sort(),'SCOPED_BINDING_FIELDS');
  assert.equal(binding.schema,c.providerBindingSchema);
  assert.equal(binding.unit,c.name);assert.equal(binding.scope,'BACKEND_CALLABLE');
  assert.deepEqual(binding.dependencies,c.requires,'FUNCTIONAL_DEPENDENCIES_REQUIRED');
  assert.deepEqual(binding.targets,{preview:c.target+'Preview',live:c.target,region:c.region},'EXACT_FUNCTION_TARGETS_REQUIRED');
  assert.deepEqual(binding.roles,c.roles,'SIGNED_ROLE_COVERAGE_REQUIRED');assert.deepEqual(binding.owners,c.changedOwners,'BOTH_FINANCIAL_OWNERS_REQUIRED');
  assert.deepEqual(binding.sourceQa,c.tests,'EXACT_FUNCTIONAL_REGRESSIONS_REQUIRED');
  const paths=[...c.closure,...c.packagePaths].map(p=>'functions/'+p).concat(c.tests).sort();
  assert.deepEqual(Object.keys(binding.sourcePins).sort(),paths,'COMPLETE_DEPENDENCY_CLOSURE_REQUIRED');
  for(const file of paths){
    assert.match(binding.sourcePins[file],/^[a-f0-9]{40}$/);
    assert.equal(readBlob(file),binding.sourcePins[file],'FUNCTIONAL_SOURCE_PIN_DRIFT '+file);
  }
  assert.ok(Number.isSafeInteger(binding.releaseEpoch)&&binding.releaseEpoch>=0);
  assert.equal(binding.releaseEpoch,current.functionalEpoch||0,'STALE_FUNCTIONAL_RELEASE_EPOCH');
  assert.deepEqual(Object.keys(binding.predecessor).sort(),['artifactDigest','buildId','hostingVersion','sourceSha','revision','archiveSha256','sourceGeneration','previewRevision','previewSourceGeneration','previewArchiveSha256'].sort());
  for(const k of ['sourceSha','buildId','artifactDigest','hostingVersion'])assert.equal(binding.predecessor[k],current[k],'PHYSICAL_PREDECESSOR_'+k);
  const live=current.backendRevisions.find(r=>r.name===c.target&&r.region===c.region);
  assert.equal(binding.predecessor.revision,live?.currentRevision,'LIVE_BACKEND_PREDECESSOR');
  for(const k of ['archiveSha256','previewArchiveSha256'])assert.match(binding.predecessor[k],/^[a-f0-9]{64}$/);
  for(const k of ['sourceGeneration','previewSourceGeneration'])assert.match(binding.predecessor[k],/^[1-9][0-9]+$/);
  assert.match(binding.predecessor.previewRevision,/^orbit360cobrosreconciliationcommandpreview-[0-9]+-[a-z0-9]+$/);
  return binding;
}

// A focal Hosting request has its own identity. It cannot consume the claim or
// replace the manifest of the composite backend request in the same transport.
function admitFocalHostingRequest({request, control, transport, receipt, manifestChanges, pins}) {
  assert.equal(request.schema, 'GI_I66_FOCAL_HOSTING_REQUEST_V1');
  assert.equal(request.scope, 'HOSTING_ONLY');
  assert.equal(control.gateState.gates.I6.activeSubgate, 'I6.6');
  const physical = transport.currentPhysicalHostingRelease;
  const current = control[control.currentExecutionDecisionPointer];
  assert.equal(request.generation, transport.frontendReleaseSequence + 1);
  assert.equal(current.generation, transport.frontendReleaseSequence);
  assert.equal(current.receiptGitBlobSha, request.previousReceiptBlob);
  assert.equal(request.previousReceiptPath, current.receiptPath);
  assert.equal(receipt.generation, current.generation);
  for (const field of ['artifactId', 'artifactDigest', 'sourceSha', 'buildId']) {
    assert.deepEqual([physical[field], receipt.target[field]], [current[field], current[field]]);
  }
  assert.deepEqual([physical.liveHostingVersion, receipt.target.hostingVersion], [current.hostingVersion, current.hostingVersion]);
  assert.equal(request.protectedPreviewRequestVersion, transport.frontendPreviewRequest.version);
  assert.equal(transport.forbidBackendFunctionDeploy, true);
  assert.equal(transport.forbidFirestoreRulesDataAuthWrites, true);
  assert.ok(Array.isArray(request.changes) && request.changes.length > 0);
  assert.equal(new Set(request.changes).size, request.changes.length);
  assert.deepEqual(manifestChanges.map(row => row.id), request.changes);
  const approved = new Map();
  for (const change of manifestChanges) {
    assert.equal(change.approvedByDirection, true);
    for (const item of change.paths) {
      if (!item.path.startsWith('orbit360-platform/')) {
        assert.match(item.path, /^tools\//, 'FOCAL_BACKEND_DEPENDENCY');
        continue;
      }
      // Cobros 2026-12-25: permit exactly the independently composed E3
      // data owner. The positive exception is not a general data-directory grant.
      if (item.path === 'orbit360-platform/data/store-firestore-product-operational-p0.js') {
        assert.ok([
          '743ec7f1776d881fdbd6e54df14d4b3fc4cb60fa',
          'f256d8774a61fed1564b871d94e969b4dfeef695'
        ].includes(item.gitBlobSha), 'FOCAL_COBROS_DATA_SOURCE_PIN');
      } else {
        assert.match(item.path, /^orbit360-platform\/(core|modules)\/[A-Za-z0-9_-]+\.js$/);
      }
      if (approved.has(item.path)) assert.equal(item.replaces?.priorGitBlobSha, approved.get(item.path));
      approved.set(item.path, item.gitBlobSha);
    }
  }
  const projections = request.servedOwnerProjections || [];
  assert.ok(Array.isArray(projections),'FOCAL_PROJECTION_LIST');
  assert.equal(new Set(projections.map(row=>row.path)).size,projections.length,'FOCAL_PROJECTION_UNIQUE');
  const byPath = new Map(projections.map(row=>[row.path,row]));
  for (const row of projections) assert.ok(approved.has(row.path),'FOCAL_PROJECTION_SCOPE');
  const approvedPins = pins.map(pin=>{
    const row=byPath.get(pin.path);
    assert.deepEqual(pin.projection,row,'FOCAL_SIGNED_PROJECTION');
    if (!row) return [pin.path,pin.after];
    assert.deepEqual([pin.before,pin.after],[row.servedBefore,row.servedAfter],'FOCAL_PHYSICAL_PROJECTION');
    return [pin.path,row.sourceAfter];
  });
  assert.deepEqual(approvedPins,[...approved].sort(([a],[b])=>a < b ? -1 : a > b ? 1 : 0));
  assert.ok(pins.length > 0 && pins.every(row => row.before !== row.after));
  if (approved.has('orbit360-platform/data/store-firestore-product-operational-p0.js')) {
    const expected = [
      ['orbit360-platform/data/store-firestore-product-operational-p0.js',
        '0138ba3d11b767d38a664db76e8a4d4b2c948919','743ec7f1776d881fdbd6e54df14d4b3fc4cb60fa'],
      ['orbit360-platform/modules/cobros.js',
        'b7813be360a778cd199579cc3898a0179f2e3c2a','b1646a91623c955e9f1faa75d61ced13f32db458']
    ];
    assert.equal(current.sourceSha, '65c825b2808a615ca4195bdde6689dbdbe3193b2', 'FOCAL_COBROS_E3_SOURCE');
    assert.equal(current.receiptGitBlobSha, '11fdb3bee494541513482666d6215f45cbad0567', 'FOCAL_COBROS_E3_RECEIPT');
    assert.equal(current.hostingVersion, 'sites/ays-orbit-360-lab/versions/332999a55b189108', 'FOCAL_COBROS_E3_VERSION');
    assert.equal(current.artifactDigest, 'sha256:7cb782848a45083047c4899bc30c13bf5be46429607e42597d09342becfc9acc', 'FOCAL_COBROS_E3_DIGEST');
    assert.deepEqual(pins.map(({path,before,after}) => [path,before,after]), expected, 'FOCAL_COBROS_EXACT_OWNER_PAIR');
    // SOURCE may retain its exact canonical owners with the selective
    // module equivalence proved by the original focal planner.
    // No other source/served pins, owner paths or changes are allowed here.
    for (const [path,before,after] of expected) {
      const projection = byPath.get(path);
      if (projection && path === expected[0][0]) {
        assert.deepEqual(
          [projection.sourceBefore,projection.sourceAfter,projection.servedBefore,projection.servedAfter],
          ['d9b6806958da950f7a3aff28ca8b164220f827d6','f256d8774a61fed1564b871d94e969b4dfeef695',before,after],
          'FOCAL_COBROS_EXACT_DATA_PROJECTION');
        assert.equal(approved.get(path), projection.sourceAfter, 'FOCAL_COBROS_APPROVED_DATA_SOURCE_PIN');
      } else if (projection && path === expected[1][0]) {
        assert.deepEqual(request.changes,['I6_6_COBROS_AUTHENTICATED_DETAIL_20261225'],'FOCAL_COBROS_SELECTIVE_CHANGE');
        assert.ok(byPath.has(expected[0][0]),'FOCAL_COBROS_CANONICAL_DATA_PROJECTION_REQUIRED');
        assert.deepEqual(
          [projection.sourceBefore,projection.sourceAfter,projection.servedBefore,projection.servedAfter],
          ['65aae3301eb3f0727389c6874b1f12d9f699d320','57aa6cd3425782962cd4e1fc10b5801d202957e5',before,after],
          'FOCAL_COBROS_EXACT_MODULE_PROJECTION');
        assert.equal(approved.get(path),projection.sourceAfter,'FOCAL_COBROS_APPROVED_MODULE_SOURCE_PIN');
      } else {
        assert.equal(projection, undefined, 'FOCAL_COBROS_UNAPPROVED_PROJECTION');
        assert.equal(approved.get(path), after, 'FOCAL_COBROS_APPROVED_OWNER_PIN');
      }
    }
  }
  return true;
}

async function admitPreview(transport,api,readMarker,providerOptions={}) {
  const request = transport.frontendPreviewRequest;
  const previous = JSON.parse(git('show','HEAD^:'+transportPath));
  if (!previewRequestTransition(request,previous.frontendPreviewRequest)) return false;
  const composite=request.mode==='COMPOSITE_ARTIFACT_HOSTING_PREVIEW_ONLY',makeIngress=request.mode===makeScope.REQUEST_MODE;
  assert.ok(request.mode==='PREVIEW_HOSTING_ONLY'||composite||makeIngress,'PREVIEW_REQUEST_MODE_INVALID');
  if(makeIngress){
    assert.equal(request.backendPreviewRequired,true,'BACKEND_PREVIEW_ACCEPTANCE_REQUIRED');
    assert.equal(request.backendLiveDeployAllowed,false,'NO_UNCERTIFIED_BACKEND_LIVE');
    assert.equal(request.realDataWritesAllowed,false,'NO_REAL_WRITES_IN_PREVIEW');
    assert.equal(request.fiveFunctionExactPreviewRequired,true);
    assert.equal(request.scopeContractBlob,makeScope.CONTRACT_BLOB);
    assert.deepEqual(request.balanceCorrection,makeScope.BALANCE_CORRECTION,'I66_MAKE_BALANCE_FOCAL_REQUIRED');
    assert.equal(git('rev-parse',request.sourceQaHead+':'+makeScope.FRONTEND_PATH),makeScope.FRONTEND_BLOB,'I66_MAKE_BALANCE_SOURCE_BLOB_DRIFT');
    assert.equal(git('rev-parse',request.sourceQaHead+':'+makeScope.BALANCE_RECEIPT_PATH),makeScope.BALANCE_RECEIPT_BLOB,'I66_MAKE_BALANCE_AUTHORITY_BLOB_DRIFT');
    assert.deepEqual(request.backendPaths,makeScope.SOURCE_PATHS,'I66_MAKE_BACKEND_EXACT_SCOPE_REQUIRED');
    assert.deepEqual(Object.keys(request.backendPathBlobs||{}).sort(),makeScope.SOURCE_PATHS);
    for(const p of request.backendPaths)assert.equal(request.backendPathBlobs[p],git('rev-parse',request.sourceQaHead+':'+p),'BACKEND_SOURCE_BLOB_DRIFT');
  }
  if(composite){
    assert.equal(request.backendPreviewRequired,true,'BACKEND_PREVIEW_ACCEPTANCE_REQUIRED');
    assert.equal(request.backendLiveDeployAllowed,false,'NO_UNCERTIFIED_BACKEND_LIVE');
    assert.equal(request.realDataWritesAllowed,false,'NO_REAL_WRITES_IN_PREVIEW');
    assert.deepEqual(request.backendPaths,['functions/product-ops-leads-domain.js'],'BACKEND_OWNER_SCOPE_DRIFT');
    assert.equal(request.backendPathBlobs?.[request.backendPaths[0]],
      git('rev-parse',request.sourceQaHead+':'+request.backendPaths[0]),'BACKEND_SOURCE_BLOB_DRIFT');
  }
  assert.equal(transport.livePromotionAuthorized,false);
  assert.equal(transport.noHostingPromotion,true);
  assert.equal(transport.forbidBackendFunctionDeploy,true);
  assert.equal(transport.forbidFirestoreRulesDataAuthWrites,true);
  const control = JSON.parse(fs.readFileSync(dir+'CONTROL_PLANE.json'));
  assert.equal(control.gateState.gates.I6.activeSubgate,'I6.6');
  const current = control[control.currentExecutionDecisionPointer];
  const physical = transport.currentPhysicalHostingRelease;
  assert.ok(current && physical && request.previousReceiptBlob);
  assert.equal(current.receiptGitBlobSha, request.previousReceiptBlob);
  assert.equal(git('rev-parse','HEAD:'+current.receiptPath),request.previousReceiptBlob);
  for (const field of ['artifactId','artifactDigest','sourceSha','buildId'])
    assert.equal(current[field],physical[field]);
  assert.equal(current.hostingVersion,physical.liveHostingVersion);
  assert.match(request.sourceQaHead,/^[0-9a-f]{40}$/);
  assert.match(request.manifestBlob,/^[0-9a-f]{40}$/);
  git('merge-base','--is-ancestor',current.sourceSha,request.sourceQaHead);
  git('merge-base','--is-ancestor',request.sourceQaHead,'HEAD');
  assert.equal(git('rev-parse',request.sourceQaHead+':'+manifest),request.manifestBlob);
  assert.equal(git('rev-parse','HEAD:'+manifest),request.manifestBlob);
  let opsDirectPaths=null,startupPaths=[],directFormsPaths=[],financialPaths=[],cancellationPaths=[];
  if(Object.hasOwn(request,'opsDirectRecovery')){
    // The old recovery extensions describe the accepted request35 epoch. Do not
    // reinterpret their E3 preimages against a newly accepted physical release.
    // First prove that exact completed release through its existing owner, then
    // validate the only permitted product successor and preserve every receipt.
    const state=JSON.parse(fs.readFileSync('orbit360-platform/docs/recovery/orbit360-recovery-state-v1.json'));
    assert.deepEqual(require('./gravicentra-i66-frontend-control.cjs').physicalGuard(control,state,transport,fs),current,
      'I66_OPS_DIRECT_PHYSICAL_ACCEPTANCE_REQUIRED');
    const releaseOwner=require('./gravicentra-i6-6-operational-release-candidate.cjs');
    opsDirectPaths=validateOpsDirectSuccessor(request,current,previous.frontendPreviewRequest,transport,{
      readBlob:(ref,p)=>git('ls-tree','--format=%(objectname)',ref,'--',p)||null,
      readJson:(ref,p)=>JSON.parse(git('show',ref+':'+p)),
      readBytes:(ref,p)=>execFileSync('git',['show',ref+':'+p]),
      changedPinnedPaths:(from,to)=>git('diff','--name-only',from,to,'--',...releaseOwner.PINNED_OWNER_PATHS).split('\n').filter(Boolean).sort()
    });
  }else{
    startupPaths=validateStartupRecovery(request,current.sourceSha,previous.frontendPreviewRequest,{
      readBlob:(ref,p)=>git('rev-parse',ref+':'+p),readJson:(ref,p)=>JSON.parse(git('show',ref+':'+p))
    });
    directFormsPaths=validateDirectFormsRecovery(request,current.sourceSha,previous.frontendPreviewRequest,{
      readBlob:(ref,p)=>git('rev-parse',ref+':'+p),readJson:(ref,p)=>JSON.parse(git('show',ref+':'+p))
    });
    financialPaths=validateFinancialRecovery(request,current.sourceSha,previous.frontendPreviewRequest,{
      readBlob:(ref,p)=>git('rev-parse',ref+':'+p),readJson:(ref,p)=>JSON.parse(git('show',ref+':'+p))
    });
    cancellationPaths=validateCancellationRecovery(request,current.sourceSha,previous.frontendPreviewRequest,{
      readBlob:(ref,p)=>git('rev-parse',ref+':'+p),readJson:(ref,p)=>JSON.parse(git('show',ref+':'+p)),readText:(ref,p)=>git('show',ref+':'+p)
    });
  }
  const roots = ['orbit360-platform','functions','firebase.json','storage.rules','firestore.rules',
    'database.rules.json','tools/gravicentra-i6-1-preview-package.mjs',':(exclude)orbit360-platform/docs/recovery/orbit360-recovery-state-v1.json'];
  git('diff','--quiet',request.sourceQaHead,'HEAD','--',...roots);
  const paths=git('diff','--name-only',current.sourceSha,request.sourceQaHead,'--',...roots).split('\n');
  const frontendPath=p=>/^orbit360-platform\/(modules|core)\/[\w.-]+\.js$/.test(p);
  if(makeIngress&&opsDirectPaths){
    assert.deepEqual(paths,opsDirectPaths,'I66_OPS_DIRECT_EXACT_ACCEPTED_SUCCESSOR_DELTA_REQUIRED');
  }else if(makeIngress){
    assert.deepEqual(paths,exactPathUnion(makeScope.PRODUCT_PATHS,startupPaths,directFormsPaths,financialPaths,cancellationPaths),'I66_MAKE_BALANCE_AND_BACKEND_EXACT_PRODUCT_DELTA_REQUIRED');
    assert.deepEqual(paths.filter(p=>frontendPath(p)||startupPaths.includes(p)||cancellationPaths.includes(p)),exactPathUnion([makeScope.FRONTEND_PATH],startupPaths,directFormsPaths,financialPaths.filter(frontendPath),cancellationPaths),
      'I66_MAKE_NO_UNRELATED_FRONTEND_DELTA');
  }else if(composite){
    assert.ok(paths.some(frontendPath),'COMPOSITE_FRONTEND_MISSING');
    assert.deepEqual(paths.filter(p=>!frontendPath(p)),request.backendPaths,'COMPOSITE_BACKEND_EXACT_SCOPE_REQUIRED');
  }else{
    assert.ok(paths.length && paths.every(frontendPath),'PREVIEW_SCOPE_DRIFT');
  }
  assert.deepEqual(request.productPaths,paths);
  const nativeSource=Object.hasOwn(request,'nativeSourceQa');
  const currentProvider=current.executionProvider||'GITHUB_ACTIONS';
  assert.ok(currentProvider==='GITHUB_ACTIONS'||currentProvider==='CLOUD_BUILD','I66_CURRENT_ARTIFACT_PROVIDER_UNSUPPORTED');
  const providerEvidence={sourceQa:null,currentArtifact:null};
  let native,tempRoot;
  try{
    if(nativeSource||currentProvider==='CLOUD_BUILD'){
      native=require('./gravicentra-i6-6-cloud-build-source-admission.cjs');
      tempRoot=fs.mkdtempSync(require('node:path').join(require('node:os').tmpdir(),'gi-i66-admission-readback-'));
    }
    if(nativeSource){
      providerEvidence.sourceQa=await native.verifySourceQaReference(request,{
        repo:process.cwd(),io:providerOptions.io,out:require('node:path').join(tempRoot,'source-qa')});
    }else{
      const runs = [[request.sourceQaRunId,'gravicentra-i66-privileged-role-parity-source-qa.yml'],
        [request.guardRunId,'gravicentra-release-lock-sync.yml']];
      for (const [runId,workflow] of runs) {
        assert.ok(Number.isSafeInteger(runId) && runId>0);
        const run=await api('runs/'+runId);
        assert.deepEqual([run.head_sha,run.head_branch,run.path,run.status,run.conclusion],
          [request.sourceQaHead,branch,'.github/workflows/'+workflow,'completed','success']);
        const jobs=await api('runs/'+runId+'/jobs?per_page=100');
        assert.ok(jobs.jobs.some(j=>j.conclusion==='success' && j.steps?.some(s=>s.conclusion==='success' && s.number>2)));
      }
      providerEvidence.sourceQa={executionProvider:'GITHUB_ACTIONS',headSha:request.sourceQaHead,runId:request.sourceQaRunId,guardRunId:request.guardRunId};
    }
    if(currentProvider==='CLOUD_BUILD'){
      providerEvidence.currentArtifact=await native.verifyCurrentArtifact(current,{
        io:providerOptions.io,out:require('node:path').join(tempRoot,'current-package')});
    }else{
      const artifact=await api('artifacts/'+current.artifactId);
      assert.equal(artifact.digest,current.artifactDigest);
      assert.equal(artifact.workflow_run.head_sha,current.sourceSha);
      providerEvidence.currentArtifact={executionProvider:'GITHUB_ACTIONS',artifactId:current.artifactId,artifactDigest:current.artifactDigest,sourceSha:current.sourceSha,buildId:current.buildId};
    }
  }finally{if(tempRoot)fs.rmSync(tempRoot,{recursive:true,force:true});}
  for(const origin of ['https://app.aysseguros.com','https://ays-orbit-360-lab.web.app']) {
    const marker=await readMarker(origin);
    assert.deepEqual([marker.sourceSha,marker.buildId],[current.sourceSha,current.buildId]);
  }
  if(providerOptions.onEvidence)providerOptions.onEvidence(providerEvidence);
  return true;
}
module.exports={OPS_DIRECT_SOURCE_BASE,OPS_DIRECT_ACCEPTED_SOURCE,OPS_DIRECT_RECEIPT_PATH,OPS_DIRECT_PRODUCT_PATHS,OPS_DIRECT_TEST_PATHS,OPS_DIRECT_DRIVER_PATHS,OPS_DIRECT_MECHANISM_QA_PATHS,OPS_DIRECT_QA_PATHS,OPS_DIRECT_INHERITED_FIELDS,OPS_DIRECT_HISTORY_PATHS,validateOpsDirectSuccessor,admitFocalHostingRequest,historicalPaymentUnit,validateFunctionalUnitSuccessor,COMPOSED_PUBLISHED_SOURCE,DIRECT_FORMS_ASSIGNED_ROLES_RECEIPT_PATH,DIRECT_FORMS_ASSIGNED_ROLES_RECEIPT_BLOB,DIRECT_FORMS_ASSIGNED_ROLES_PROFILE,DIRECT_FORMS_ASSIGNED_ROLES_CHANGED_QA,DIRECT_FORMS_ASSIGNED_ROLES_PREDECESSOR,
  DIRECT_FORMS_INSURER_EDITOR_PATH,DIRECT_FORMS_INSURER_EDITOR_TEST_PATH,DIRECT_FORMS_INSURER_EDITOR_RECEIPT_PATH,DIRECT_FORMS_INSURER_FINDINGS,validateAssignedRolesInsurerRevision,validateInsurerEditorSource,validateInsurerEditorReceipt,
  FINANCIAL_SUCCESSOR_RECEIPT_PATH,FINANCIAL_SUCCESSOR_PREDECESSOR,validateFinancialQaBinding,CANCELLATION_SUCCESSOR_RECEIPT_PATH,CANCELLATION_SUCCESSOR_PREDECESSOR,validateCancellationQaBinding,
  admitPreview,previewRequestTransition,validateStartupRecovery,STARTUP_PATHS,STARTUP_RECEIPT_PATH,STARTUP_TEST_PATH,
  validateCancellationRecovery,exactPathUnion,CANCELLATION_RECEIPT_PATH,CANCELLATION_TEST_PATH,CANCELLATION_QA_PROFILE,CANCELLATION_SOURCE_QA_PATH,CANCELLATION_PATHS,CANCELLATION_QA_PATHS,CANCELLATION_AUTHORITY,
  validateFinancialRecovery,FINANCIAL_PATHS,FINANCIAL_RECEIPT_PATH,FINANCIAL_AUTHORITY_PATH,FINANCIAL_QA_PROFILE,FINANCIAL_QA_PATHS,
  validateDirectFormsRecovery,validateDirectFormsQaRevision,DIRECT_FORMS_QA_REVISION_RECEIPT_PATH,DIRECT_FORMS_QA_REVISION_RECEIPT_BLOB,DIRECT_FORMS_QA_REVISION_SOURCE_BASE,DIRECT_FORMS_QA_CHANGED_PATHS,DIRECT_FORMS_QA_REVISION_PATHS,DIRECT_FORMS_PATHS,DIRECT_FORMS_RECEIPT_PATH,DIRECT_FORMS_RECEIPT_BLOB,DIRECT_FORMS_QA_PATHS};
