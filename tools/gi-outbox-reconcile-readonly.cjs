'use strict';
// Offline, metadata only. No SDK, network, payload, ack or replay capability.
// Inputs are scoped native projections. Firestore timestamps use exact UTC
// seconds + nanoseconds, never a rounded UI or business timestamp.
const operationKey=value=>value.slice(0,80).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,'_').replace(/^_+|_+$/g,'');
const tenant='alianzas-soluciones';
const key=(...parts)=>JSON.stringify(parts);
const id=s=>typeof s==='string' && s.trim()===s && s.length>0 && !s.includes('/');
const version=v=>v && Number.isSafeInteger(v.seconds) && Number.isInteger(v.nanoseconds) && v.nanoseconds>=0 && v.nanoseconds<1e9;
const tick=v=>version(v)?key(v.seconds,v.nanoseconds):null;
function group(rows,getKey){
 const m=new Map();
 for(const row of rows){const k=getKey(row);if(!m.has(k))m.set(k,[]);m.get(k).push(row)}
 return m;
}
function reconcile({messages,outbox,workflowEvents,reconciliationEvents,deliveries,receiptIndex,entities,expected}){
 if(!Number.isSafeInteger(expected)||expected<0)throw Error('NATIVE_COUNT_REQUIRED');
 const events=group(messages.filter(m=>id(m.messageId)),m=>m.messageId);
 const unidentified=messages.filter(m=>!id(m.messageId)).length;
 const versions=group(outbox,o=>key(o.eventId,tick(o.updateTime)));
 const sources={workflow:group(workflowEvents,e=>e.eventId),reconciliation:group(reconciliationEvents,e=>e.eventId)};
 const objects=group(entities,e=>key(e.entityType,e.entityId));
 const claims=group(deliveries,d=>d.eventId);
 const deliveryIds=group(deliveries,d=>d.deliveryId);
 const indexByDelivery=group(receiptIndex,r=>r.deliveryId);
 const verifiedBusiness=new Set(),boundGroupReceipts=new Set();
 // A provider status is not evidence that this exact outbox version was sent.
 // Count only group identities reconstructed from the existing delivery plan.
 function matchGroupReceipt(o,d){
  if(d.transport!=='greenapi'||d.requiresDeliveryReceipt!==true||o.status!=='pending_connection'||
     !['operations','payments'].includes(d.routeKey)||! /^(?:[0-9]{10,}-[0-9]{5,}|[0-9]{15,})@g\.us$/.test(d.chatId))return false;
  const operation=operationKey(o.operation);
  if(!operation||operation!==d.operation)return false;
  const material=[tenant,'GT',o.eventId,'whatsapp',d.routeKey,d.chatId,d.instanceId].join('|');
  const deliveryId='gaw_'+require('node:crypto').createHash('sha256').update(material).digest('hex').slice(0,32);
  return d.deliveryId===deliveryId;
 }
 const uniqueClaims=group(deliveries,d=>d.providerIdMessage);
 const receipts=group(receiptIndex,r=>r.idMessage);
 const valid=r=>r?.tenantId===tenant&&r.pais==='GT';
 const only=xs=>xs?.length===1?xs[0]:null;
 function classify(batch){
  const m=batch[0];
  if(!id(m.messageId)||batch.some(x=>!valid(x)||!id(x.eventId)||!tick(x.updateTime)||x.eventId!==m.eventId||tick(x.updateTime)!==tick(m.updateTime)))return 'UNBOUND_OR_CONFLICT';
  const o=only(versions.get(key(m.eventId,tick(m.updateTime))));
  if(!valid(o))return 'VERSION_UNPROVEN';
  const type=o.eventSource??'workflow';
  if(!Object.hasOwn(sources,type))return 'UNKNOWN_SOURCE';
  // Contradictory metadata cannot serve as evidence, even when totals agree.
  const otherSource=type==='workflow'?'reconciliation':'workflow';
  if(sources[otherSource].has(o.eventId))return 'SOURCE_CONFLICT';
  const e=only(sources[type].get(o.eventId));
  const contradicts=row=>['operation','entityType','entityId'].some(k=>row?.[k]!=null&&row[k]!==o[k]);
  if(batch.some(contradicts)||contradicts(e))return 'ENTITY_CONFLICT';
  if(!id(o.operation)||!id(o.entityType)||!id(o.entityId)||e?.tenantId!==tenant||e.operation!==o.operation||
    (e.pais!=null&&e.pais!=='GT')||!valid(only(objects.get(key(o.entityType,o.entityId)))))return 'SOURCE_UNPROVEN';
  if(type==='reconciliation'&&(o.operation!=='report_advisor_payment'||e.managementId!==o.entityId||!id(o.receiptId)||e.receiptId!==o.receiptId))return 'FINANCIAL_MISMATCH';
  verifiedBusiness.add(o.eventId);
  const ds=claims.get(o.eventId);
  if(ds){
   const d=only(ds);
   if(!valid(d)||!id(d.deliveryId)||!id(d.providerIdMessage)||!id(d.chatId))return 'PRIOR_OR_UNCERTAIN';
   if(only(deliveryIds.get(d.deliveryId))!==d)return 'DELIVERY_ID_CONFLICT';
   const r=only(receipts.get(d.providerIdMessage));
   if(!r || only(indexByDelivery.get(d.deliveryId))!==r)return 'RECEIPT_UNPROVEN';
   if(only(uniqueClaims.get(d.providerIdMessage))!==d||!valid(r)||r.deliveryId!==d.deliveryId||r.chatId!==d.chatId||!id(r.instanceId)||r.instanceId!==d.instanceId)return 'RECEIPT_UNPROVEN';
   if(o.externalDeliveryAuthorized!==true||!Array.isArray(o.externalChannelsPendingConnection)||!o.externalChannelsPendingConnection.includes('whatsapp')||!id(d.routeKey)||d.routeKey!==o.externalRouteKey)return 'REVIEW_AUTHORIZATION';
   if(r.eventId!=null&&r.eventId!==d.eventId||r.routeKey!=null&&r.routeKey!==d.routeKey)return 'RECEIPT_UNPROVEN';
   if([d,r].some(row=>row.operation!=null&&row.operation!==operationKey(o.operation)))return 'OPERATION_CONFLICT';
   if(['delivered','read'].includes(d.status)&&matchGroupReceipt(o,d))boundGroupReceipts.add(o.eventId);
   return ['sent','delivered','read','queued_provider','failed','suspended'].includes(d.status)?'PROVIDER_'+d.status.toUpperCase():'PRIOR_OR_UNCERTAIN';
  }
  if(o.externalDeliveryAuthorized===true)return 'AUTHORIZED_NO_RECEIPT';
  if(o.status==='delivered_internal'&&o.canonicalEventVerified===true&&Array.isArray(o.externalChannelsPendingConnection)&&!o.externalChannelsPendingConnection.length&&Array.isArray(o.internalChannelsProcessed)&&o.internalChannelsProcessed.length>0&&o.internalChannelsProcessed.every(c=>['portal','in_app','interna','topbar','tarea','actividad'].includes(c)&&o.channelStates?.[c]==='delivered_internal'))return 'INTERNAL_PROCESSOR_ONLY';
  return 'NO_DELIVERY_PROOF';
 }
 const counts={},business=new Set(),providerEvents=new Set();
 for(const batch of events.values()){
  const status=classify(batch);
  counts[status]=(counts[status]||0)+1;
  if(status!=='UNBOUND_OR_CONFLICT')business.add(batch[0].eventId);
  if(['PROVIDER_DELIVERED','PROVIDER_READ'].includes(status))providerEvents.add(batch[0].eventId);
 }
 return {expected,observations:messages.length,unidentified,distinctKeys:events.size,countDelta:events.size-expected,
  businessKeys:business.size,verifiedBusinessKeys:verifiedBusiness.size,providerDeliveredEvents:providerEvents.size,groupReceiptIdentityMatches:boundGroupReceipts.size,counts,
  expiredCount:null,ackAuthorized:false,sendAuthorized:false,replayAuthorized:false,restore24hAuthorized:false};
}
module.exports={reconcile};
