'use strict';
// Every window opened by the product keeps the full width, a short header and
// readable text. The live role check measures the same on a real screen.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const root=path.resolve(__dirname,'..','orbit360-platform'),read=f=>fs.readFileSync(path.join(root,f),'utf8'),css=read('styles/premium.css'),js=read('core/premium.js');
test('management, business and any other window are placed by the premium layer',()=>{
  for(const rule of ['.drawer-back.open>.ciclo-card .ciclo-body{grid-template-columns:minmax(0,1.55fr) minmax(0,1fr)}','>.ciclo-card{width:100%!important','>:not(.card):not(.ciclo-card){place-self:center'])assert.ok(css.includes(rule),rule);
});
test('only a short strip becomes the header of a window',()=>{
  const src=js.match(/const franja=x=>([^\n]+);\n/)[1],franja=vm.runInNewContext('T=>x=>'+src)(s=>String(s||'').trim());
  const el=(text,nodes,inner)=>({textContent:text,querySelector:()=>inner?{}:null,querySelectorAll:()=>({length:nodes})});
  assert.equal(franja(el('Detalle de conciliación',2,false)),true);
  assert.equal(franja(el('x'.repeat(900),60,false)),false);assert.equal(franja(el('Estado',3,true)),false);
});
test('the year filter of commissions reaches the current year and tabs never crop',()=>{
  const c=read('modules/comisiones.js');assert.ok(!/'2024', '2025', '2026'/.test(c));assert.ok(c.includes('anios().map'));assert.ok(css.includes('#host .tabs{max-width:100%!important;flex-wrap:wrap!important'));
});
