'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const pkg = require('./gravicentra-i6-6-cloud-build-package.cjs');
const focal = require('./gravicentra-i6-6-focal-hosting-composition.cjs');
const {admitFocalHostingRequest} = require('./gravicentra-i6-6-frontend-preview-authority.cjs');

function fixture() {
  const row = {artifactId:123,artifactDigest:'sha256:'+'9'.repeat(64),sourceSha:'a'.repeat(40),buildId:'previous'};
  const request = {schema:'GI_I66_FOCAL_HOSTING_REQUEST_V1',scope:'HOSTING_ONLY',generation:4,changes:['BASE','EXT'],
    protectedPreviewRequestVersion:35,previousReceiptBlob:'c'.repeat(40),previousReceiptPath:'release.json'};
  const file = 'orbit360-platform/modules/comparativo.js';
  const history = {hostingVersion:'sites/ays-orbit-360-lab/versions/existing',generation:3,receiptPath:'release.json',receiptGitBlobSha:request.previousReceiptBlob};
  return {request,control:{gateState:{gates:{I6:{activeSubgate:'I6.6'}}},currentExecutionDecisionPointer:'current',current:{...row,...history}},
    transport:{frontendReleaseSequence:3,currentPhysicalHostingRelease:{...row,liveHostingVersion:history.hostingVersion},
      frontendPreviewRequest:{version:35},forbidBackendFunctionDeploy:true,forbidFirestoreRulesDataAuthWrites:true},
    receipt:{target:{...row,hostingVersion:history.hostingVersion},generation:3},
    manifestChanges:[{id:'BASE',approvedByDirection:true,paths:[{path:file,gitBlobSha:'2'.repeat(40)}]},
      {id:'EXT',approvedByDirection:true,paths:[{path:file,gitBlobSha:'3'.repeat(40),replaces:{priorGitBlobSha:'2'.repeat(40)}}]}],
    pins:[{path:file,before:'1'.repeat(40),after:'3'.repeat(40)}]};
}

test('admit only the signed manifest unit over the current physical release',()=>{
  const data=fixture(); assert.equal(admitFocalHostingRequest(data),true);
});

for(const [name,change] of Object.entries({
  'different physical version':data=>{data.transport.currentPhysicalHostingRelease.liveHostingVersion+='other';},
  'different live digest':data=>{data.receipt.target.artifactDigest='sha256:'+'8'.repeat(64);},
  'consumed frontend generation':data=>{data.request.generation=3;},
  'different protected request':data=>{data.transport.frontendPreviewRequest.version++;},
  'unapproved manifest successor':data=>{data.manifestChanges[1].approvedByDirection=false;},
  'missing successor preimage':data=>{data.manifestChanges[1].paths[0].replaces.priorGitBlobSha='4'.repeat(40);},
  'unlisted product file':data=>{data.pins.push({path:'orbit360-platform/core/notify.js',before:'5'.repeat(40),after:'6'.repeat(40)});},
  'backend dependency':data=>{data.manifestChanges[0].paths.push({path:'functions/backend.js',gitBlobSha:'7'.repeat(40)});},
  'mixed release scope':data=>{data.request.scope='COMPOSITE';},
  'receipt rollback drift':data=>{data.request.previousReceiptBlob='e'.repeat(40);},
})) test('reject '+name,()=>{const data=fixture();change(data);assert.throws(()=>admitFocalHostingRequest(data));});

test('changing generated identities requires their exact predecessor',()=>{
  const previous={buildId:'old-build',sourceSha:'old-source'}, target={buildId:'new-build',sourceSha:'new-source'};
  assert.equal(focal.rebind('product-runtime-config.js',Buffer.from('old-build|old-source'),previous,target).toString(),'new-build|new-source');
  assert.throws(()=>focal.rebind('product-runtime-config.js',Buffer.from('old-build|other-source'),previous,target));
  assert.throws(()=>focal.rebind('modules/cotizador.js',Buffer.from('old-build'),previous,target));
});

test('package config and claims separate the protected composite request from focal Hosting',()=>{
  const request={generation:4,sourceSha:'e'.repeat(40)},p={schema:focal.schema,request,requestDigest:pkg.digest(request),
    mechanismSha:'d'.repeat(40),sourceSha:request.sourceSha,sourceTreeSha:'b'.repeat(40),compositionTree:'a'.repeat(40),requestVersion:4};
  const cfg=pkg.configFor(p),id='de000000-0000-4000-8000-000000000000';
  assert.deepEqual(cfg.artifacts.objects.paths,focal.members);
  assert.ok(cfg.artifacts.objects.location.includes('/focal-hosting/'+p.requestDigest+'/'));
  assert.notEqual(pkg.lockName(p),pkg.lockName({sourceSha:p.sourceSha,requestVersion:35}));
  assert.notEqual(pkg.artifactPrefix(p,id),pkg.artifactPrefix({sourceSha:p.sourceSha,requestVersion:35},id));
  assert.throws(()=>pkg.configFor({...p,requestDigest:'f'.repeat(64)}));
});

