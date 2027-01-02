'use strict';
// «Añadir documento» del portal: el archivo llega a Drive y queda en la ficha. Datos ficticios, sin Drive real.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const portal=fs.readFileSync(path.join(__dirname,'../orbit360-platform/modules/portal.js'),'utf8');
const corte=(a,b)=>{const i=portal.indexOf(a),f=portal.indexOf(b,i);assert.ok(i>=0&&f>i,a);return portal.slice(i,f);};
const codigo=corte('  const docRef = d =>','  function vAprende() {')+corte('  function subirDoc() {','  function chat(cli) {')+corte('  function verDocPortal(docId) {','  function pmd(md) {');
const crear=new Function('S','Orbit','U','clienteId','drawer','toast','render','host',codigo+'\nreturn {subirDoc,vDocs,verDocPortal};');
const servidor=()=>({ficha:{id:'c1',nombre:'Cliente Ejemplo',identificacion:'1',email:'a@ejemplo.com',documentos:[{documentRef:'previo',nombre:'Previo.pdf'}]},subidas:[],escrituras:[]});
// Cada dispositivo parte de una copia nueva de lo que guardó el servidor.
function dispositivo(srv,{fallar=new Set(),sinVinculo=false}={}){
  const local={clientes:structuredClone(srv.ficha)},avisos=[],abiertos=[];let onOk,cerrado=false;
  const campos={'#dr-ok':{disabled:false,textContent:'Guardar'},'#sd-estado':{textContent:''},'#sd-tipo':{value:'Licencia'},'#sd-file':{files:[]}};
  const S={get:(c,id)=>c==='clientes'&&id==='c1'?local.clientes:null,where:()=>[],insert:()=>assert.fail('la colección documentos la rechaza el servidor'),
    async updateDurable(c,id,cambio){srv.escrituras.push([c,id]);if(sinVinculo)return;Object.assign(srv.ficha,structuredClone(cambio));local.clientes=structuredClone(srv.ficha);}};
  const Orbit={ui:{today:()=>'2027-01-02'},documentViewer:{open:(d,x)=>abiertos.push([d,x])},productDriveDocumentProviderP0:{async upload(file,x){
    if(fallar.has(file.name))return{ok:false,message:'Drive no confirmó el archivo.'};
    srv.subidas.push([file.name,x]);return{ok:true,documentRef:'ref_'+file.name,driveUrl:'https://drive.google.com/file/d/'+file.name,nombre:file.name,clientFolderId:'carpeta1',mimeType:file.type};}}};
  const back={querySelector:s=>campos[s],remove:()=>{cerrado=true;}};
  const m=crear(()=>S,Orbit,{esc:x=>String(x??''),fmtDate:x=>x},'c1',(t,h,ok)=>{onOk=ok;return back;},x=>avisos.push(x),()=>{},{});
  return{...m,campos,avisos,abiertos,lista:()=>m.vDocs(local.clientes),guardar:async nombres=>{campos['#sd-file'].files=nombres.map(name=>({name,size:10,lastModified:1,type:'application/pdf'}));m.subirDoc();await onOk();},reintentar:()=>onOk(),cerrado:()=>cerrado};
}
test('varios archivos quedan guardados, y siguen al recargar y en otro dispositivo',async()=>{
  const srv=servidor(),d=dispositivo(srv);await d.guardar(['a.pdf','b.pdf']);
  assert.ok(d.cerrado());assert.match(d.avisos[0],/2 documentos guardados/);
  assert.equal(srv.subidas[0][1].clienteId,'c1');assert.equal(srv.ficha.driveFolderId,'carpeta1');
  const otro=dispositivo(srv);for(const n of ['Previo.pdf','a.pdf','b.pdf'])assert.ok(otro.lista().includes(n),n);
  otro.verDocPortal('ref_a.pdf');assert.equal(otro.abiertos[0][0].documentRef,'ref_a.pdf');assert.equal(otro.abiertos[0][1].context.clienteId,'c1');
});
test('si uno falla, los demás quedan guardados y el reintento no los duplica',async()=>{
  const srv=servidor(),fallar=new Set(['b.pdf']),d=dispositivo(srv,{fallar});await d.guardar(['a.pdf','b.pdf','c.pdf']);
  assert.equal(d.cerrado(),false);assert.match(d.campos['#sd-estado'].textContent,/Guardados: 2.*b\.pdf/);assert.equal(d.avisos.length,0);
  fallar.clear();await d.reintentar();
  assert.ok(d.cerrado());assert.deepEqual(srv.subidas.map(x=>x[0]),['a.pdf','c.pdf','b.pdf']);assert.equal(srv.ficha.documentos.length,4);
});
test('sin archivo, o sin vínculo confirmado, no dice que se guardó',async()=>{
  const srv=servidor(),vacio=dispositivo(srv);await vacio.guardar([]);assert.match(vacio.campos['#sd-estado'].textContent,/Elige/);assert.equal(srv.subidas.length,0);
  const d=dispositivo(srv,{sinVinculo:true});await d.guardar(['a.pdf']);assert.equal(d.cerrado(),false);assert.match(d.campos['#sd-estado'].textContent,/no confirmó el vínculo/);
});
