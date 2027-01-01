'use strict';
// Independent observer for the insurer editor. It runs in its own Cloud Build
// with its own identity, drives the two test accounts and retains the evidence.
//   --phase rehearsal : Preview run, evidence kept apart, nothing attested.
//   --phase release   : Preview attestation, then waits for the publisher's
//                       VERIFIED journal and attests the served LIVE version.
// It cannot publish, cannot write to GitHub and reads one test secret only.
const assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const fs=require('node:fs');
const qa=require('./gravicentra-i66-insurer-editor-role-qa.cjs');
const owner=require('./gravicentra-i66-frontend-promotion-owner.cjs');
const {releaseJournalPath,serial}=require('./gravicentra-i66-frontend-control.cjs');
const BUCKET='ays-orbit360-firestore-private-backup-646761409743',BRANCH='recovery/fase-a-clean-20260831';
const DIGEST='a04f3f676ababc78d2040c54c3c51f8e4f1aa5094a0d7760e8aa820b14b35880',PREVIEW_BUILD='12ab0ca9-fe32-47ea-b047-c87e5337ccee';
const PREFIX=`i66/source-checkpoints/focal-hosting-package/${DIGEST}/runtime/${PREVIEW_BUILD}/`;
const SCOPE='INSURER_EDITOR_STATE_PRESERVATION';
const sleep=ms=>new Promise(r=>setTimeout(r,ms));

