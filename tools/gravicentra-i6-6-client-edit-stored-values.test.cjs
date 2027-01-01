'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {chromium}=(()=>{try{return require('playwright');}catch(_){return{};}})();
const ui=fs.readFileSync(path.join(__dirname,'../orbit360-platform/modules/cliente360.js'),'utf8');
const source=ui.slice(ui.indexOf('  function storedOptions('),ui.indexOf('  /* ---- Renovar: modificar'));

// Runs the real form in a browser against a store that records the writes.
async function open(t,client){
  const browser=await chromium.launch();t.after(()=>browser.close());
  const page=await browser.newPage();
  await page.setContent('<body></body>');
  await page.evaluate(({source,client})=>{
    window.writes=[];window.toasts=[];
    window.Orbit={PAISES:[{id:'TODOS',label:'Todos'},{id:'GT',label:'Guatemala'},{id:'CO',label:'Colombia'}],
      GEO:{GT:{Guatemala:['Guatemala','Mixco'],Petén:['Flores']},CO:{Amazonas:['El Encanto','Leticia'],Antioquia:['Medellín']}},
      ui:{today:()=>'2027-01-01'}};
    const U={esc:v=>String(v==null?'':v).replace(/[&<>"]/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[x]))};
    const S=()=>({get:()=>client,batchDurable:async rows=>{window.writes.push(rows);}});
    const roster=(back,id)=>{const s=back.querySelector('#'+id);s.innerHTML='<option value="'+(client.asesorId||'')+'">A</option>';return{allowed:()=>true};};
    window.edit=new Function('S','U','c360toast','detalle','bindAssignableClientAdvisors',source+';return edit;')
      (S,U,m=>window.toasts.push(m),()=>{},roster);
    window.edit(client.id);
  },{source,client});
  return page;
}
const save=async page=>{await page.click('#ce-save');return page.evaluate(()=>({writes:window.writes,toasts:window.toasts}));};
const partial={id:'c1',tenantId:'t',nombre:'Cliente ficticio',pais:'CO',asesorId:'a1',segmento:'Estándar',canal:'SIGA CRM',email:'a@b.co'};

test('linking the Drive file keeps segment, channel, location and every other value',{skip:!chromium},async t=>{
  const page=await open(t,partial);
  assert.deepEqual(await page.evaluate(()=>['ce-seg','ce-canal','ce-depto','ce-ciudad','ce-sexo'].map(id=>document.getElementById(id).value)),
    ['Estándar','SIGA CRM','','','']);
  await page.fill('#ce-drive','https://drive.example/carpeta');
  const {writes}=await save(page);
  assert.deepEqual(writes[0][0].payload,{pais:'CO',asesorId:'a1',driveLink:'https://drive.example/carpeta'});
  assert.deepEqual([writes[0][1].payload.pais,writes[0][1].payload.asesorId],['CO','a1']);
});
test('a form opened without changes writes nothing',{skip:!chromium},async t=>{
  const {writes,toasts}=await save(await open(t,partial));
  assert.equal(writes.length,0);assert.match(toasts[0],/No hay cambios/);
});
test('deliberate changes, clearing a field and changing country are saved',{skip:!chromium},async t=>{
  const page=await open(t,{...partial,departamento:'Antioquia',ciudad:'Medellín',moneda:'COP'});
  await page.fill('#ce-email','');await page.selectOption('#ce-seg','Premium');
  await page.selectOption('#ce-pais','GT');await page.selectOption('#ce-depto','Petén');await page.selectOption('#ce-ciudad','Flores');
  const {writes}=await save(page);
  assert.deepEqual(writes[0][0].payload,{pais:'GT',asesorId:'a1',email:'',segmento:'Premium',departamento:'Petén',ciudad:'Flores',moneda:'GTQ'});
});
