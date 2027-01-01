'use strict';
// Correcting a policy plan (dates, number of receipts, amounts) after payments.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const root=path.resolve(__dirname,'..'),read=f=>fs.readFileSync(path.join(root,f),'utf8'),plain=v=>JSON.parse(JSON.stringify(v));
function app({paid=[1],mutate}={}){
  const w={console,setTimeout,clearTimeout,document:{addEventListener(){},dispatchEvent(){},documentElement:{dataset:{}}},localStorage:{getItem:()=>null,setItem(){}},CustomEvent:function(){},addEventListener(){},dispatchEvent(){},location:{hostname:'x',hash:''}};
  w.window=w;vm.createContext(w);for(const f of ['config','primas'])vm.runInContext(read(`orbit360-platform/core/${f}.js`),w);
  const db={clientes:[{id:'c1',tenantId:'t1',pais:'GT',asesorId:'a1',nombre:'QA'}],aseguradoras:[{id:'i1',nombre:'Ficticia',pais:'GT',vinculada:true}],polizas:[],recibosEsperados:[],cobros:[],carteraPrimas:[],vehiculos:[],actividades:[]},batches=[];
  w.Orbit.access={tenantId:()=>'t1',activeRole:()=>'Operativo',actorUser:()=>({id:'u1',nombre:'QA'})};
  w.Orbit.store={all:c=>db[c]||[],get:(c,i)=>(db[c]||[]).find(r=>r.id===i)||null,where:(c,f)=>(db[c]||[]).filter(f),update(){},insert(){},
    batchDurable:async m=>{assert.equal(new Set(m.map(x=>x.collection+'|'+x.id)).size,m.length,'PRODUCT_BATCH_DUPLICATE_TARGET');batches.push(plain(m));for(const x of m){const rows=db[x.collection]||(db[x.collection]=[]),i=rows.findIndex(r=>r.id===x.id);if(i<0)rows.push({...x.payload,id:x.id});else rows[i]={...rows[i],...x.payload};}return{canonicalReadback:true};}};
  vm.runInContext(read('orbit360-platform/core/policy-receipts-engine.js'),w);
  const E=w.Orbit.policyReceipts;
  return (async()=>{
    const r=await E.createPolicy({id:'p1',numero:'P-1',clienteId:'c1',asesorId:'a1',aseguradoraId:'i1',pais:'GT',moneda:'GTQ',ramo:'Automóviles',producto:'Auto',estado:'Vigente',primaNeta:1000,gastosEmision:50,gastosFinan:0,ivaPct:12,frecuencia:'Trimestral',formaPago:'Transferencia',conducto:'Transferencia',vigenciaInicio:'2027-01-10',vigenciaFin:'2028-01-10'});
    assert.equal(r.ok,true,JSON.stringify(r));
    for(const n of paid){const c=db.recibosEsperados.find(x=>x.secuencia===n);Object.assign(c,{estado:'Pagado',fechaPago:'2027-01-11'});db.cobros.push({id:'cob'+n,polizaId:'p1',reciboId:c.id,estado:'Pagado',monto:c.monto});const k=db.carteraPrimas.find(x=>x.reciboId===c.id);Object.assign(k,{carteraActiva:false,estado:'Cerrada'});}
    if(mutate)mutate(db);batches.length=0;
    return{E,db,batches,store:w.Orbit.store,open:()=>db.recibosEsperados.filter(c=>c.estado!=='Anulado').sort((a,b)=>a.secuencia-b.secuencia)};
  })();
}
const sum=(rows,k)=>Math.round(rows.reduce((n,r)=>n+(+r[k]||0),0)*100)/100,go={motivo:'Plan mal digitado',correctPlanWithPayments:true};

