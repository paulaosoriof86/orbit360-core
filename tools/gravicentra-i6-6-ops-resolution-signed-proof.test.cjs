'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');

// Execute the actual signed drivers' proof predicates. These tests do not
// replace provider execution; they prevent a false receipt or cleanup target
// from being admitted by the source that will run in Preview and LIVE.
const root=path.resolve(__dirname,'..');
const drivers=[
  ['preview','tools/gravicentra-i6-6-carlos-real-signed-synthetic-preview-uat.cjs','mr'],
  ['live','tools/gravicentra-i6-6-carlos-paula-live-synthetic-ops-leads-uat.cjs','rm']
];
for(const [phase,file,resultName] of drivers){
  const source=fs.readFileSync(path.join(root,file),'utf8');
  const start=source.indexOf('assert.ok('+resultName+'.resolutionReadback?.verified');
  assert.ok(start>=0,'signed resolution proof missing: '+phase);
  const statement=source.slice(start,source.indexOf(');',start)+2);
  const proof={verified:true,activityExists:true,kind:'administrative',policyMutationClaimed:false,
    managementId:'qa-management',actorUid:'qa-actor',requestId:'qa-request',activityId:'qa-activity'};
  const run=value=>vm.runInNewContext(statement,{assert,[resultName]:{resolutionReadback:value},
    ids:{management:'qa-management'},management:'qa-management',actor:{uid:'qa-actor',role:'operativo'},
    role:'operativo',resolutionRequestId:'qa-request',resolutionActivityId:'qa-activity'});
  test(phase+' accepts the exact confirmed administrative result',()=>assert.doesNotThrow(()=>run({...proof})));
  for(const [field,value] of Object.entries({verified:false,activityExists:false,kind:'issuance',policyMutationClaimed:true,
    managementId:'different-management',actorUid:'different-actor',requestId:'different-request',activityId:'different-activity'})){
    test(phase+' rejects a resolution with wrong '+field,()=>assert.throws(()=>run({...proof,[field]:value}),/RESOLUTION_PROOF_REQUIRED/));
  }
  test(phase+' rejects a missing resolution receipt',()=>assert.throws(()=>run(undefined),/RESOLUTION_PROOF_REQUIRED/));
  const cleanupStart=source.indexOf(phase==='preview'?"if(collection==='actividades')assert.ok(":"if(c==='actividades')assert.ok(");
  assert.ok(cleanupStart>=0,'bounded resolution cleanup missing: '+phase);
  const cleanup=source.slice(cleanupStart,source.indexOf(');',cleanupStart)+2);
  const row={gestionId:'qa-management',operationId:'qa-request',policyMutationClaimed:false,clienteId:'',polizaId:''};
  const clean=(record,id='qa-activity')=>vm.runInNewContext(cleanup,{assert,c:'actividades',collection:'actividades',id,
    row:record,d:record,ids:{management:'qa-management'},management:'qa-management',resolutionRequestId:'qa-request',resolutionActivityId:'qa-activity'});
  test(phase+' permits cleanup only for its exact resolution activity',()=>assert.doesNotThrow(()=>clean({...row})));
  test(phase+' refuses cleanup of another activity ID',()=>assert.throws(()=>clean({...row},'different-activity'),/RESOLUTION_PROVENANCE/));
  for(const [field,value] of Object.entries({gestionId:'different-management',operationId:'different-request'})){
    test(phase+' refuses cleanup with wrong '+field,()=>assert.throws(()=>clean({...row,[field]:value}),/RESOLUTION_PROVENANCE/));
  }
}
