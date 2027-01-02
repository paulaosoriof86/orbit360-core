'use strict';
// New tests only: real binary fixture parsing; auth transports are explicitly
// local fixture contracts, not native authentication or persistence.
const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {execFileSync}=require('node:child_process'),{createHash,webcrypto}=require('node:crypto');
const createNativeProvider=require('../functions/gi-office-native-p09b-provider.cjs');
const root=path.resolve(__dirname,'..'),dir=fs.mkdtempSync(path.join(os.tmpdir(),'gi-office-actual-fixtures-'));
const version='gi-office-p04-p07b-bound-20261225.1';
const fp='a'.repeat(64),rev='1234.000000001',id='insurer_fixture',refId='synthetic_file_id_1234567890';
const sha=b=>createHash('sha256').update(b).digest('hex');
execFileSync('python3',['-c',`
from pathlib import Path
import fitz,openpyxl,sys,zipfile
root=Path(sys.argv[1])
for name,blank in [('source.pdf',False),('partial.pdf',True),('scan.pdf',True)]:
 d=fitz.open()
 if name!='scan.pdf':
  p=d.new_page()
  p.insert_text((50,70),'PRUEBA SINTETICA - SEGURO DE AUTOMOVIL',fontsize=14)
  for i,t in enumerate(['Coberturas identificadas para revision documental. Prima total de ejemplo.','Condiciones generales y formas de pago de un documento de prueba.','Seccion de beneficios y exclusiones; sin datos de personas reales.','El resultado requiere validacion humana y no habilita cotizaciones.']):
   p.insert_text((50,105+i*25),t,fontsize=11)
 if blank:d.new_page()
 d.save(root/name);d.close()
w=openpyxl.Workbook();s=w.active;s.title='Tarifas';s.append(['Concepto','Monto']);s.append(['Prima neta',1000]);s.append(['IVA',120]);s.append(['Prima total','=SUM(B2:B3)']);s.append(['Deducible',250]);s2=w.create_sheet('Coberturas');s2.append(['Beneficio','Condicion']);s2.append(['Asistencia','Prueba sintetica']);w.save(root/'source.xlsx')
# Equivalent valid relative targets and external target negatives in new fixtures only.
with zipfile.ZipFile(root/'source.xlsx') as a:
 for name,mode in [('relative.xlsx','relative'),('external.xlsx','external')]:
  with zipfile.ZipFile(root/name,'w',zipfile.ZIP_DEFLATED) as b:
   for n in a.namelist():
    raw=a.read(n)
    if n=='xl/_rels/workbook.xml.rels':
     if mode=='relative':raw=raw.replace(b'Target="/xl/',b'Target="')
     else:raw=raw.replace(b'Target="/xl/worksheets/sheet1.xml"',b'Target="https://fixture.invalid/sheet1.xml" TargetMode="External"')
    b.writestr(n,raw)
with zipfile.ZipFile(root/'source.xlsx') as a:
 with zipfile.ZipFile(root/'duplicate.xlsx','w',zipfile.ZIP_DEFLATED) as b:
  for item in a.infolist():b.writestr(item.filename,a.read(item.filename))
  b.writestr('xl/workbook.xml',a.read('xl/workbook.xml'))
(root/'corrupt.xlsx').write_bytes(b'not-a-workbook')
(root/'old.xls').write_bytes(b'old-format-fixture')
`,dir],{stdio:'pipe'});
test.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
function harness(name,{country='GT',connected=true,wrongProof=false,wrongFile=false,scopeDrift=false,unauthorizedRuntime=false}={}){
 const bytes=fs.readFileSync(path.join(dir,name)),hash=sha(bytes);
 const u={uid:'uid-fixture',tenantId:'synthetic-'+country,roles:['Admin'],countries:[country],productReadOnly:true};
 const row={id,tenantId:u.tenantId,pais:country,nombre:'Aseguradora sintetica',documentos:[{fileId:refId,documentRef:refId,nombre:name}]};
 const ref={tenantId:u.tenantId,pais:country,aseguradoraId:id,documentId:'office_'+hash,sourceHash:hash,fileRef:refId};
 const calls=[];let opened=0;
 const store={get:()=>row,all:()=>[row],_productStatus:()=>({tenantId:u.tenantId,serverConfirmedCollections:['aseguradoras'],snapshotSources:{aseguradoras:'server'},deniedCollections:[],snapshotErrors:{}}),insert(){throw Error('NO_WRITE')},update(){throw Error('NO_WRITE')}};
 const O={auth:{productUser:u},session:{rol:()=> 'Admin'},route:{key:'ia'},store,access:{can:()=>true,canView:()=>true,scopedStore:()=>store},secureResources:{registerDocumentProvider(){}},productRuntimeBrowserProvidersP0:{callFunction:async(name,payload)=>{calls.push(name);assert.ok(name.includes('ReadPreview'));assert.equal(payload.officeSourceReview.reference.sourceHash,hash);const extraction=payload.officeSourceReview.extraction;
  if(extraction){
   assert.deepEqual([extraction.reviewFingerprint,extraction.reviewRevision],[fp,rev]);
   const manifest=await provider.execute(extraction.task,{...ref,reviewFingerprint:fp,reviewRevision:rev,includeSensitiveValues:false,executeEmbeddedContent:false});
   return {ok:true,code:'BOUND_DOCUMENT_MANIFEST_ONLY',persistent:false,writeAllowed:false,manifest};
  }
  return {ok:true,code:'BOUND_FILE_REVIEW_ONLY',persistent:false,writeAllowed:false,revision:rev,fingerprint:fp,parserStatus:connected?await provider.status():null}}}};
 const provider=createNativeProvider({parserPath:path.join(root,'tools/gi-office-bound-p04-p07b.py'),runtimeAttest:async()=>({serverVerified:true,authorized:!unauthorizedRuntime,version,receiptId:'fixture-runtime-receipt'}),openBoundFile:async req=>{
  opened++;assert.deepEqual(req.reference,ref);assert.equal(req.reviewFingerprint,fp);assert.equal(req.reviewRevision,rev);
  return {bytes:wrongFile?Buffer.from('wrong'):bytes,extension:path.extname(name),proof:{serverVerified:!wrongProof,actorUidHash:scopeDrift?sha('other-actor'):sha(u.uid),receiptId:'fixture-bound-source-receipt',reference:ref,reviewFingerprint:fp,reviewRevision:rev,writeAllowed:false}};
 }});
 const ctx=vm.createContext({Orbit:O,crypto:webcrypto,TextDecoder,TextEncoder,URL,console,location:{hostname:'ays-orbit-360-lab--office-fixture.web.app',origin:'https://ays-orbit-360-lab--office-fixture.web.app',href:'https://ays-orbit-360-lab--office-fixture.web.app/#/ia'},__ORBIT360_PRODUCT_PUBLIC_CONFIG__:{tenantHint:u.tenantId},document:{addEventListener(){}},setTimeout:()=>0,setInterval:()=>0,clearInterval:()=>{},File});
 ctx.window=ctx;
 for(const n of ['document-source-contract-p04','excel-workbook-adapter-p04','document-source-wire-p05','extraction-proposal-p05','document-intelligence-router-p08','recurring-insurance-document-extractor','product-drive-document-provider-p0','document-provider-registry-p09','document-provider-bridge-p09b','office-document-runtime-p0'])vm.runInContext(fs.readFileSync(path.join(root,'orbit360-platform/core/'+n+'.js'),'utf8'),ctx,{filename:n+'.js'});
 const api=O.officeDocumentRuntimeP0;return {calls,ref,provider,opened:()=>opened,prepare:()=>api.prepare(api.context('ia',true),id,refId,new File([bytes],name),'supporting_document','Revisión sintética')};
}
test('real PDF bytes traverse original P07b, P09/P08 and bound Office prepare',async()=>{
 const h=harness('source.pdf'),p=await h.prepare();
 assert.equal(p.ok,true,p.code);assert.deepEqual([p.extraction.status,p.extraction.pageCount,p.extraction.contentPageCount],['scoped_manifest',1,1]);assert.equal(p.extraction.receiptId,'fixture-bound-source-receipt');assert.equal(p.writeAllowed,false);assert.equal(h.calls.length,2);assert.equal(h.opened(),1);assert.ok(!JSON.stringify(p).includes('Coberturas identificadas'));
});
test('real Excel absolute OOXML targets traverse P04/P06b/P09/P08; inspect actual formulas/facts without execution',async()=>{
 const h=harness('source.xlsx',{country:'CO'}),p=await h.prepare();
 assert.equal(p.ok,true,p.code);assert.deepEqual([p.extraction.status,p.extraction.sheetCount,p.extraction.factCount,p.extraction.formulaCount],['scoped_manifest',2,6,1]);assert.equal(h.calls.length,2);assert.equal(h.opened(),1);assert.ok(!JSON.stringify(p).includes('1000'));
});
test('relative valid OOXML targets still parse exact counts',async()=>{const h=harness('relative.xlsx'),p=await h.prepare();assert.equal(p.ok,true,p.code);assert.equal(p.extraction.factCount,6);});
test('external workbook relationship cannot masquerade as a complete workbook',async()=>{const h=harness('external.xlsx'),p=await h.prepare();assert.equal(p.ok,false);assert.equal(h.calls.length,2);});
test('PDF with text and blank page is explicitly partial, no OCR or enablement',async()=>{const h=harness('partial.pdf'),p=await h.prepare();assert.equal(p.ok,true,p.code);assert.deepEqual([p.extraction.status,p.extraction.pageCount,p.extraction.contentPageCount],['scoped_manifest_partial',2,1]);assert.equal(p.writeAllowed,false);});
test('image-only/no-text PDF fails closed rather than claiming extraction',async()=>{const h=harness('scan.pdf'),p=await h.prepare();assert.equal(p.ok,false);assert.equal(h.calls.length,2);});
test('corrupted xlsx fails closed without writer',async()=>{const h=harness('corrupt.xlsx'),p=await h.prepare();assert.equal(p.ok,false);assert.equal(h.calls.length,2);});
test('unconnected original bridge preserves metadata-only with visible pending parser',async()=>{const h=harness('source.pdf',{connected:false}),p=await h.prepare();assert.equal(p.ok,true,p.code);assert.equal(p.extraction.status,'metadata_only');assert.equal(p.extraction.reason,'NATIVE_PARSER_NOT_CONNECTED');assert.equal(h.opened(),0);});
test('legacy XLS is not falsely described as extracted',async()=>{const h=harness('old.xls'),p=await h.prepare();assert.equal(p.ok,true,p.code);assert.equal(p.extraction.reason,'LEGACY_XLS_PARSER_REQUIRED');assert.equal(h.opened(),0);});
test('native runtime without authority cannot report connected',async()=>{const h=harness('source.pdf',{unauthorizedRuntime:true}),p=await h.prepare();assert.equal(p.ok,true,p.code);assert.equal(p.extraction.reason,'NATIVE_PARSER_NOT_CONNECTED');assert.equal(h.opened(),0);});
test('native proof missing, bound bytes wrong and actor hash drift fail closed',async()=>{for(const opts of [{wrongProof:true},{wrongFile:true},{scopeDrift:true}]){const h=harness('source.pdf',opts),p=await h.prepare();assert.equal(p.ok,false);assert.equal(h.calls.length,2);}});

test('source uses existing authenticated Drive Read, current revision and no raw bytes on extraction branch',()=>{const server=fs.readFileSync(path.join(root,'functions/document-drive-domain.js'),'utf8');const begin=server.indexOf('    // Optional, exact bound extraction'),end=server.indexOf('  const previewAvailable=',begin);const branch=server.slice(begin,end);assert.ok(branch.includes('extraction.reviewFingerprint!==result.fingerprint'));assert.ok(branch.includes('gi-office-bound-review.cjs'));assert.ok(branch.includes('BOUND_DOCUMENT_MANIFEST_ONLY'));assert.ok(!branch.includes('base64:'));assert.ok(!branch.includes('tx.update'));});

test('ambiguous duplicate OOXML part is rejected before parser reads',async()=>{const h=harness('duplicate.xlsx'),p=await h.prepare();assert.equal(p.ok,false);assert.equal(h.calls.length,2);});
