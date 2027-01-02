'use strict';
// Commission invoices (Guatemala, FEL). Synthetic fixtures only: every company,
// NIT, amount and authorization below is invented. No network, no Firestore.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),crypto=require('node:crypto');
const root=path.resolve(__dirname,'..'),contract=require('../functions/commission-invoice-contract');
const clone=value=>JSON.parse(JSON.stringify(value));
// Synthetic NITs with a valid check digit.
const nitFor=body=>['0','1','2','3','4','5','6','7','8','9','K'].map(d=>body+d).find(contract.validNit);
const INSURER_NIT=nitFor('1234567'),ISSUER_NIT=nitFor('7654321'),OTHER_NIT=nitFor('5555555');
const uuid=n=>'A1B2C3D4-1111-4222-8333-'+String(n).padStart(12,'0');
function dteXml({n=1,total=1120,iva=120,receiver=INSURER_NIT,issuer=ISSUER_NIT,tipo='FACT',moneda='GTQ',fecha='2026-12-05',cert=true}={}){
  return `<?xml version="1.0" encoding="UTF-8"?><dte:GTDocumento xmlns:dte="http://www.sat.gob.gt/dte/fel/0.2.0" Version="0.1"><dte:SAT ClaseDocumento="dte"><dte:DTE ID="DatosCertificados"><dte:DatosEmision ID="DatosEmision"><dte:DatosGenerales CodigoMoneda="${moneda}" FechaHoraEmision="${fecha}T10:00:00-06:00" Tipo="${tipo}"/><dte:Emisor NITEmisor="${issuer}" NombreEmisor="Corredora QA &amp; C&#237;a"/><dte:Receptor IDReceptor="${receiver}" NombreReceptor="Aseguradora QA"/><dte:Items><dte:Item NumeroLinea="1"><dte:Impuestos><dte:Impuesto><dte:NombreCorto>IVA</dte:NombreCorto></dte:Impuesto></dte:Impuestos></dte:Item></dte:Items><dte:Totales><dte:TotalImpuestos><dte:TotalImpuesto NombreCorto="IVA" TotalMontoImpuesto="${iva}"/></dte:TotalImpuestos><dte:GranTotal>${total}</dte:GranTotal></dte:Totales></dte:DatosEmision>${cert?`<dte:Certificacion><dte:NITCertificador>${OTHER_NIT}</dte:NITCertificador><dte:NombreCertificador>Certificador QA</dte:NombreCertificador><dte:NumeroAutorizacion Numero="${1000+n}" Serie="A1B2C3D4">${uuid(n)}</dte:NumeroAutorizacion><dte:FechaHoraCertificacion>${fecha}T10:00:01-06:00</dte:FechaHoraCertificacion></dte:Certificacion>`:''}</dte:DTE></dte:SAT></dte:GTDocumento>`;
}
function env({role='Dirección',countries=['GT'],scope='todos',synthetic=false}={}){
  const tenant='tenant-test',uid='actor-test',rows=new Map(),writes=[];
  const ref=(collection,id)=>`tenants/${tenant}/data/${collection}/items/${id}`,mark=synthetic?{__syntheticQa:true}:{};
  rows.set(`tenants/${tenant}/members/${uid}`,{tenantId:tenant,status:'active',roles:[role],activeRole:role,advisorId:'advisor-owner',countries,dataScopes:{default:scope}});
  const all={ver:true,editar:true};
  rows.set(`tenants/${tenant}/config/access`,{roleScopes:{[role]:scope},rolePermissions:{[role]:{comisiones:all,conciliaciones:all,aseguradoras:all}}});
  rows.set(ref('aseguradoras','insurer-a'),{id:'insurer-a',tenantId:tenant,pais:'GT',nombre:'Aseguradora QA',nit:INSURER_NIT,...mark});
  for(const [id,monto,periodo] of [['com-1',600,'2026-11'],['com-2',400,'2026-11'],['com-old',50,'2026-10']])
    rows.set(ref('comisiones',id),{id,tenantId:tenant,pais:'GT',moneda:'GTQ',aseguradoraId:'insurer-a',asesorId:'advisor-a',periodo,monto,estado:'Devengada',...mark});
  const snapshot=p=>({id:p.split('/').pop(),exists:rows.has(p),data:()=>clone(rows.get(p)||{})});
  class Ref{
    constructor(p,query=false,conditions=[]){this.p=p;this.query=query;this.conditions=conditions;}
    collection(k){return new Ref(this.p+'/'+k,true);}doc(k){return new Ref(this.p+'/'+k);}where(...c){return new Ref(this.p,true,[...this.conditions,c]);}limit(){return this;}orderBy(){return this;}
    async get(){if(!this.query)return snapshot(this.p);const docs=[...rows.keys()].filter(p=>p.startsWith(this.p+'/')&&!p.slice(this.p.length+1).includes('/')).map(snapshot).filter(s=>this.conditions.every(([k,op,v])=>op==='=='&&s.data()[k]===v));return{docs,empty:!docs.length};}
  }
  const db={collection:k=>new Ref(k,true),async runTransaction(fn){const pending=[];let writing=false;const tx={async get(r){if(writing)throw Error('READ_AFTER_WRITE');return r.get();},set(r,row,options){writing=true;pending.push({p:r.p,row:clone(row),merge:options?.merge});},delete(r){writing=true;pending.push({p:r.p,remove:true});}};const result=await fn(tx);for(const write of pending){if(write.remove)rows.delete(write.p);else rows.set(write.p,write.merge?{...rows.get(write.p),...write.row}:write.row);writes.push(write);}return result;}};
  class HttpsError extends Error{constructor(code,message,details){super(message);this.code=code;this.details=details;}}
  const cache={};function load(name){const file=path.resolve(root,'functions',name.endsWith('.js')?name:name+'.js');if(cache[file])return cache[file].exports;const module={exports:{}};cache[file]=module;
    const requireMock=name=>{if(name.startsWith('.'))return load(name);if(name==='node:crypto')return crypto;if(name==='firebase-admin/app')return{getApps:()=>[{}],initializeApp:()=>({})};if(name==='firebase-admin/firestore')return{getFirestore:()=>db,FieldValue:{serverTimestamp:()=> 'TEST_TIMESTAMP'}};if(name==='firebase-admin/storage')return{getStorage:()=>({})};if(name==='firebase-functions/v2/https')return{HttpsError,onCall:(_options,handler)=>handler};throw Error('UNEXPECTED_IMPORT:'+name);};
    vm.runInNewContext(fs.readFileSync(file,'utf8'),{module,exports:module.exports,require:requireMock,Buffer,console,process:{env:{}}},{filename:file});return module.exports;
  }
  const mod=load('product-operational-domain');
  const call=(name,data)=>mod[name]({auth:{uid,token:{}},data:{tenantId:tenant,activeRole:role,...data}});
  const send=spec=>call('orbit360ProductOperationalCommand',{commissionInvoice:{version:1,...spec}});
  const preview=spec=>call('orbit360ProductOperationalCommandPreview',{commissionInvoice:{version:1,...spec}});
  const generic=mutations=>call('orbit360ProductOperationalCommand',{mutations});
  const draft=(extra={})=>send({operation:'prepare',aseguradoraId:'insurer-a',periodo:'2026-11',moneda:'GTQ',kind:'comision',total:1120,concepto:'Comisiones de noviembre de 2026',comisionIds:['com-1','com-2'],...extra});
  return{tenant,uid,rows,writes,ref,send,preview,generic,draft,mod};
}
const reason=code=>error=>error.details?.reason===code;
const registered=async(e,extra)=>{const {invoice}=await e.draft();return(await e.send({operation:'registerDte',id:invoice.id,rev:invoice.rev,xml:dteXml(extra)})).invoice;};
const PAY={fecha:'2026-12-20',deposito:1000,retencionIsr:50,retencionIva:70,constanciaIsr:'ISR-QA',constanciaIva:'IVA-QA',banco:'Banco QA',ref:'DEP-1'};

