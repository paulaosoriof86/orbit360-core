'use strict';
// Product UI/transport execution with synthetic DOM/provider doubles only.
// Uses the real handlers and async owners; no browser, Firestore or LIVE claim.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const read=p=>fs.readFileSync(path.join(__dirname,'..',p),'utf8');
const ciclo=read('orbit360-platform/core/ciclo.js');
const transport=read('orbit360-platform/data/store-firestore-product-operational-p0.js');
const clone=value=>value==null?value:JSON.parse(JSON.stringify(value));
function between(source,start,end){const a=source.indexOf(start),b=source.indexOf(end,a+start.length);assert.ok(a>=0&&b>a);return source.slice(a,b);}
function deferred(){let resolve;const promise=new Promise(r=>resolve=r);return{promise,resolve};}
class Element{
  constructor(tag='div',attrs='',inner=''){
    this.tagName=tag;this.style={};this.dataset={};this.listeners={};this.options=[];this.disabled=false;this.parentLabel={style:{}};
    this.classList={add(){},remove(){},contains:()=>false};this.attributes={};
    for(const m of attrs.matchAll(/([\w-]+)(?:="([^"]*)"|'([^']*)')?/g)){
      const name=m[1],value=m[2]??m[3]??'';this.attributes[name]=value;
      if(name==='id')this.id=value;if(name==='value')this.value=value;if(name==='disabled')this.disabled=true;
      if(name.startsWith('data-'))this.dataset[name.slice(5).replace(/-([a-z])/g,(_m,c)=>c.toUpperCase())]=value;
    }
    this.innerHTML=inner;
    if(tag==='textarea')this.value=inner;
    if(tag==='select'){
      this.options=[...inner.matchAll(/<option\b([^>]*)>([\s\S]*?)<\/option>/g)].map(m=>({value:(m[1].match(/value="([^"]*)"/)||[])[1]??m[2],selected:/selected/.test(m[1]),textContent:m[2]}));
      this.value=(this.options.find(x=>x.selected)||this.options[0]||{}).value||'';
    }
    this.value??='';
  }
  set innerHTML(html){this.html=html;this.children=null;}get innerHTML(){return this.html;}
  elements(){
    if(this.children)return this.children;
    this.children=[];
    const re=/<(input|button|select|textarea)\b([^>]*?)(?:>([\s\S]*?)<\/\1>|\/?>)/g;
    for(const m of this.html.matchAll(re))this.children.push(new Element(m[1],m[2],m[3]||''));
    for(const m of this.html.matchAll(/<(div|span)\b([^>]*\bid="[^"]+"[^>]*)>/g))this.children.push(new Element(m[1],m[2]));
    return this.children;
  }
  querySelectorAll(selector){
    return this.elements().filter(el=>selector.startsWith('#')?el.id===selector.slice(1):
      selector.startsWith('[')?(()=>{const m=selector.match(/^\[([^=\]]+)(?:="([^"]*)")?\]$/);return m&&Object.hasOwn(el.attributes,m[1])&&(m[2]===undefined||el.attributes[m[1]]===m[2]);})():false);
  }
  querySelector(selector){return this.querySelectorAll(selector)[0]||null;}
  addEventListener(name,fn){(this.listeners[name]||=[]).push(fn);}
  async fire(name){for(const fn of this.listeners[name]||[])await fn({target:this,preventDefault(){},stopPropagation(){}});}
  get isConnected(){return !this.removed;}
  closest(){return this.parentLabel;}setAttribute(k,v){this.attributes[k]=v;}removeAttribute(k){delete this.attributes[k];}
  appendChild(e){return e;}remove(){this.removed=true;}scrollIntoView(){}
}
function uiHarness(){
  const rows={clientes:[{id:'client',nombre:'Cliente de prueba',pais:'GT'}],polizas:[{id:'policy',clienteId:'client',numero:'TEST',pais:'GT'}],
    gestiones:[{id:'management',clienteId:'client',polizaId:'policy',asesorId:'advisor',pais:'GT',tipo:'Gestión',titulo:'Gestión existente',estado:'Pendiente',lista:'Gestiones Admin',bitacora:[]}],aseguradoras:[]};
  const writes=[],messages=[],body=[];let ensure=()=>Promise.resolve(),roster=()=>Promise.resolve([]),prove=true;
  const document={createElement:tag=>new Element(tag),getElementById:id=>body.filter(e=>e.id===id&&!e.removed).at(-1)||null,
    querySelector:()=>null,querySelectorAll:()=>[],addEventListener(){},dispatchEvent(){},body:{appendChild:e=>body.push(e),contains:e=>body.includes(e)&&!e.removed}};
  const store={get:(c,id)=>clone((rows[c]||[]).find(r=>r.id===id)),all:c=>clone(rows[c]||[]),where:(c,fn)=>clone((rows[c]||[]).filter(fn)),on:()=>()=>{},
    updateDurable:async(c,id,patch)=>{
      writes.push({c,id,patch:clone(patch)});const row=rows[c].find(x=>x.id===id);Object.assign(row,clone(patch));
      if(prove&&patch.estado==='Resuelta')row.resolution={verified:true,kind:patch.resolutionRequest.kind,actorUid:'operator'};
      return clone(row);
    }};
  store.insertDurable=async(c,row)=>{writes.push({c,id:row.id,action:'insert',patch:clone(row)});(rows[c]||=[]).push({...clone(row),actividadCliente360Id:'created-activity'});return clone(row);};
  const Orbit={store,modules:{},pais:'GT',access:{canView:()=>true,can:()=>true,dataScope:()=> 'all',activeRole:()=> 'Operativo',actorAdvisor:()=>({}),actorUser:()=>({nombre:'Persona de prueba'})},session:{esAsesor:()=>false,rol:()=> 'Operativo'},
    ui:{esc:x=>String(x??''),fmtDate:x=>String(x||''),toast:x=>messages.push(x),today:()=> '2026-11-25',now:()=>new Date('2026-11-25T00:00:00Z')},q:{asesor:()=>null,aseguradora:()=>null},
    cat:{ensure:()=>ensure(),get:k=>k==='opsListas'?[{kind:'gestion',nombre:'Gestiones Admin',color:'#123456',emoji:'G'}]:k==='tiposGestion'?[{t:'Gestión',lista:'Gestiones Admin'}]:['Media'],DEF:{tiposGestion:[{t:'Gestión',lista:'Gestiones Admin'}]}},
    assignableAdvisorRoster:{list:()=>roster()},issuance:{ACTIVE_STAGES:new Set(),stageLabel:x=>x,canManage:()=>true},endorsements:{typeDef:()=>({apply:true})}};
  const context={window:{Orbit,addEventListener(){}},Orbit,document,location:{hostname:'unit.invalid',hash:''},CustomEvent:class{},setTimeout:()=>0,clearTimeout(){},console};
  vm.createContext(context);vm.runInContext(ciclo,context);
  return{Orbit,rows,writes,messages,document,context,load:p=>vm.runInContext(read(p),context),setEnsure:fn=>ensure=fn,setRoster:fn=>roster=fn,setProof:v=>prove=v};
}
test('real card handler calls the current wrapped management owner',async()=>{
  const h=uiHarness(),host=new Element('div','', '<button data-ges="management">Abrir</button>');let called='';
  h.Orbit.ciclo.wireCards(host);h.Orbit.ciclo.openGestion=async id=>{called=id;};
  await host.querySelector('[data-ges]').fire('click');assert.equal(called,'management');
});
test('native Estado=Resuelta save invokes the same outcome guard and preserves draft on failure',async()=>{
  const h=uiHarness();await h.Orbit.ciclo.openGestion('management');const modal=h.document.getElementById('ciclo-modal');
  assert.equal(modal.dataset.gestionId,'management');modal.querySelector('#gs-estado').value='Resuelta';
  modal.querySelector('#gs-resolution-kind').value='administrative';
  await modal.querySelector('#gs-save').fire('click');assert.equal(h.writes.length,0);assert.match(h.messages.at(-1),/Describe el resultado/);
  const draft='Documentación revisada y respuesta registrada.';modal.querySelector('#gs-result').value=draft;h.setProof(false);
  await modal.querySelector('#gs-save').fire('click');assert.equal(h.writes.length,1);
  assert.equal(modal.querySelector('#gs-result').value,draft);assert.match(h.messages.at(-1),/no tiene todos sus vínculos/);
});
test('administrative result persists through canonical acknowledgement and reopens the same management',async()=>{
  const h=uiHarness();await h.Orbit.ciclo.openGestion('management');const modal=h.document.getElementById('ciclo-modal');
  modal.querySelector('#gs-estado').value='Resuelta';modal.querySelector('#gs-resolution-kind').value='administrative';
  modal.querySelector('#gs-result').value='Respuesta registrada sin modificar póliza.';
  await modal.querySelector('#gs-save').fire('click');assert.equal(h.writes.length,1);assert.equal(h.writes[0].id,'management');
  assert.match(h.document.getElementById('ciclo-modal').innerHTML,/data-resolution-status="verified"/);
});
test('historical Resuelta is displayed as unverified and is not automatically rewritten',async()=>{
  const h=uiHarness();h.rows.gestiones[0].estado='Resuelta';await h.Orbit.ciclo.openGestion('management');
  assert.match(h.document.getElementById('ciclo-modal').innerHTML,/data-resolution-status="historical-unverified"/);
  assert.equal(h.writes.length,0);
});
test('catalogue and roster latency cannot skip workflow locks or allow an old opening to replace the current management',async()=>{
  const h=uiHarness();h.rows.gestiones[0].workflowType='renewal_accepted';
  h.load('orbit360-platform/modules/ops-workflows-v1201-bridge.js');
  const catalog=deferred(),roster=deferred();h.setEnsure(()=>catalog.promise);h.setRoster(()=>roster.promise);
  const first=h.Orbit.ciclo.openGestion('management');
  // While catalogs and roster are confirmed only a cancellable notice is shown, never the form.
  assert.equal(h.document.getElementById('ciclo-modal').dataset.pendingGestion,'1');assert.equal(h.document.getElementById('ciclo-modal').querySelector('#gs-estado'),null);
  catalog.resolve();await Promise.resolve();roster.resolve([]);await first;
  assert.equal(h.document.getElementById('ciclo-modal').querySelector('#gs-estado').disabled,true);
  const slow=deferred();h.setEnsure(()=>slow.promise);const stale=h.Orbit.ciclo.openGestion('management');
  h.rows.gestiones.push({...h.rows.gestiones[0],id:'management-next'});h.setEnsure(()=>Promise.resolve());
  await h.Orbit.ciclo.openGestion('management-next');slow.resolve();await stale;
  assert.equal(h.document.getElementById('ciclo-modal').dataset.gestionId,'management-next');
});
test('execution action uses the existing management ID and cancellation uses the approved policy form, with zero writes on opening',async()=>{
  const h=uiHarness();h.rows.gestiones[0].workflowType='endorsement_request';let opened='';
  h.Orbit.managementWorkflow={canOpen:()=>true,openEndorsement:async id=>{opened=id;}};
  await h.Orbit.ciclo.openGestion('management');await h.document.getElementById('ciclo-modal').querySelector('[data-gact="operacion"]').fire('click');
  assert.equal(opened,'management');assert.equal(h.writes.length,0);
  delete h.rows.gestiones[0].workflowType;h.Orbit.modules.cliente360={registrarCancelacionEfectiva:id=>{opened=id;}};
  await h.Orbit.ciclo.openGestion('management');const modal=h.document.getElementById('ciclo-modal');
  modal.querySelector('#gs-resolution-kind').value='cancellation';await modal.querySelector('#gs-resolution-kind').fire('change');
  await modal.querySelector('[data-gact="cancelacion"]').fire('click');assert.equal(opened,'policy');assert.equal(h.writes.length,0);
});
test('new administrative form offers request or completed outcome and completes only the same newly-created ID',async()=>{
  for(const mode of ['request','completed']){
    const h=uiHarness();await h.Orbit.ciclo.managementCreateModal({clienteId:'client',polizaId:'policy',asesorId:'advisor',tipo:'Gestión',openAfterCreate:false});
    const modal=h.document.getElementById('ciclo-modal');assert.ok(modal.querySelector('#mg-mode'));
    modal.querySelector('#mg-mode').value=mode;modal.querySelector('#mg-result').value='Documentos recibidos y respuesta registrada.';
    await modal.querySelector('#mg-save').fire('click');const insert=h.writes.find(x=>x.action==='insert');assert.ok(insert);
    const saved=h.rows.gestiones.find(x=>x.id===insert.id);assert.equal(saved.estado,mode==='completed'?'Resuelta':'Pendiente');
    assert.equal(h.writes.filter(x=>x.action==='insert').length,1);
    if(mode==='completed'){assert.equal(saved.resolution.kind,'administrative');assert.equal(h.writes.at(-1).id,insert.id);}
  }
});
test('actual issuance terminal owner preserves a supplied reason and refuses a reasonless closure',async()=>{
  const h=uiHarness();h.rows.gestiones[0].workflowType='issuance_request';h.rows.gestiones[0].emissionStage='PENDIENTE_EMISION';
  h.load('orbit360-platform/core/issuance-workflow-v1201.js');
  const noReason=await h.Orbit.issuance.advanceRequest('management','CANCELADA',{},{});
  assert.equal(noReason.ok,false);assert.equal(h.writes.length,0);
  const out=await h.Orbit.issuance.advanceRequest('management','CANCELADA',{},{motivo:'El cliente retiró la solicitud documentada.'});
  assert.equal(out.ok,true);assert.equal(h.writes[0].patch.resolutionRequest.kind,'issuance_terminal');
  assert.equal(h.writes[0].patch.resultado,'El cliente retiró la solicitud documentada.');
});
test('portal response affordance remains available only after confirmed resolution',async()=>{
  const h=uiHarness();h.rows.gestiones[0].origen='Solicitud del cliente';let offered=0;
  h.Orbit.notify={pedir:(_id,packet)=>{assert.equal(h.rows.gestiones[0].resolution.verified,true);assert.match(packet.mensaje,/Respuesta documentada/);offered++;}};
  await h.Orbit.ciclo.openGestion('management');const modal=h.document.getElementById('ciclo-modal');
  modal.querySelector('#gs-resolution-kind').value='administrative';
  await modal.querySelector('[data-gact="resolver"]').fire('click');assert.equal(offered,0);
  modal.querySelector('#gs-result').value='Respuesta documentada para el cliente.';
  await modal.querySelector('[data-gact="resolver"]').fire('click');assert.equal(offered,1);
});
function transportHarness(response){
  const pending={gestiones:{management:{id:'management',estado:'Resuelta'}}},state={pending:0,committed:0,failed:0};
  const context={pending,pendingExpected:{},state,deleted:{},clone,text:x=>String(x??'').trim(),member:()=>({tenantId:'tenant',activeRole:'operativo'}),
    provider:{browserFirestoreWriteAuthorized:false,serverWriteTransport:'firebase-functions',noFallback:true,callFunction:async()=>clone(response)},
    signedContext:async()=>({}),workflowOperation:()=> 'resolve_management',workflowReason:()=> 'Resultado',isB2PreviewHost:()=>false,
    WORKFLOW_COMMAND:'orbit360OpsLeadsCommand',WORKFLOW_PREVIEW_COMMAND:'orbit360OpsLeadsCommandPreview',
    requireServerReadback:(r,targets)=>{assert.equal(r.canonicalReadback,true);assert.equal(r.canonicalReadbackCount,targets.length);},
    clearPending:(c,id)=>delete pending[c][id],reconcile(){},emit(){},window:{dispatchEvent(){}},CustomEvent:class{},VERSION:'unit'};
  vm.createContext(context);vm.runInContext(between(transport,'  function callDurable(','  function requireServerReadback(')+'\nthis.call=callDurable;',context);
  return{pending,state,call:payload=>context.call('update','gestiones','management',payload||{clienteId:'client',estado:'Resuelta',resultado:'Respuesta administrativa.',resolutionRequest:{kind:'administrative'}},{estado:'Pendiente'})};
}
test('real durable facade rejects missing or mismatched server resolution and clears its optimistic projection',async()=>{
  for(const proof of [null,{verified:true,activityExists:true,managementId:'other'}]){
    const h=transportHarness({canonicalReadback:true,canonicalReadbackCount:1,resolutionReadback:proof});
    await assert.rejects(()=>h.call(),/OPS_RESOLUTION_DURABLE_READBACK_REQUIRED/);assert.equal(h.pending.gestiones.management,undefined);assert.equal(h.state.failed,1);
  }
});
test('real durable facade exposes only server-acknowledged resolution and audit in the pending read model',async()=>{
  const h=transportHarness({canonicalReadback:true,canonicalReadbackCount:1,resolutionReadback:{verified:true,activityExists:true,
    managementId:'management',clienteId:'client',estado:'Resuelta',resultado:'Respuesta administrativa.',proximaAccion:'Cerrada',kind:'administrative',
    actorUid:'operator',requestId:'req-01',activityId:'activity-01',bitacora:[{campo:'Resolución',actorUid:'operator'}]}});
  await h.call();assert.equal(h.pending.gestiones.management.resolution.verified,true);
  assert.equal(h.pending.gestiones.management.bitacora[0].actorUid,'operator');assert.equal(h.state.committed,1);
});
test('endorsement recovery accepts the verified APPLICADO transition without expecting a second policy write',async()=>{
  const h=transportHarness({canonicalReadback:true,canonicalReadbackCount:1,resolutionReadback:{verified:true,activityExists:true,
    managementId:'management',clienteId:'client',estado:'Resuelta',resultado:'Endoso confirmado.',proximaAccion:'Cerrada',kind:'endorsement',
    actorUid:'operator',requestId:'req-endo',activityId:'act-endo',endorsementStage:'APLICADO'},
    endorsementReadback:{workflowType:'endorsement_request',policyId:'policy',endorsementKey:'key',endorsementStage:'APLICADO',documentRef:'doc',referenciaAseguradora:'ref'}});
  await h.call({clienteId:'client',polizaId:'policy',estado:'Resuelta',workflowType:'endorsement_request',endorsementKey:'key',
    endorsementStage:'APROBADO_PENDIENTE_APLICACION',documentRef:'doc',referenciaAseguradora:'ref',resolutionRequest:{kind:'endorsement'}});
  assert.equal(h.pending.gestiones.management.endorsementStage,'APLICADO');assert.equal(h.state.committed,1);
});
test('actual claims save awaits the durable final claim before requesting Ops closure',async()=>{
  const source=read('orbit360-platform/modules/siniestros.js');
  const handler=between(source,"    $('#si-save').addEventListener('click', async () => {",'\n  }\n\n  function nuevo()');
  const claim={id:'claim',numero:'CLAIM-TEST',estado:'En trámite',montoAprobado:10,bitacora:[]},gestion={id:'management',reclamoId:'claim',estado:'Pendiente'},gate=deferred(),started=deferred(),calls=[];
  const button=new Element('button'),select={value:'Rechazado'};let closed=false;
  const store={get:(c)=>clone(c==='reclamos'?claim:gestion),all:()=>[clone(gestion)],updateDurable:async(c,id,patch)=>{
    calls.push(c);if(c==='reclamos'){started.resolve();await gate.promise;Object.assign(claim,patch);}else{Object.assign(gestion,patch);gestion.resolution={verified:true,kind:'claim_followup'};}
  }};
  const context={$:s=>s==='#si-save'?button:select,S:()=>store,r:clone(claim),id:'claim',FINALES:['Rechazado'],ts:()=> '2026-11-25',
    Orbit:{ui:{today:()=> '2026-11-25',prompt:async()=> 'Rechazo documentado.'}},U:{confirm:async()=>true,toast:()=>{}},
    adminAct(){},close:()=>{closed=true;},render(){},host:{}};
  vm.runInNewContext(handler,context);const saving=button.fire('click');
  await started.promise;assert.deepEqual(calls,['reclamos']);assert.equal(closed,false);
  gate.resolve();await saving;assert.deepEqual(calls,['reclamos','gestiones']);assert.equal(closed,true);assert.equal(gestion.resolutionRequest.kind,'claim_followup');
});
