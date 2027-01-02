'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {reconcile}=require('./gi-outbox-reconcile-readonly.cjs');
function fixture(){
 const scope={tenantId:'alianzas-soluciones',pais:'GT'},e={...scope,eventId:'ev_fixture',operation:'action_test'};
 const v={...e,updateTime:{seconds:12,nanoseconds:3}},obj={...scope,entityType:'test',entityId:'fixture'};
 const chatId='000000000000000@g.us',instanceId='fixture',routeKey='operations',providerIdMessage='fake';
 const deliveryId='gaw_'+require('node:crypto').createHash('sha256')
  .update([scope.tenantId,'GT',e.eventId,'whatsapp',routeKey,chatId,instanceId].join('|')).digest('hex').slice(0,32);
 const d={...e,deliveryId,providerIdMessage,routeKey,instanceId,chatId,transport:'greenapi',requiresDeliveryReceipt:true,status:'delivered'};
 return {expected:1,messages:[{...v,messageId:'fixture'}],outbox:[{...v,...obj,status:'pending_connection',
  externalDeliveryAuthorized:true,externalRouteKey:routeKey,externalChannelsPendingConnection:['whatsapp']}],
  workflowEvents:[e],reconciliationEvents:[],entities:[obj],deliveries:[d],receiptIndex:[{...d,idMessage:providerIdMessage}]};
}
for(const [label,change,expected=0] of [
 ['bound group',()=>{},1],
 ['changed id on both sides',(d,r)=>d.deliveryId=r.deliveryId='gaw_wrong'],
 ['other operation',d=>d.operation='another'],
 ['conflicting index',(_,r)=>r.eventId='other'],
 ['conflicting index route',(_,r)=>r.routeKey='payments'],
 ['different group',(d,r)=>d.chatId=r.chatId='111111111111111@g.us'],
 ['different instance',(d,r)=>d.instanceId=r.instanceId='other'],
 ['wrong transport',d=>d.transport='other'],
 ['no receipt required',d=>d.requiresDeliveryReceipt=false],
 ['pending',d=>d.status='queued_provider'],
 ['internal only',(_,r,f)=>f.outbox[0].status='delivered_internal'],
 ['duplicate technical keys',(_,r,f)=>{f.messages.push({...f.messages[0],messageId:'another'});f.expected=2},1]
])test(label,()=>{
 const f=fixture();change(f.deliveries[0],f.receiptIndex[0],f);
 const result=reconcile(f);
 assert.equal(result.groupReceiptIdentityMatches,expected);
 for(const k of ['ackAuthorized','sendAuthorized','replayAuthorized','restore24hAuthorized'])assert.equal(result[k],false);
 assert.equal(result.expiredCount,null);
});
