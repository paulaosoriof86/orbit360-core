'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {reconcile}=require('./gi-outbox-reconcile-readonly.cjs');
function fixture(){
 const scope={tenantId:'alianzas-soluciones',pais:'GT'},e={...scope,eventId:'e1',operation:'op'},v={...e,updateTime:{seconds:12,nanoseconds:3}},obj={...scope,entityType:'t',entityId:'a'};
 return {expected:1,messages:[{...v,messageId:'m1'}],outbox:[{...v,...obj,status:'delivered_internal',canonicalEventVerified:true,externalChannelsPendingConnection:[],internalChannelsProcessed:['portal'],channelStates:{portal:'delivered_internal'}}],workflowEvents:[e],reconciliationEvents:[],entities:[obj],deliveries:[],receiptIndex:[]};
}
function accepted(){
 const f=fixture(),o=f.outbox[0];
 Object.assign(o,{status:'pending_connection',externalDeliveryAuthorized:true,externalChannelsPendingConnection:['whatsapp'],externalRouteKey:'group'});
 const d={tenantId:o.tenantId,pais:o.pais,eventId:o.eventId,deliveryId:'d',instanceId:'i',providerIdMessage:'msg',chatId:'chat',routeKey:'group',status:'delivered'};
 f.deliveries.push(d);f.receiptIndex.push({...d,idMessage:'msg'});return f;
}
test('same transport key, two updates, one delivery',()=>{
 const f=accepted(),m=f.messages[0],v={seconds:12,nanoseconds:4};
 f.messages.push(m,{...m,messageId:'m2',updateTime:v});f.outbox.push({...f.outbox[0],updateTime:v});
 const r=reconcile(f);assert.equal(r.distinctKeys,2);assert.equal(r.businessKeys,1);assert.equal(r.providerDeliveredEvents,1);
});
test('no evidence does not mean expiration',()=>{
 const f=fixture();f.messages=[];f.expected=224;const r=reconcile(f);
 assert.equal(r.countDelta,-224);assert.equal(r.expiredCount,null);
 for(const k of ['ackAuthorized','sendAuthorized','replayAuthorized','restore24hAuthorized'])assert.equal(r[k],false);
});
test('internal status has no provider implication',()=>assert.equal(reconcile(fixture()).counts.INTERNAL_PROCESSOR_ONLY,1));
for(const [label,alter] of Object.entries({
 tenant:f=>f.messages[0].tenantId='other',country:f=>f.entities[0].pais='XX',
 conflict:f=>f.messages.push({...f.messages[0],eventId:'other'}),
 timestamp:f=>f.messages[0].updateTime={seconds:12,nanoseconds:4},
 pending:f=>f.deliveries[0].status='queued_provider',uncertain:f=>f.deliveries[0].status='send_uncertain',
 receipt:f=>f.receiptIndex=[],dup:f=>f.receiptIndex.push(f.receiptIndex[0]),
 revoked:f=>f.outbox[0].externalDeliveryAuthorized=false,channel:f=>f.outbox[0].externalChannelsPendingConnection=[],
 source:f=>f.workflowEvents=[],financial:f=>{f.outbox[0].eventSource='reconciliation';f.reconciliationEvents=f.workflowEvents},
 ambiguous:f=>f.deliveries.push({...f.deliveries[0],eventId:'e2'})
}))test(label,()=>{const f=accepted();alter(f);assert.equal(reconcile(f).providerDeliveredEvents,0)});

for (const [label,alter] of Object.entries({
  duplicateDeliveryId:f=>f.deliveries.push({...f.deliveries[0],eventId:'different',providerIdMessage:'other'}),
  aliasReceipt:f=>f.receiptIndex.push({...f.receiptIndex[0],idMessage:'other'}),
  contradictoryEntity:f=>f.workflowEvents[0].entityId='different',
  contradictoryType:f=>f.workflowEvents[0].entityType='different',
  conflictingSource:f=>f.reconciliationEvents.push({...f.workflowEvents[0]}),
  inconsistentOperation:f=>f.messages[0].operation='different'
}))test('binding: '+label,()=>{
  const f=accepted();alter(f);
  const r=reconcile(f);
  assert.equal(r.providerDeliveredEvents,0);
  assert.equal(r.ackAuthorized||r.sendAuthorized||r.replayAuthorized||r.restore24hAuthorized,false);
});
test('binding: unknown version is not a verified business event',()=>{
  const f=accepted();f.outbox=[];
  const r=reconcile(f);assert.equal(r.businessKeys,1);assert.equal(r.verifiedBusinessKeys,0);
});
test('binding: consistent metadata has a single verified business event',()=>{
  const f=accepted();Object.assign(f.workflowEvents[0],{entityId:'a',entityType:'t'});
  const r=reconcile(f);assert.equal(r.verifiedBusinessKeys,1);assert.equal(r.providerDeliveredEvents,1);
});
