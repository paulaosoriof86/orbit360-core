'use strict';
// The issuer key and grant must be injected by a trusted operator/verifier,
// outside the candidate checkout. This helper grants no provider permissions.
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const fs=require('node:fs');
const path=require('node:path');
const SCHEMA='GI_I66_FOCAL_SIGNER_GRANT_V1';
const MAX_WINDOW_MS=8*60*60*1000;
const sha=x=>crypto.createHash('sha256').update(x).digest('hex');
const stable=x=>Array.isArray(x)?x.map(stable):x&&typeof x==='object'?Object.fromEntries(Object.keys(x).sort().map(k=>[k,stable(x[k])])):x;
const bytes=x=>Buffer.from(JSON.stringify(stable(x)),'utf8');
function binding(request,login){
  const t=request.target,f=t.focalHosting;
  assert.equal(request.scope,'FRONTEND_ONLY','FOCAL_SIGNER_SCOPE');
  assert.equal(f.schema,'GI_I66_FOCAL_HOSTING_REQUEST_V1');
  assert.ok(Number.isSafeInteger(request.generation)&&request.generation>0);
  assert.equal(f.generation,request.generation,'FOCAL_SIGNER_GENERATION');
  assert.match(f.requestDigest,/^[a-f0-9]{64}$/);assert.match(t.artifactDigest,/^sha256:[a-f0-9]{64}$/);
  for(const v of [request.approvalBlob,request.previousReceiptBlob,t.sourceSha,t.compositionTree])assert.match(v,/^[a-f0-9]{40}$/);
  assert.equal(t.compositionTree,f.compositionTree,'FOCAL_SIGNER_COMPOSITION');
  assert.match(t.hostingVersion,/^sites\/ays-orbit-360-lab\/versions\/[a-zA-Z0-9_-]+$/);
  assert.ok(typeof t.artifactId==='string'&&t.artifactId.startsWith('gs://')&&t.artifactId.includes('#'));
  assert.ok(typeof request.scopeId==='string'&&request.scopeId.length>0);
  assert.equal(login,'paulaosoriof86','FOCAL_SIGNER_ACTOR');
  return {repository:'paulaosoriof86/orbit360-core',branch:'recovery/fase-a-clean-20260831',scope:request.scope,scopeId:request.scopeId,generation:request.generation,requestDigest:f.requestDigest,compositionTree:t.compositionTree,sourceSha:t.sourceSha,artifactDigest:t.artifactDigest,artifactId:t.artifactId,hostingVersion:t.hostingVersion,previousReceiptBlob:request.previousReceiptBlob,approvalBlob:request.approvalBlob,signerLogin:login};
}
function verifyGrant({grant,issuerPublicKey,issuerSha256,request,login,registeredKeys,publicKey,now=Date.now()}){
  const key=crypto.createPublicKey(issuerPublicKey);
  assert.equal(key.asymmetricKeyType,'ed25519','FOCAL_GRANT_ISSUER_TYPE');
  assert.equal(sha(key.export({type:'spki',format:'der'})),issuerSha256,'FOCAL_GRANT_ISSUER_PIN');
  assert.ok(grant&&typeof grant.signature==='string','FOCAL_GRANT_SIGNATURE_REQUIRED');
  const {signature,...signed}=grant;
  assert.equal(signed.schema,SCHEMA);
  assert.ok(crypto.verify(null,bytes(signed),key,Buffer.from(signature,'base64')),'FOCAL_GRANT_SIGNATURE_INVALID');
  assert.deepEqual(signed.binding,binding(request,login),'FOCAL_GRANT_BINDING_DRIFT');
  const start=Date.parse(signed.notBefore),end=Date.parse(signed.expiresAt);
  assert.ok(Number.isFinite(now)&&Number.isFinite(start)&&Number.isFinite(end)&&start<=now&&now<end&&end-start<=MAX_WINDOW_MS,'FOCAL_GRANT_WINDOW_INVALID');
  assert.match(signed.grantId,/^[a-zA-Z0-9._:-]{8,128}$/);
  assert.equal(signed.signerPublicKeySha256,sha(publicKey),'FOCAL_GRANT_KEY_DRIFT');
  assert.ok(Array.isArray(registeredKeys)&&registeredKeys.some(k=>typeof k.key==='string'&&k.key.trim().split(/\s+/).slice(0,2).join(' ')===publicKey),'FOCAL_REGISTERED_SIGNER_REVOKED_OR_MISSING');
  return {grantId:signed.grantId,expiresAt:signed.expiresAt,binding:signed.binding};
}
function protectedFile(file,root){
  assert.ok(typeof file==='string'&&path.isAbsolute(file)&&fs.realpathSync(file)===file,'FOCAL_TRUSTED_FILE_REQUIRED');
  assert.ok(file.startsWith(root+'/'),'FOCAL_TRUSTED_FILE_LOCATION');
  const stat=fs.lstatSync(file),parent=fs.lstatSync(path.dirname(file));
  assert.ok(stat.isFile()&&!stat.isSymbolicLink()&&stat.uid===process.getuid()&&(stat.mode&0o077)===0&&parent.uid===stat.uid&&(parent.mode&0o077)===0,'FOCAL_TRUSTED_FILE_PROTECTION');
  return file;
}
function resolveSigner({request,account,gh,env=process.env,now=Date.now()}){
  // Protected runtime provisioning is mandatory; no legacy key or digest fallback.
  const root='/dev/shm';
  const key=protectedFile(env.GRAVICENTRA_CD01_CLOSURE_KEY,root);
  const pubPath=protectedFile(key+'.pub',root);
  const publicKey=fs.readFileSync(pubPath,'utf8').trim().split(/\s+/).slice(0,2).join(' ');
  const grant=JSON.parse(fs.readFileSync(protectedFile(env.GRAVICENTRA_CD01_SIGNER_GRANT_FILE,root),'utf8'));
  const issuerPublicKey=fs.readFileSync(protectedFile(env.GRAVICENTRA_CD01_ISSUER_PUBLIC_KEY_FILE,root));
  const verified=verifyGrant({grant,issuerPublicKey,issuerSha256:env.GRAVICENTRA_CD01_ISSUER_SHA256,request,login:account.login,registeredKeys:gh(['users/'+account.login+'/ssh_signing_keys']),publicKey,now});
  return {key,...verified};
}
function verifyClosureJournal({request,previous,next,transport,digest}){
  assert.equal(previous.phase,'VERIFIED');
  assert.equal(previous.generation,request.generation);
  assert.deepEqual(previous.request,request,'FOCAL_CLOSURE_REQUEST_DRIFT');
  assert.equal(transport.frontendReleaseSequence+1,request.generation,'FOCAL_CLOSURE_GENERATION_DRIFT');
  assert.equal(digest(transport.focalHostingRequest),request.target.focalHosting.requestDigest,'FOCAL_CLOSURE_AUTHORITY_DRIFT');
  assert.equal(transport.focalHostingRequest.generation,request.generation,'FOCAL_CLOSURE_GENERATION_AUTHORITY');
  assert.deepEqual(next,{...previous,phase:'COMMITTED',receipt:next.receipt,liveUi:next.liveUi});
  assert.ok(next.receipt?.verified===true&&next.liveUi?.result==='PASS','FOCAL_CLOSURE_PROOF_REQUIRED');
  return request.generation;
}
function receiptAckPending(error){return ['FOCAL_CAS_ACK_PENDING','FOCAL_CLOSURE_ACK_PENDING','FOCAL_ROLE_RECEIPT_ACK_PENDING'].includes(error?.code)||error?.message==='FOCAL_CAS_ACK_PENDING';}
module.exports={SCHEMA,bytes,binding,verifyGrant,resolveSigner,verifyClosureJournal,receiptAckPending};
