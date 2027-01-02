'use strict';
// Read-only rehearsal of what the CD01 launcher checks before it publishes: the
// exact plans kept by the provider, the Preview, the package and LIVE. It writes
// only to a new local directory and publishes nothing.
//   node <this file> <hechos-publicar.json> <new directory>   (cwd: canonical checkout)
const fs=require('node:fs'),path=require('node:path'),eq=require('node:assert/strict').deepEqual,{execFileSync}=require('node:child_process');
const repo=process.cwd(),tool=n=>require(path.join(repo,'tools',n)),P='ays-orbit-360-lab',win=process.platform==='win32';
const gcloud=a=>execFileSync(win?'gcloud.cmd':'gcloud',[...a,'--project='+P],{encoding:'utf8',maxBuffer:64*1024*1024,shell:win}).trim();
const build=id=>JSON.parse(gcloud(['builds','describe',id,'--region=us-central1','--format=json']));
const git=(...a)=>execFileSync('git',a,{encoding:'utf8',maxBuffer:64*1024*1024}).trim(),step=x=>console.log('OK '+x);
async function main([factsFile,out]){
  const f=JSON.parse(fs.readFileSync(factsFile,'utf8')),pkg=tool('gravicentra-i6-6-cloud-build-package.cjs'),preview=tool('gravicentra-i6-6-cloud-build-preview.cjs'),owner=tool('gravicentra-i66-frontend-promotion-owner.cjs');
  eq(git('rev-parse','HEAD'),f.head);eq(git('rev-parse','HEAD^{tree}'),f.tree);eq(git('rev-parse','HEAD:'+pkg.C.transport),f.transportBlob);fs.mkdirSync(out);
  const pb=build(f.packageBuild),vb=build(f.previewBuild),join=b=>JSON.parse(b.steps[0].args.slice(2).join('')),plan=join(vb),pp=join(pb);eq(build(f.qaBuild).status,'SUCCESS');
  preview.validatePlan(plan);pkg.validateBuild(pp,pb);preview.validateBuild(plan,vb);eq(plan.packagePlan,pp);step('PLANES');
  eq([plan.packageBuildId,pp.sourceSha,pp.requestDigest,plan.packageArtifact.generation,plan.packageArtifact.bytes],[f.packageBuild,f.source,f.requestDigest,f.generation,f.size]);
  eq(pp.request,JSON.parse(git('show','HEAD:'+pkg.C.transport)).focalHostingRequest);eq(pkg.digest(pp.request),f.requestDigest);step('SOLICITUD');
  const readback=await preview.verify(plan,f.previewBuild,path.join(out,'preview'));eq(readback.proof.hostingVersion,'sites/'+P+'/versions/'+f.previewVersion);step('PREVIEW');
  const io=await preview.cloudIo({Authorization:'Bearer '+gcloud(['auth','print-access-token'])},preview.operatorArtifactBytes);
  const pack=await preview.readPackage(plan,io,path.join(out,'package'),repo);eq(pack.proof.archiveSha256,plan.packageArtifact.sha256);step('PAQUETE');
  const live=await io.api('https://firebasehosting.googleapis.com/v1beta1/sites/'+P+'/channels/live/releases?pageSize=1');eq(live.releases[0].version.name,pp.baseline.hostingVersion);step('LIVE_ANTERIOR');
  const target=owner.focalTarget(plan,readback.proof,f.previewBuild,git('rev-parse',pp.sourceSha+':artifacts/orbit360-recovery/release-control/I6_CANONICAL_ACCUMULATIVE_COMPOSITION_LOCK_20260924.json'));
  eq([target.artifactDigest,target.hostingVersion],['sha256:'+f.artifactSha256,'sites/'+P+'/versions/'+f.previewVersion]);step('DESTINO '+JSON.stringify({buildId:target.buildId,files:target.files,hostingVersion:target.hostingVersion}));
}
main(process.argv.slice(2)).catch(e=>{console.error('HOLD '+String(e.stack||e).slice(0,1500));process.exitCode=1;});
