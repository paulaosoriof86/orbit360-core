'use strict';
// Native original browser runner only. No synthetic identity creation, login
// bypass, or callable invocation outside the user-authorized isolated runtime.
const assert=require('node:assert/strict'),{createHash}=require('node:crypto');
const req=(x,m)=>assert.ok(x,m);
const h64=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
module.exports=async function run({origin,artifactSha256,runId,openCase,attest,readBack,readAudit,openConsumer,cleanup,openNegative,exerciseNegative}){
 req(/^https:\/\/ays-orbit-360-lab--[a-z0-9-]+\.web\.app$/.test(origin)&&h64(artifactSha256)&&runId,'isolated immutable native artifact');
 const results=[];
 for(const country of ['GT','CO'])for(const width of [390,1366])for(const role of ['Admin','SuperAdmin'])for(const format of ['csv','pdf','xlsx']){
  const spec={country,width,role,format};const {page,fixture,close}=await openCase(spec);
  const errors=[];page.on('pageerror',()=>errors.push('pageerror'));page.on('console',m=>{if(m.type()==='error')errors.push('console')});page.on('response',r=>{if(r.status()>=400)errors.push('response:'+r.status())});
  let confirmed=false;
  try{
   const a=await attest(page,spec);
   req(a.serverVerified===true&&a.synthetic===true&&a.runId===runId&&a.artifactSha256===artifactSha256&&a.country===country&&a.role===role&&a.uid&&a.tenantId&&a.receiptId,'real authorized actor');
   req(page.viewportSize()?.width===width&&new URL(page.url()).origin===origin,'origin/viewport');
   req(/^b4003qa_/.test(fixture.insurerId)&&h64(fixture.sourceHash)&&fixture.documentId==='office_'+fixture.sourceHash&&fixture.fileRef&&fixture.filePath&&fixture.oracleReceipt,'independent bound fixture');
   const before=await readBack(spec,fixture);
   req(before.serverVerified===true&&before.markerCount===0&&h64(before.unrelatedDigest)&&before.receiptId,'readback before');
   await openConsumer(page,'ia',fixture.insurerId);
   const panel=page.locator('[data-office-source-p0]');
   await panel.waitFor({state:'visible'});assert.equal(await panel.count(),1);
   await panel.getByLabel('Aseguradora',{exact:true}).selectOption(fixture.insurerId);
   await panel.getByLabel('Documento ya vinculado').selectOption(fixture.fileRef);
   await panel.getByLabel('Copia exacta del documento original').setInputFiles(fixture.filePath);
   if(format==='csv')await panel.getByLabel('Tipo de fuente CSV').selectOption(fixture.sourceType);
   await panel.getByLabel('Motivo de revisión').fill('QA sintética autorizada del escritor documental');
   await panel.getByRole('button',{name:'Verificar archivo vinculado'}).click();
   await panel.getByText('Pendiente de confirmación humana.',{exact:false}).waitFor({state:'visible'});
   const label=format==='csv'?fixture.rowCount+' filas verificadas':format==='pdf'?fixture.pageCount+' páginas inspeccionadas con texto':fixture.sheetCount+' hojas inspeccionadas; '+fixture.factCount+' hechos candidatos sin validar';
   req((await panel.innerText()).includes(label),'actual parser/UI manifest');
   const preConfirm=await readBack(spec,fixture);req(preConfirm.serverVerified===true&&preConfirm.markerCount===0&&preConfirm.unrelatedDigest===before.unrelatedDigest,'prepare zero writes');
   await panel.getByRole('checkbox').check();await panel.getByRole('button',{name:'Confirmar revisión'}).click();
   await panel.getByText('Marcador confirmado en servidor.',{exact:false}).waitFor({state:'visible'});
   confirmed=true;
   const written=await readBack(spec,fixture);
   const m=written.marker;
   req(written.serverVerified===true&&written.markerCount===1&&written.unrelatedDigest===before.unrelatedDigest&&written.receiptId&&m.documentId===fixture.documentId&&m.sourceHash===fixture.sourceHash&&m.tenantId===a.tenantId&&m.pais===country&&m.aseguradoraId===fixture.insurerId&&m.estado==='requiere_validacion'&&m.habilitadoCotizador===false&&m.habilitadoComparativo===false,'single exact persisted marker');
   await page.reload();await page.waitForFunction(()=>Orbit.officeDocumentRuntimeP0&&Orbit.auth?.productUser?.uid);
   for(const route of ['aseguradoras','cotizador','comparativo','ia']){
    await openConsumer(page,route,fixture.insurerId);
    const p=page.locator('[data-office-source-p0]');await p.waitFor({state:'visible'});
    const choice=p.getByLabel('Aseguradora',{exact:true});
    if(await choice.inputValue()!==fixture.insurerId)await choice.selectOption(fixture.insurerId);
    await p.getByText('Requiere validación. No habilitado para Cotizador ni Comparativo.',{exact:false}).waitFor({state:'visible'});
    const rows=await page.evaluate(({route,id})=>Orbit.officeDocumentRuntimeP0.read(Orbit.officeDocumentRuntimeP0.context(route,false),id),{route,id:fixture.insurerId});
    assert.ok(rows.some(r=>r.documentId===fixture.documentId&&r.quoteEnabled===false&&r.comparisonEnabled===false),'same actual owner projection');
    req(await p.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'responsive');
   }
   const audit=await readAudit(spec,fixture,a.receiptId);req(audit.complete===true&&audit.serverRead===true&&audit.runId===runId&&audit.markerWrites===1&&audit.otherBusinessWrites===0&&audit.receiptId&&!errors.length,'native audit/browser');
   results.push({spec,actorReceipt:a.receiptId,before:before.receiptId,after:written.receiptId,audit:audit.receiptId});
  }finally{
   // Runtime-owned synthetic cleanup, never a live or real-business write.
   // Reconcile even on lost ack; no automatic replay of confirmation.
   const clean=await cleanup(spec,fixture,{confirmed});
   req(clean.serverVerified===true&&clean.syntheticOnly===true&&clean.receiptId,'isolated cleanup reconciliation');
   await close();
  }
 }
 assert.equal(results.length,24,'positive coverage');
 const negatives=[];
 for(const scenario of ['revoked','denied_role','wrong_tenant','wrong_country','wrong_source_hash','stale_revision','duplicate','lost_ack','scanned_pdf','legacy_xls','parser_runtime_absent']){
  const c=await openNegative(scenario);
  try{
   const p=await exerciseNegative(c,scenario);
   req(p.serverVerified===true&&p.runId===runId&&p.artifactSha256===artifactSha256&&p.receiptId&&p.noUnauthorizedWrites===true&&p.noReplay===true&&p.noQuoteEnablement===true&&p.expectedStateObserved===true,'negative '+scenario);
   negatives.push({scenario,receiptId:p.receiptId});
  }finally{await c.close();}
 }
 const result={runId,artifactSha256,origin,results,negatives};return {...result,sha256:createHash('sha256').update(JSON.stringify(result)).digest('hex')};
};