function targetFrom(env){
  const t=JSON.parse(env.GI_ROLE_QA_TARGET||'null');assert.ok(t,'ROLE_QA_TARGET_REQUIRED');
  assert.equal(t.focalHosting.requestDigest,DIGEST);assert.match(t.sourceSha,/^[0-9a-f]{40}$/);assert.match(t.compositionTree,/^[0-9a-f]{40}$/);
  assert.equal(t.buildId,'gi-i66-'+t.sourceSha.slice(0,12)+'-'+t.compositionTree.slice(0,12));
  assert.match(t.artifactDigest,/^sha256:[0-9a-f]{64}$/);assert.match(t.hostingVersion,/^sites\/ays-orbit-360-lab\/versions\/[a-z0-9]+$/);
  assert.equal(qa.commandFor(t.previewUrl).phase,'preview');
  return t;
}
function accountsFrom(env){
  const a=JSON.parse(env.GI_ROLE_QA_ACCOUNTS||'null');delete env.GI_ROLE_QA_ACCOUNTS;
  assert.deepEqual(Object.keys(a||{}).sort(),['direccion','operativo'],'ROLE_QA_ACCOUNTS');
  for(const [role,x] of Object.entries(a)){assert.match(x.email,new RegExp('^i66qa-'+role+'-[a-z0-9]+@example\\.invalid$'));assert.ok(x.password.length>=24);}
  return a;
}
async function served(target,origin){
  const r=await fetch(origin+'/__recovery__/build.json',{headers:{'cache-control':'no-cache'},redirect:'error',signal:AbortSignal.timeout(20000)});
  assert.ok(r.ok,'ROLE_QA_BUILD_MARKER');const m=await r.json();
  assert.equal(m.sourceSha,target.sourceSha,'ROLE_QA_SERVED_SOURCE');
  if(m.buildId!==undefined)assert.equal(m.buildId,target.buildId,'ROLE_QA_SERVED_BUILD');
}
function attestation(target,phase,physicalKey,evidence){
  return {schema:'GI_I66_SIGNED_FOCAL_ROLE_EVIDENCE_V1',phase,requestDigest:DIGEST,sourceSha:target.sourceSha,buildId:target.buildId,
    artifactDigest:target.artifactDigest,hostingVersion:target.hostingVersion,physicalPhaseKey:physicalKey,evidence,result:'PASS'};
}
async function retain(name,bytes){
  const m=await fetch('http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token',{headers:{'Metadata-Flavor':'Google'}}).then(r=>r.json());
  const r=await fetch(`https://storage.googleapis.com/upload/storage/v1/b/${BUCKET}/o?uploadType=media&ifGenerationMatch=0&name=${encodeURIComponent(name)}`,
    {method:'POST',headers:{Authorization:'Bearer '+m.access_token,'Content-Type':'application/json'},body:bytes,redirect:'error'});
  assert.ok(r.ok,'ROLE_QA_RETAIN_HTTP_'+r.status);const o=await r.json();assert.equal(Number(o.size),bytes.length);
  return {uri:`gs://${BUCKET}/${name}`,generation:String(o.generation),bytes:bytes.length,sha256:qa.sha(bytes)};
}
async function observe(target,phase,physicalKey,accounts){
  const {chromium}=require('playwright'),origin=phase==='live'?qa.LIVE:target.previewUrl;
  await served(target,origin);
  const browser=await chromium.launch(),roles=[];
  try{for(const role of Object.keys(qa.ROLES)){
    const context=await browser.newContext({viewport:{width:1280,height:880}});
    try{roles.push(await qa.runRole(context,{origin,role,...accounts[role],suffix:Date.now().toString(36),buildId:target.buildId,log:x=>console.log(phase,role,x)}));}
    finally{await context.close();}
  }}finally{await browser.close();}
  return qa.reportOf(target,phase,physicalKey,roles);
}
function journal(){
  const git=a=>execFileSync('git',a,{encoding:'utf8',stdio:['ignore','pipe','ignore'],maxBuffer:32*1024*1024});
  git(['fetch','--quiet','--depth=1','origin',BRANCH]);
  try{return JSON.parse(git(['show','FETCH_HEAD:'+releaseJournalPath(4,{schema:'GI_I66_FOCAL_HOSTING_REQUEST_V1',generation:4})]));}catch{return null;}
}
async function main(phase,env=process.env){
  assert.ok(['rehearsal','release'].includes(phase),'ROLE_QA_PHASE');
  const target=targetFrom(env),accounts=accountsFrom(env),build=env.BUILD_ID;assert.match(build,/^[0-9a-f-]{36}$/);
  const report=await observe(target,'preview',null,accounts),bytes=Buffer.from(serial(report));
  if(phase==='rehearsal'){
    const ref=await retain(`i66/role-qa/${DIGEST}/${build}/preview.json`,bytes);
    console.log(JSON.stringify({marker:'I66_EDITOR_ROLE_REHEARSAL_'+report.result,evidence:ref,checks:report.roles.map(r=>({role:r.role,...r.afterReload,actorSha256:undefined,cleanupReadback:r.cleanupReadback,deniedRoleWrite:r.deniedRoleWrite,deniedCountryWrite:r.deniedCountryWrite}))}));
    owner.focalRoleProof(report,'preview',target,null,SCOPE);return;
  }
  owner.focalRoleProof(report,'preview',target,null,SCOPE);
  const attest=async(name,data,key)=>{const ref=await retain(PREFIX+name+'/'+qa.sha(data)+'.json',data);await retain(PREFIX+name+'/attestation.json',Buffer.from(serial(attestation(target,name,key,ref))));};
  await attest('preview',bytes,null);console.log('I66_EDITOR_ROLE_PREVIEW_ATTESTED');
  let j=null;
  for(let i=0;i<300&&j?.phase!=='VERIFIED';i++){await sleep(12000);j=journal();assert.ok(!/ROLLED_BACK|INCIDENT/.test(j?.phase||''),'ROLE_QA_PUBLISHER_STOPPED');}
  assert.equal(j?.phase,'VERIFIED','ROLE_QA_LIVE_NOT_REACHED');assert.match(j.key,/^[0-9a-f]{64}$/);
  const live=await observe(target,'live',j.key,accounts);owner.focalRoleProof(live,'live',target,j.key,SCOPE);
  await attest('live',Buffer.from(serial(live)),j.key);console.log('I66_EDITOR_ROLE_LIVE_ATTESTED');
}
module.exports={targetFrom,accountsFrom,attestation,PREFIX,main};
if(require.main===module)main(process.argv[2]).catch(e=>{console.error('ROLE_QA_HOLD '+String(e.message||e).replace(/[^\w .:,-]+/g,'_').slice(0,300));process.exitCode=1;});
