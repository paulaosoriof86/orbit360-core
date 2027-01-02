// Synthetic browser regression only. No products, providers or network connections.
const {chromium}=require('playwright');
const fs=require('node:fs'), path=require('node:path'), assert=require('node:assert/strict');
const read=p=>fs.readFileSync(path.join(__dirname,'../orbit360-platform',p+'.js'),'utf8');
(async()=>{
  const browser=await chromium.launch(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{});
  try {
    for(const width of [390,1366]){
      const page=await browser.newPage({viewport:{width,height:790},offline:true});
      const errors=[];
      page.on('pageerror',e=>errors.push(e.message));
      await page.setContent('<main></main>');
      await page.evaluate(()=>{
        window.rows={gestiones:[{id:'test',titulo:'Lectura confirmada',lista:'Gestión',pais:'GT',asesorId:'a'}],
          negocios:[{id:'lost',nombre:'<img src=x>',pais:'GT',asesorId:'a',etapa:'perdido',motivoPerdido:'Precio',actualizado:'2026-12-01'},
            {id:'co',nombre:'Otra',pais:'CO',asesorId:'b',etapa:'perdido',motivoPerdido:'Plazo',actualizado:'2026-12-12'},
            {id:'deny',nombre:'Oculto',pais:'GT',asesorId:'b',etapa:'perdido'},
            {id:'arch',archivado:true,etapa:'perdido',pais:'GT'},
            {id:'active',etapa:'contactado',pais:'GT'}]};
        window.statusGI={serverConfirmedCollections:['negocios']};
        window.callbacks=new Set();window.fired=()=>callbacks.forEach(cb=>cb());
        window.writes=[];window.visible=true;
        window.Orbit={modules:{},route:{key:'ops'},pais:'TODOS',
          access:{canView:(c,r)=>visible && r.id!=='deny',dataScope:()=>'all'},
          session:{rol:()=> 'Operativo'},cat:{get:key=>key==='opsListas'?[{kind:'gestion',nombre:'Gestión'}]:[]},
          assignableAdvisorRoster:{peek:()=>[{id:'a',nombre:'Ana'},{id:'b',nombre:'Beto'}]},
          store:{_productStatus:()=>statusGI,on:f=>{callbacks.add(f);return ()=>callbacks.delete(f);},
            all:k=>rows[k]||[],get:(k,id)=>(rows[k]||[]).find(x=>x.id===id),
            updateDurable:async(k,id,data)=>{writes.push([k,id]);Object.assign(Orbit.store.get(k,id),data);}},
          ui:{esc:s=>String(s??''),toast:s=>window.msg=s,moneyShort:()=>'',finiteNumber:Number},
          q:{asesor:()=>null,norm:()=>0,monedaPais:()=>''},kit:{bannerFor:(k,actions)=>actions,kpis:()=>''}};
      });
      for(const file of ['core/ciclo','modules/calidad','modules/leads','modules/ops']){
        const content=read(file).replace('return { render, campana','return { combinePhone, splitPhone, render, campana')
          .replace('boardReadState, verifiedAdvisor, negocios,','bindCommentDocuments, comRow, boardReadState, verifiedAdvisor, negocios,');
        await page.addScriptTag({content});
      }
      const check=async(fn)=>assert.equal(await page.evaluate(fn),true,fn.toString());
      await check(()=>{
        const c=Orbit.ciclo;
        c.cardGestion=g=>g.titulo;
        Orbit.modules.ops.render(document.querySelector('main'));
        return !c.gestiones().length && document.body.innerText.includes('Cargando tarjetas') && !document.body.innerText.includes('Sin tarjetas');
      });
      await check(()=>{statusGI.deniedCollections=['gestiones'];fired();return document.body.innerText.includes('No se pudo confirmar') && !document.body.innerText.includes('Lectura confirmada');});
      await check(()=>{statusGI.deniedCollections=[];statusGI.serverConfirmedCollections.push('gestiones');fired();return document.body.innerText.includes('Lectura confirmada');});
      await check(()=>{statusGI.snapshotErrors={gestiones:'denied'};fired();return !document.body.innerText.includes('Lectura confirmada');});
      await check(()=>{statusGI.snapshotErrors={};rows.gestiones=[];fired();return document.body.innerText.includes('Sin tarjetas');});
      await page.evaluate(()=>{
        Orbit.route.key='leads';Orbit.ciclo.openNegocio=id=>window.opened=id;
        Orbit.modules.leads.render(document.querySelector('main'));
      });
      await page.click('summary',{timeout:2000});
      await page.waitForSelector('details select',{timeout:2000});
      await check(()=>document.querySelectorAll('details button').length===2 && !document.querySelector('details img') && !document.querySelector('details').innerText.includes('Oculto'));
      await check(()=>{
        const fields=document.querySelectorAll('details select, details input');
        for(const [i,v] of ['=Precio','=a','=GT','2026-12-01','2026-12-01'].entries()){
          fields[i].value=v;fields[i].dispatchEvent(new Event('change'));
          if(fields[i].value!==v || document.querySelectorAll('details button').length!==1)return false;
        }
        document.querySelector('details button').click();
        return opened==='lost' && !writes.length;
      });
      await check(()=>{visible=false;window.opened=null;document.querySelector('details button').click();visible=true;return !opened;});
      await check(async()=>{await Orbit.ciclo.setEtapa('lost','contactado');await Orbit.ciclo.setEtapa('lost','contactado');return writes.length===1 && writes[0][1]==='lost' && rows.negocios[0].bitacora.length===1;});
      await check(()=>{
        const {combinePhone:f,splitPhone:s}=Orbit.modules.calidad;
        return f('+502','+502 1234 5678')==='+50212345678' && f('+57','0057 311 111 1111')==='+573111111111' &&
          f('+57','573111111111')==='+573111111111' && f('+57','+50212345678')===null && f('','12345678')===null &&
          f('+502','1234')===null && f('+502','12345678 ext 9')===null && f('+502','')==='' && s('','').code==='';
      });
      await page.evaluate(()=>{
        window.back=document.createElement('div');document.body.append(back);
        back.innerHTML=Orbit.ciclo.comRow({texto:'test',attachment:{documentRef:'fixture'}});
        window.resolveCount=0;window.downloadCount=0;window.revoked=0;
        const revoke=URL.revokeObjectURL.bind(URL);URL.revokeObjectURL=u=>{revoked++;revoke(u);};
        window.mime='image/png';
        Orbit.productDriveDocumentProviderP0={
          resolve:async(ref,c)=>{if(ref!=='fixture'||c.entidadId!=='lost')throw Error('scope');resolveCount++;
            return {ok:true,previewAvailable:true,mimeType:mime,previewUrl:URL.createObjectURL(new Blob([],{type:mime}))};},
          download:async()=>{downloadCount++;return{ok:true};}};
        Orbit.ciclo.bindCommentDocuments(back,{entidad:'negocio',entidadId:'lost'});
        window.showDoc=async()=>{back.querySelector('[data-comment-preview]').click();await new Promise(r=>setTimeout(r,15));};
      });
      await check(async()=>{await showDoc();return !!document.querySelector('dialog img') && downloadCount===0;});
      await check(()=>{document.dispatchEvent(new Event('orbit:session'));return !document.querySelector('dialog')&&revoked===1;});
      await check(async()=>{mime='image/svg+xml';await showDoc();return !document.querySelector('dialog') && revoked===2;});
      await check(async()=>{mime='application/pdf';await showDoc();return !!document.querySelector('dialog iframe');});
      await check(()=>{visible=false;fired();return !document.querySelector('dialog')&&revoked===3;});
      await check(async()=>{await showDoc();return resolveCount===3;});
      await check(async()=>{visible=true;back.querySelector('[data-collab-doc]').click();return downloadCount===1;});
      await check(async()=>{Orbit.productDriveDocumentProviderP0.resolve=()=>new Promise(r=>window.finish=r);
        await showDoc();document.dispatchEvent(new Event('orbit:pais'));finish({ok:true,previewAvailable:true,mimeType:'image/png',previewUrl:URL.createObjectURL(new Blob([]))});
        await new Promise(r=>setTimeout(r,15));return revoked===4&&!document.querySelector('dialog');});
      await page.addScriptTag({content:read('core/policy-receipts-engine')});
      await page.addScriptTag({content:read('core/backend-lab-receipts-portfolio-native-bridge-v20260801')
        .replace('  boot();','  window.bindPlanEdit=bindPlanEdit;')});
      await page.evaluate(()=>{
        Orbit.access.activeRole=()=> 'Operativo';
        Orbit.store.where=(key,filter)=>Orbit.store.all(key).filter(filter);
        rows.polizas=[{id:'p'}];rows.recibosEsperados=[{id:'r',polizaId:'p'},{id:'s',polizaId:'p'}];
        rows.cobros=[{polizaId:'other',estado:'Pagado'}];
        window.edits=[];Orbit.modules.cliente360={editarPoliza:id=>edits.push(id)};
        window.planButton=()=>{const b=document.createElement('button');bindPlanEdit(b,'p','r');return b;};
      });
      await check(()=>planButton().disabled);
      await check(()=>{statusGI.serverConfirmedCollections.push('cobros','recibosEsperados');const b=planButton();b.click();return !b.disabled && edits.join()==='p';});
      // A plan with applied payments stays editable (I6_6_PAYMENT_AND_PLAN_CORRECTION_20270101):
      // the editor keeps every paid receipt. An unconfirmed read still stops it.
      await check(()=>{rows.recibosEsperados[1].fechaPagoReportada='2026-12-01';rows.cobros.push({polizaId:'p',estado:'Pagado'});const b=planButton();b.click();return !b.disabled && edits.length===2;});
      await check(()=>{statusGI.snapshotErrors={cobros:'x'};const off=planButton().disabled;statusGI.snapshotErrors={};return off;});
      await check(()=>{Orbit.access.activeRole=()=> 'Asesor';return planButton().disabled && writes.length===1;});
      assert.deepEqual(errors,[]);
      console.log(width,'OK');
      await page.close();
    }
  } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
