'use strict';
// Backend owner adapter for the existing document provider bridge P09b.
// Installed only by the native authenticated runtime. No credentials, endpoints,
// new callable, writes, IAM, or external providers are embedded here.
const {mkdtemp,writeFile,rm}=require('node:fs/promises');
const {tmpdir}=require('node:os');
const {join}=require('node:path');
const {createHash}=require('node:crypto');
const {execFile}=require('node:child_process');
const {promisify}=require('node:util');
const run=promisify(execFile);
const VERSION='gi-office-p04-p07b-bound-20261225.1';
const keys=['tenantId','pais','aseguradoraId','documentId','sourceHash','fileRef'];
const hex=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
function fail(code){const e=Error(code);e.code=code;throw e;}
module.exports=function createNativeProvider({openBoundFile,runtimeAttest,python='python3',parserPath=join(__dirname,'office-parser','gi-office-bound-p04-p07b.py')}){
 if(typeof openBoundFile!=='function'||typeof runtimeAttest!=='function')fail('BOUND_DRIVE_OWNER_REQUIRED');
 return Object.freeze({
  async status(){
   try{
    const a=await runtimeAttest();
    if(a?.serverVerified!==true||a.authorized!==true||a.version!==VERSION||!a.receiptId)fail('NATIVE_RUNTIME_NOT_AUTHORIZED');
    const probe=await run(python,[parserPath,'--probe'],{timeout:10000,maxBuffer:10000,windowsHide:true});
    const p=JSON.parse(probe.stdout);if(p.ok!==true||p.version!==VERSION)fail('PARSER_SOURCE_DRIFT');
    return {connected:true,status:'connected',version:VERSION,tasks:['pdf_manifest','excel_manifest'],deterministic:true,externalAi:false};
   }catch(_){return {connected:false,status:'backend_required',tasks:[],version:VERSION,deterministic:true,externalAi:false};}
  },
  async execute(task,input){
   if(!['pdf_manifest','excel_manifest'].includes(task)||!input||!keys.every(k=>typeof input[k]==='string'&&input[k]&&input[k]===input[k].trim())||
     !hex(input.sourceHash)||!hex(input.reviewFingerprint)||!/^\d+\.\d{9}$/.test(input.reviewRevision||'')||!['GT','CO'].includes(input.pais)||
     input.documentId!=='office_'+input.sourceHash||input.includeSensitiveValues===true||input.executeEmbeddedContent!==false)fail('SCOPE_VALIDATION_REQUIRED');
   const ref=Object.fromEntries(keys.map(k=>[k,input[k]]));
   // Native original Drive owner has to verify current actor, role, document
   // membership, folder, revision and fingerprint on server; an injected
   // browser assertion alone never satisfies this contract.
   const opened=await openBoundFile({reference:ref,reviewFingerprint:input.reviewFingerprint,reviewRevision:input.reviewRevision,task});
   const proof=opened?.proof;
   if(!proof?.serverVerified||!hex(proof.actorUidHash)||!proof.receiptId||
     keys.some(k=>proof.reference?.[k]!==ref[k])||
     proof.reviewFingerprint!==input.reviewFingerprint||proof.reviewRevision!==input.reviewRevision||proof.writeAllowed!==false)
      fail('BOUND_NATIVE_PROOF_REQUIRED');
   if(!Buffer.isBuffer(opened.bytes)||!opened.bytes.length||opened.bytes.length>15*1024*1024||
     createHash('sha256').update(opened.bytes).digest('hex')!==input.sourceHash)fail('FILE_HASH_MISMATCH');
   const ext=String(opened.extension||'').toLowerCase();
   if(task==='pdf_manifest'?ext!=='.pdf':!['.xlsx','.xlsm'].includes(ext))fail('FORMAT_REQUIRES_AUTHORIZED_PARSER');
   const dir=await mkdtemp(join(tmpdir(),'gi-office-bound-'));
   try{
    const file=join(dir,'source'+ext);await writeFile(file,opened.bytes,{mode:0o600,flag:'wx'});
    let out;
    try{out=await run(python,[parserPath,file,JSON.stringify(ref)],{timeout:35000,maxBuffer:2*1024*1024,windowsHide:true});}
    catch(e){let code;try{code=JSON.parse(e.stderr||'{}').code;}catch{}fail(typeof code==='string'&&/^[A-Z0-9_]{1,100}$/.test(code)?code:'DETERMINISTIC_PARSER_FAILED');}
    const result=JSON.parse(out.stdout);
    if(keys.some(k=>result[k]!==ref[k])||result.parserVersion!==VERSION||result.writeAllowed!==false||result.approved!==false||result.enabled!==false||
      Object.values(result.flags||{}).some(v=>v!==false))fail('PARSER_RESULT_SCOPE_OR_FLAGS');
    return {...result,sourceProof:{serverVerified:true,receiptId:proof.receiptId,actorUidHash:proof.actorUidHash,reviewFingerprint:proof.reviewFingerprint,reviewRevision:proof.reviewRevision}};
   } finally {await rm(dir,{recursive:true,force:true});}
  }
 });
};
