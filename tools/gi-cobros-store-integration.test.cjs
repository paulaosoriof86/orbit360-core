'use strict';
// Production reader, operational facade, membership bridge and access engine.
// Identity and protected page transport are local fixtures, never LIVE evidence.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
async function boot(pais,role,extra={}){
 const member={uid:'fixture',tenantId:'synthetic-tenant',productReadOnly:true,countries:[pais],roles:[role],activeRole:role,status:'active',defaultRole:role,modulesExtra:['cobros','clientes','polizas','cliente360'],dataScopes:{default:'all'}};
 const auth={currentUser:{uid:member.uid}};
 const Orbit={auth:{productUser:member},session:{rol:()=>member.activeRole,rolesAsignados:()=>member.roles},
  domainConfig:{peekReadOnly:()=>({roleScopes:{[role]:'all'}})},pais,
  productRuntimeBrowserProvidersP0:{initialize:async()=>({auth}),callFunction:()=>assert.fail('unexpected write'),browserFirestoreWriteAuthorized:false,serverWriteTransport:'firebase-functions',noFallback:true}};
 const sandbox=vm.createContext({window:{Orbit,location:{hash:'#/cobros'},__ORBIT360_PRODUCT_PUBLIC_CONFIG__:{requiredCollections:['cobros','polizas','clientes','recibosEsperados']}},Orbit,console,setTimeout,clearTimeout,location:{hostname:'synthetic.invalid'}});
 const load=p=>vm.runInContext(fs.readFileSync(path.resolve(__dirname,'../orbit360-platform',p),'utf8'),sandbox,{filename:p});
 for(const p of ['core/tenant-canonical-paths-contract-p0.js','core/product-membership-access-bridge-p0.js','core/product-role-taxonomy-p0.js','core/membership-multirol-contract-p0.js','core/membership-multirol-effective-p0.js','core/tenant-access-policy-contract-p0.js','core/tenant-access-policy-effective-p0.js','core/tenant-access-policy-product-p0.js','core/product-query-planner-contract-p0.js','core/access-scope.js','data/store-firestore-product-readonly-p0.js','core/product-hydration-required-optional-p0.js','data/store-firestore-product-operational-p0.js'])load(p);
 const data={tenantId:member.tenantId,pais,moneda:pais==='GT'?'GTQ':'COP',clienteId:'cl',polizaId:'pol',monto:150};
 const rows={clientes:{...data,id:'cl'},polizas:{...data,id:'pol'},cobros:{...data,id:'c',reciboId:'r',estado:'Pagado'},recibosEsperados:{...data,id:'r',primaTotal:150,neta:130,iva:20,...extra}};
 const read=Orbit.createFirestoreProductReadOnlyStoreP0({protectedReadPage:async q=>{
   assert.equal(q.activeRole,role);assert.equal(q.country,pais);assert.equal(q.tenantId,data.tenantId);
   return {ok:true,serverScoped:true,collection:q.collection,country:pais,rows:rows[q.collection]?[rows[q.collection]]:[]};
 }},{tenantId:data.tenantId,membership:member,collections:Object.keys(rows),protectedReadCandidate:true,authoritativeFirstReadRequired:true,queryPlanner:k=>Orbit.tenantAccessPolicyProductP0.queryConstraints(k,member,{tenantId:member.tenantId})});
 assert.equal(read._attachSnapshots(),true);
 await new Promise(resolve=>setImmediate(resolve));
 read._ensureCollections(Object.keys(rows));await new Promise(resolve=>setImmediate(resolve));
 assert.equal(read._productStatus().ready,true,JSON.stringify(read._productStatus().snapshotErrors));
 Orbit.productOperationalWriteP0.install(read);
 return {get:()=>Orbit.store.confirmedCobroDetail('c'),auth,member,Orbit,read,load,sandbox};
}
for(const role of ['Operativo','Admin'])for(const country of ['GT','CO']){
 test(role+' '+country+' durable receipt then revoke',async()=>{
   const t=await boot(country,role), a=await t.get();
   assert.equal(a?.receipt?.id,'r');assert.equal(a.receipt.pais,country);
   assert.equal(a.receipt.moneda,country==='GT'?'GTQ':'COP');
   assert.deepEqual(await t.get(),a);
   t.member.modulesRestricted=['cobros'];assert.equal(await t.get(),null);
 });
}
for(const [label,change] of Object.entries({session:t=>t.auth.currentUser=null,uid:t=>t.auth.currentUser.uid='another',assigned:t=>t.member.roles=[],tenant:t=>t.member.tenantId='other',country:t=>t.member.countries=['CO'],selection:t=>t.Orbit.pais='CO',detach:t=>t.read._detachSnapshots()})){
 test(label+' denied',async()=>{const t=await boot('GT','Operativo');change(t);assert.equal(await t.get(),null)});
}

for(const pais of ['GT','CO'])for(const wrong of [false,true]){
 test('store to drawer '+pais+' currency mismatch '+wrong,async()=>{
 const {Orbit,load,sandbox,auth}=await boot(pais,'Operativo',wrong?{moneda:'USD'}:{});
 const noWrite=()=>assert.fail('unexpected financial operation');
 const nodes=new Map();
 class Element{
  constructor(){this.style={};this.children=new Map();}
  set innerHTML(value){this.html=value;for(const m of value.matchAll(/\bid="([^"]+)"/g))this.children.set('#'+m[1],{addEventListener(){}});}
  get innerHTML(){return this.html||'';}
  querySelector(sel){return this.children.get(sel)||null;}
  addEventListener(){}
  remove(){nodes.delete(this.id);}
 }
 const document={getElementById:id=>nodes.get(id)||null,createElement:()=>new Element(),body:{appendChild:node=>nodes.set(node.id,node)}};
 sandbox.document=document;
 Object.assign(Orbit,{modules:{},ui:{finiteNumber:v=>Number.isFinite(v)?v:null,esc:String,text:String,fmtDate:String,toast:()=>{}},
   q:{aseguradora:()=>null,asesor:()=>null},kit:{},reconciliationDomain:{applyPayment:noWrite,reconcilePayment:noWrite}});
 load('modules/cobros.js');
 const before=JSON.stringify(Orbit.store.get('cobros','c'));
 await Orbit.modules.cobros.detalle('c');
 const html=nodes.get('cob-det')?.innerHTML;
 assert.ok(html);
 assert.equal(html.includes(pais==='GT'?'Q 130.00':'$ 130'),!wrong);
 assert.equal(html.includes('No informado'),true);
 assert.equal(JSON.stringify(Orbit.store.get('cobros','c')),before);
 auth.currentUser=null;
 await Orbit.modules.cobros.detalle('c');
 assert.equal(nodes.has('cob-det'),false);
 });
}
