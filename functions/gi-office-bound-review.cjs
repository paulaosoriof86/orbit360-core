'use strict';
const digest=v=>require('node:crypto').createHash('sha256').update(v).digest('hex');
const {review}=require('./gi-document-source-preconditions.cjs');
const scope=require('./b4-003-scoped-access-boundary.js');
const {isDeepStrictEqual}=require('node:util');
const deny=()=>({ok:false,code:'OFFICE_REVIEW_DENIED',writeAllowed:false});
const confirmRoles=new Set(['admin','admintenant','admin_tenant','super_admin','superadmin','direccion']);
const id=x=>typeof x==='string'&&x.trim()===x&&!!x&&!x.includes('/')&&x!=='.'&&x!=='..';
// Internal check on an already bound file. Only the existing finalizer requests persistence. No new callable or collection.
async function inspect({request,authorized,sourceHash,db,auth,domain,folder},commit){
 const {target,tenantId,fileId}=authorized, actor=target.actor;
 const {reference:ref,expected,confirmation}=request.data.officeSourceReview||{};
 if(commit&&(!confirmation||confirmation.confirmed!==true||!id(confirmation.requestId)||
    !/^[a-zA-Z0-9_-]{16,100}$/.test(confirmation.requestId)||confirmation.uid!==actor?.uid||
    !expected?.revision||confirmation.revision!==expected.revision||
    typeof confirmation.reason!=='string'||!confirmation.reason.trim()||confirmation.reason.length>250))return deny();
 if(!ref||!expected||!actor||target.entityType!=='aseguradora'||!id(ref.documentId)||
    ref.tenantId!==tenantId||ref.aseguradoraId!==target.insurerId||ref.fileRef!==fileId||
    !folder||!sourceHash||sourceHash!==ref.sourceHash||!['GT','CO'].includes(ref.pais))return deny();
 const bearer=request.rawRequest?.headers?.authorization?.match(/^Bearer ([^\s]+)$/i);
 if(!bearer||!request.auth?.uid||request.auth.uid!==actor.uid)return deny();
 const verified=auth.verifyIdToken(bearer[1],true);
 const claims=await verified;
 if(claims.uid!==actor.uid)return deny();
 const tenant=db.collection('tenants').doc(tenantId);
 const result=await db.runTransaction(async tx=>{
   const [member,config,snapshot]=await Promise.all([
     tx.get(tenant.collection('members').doc(actor.uid)),
     tx.get(tenant.collection('config').doc('access')),tx.get(target.ref)]);
   if(!member.exists||!snapshot.exists||!snapshot.updateTime||
      !isDeepStrictEqual(member.data(),actor.member)||!isDeepStrictEqual(config.data()||{},actor.accessConfig))return deny();
   const row=snapshot.data(), docs=row.docs===undefined?[]:row.docs;
   if(row.tenantId!==tenantId||row.driveFolderId!==folder||row.pais!==ref.pais||
      (row.id&&row.id!==target.insurerId)||!Array.isArray(docs)||
      !Array.isArray(row.documentos)||!row.documentos.some(d=>d&&d.documentRef===fileId&&d.fileId===fileId))return deny();
   const ctx=scope.resolve({auth:{uid:claims.uid,token:claims},member:member.data(),config:actor.accessConfig,
     tenantId,activeRole:actor.activeRole,collection:'aseguradoras',country:ref.pais});
   if(!confirmRoles.has(ctx.role)||!scope.allowRow(ctx,row)||
      !domain.withinScope(actor,'aseguradoras','aseguradoras',row))return deny();
   const revision=snapshot.updateTime.seconds+'.'+String(snapshot.updateTime.nanoseconds).padStart(9,'0');
   const bound=row.documentos.filter(d=>d&&(d.documentRef===fileId||d.fileId===fileId));
   if(bound.length!==1||bound[0].documentRef!==fileId||bound[0].fileId!==fileId)return deny();
   const current=bound[0];
   if(current.officeSource||row.documentos.some(d=>d?.officeSource&&(
     d.officeSource.sourceHash===sourceHash||d.officeSource.documentId===ref.documentId||
     (commit&&d.officeSource.requestId===confirmation.requestId))))return deny();
   const prepare=!commit&&expected.prepare===true;
   const before=prepare?{revision,docs}:expected.revisionOnly===true?
     {revision:expected.revision,docs}:expected;
   const verifiedResult=await review({tx,verifyIdToken:(token,checkRevoked)=>{if(token!==bearer[1]||checkRevoked!==true)throw Error('AUTH_CONTEXT');return verified;},
     authorize:async(t,uid,r,action)=>t===tx&&uid===actor.uid&&action==='confirm'&&r.tenantId===tenantId,
     readInTransaction:async()=>({reference:{tenantId,pais:row.pais,aseguradoraId:target.insurerId,
       documentId:ref.documentId,sourceHash,fileRef:fileId},uid:actor.uid,revoked:false,revision,docs,
       documentAbsent:docs.every(d=>d&&d.id!==ref.documentId&&d.documentId!==ref.documentId),
       hashAbsent:docs.every(d=>d&&d.sourceHash!==sourceHash&&d.hash!==sourceHash)})},bearer[1],ref,before);
   const fingerprint=digest(JSON.stringify([tenantId,target.insurerId,row.pais,fileId,sourceHash,
     ref.documentId,revision,actor.uid,ctx.role]));
   if(prepare&&verifiedResult.ok)return {...verifiedResult,revision,fingerprint};
   if(commit&&confirmation.fingerprint!==fingerprint)return deny();
   if(!verifiedResult.ok||!commit)return verifiedResult;
   const marker={tenantId,pais:row.pais,aseguradoraId:target.insurerId,documentId:ref.documentId,
     sourceHash,fingerprint,actorUidHash:digest(actor.uid),role:ctx.role,requestId:confirmation.requestId,
     reasonHash:digest(confirmation.reason.trim()),previousRevision:revision,estado:'requiere_validacion',
     habilitadoCotizador:false,habilitadoComparativo:false};
   const documentos=row.documentos.map(d=>d===current?{...d,officeSource:marker}:d);
   tx.update(target.ref,{documentos},{lastUpdateTime:snapshot.updateTime});
   return {ok:true,marker};
 },commit?{maxAttempts:1}:{readOnly:true});
 if(!commit||!result.ok)return result;
 const snapshot=await target.ref.get();
 const updates=snapshot.exists&&snapshot.data()?.documentos;
 const matches=Array.isArray(updates)?updates.filter(d=>d?.documentRef===fileId&&d?.fileId===fileId):[];
 if(matches.length!==1||!isDeepStrictEqual(matches[0].officeSource,result.marker))
   throw Error('OUTCOME_UNKNOWN_RECONCILE_BEFORE_RETRY');
 return {ok:true,code:'BOUND_SOURCE_CONFIRMED',requestId:confirmation.requestId,
   canonicalReadback:true,writeAllowed:false,persistent:true};
}
const check=args=>inspect(args,false);
const finalizeBound=args=>inspect(args,true);
module.exports={check,finalizeBound};
