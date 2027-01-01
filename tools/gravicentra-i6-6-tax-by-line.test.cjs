'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),Module=require('node:module');
const root=path.resolve(__dirname,'..'),read=f=>fs.readFileSync(path.join(root,f),'utf8'),plain=v=>JSON.parse(JSON.stringify(v));
function app(config){
  const w={console,setTimeout,clearTimeout,document:{addEventListener(){},dispatchEvent(){},documentElement:{dataset:{}}},localStorage:{getItem:()=>null,setItem(){}},CustomEvent:function(){},addEventListener(){},dispatchEvent(){},location:{hostname:'x',hash:''}};
  w.window=w;vm.createContext(w);vm.runInContext(read('orbit360-platform/core/config.js'),w);vm.runInContext(read('orbit360-platform/core/primas.js'),w);
  const db={clientes:[{id:'c1',pais:'CO',asesorId:'a1',nombre:'QA'}],polizas:[],recibosEsperados:[],cobros:[],carteraPrimas:[]};
  w.Orbit.store={all:c=>db[c]||[],get:(c,i)=>(db[c]||[]).find(r=>r.id===i)||null,where:(c,f)=>(db[c]||[]).filter(f)};
  if(config)w.Orbit.domainConfig={ensure:async()=>({config,source:'protected'}),save:async(_,c)=>({ok:true,config:c})};
  vm.runInContext(read('orbit360-platform/core/policy-receipts-engine.js'),w);return w.Orbit;
}
const row=x=>({clienteId:'c1',pais:'CO',moneda:'COP',primaNeta:100000,frecuencia:'Contado',vigenciaInicio:'2027-01-01',vigenciaFin:'2028-01-01',...x});
test('life in Colombia has no tax; other lines and Guatemala keep theirs',()=>{
  const O=app(),rate=(p,r)=>O.primas.cfgPais(p,r).iva;
  assert.deepEqual([rate('CO','Vida'),rate('CO',' vida '),rate('CO','Automóviles'),rate('CO'),rate('GT','Vida'),rate('CO','Salud')],[0,0,19,19,12,19]);
  const E=O.policyReceipts||O.policyReceiptsEngine;assert.ok(E);
  const life=E.preparePolicy(row({ramo:'Vida'}),null,'op'),auto=E.preparePolicy(row({ramo:'Automóviles'}),null,'op');
  assert.deepEqual([life.ivaMonto,life.primaTotal],[0,100000]);assert.deepEqual([auto.ivaMonto,auto.primaTotal],[19000,119000]);
});
test('a registered policy and a documented rate are not re-rated',()=>{
  const O=app(),E=O.policyReceipts||O.policyReceiptsEngine;
  const stored=row({id:'p1',ramo:'Vida',ivaPct:19,ivaMonto:19000,primaTotal:119000});
  assert.equal(E.preparePolicy({...stored,conducto:'x'},stored,'op').primaTotal,119000);
  assert.equal(E.preparePolicy(row({ramo:'Vida',ivaMonto:19000}),null,'op').ivaMonto,19000);
  assert.equal(E.preparePolicy(row({ramo:'Vida',ivaPct:5}),null,'op').ivaMonto,5000);
});
test('the list is the tenant configuration',async()=>{
  const O=app();const next=O.cat.all();next.ramosSinIva={GT:[],CO:['Salud']};
  const P=app(next);await P.cat.ensure();assert.deepEqual([P.primas.cfgPais('CO','Vida').iva,P.primas.cfgPais('CO','Salud').iva],[19,0]);
});
test('the server keeps only known lines of business and defaults a configuration saved before the list existed',()=>{
  const original=Module._load;class HttpsError extends Error{}
  Module._load=(id,...rest)=>id==='firebase-functions/v2/https'?{onCall:(_,f)=>f,HttpsError}:id.startsWith('firebase-admin/app')?{getApps:()=>[1],initializeApp(){}}:id.startsWith('firebase-admin/firestore')?{getFirestore:()=>({}),FieldValue:{}}:original(id,...rest);
  let t;try{t=require('../functions/tenant-domain-config').__tenantDomainConfig;}finally{Module._load=original;}
  assert.deepEqual(plain(t.validateCatalogs({}).ramosSinIva),{GT:[],CO:['Vida']});
  assert.deepEqual(plain(t.validateCatalogs({ramosSinIva:{GT:['Vida','Inventado'],CO:[]}}).ramosSinIva),{GT:['Vida'],CO:[]});
});
