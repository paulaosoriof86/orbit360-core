'use strict';
// Role readback for the screen batch. Two disposable test accounts open the
// improved screens over the data their role may read and close them unsaved.
// Nothing is written: any call that is not a known read is stopped in the
// browser and fails the evidence. The report holds no client or policy data.
const assert=require('node:assert/strict');
const {ROLES,TENANT,LIVE,commandFor,sha}=require('./gravicentra-i66-insurer-editor-role-qa.cjs');
const SCOPE='PAYMENTS_POLICIES_AND_CLIENT_SCREENS',SCHEMA='GI_I66_FOCAL_SCREEN_BATCH_ROLE_READBACK_V1';
const CHECKS=Object.freeze(['startupComplete','paymentsListReady','futureBalanceProven','receiptsNumberedInOrder','receiptBreakdownHonest',
  'documentaryPaymentForm','policyDetailOpens','effectiveCancellationFormOpens','directEndorsementFormOpens','directRenewalFormOpens',
  'unchangedClientWritesNothing','noScreenErrors','noWriteAttempted']);
// The corrections release repeats every check above and opens, unsaved, what
// it adds: correct an applied payment, edit the plan of a policy with payments and
// tax by line of business. The test accounts have no access to claims.
const CORRECTION_SCOPE='APPLIED_PAYMENT_AND_PLAN_CORRECTION';
const CORRECTION_CHECKS=Object.freeze(['appliedPaymentCorrectionForm','paidPolicyPlanEditable','taxByLineOfBusiness']);
// The premium release repeats all of it over the new layer and reads a fixed
// sample of an insurer report in memory. Claims stay closed for these accounts.
const PREMIUM_SCOPE='PREMIUM_DESIGN_AND_CLAIMS_IMPORT';
const PREMIUM_CHECKS=Object.freeze(['premiumLayerLoaded','premiumModuleHeader','claimsReportUnderstood']);
// Later releases also measure the windows themselves on a wide screen: a form
// that opens but sits in a corner, or cannot be read, is a failed release.
const WINDOWS_SCOPE='WINDOWS_AND_ACCUMULATED_SCREENS';
const WINDOWS_CHECKS=Object.freeze(['windowsFitScreen','tabsComplete']);
const geometry=require('./gravicentra-i66-window-geometry.cjs');
const CHECKS_BY_SCOPE=Object.freeze({[WINDOWS_SCOPE]:Object.freeze([...CHECKS,...CORRECTION_CHECKS,...PREMIUM_CHECKS,...WINDOWS_CHECKS]),[SCOPE]:CHECKS,[CORRECTION_SCOPE]:Object.freeze([...CHECKS,...CORRECTION_CHECKS]),
  [PREMIUM_SCOPE]:Object.freeze([...CHECKS,...CORRECTION_CHECKS,...PREMIUM_CHECKS])});
const READS=/^orbit360(ScopedPolicyRead|GetAdvisorOpsInbox|[A-Za-z]*(Status|Read|List|ListFolder|Directory|Roster|Context|Snapshot))(Preview)?$/;

const SETTINGS=/^orbit360Tenant(Branding|DomainConfig)(Preview)?$/;
// A call is a read when its name says so and it carries no mutation. The two
// settings functions read and write under one name, so only "get" is a read.
// Signing in also refreshes the test account's own session state.
function isRead(name,data){
  if(!data||typeof data!=='object'||data.mutations)return false;
  if(name==='orbit360ProvisionTeamAccess')return data.operation==='sync_self_auth_state';
  return SETTINGS.test(name)?data.action==='get':READS.test(name)&&(!data.action||/^(read|list|get|status)/i.test(data.action));
}

