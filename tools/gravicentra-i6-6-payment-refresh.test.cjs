'use strict';
// After a confirmed payment the open screen reads that policy again.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const read=f=>fs.readFileSync(path.join(__dirname,'../orbit360-platform',f),'utf8'),tenant='t1',pause=()=>new Promise(ok=>setTimeout(ok,30));
function store(ledger,calls){
  const w={console,setTimeout,clearTimeout,structuredClone,CustomEvent:function(){},dispatchEvent(){},addEventListener(){},location:{hash:'',hostname:'x'},Orbit:{session:{rol:()=>'operativo'}}};w.window=w;
  vm.createContext(w);vm.runInContext(read('data/store-firestore-product-readonly-p0.js'),w);
  const s=w.Orbit.createFirestoreProductReadOnlyStoreP0({protectedReadPage:async q=>{calls.push([q.collection,q.country,q.policyId]);
    return{ok:true,serverScoped:true,collection:q.collection,country:q.country,nextCursor:null,rows:q.country!=='GT'?[]:(ledger[q.collection]||[]).filter(x=>!q.policyId||x.polizaId===q.policyId).map(x=>({...x,canonicalDocumentId:x.id,tenantId:tenant,pais:'GT'}))};}},
    {tenantId:tenant,collections:['polizas','recibosEsperados'],requiredCollections:['polizas','recibosEsperados'],membership:{activeRole:'operativo',roles:['operativo'],countries:['GT','CO']},protectedReadCandidate:true,
      paths:{validateTenantId:x=>({ok:true,tenantId:x}),dataCollectionPath(){throw Error('DIRECT_COLLECTION_USED');}},queryPlanner:()=>({ok:true,constraints:[{field:'tenantId',op:'==',value:tenant}]})});
  return{w,s};
}
test('only the rows of that policy are read again and replaced',async()=>{
  const ledger={polizas:[{id:'p1'},{id:'p2'}],recibosEsperados:[{id:'r1',polizaId:'p1',estado:'Pendiente'},{id:'r2',polizaId:'p2',estado:'Pendiente'}]},calls=[],{s}=store(ledger,calls);
  s._attachSnapshots();await pause();await pause();assert.equal(s.all('recibosEsperados').length,2);calls.length=0;
  ledger.recibosEsperados=ledger.recibosEsperados.map(x=>({...x,estado:'Pagado'}));await s._refreshPolicyRelated('p1');
  assert.deepEqual(calls,[['recibosEsperados','GT','p1']]);
  assert.deepEqual(Array.from(s.all('recibosEsperados'),x=>x.id+x.estado).sort(),['r1Pagado','r2Pendiente']);
  await assert.rejects(s._refreshPolicyRelated(''),/ANCHOR/);
});
test('a confirmed payment refreshes its policy, and a failed refresh never turns it into an error',async()=>{
  const w={console,setTimeout,clearTimeout,location:{hostname:'app.aysseguros.com'},OrbitBackend:{tenantId:tenant,featureFlags:{cobrosReconciliationDomainActive:true}}},seen=[];w.window=w;let fail=false;
  w.Orbit={session:{rol:()=>'Operativo'},productRuntimeBrowserProvidersP0:{callFunction:async()=>({ok:true,portfolioUpdated:true})},
    store:{get:()=>({id:'r1',polizaId:'p1'}),_refreshPolicyRelated:async id=>{seen.push(id);if(fail)throw Error('offline');}}};
  vm.createContext(w);vm.runInContext(read('core/cobros-reconciliation-domain-client.js'),w);const d=w.Orbit.reconciliationDomain;
  assert.equal((await d.applyPayment('r1',{payload:{}})).portfolioRefreshed,true);fail=true;
  const out=await d.applyPayment('r1',{payload:{}});assert.deepEqual([out.ok,out.portfolioRefreshed],[true,false]);assert.deepEqual(seen,['p1','p1']);
  await d.previewPolicy('p1');assert.equal(seen.length,2);
});