test('the total includes IVA and the draft takes only its month',async()=>{
  const e=env(),{invoice}=await e.draft();
  assert.deepEqual([invoice.base,invoice.iva,invoice.total,invoice.estado,invoice.nit],[1000,120,1120,'por_emitir',INSURER_NIT]);
  await assert.rejects(env().draft({comisionIds:['com-1','com-old']}),reason('COMMISSION_MISMATCH'));
});
test('currencies never mix inside an invoice',async()=>{
  await assert.rejects(env().draft({moneda:'USD'}),reason('COMMISSION_MISMATCH'));await assert.rejects(env().draft({moneda:'EUR'}),reason('CURRENCY_INVALID'));
  for(const moneda of ['USD','']){const e=env(),k=e.ref('comisiones','com-2');e.rows.set(k,{...e.rows.get(k),moneda});await assert.rejects(e.draft(),reason('COMMISSION_MISMATCH'));assert.equal(e.writes.length,0);}
});
test('a statement that differs from the recorded commissions needs a reason',async()=>{
  await assert.rejects(env().draft({total:1232}),reason('DIFFERENCE_REASON_REQUIRED'));
  const {invoice}=await env().draft({total:1232,differenceReason:'Ajuste de meses anteriores'});assert.equal(invoice.diferencia,100);
});
test('missing or mistyped NIT and non-Guatemala insurers are rejected',async()=>{
  for(const [patch,code] of [[{nit:''},'INSURER_NIT_INVALID'],[{nit:INSURER_NIT.slice(0,-1)+(INSURER_NIT.endsWith('1')?'2':'1')},'INSURER_NIT_INVALID'],[{pais:'CO'},'COUNTRY_UNSUPPORTED']]){
    const e=env({countries:['GT','CO']}),k=e.ref('aseguradoras','insurer-a');e.rows.set(k,{...e.rows.get(k),...patch});await assert.rejects(e.draft(),reason(code));assert.equal(e.writes.length,0);}
});
test('one active invoice per insurer, month and kind; the incentive is separate; a discarded draft frees its commissions',async()=>{
  const e=env(),{invoice}=await e.draft();await assert.rejects(e.draft(),reason('INVOICE_ALREADY_EXISTS'));
  assert.equal((await e.draft({kind:'incentivo',total:224,comisionIds:[]})).invoice.kind,'incentivo');
  await e.send({operation:'void',id:invoice.id,rev:1,motivo:'Borrador equivocado'});
  const again=(await e.draft()).invoice;assert.notEqual(again.id,invoice.id);assert.equal(again.estado,'por_emitir');
});
test('a matching certified XML makes it receivable and the XML is returned intact',async()=>{
  const e=env(),row=await registered(e);assert.equal(row.estado,'por_cobrar');assert.equal(row.numero,'A1B2C3D4-1001');assert.equal(row.dte.autorizacion,uuid(1));assert.equal(row.dte.nombreEmisor,'Corredora QA & Cía');
  assert.equal((await e.send({operation:'xml',id:row.id})).xml,dteXml());
  const replay=await e.send({operation:'registerDte',id:row.id,rev:1,xml:dteXml()});assert.equal(replay.reused,true);
});
test('an XML of another insurer, amount, currency, IVA or type is rejected without writing',async()=>{
  for(const extra of [{receiver:OTHER_NIT},{total:1121.5},{moneda:'USD'},{iva:0},{tipo:'NCRE'}]){const e=env(),{invoice}=await e.draft(),before=e.writes.length;
    await assert.rejects(e.send({operation:'registerDte',id:invoice.id,rev:1,xml:dteXml(extra)}),reason('DTE_MISMATCH'));assert.equal(e.writes.length,before);}
});
test('uncertified, malformed or entity-bearing XML is rejected',()=>{
  for(const [xml,code] of [[dteXml({cert:false}),'DTE_STRUCTURE'],['<a><b></a>','XML_INVALID'],['<!DOCTYPE a [<!ENTITY x "y">]><a>&x;</a>','XML_DTD'],['<a>'+'x'.repeat(200001)+'</a>','XML_SIZE'],['','XML_SIZE']])assert.throws(()=>contract.readDte(xml),{code});
});
test('the same authorization or another issuer cannot be registered in a second invoice',async()=>{
  const e=env();await registered(e);const {invoice}=await e.draft({kind:'incentivo',comisionIds:[]});
  const send=xml=>e.send({operation:'registerDte',id:invoice.id,rev:1,xml});
  await assert.rejects(send(dteXml()),reason('DTE_DUPLICATE'));await assert.rejects(send(dteXml({n:2,issuer:OTHER_NIT})),reason('DTE_MISMATCH'));
  assert.equal((await send(dteXml({n:2}))).invoice.estado,'por_cobrar');
});
test('deposit plus withholdings must equal the invoice and only the deposit becomes cash',async()=>{
  const e=env(),row=await registered(e),collect=cobro=>e.send({operation:'collect',id:row.id,rev:row.rev,cobro});
  await assert.rejects(collect({...PAY,deposito:1120}),reason('COLLECTION_UNBALANCED'));await assert.rejects(collect({...PAY,ref:''}),reason('DEPOSIT_REFERENCE_REQUIRED'));
  await assert.rejects(collect({...PAY,fecha:'2026-12-01'}),reason('DATE_BEFORE_INVOICE'));
  const r=await collect(PAY);assert.equal(r.invoice.estado,'cobrada');assert.equal(r.movement.valor,1000);assert.equal(r.movement.periodo,'2026-12');
  assert.equal(e.rows.get(e.ref('finmovs',r.movement.id)).valor,1000);await assert.rejects(e.send({operation:'collect',id:row.id,rev:r.invoice.rev,cobro:PAY}),reason('STATE_INVALID'));
});
test('a certified invoice is voided only after its SAT annulment; a stale revision is refused',async()=>{
  const e=env(),row=await registered(e),base={operation:'void',id:row.id,motivo:'Monto incorrecto'};
  await assert.rejects(e.send({...base,rev:row.rev}),reason('SAT_ANNULMENT_REQUIRED'));await assert.rejects(e.send({...base,rev:1,anuladaEnSat:true,fechaAnulacion:'2026-12-06'}),reason('INVOICE_CHANGED'));
  assert.equal((await e.send({...base,rev:row.rev,anuladaEnSat:true,fechaAnulacion:'2026-12-06'})).invoice.estado,'anulada');
});
test('only Finance or Direction with country scope can read or write invoices',async()=>{
  for(const options of [{role:'Asesor'},{role:'Operativo'}]){const e=env(options);await assert.rejects(e.draft(),{code:'permission-denied'});await assert.rejects(e.send({operation:'list'}),{code:'permission-denied'});assert.equal(e.writes.length,0);}
  const e=env({countries:['CO']});await assert.rejects(e.draft(),{code:'permission-denied'});assert.equal((await env({role:'Finanzas'}).draft()).invoice.estado,'por_emitir');
});
test('generic writes cannot create or alter invoices or their cash movement',async()=>{
  const e=env(),row=await registered(e),{movement}=await e.send({operation:'collect',id:row.id,rev:row.rev,cobro:PAY}),count=e.writes.length;
  for(const m of [{action:'insert',collection:'facturas',id:'forged',payload:{pais:'GT',estado:'por_cobrar'}},{action:'update',collection:'facturas',id:row.id,payload:{total:1}},{action:'update',collection:'finmovs',id:movement.id,payload:{valor:1}},{action:'delete',collection:'finmovs',id:movement.id}])await assert.rejects(e.generic([m]));
  assert.equal(e.writes.length,count);
});
test('isolated Preview handles synthetic rows only',async()=>{
  const spec={operation:'prepare',aseguradoraId:'insurer-a',periodo:'2026-11',moneda:'GTQ',total:1120,concepto:'Comisiones QA',comisionIds:['com-1','com-2']};
  await assert.rejects(env().preview(spec),{code:'permission-denied'});const e=env({synthetic:true});assert.equal((await e.preview(spec)).invoice.__syntheticQa,true);assert.equal((await e.preview({operation:'list'})).invoices.length,1);
});
test('client: loaded before Finance, no generic invoice access left',()=>{
  const read=p=>fs.readFileSync(path.join(root,'orbit360-platform',p),'utf8'),html=read('index.html');
  assert.ok(html.indexOf('modules/finanzas-facturas.js')>0&&html.indexOf('modules/finanzas-facturas.js')<html.indexOf('modules/finanzas.js'));
  assert.doesNotMatch(read('modules/finanzas.js')+read('modules/finanzas-facturas.js'),/(insert|update|all|remove)\('facturas'/);
});
