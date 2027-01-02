'use strict';
// Browser integration fixture: no live credentials, no business records,
// all network intercepted; real browser, product scripts and native-call contract.
const {test}=require('node:test');const assert=require('node:assert/strict');
const {chromium}=require('playwright');const path=require('node:path'),fs=require('node:fs');
const root=path.resolve(__dirname,'../orbit360-platform'),origin='http://localhost:43271';
const fixture=`<!doctype html><meta charset="utf-8"><div id="host"><div class="page"><h1>IA de Gravicentra</h1></div></div>
<script>
let role='Admin',calls=[],fileRef='drive_fixture_1234567890123456';
let user={uid:'fixture',tenantId:'tenant-fixture',roles:['Admin','Operativo'],countries:['GT'],productReadOnly:true};
let row={id:'insurer_fixture',tenantId:'tenant-fixture',pais:'GT',nombre:'Aseguradora sintética',docs:[],documentos:[{fileId:fileRef,documentRef:fileRef,nombre:'source.csv'}]};
const store={get:(c,id)=>c==='aseguradoras'&&id===row.id?row:null,all:c=>c==='aseguradoras'?[row]:[],_productStatus:()=>({tenantId:user.tenantId,serverConfirmedCollections:['aseguradoras'],snapshotSources:{aseguradoras:'server'},deniedCollections:[],snapshotErrors:{}}),on:()=>()=>{},insert:()=>{throw Error('STORE_WRITE')},update:()=>{throw Error('STORE_WRITE')}};
window.Orbit={route:{key:'ia'},auth:{productUser:user},session:{rol:()=>role},store,access:{can:(m,a)=>a==='edit'?role==='Admin':true,canView:()=>true,scopedStore:()=>store},secureResources:{registerDocumentProvider(){}},productRuntimeBrowserProvidersP0:{callFunction:async(n,p,r)=>{if(n.includes('Status'))return {ok:true,available:true,configured:true};calls.push({n,p,r});if(n.includes('Read'))return {ok:true,code:'BOUND_FILE_REVIEW_ONLY',persistent:false,writeAllowed:false,revision:'1234.000000001',fingerprint:'a'.repeat(64)};if(n.includes('Finalize')){const q=p.officeSourceReview;row.documentos[0].officeSource={tenantId:user.tenantId,pais:'GT',aseguradoraId:row.id,documentId:q.reference.documentId,sourceHash:q.reference.sourceHash,fingerprint:q.confirmation.fingerprint,actorUidHash:'b'.repeat(64),reasonHash:'c'.repeat(64),requestId:q.confirmation.requestId,role:'admin',previousRevision:q.confirmation.revision,estado:'requiere_validacion',habilitadoCotizador:false,habilitadoComparativo:false};return {ok:true,code:'BOUND_SOURCE_CONFIRMED',requestId:q.confirmation.requestId,persistent:true,canonicalReadback:true};}throw Error('UNEXPECTED');}}};
window.__ORBIT360_PRODUCT_PUBLIC_CONFIG__={tenantHint:user.tenantId};
window.routeTo=(r)=>{Orbit.route.key=r;document.querySelector('#host').innerHTML='<div class="page"><h1>'+r+'</h1></div>';document.dispatchEvent(new CustomEvent('orbit:route-ready',{detail:{route:r}}));};
window.switchRole=(r)=>{role=r;document.dispatchEvent(new CustomEvent('orbit:active-role-changed'));};
window.fixtureCalls=()=>calls;
</script><script src="/core/product-drive-document-provider-p0.js"></script><script src="/core/office-document-runtime-p0.js"></script><script>routeTo('ia');</script>`;
test('real Chromium: lazy owners, explicit prepare/confirm, metadata displayed in four consumers; role change removes UI',async()=>{
 const browser=await chromium.launch({...(fs.existsSync('/usr/bin/chromium')?{executablePath:'/usr/bin/chromium'}:{}),headless:true,args:['--no-sandbox']});try{
 const page=await browser.newPage({viewport:{width:390,height:844}});const errors=[],requests=[];
 page.on('pageerror',e=>errors.push(String(e)));page.on('request',r=>requests.push(r.url()));
 await page.route('**/*',async route=>{const u=new URL(route.request().url());if(u.origin!==origin)return route.abort();if(u.pathname==='/')return route.fulfill({contentType:'text/html',body:fixture});
  const p=path.resolve(root,'.'+u.pathname);if(!p.startsWith(root+path.sep)||!fs.existsSync(p))return route.abort();return route.fulfill({contentType:'application/javascript',body:fs.readFileSync(p)});});
 await page.goto(origin+'/');await page.getByLabel('Aseguradora',{exact:true}).selectOption('insurer_fixture');await page.getByLabel('Documento ya vinculado').selectOption('drive_fixture_1234567890123456');
 assert.equal(requests.some(u=>u.includes('document-source-contract-p04.js')),false);
 await page.getByLabel('Copia exacta del documento original').setInputFiles({name:'source.csv',mimeType:'text/csv',buffer:Buffer.from('country,insurerId,policyNumber,receiptId,amount\nGT,insurer_fixture,p1,r1,10\n')});
 await page.getByLabel('Tipo de fuente CSV').selectOption('reported_payments');await page.getByLabel('Motivo de revisión').fill('Revisión sintética');
 await page.getByRole('button',{name:'Verificar archivo vinculado'}).click();await page.getByText(/1 filas verificadas/).waitFor();
 assert.equal((await page.evaluate(()=>fixtureCalls())).length,1);
 await page.getByRole('checkbox').check();await page.getByRole('button',{name:'Confirmar revisión'}).click();await page.getByText(/Marcador confirmado en servidor/).waitFor();
 assert.equal((await page.evaluate(()=>fixtureCalls())).length,2);
 for(const r of ['cotizador','comparativo','ia']){await page.evaluate(r=>routeTo(r),r);await page.getByLabel('Aseguradora',{exact:true}).selectOption('insurer_fixture');await page.getByText(/source.csv · GT · Requiere validación/).waitFor();}
 await page.evaluate(()=>{routeTo('aseguradoras');Orbit.officeDocumentRuntimeP0.mount(document.querySelector('.page'),'aseguradoras','insurer_fixture',true);});
 await page.getByText(/source.csv · GT · Requiere validación/).waitFor();
 await page.evaluate(()=>switchRole('Operativo'));assert.equal(await page.locator('[data-office-source-p0]').count(),0);
 await page.evaluate(()=>routeTo('ia'));await page.getByLabel('Aseguradora',{exact:true}).selectOption('insurer_fixture');assert.equal(await page.getByRole('button',{name:'Confirmar revisión'}).count(),0);
 assert.deepEqual(errors,[]);assert.equal(requests.some(u=>!u.startsWith(origin)),false);
 }finally{await browser.close();}
});
