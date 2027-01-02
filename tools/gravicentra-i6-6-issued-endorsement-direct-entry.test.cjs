'use strict';
// Real policy entry, shared UI and canonical endorsement owner; isolated durable
// memory transport only. This test does not contact Firebase or create records.
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const root=process.env.GI_ENDORSEMENT_SOURCE_ROOT||path.resolve(__dirname,'..');
const read=p=>fs.readFileSync(path.join(root,'orbit360-platform',p),'utf8');
const clone=x=>JSON.parse(JSON.stringify(x));
function setup(role='Operativo'){
  const db={clientes:[{id:'client',tenantId:'tenant',pais:'GT',asesorId:'advisor'}],
    polizas:[{id:'policy',tenantId:'tenant',pais:'GT',moneda:'GTQ',clienteId:'client',asesorId:'advisor',aseguradoraId:'insurer',
      numero:'LOCAL-EXISTING',ramo:'Vida',estado:'Vigente',beneficiarios:[{nombre:'Persona vigente',parentesco:'Hija',porcentaje:100}],
      frecuencia:'Trimestral',cuotas:4,formaPago:'Transferencia',conducto:'Aseguradora',
      direccionRiesgo:'Dirección vigente',contactoRiesgo:'Contacto vigente',observacionesRiesgo:'Detalle vigente',vehiculoId:'vehicle',historial:[]}],
    vehiculos:[{id:'vehicle',tenantId:'tenant',pais:'GT',clienteId:'client',polizaId:'policy',estado:'Activo',placa:'OLD001'}],
    gestiones:[],actividades:[]};
  const nodes=new Map(),calls=[],toasts=[],opened=[],managementOpened=[];let actor=role,closeError=false,pause=null,scope=true,openWait=null,viewId=null;
  function element(tag='div'){
    let html='';const children=new Map(),events={},appended=[];
    const el={tag,id:'',style:{},dataset:{},textContent:'',value:'',disabled:false,readOnly:false,removed:false,
      get innerHTML(){return html;},set innerHTML(value){html=value;children.clear();},
      appendChild(child){if(child.id)nodes.set(child.id,child);appended.push(child);return child;},
      insertBefore(child){appended.unshift(child);return child;},
      remove(){this.removed=true;nodes.delete(this.id);},
      addEventListener(name,fn){events[name]=fn;},dispatch(name){return events[name]?.({target:this,preventDefault(){},stopPropagation(){}});},
      querySelector(selector){
        for(const child of appended){const key=selector.match(/^\[data-([\w-]+)\]$/)?.[1]?.replace(/-([a-z])/g,(_m,c)=>c.toUpperCase());
          if(key&&Object.hasOwn(child.dataset,key))return child;
          const found=child.querySelector(selector);if(found)return found;}
        if(children.has(selector))return children.get(selector);
        const key=selector.startsWith('#')?'id="'+selector.slice(1)+'"':selector.startsWith('[')?selector.slice(1,-1):selector.startsWith('.')?'class="'+selector.slice(1)+'"':null;
        if(!key)return null;
        const match=html.match(new RegExp('<([\\w-]+)\\b([^>]*\\b'+key+'[^>]*)>([\\s\\S]*?)</\\1>|<([\\w-]+)\\b([^>]*\\b'+key+'[^>]*)>'));
        if(!match){for(const child of children.values()){const found=child.querySelector(selector);if(found)return found;}return null;}
        const child=element(match[1]||match[4]),attrs=match[2]||match[5]||'',body=match[3]||'';
        child.id=(attrs.match(/\bid="([^"]*)"/)||[])[1]||'';child.value=(attrs.match(/\bvalue="([^"]*)"/)||[])[1]||'';
        child.innerHTML=body;child.textContent=body.replace(/<[^>]*>/g,'');
        if(child.tag==='textarea')child.value=body;
        if(child.tag==='select'){
          const options=[...body.matchAll(/<option\b([^>]*)>([\s\S]*?)<\/option>/g)],selected=options.find(o=>/\bselected\b/.test(o[1]))||options[0];
          child.value=selected?((selected[1].match(/\bvalue="([^"]*)"/)||[])[1]??selected[2]):'';
        }
        children.set(selector,child);return child;
      },querySelectorAll(selector){const one=this.querySelector(selector);return one?[one]:[];}};
    return el;
  }
  const get=(c,id)=>(db[c]||[]).find(r=>r.id===id)||null;
  const store={get,all:c=>db[c]||[],
    async insertDurable(c,row){if(pause)await pause;if(get(c,row.id))throw Error('DUPLICATE');db[c].push(clone(row));calls.push({kind:'insert',c,id:row.id});return row;},
    async updateDurable(c,id,patch){if(closeError&&patch.endorsementStage==='APLICADO'){closeError=false;throw Error('LOCAL_CLOSE_FAILURE');}
      Object.assign(get(c,id),clone(patch));calls.push({kind:'update',c,id});return get(c,id);},
    async batchDurable(mutations){assert.ok(mutations.every(m=>m.collection!=='gestiones'));
      for(const m of mutations){if(m.action==='insert')db[m.collection].push(clone(m.payload));else Object.assign(get(m.collection,m.id),clone(m.payload));}
      calls.push({kind:'batch',mutations:clone(mutations)});return {ok:true,canonicalReadback:true};}};
  const access={activeRole:()=>actor,tenantId:()=> 'tenant',actorAdvisor:()=>({}),actorUser:()=>({nombre:'Actor local'}),
    canView:(_c,row)=>scope&&row.pais==='GT'&&row.tenantId==='tenant',can:()=>actor!=='Asesor'};
  const Orbit={store,access,modules:{cliente360:{verPoliza:id=>opened.push(id),render(){}}},cat:{get:()=>[]},
    session:{rol:()=>actor},ui:{esc:x=>String(x??''),toast:x=>toasts.push(x),today:()=> '2026-11-24'},issuance:{},
    policyReceipts:{async updatePolicy(id,patch){Object.assign(get('polizas',id),clone(patch));calls.push({kind:'payment-plan',id});return{ok:true};}},
    ciclo:{async openGestion(id){if(openWait)await openWait;const row=get('gestiones',id);if(!row||!access.canView('gestiones',row,'ops'))return;
      managementOpened.push(id);const back=element();back.id='ciclo-modal';back.dataset.gestionId=viewId||id;back.innerHTML='<div class="ciclo-main"></div>';nodes.set(back.id,back);return back;}}};
  const ctx={Orbit,document:{createElement:element,getElementById:id=>nodes.get(id)||null,body:element(),head:element(),addEventListener(){}},
    location:{hash:'#/cliente360',hostname:'local.test'},console,Date,Math,setTimeout,clearTimeout,addEventListener(){}};ctx.window=ctx;vm.createContext(ctx);
  const load=p=>vm.runInContext(read(p),ctx,{filename:p});
  for(const p of ['core/endorsement-workflow-v1201.js','modules/policy-receipts-v1199-bridge.js','modules/issuance-endosos-v1201-bridge.js'])load(p);
  return {Orbit,ctx,db,store,calls,toasts,opened,nodes,managementOpened,load,element,setRole:v=>actor=v,setScope:v=>scope=v,
    waitOpen:p=>openWait=p,setViewId:id=>viewId=id,failClose:()=>closeError=true,pause:p=>pause=p};
}
function open(h,type){h.Orbit.modules.cliente360.endoso('policy');const form=h.nodes.get('endorsement-request-v1201');
  assert.ok(form);form.querySelector('#end-type').value=type;form.querySelector('#end-type').onchange();return form;}
function support(form){form.querySelector('#end-doc').value='drive:local-issued-endorsement';form.querySelector('#end-note').value='Cambio emitido documentado';
  form.querySelector('#end-direct-ref').value='LOCAL-ISSUED-001';form.querySelector('#end-direct-date').value='2026-11-24';}

for(const role of ['Operativo','Dirección','Admin','AdminTenant','SuperAdmin'])test(role+': issued beneficiary endorsement is applied from the policy form and its canonical management is closed',async()=>{
  const h=setup(role),form=open(h,'beneficiarios'),original=clone(h.db.polizas[0].beneficiarios[0]);
  const direct=form.querySelector('[data-direct]');assert.equal(direct.style.display,'');assert.equal(form.querySelector('#end-direct-fields').style.display,'');
  assert.equal(form.querySelector('#end-benef').value,'Persona vigente · Hija · 100%');assert.equal(h.calls.length,0);
  support(form);form.querySelector('#end-benef').value+='\nBeneficiario agregado';await direct.onclick();
  assert.equal(h.db.gestiones.length,1);assert.equal(h.db.gestiones[0].endorsementStage,'APLICADO');
  assert.equal(h.db.gestiones[0].estado,'Resuelta');assert.equal(h.db.polizas[0].beneficiarios.length,2);
  assert.deepEqual(h.db.polizas[0].beneficiarios[0],original);assert.equal(h.db.polizas[0].beneficiarios[1],'Beneficiario agregado');
  assert.equal(h.db.polizas[0].historial.length,1);assert.equal(h.ctx.location.hash,'#/cliente360');assert.deepEqual(h.opened,['policy']);
  const count=h.calls.length,replay=await h.Orbit.endorsements.apply(h.db.gestiones[0].id,{});
  assert.equal(replay.alreadyApplied,true);assert.equal(h.calls.length,count);
});
test('Payment plan and risk correction inherit editable policy values and use their approved owners',async()=>{
  for(const type of ['forma_pago','datos_riesgo']){
    const h=setup(),form=open(h,type);support(form);
    assert.equal(form.querySelector('[data-direct]').style.display,'','issued '+type+' must expose its direct action');
    const expected=type==='forma_pago'?{'end-freq':'Trimestral','end-cuotas':'4','end-form':'Transferencia','end-conduct':'Aseguradora'}:
      {'end-dir':'Dirección vigente','end-contact':'Contacto vigente','end-obs':'Detalle vigente'};
    for(const [id,value] of Object.entries(expected)){assert.equal(form.querySelector('#'+id).value,value);assert.equal(form.querySelector('#'+id).disabled,false);}
    if(type==='forma_pago'){form.querySelector('#end-freq').value='Mensual';form.querySelector('#end-cuotas').value='12';}
    else form.querySelector('#end-dir').value='Dirección corregida';
    await form.querySelector('[data-direct]').onclick();assert.equal(h.db.gestiones[0].endorsementStage,'APLICADO');
    if(type==='forma_pago'){assert.equal(h.db.polizas[0].cuotas,12);assert.equal(h.calls.filter(c=>c.kind==='payment-plan').length,1);}
    else assert.equal(h.db.polizas[0].direccionRiesgo,'Dirección corregida');
  }
});
test('Vehicle substitution keeps its identification checks and the old risk history',async()=>{
  const h=setup(),form=open(h,'sustitucion_vehiculo');support(form);await form.querySelector('[data-direct]').onclick();assert.equal(h.calls.length,0);
  form.querySelector('#end-placa').value='NEW001';await form.querySelector('[data-direct]').onclick();
  assert.equal(h.db.vehiculos.length,2);assert.equal(h.db.vehiculos[0].estado,'Histórico');assert.equal(h.db.vehiculos[1].placa,'NEW001');
});
test('Advisor and unsupported endorsement types retain request-only behavior',async()=>{
  const h=setup('Asesor'),form=open(h,'beneficiarios');assert.equal(form.querySelector('[data-direct]'),null);
  await form.querySelector('[data-create]').onclick();assert.equal(h.db.gestiones.length,1);assert.equal(h.db.gestiones[0].endorsementStage,'SOLICITADO');
  assert.equal(h.db.polizas[0].historial.length,0);assert.equal(h.ctx.location.hash,'#/ops');
  const x=setup(),unsupported=open(x,'cambio_tomador');assert.equal(unsupported.querySelector('[data-direct]').style.display,'none');
  support(unsupported);await unsupported.querySelector('[data-direct]').onclick();assert.equal(x.calls.length,0);
});
test('Missing issued evidence, empty beneficiaries and revoked role cannot create a request or modify a policy',async()=>{
  for(const mode of ['missing','empty','role']){const h=setup(),form=open(h,'beneficiarios');if(mode!=='missing')support(form);
    if(mode==='empty')form.querySelector('#end-benef').value='';if(mode==='role')h.setRole('Asesor');
    await form.querySelector('[data-direct]').onclick();assert.equal(h.calls.length,0);assert.equal(form.removed,false);}
});
test('A failed closeout is retried from the same form without repeating the committed policy change',async()=>{
  const h=setup(),form=open(h,'beneficiarios');support(form);h.failClose();const submit=form.querySelector('[data-direct]');
  await submit.onclick();assert.equal(form.removed,false);assert.equal(h.db.gestiones.length,1);assert.equal(h.db.polizas[0].historial.length,1);
  assert.equal(h.db.gestiones[0].endorsementStage,'APROBADO_PENDIENTE_APLICACION');assert.equal(h.ctx.location.hash,'#/cliente360');
  await submit.onclick();assert.equal(h.db.gestiones.length,1);assert.equal(h.db.gestiones[0].endorsementStage,'APLICADO');
  assert.equal(h.calls.filter(x=>x.kind==='batch').length,1);assert.equal(h.db.polizas[0].historial.length,1);
});
test('Conflicting existing request cannot be silently applied or overwritten',async()=>{
  const h=setup();await h.Orbit.endorsements.createRequest('policy','beneficiarios',{beneficiarios:['Otro cambio'],nota:'Otra instrucción'},{documentRef:'drive:other'});
  const form=open(h,'beneficiarios');support(form);const count=h.calls.length;await form.querySelector('[data-direct]').onclick();
  assert.equal(h.calls.length,count);assert.equal(h.db.gestiones.length,1);assert.equal(h.db.gestiones[0].endorsementStage,'SOLICITADO');
  assert.equal(h.db.polizas[0].historial.length,0);assert.equal(form.removed,false);assert.equal(h.ctx.location.hash,'#/cliente360');
});
test('A second click while the canonical request is pending cannot create a duplicate',async()=>{
  const h=setup(),form=open(h,'beneficiarios');support(form);let resume;h.pause(new Promise(r=>resume=r));
  const submit=form.querySelector('[data-direct]'),first=submit.onclick();await Promise.resolve();await submit.onclick();assert.equal(h.db.gestiones.length,0);
  resume();await first;assert.equal(h.db.gestiones.length,1);assert.equal(h.db.polizas[0].historial.length,1);
});

test('Policy detail offers two endorsement entries; opening the issued entry never creates Ops or writes',async()=>{
  const h=setup();h.load('modules/policy-receipts-v1199-detail-guard.js');
  h.Orbit.route={params:{p:'policy'}};const host=h.element();h.Orbit.modules.cliente360.render(host);
  const request=host.querySelector('[data-policy-endoso-request]'),issued=host.querySelector('[data-policy-endoso-issued]');
  assert.ok(request,'request alternative remains visible');assert.ok(issued,'already-issued alternative is independently reachable');
  await issued.dispatch('click');const form=h.nodes.get('endorsement-request-v1201');assert.ok(form);
  assert.equal(form.dataset.endorsementIntent,'issued');assert.equal(h.calls.length,0);assert.equal(h.db.gestiones.length,0);
  assert.equal(h.ctx.location.hash,'#/cliente360');assert.equal(h.managementOpened.length,0);
  form.querySelector('#end-type').value='forma_pago';form.querySelector('#end-type').onchange();support(form);
  form.querySelector('#end-form').value='Tarjeta';await form.querySelector('[data-direct]').onclick();
  assert.equal(h.db.polizas[0].formaPago,'Tarjeta');assert.equal(h.db.gestiones.length,1);
  assert.equal(h.db.gestiones[0].endorsementStage,'APLICADO');assert.equal(h.db.gestiones[0].estado,'Resuelta');
  assert.equal(h.ctx.location.hash,'#/cliente360?c=client&p=policy');assert.equal(h.managementOpened.length,0);
});
test('The visible request alternative keeps a pending request without applying the policy',async()=>{
  const h=setup();h.load('modules/policy-receipts-v1199-detail-guard.js');h.Orbit.route={params:{p:'policy'}};
  const host=h.element();h.Orbit.modules.cliente360.render(host);await host.querySelector('[data-policy-endoso-request]').dispatch('click');
  const form=h.nodes.get('endorsement-request-v1201');form.querySelector('#end-type').value='forma_pago';form.querySelector('#end-type').onchange();
  form.querySelector('#end-form').value='Tarjeta';await form.querySelector('[data-create]').onclick();
  assert.equal(h.db.gestiones.length,1);assert.equal(h.db.gestiones[0].endorsementStage,'SOLICITADO');
  assert.equal(h.db.polizas[0].formaPago,'Transferencia');assert.equal(h.db.polizas[0].historial.length,0);
  assert.equal(h.ctx.location.hash,'#/ops');
});
test('Issued entry refuses an unauthorized role or policy scope without manufacturing a request',()=>{
  for(const role of ['Asesor','Operativo']){const h=setup(role);if(role==='Operativo')h.setScope(false);
    h.Orbit.modules.cliente360.registrarEndosoEmitido('policy');assert.equal(h.nodes.has('endorsement-request-v1201'),false);
    assert.equal(h.calls.length,0);assert.equal(h.db.gestiones.length,0);}
});
test('An existing typed endorsement opens after native Ops and applies its same management id',async()=>{
  const h=setup();const r=await h.Orbit.endorsements.createRequest('policy','forma_pago',
    {frecuencia:'Trimestral',cuotas:4,formaPago:'Tarjeta',conducto:'Aseguradora'},{documentRef:'drive:issued-existing'});
  const count=h.calls.length;assert.equal(h.Orbit.managementWorkflow.canOpen(r.request),true);
  assert.equal((await h.Orbit.managementWorkflow.open(r.request.id)).ok,true);
  assert.deepEqual(h.managementOpened,[r.request.id]);assert.equal(h.calls.length,count);
  assert.ok(h.nodes.get('ciclo-modal').querySelector('[data-workflow-v1201]'));
  h.Orbit.managementWorkflow.openEndorsement(r.request.id);const form=h.nodes.get('endorsement-apply-v1201');assert.ok(form);
  form.querySelector('#enda-ref').value='QA-EXISTING-END';form.querySelector('#enda-date').value='2026-11-24';
  form.querySelector('#enda-mot').value='Endoso emitido confirmado';await form.querySelector('[data-apply]').onclick();
  assert.equal(h.db.gestiones.length,1);assert.equal(h.db.gestiones[0].id,r.request.id);
  assert.equal(h.db.gestiones[0].endorsementStage,'APLICADO');assert.equal(h.db.polizas[0].formaPago,'Tarjeta');
  assert.equal(h.db.polizas[0].ultimoEndosoId,r.request.id);
});
test('Existing-management entry rechecks scope after async opening and refuses ambiguous generic operations',async()=>{
  const h=setup(),r=await h.Orbit.endorsements.createRequest('policy','beneficiarios',{beneficiarios:['QA']},{});
  h.db.gestiones.push({id:'generic',tenantId:'tenant',pais:'GT',tipo:'Endoso',polizaId:'policy'});
  assert.equal(h.Orbit.managementWorkflow.canOpen('generic'),false);assert.equal((await h.Orbit.managementWorkflow.open('generic')).ok,false);
  const count=h.calls.length;let resume;h.waitOpen(new Promise(r=>resume=r));const pending=h.Orbit.managementWorkflow.open(r.request.id);
  h.setScope(false);resume();assert.equal((await pending).ok,false);assert.equal(h.calls.length,count);
  assert.equal(h.nodes.has('ciclo-modal'),false);assert.equal(h.nodes.has('endorsement-apply-v1201'),false);
});
test('A delayed management enhancement cannot attach to a different open management',async()=>{
  const h=setup(),r=await h.Orbit.endorsements.createRequest('policy','beneficiarios',{beneficiarios:['QA']},{});
  h.setViewId('different-management');const count=h.calls.length,result=await h.Orbit.managementWorkflow.open(r.request.id);
  assert.equal(result.ok,false);assert.equal(result.reason,'management_view_changed');assert.equal(h.calls.length,count);
  assert.equal(h.nodes.get('ciclo-modal').querySelector('[data-workflow-v1201]'),null);
});
test('Role or scope lost after opening an existing endorsement cannot approve or apply it',async()=>{
  for(const changed of ['role','scope']){const h=setup(),r=await h.Orbit.endorsements.createRequest('policy','forma_pago',
    {frecuencia:'Trimestral',cuotas:4,formaPago:'Tarjeta',conducto:'Aseguradora'},{documentRef:'drive:issued-existing'});
    h.Orbit.managementWorkflow.openEndorsement(r.request.id);const form=h.nodes.get('endorsement-apply-v1201');
    form.querySelector('#enda-ref').value='QA-EXISTING-END';form.querySelector('#enda-date').value='2026-11-24';form.querySelector('#enda-mot').value='Confirmado';
    const count=h.calls.length;if(changed==='role')h.setRole('Asesor');else h.setScope(false);
    await form.querySelector('[data-apply]').onclick();assert.equal(h.calls.length,count);assert.equal(h.db.gestiones[0].endorsementStage,'SOLICITADO');
    assert.equal(form.removed,false);assert.equal(h.db.polizas[0].formaPago,'Transferencia');}
});