async function signIn(page,{origin,email,password}){
  await page.addLocatorHandler(page.locator('[data-legal-gate]').first(),()=>page.evaluate(()=>{
    document.querySelectorAll('[data-legal-gate]').forEach(n=>{Orbit.legal.dismiss?.(n.getAttribute('data-legal-gate'));n.remove();});}));
  await page.goto(origin+'/#/inicio',{waitUntil:'domcontentloaded',timeout:60000});
  await page.waitForFunction(()=>getComputedStyle(document.getElementById('login')).visibility==='visible',null,{timeout:60000});
  await page.fill('#lg-user',email);await page.fill('#lg-pass',password);await page.press('#lg-pass','Enter');
}
async function ready(page){
  await page.waitForFunction(()=>window.Orbit?.productAppP0?.status?.().started===true,null,{timeout:60000});
  await page.waitForFunction(()=>['clientes','polizas','recibosEsperados','carteraPrimas'].every(c=>(window.Orbit.store.all(c)||[]).length>0),null,{timeout:90000});
}
// Selects records by shape, never by name or number.
function pick(){
  const S=Orbit.store,all=c=>S.all(c)||[],ctx=Orbit.q.portfolioAmountContext();
  const future=all('carteraPrimas').filter(r=>/^futuro[_ ]pendiente$/i.test(String(ctx.receiptsById.get(String(r.reciboId||r.receiptId||''))?.estadoOperativo||'')));
  const proven=future.find(r=>Orbit.q.portfolioAmountProof(r,ctx).source==='MATCHED_EXPECTED_RECEIPT_CONTRACTUAL_AMOUNT');
  const policies=all('polizas').filter(p=>p.pais==='GT'&&p.estado==='Vigente'&&p.clienteId&&S.get('clientes',p.clienteId));
  const receipts=id=>all('recibosEsperados').filter(r=>r.polizaId===id);
  const policy=policies.find(p=>receipts(p.id).length>1)||null;
  const own=proven&&S.get('recibosEsperados',proven.reciboId||proven.receiptId);
  const applied=r=>r&&/^pagado$/i.test(String(r.estado||''));
  const paid=policies.map(p=>receipts(p.id)).find(rows=>rows.length>1&&rows.some(applied)&&rows.some(r=>!applied(r)))||[];
  return {policyId:policy?.id||'',clientId:policy?.clienteId||'',receiptId:own?.id||'',paidReceiptId:paid.find(applied)?.id||'',paidPolicyId:paid[0]?.polizaId||''};
}
async function form(page,open,selector,arg){
  await page.evaluate(open,arg);
  await page.waitForSelector(selector,{state:'attached',timeout:20000});
  const seen=await page.$(selector)!==null;
  await page.evaluate(()=>document.querySelectorAll('.drawer-back').forEach(n=>n.remove()));
  return seen;
}
// Opens, unsaved, one window of each family and measures it.
async function windowsFit(page,at,log){
  const close=()=>page.evaluate(()=>document.querySelectorAll('.drawer-back').forEach(n=>n.remove()));
  const open={
    business:['leads',()=>{const n=(Orbit.store.all('negocios')||[])[0];if(n)Orbit.ciclo.openNegocio(n.id);return !!n;}],
    management:['ops',()=>{const g=(Orbit.store.all('gestiones')||[])[0];if(g)Orbit.ciclo.openGestion(g.id);return !!g;}],
    conciliation:['conciliaciones',()=>{const b=document.querySelector('[data-conc-id]');if(b)b.click();return !!b;}],
    renewal:['renovaciones',id=>{Orbit.renewalDirect.open({sourcePolicyId:id,polizaId:id,workflowType:'renewal_accepted',acceptedConfirmed:false},{confirmAcceptance:async()=>{throw Error('QA_READ_ONLY');}});return true;}],
    endorsement:['polizas',id=>{Orbit.modules.cliente360.endoso(id);return true;}],
    payment:['cobros',()=>{const c=(Orbit.store.all('cobros')||[]).find(x=>x.clienteId);if(c)Orbit.modules.cobros.detalle(c.id);return !!c;}]};
  let measured=0,good=true;
  for(const [name,[route,run]] of Object.entries(open)){
    await close();await page.evaluate(r=>{location.hash='#/'+r;},route);await page.waitForTimeout(2500);
    if(!await page.evaluate(run,at.policyId).catch(()=>false)){log('window '+name+' without-record');continue;}
    await page.waitForSelector('.drawer-back.open>*',{timeout:20000});await page.waitForTimeout(900);
    const seen=await page.evaluate(geometry),bad=seen.flatMap(w=>w.bad.map(x=>x.split('"')[0]));
    measured+=seen.length;if(!seen.length||bad.length){good=false;log('window '+name+' '+(bad.join(' ')||'not-visible').replace(/[^\w .:-]+/g,'_').slice(0,120));}
  }
  await close();return good&&measured>=3;
}
async function inspect(page,probe,phase,log,scope=SCOPE){
  const out={},step=async(name,run)=>{try{out[name]=await run()===true;}catch(e){out[name]=false;log(name+' '+String(e.message||e).split('\n')[0].replace(/[^\w .:#-]+/g,'_').slice(0,140));}};
  const at=await page.evaluate(pick);
  await step('startupComplete',()=>page.evaluate(()=>{const s=Orbit.productAppP0.status();return s.started===true&&!s.error;}));
  await step('paymentsListReady',async()=>{
    await page.evaluate(()=>{location.hash='#/cobros';});
    await page.waitForSelector('[data-cobros-financial-readiness="ready"] table tbody tr.clickable',{timeout:45000});return true;});
  await step('futureBalanceProven',async()=>at.receiptId!=='');
  // Preview keeps real receipts read-only, so there the form must be refused.
  await step('documentaryPaymentForm',async()=>{
    if(phase==='live')return form(page,id=>Orbit.modules.cobros.aplicarPago(id),'#cob-pay #pm-source option[value="commission_statement"]',at.receiptId);
    await page.evaluate(id=>Orbit.modules.cobros.aplicarPago(id),at.receiptId);
    await page.waitForFunction(()=>/registros reales son solo lectura/.test(document.body.innerText),null,{timeout:10000});
    return await page.$('#cob-pay')===null;});
  await step('receiptBreakdownHonest',()=>page.evaluate(async()=>{
    // A component that the source does not report must never read as zero.
    const c=(Orbit.store.all('cobros')||[]).find(x=>x.iva==null&&x.clienteId);if(!c)return true;
    // The detail opens once the server confirms the receipt, so wait for it.
    Orbit.modules.cobros.detalle(c.id);let ok=false;
    for(let i=0;i<60&&!ok;i++){ok=/No informado/.test(document.body.textContent);if(!ok)await new Promise(r=>setTimeout(r,250));}
    document.querySelectorAll('.drawer-back').forEach(n=>n.remove());return ok;}));
  await step('policyDetailOpens',async()=>{
    await page.evaluate(id=>Orbit.modules.cliente360.verPoliza(id),at.policyId);
    await page.waitForSelector('[data-policy-fullpage="1"]',{timeout:30000});return true;});
  await step('receiptsNumberedInOrder',()=>page.evaluate(id=>{
    const n=(Orbit.store.all('recibosEsperados')||[]).filter(r=>r.polizaId===id).length;
    const labels=[...document.querySelectorAll('[data-policy-fullpage="1"] tr')].map(r=>/(?:^|\s)(\d{1,2})\s*(?:\/|de)\s*(\d{1,2})(?:\s|$)/.exec(r.innerText)).filter(Boolean).map(m=>+m[1]);
    return n>1&&labels.length>1&&labels.every((x,i)=>!i||x>=labels[i-1]);},at.policyId));
  await step('effectiveCancellationFormOpens',()=>form(page,()=>document.querySelector('[data-policy-cancellation-effective]').click(),'[data-cancellation-context] [data-cancellation-policy]'));
  await step('directEndorsementFormOpens',()=>form(page,id=>Orbit.modules.cliente360.endoso(id),'[data-direct]',at.policyId));
  await step('directRenewalFormOpens',()=>form(page,id=>{Orbit.renewalDirect.open({sourcePolicyId:id,polizaId:id,workflowType:'renewal_accepted',acceptedConfirmed:false},{confirmAcceptance:async()=>{throw Error('QA_READ_ONLY');}});},'#rend-payments,#reni-payments',at.policyId));
  await step('unchangedClientWritesNothing',async()=>{
    const from=probe.stopped.length;
    await page.evaluate(id=>Orbit.modules.cliente360.edit(id),at.clientId);
    await page.click('#ce-save',{timeout:20000});
    await page.waitForFunction(()=>/No hay cambios/.test(document.body.innerText),null,{timeout:10000});
    await page.evaluate(()=>document.querySelectorAll('.drawer-back').forEach(n=>n.remove()));
    return probe.stopped.length===from;});
  if(scope===PREMIUM_SCOPE||scope===WINDOWS_SCOPE){
    await step('premiumLayerLoaded',async()=>{
      await page.waitForFunction(()=>{const i=[...document.querySelectorAll('#sidebar .nav-ico img')];return i.length>3&&i.every(x=>x.complete&&x.naturalWidth>0);},null,{timeout:20000});
      return page.evaluate(()=>[...document.styleSheets].some(x=>/styles\/premium\.css/.test(x.href||'')));});
    await step('premiumModuleHeader',async()=>{
      await page.evaluate(()=>{location.hash='#/polizas';});
      await page.waitForFunction(()=>{const i=document.querySelector('#host .mod-band .mb-ico img');return i&&i.complete&&i.naturalWidth>0;},null,{timeout:30000});return true;});
    await step('claimsReportUnderstood',()=>page.evaluate(()=>{
      const C=Orbit.claimsImport,p=C.parse('RAMO,POLIZA,RECLAMO,COBERTURA,FEC_SINIESTRO,DESCR_SINIESTRO,RESERVA\nAU,001,0009,Robo,14/03/2026,Robo de espejo, sin testigos,800'),m=C.mapColumns(p.headers).map;
      return p.headers[m.numero]==='RECLAMO'&&p.headers[m.fechaSiniestro]==='FEC_SINIESTRO'&&p.rows.length===1;}));
  }
  if(scope===CORRECTION_SCOPE||scope===PREMIUM_SCOPE||scope===WINDOWS_SCOPE){
    await step('appliedPaymentCorrectionForm',async()=>{
      assert.ok(at.paidReceiptId,'NO_PAID_RECEIPT');
      if(phase==='live')return form(page,id=>Orbit.modules.cobros.corregirPago(id),'#cob-fix [data-fix-reason]',at.paidReceiptId);
      await page.evaluate(()=>{const add=n=>{const t=n.textContent||'';if(/registros reales son solo lectura/.test(t))window.__qaReadOnly=true;};window.__qaReadOnly=false;
        new MutationObserver(m=>m.forEach(x=>x.addedNodes.forEach(add))).observe(document.body,{childList:true,subtree:true});});
      await page.evaluate(id=>Orbit.modules.cobros.corregirPago(id),at.paidReceiptId);
      await page.waitForFunction(()=>window.__qaReadOnly===true||/registros reales son solo lectura/.test(document.body.innerText),null,{timeout:10000});
      return await page.$('#cob-fix')===null;});
    await step('paidPolicyPlanEditable',async()=>{
      assert.ok(at.paidPolicyId,'NO_PAID_POLICY');
      await page.evaluate(id=>Orbit.modules.cliente360.editarPoliza(id),at.paidPolicyId);
      await page.waitForSelector('#policy-v1199 [data-save]',{timeout:20000});
      const open=await page.evaluate(()=>['[data-installments]','[data-frequency]','[data-tax]','[data-net]'].every(k=>{const x=document.querySelector('#policy-v1199 '+k);return x&&!x.disabled&&!x.readOnly;}));
      await page.evaluate(()=>document.querySelectorAll('.drawer-back').forEach(n=>n.remove()));return open;});
    await step('taxByLineOfBusiness',()=>page.evaluate(()=>Orbit.primas.cfgPais('CO','Vida').iva===0&&Orbit.primas.cfgPais('CO','Autos').iva>0&&Orbit.primas.cfgPais('GT','Vida').iva>0));
  }
  if(scope===WINDOWS_SCOPE){
    const size=page.viewportSize();await page.setViewportSize({width:1920,height:920});
    await step('windowsFitScreen',()=>windowsFit(page,at,log));
    await step('tabsComplete',async()=>{
      for(const route of ['comisiones','finanzas']){
        await page.evaluate(r=>{location.hash='#/'+r;},route);await page.waitForTimeout(2000);
        if(await page.evaluate(()=>[...document.querySelectorAll('#host .tabs')].some(t=>t.scrollWidth>t.clientWidth+4)))return false;
      }return true;});
    if(size)await page.setViewportSize(size);
  }
  out.noScreenErrors=probe.errors.length===0;out.noWriteAttempted=probe.stopped.length===0;
  return out;
}
async function runRole(context,{origin,role,email,password,buildId,scope=SCOPE,log=()=>{}}){
  const {phase}=commandFor(origin);const label=ROLES[role];assert.ok(label);
  const probe={errors:[],stopped:[],reads:0},page=await context.newPage();
  // The client form asks for a reason before it compares the fields.
  page.on('dialog',d=>d.type()==='prompt'?d.accept('Prueba de solo lectura'):d.dismiss());
  page.on('pageerror',e=>{probe.errors.push(1);log('screen-error '+String(e.message).replace(/[^\w .:-]+/g,'_').slice(0,120));});
  await page.route(/\.cloudfunctions\.net\/|\.run\.app\//,async route=>{
    const request=route.request();if(request.method()!=='POST')return route.fallback();
    const name=new URL(request.url()).pathname.split('/').pop();let data;try{data=JSON.parse(request.postData()||'{}').data;}catch{}
    if(isRead(name,data)){probe.reads++;return route.fallback();}
    probe.stopped.push(name);log('stopped '+name);return route.abort();
  });
  try{
    await signIn(page,{origin,email,password});await ready(page);log('signed-in');
    const uid=await page.evaluate(()=>Orbit.auth.productUser.uid),actorSha256=sha(uid);
    assert.equal(await page.evaluate(()=>Orbit.session.rol()),label,'SCREEN_QA_ACTIVE_ROLE');
    const observe=async()=>({role,actorSha256,country:'GT',tenant:TENANT,authenticated:await page.evaluate(u=>Orbit.auth.productUser?.uid===u,uid),
      origin,buildId,...await inspect(page,probe,phase,log,scope)});
    const beforeReload=await observe();await page.reload({waitUntil:'domcontentloaded'});await ready(page);
    const afterReload=await observe();log('reloaded');
    return {role,actorSha256,beforeReload,afterReload,fixtureKind:'read-only',protectedReads:probe.reads,externalCommunications:0,businessWrites:probe.stopped.length};
  }finally{await page.close();}
}
function reportOf(binding,phase,physicalKey,roles,scope=SCOPE){
  const checks=CHECKS_BY_SCOPE[scope];assert.ok(checks,'SCREEN_QA_SCOPE');
  const good=roles.length===2&&roles.every(r=>r.businessWrites===0&&r.protectedReads>0&&['beforeReload','afterReload'].every(s=>checks.every(k=>r[s][k]===true)));
  return {schema:SCHEMA,phase,result:good?'PASS':'FAIL',
    requestDigest:binding.focalHosting.requestDigest,compositionTree:binding.compositionTree,artifactDigest:binding.artifactDigest,
    hostingVersion:binding.hostingVersion,sourceSha:binding.sourceSha,buildId:binding.buildId,origin:phase==='live'?LIVE:binding.previewUrl,
    physicalPhaseKey:physicalKey,externalCommunications:0,businessWrites:roles.reduce((n,r)=>n+r.businessWrites,0),backendChanges:0,roles};
}
module.exports={SCOPE,CORRECTION_SCOPE,PREMIUM_SCOPE,WINDOWS_SCOPE,SCHEMA,CHECKS,CHECKS_BY_SCOPE,isRead,runRole,reportOf};
