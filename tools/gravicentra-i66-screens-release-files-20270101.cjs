'use strict';
// Writes, from the provider facts of the Preview, the two observer builds and the
// single publication request of a screen release (5, pending screens; 6, the
// corrections). It contacts nothing. Facts of release 6 name its own authority
// head, composed tree and replaced version.
//   node <this> <facts.json> <output dir>
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const pkg=require('./gravicentra-i6-6-cloud-build-package.cjs');
const {targetFrom}=require('./gravicentra-i66-screen-batch-role-observer.cjs');
const MODEL=JSON.parse(fs.readFileSync(path.join(__dirname,'gravicentra-i66-role-qa-release.cloudbuild.json'),'utf8'));
const PINNED='414e8d32f95b194055cb81e7080b69f5ee0c148a',TREE='af90450612d72a14eb7927d7ce6930c5b0ebc771',LIVE='af417d7dfa2e9358';
const request=()=>JSON.parse(fs.readFileSync(path.join(__dirname,'..',pkg.C.transport),'utf8')).focalHostingRequest;
const fixed=f=>f.authorityHead?{pinned:f.authorityHead,tree:f.compositionTree,live:f.liveVersion,id:f.requestId}:{pinned:PINNED,tree:TREE,live:LIVE,id:'CD01-GI-20270101-PUBLISH-SCREENS-01'};
function targetOf(f){
  const r=request(),TREE=fixed(f).tree,t={previewBuildId:f.previewBuild,previewUrl:f.previewUrl,sourceSha:r.sourceSha,compositionTree:TREE,buildId:'gi-i66-'+r.sourceSha.slice(0,12)+'-'+TREE.slice(0,12),
    artifactDigest:'sha256:'+f.artifactSha256,hostingVersion:'sites/ays-orbit-360-lab/versions/'+f.previewVersion,focalHosting:{requestDigest:pkg.digest(r)}};
  targetFrom({GI_ROLE_QA_TARGET:JSON.stringify(t)});return t;
}
function observer(f,phase){
  assert.ok(['rehearsal','release'].includes(phase));const c=structuredClone(MODEL),s=c.steps[0];
  const PINNED=fixed(f).pinned;assert.match(PINNED,/^[0-9a-f]{40}$/);s.id='screens-role-'+phase;s.args[1]=s.args[1].replaceAll('56c522dd87272050d30a4275704b297d0333cb4a',PINNED).replace('gravicentra-i66-insurer-editor-role-observer.cjs release','gravicentra-i66-screen-batch-role-observer.cjs '+phase);
  assert.equal(s.args[1].split(PINNED).length,3);assert.ok(s.args[1].includes('screen-batch-role-observer.cjs '+phase));
  s.env=['BUILD_ID=$BUILD_ID','GI_ROLE_QA_TARGET='+JSON.stringify(targetOf(f))];
  if(phase==='rehearsal')c.timeout='1800s';return c;
}
function publication(f){
  const t=targetOf(f);
  return {schemaVersion:'gravicentra.cd01.native-request.v1',requestId:fixed(f).id,decisionId:'PORT-DEC-GI-20261129-CD01',operation:'PUBLISH_RETAINED_EDITOR',
    repository:'paulaosoriof86/orbit360-core',branch:'recovery/fase-a-clean-20260831',expectedParentSha:f.head,expectedParentTree:f.tree,project:'ays-orbit-360-lab',triggerId:'cecfc017-3cfd-4f0c-9e92-0526d23a4bb4',
    scope:{buildProduct:false,deploy:true,production:true,businessDataWrites:false,externalCommunications:false,iamChanges:false,releaseAuthorityMutation:true,consumeClaim:true},
    expectedProductSource:t.sourceSha,expectedExistingBuild:request().qa.buildId,retainedPackageBuild:f.packageBuild,retainedPreviewBuild:f.previewBuild,focalRequestDigest:t.focalHosting.requestDigest,
    expectedLiveHosting:fixed(f).live,expectedPreviewHosting:f.previewVersion,releaseAuthorityHead:fixed(f).pinned,authorizationBoundary:'SINGLE_SCREEN_BATCH_PUBLICATION_WITH_ROLLBACK',
    retry:{attempt:1,reason:'FIRST_PUBLICATION_AFTER_ROLE_QA_ADMISSION'}};
}
module.exports={targetOf,observer,publication};
if(require.main===module){
  const f=JSON.parse(fs.readFileSync(process.argv[2],'utf8')),out=process.argv[3];const put=(n,x)=>fs.writeFileSync(path.join(out,n),JSON.stringify(x,null,1)+'\n');
  put('observer-rehearsal.cloudbuild.json',observer(f,'rehearsal'));put('observer-release.cloudbuild.json',observer(f,'release'));
  if(f.head)put('publication-request.json',publication(f));
}
