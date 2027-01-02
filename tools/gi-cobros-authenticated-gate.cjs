'use strict';
// Invoked inside the authenticated owner harness. No login, data mutation or claim.
const assert=require('node:assert/strict');
const digest=value=>require('node:crypto').createHash('sha256').update(value).digest('hex');
const check=(condition,code)=>assert.ok(condition,code);
module.exports=async function run({origin,openCase,attest,financialSnapshot,readAudit,artifactSha256,runId}){
 check(/^https:\/\/ays-orbit-360-lab--[a-z0-9-]+\.web\.app$/.test(origin),'isolated origin only');
 check(/^[0-9a-f]{64}$/.test(artifactSha256)&&runId,'native identity');
 const results=[];
 for(const country of ['GT','CO'])for(const role of ['Operativo','Admin'])for(const width of [390,1366]){
  for(const scenario of ['linked','missingOrdinal','crossTenant','crossCountry','denied','currencyMismatch','partial']){
   const spec={country,role,width,scenario};
   const {page,expected:e,close}=await openCase(spec);
   const errors=[];
   page.on('pageerror',()=>errors.push('pageerror'));
   page.on('console',m=>{if(m.type()==='error')errors.push('console')});
   page.on('response',r=>{if(r.status()>=400)errors.push(r.status())});
   try{
    const proof=await attest(page,spec);
    check(proof.runId===runId&&proof.artifactSha256===artifactSha256&&proof.serverVerified===true&&proof.isolated===true&&proof.uid&&proof.tenantId&&proof.role===role&&proof.country===country&&proof.receiptId,'attestation');
    check(page.viewportSize().width===width&&new URL(page.url()).origin===origin,'viewport/origin');
    check(e.sourceReceipt&&e.cobroId&&e.currency===(country==='GT'?'GTQ':'COP'),'independent oracle');
    const before=await financialSnapshot(spec);
    check(/^[0-9a-f]{64}$/.test(before),'snapshot');
    for(let pass=0;pass<2;pass++){
     if(pass)await page.reload();
     await page.waitForFunction(()=>window.Orbit?.store?._productStatus?.().ready===true && ['cobros','polizas','clientes','recibosEsperados'].every(k=>Orbit.store._productStatus().serverConfirmedCollections.includes(k)));
     check(new URL(page.url()).origin===origin,'origin drift');
     const actor=await page.evaluate(()=>[Orbit.auth.productUser.uid,Orbit.auth.productUser.tenantId,Orbit.session.rol(),Orbit.pais]);
     check(JSON.stringify(actor)===JSON.stringify([proof.uid,proof.tenantId,role,country]),'actor drift');
     const reject=['crossTenant','crossCountry','denied'].includes(scenario);
     if(reject){
      check(await page.evaluate(async id=>(await Orbit.store.confirmedCobroDetail(id))===null,e.cobroId),'scope leak');
      check(!await page.locator('#cob-det').count(),'drawer leak');
      continue;
     }
     await page.locator('tr[data-row-country]').first().waitFor();
     const row=page.locator('tr[data-row-country="'+country+'"][onclick]').filter({hasText:e.uniqueRowText});
     check(e.uniqueRowText&&await row.count()===1,'ambiguous row');
     check((await row.getAttribute('onclick')).includes("cobros.detalle('"+e.cobroId+"')"),'row mismatch');
     await row.click();
     const drawer=page.locator('#cob-det');
     await drawer.waitFor({state:'visible'});
     check(await drawer.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'overflow');
     const actual=(await drawer.locator('.vp-dtbl td.num').allTextContents()).map(x=>x.trim());
     check(Array.isArray(e.amounts)&&e.amounts.length===6&&e.amounts[5]!=null,'amounts');
     const expected=e.amounts.map(v=>{
      if(v===null)return 'No informado';
      check(Number.isSafeInteger(v),'minor units');
      const digits=country==='CO'&&v%100===0?0:2;
      return (country==='GT'?'Q ':'$ ')+(v/100).toLocaleString('es-GT',{minimumFractionDigits:digits,maximumFractionDigits:2});
     });
     check(JSON.stringify(actual)===JSON.stringify(expected),'breakdown');
     if(scenario==='linked')check(e.amounts.every(Number.isSafeInteger)&&e.amounts.slice(0,5).reduce((a,b)=>a+b,0)===e.amounts[5],'sum');
     if(['currencyMismatch','partial'].includes(scenario))check(e.amounts.slice(0,5).includes(null),'unsafe supplement');
     await drawer.locator('#cd-x').click();
    }
    if(['linked','missingOrdinal'].includes(scenario)){
     await e.openC360Receipts(page);
     check(new URL(page.url()).origin===origin,'navigation');
     check(/^[a-zA-Z0-9_-]+$/.test(e.receiptId),'receipt id');
     const cell=page.locator('tr[data-rp-receipt-id="'+e.receiptId+'"] td:nth-child(3)');
     check((await cell.innerText()).trim()===(scenario==='missingOrdinal'?'Numeración pendiente':e.ordinal),'receipt numbering');
    }
    check(await financialSnapshot(spec)===before,'financial drift');
    const audit=await readAudit(spec,proof.receiptId);
    check(audit.complete===true&&audit.runId===runId&&audit.writes===0&&audit.receiptId&&audit.serverRead===true&&!errors.length,'audit');
    results.push({...spec,proof:proof.receiptId,audit:audit.receiptId,snapshot:before});
   }finally{await close()}
  }
 }
 check(results.length===56,'coverage');
 return {artifactSha256,runId,results,sha256:digest(JSON.stringify(results))};
};