test('a projected source delta preserves unrelated changes on the served owner',t=>{
  const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
  const {execFileSync}=require('node:child_process');
  const repo=fs.mkdtempSync(path.join(os.tmpdir(),'gi-focal-projection-'));
  t.after(()=>fs.rmSync(repo,{recursive:true,force:true}));
  execFileSync('git',['init','-q',repo]);
  const base=Buffer.from('heading\na\nb\nc\nd\nold\n');
  const served=Buffer.from('physical heading\na\nb\nc\nd\nold\n');
  const source=Buffer.from('heading\na\nb\nc\nd\nnew\n');
  const result=Buffer.from('physical heading\na\nb\nc\nd\nnew\n');
  execFileSync('git',['-C',repo,'hash-object','-w','--stdin'],{input:base});
  const file='orbit360-platform/modules/example.js';
  const row={path:file,sourceBefore:pkg.blob(base),sourceAfter:pkg.blob(source),servedBefore:pkg.blob(served),servedAfter:pkg.blob(result)};
  assert.deepEqual(focal.projectedOwner(repo,file,source,served,row),result);
  assert.throws(()=>focal.projectedOwner(repo,file,source,served,{...row,servedAfter:row.sourceAfter}),/FOCAL_PROJECTED_OWNER_HASH/);
  assert.throws(()=>focal.projectedOwner(repo,file,source,base,row),/FOCAL_PROJECTION_SERVED/);
  assert.throws(()=>focal.projectedOwner(repo,file,base,served,row),/FOCAL_PROJECTION_SOURCE/);
  const conflict=Buffer.from('heading\na\nb\nc\nd\nother change\n');
  assert.throws(()=>focal.projectedOwner(repo,file,source,conflict,{...row,servedBefore:pkg.blob(conflict)}));
});

test('only the signed projection for the admitted manifest owner can supply physical bytes',()=>{
  const data=fixture(), pin=data.pins[0], sourceAfter=pin.after;
  pin.after='a'.repeat(40);
  const row={path:pin.path,sourceBefore:'d'.repeat(40),sourceAfter,servedBefore:pin.before,servedAfter:pin.after};
  data.request.servedOwnerProjections=[row];
  pin.projection={...row};
  assert.ok(admitFocalHostingRequest(data));
  for(const modify of [
    d=>{d.pins[0].after='b'.repeat(40);},d=>{d.pins[0].projection.sourceAfter='c'.repeat(40);},
    d=>{d.request.servedOwnerProjections=[];},d=>{d.request.servedOwnerProjections.push({...row});},
    d=>{d.request.servedOwnerProjections[0].path='functions/other.js';}
  ]){
    const invalid=structuredClone(data);modify(invalid);
    assert.throws(()=>admitFocalHostingRequest(invalid));
  }
});

test('the insurer editor uses its original signed product and QA preimages',()=>{
  const fs=require('node:fs'),path=require('node:path');
  const auth=require('./gravicentra-i6-6-frontend-preview-authority.cjs');
  const read=file=>JSON.parse(fs.readFileSync(path.join(__dirname,'..',file)));
  const seal=read(auth.DIRECT_FORMS_INSURER_EDITOR_RECEIPT_PATH);
  const rev=auth.DIRECT_FORMS_ASSIGNED_ROLES_RECEIPT_PATH;
  const approval=read(rev),source='f'.repeat(40);
  const changes=read(pkg.C.manifest).changes;
  const change=changes.find(row=>row.id===seal.id);
  const readBlob=(at,file)=>{
    if(file===rev) return auth.DIRECT_FORMS_ASSIGNED_ROLES_RECEIPT_BLOB;
    if(file===change.receipt) return approval.insurerEditorRecovery.receiptBlob;
    const pin=[...seal.productPaths,...seal.testPaths].find(p=>p.path===file);
    assert.ok(pin);
    if([source,'HEAD'].includes(at)) return pin.gitBlobSha;
    assert.ok([seal.preimages.physicalE3SourceSha,seal.preimages.priorSource28Sha].includes(at));
    return pin.beforeGitBlobSha;
  };
  const resolve=(entry=change,rd=readBlob)=>focal.sourceReceiptPins(entry,seal,source,rd,()=>approval);
  const result=resolve(),p=seal.productPaths[0];
  assert.deepEqual(result,[{path:p.path,beforeBlob:p.beforeGitBlobSha,gitBlobSha:p.gitBlobSha}]);
  for(const field of ['paths','tests']){
    const stale=structuredClone(change);stale[field][0].replaces.priorGitBlobSha='0'.repeat(40);
    assert.throws(()=>resolve(stale),/FOCAL_INSURER_APPROVED/);
  }
  for(const target of [change.receipt,rev,p.path,seal.testPaths[0].path]){
    assert.throws(()=>resolve(change,(at,file)=>file===target?'0'.repeat(40):readBlob(at,file)));
  }
  assert.throws(()=>resolve({...change,id:'unrelated'}));
  assert.throws(()=>resolve({...change,receipt:'unrelated.json'}));
});

