'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const m=require('./gravicentra-i66-native-focal-authority.cjs');
const id='a67a4ccb-5512-4df8-851f-7d5bfaea639c',tr='cecfc017-3cfd-4f0c-9e92-0526d23a4bb4',p='6bc7eaf7-d93c-4d89-a57e-40c651d1c196',v='12ab0ca9-fe32-47ea-b047-c87e5337ccee',hex=(x,n=40)=>x.repeat(n),sa='gi-cd01-test@ays-orbit-360-lab.iam.gserviceaccount.com',repo='paulaosoriof86/orbit360-core',branch='recovery/fase-a-clean-20260831',project='ays-orbit-360-lab';
function fixture(){const now=Date.now(),request={generation:9,scope:'HOSTING_ONLY'},artifact={uri:'gs://ays-orbit360-firestore-private-backup-646761409743/i66/packages/focal-hosting/fixture/archive',generation:'123456',sha256:hex('a',64),bytes:1000},steps=[{name:'trusted-image',args:['fixed-verifier']}];const a={schema:m.SCHEMA,repository:repo,branch,project,scope:'HOSTING_ONLY',triggerId:tr,region:'global',serviceAccount:sa,githubWriterLogin:'authorized-writer',githubWriterId:'42',mechanismHead:hex('1'),mechanismTree:hex('2'),authorityHead:hex('3'),authorityTree:hex('4'),transportBlob:hex('5'),requestDigest:hex('6',64),packageBuildId:p,previewBuildId:v,packageArtifact:artifact,previewHostingVersion:'sites/ays-orbit-360-lab/versions/preview',scopeId:'FIXTURE',revoked:false,notBefore:new Date(now-1000).toISOString(),expiresAt:new Date(now+3600000).toISOString(),inlineStepsSha256:m.sha(JSON.stringify(m.stable(steps)))};const plan={packageBuildId:p,packageArtifact:artifact,packagePlan:{request,requestVersion:9,requestDigest:a.requestDigest}};const build={id,projectId:project,buildTriggerId:tr,serviceAccount:`projects/${project}/serviceAccounts/${sa}`,status:'WORKING',steps,substitutions:{COMMIT_SHA:a.mechanismHead,REPO_FULL_NAME:repo,BRANCH_NAME:branch}};const x={build,principal:sa,account:{login:a.githubWriterLogin,id:42},repoPermissions:{push:true},plan,mechanismHead:a.mechanismHead,mechanismTree:a.mechanismTree,authorityCommit:{sha:a.authorityHead,commit:{tree:{sha:a.authorityTree}}},authorityTransportBlob:a.transportBlob,authorityRequest:request,requestDigest:a.requestDigest,now};return{a,x};}
test('native admission uses generation 9 and no personal signing key',()=>{const {a,x}=fixture();assert.equal(m.validateAdmission(a,x).method,m.METHOD)});
for(const [name,mut] of [
 ['compute probe SA cannot be used to publish',({a,x})=>{a.serviceAccount=x.principal='646761409743-compute@developer.gserviceaccount.com'}],
 ['wrong provider account',({x})=>x.principal='other@ays-orbit-360-lab.iam.gserviceaccount.com'],
 ['different trigger',({x})=>x.build.buildTriggerId=id],
 ['changed inline build',({x})=>x.build.steps[0].args=['candidate-code']],
 ['different commit',({x})=>x.build.substitutions.COMMIT_SHA=hex('7')],
 ['different repository',({x})=>x.build.substitutions.REPO_FULL_NAME='other/repo'],
 ['different branch',({x})=>x.build.substitutions.BRANCH_NAME='main'],
 ['wrong writer',({x})=>x.account.id=43],
 ['no push permission',({x})=>x.repoPermissions.push=false],
 ['different authority tree',({x})=>x.authorityCommit.commit.tree.sha=hex('9')],
 ['different transport blob',({x})=>x.authorityTransportBlob=hex('7')],
 ['different request',({x})=>x.authorityRequest={generation:10}],
 ['wrong digest',({x})=>x.requestDigest=hex('f',64)],
 ['different artifact',({x})=>x.plan.packageArtifact={...x.plan.packageArtifact,sha256:hex('b',64)}],
 ['revoked admission',({a})=>a.revoked=true],
 ['expired admission',({a})=>a.expiresAt=new Date(0).toISOString()],
 ['non-working build',({x})=>x.build.status='SUCCESS']
])test(name,()=>{const f=fixture();mut(f);assert.throws(()=>m.validateAdmission(f.a,f.x))});
function transition(){const{a,x}=fixture(),admission=m.validateAdmission(a,x),packet={expectedHead:hex('1'),expectedTree:hex('2'),headline:'exact transition',requestDigest:a.requestDigest,packageBuildId:p},oid=hex('9'),commit={sha:oid,parents:[{sha:packet.expectedHead}],commit:{tree:{sha:packet.expectedTree},message:packet.headline,verification:{verified:false}}},receipt={schema:'GI_CD01_NATIVE_CAS_RECEIPT_V1',method:m.METHOD,requestDigest:a.requestDigest,commitOid:oid,expectedHead:packet.expectedHead,expectedTree:packet.expectedTree,packetSha256:m.sha(JSON.stringify(m.stable(packet))),executor:sa,writerId:'42',buildId:id,mechanismHead:a.mechanismHead};return{admission,packet,commit,retainedOid:oid,receipt,build:x.build}}
test('retained native commit verifies exact tree, parent and provider, no signature',()=>{const f=transition();assert.equal(m.verifyRetainedTransition(f),f.retainedOid)});
for(const [n,mut] of [['wrong retained commit',f=>f.retainedOid=hex('8')],['different parent',f=>f.commit.parents=[{sha:hex('8')}]],['different tree',f=>f.commit.commit.tree.sha=hex('8')],['different headline',f=>f.commit.commit.message='wrong'],['wrong retained packet digest',f=>f.receipt.packetSha256=hex('8',64)],['different executor',f=>f.receipt.executor='other'],['wrong build',f=>f.build.id=tr],['different verifier',f=>f.build.steps[0].args=['mutable candidate']]])test(n,()=>{const f=transition();mut(f);assert.throws(()=>m.verifyRetainedTransition(f))});

test('terminal Cloud Build timing does not change the pinned execution config',()=>{const f=transition();f.build.status='SUCCESS';Object.assign(f.build.steps[0],{status:'SUCCESS',exitCode:0,timing:{startTime:'fixture'},pullTiming:{startTime:'fixture'}});assert.equal(m.verifyRetainedTransition(f),f.retainedOid)});
