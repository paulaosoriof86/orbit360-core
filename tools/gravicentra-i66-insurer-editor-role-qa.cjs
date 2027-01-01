'use strict';
// Role readback for the insurer editor, driven through the real screen with two
// disposable test accounts (Dirección and Operativo) and fictional insurers.
// It never edits a real insurer, never sends a credential and never prints one.
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const TENANT='alianzas-soluciones',PROJECT='ays-orbit-360-lab',LIVE='https://app.aysseguros.com';
const PREVIEW=/^https:\/\/ays-orbit-360-lab--gi-i66-rc-[a-z0-9-]+\.web\.app$/;
const ROLES=Object.freeze({direccion:'Dirección',operativo:'Operativo'});
const stable=x=>Array.isArray(x)?x.map(stable):x&&typeof x==='object'?Object.fromEntries(Object.keys(x).sort().map(k=>[k,stable(x[k])])):x;
const sha=x=>crypto.createHash('sha256').update(typeof x==='string'||Buffer.isBuffer(x)?x:JSON.stringify(stable(x))).digest('hex');
const same=(a,b)=>JSON.stringify(stable(a))===JSON.stringify(stable(b));
const LEGACY_LOGO='http://example.invalid/i66qa-legacy-logo.png';
const SENTINEL='I66QA_NOT_A_REAL_PASSWORD';