test('retain the blocked comparison and admit the independent editor over the same physical release', () => {
  const {request: original, pins} = fixture();
  const prior = {...original, baselineArchive:{generation:'7',sha256:'a'.repeat(64)}};
  const requestDigest = pkg.digest(prior);
  const receipt = {schema:'GI_I66_FOCAL_ATTEMPT_DISPOSITION_V1', phase:'BLOCKED_BEFORE_LIVE',
    request:prior, requestDigest, liveAdvanced:false, productPaths:pins.map(pin => pin.path)};
  const blob = pkg.blob(Buffer.from(JSON.stringify(receipt)));
  const journals = new Map([[requestDigest, {blob, value:receipt}]]);
  const next = {...prior, changes:['INSURER_EDITOR'], supersedes:{journalBlob:blob, requestDigest}};
  const editor = ['orbit360-platform/modules/aseguradoras.js'];
  focal.checkDisposition(prior, new Map(), receipt.productPaths);
  assert.throws(() => focal.checkDisposition(prior, journals, receipt.productPaths), /FOCAL_ATTEMPT_HELD/);
  focal.checkDisposition(next, journals, editor);
  assert.notEqual(pkg.digest(next), requestDigest);
  assert.equal(pkg.digest(journals.get(requestDigest).value.request), requestDigest);
  assert.throws(() => focal.checkDisposition(next, journals, receipt.productPaths), /FOCAL_SUCCESSOR_OWNER_OVERLAP/);
  const changes = [
    req => { delete req.supersedes; },
    req => { req.supersedes.journalBlob = 'd'.repeat(40); },
    req => { req.previousReceiptBlob = 'e'.repeat(40); },
    req => { req.protectedPreviewRequestVersion++; },
    req => { req.generation++; },
    req => { req.baselineArchive.generation = '8'; },
    req => { req.changes = prior.changes; },
  ];
  for (const change of changes) {
    const other = structuredClone(next);
    change(other);
    assert.throws(() => focal.checkDisposition(other, journals, editor));
  }
  const incomplete = new Map(journals).set('b'.repeat(64), {blob,value:receipt});
  assert.throws(() => focal.checkDisposition(next, incomplete, editor), /FOCAL_DISPOSITION_LINEAGE_INCOMPLETE/);
});

test('an old composite generation is reusable only after its rollback matches the served predecessor', () => {
  const {priorCompositeRollback} = require('./gravicentra-i66-frontend-promotion-owner.cjs');
  const previous = {...fixture().receipt.target};
  const journal = {phase:'ROLLED_BACK',generation:4,rollback:{...previous}};
  priorCompositeRollback(null,previous,4);
  priorCompositeRollback(journal,previous,4);
  for (const phase of ['PROMOTING','VERIFIED','INCIDENT','PREPARED']) {
    assert.throws(() => priorCompositeRollback({...journal,phase},previous,4), /FOCAL_PENDING_COMPOSITE_PHASE/);
  }
  for (const field of ['sourceSha','buildId','artifactDigest','hostingVersion']) {
    assert.throws(() => priorCompositeRollback(journal,{...previous,[field]:'different'},4), /FOCAL_COMPOSITE_ROLLBACK_DRIFT/);
  }
});

