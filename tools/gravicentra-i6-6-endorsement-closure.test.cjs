'use strict';
// An issued endorsement always has a way to be closed, also when its type changes
// no field and when the policy already has payments.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const read=f=>fs.readFileSync(path.resolve(__dirname,'..',f),'utf8'),plain=x=>JSON.parse(JSON.stringify(x));
function app(type,proposal={}){
  const db={polizas:[{id:'p1',tenantId:'t',clienteId:'c1',asesorId:'a1',pais:'GT',numero:'P-1',historial:[]}],actividades:[],
    gestiones:[{id:'g1',tenantId:'t',workflowType:'endorsement_request',endorsementType:type,endorsementLabel:type,endorsementStage:'SOLICITADO',polizaId:'p1',clienteId:'c1',asesorId:'a1',propuestaCambios:proposal,checklist:[],bitacora:[]}]},updates=[];
  const get=(c,i)=>(db[c]||[]).find(r=>r.id===i)||null;
  const w={console,location:{hostname:'x'}};w.window=w;w.Orbit={access:{activeRole:()=>'Operativo',tenantId:()=>'t',canView:()=>true,can:()=>true,actorUser:()=>({nombre:'QA'})},cat:{get:()=>[]},ui:{today:()=>'2027-01-01'},
    policyReceipts:{updatePolicy:async(id,patch,o)=>{updates.push([patch,o]);Object.assign(get('polizas',id),plain(patch));return{ok:true};}},
    store:{get,all:c=>db[c]||[],updateDurable:async(c,i,p)=>Object.assign(get(c,i),plain(p)),batchDurable:async m=>{for(const x of m){if(x.action==='insert')db[x.collection].push(plain(x.payload));else Object.assign(get(x.collection,x.id),plain(x.payload));}return{ok:true,canonicalReadback:true};}}};
  vm.createContext(w);vm.runInContext(read('orbit360-platform/core/endorsement-workflow-v1201.js'),w);return{E:w.Orbit.endorsements,db,updates};
}
const proof={referenciaAseguradora:'END-9',documentRef:'doc-9',fechaEfectiva:'2026-12-20',motivo:'Emitido'};
test('a type without automatic changes is registered and closed only when the person confirms it was issued',async()=>{
  const a=app('cambio_tomador'),no=await a.E.apply('g1',proof);assert.deepEqual(plain(no.errors),['endoso_documental_requiere_confirmacion']);assert.equal(a.db.gestiones[0].endorsementStage,'SOLICITADO');
  const before=plain(a.db.polizas[0]),r=await a.E.apply('g1',{...proof,documentedOnly:true});assert.equal(r.ok,true,JSON.stringify(r));
  const g=a.db.gestiones[0],p=a.db.polizas[0];assert.deepEqual([g.endorsementStage,g.estado,p.ultimoEndosoId,p.clienteId],['APLICADO','Resuelta','g1',before.clienteId]);
  assert.match(p.historial[0].d,/sin cambios automáticos/);assert.equal(p.historial[0].gestionId,'g1');
});
test('the payment plan endorsement asks the engine to keep the paid receipts',async()=>{
  const a=app('forma_pago',{frecuencia:'Mensual',formaPago:'Mensual',cuotas:10}),r=await a.E.apply('g1',proof);assert.equal(r.ok,true,JSON.stringify(r));
  assert.equal(a.updates.length,1);assert.equal(a.updates[0][1].correctPlanWithPayments,true);assert.match(a.updates[0][1].motivo,/END-9/);
});
