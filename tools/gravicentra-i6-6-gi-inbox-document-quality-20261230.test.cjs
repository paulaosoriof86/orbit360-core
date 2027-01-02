'use strict';
// Local, synthetic and offline. Native authentication and deployment are separate gates.
const assert=require('node:assert/strict');
// The official source image has no browser: install the same pinned one that the role QA uses, outside the checkout.
// The checks always run; if the browser cannot be installed, this test fails.
const {chromium}=(()=>{
 try{return require('playwright');}catch(e){if(e.code!=='MODULE_NOT_FOUND')throw e;}
 const {execFileSync}=require('node:child_process'),path=require('node:path');
 const cwd=require('node:fs').mkdtempSync(path.join(require('node:os').tmpdir(),'gi-inbox-browser-'));
 const run=(...a)=>execFileSync(a[0],a.slice(1),{cwd,stdio:'inherit'});
 run('npm','install','--no-save','--package-lock=false','--ignore-scripts','--no-audit','--no-fund','playwright@1.55.0');
 run(process.execPath,'node_modules/playwright/cli.js','install','--with-deps','chromium');
 return require(path.join(cwd,'node_modules/playwright'));
})();
const root=require('node:path').resolve(__dirname,'../orbit360-platform');
const read=p=>require('node:fs').readFileSync(root+'/'+p,'utf8');
const index=read('index.html'), start=index.indexOf("var bell=document.getElementById('ops-inbox-bell')");
assert(start>0);
const script=index.slice(index.lastIndexOf('(function(){',start),index.indexOf('    })();',index.indexOf('setInterval(',start))+9);
(async()=>{
 const browser=await chromium.launch(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{});
 try{
  for(const width of [390,1366]){
   const page=await browser.newPage({viewport:{width,height:810},offline:true});
   page.setDefaultTimeout(2500);
   const errors=[];page.on('pageerror',e=>errors.push(e.message));
   await page.setContent('<button id="ops-inbox-bell"><span id="ops-inbox-count"></span></button><main></main>');
   await page.addStyleTag({content:read('styles/infra.css')});
   await page.evaluate(()=>{
    window.__ORBIT360_PRODUCT_PUBLIC_CONFIG__={tenantHint:'test'};
    window.notices=[{eventId:'known',entityId:'a',entityType:'negocios',targetSurface:'ops',title:'Petición sintética'},
      {eventId:'done',entityId:'b',entityType:'negocios',globalResolved:true}];
    window.esc=v=>{let e=document.createElement('span');e.textContent=String(v??'');return e.innerHTML.replaceAll('"','&quot;');};
    window.writes=[];window.client={id:'test',nombre:'Prueba',pais:'GT',moneda:'GTQ',calidad:{estado:'pendiente'},telefono:'REQUIERE_VALIDACION'};
    window.Orbit={modules:{},auth:{productUser:{uid:'A'}},route:{key:'ops'},session:{rol:()=> 'Operativo'},pais:'GT',
      productRuntimeBrowserProvidersP0:{callFunction:async()=>({ok:true,notices})},
      access:{canView:()=>true,dataScope:()=>'all'},store:{get:(k,id)=>k==='clientes'?client:null,on:()=>()=>{},all:()=>[],
        updateDurable:async(k,id,data)=>{writes.push(data);if(!window.discard)Object.assign(client,data);}},
      ui:{esc,toast:s=>window.msg=s,text:(v,d)=>v||d,daysFromNow:()=>null,finiteNumber:Number,avatar:()=>'',moneyShort:()=>''},
      q:{monedaPais:()=> 'GTQ'},cat:{get:()=>[]},kit:{},ia:{disponible:()=>false}};
    window.bell=document.querySelector('#ops-inbox-bell');
    window.ev=name=>document.dispatchEvent(new CustomEvent(name));
    window.drawer=()=>document.getElementById('ops-inbox-drawer');
    window.input=v=>{document.querySelector('#qi-motivo').value=v;document.querySelector('#qi-ok').click();};
   });
   for(const p of ['core/ciclo.js','modules/calidad.js','core/importa.js'])await page.addScriptTag({content:read(p)});
   await page.addScriptTag({content:script});
   let checks=0;
   const check=async fn=>{if(errors.length)throw Error(errors.join());assert.equal(await page.evaluate(fn),true,fn.toString());checks++;};
   await page.evaluate(()=>bell.click());
   if(errors.length)throw Error(errors.join());
   await page.waitForFunction(()=>document.querySelector('.inbox-active-count b'));
   await check(()=>drawer().querySelector('.imp-head .inbox-active-count b').textContent==='1');
   await check(()=>drawer().querySelector('.imp-head').scrollWidth<=drawer().querySelector('.imp-head').clientWidth+1);
   await check(()=>{
     window.make=(id,eventId,ts)=>({id,nombre:id,etapa:'cotizando',pais:'GT',comentarios:[{tipo:'Respuesta del asesor',ts,eventId}]});
     window.rows=[make('x','absent','1'),make('b','done','2'),make('a','known','3')];
     const ranks=Orbit.ciclo.actionQueueRanks('ops',[...rows,rows[2]]);
     return Object.keys(ranks).length===1 && ranks.a===1;
   });
   await check(()=>Orbit.ciclo.cardNegocio(rows[1],{board:'ops'}).includes('Resuelta para todos'));
   await check(()=>Orbit.ciclo.cardNegocio(rows[0],{board:'ops'}).includes('Pendiente de confirmar'));
   await check(()=>Orbit.ciclo.cardNegocio(rows[2],{board:'ops',actionRank:1}).includes('Acción requerida · #1'));
   await check(()=>!Object.keys(Orbit.ciclo.actionQueueRanks('leads',rows)).length);
   await check(async()=>{
     window.calls=0;
     Orbit.productRuntimeBrowserProvidersP0.callFunction=async(name,args)=>{
       if(!args.action)return {notices};
       calls++;return new Promise(r=>{window.finishUpdate=()=>{notices[0].acknowledged=true;r({ok:true,noticeId:args.noticeId,acknowledged:true});};});
     };
     const b=drawer().querySelector('[data-inbox-ack="known"]');
     b.click();b.click();
     return calls===1 && b.disabled && b.getAttribute('aria-busy')==='true' && b.textContent.includes('Reconociendo');
   });
   await check(async()=>{finishUpdate();await new Promise(r=>setTimeout(r,20));
     return Orbit.sharedInboxState.lookup('known').known && !Orbit.sharedInboxState.lookup('known').globalResolved &&
       drawer().querySelector('[data-inbox-ack="known"]').disabled && drawer().querySelector('.inbox-active-count b').textContent==='1';
   });
   await check(async()=>{
     Orbit.productRuntimeBrowserProvidersP0.callFunction=async(name,args)=>{
       if(!args.action)return {notices};
       if(args.action==='resolve')notices[0].globalResolved=true;
       if(args.action==='archive')notices[0].archived=true;
       return {ok:true,noticeId:args.noticeId,globalResolved:true,archived:!!notices[0].archived};
     };
     drawer().querySelector('[data-inbox-resolve="known"]').click();
     await new Promise(r=>setTimeout(r,20));
     return Orbit.sharedInboxState.lookup('known').globalResolved && drawer().querySelector('.inbox-active-count b').textContent==='0';
   });
   await check(async()=>{drawer().querySelector('[data-inbox-archive="known"]').click();
     await new Promise(r=>setTimeout(r,20));
     return !drawer().querySelector('[data-inbox-event="known"]')&&Orbit.sharedInboxState.lookup('known').globalResolved;
   });
   await check(()=>{
     Orbit.auth.productUser=null;ev('orbit:session');
     return !drawer().textContent && !drawer().classList.contains('open') && !bell.textContent && !Orbit.sharedInboxState.lookup('known').known;
   });
   await check(async()=>{
     Orbit.auth.productUser={uid:'B'};Orbit.productRuntimeBrowserProvidersP0.callFunction=()=>new Promise(r=>window.finish=r);
     bell.click();ev('orbit:session:blocked');finish({notices});
     await new Promise(r=>setTimeout(r,5));return !drawer().textContent&&!Orbit.sharedInboxState.ready;
   });
   await check(async()=>{
     Orbit.auth.productUser={uid:'C'};Orbit.productRuntimeBrowserProvidersP0.callFunction=async()=>({notices:[]});
     ev('orbit:auth');bell.click();await new Promise(r=>setTimeout(r,5));
     return !drawer().textContent.includes('Petición sintética') && drawer().querySelector('.inbox-active-count b').textContent==='0';
   });
   await check(()=>{Orbit.modules.calidad.editarInline('test',{forceProvenance:true});return !document.querySelector('#qi-pais,#qi-moneda,#qi-telefono')&&!!document.querySelector('#qi-motivo');});
   await check(async()=>{input('Ficha validada');await Promise.resolve();return writes.length===1 && Object.keys(writes[0]).join()==='calidad'&&client.calidad.estado==='pendiente'&&client.calidad.paisProvenance.reason==='Ficha validada';});
   await check(()=>{Orbit.modules.calidad.editarInline('test',{forceProvenance:true});client.pais='CO';input('Origen');return writes.length===1 && msg.includes('cambió');});
   await check(async()=>{client.pais='GT';window.discard=true;Orbit.modules.calidad.editarInline('test',{forceProvenance:true});input('Nuevo motivo');await Promise.resolve();return msg.includes('No fue posible confirmar') && !!document.querySelector('#q-inline');});
   await check(()=>{Orbit.modules.calidad.editarInline('test',{focus:'telefono'});return !!document.querySelector('#qi-telefono')&&!document.querySelector('#qi-pais,#qi-ciudad');});
   await check(()=>{Orbit.importa.open('docs-aseguradora',{modo:'documental'});const d=document.querySelector('#imp-drawer');return d.textContent.includes('Gestión documental')&&!d.textContent.includes('Importación inteligente');});
   const file=async(name,content)=>page.locator('#imp-file').setInputFiles({name,mimeType:'text/plain',buffer:Buffer.from(content)});
   await file('fuente.txt','');
   await page.waitForSelector('#imp-next2',{state:'attached'});
   await check(()=>!document.querySelector('#imp-next2').disabled&&document.querySelector('#imp-drawer').textContent.includes('Sin análisis'));
   await page.evaluate(()=>Orbit.importa.open('docs-aseguradora',{}));
   await file('vacío.txt','   ');
   await page.waitForSelector('#imp-next2',{state:'attached'});
   await check(()=>document.querySelector('#imp-next2').disabled&&!document.querySelector('#imp-drawer').textContent.includes('Análisis completado'));
   await page.evaluate(()=>Orbit.importa.open('docs-aseguradora',{}));
   await file('fuente.txt','Condiciones de prueba versión 1.0');
   await page.waitForSelector('#imp-next2',{state:'attached'});
   await check(()=>!document.querySelector('#imp-next2').disabled&&document.querySelector('#imp-drawer').textContent.includes('Se analizó el contenido'));
   await check(()=>{document.querySelector('#imp-next2').click();return document.querySelector('#imp-finish').textContent==='Guardar en Drive';});
   await page.evaluate(()=>{
     Orbit.store.get=(k,id)=>k==='gestiones'?{id,titulo:'Gestión <div> de prueba',clienteId:'test'}:k==='clientes'?client:null;
     Orbit.assignableAdvisorRoster={list:()=>{window.rosterStarted=true;return Promise.resolve([]);}};
     Orbit.cat.ensure=()=>new Promise((ok,no)=>{window.catalog=ok;window.refuse=no;});
     window.launch=()=>{window.operation=Orbit.ciclo.openGestion('test');};
     window.pending=()=>document.querySelector('#ciclo-modal[data-pending-gestion]');
   });
   await check(()=>{launch();return !!pending() && pending().textContent.includes('Gestión <div>') && window.rosterStarted===true;});
   await check(async()=>{pending().querySelector('button').click();catalog();await operation;return !document.querySelector('#ciclo-modal');});
   await check(async()=>{launch();ev('orbit:pais');catalog();await operation;return !document.querySelector('#ciclo-modal');});
   await check(async()=>{launch();Orbit.access.canView=()=>false;catalog();await operation;return !document.querySelector('#ciclo-modal') && msg.includes('alcance');});
   await check(()=>{launch();return !pending();});
   await check(async()=>{Orbit.access.canView=()=>true;launch();refuse(Error('offline'));await operation;return !pending()&&msg.includes('bloqueada');});
   await check(async()=>{
      const c=Orbit.ciclo;
      Orbit.sharedInboxState={lookup:()=>({known:true,globalResolved:false})};
      const a=make('a','m1','1'),b=make('b','m2','2');
      return c.actionQueueRanks('ops',[a,b]).b===2 && c.actionQueueRanks('ops',[b]).b===1;
   });
   await page.evaluate(()=>{
     Orbit.kit.banner=()=>'';Orbit.cat.status=()=>({hydrated:false});
     Orbit.cat.all=()=>({planes:['Plan de prueba']});
     Orbit.cat.ensure=()=>new Promise(r=>window.hydrated=r);
     document.querySelector('main').id='host';
   });
   await page.addScriptTag({content:read('modules/configuracion.js').replace('return { render, editarPlan','return { hydrateCatalogs, selectCatalog:()=>{tab="catalogos"},render, editarPlan')});
   await check(async()=>{
     const c=Orbit.modules.configuracion;c.selectCatalog();c.hydrateCatalogs(document.querySelector('main'),true);await Promise.resolve();
     const h=document.querySelector('main');h.textContent='Renovaciones';hydrated();await new Promise(r=>setTimeout(r,5));return h.textContent==='Renovaciones';
   });
   await check(async()=>{
     const c=Orbit.modules.configuracion;c.render(document.querySelector('main'));await Promise.resolve();hydrated();
     await new Promise(r=>setTimeout(r,5));return document.querySelector('#cf-cat-planes')?.value==='Plan de prueba';
   });
   assert.deepEqual(errors,[]);console.log(width,checks,'checks passed');await page.close();
  }
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
