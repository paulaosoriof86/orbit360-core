'use strict';
// Writes the exact files of one focal release from its facts. Local only: it
// sends nothing. Run it with the canonical checkout as working directory.
//   preview <package-plan.json> <packageBuildId> <generation> <sha256> <bytes> <out>
//   publish <package-plan.json> <facts.json> <authorizationMessageId> <out>
// facts: packageBuild, generation, sha256, bytes, previewBuild, previewUrl, previewVersion
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),{execFileSync}=require('node:child_process');
const root=process.cwd(),tool=name=>require(path.join(root,'tools',name));
const pkg=tool('gravicentra-i6-6-cloud-build-package.cjs'),preview=tool('gravicentra-i6-6-cloud-build-preview.cjs'),C=pkg.C;
const git=(...a)=>execFileSync('git',a,{maxBuffer:1<<28}).toString().trim(),json=f=>JSON.parse(fs.readFileSync(f,'utf8'));
const put=(out,name,v)=>fs.writeFileSync(path.join(out,name),JSON.stringify(v,null,1)+'\n',{flag:'wx'});
const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const artifact=(p,build,generation,sha256,bytes)=>({uri:'gs://'+C.bucket+'/'+pkg.artifactPrefix(p,build)+pkg.F.archive,generation:String(generation),sha256,bytes:Number(bytes)});

function previewFiles(p,build,generation,sha256,bytes){
  assert.match(build,uuid);
  const receipt={schema:'GI_I66_CLOUD_BUILD_IMMUTABLE_PACKAGE_RECEIPT_V1',provider:C.provider,scope:C.scope,status:'IMMUTABLE_PACKAGE_RETAINED_READBACK_PASS_NO_DEPLOY',
    sourceSha:p.sourceSha,sourceTreeSha:p.sourceTreeSha,mechanismSha:p.mechanismSha,requestVersion:p.requestVersion,planSha256:pkg.digest(p),
    cloudBuild:{name:'projects/'+C.projectNumber+'/locations/'+C.region+'/builds/'+build,id:build,status:'SUCCESS'},
    artifact:artifact(p,build,generation,sha256,bytes),compositionTree:p.compositionTree,requestDigest:p.requestDigest};
  const plan=preview.makeFocalPreviewPlan(root,p,receipt,null);
  return {'receipt.json':receipt,'plan.json':plan,'cloudbuild.json':preview.configFor(plan)};
}
function observer(mode,target,head){
  const script='set -euo pipefail\numask 077\nmkdir -p /tmp/pw && cd /tmp/pw && npm init -y >/dev/null && npm i --no-audit --no-fund --ignore-scripts playwright@1.63.0 >/dev/null\ngit init -q /tmp/repo && cd /tmp/repo\ngit remote add origin '+C.repositoryUrl
    +'\ngit fetch -q --depth=1 origin '+head+' && git checkout -q --detach FETCH_HEAD\ntest "$$(git rev-parse HEAD)" = '+head+'\nNODE_PATH=/tmp/pw/node_modules node tools/gravicentra-i66-screen-batch-role-observer.cjs '+mode+'\n';
  return {steps:[{id:'screens-role-'+mode,name:'mcr.microsoft.com/playwright:v1.63.0-noble',entrypoint:'bash',args:['-c',script],
      env:['BUILD_ID=$BUILD_ID','GI_ROLE_QA_TARGET='+JSON.stringify(target)],secretEnv:['GI_ROLE_QA_ACCOUNTS']}],
    availableSecrets:{secretManager:[{versionName:'projects/'+C.projectId+'/secrets/gi-editor-role-qa-accounts/versions/1',env:'GI_ROLE_QA_ACCOUNTS'}]},
    serviceAccount:'projects/'+C.projectId+'/serviceAccounts/gi-editor-role-qa@'+C.projectId+'.iam.gserviceaccount.com',
    options:{logging:'CLOUD_LOGGING_ONLY'},timeout:mode==='release'?'5400s':'1800s',tags:['gi-editor-role-qa']};
}
function publishFiles(p,f,authorization){
  assert.deepEqual(Object.keys(f).sort(),['bytes','generation','packageBuild','previewBuild','previewUrl','previewVersion','sha256']);
  for(const k of ['packageBuild','previewBuild'])assert.match(f[k],uuid);
  assert.match(f.previewVersion,/^[a-z0-9]{16}$/);assert.match(f.sha256,/^[0-9a-f]{64}$/);assert.match(authorization,/^cmsg_[A-Za-z0-9]{40,60}$/);
  const head=git('rev-parse','HEAD'),tree=git('rev-parse','HEAD^{tree}');assert.equal(p.mechanismSha,head,'RELEASE_HEAD');
  const target={previewBuildId:f.previewBuild,previewUrl:f.previewUrl,sourceSha:p.sourceSha,compositionTree:p.compositionTree,
    buildId:'gi-i66-'+p.sourceSha.slice(0,12)+'-'+p.compositionTree.slice(0,12),artifactDigest:'sha256:'+f.sha256,
    hostingVersion:'sites/'+C.projectId+'/versions/'+f.previewVersion,focalHosting:{requestDigest:p.requestDigest}};
  const live=p.baseline.hostingVersion.split('/').pop();
  const facts={authorization,authorityHead:head,authorityTree:tree,transportBlob:git('rev-parse','HEAD:'+C.transport),requestDigest:p.requestDigest,source:p.sourceSha,
    qaBuild:p.request.qa.buildId,ownerBlob:git('rev-parse','HEAD:tools/gravicentra-i66-frontend-promotion-owner.cjs'),head,tree,
    packageBuild:f.packageBuild,previewBuild:f.previewBuild,artifactSha256:f.sha256,generation:String(f.generation),size:Number(f.bytes),previewVersion:f.previewVersion,
    release:p.request.generation,liveVersion:live,baselineObject:p.request.baselineArchive.uri.replace('gs://'+C.bucket+'/','')};
  const request=json('.github/control/GRAVICENTRA_CD01_NATIVE_REQUEST.json');
  Object.assign(request,{requestId:'CD01-GI-'+new Date().toISOString().slice(0,10).replaceAll('-','')+'-PUBLISH-R'+p.requestVersion+'-01',expectedParentSha:head,expectedParentTree:tree,
    expectedProductSource:p.sourceSha,expectedExistingBuild:facts.qaBuild,retainedPackageBuild:f.packageBuild,retainedPreviewBuild:f.previewBuild,
    focalRequestDigest:p.requestDigest,expectedLiveHosting:live,expectedPreviewHosting:f.previewVersion,releaseAuthorityHead:head,
    retry:{attempt:1,reason:'FIRST_PUBLICATION_AFTER_ROLE_QA_ADMISSION'}});
  return {'observer-rehearsal.cloudbuild.json':observer('rehearsal',target,head),'observer-release.cloudbuild.json':observer('release',target,head),
    'hechos-publicar.json':facts,'publication-request.json':request};
}
function main([mode,planFile,...rest]){
  const p=json(planFile),out=rest.pop(),files=mode==='preview'?previewFiles(p,...rest):mode==='publish'?publishFiles(p,json(rest[0]),rest[1]):null;
  assert.ok(files,'USAGE');fs.mkdirSync(out);for(const [name,v] of Object.entries(files))put(out,name,v);console.log(Object.keys(files).join(' '));
}
module.exports={previewFiles,publishFiles,observer};
if(require.main===module)main(process.argv.slice(2));
