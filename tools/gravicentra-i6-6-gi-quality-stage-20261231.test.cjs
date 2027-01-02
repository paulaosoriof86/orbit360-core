'use strict';
const {chromium}=require('playwright'),assert=require('node:assert/strict');
const read=p=>require('node:fs').readFileSync(require('node:path').join(__dirname,'../orbit360-platform',p),'utf8');
(async()=>{
 const b=await chromium.launch(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{});
 try{
 for(const width of [390,1366]){
 const page=await b.newPage({viewport:{width,height:860},offline:true});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 page.setDefaultTimeout(2000);
 await page.setContent('<main id="host"></main>');
 for(const style of ['tokens','base','infra','v1197-empalme'])await page.addStyleTag({content:read('styles/'+style+'.css')});
 await page.evaluate(()=>{
   const clients=[{id:'a',nombre:"D'Ávila",telefono:'2211-0000',email:'fixture@example.invalid',pais:'GT',asesorId:'a'},
     {id:'b',nombre:'Luz',whatsapp:'310 555 0000',pais:'CO',asesorId:'b'},
     {id:'c',nombre:'Otro',whatsapp:'12',pais:'GT'}];
   window.deal={id:'n',etapa:'perdido',bitacora:[],pais:'GT'};
   window.Orbit={modules:{},route:{key:'calidad'},auth:{productUser:{uid:'fixture'}},pais:'TODOS',
    session:{rol:()=>'Operativo'},access:{dataScope:()=>'all'},
    ui:{esc:v=>{const span=document.createElement('span');span.textContent=String(v??'');return span.innerHTML.replaceAll('"','&quot;')},avatar:()=>'',toast:()=>{}},
    q:{asesor:()=>null},store:{all:k=>k==='clientes'?clients:[],
      get:(k,id)=>k==='clientes'?clients.find(c=>c.id===id):k==='negocios'?window.deal:k==='asesores'?{nombre:id==='a'?'María':'Esteban'}:null}};
 });
 for(const file of ['core/config','core/crmkit','core/ciclo','modules/calidad'])await page.addScriptTag({content:read(file+'.js')});
 const check=async(label,fn)=>{assert.equal(await page.evaluate(fn),true,label+' '+width);console.log(width,label)};
 await page.evaluate(()=>Orbit.modules.calidad.render(document.querySelector('main')));
 await check('explicit WhatsApp only',()=>document.querySelectorAll('a[href*="wa.me"]').length===1&&document.querySelector('a[href*="wa.me"]').href.startsWith('https://wa.me/573105550000?'));
 await check('no false confirmation',()=>!document.querySelector('main').innerText.includes('WhatsApp disponible'));
 await check('action dimensions',()=>[...document.querySelectorAll('.quality-actions .btn')].every(b=>b.offsetWidth>0 && b.offsetHeight>0 && b.scrollWidth<=b.clientWidth+1));
 await check('search in toolbar',()=>{
  const s=document.querySelector('#q-search').getBoundingClientRect(),t=document.querySelector('.quality-toolbar').getBoundingClientRect();
  return s.width>75&&s.height>0&&s.top>=t.top&&s.bottom<=t.bottom&&s.left>=0&&s.right<=innerWidth;
 });
 await check('all actions reachable',()=>{
  const scroll=document.querySelector('.quality-main-scroll'),bounds=scroll.getBoundingClientRect();
  scroll.scrollLeft=scroll.scrollWidth;
  const ok=[...scroll.querySelectorAll('.quality-actions .btn')].every(el=>{
   const r=el.getBoundingClientRect();return r.left>=bounds.left-1&&r.right<=Math.min(bounds.right,innerWidth)+1;
  });
  scroll.scrollLeft=0;return ok;
 });
 await check('scroll or fit',()=>{const s=document.querySelector('.quality-main-scroll');s.scrollLeft=s.scrollWidth;return s.scrollWidth<=s.clientWidth+1||s.scrollLeft>0});
 for(const query of ['maria','22110000','guatemala']){
   await page.fill('#q-search',query);
   await page.waitForFunction(v=>document.querySelectorAll('tr[data-quality-country]').length===v,query==='guatemala'?2:1);
   await page.waitForTimeout(210);
   await check('search '+query,()=>document.activeElement?.id==='q-search'&&document.querySelector('tbody').innerText.includes("D'Ávila"));
 }
 await page.click('#q-reset');
 await check('reset',()=>document.querySelectorAll('tr[data-quality-country]').length===3&&!document.querySelector('#q-search').value);
 await page.click('[data-quality-mail]');
 await check('draft only',()=>window.__orbitCompose.vinculo.label==="D'Ávila"&&location.hash==='#/correo');
 await page.fill('#q-search','absent');
 await page.evaluate(()=>{Orbit.route.key='ops';document.querySelector('main').textContent='Operaciones'});
 await page.waitForTimeout(240);
 await check('late search',()=>document.querySelector('main').textContent==='Operaciones');
 await page.evaluate(()=>{Orbit.auth.productUser.uid='other';Orbit.route.key='calidad';Orbit.modules.calidad.render(document.querySelector('main'))});
 await check('scope reset',()=>document.querySelector('#q-search').value==='');
 const action=read('modules/cobros.js').match(/bannerFor\('cobros', `([^`]+)`/)[1];
 await page.evaluate(a=>document.querySelector('main').innerHTML='<div class="page" data-cobros-core-ready="1">'+Orbit.kit.bannerFor('cobros',a)+'</div>',action);
 await check('collections heading',()=>{const h=document.querySelector('.mod-band'),r=h.getBoundingClientRect(),a=h.querySelector('h2').getBoundingClientRect(),b=h.querySelector('button').getBoundingClientRect();
 return h.innerText.includes('Cartera y conciliación')&&h.textContent.includes('Antigüedad de saldos')&&h.scrollWidth<=h.clientWidth+1&&r.right<=innerWidth+1&&(a.right<=b.left||a.bottom<=b.top)});
 await check('concurrent reactivation',async()=>{
   let calls=0,release;
   Orbit.store.updateDurable=async(k,id,p)=>{calls++;await new Promise(resolve=>release=resolve);Object.assign(deal,p)};
   const pending=Orbit.ciclo.setEtapa('n','contactado');
   const rejected=await Orbit.ciclo.perder('n','test').catch(e=>e.message);
   const untouched=deal.bitacora.length===0;release();const after=await pending;
   return untouched&&calls===1&&rejected==='OPS_BUSINESS_IN_FLIGHT'&&after.id==='n'&&after.bitacora.length===1&&after.etapa==='contactado';
 });
 await check('missing readback',async()=>{
   Orbit.store.updateDurable=async()=>{};
   return (await Orbit.ciclo.perder('n','test').catch(e=>e.message))==='OPS_BUSINESS_READBACK_REQUIRED'&&deal.bitacora.length===1;
 });
 await check('archive rejection',async()=>{
   Orbit.store.updateDurable=async()=>{throw Error('DENIED')};
   return (await Orbit.ciclo.archivar('n').catch(e=>e.message))==='DENIED'&&!deal.archivado&&deal.bitacora.length===1;
 });
 await check('impossible date',async()=>{
   const inputs=['F','2027-02-29','2027-03-01'];Orbit.ui.prompt=async()=>inputs.shift();
   return (await Orbit.ciclo.emitir('n').catch(e=>e.message))==='EMISSION_POLICY_DATA_REQUIRED';
 });
 await check('stale confirmation',async()=>{
   const inputs=['F','2028-02-29','2028-03-01'];Orbit.ui.prompt=async()=>{deal.actualizado='changed';return inputs.shift()};
   return (await Orbit.ciclo.emitir('n').catch(e=>e.message))==='OPS_BUSINESS_CHANGED';
 });
 await check('persisted loss and no repeat',async()=>{
   let calls=0;Orbit.store.updateDurable=async(k,id,p)=>{calls++;Object.assign(deal,p)};
   await Orbit.ciclo.perder('n','Precio');await Orbit.ciclo.perder('n','Precio');
   return calls===1&&deal.bitacora.length===2&&deal.motivoPerdido==='Precio';
 });
 for(const name of ['ops','leads']){
  await page.addScriptTag({content:read('modules/'+name+'.js')});
  const checks=await page.evaluate(async name=>{
    const listeners=new Set(), next=new Set(), el=document.querySelector('main');
    Orbit.route.key=name;Orbit.pais='TODOS';
    const adapter=(set,ready)=>({get:()=>null,on:f=>{set.add(f);return ()=>set.delete(f)},all:k=>k==='gestiones'?[{id:'g',titulo:'Registro real confirmado',lista:'Gestión',pais:'GT'}]:[],
      _productStatus:()=>({serverConfirmedCollections:ready?['negocios','gestiones']:[]})});
    Orbit.store=adapter(listeners,false);
    Orbit.cat={get:k=>k==='opsListas'?[{kind:'gestion',nombre:'Gestión'}]:[]};
    Orbit.access.canView=()=>true;Orbit.ui.moneyShort=()=>'';Orbit.ui.finiteNumber=Number;
    Orbit.q.norm=()=>0;Orbit.q.monedaPais=()=>'';
    Orbit.ciclo.cardGestion=g=>g.titulo;
    Orbit.modules[name].render(el);
    const pending=el.innerText.includes('Cargando')&&!el.innerText.includes('Registro real confirmado');
    const stale=[...listeners][0];Orbit.store=adapter(next,true);
    document.dispatchEvent(new Event('orbit:session'));
    await Promise.resolve();
    const ready=name==='ops'?el.innerText.includes('Registro real confirmado'):!!el.querySelector('#ld-recover');
    el.textContent='unchanged';stale();
    const detached=el.textContent==='unchanged';
    next.forEach(f=>f());
    return [pending,ready,detached,listeners.size,next.size,el.textContent!=='unchanged'];
  },name);
  assert.deepEqual(checks,[true,true,true,0,1,true],name+' session '+JSON.stringify(checks));
  console.log(width,name,'store handoff');
 }
 assert.deepEqual(errors,[]);await page.close();
 }
 }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
