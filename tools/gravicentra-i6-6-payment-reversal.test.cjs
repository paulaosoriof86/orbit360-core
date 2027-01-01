'use strict';
// Execute the actual callable handler against an isolated transactional test
// double. No Firebase SDK, credentials, network, or production writes.
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {createRequire}=require('node:module');
const repo=process.env.R51_BASE_REPO || path.resolve(__dirname,'..');
const root=process.env.R51_SOURCE_ROOT || repo;
const fromDomain=createRequire(path.join(repo,'functions/cobros-reconciliation-domain.js'));
const test=require('node:test');
const DELETE={__testDelete:true};
const contract=require(path.join(repo,'functions/cobros-ledger-contract'));
const {digest}=require(path.join(repo,'functions/proposal-application-boundary'));
const copy=x=>x==null?x:structuredClone(x);
// Firestore field transforms are legal in map fields, but never inside arrays.
// The previous in-memory transaction double accepted these invalid writes,
// masking the production callable failure at application commit.
function assertNoArrayTransforms(value,inArray=false){
 assert.notEqual(value,undefined,'Firestore does not accept an undefined field value');
 if(value&&typeof value==='object'&&value.__testServerTimestamp===true)
  assert.equal(inArray,false,'Firestore FieldValue.serverTimestamp() cannot be used inside arrays');
 if(Array.isArray(value))for(const item of value)assertNoArrayTransforms(item,true);
 else if(value&&typeof value==='object')for(const item of Object.values(value))assertNoArrayTransforms(item,inArray);
}
let documents=new Map(),writeCount=0,transactionTail=Promise.resolve();
class Ref{
 constructor(parts,filters=[],max=Infinity){this.parts=parts;this.filters=filters;this.max=max;this.id=parts[parts.length-1];this.path=parts.join('/');}
 collection(name){return new Ref([...this.parts,name]);} doc(id){return new Ref([...this.parts,id]);}
 where(field,op,value){assert.equal(op,'==');return new Ref(this.parts,[...this.filters,[field,value]],this.max);}
 limit(n){return new Ref(this.parts,this.filters,n);}
 async get(){return snapshot(this,documents);}
}
function snapshot(ref,store){
 if(ref.parts.length%2===0){const row=store.get(ref.path);return{id:ref.id,ref,exists:!!row,data:()=>copy(row)};}
 const docs=[...store.entries()].filter(([key,row])=>key.startsWith(ref.path+'/')&&key.split('/').length===ref.parts.length+1&&ref.filters.every(([k,v])=>row[k]===v))
  .slice(0,ref.max).map(([key,row])=>({id:key.split('/').pop(),ref:new Ref(key.split('/')),exists:true,data:()=>copy(row)}));
 return{docs,size:docs.length,empty:docs.length===0};
}
const db={collection:name=>new Ref([name]),runTransaction:fn=>{
 const pending=transactionTail.then(async()=>{
  const working=new Map([...documents.entries()].map(([k,v])=>[k,copy(v)]));let writes=0,writing=false;
  const tx={get:async ref=>{assert.equal(writing,false,'Firestore transactions must finish all reads before writes');return snapshot(ref,working);},
   set:(ref,data,options)=>{assertNoArrayTransforms(data);writing=true;writes++;const row=options&&options.merge?Object.assign({},working.get(ref.path)||{},copy(data)):copy(data);
   for(const [k,v] of Object.entries(row))if(v&&v.__testDelete){assert.equal(!!(options&&options.merge),true,'FieldValue.delete() needs merge');delete row[k];}working.set(ref.path,row);},
   delete:ref=>{writing=true;writes++;working.delete(ref.path);}};
  const out=await fn(tx);documents=working;writeCount+=writes;return out;
 });
 transactionTail=pending.catch(()=>{});return pending;
}};
class HttpsError extends Error{constructor(code,message,details){super(message);this.code=code;this.details=details;}}
const exportsObject={};
vm.runInNewContext(fs.readFileSync(path.join(root,'functions/cobros-reconciliation-domain.js'),'utf8'),{
 exports:exportsObject,process:{env:{}},console,
 require:name=>name==='./payment-inference-engine'?require(path.join(root,'functions/payment-inference-engine.js')):name==='firebase-admin/app'?{getApps:()=>[{}],initializeApp:()=>({})}:
  name==='firebase-admin/firestore'?{getFirestore:()=>db,FieldValue:{serverTimestamp:()=>({__testServerTimestamp:true}),delete:()=>DELETE}}:
  name==='firebase-functions/v2/https'?{HttpsError,onCall:(_,handler)=>({run:handler})}:fromDomain(name)
});
const command=exportsObject.orbit360CobrosReconciliationCommand;
const tenant='qa-r51',base='tenants/'+tenant,item=(c,id)=>base+'/data/'+c+'/items/'+id;
const stored=(c,id)=>documents.get(item(c,id));
function seed({paid=true,amount=100,obligation=100,insurer='qa_any_insurer',country='GT',currency='GTQ'}={}){
 documents=new Map();writeCount=0;
 documents.set(base+'/members/direction',{uid:'direction',tenantId:tenant,status:'active',roles:['Dirección'],countries:[country],dataScopes:{default:'all'}});
 documents.set(base+'/config/reconciliation',{autoCommitHighConfidence:true,requireSameCurrency:true});
 documents.set(item('polizas','qa_policy'),{id:'qa_policy',tenantId:tenant,clienteId:'qa_client',pais:country,moneda:currency,numero:'QA-R51-POLICY',cuotas:1,estado:'Vigente',aseguradoraId:insurer});
 const facts={paymentState:'PAID_DIRECT',applicationState:'PENDING_APPLICATION',directOrInferred:'DIRECT',
  paymentEvidenceType:'CRM_MIGRATED_DIRECT',paymentOrigin:'CRM_MIGRATED_DIRECT_PAYMENT',
  evidenceType:'CRM_ORIGINAL',evidenceId:'qa_original_evidence',sourceRef:'qa_original_source',
  evidenceAsOfDate:'2026-07-31',paidDate:'2026-07-15',fechaPago:'2026-07-15',
  paymentMethod:'Transferencia original',metodoPago:'Transferencia original',paymentSupportDocumentRef:'qa_original_payment_support'};
 documents.set(item('recibosEsperados','qa_receipt'),{id:'qa_receipt',tenantId:tenant,polizaId:'qa_policy',clienteId:'qa_client',pais:country,moneda:currency,monto:obligation,primaTotal:obligation,cuota:'1/1',vence:'2026-07-20',estado:paid?'Pagado':'Pendiente',...(paid?facts:{})});
 documents.set(item('carteraPrimas','qa_portfolio'),{id:'qa_portfolio',tenantId:tenant,polizaId:'qa_policy',clienteId:'qa_client',reciboId:'qa_receipt',pais:country,moneda:currency,monto:obligation,saldo:obligation,estado:'Pendiente',carteraActiva:true,vence:'2026-07-20'});
 if(paid)documents.set(item('cobros','qa_cobro'),{id:'qa_cobro',tenantId:tenant,polizaId:'qa_policy',clienteId:'qa_client',reciboId:'qa_receipt',pais:country,moneda:currency,monto:amount,estado:'Pagado',conciliado:false,...facts});
}
const call=(payload={},operation='reconcile_payment')=>command.run({auth:{uid:'direction',token:{}},data:{tenantId:tenant,activeRole:'Dirección',operation,reason:'Prueba sintética R51',payload:{receiptId:'qa_receipt',sourceType:'insurer_invoice',applicationDate:'2026-11-24',evidenceId:'qa_application_invoice',invoiceDocumentRef:'qa_invoice_document',invoiceNumber:'QA-001',amount:100,...payload}}});
const finance=()=>copy([...documents.entries()].filter(([p])=>/\/(?:recibosEsperados|carteraPrimas|cobros)\//.test(p)));
function actualProjection(){
 const Orbit={ui:{today:()=> '2026-11-24',daysFromNow:()=>-1},store:{all:c=>[...documents.entries()].filter(([p])=>p.startsWith(item(c,''))).map(([,r])=>r),get:stored,where:(c,p)=>[...documents.entries()].filter(([k])=>k.startsWith(item(c,''))).map(([,r])=>r).filter(p)}};
 vm.runInNewContext(fs.readFileSync(path.join(repo,'orbit360-platform/core/queries.js'),'utf8'),{Orbit,window:{Orbit}});
 return{receiptOpen:Orbit.q.expectedReceiptClassification(stored('recibosEsperados','qa_receipt')).open,portfolioOpen:Orbit.q.portfolioOpen(stored('carteraPrimas','qa_portfolio'))};
}

const run=(operation,payload,{role='Dirección',reason='Monto aplicado al recibo equivocado',requestId}={})=>command.run({auth:{uid:'direction',token:{}},data:{tenantId:tenant,activeRole:role,operation,reason,requestId,payload}});
const reverse=(extra={},o)=>run('reverse_payment',{receiptId:'qa_receipt',expectedCobroId:'qa_cobro',expectedRevision:0,...extra},o);
const pay=(extra={},o)=>run('apply_payment',{receiptId:'qa_receipt',sourceType:'manual',amount:100,paidDate:'2026-11-22',...extra},o);
const all=c=>[...documents.entries()].filter(([p])=>p.startsWith(item(c,''))).map(([,r])=>r);

test('a reversed payment leaves an unpaid receipt, an open balance and a complete copy of what was there',async()=>{
 seed();const before=copy({cobro:stored('cobros','qa_cobro'),receipt:stored('recibosEsperados','qa_receipt')});
 Object.assign(stored('carteraPrimas','qa_portfolio'),{estado:'Pagado',estadoCartera:'Pagado',conciliadoPago:true,cobroId:'qa_cobro',fechaPago:'2026-07-15'});
 const out=await reverse(),receipt=stored('recibosEsperados','qa_receipt'),portfolio=stored('carteraPrimas','qa_portfolio');
 assert.equal(out.voidedCobroId,'qa_cobro');assert.equal(stored('cobros','qa_cobro'),undefined);
 assert.equal(receipt.estado,'Vencido');assert.equal(receipt.monto,100);assert.equal(receipt.conciliadoPago,false);
 for(const k of ['paymentState','paidDate','fechaPago','metodoPago','paymentSupportDocumentRef','cobroId','evidenceId','sourceRef'])assert.equal(Object.hasOwn(receipt,k),false,k);
 assert.equal(portfolio.estadoCartera,'Vencido');assert.equal(portfolio.carteraActiva,true);for(const k of ['cobroId','fechaPago'])assert.equal(Object.hasOwn(portfolio,k),false,k);
 const [voided]=all('cobrosAnulados');assert.deepEqual(copy(voided.cobro),before.cobro);assert.deepEqual(copy(voided.receipt),before.receipt);assert.equal(voided.portfolio.row.cobroId,'qa_cobro');
 assert.equal(voided.reason,'Monto aplicado al recibo equivocado');assert.equal(voided.actor.uid,'direction');
 assert.deepEqual(actualProjection(),{receiptOpen:true,portfolioOpen:true});assert.equal(all('actividades').length,1);
});
test('the same payment can be registered again and each registration keeps its own event',async()=>{
 seed({paid:false});const first=await pay();await reverse({expectedCobroId:first.cobroId});
 const again=await pay();assert.equal(again.reused,undefined);assert.equal(stored('recibosEsperados','qa_receipt').estado,'Pagado');assert.equal(stored('carteraPrimas','qa_portfolio').estado,'Pagado');
 assert.equal((await pay()).reused,true);
 const events=[...documents.entries()].filter(([p])=>p.includes('/reconciliationEvents/')).map(([,r])=>r.operation).sort();
 assert.deepEqual(events,['apply_payment','apply_payment','reverse_payment']);
 await reverse({expectedCobroId:again.cobroId,expectedRevision:1});assert.equal(all('cobrosAnulados').length,2);
});
test('the payment can come back with other data and nothing of the earlier one leaks into it',async()=>{
 seed({paid:false});const first=await pay({paymentMethod:'Cheque',invoiceNumber:'F-1',applicationDate:'2026-11-23'});await reverse({expectedCobroId:first.cobroId});
 const next=await pay({paidDate:'2026-11-20',paymentMethod:'Transferencia'}),cobro=stored('cobros',next.cobroId);
 assert.equal(cobro.paidDate,'2026-11-20');assert.equal(cobro.paymentMethod,'Transferencia');assert.equal(cobro.invoiceNumber,undefined);assert.equal(cobro.applicationState,'PENDING_APPLICATION');
});
test('a historical payment inferred by a person has no real date, closes the balance and can become the real one',async()=>{
 seed({paid:false});const facts={sourceType:'inference',inferred:true,paidDate:'',inferredEffectiveDate:'2026-07-20',evidenceAsOfDate:'2026-10-31',evidenceId:'Estado de cuenta octubre',evidenceType:'HISTORICAL_INFERENCE',inferenceRuleId:'PERSON_REVIEWED_HISTORICAL_V1'};
 const first=await pay(facts),cobro=stored('cobros',first.cobroId);assert.equal(first.paymentState,'PAID_INFERRED');assert.ok(!cobro.paidDate&&!cobro.fechaPago);assert.equal(cobro.inferredEffectiveDate,'2026-07-20');
 assert.deepEqual(actualProjection(),{receiptOpen:false,portfolioOpen:false});
 await assert.rejects(()=>pay({...facts,inferredEffectiveDate:''}),/fecha operativa/);
 await reverse({expectedCobroId:first.cobroId});const real=await pay();assert.equal(real.paymentState,'PAID_DIRECT');
 const now=stored('cobros',real.cobroId);assert.equal(now.paidDate,'2026-11-22');for(const k of ['inferredEffectiveDate','inferenceRuleId'])assert.ok(!now[k]&&!stored('recibosEsperados','qa_receipt')[k],k);
});
test('an imported paid receipt without cobro or portfolio also opens',async()=>{
 seed();documents.delete(item('cobros','qa_cobro'));documents.delete(item('carteraPrimas','qa_portfolio'));
 const out=await reverse({expectedCobroId:''});assert.equal(out.voidedCobroId,'');const row=stored('carteraPrimas','car_qa_receipt');assert.equal(row.monto,100);assert.equal(row.polizaId,'qa_policy');
 const paid=await pay();assert.equal(paid.portfolioUpdated,true);
});
test('facts of the receipt itself stay when they are not the payment\'s',async()=>{
 seed();Object.assign(stored('recibosEsperados','qa_receipt'),{sourceRef:'policy_document',numeroFactura:'INS-9'});await reverse();
 assert.equal(stored('recibosEsperados','qa_receipt').sourceRef,'policy_document');assert.equal(stored('recibosEsperados','qa_receipt').numeroFactura,'INS-9');
});
test('a repeated request answers the same and does not reverse a later payment',async()=>{
 seed();await reverse();const n=writeCount;assert.equal((await reverse()).reused,true);assert.equal(writeCount,n);
 await pay();const m=writeCount;assert.equal((await reverse()).reused,true);assert.equal(writeCount,m);assert.equal(stored('recibosEsperados','qa_receipt').estado,'Pagado');
});
for(const [label,change,args,code] of [
 ['no reason',()=>{},[{},{reason:'x'}],/motivo/],['nothing paid',()=>seed({paid:false}),[{expectedCobroId:''}],/NOTHING_TO_REVERSE/],
 ['another payment since it was read',()=>{},[{expectedCobroId:'qa_old'}],/CHANGED_SINCE_READ/],['another revision',()=>{},[{expectedRevision:3}],/CHANGED_SINCE_READ/],
 ['a settled commission',()=>documents.set(item('comisiones','qa_com'),{id:'qa_com',reciboId:'qa_receipt',estado:'Pagada'}),[],/COMMISSION_SETTLED/],
 ['another country',()=>{documents.get(base+'/members/direction').countries=['CO'];},[],/COUNTRY_OUTSIDE/],
 ['an advisor',()=>{documents.get(base+'/members/direction').roles=['Asesor'];},[{},{role:'Asesor'}],/No puede administrar/],
 ['two active balances',()=>documents.set(item('carteraPrimas','qa_two'),{...stored('carteraPrimas','qa_portfolio'),id:'qa_two'}),[],/Más de una obligación/]])
test('refuses without writing: '+label,async()=>{seed();change();const before=finance(),n=writeCount;await assert.rejects(()=>reverse(...args),e=>code.test(e.message));assert.deepEqual(finance(),before);assert.equal(writeCount,n);});
test('a commission that is still pending is reported',async()=>{seed();documents.set(item('comisiones','qa_com'),{id:'qa_com',reciboId:'qa_receipt',estado:'Pendiente'});assert.equal((await reverse()).pendingCommissions,1);});
