'use strict';
// A receipt stored without its own country is shown with that of its policy; the
// writer must accept exactly the same receipts and nothing else. In memory only.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const root=path.join(__dirname,'../functions'),T='qa-tenant',U='qa-user',clone=x=>JSON.parse(JSON.stringify(x));
class HttpsError extends Error{constructor(code,message){super(message);this.code=code;}}
function env({role='Operativo',scope='todos',countries=['GT'],advisorId='a1'}={}){
  const rows=new Map(),writes=[],data=(c,id)=>`tenants/${T}/data/${c}/items/${id}`,snap=p=>({id:p.split('/').pop(),exists:rows.has(p),data:()=>clone(rows.get(p)||{})});
  rows.set(`tenants/${T}/members/${U}`,{uid:U,tenantId:T,status:'active',roles:[role],activeRole:role,advisorId,countries,dataScopes:{default:scope}});
  const ref=p=>({p,collection:k=>ref(p+'/'+k),doc:k=>ref(p+'/'+k),get:async()=>snap(p)});
  const db={collection:k=>ref(k),runTransaction:async fn=>{const pending=[];const out=await fn({get:async r=>{assert.equal(pending.length,0,'READ_AFTER_WRITE');return snap(r.p);},set:(r,row,o)=>pending.push([r.p,clone(row),o&&o.merge])});
    for(const [p,row,merge] of pending){rows.set(p,merge?{...rows.get(p),...row}:row);writes.push(p);}return out;}};
  const cache={},stub={'firebase-admin/app':{getApps:()=>[{}],initializeApp:()=>({})},'firebase-admin/firestore':{getFirestore:()=>db,FieldValue:{serverTimestamp:()=>'T'}},'firebase-admin/storage':{getStorage:()=>({})},'firebase-functions/v2/https':{HttpsError,onCall:(_,f)=>f}};
  const load=f=>{if(cache[f])return cache[f].exports;const m=cache[f]={exports:{}};
    vm.runInNewContext(fs.readFileSync(f,'utf8'),{module:m,exports:m.exports,process:{env:{}},Buffer,console,require:id=>id.startsWith('.')?load(path.resolve(path.dirname(f),id.endsWith('.js')?id:id+'.js')):stub[id]||require(id)},{filename:f});return m.exports;};
  const command=load(path.join(root,'product-operational-domain.js')).orbit360ProductOperationalCommand;
  const put=(c,id,row)=>rows.set(data(c,id),{id,tenantId:T,...row}),get=(c,id)=>rows.get(data(c,id));
  put('polizas','p1',{pais:'GT',asesorId:'a1',clienteId:'c1'});
  put('recibosEsperados','r1',{polizaId:'p1',clienteId:'c1',primaTotal:100});put('carteraPrimas','k1',{polizaId:'p1',clienteId:'c1',reciboId:'r1',primaTotal:100});
  // The same three records the receipt form sends.
  const edit=(payload={})=>command({auth:{uid:U,token:{}},data:{tenantId:T,activeRole:role,mutations:[
    {collection:'recibosEsperados',action:'update',id:'r1',payload:{primaTotal:120,...payload}},{collection:'carteraPrimas',action:'update',id:'k1',payload:{primaTotal:120}},
    {collection:'actividades',action:'insert',id:'act1',payload:{pais:'GT',asesorId:'a1',clienteId:'c1',tipo:'recibo'}}]}});
  return {rows,writes,put,get,edit};
}
const denied=async e=>{await assert.rejects(e.edit(),x=>x.code==='permission-denied');assert.equal(e.writes.length,0);assert.equal(e.get('recibosEsperados','r1').primaTotal,100);};
test('an unpaid receipt without its own country is edited with the scope of its policy',async()=>{
  for(const role of ['Operativo','Dirección']){const e=env({role});assert.equal((await e.edit()).canonicalReadback,true);
    assert.equal(e.get('recibosEsperados','r1').primaTotal,120);assert.equal(e.get('carteraPrimas','k1').primaTotal,120);assert.equal(e.get('recibosEsperados','r1').pais,undefined);}
  const own=env({role:'Dirección',scope:'propios'});assert.equal((await own.edit()).canonicalReadback,true);
});
test('the policy never opens what it does not authorize',async()=>{
  await denied(env({countries:['CO']}));
  await denied(env({role:'Dirección',scope:'propios',advisorId:'a2'}));
  for(const change of [e=>e.rows.delete(`tenants/${T}/data/polizas/items/p1`),e=>e.put('polizas','p1',{asesorId:'a1',clienteId:'c1'}),
    e=>e.put('polizas','p1',{tenantId:'other',pais:'GT',asesorId:'a1',clienteId:'c1'}),e=>e.put('polizas','p1',{pais:'GT',asesorId:'a1',clienteId:'c9'}),
    e=>e.put('recibosEsperados','r1',{polizaId:'p1',clienteId:'c1',primaTotal:100,pais:'CO'}),e=>e.put('recibosEsperados','r1',{clienteId:'c1',primaTotal:100})]){const e=env();change(e);await denied(e);}
  const moved=env();await assert.rejects(moved.edit({pais:'CO'}),x=>x.code==='permission-denied');assert.equal(moved.writes.length,0);
});
test('an inferred payment never counts as money collected in a month',()=>{
  const src=fs.readFileSync(path.join(__dirname,'../orbit360-platform/core/queries.js'),'utf8'),a=src.indexOf('  // An inference settles'),b=src.indexOf('  function paymentOriginKind('),c=src.indexOf('  function receiptHasAppliedPayment('),d=src.indexOf('  // The stored visual label'),x=src.indexOf('  function paymentBusinessDate('),y=src.indexOf('  function produccionMesPorMoneda(');
  assert.ok(a>0&&b>a&&c>b&&d>c&&x>d&&y>x);
  const q={textNorm:v=>String(v||'').toLowerCase().trim()};vm.runInNewContext(src.slice(a,b)+src.slice(c,d)+src.slice(x,y)+'\nthis.f={confirmedCobro,receiptHasAppliedPayment,paymentBusinessDate};',q);
  for(const row of [{estado:'Pagado',paymentState:'PAID_INFERRED'},{estado:'Pagado',applicationState:'APPLIED_INFERRED'},{estado:'Pagado',directOrInferred:'INFERRED'},{estado:'Pagado',estadoOperativo:'pago_inferido'}]){assert.equal(q.f.confirmedCobro(row),false);assert.equal(q.f.receiptHasAppliedPayment(row),false);}
  assert.equal(q.f.confirmedCobro({estado:'Pagado',fechaPago:'2027-01-02'}),true);
  assert.equal(q.f.paymentBusinessDate({inferredEffectiveDate:'2027-01-02'}),'');assert.equal(q.f.paymentBusinessDate({paidDate:'2027-01-02'}),'2027-01-02');
});
