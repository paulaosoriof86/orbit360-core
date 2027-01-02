'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm');
const read=p=>require('node:fs').readFileSync(require('node:path').resolve(__dirname,'..',p),'utf8');
function fixture(preview=false){
 const map=new Map(), base='tenants/test/', key=base+'config/catalogs', target=preview?base+'previewUatConfig/catalogs':key;
 const member={status:'active',activeRole:'Admin'};
 map.set(base+'members/user',member);
 map.set(key,{planes:['Original'],productos:['Producto']});
 const ref=path=>({path,doc:x=>ref(path+'/'+x),collection:x=>ref(path+'/'+x),get:async()=>({exists:map.has(path),data:()=>structuredClone(map.get(path))})});
 const db={collection:ref,runTransaction:async fn=>{
   const staged=[];
   const out=await fn({get:r=>r.get(),set:(r,v)=>staged.push([r.path,structuredClone(v)])});
   for(const [p,v] of staged)map.set(p,v);return out;
 }};
 const api={};
 class HttpsError extends Error{constructor(code,msg){super(msg);this.code=code}}
 const stub={
   'firebase-admin/app':{getApps:()=>[{}]},
   'firebase-admin/firestore':{getFirestore:()=>db,FieldValue:{serverTimestamp:()=>123}},
   'firebase-functions/v2/https':{HttpsError,onCall:(_,fn)=>fn},
   './product-active-role-contract':{resolveProductActiveRole:m=>({activeRole:m.activeRole})}
 };
 vm.runInNewContext(read('functions/tenant-domain-config.js'),{exports:api,process:{env:{}},require:n=>stub[n]||require(n),__dirname});
 const server=preview?api.orbit360TenantDomainConfigPreview:api.orbit360TenantDomainConfig;
 const call=data=>server({auth:{uid:'user'},data:{tenantId:'test',domain:'catalogs',reason:'prueba sintética',...data}});
 const client=()=>{
   const env={location:{hostname:preview?'test--channel.invalid':'test.invalid'},document:{dispatchEvent(){}},dispatchEvent(){},CustomEvent:class{},__ORBIT360_PRODUCT_PUBLIC_CONFIG__:{tenantHint:'test'},Orbit:{productRuntimeBrowserProvidersP0:{callFunction:(name,payload)=>{
     assert.equal(name,'orbit360TenantDomainConfig'+(preview?'Preview':''));
     return call(payload);
   }}}};env.window=env;
   const src=read('orbit360-platform/core/config.js');
   vm.createContext(env);vm.runInContext(src.slice(src.indexOf('Orbit.cat ='),src.indexOf('/* Canonical insurer source registry')),env);
   vm.runInContext(read('orbit360-platform/core/tenant-domain-config-client.js'),env);return env.Orbit;
 };
 return {map,key,target,member,client,call};
}
for(const preview of [false,true]){
 test('catalog round trip, reload, scope '+preview,async()=>{
   const f=fixture(preview),a=f.client();await a.cat.ensure();
   await a.cat.saveDurable({...a.cat.all(),planes:['Vida A','Vida B']},'Planes comerciales');
   const b=f.client();await b.cat.ensure();
   assert.deepEqual([...b.cat.get('planes')],['Vida A','Vida B']);
   assert.deepEqual([...b.cat.get('productos')],['Producto']);
   if(preview)assert.deepEqual(f.map.get(f.key).planes,['Original']);
   assert.equal([...f.map.keys()].filter(k=>k.includes('Events/')).length,1);
 });
 test('stale second editor rejected '+preview,async()=>{
   const f=fixture(preview),a=f.client(),b=f.client();await a.cat.ensure();await b.cat.ensure();
   await a.cat.saveDurable({...a.cat.all(),planes:['Primero']},'Primer ajuste');
   await assert.rejects(()=>b.cat.saveDurable({...b.cat.all(),planes:['Segundo']},'Segundo ajuste'),{code:'aborted'});
   assert.deepEqual(f.map.get(f.target).planes,['Primero']);
   await b.cat.ensure(true);assert.deepEqual([...b.cat.get('planes')],['Primero']);
 });
 test('older writer omitting plans preserves them '+preview,async()=>{
   const f=fixture(preview);await f.call({action:'save',config:{productos:['Producto']}});
   assert.deepEqual(f.map.get(f.target).planes,['Original']);
 });
 test('advisor cannot change plans '+preview,async()=>{
   const f=fixture(preview);f.member.activeRole='Asesor';
   await assert.rejects(()=>f.call({action:'save',config:{planes:[]},expectedPlans:['Original']}),{code:'permission-denied'});
   assert.equal(f.map.size,2);
 });
}
test('reject duplicates and bad types',async()=>{
 const f=fixture();for(const planes of [['a','a'],[{}],null,[''],['X'.repeat(161)]]){
   await assert.rejects(()=>f.call({action:'save',config:{planes},expectedPlans:['Original']}),{code:'invalid-argument'});
 }assert.equal(f.map.size,2);
});
test('do not report success on missing readback',async()=>{
 const f=fixture(),a=f.client();await a.cat.ensure();
 const provider=a.productRuntimeBrowserProvidersP0,orig=provider.callFunction;
 provider.callFunction=(name,p)=>p.action==='get'?{ok:true,config:{}}:orig(name,p);
 await assert.rejects(()=>a.cat.saveDurable({...a.cat.all(),planes:['Plan']},'Prueba de lectura'),/READBACK/);
 assert.deepEqual([...a.cat.get('planes')],['Original']);
});