function commandFor(origin){
  if(origin===LIVE)return {name:'orbit360ProductOperationalCommand',region:'us-central1',phase:'live'};
  assert.match(origin,PREVIEW,'EDITOR_QA_ORIGIN');
  return {name:'orbit360ProductOperationalCommandPreview',region:'us-east1',phase:'preview'};
}
function fixture(id,role){
  return {id,tenantId:TENANT,pais:'GT',moneda:'GTQ',nombre:'PRUEBA I66 '+ROLES[role],canonicalName:'PRUEBA I66 '+ROLES[role],
    activo:true,vinculada:true,estado:'Activa',ramos:['Auto'],logo:LEGACY_LOGO,observaciones:'Antes',
    contactos:[
      {id:'i66qa_contact_a',nombre:'Contacto ficticio A',area:'Comercial',email:'a@example.invalid',tel:'000',ext:'',cargo:'Prueba',pais:'GT',canal:'Correo',vigencia:'Vigente',gestionPreferida:'',principal:true,sourceRowId:'i66qa_row_a',provenance:{sourceId:'i66qa_source'}},
      {id:'i66qa_contact_b',nombre:'Contacto ficticio B',area:'Cobros',email:'b@example.invalid',tel:'001',ext:'',cargo:'Prueba',pais:'GT',canal:'WhatsApp',vigencia:'Vigente',gestionPreferida:'',principal:false,sourceRowId:'i66qa_row_b',provenance:{sourceId:'i66qa_source'}}],
    portales:['a','b'].map(k=>({id:'portal_i66qa_'+k,nombre:'Portal ficticio '+k.toUpperCase(),tipo:'Portal general',url:'https://example.invalid/'+k,usuario:'i66qa-'+k,pais:'GT',estadoAcceso:'Sin verificar',responsable:'',ultimaVerificacion:''})),
    cuentas:[],docsRequeridos:[],__syntheticQa:true};
}
async function ready(page){
  await page.waitForFunction(()=>window.Orbit?.productAppP0?.status?.().started===true,null,{timeout:45000});
  await page.waitForFunction(()=>(window.Orbit?.store?.all?.('aseguradoras')||[]).length>0,null,{timeout:60000});
}
async function openEditor(page,id,tab){
  await page.evaluate(x=>{location.hash='#/aseguradoras?ficha='+x;},id);
  await page.waitForSelector(`#asg-ficha[data-id="${id}"]`,{timeout:30000});
  if(!await page.$('#asg-ficha #af-guardar'))await page.click('#asg-ficha #af-editar');
  await page.waitForSelector('#asg-ficha #af-guardar');
  await page.click(`#asg-ficha [data-tab="${tab}"]`);
}
async function save(page,sent,reason){
  const from=sent.length;
  await page.click('#asg-ficha #af-guardar');
  await page.waitForSelector('.drawer-back [data-in]',{timeout:15000});
  await page.fill('.drawer-back [data-in]',reason);
  await page.click('.drawer-back [data-yes]');
  await page.waitForSelector('#asg-ficha #af-editar',{timeout:45000});
  const writes=sent.slice(from).filter(x=>x.mutations?.length);
  assert.equal(writes.length,1,'EDITOR_QA_EXACTLY_ONE_WRITE');
  assert.equal(writes[0].mutations.length,1);
  return writes[0].mutations[0].payload;
}
async function serverRow(page,id,role){
  return page.evaluate(async({id,role,tenant})=>{
    const read=Orbit.productRuntimeBrowserProvidersP0.dependencies().protectedReadPage;let cursor='';
    for(let n=0;n<40;n++){
      const r=await read({collection:'aseguradoras',tenantId:tenant,country:'GT',activeRole:role,pageSize:50,cursor:cursor||undefined});
      const hit=r.rows.find(x=>x.id===id);if(hit)return hit;
      if(!r.nextCursor)return null;cursor=r.nextCursor;
    }
    throw Error('EDITOR_QA_DIRECTORY_BOUND');
  },{id,role:ROLES[role],tenant:TENANT});
}
async function rejected(page,command,input){
  return page.evaluate(async({command,input})=>{
    // Preview's own browser guard is not the evidence: the server must refuse.
    try{await Orbit.productRuntimeBrowserProvidersP0.callFunction(command.name,input,command.region);return '';}
    catch(e){return String(e?.code||e?.message||'ERROR');}
  },{command,input});
}
// Field checks are pure so that a false result can be tested without a browser.
function checksOf({row,fixture:f,payloads,credentialCalls,wire,editor}){
  const contact=id=>(row?.contactos||[]).find(x=>x.nombre===f.contactos.find(c=>c.id===id).nombre);
  const visible=['nombre','area','email','tel','ext','cargo','pais','canal','vigencia','gestionPreferida','principal'];
  const keep=(id,except=[])=>visible.filter(k=>!except.includes(k)).every(k=>same(contact(id)?.[k],f.contactos.find(c=>c.id===id)[k]));
  const sent=id=>(payloads.contact.contactos||[]).find(x=>x.nombre===f.contactos.find(c=>c.id===id).nombre);
  const hidden=id=>['id','sourceRowId','provenance'].every(k=>same(sent(id)?.[k],f.contactos.find(c=>c.id===id)[k]));
  return {
    legacyLogoAllowsOtherFieldEdit:row?.observaciones==='Después'&&row?.logo===LEGACY_LOGO&&!('logo' in payloads.note),
    uneditedContactMetadataPreserved:keep('i66qa_contact_b')&&keep('i66qa_contact_a',['tel'])&&contact('i66qa_contact_a')?.tel==='999'&&hidden('i66qa_contact_a')&&hidden('i66qa_contact_b'),
    clearedCredentialStaysPending:credentialCalls===0&&!wire.includes(SENTINEL)&&row?.portales?.[0]?.responsable==='Responsable ficticio'&&!row?.portales?.[0]?.credentialRef,
    removedPortalCredentialExcluded:credentialCalls===0&&row?.portales?.length===1&&row.portales[0].id==='portal_i66qa_a',
    serverReadbackMatches:!!row&&row.pais==='GT'&&row.nombre===f.nombre,
    editorPermissionConfirmed:editor===true
  };
}
async function runRole(context,{origin,role,email,password,suffix,buildId,log=()=>{}}){
  const command=commandFor(origin),label=ROLES[role];assert.ok(label);
  const id=`i66qa_asg_b4003qa_${role}_${suffix}`,foreign=`i66qa_asg_b4003qa_denied_${role}_${suffix}`;
  assert.match(id,/^i66qa_asg_[a-z0-9_]{4,100}$/);
  const page=await context.newPage(),sent=[],receipts=[];let credentialCalls=0,wire='',created=false,result;
  // A test account must not sign the staff agreements for anyone. The notice is
  // closed for this page only, with the app's own dismiss and no acceptance.
  await page.addLocatorHandler(page.locator('[data-legal-gate]').first(),()=>page.evaluate(()=>{
    document.querySelectorAll('[data-legal-gate]').forEach(n=>{Orbit.legal.dismiss?.(n.getAttribute('data-legal-gate'));n.remove();});}));
  page.on('request',r=>{
    if(r.method()!=='POST')return;const url=r.url(),body=r.postData()||'';
    if(url.endsWith('/'+command.name)){wire+=body;try{sent.push(JSON.parse(body).data);}catch{}}
    if(/orbit360ProductInsurerCredentialCommand/.test(url)&&/import|save|write/i.test(body)){credentialCalls++;wire+=body;}
  });
  const call=input=>page.evaluate(({command,input})=>Orbit.productRuntimeBrowserProvidersP0.callFunction(command.name,input,command.region),{command,input});
  const input=(op,target,payload,activeRole=label)=>({tenantId:TENANT,activeRole,requestId:`i66qa_asg_${op}_${role}_${suffix}`,
    mutations:[{action:op==='create'||op==='country'?'insert':op==='remove'?'remove':'update',collection:'aseguradoras',id:target,payload,auditReason:'Prueba sintética I66'}]});
  try{
    await page.goto(origin+'/#/aseguradoras',{waitUntil:'domcontentloaded',timeout:60000});
    await page.waitForFunction(()=>getComputedStyle(document.getElementById('login')).visibility==='visible',null,{timeout:60000});
    await page.fill('#lg-user',email);await page.fill('#lg-pass',password);
    await page.press('#lg-pass','Enter');
    await ready(page);log('signed-in');
    const uid=await page.evaluate(()=>Orbit.auth.productUser.uid),actorSha256=sha(uid);
    assert.equal(await page.evaluate(()=>Orbit.session.rol()),label,'EDITOR_QA_ACTIVE_ROLE');
    const f=fixture(id,role);
    const create=await call(input('create',id,f));created=true;
    assert.ok(create?.ok===true&&create.serverOwned===true,'EDITOR_QA_CREATE');
    await page.reload({waitUntil:'domcontentloaded'});await ready(page);
    const payloads={};
    await openEditor(page,id,'resumen');
    const editor=await page.evaluate(()=>Orbit.access.can('aseguradoras','edit')===true);
    await page.fill('#af-obs','Después');payloads.note=await save(page,sent,'Prueba: observación con logo antiguo');log('note');
    await openEditor(page,id,'contactos');
    await page.fill('[data-cont="0"] [data-cl]','999');payloads.contact=await save(page,sent,'Prueba: teléfono de contacto');log('contact');
    await openEditor(page,id,'plataformas');
    // Type and clear in one step: a background refresh between the two would
    // redraw the box empty, and an empty box cannot be cleared a second time.
    await page.locator('[data-portal="0"] [data-ppass]').evaluate((el,v)=>{for(const x of [v,'']){el.value=x;el.dispatchEvent(new Event('input',{bubbles:true}));}},SENTINEL);
    await page.fill('[data-portal="0"] [data-presp]','Responsable ficticio');
    await page.fill('[data-portal="1"] [data-ppass]',SENTINEL+'_B');
    await page.click('[data-del="portales:1"]');
    payloads.portal=await save(page,sent,'Prueba: portal retirado');log('portal');
    const observe=async()=>{
      const row=await serverRow(page,id,role);
      const {actualizado,...record}=row||{};
      return {role,actorSha256,country:'GT',tenant:TENANT,authenticated:await page.evaluate(u=>Orbit.auth.productUser?.uid===u,uid),
        origin,buildId,recordSha256:sha(record),...checksOf({row,fixture:f,payloads,credentialCalls,wire,editor})};
    };
    const beforeReload=await observe();
    await page.reload({waitUntil:'domcontentloaded'});await ready(page);
    const afterReload=await observe();log('reloaded');
    const roleCode=await rejected(page,command,input('role',id,{observaciones:'NO DEBE GUARDARSE',__syntheticQa:true},'Asesor'));
    const countryCode=await rejected(page,command,input('country',foreign,{...fixture(foreign,role),pais:'CO'}));
    const denied=c=>/permission-denied/.test(c);
    const untouched=(await serverRow(page,id,role))?.observaciones==='Después';
    result={role,actorSha256,fixtureId:id,mutationReceiptSha256:sha({create:create.eventId,payloads}),beforeReload,afterReload,
      fixtureKind:'synthetic',externalCommunications:0,businessWrites:0,cleanupReadback:false,
      deniedRoleWrite:denied(roleCode)&&untouched,deniedCountryWrite:denied(countryCode),realCredentialsUsed:false};
  }finally{
    if(created){
      const removed=await call(input('remove',id,null)).catch(()=>null);
      const gone=removed?.ok===true&&await serverRow(page,id,role)===null;
      if(result)result.cleanupReadback=gone;else log('cleanup '+(gone?'done':'PENDING '+id));
    }
    await page.close();
  }
  return result;
}
function reportOf(binding,phase,physicalKey,roles){
  return {schema:'GI_I66_FOCAL_INSURER_EDITOR_ROLE_READBACK_V1',phase,
    result:roles.every(r=>r.cleanupReadback&&r.deniedRoleWrite&&r.deniedCountryWrite&&['beforeReload','afterReload'].every(s=>Object.values(r[s]).every(v=>v!==false)))?'PASS':'FAIL',
    requestDigest:binding.focalHosting.requestDigest,compositionTree:binding.compositionTree,artifactDigest:binding.artifactDigest,
    hostingVersion:binding.hostingVersion,sourceSha:binding.sourceSha,buildId:binding.buildId,
    origin:phase==='live'?LIVE:binding.previewUrl,physicalPhaseKey:physicalKey,externalCommunications:0,businessWrites:0,backendChanges:0,roles};
}
module.exports={ROLES,TENANT,PROJECT,LIVE,SENTINEL,LEGACY_LOGO,commandFor,fixture,checksOf,runRole,reportOf,sha};
