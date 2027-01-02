'use strict';
// Only the trusted backend supplies the token verifier, transaction and policy.
// No client-provided actor, operation list or permission is accepted.
const {isDeepStrictEqual}=require('node:util');
const deny=code=>({ok:false,code,writeAllowed:false});
const fields=['tenantId','pais','aseguradoraId','documentId','sourceHash','fileRef'];
const valid=x=>x && fields.every(k=>typeof x[k]==='string' && x[k] && x[k].trim()===x[k]);
const matches=(a,b)=>valid(a)&&valid(b)&&fields.every(k=>a[k]===b[k]);
async function review({verifyIdToken,readInTransaction,authorize,tx},token,reference,expected){
  if(!tx||!token||!valid(reference)||!expected) return deny('INCOMPLETE');
  const ref=Object.freeze(Object.fromEntries(fields.map(k=>[k,reference[k]])));
  const identity=await verifyIdToken(token,true);
  if(!identity?.uid) return deny('UNAUTHENTICATED');
  const state=await readInTransaction(tx,identity.uid,ref);
  if(!state||!matches(state.reference,ref)||state.uid!==identity.uid||
     state.revoked!==false||await authorize(tx,identity.uid,ref,'confirm')!==true) return deny('FORBIDDEN');
  if(!state.revision||state.revision!==expected.revision||!Array.isArray(state.docs)||
     !isDeepStrictEqual(state.docs,expected.docs)) return deny('STALE');
  if(state.docs.some(d=>!d||['tenantId','pais','aseguradoraId'].some(k=>d[k]!==ref[k]))) return deny('SCOPE');
  if(state.documentAbsent!==true||state.hashAbsent!==true) return deny('REPLAY');
  return {ok:true,code:'PRECONDITIONS_ONLY',writeAllowed:false};
}
module.exports={review};