test('without the explicit correction a paid policy keeps its plan, and is told it can be corrected',async()=>{
  const a=await app(),r=await a.E.updatePolicy('p1',{frecuencia:'Mensual',cuotas:10},{motivo:'x'});
  assert.deepEqual([r.ok,plain(r.errors),r.correctable],[false,['pagos_existentes_requieren_endoso'],true]);assert.equal(a.batches.length,0);
});
test('the number of receipts changes around the paid one, which is not touched',async()=>{
  const a=await app(),paid=plain(a.open()[0]),total=a.db.polizas[0].primaTotal;
  const r=await a.E.updatePolicy('p1',{frecuencia:'Mensual',cuotas:10},go);assert.equal(r.ok,true,JSON.stringify(r));
  const rows=a.open();assert.equal(rows.length,10);assert.deepEqual(plain(rows[0]),paid);assert.equal(sum(rows,'monto'),total);
  assert.deepEqual(plain(r.receipts.preserved),[paid.id]);assert.equal(r.receipts.totalMatches,true);
  for(const row of rows.slice(1))assert.equal(Math.round((row.neta+row.gastosEmision+row.gastosFinan+row.otros+row.iva+(row.cargoNoGravadoMonto||0))*100),Math.round(row.monto*100));
  assert.equal(sum(rows,'iva'),a.db.polizas[0].ivaMonto);assert.equal(sum(rows,'neta'),1000);
  assert.ok(!a.batches[0].some(m=>m.id===paid.id||m.collection==='cobros'));
  const open=rows.slice(1).map(c=>c.monto);assert.ok(Math.max(...open)-Math.min(...open)<=0.1,'even receipts: '+open);
  const live=a.db.carteraPrimas.filter(x=>x.carteraActiva!==false);assert.equal(live.length,9);assert.equal(sum(live,'monto'),Math.round((total-paid.monto)*100)/100);
  assert.match(a.db.actividades.at(-1).titulo,/Plan corregido conservando los pagos/);
});
test('fewer receipts retire only the open ones; a corrected total moves only what is left',async()=>{
  const a=await app(),paid=a.open()[0].monto;let r=await a.E.updatePolicy('p1',{frecuencia:'Semestral'},go);assert.equal(r.ok,true,JSON.stringify(r));
  assert.deepEqual([a.open().length,a.db.recibosEsperados.filter(c=>c.estado==='Anulado').length],[2,2]);
  r=await a.E.updatePolicy('p1',{primaNeta:1200},go);assert.equal(r.ok,true,JSON.stringify(r));
  assert.equal(a.open()[0].monto,paid);assert.equal(sum(a.open(),'monto'),a.db.polizas[0].primaTotal);
});
test('dates are corrected on open receipts only',async()=>{
  const a=await app(),before=a.open().map(c=>c.vence),r=await a.E.updatePolicy('p1',{vigenciaInicio:'2027-02-10',vigenciaFin:'2028-02-10'},go);assert.equal(r.ok,true,JSON.stringify(r));
  const after=a.open().map(c=>c.vence);assert.equal(after[0],before[0]);assert.deepEqual(after.slice(1),['2027-05-10','2027-08-10','2027-11-10']);
});
test('the preview states before and after and writes nothing',async()=>{
  const a=await app(),r=await a.E.updatePolicy('p1',{frecuencia:'Mensual',cuotas:6},{...go,previewOnly:true});
  assert.deepEqual([r.ok,r.preview,r.correcting,r.receiptsBefore.length,r.receiptsAfter.length,a.batches.length,a.open().length],[true,true,true,4,6,0,4]);
});
test('a plan that cannot hold the payments is refused with its reason',async()=>{
  const code=async(o,patch)=>{const a=await app(o),r=await a.E.updatePolicy('p1',patch,go);assert.equal(a.batches.length,0);return plain(r.errors)[0];};
  assert.equal(await code({paid:[1,3]},{frecuencia:'Semestral'}),'correccion_pago_fuera_del_plan:3');
  assert.equal(await code({paid:[1,2]},{primaNeta:300,gastosEmision:0}),'correccion_pagos_superan_prima');
  assert.equal(await code({paid:[1]},{frecuencia:'Contado'}),'correccion_saldo_sin_recibo');
  assert.equal(await code({paid:[1]},{moneda:'USD'}),'correccion_requiere_retirar_pago');
});
test('a payment with no breakdown, or only reported, is preserved and the total still closes',async()=>{
  const a=await app({paid:[],mutate:db=>{const c=db.recibosEsperados.find(x=>x.secuencia===1);for(const k of ['neta','primaNeta','gastosEmision','gastosExpedicion','gastosFinan','gastosFinanciamiento','otros','iva','impuestosIVA'])delete c[k];c.reportado='2027-01-12';}});
  const r=await a.E.updatePolicy('p1',{primaNeta:1300},go);assert.equal(r.ok,true,JSON.stringify(r));
  const rows=a.open();assert.equal(rows[0].reportado,'2027-01-12');assert.equal(sum(rows,'monto'),a.db.polizas[0].primaTotal);
});
test('saving a paid policy with the same data in another form is not a plan change',async()=>{
  const a=await app({mutate:db=>{const p=db.polizas[0];p.primaNeta='1000';delete p.otros;p.formaPago='Transferencia ';}});
  const r=await a.E.updatePolicy('p1',{primaNeta:1000,otros:0,formaPago:'Transferencia',producto:'Auto plus'},{motivo:'Producto'});assert.equal(r.ok,true,JSON.stringify(r));
});
test('a paid receipt whose portfolio row is still open is closed once, in one write',async()=>{
  const a=await app({mutate:db=>db.carteraPrimas.forEach(x=>{delete x.carteraActiva;})}),paid=a.open()[0].id;
  const r=await a.E.updatePolicy('p1',{frecuencia:'Mensual',cuotas:10},go);assert.equal(r.ok,true,JSON.stringify(r));
  assert.equal(a.batches[0].filter(m=>m.collection==='carteraPrimas'&&a.db.carteraPrimas.find(x=>x.id===m.id).reciboId===paid).length,1);
});
test('a payment registered elsewhere is read before rewriting the plan or a receipt; without that reading nothing is saved',async()=>{
  const a=await app({paid:[]}),store=a.store,target=a.open()[0];
  store._refreshPolicyRelated=async id=>{assert.equal(id,'p1');Object.assign(target,{estado:'Pagado',fechaPago:'2027-01-11',paymentState:'PAID_DIRECT'});};
  assert.deepEqual(plain((await a.E.updatePolicy('p1',{frecuencia:'Mensual',cuotas:10},{motivo:'Otro plan'})).errors),['pagos_existentes_requieren_endoso']);
  assert.deepEqual(plain((await a.E.updateReceipt(target.id,{monto:1},{motivo:'Importe errado'})).errors),['recibo_con_evidencia_pago_protegido']);
  store._refreshPolicyRelated=async()=>{throw Error('offline');};
  assert.deepEqual(plain((await a.E.updatePolicy('p1',{cuotas:10},go)).errors),['recibos_actuales_no_confirmados']);assert.equal(a.batches.length,0);
});