test('a release adds files and rebuilds the served entry page from its source',t=>{
  const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),{execFileSync}=require('node:child_process');
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'gi-focal-new-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const repo=path.join(dir,'repo'),git=(...a)=>execFileSync('git',['-C',repo,'-c','user.name=t','-c','user.email=t@t','-c','commit.gpgsign=false',...a]).toString().trim();
  const put=(root,file,text)=>{const f=path.join(root,file);fs.mkdirSync(path.dirname(f),{recursive:true});fs.writeFileSync(f,text);};
  const head='<link rel="icon" href="a.png"><link rel="apple-touch-icon" href="b.png">\n<link rel="stylesheet" href="s.css?v1">\n<script src="core/public-tenant-branding.js?v=1"></script>\n';
  const sw="var CACHE = 'x';\nvar BUILD = 'x';\nvar CRITICAL_RELEASE = 'x';\n",P='orbit360-platform/';
  execFileSync('git',['init','-q',repo]);put(repo,P+'index.html',head);put(repo,P+'sw.js',sw);git('add','-A');git('commit','-qm','a');const before=git('rev-parse','HEAD');
  put(repo,P+'index.html',head+'<script src="core/new.js"></script>\n');put(repo,P+'sw.js',sw+'// new\n');put(repo,P+'core/new.js','1\n');git('add','-A');git('commit','-qm','b');const source=git('rev-parse','HEAD');
  const old={sourceSha:before,buildId:'gi-i66-old',files:5},icon='/assets/tenant/x/i-192.png?brand='+'a'.repeat(12),site=path.join(dir,'site');
  const branded=Buffer.from(head.replace('a.png',icon).replace('b.png',icon));
  const served={'__recovery__/build.json':JSON.stringify({sourceSha:before,buildId:old.buildId}),'core/pwa.js':old.buildId,
    'index.html':focal.generatedOwner('index.html',Buffer.from(head),old.buildId,branded),'product-runtime-config.js':old.buildId+before,'sw.js':focal.generatedOwner('sw.js',Buffer.from(sw),old.buildId)};
  for(const [f,v] of Object.entries(served))put(site,f,v);
  for(const f of ['firebase.json','.firebaserc'])put(path.join(dir,'bundle'),f,'{"hosting":{"public":"site"}}');
  const pin=f=>{const b=fs.readFileSync(path.join(repo,P+f));let prior=focal.ABSENT;try{prior=git('rev-parse','--verify','-q',before+':'+P+f);}catch{}return {path:P+f,before:prior,after:pkg.blob(b),sha256:pkg.sha(b)};};
  const plan={sourceSha:source,compositionTree:'c'.repeat(40),baseline:old,manifestDigest:'sha256:'+'1'.repeat(64),pins:['core/new.js','index.html','sw.js'].map(pin)};
  const baseline=()=>({dir,site,manifestSha256:'1'.repeat(64),marker:{buildId:old.buildId},manifest:Object.keys(served).sort().map(relative=>({relative,hash:pkg.sha(fs.readFileSync(path.join(site,relative)))}))});
  let n=0;const run=(p=plan)=>{const w=path.join(dir,'w'+n++);fs.mkdirSync(w);return [focal.compose(repo,p,baseline(),w),f=>fs.readFileSync(path.join(w,'bundle/site',f),'utf8')];};
  const [out,read]=run();assert.equal(out.files,6);assert.deepEqual(out.changed,[...focal.generated,'core/new.js'].sort());
  const page=read('index.html');assert.ok(page.includes('core/new.js?orbitBuild='+out.buildId)&&page.includes('s.css?v1&orbitBuild='+out.buildId)&&page.includes(icon)&&!page.includes(old.buildId));
  assert.ok(read('sw.js').includes("'orbit360-"+out.buildId+"'"));assert.equal(read('core/new.js'),'1\n');
  assert.throws(()=>run({...plan,pins:plan.pins.map(p=>p.path.endsWith('new.js')?{...p,before:p.after}:p)}));
  // A source file the package never carried is added only when the release names it.
  const late={path:P+'core/new.js',after:plan.pins[0].after,sha256:plan.pins[0].sha256},inTree={...plan,pins:plan.pins.map(p=>p.path.endsWith('new.js')?{...p,before:'d'.repeat(40)}:p)};
  assert.throws(()=>run(inTree),/FOCAL_OUTPUT_FILES|FOCAL_OUTPUT_DIFF/);
  const [named,readNamed]=run({...inTree,unpackaged:[late]});assert.equal(named.files,6);assert.equal(readNamed('core/new.js'),'1\n');assert.deepEqual(named.changed,out.changed);
  const [same]=run({...plan,pins:plan.pins.slice(1),unpackaged:[late]});assert.equal(same.files,6);assert.deepEqual(same.changed,out.changed);
  assert.throws(()=>run({...plan,unpackaged:[{...late,path:P+'sw.js'}]}));
  put(site,'index.html',served['index.html']+'<!-- other -->');assert.throws(()=>run(),/FOCAL_SERVED_PREIMAGE_index/);put(site,'index.html',served['index.html']);
  put(site,'core/new.js','already');const b=baseline();b.manifest.push({relative:'core/new.js',hash:pkg.sha(Buffer.from('already'))});
  const w=path.join(dir,'dup');fs.mkdirSync(w);assert.throws(()=>focal.compose(repo,{...plan,baseline:{...old,files:6}},b,w),/DECLARED_NEW/);
});

test('a long plan travels in several arguments and a short one stays as it was',()=>{
  const long={text:'$á"'.repeat(6000)},parts=pkg.planArgs(long);
  assert.ok(parts.length>1&&parts.every(x=>x.length<10000));assert.deepEqual(JSON.parse(parts.join('')),long);
  assert.deepEqual(pkg.planArgs({a:1}),['{"a":1}']);
});
