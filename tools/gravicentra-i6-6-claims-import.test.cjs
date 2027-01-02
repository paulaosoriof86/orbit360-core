'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const w={TextDecoder,Uint8Array,console};w.window=w;vm.createContext(w);
vm.runInContext(fs.readFileSync(path.join(__dirname,'../orbit360-platform/core/claims-import.js'),'utf8'),w);
const C=w.Orbit.claimsImport,plain=v=>JSON.parse(JSON.stringify(v));
const H='RAMO,POLIZA,RECLAMO,ASEGURADO,PLACA,MARCA,TIPO,PLACA,COBERTURA,FEC_SINIESTRO,DESCR_SINIESTRO,FEC_GRABA,RESERVA,numero';
const L=[
 'AU,001234,0009001,Ana Peña Ríos,P111AAA,Toyota,SEDAN,,Colisión,14/03/2026,Choque leve,16/03/2026,"1,500.00",1',
 'AU,001234,0009002,Ana Peña Ríos,P111AAA,Toyota,SEDAN,,Robo,14/03/2025,Robo de espejo, sin testigos, en parqueo,16/03/2025,800,2',
 'AU,005555,0009003,Luis Gómez,P222BBB,Kia,PICKUP,,Colisión,01/05/2026,Golpe,02/05/2026,,3',
 'AU,009999,0009004,Nadie,P333CCC,Kia,PICKUP,,Colisión,01/05/2026,Golpe,02/05/2026,10,4',
 'AU,001234,0009005,Ana Peña Ríos,P111AAA,Toyota,SEDAN,,Colisión,31/02/2026,Golpe,02/03/2026,10,5',
 'AU,001234,0009001,Ana Peña Ríos,P111AAA,Toyota,SEDAN,,Colisión,14/03/2026,Choque leve,16/03/2026,10,6',
 'AU,001234,0009007,Ana Peña Ríos,P111AAA,Toyota,SEDAN,,Colisión,14/03/2020,Viejo,16/03/2020,10,7',
 'AU,001234,0009008,Otra Persona,P999ZZZ,Toyota,SEDAN,,Colisión,20/03/2026,Golpe,21/03/2026,10,8'];
const ctx=()=>({insurerId:'i1',country:'GT',clients:[{id:'c1',nombre:'Ana Peña Ríos'},{id:'c2',nombre:'Luis Gómez'}],
 vehicles:[{polizaId:'p26',placa:'P-111AAA'},{polizaId:'q',placa:'P222BBB'}],claims:[],
 policies:[{id:'p25',numero:'AU-1234',clienteId:'c1',aseguradoraId:'i1',pais:'GT',asesorId:'a',ramo:'Automóviles',vigenciaInicio:'2025-01-01',vigenciaFin:'2025-12-31'},
  {id:'p26',numero:'AU-1234',clienteId:'c1',aseguradoraId:'i1',pais:'GT',asesorId:'a',ramo:'Automóviles',vigenciaInicio:'2026-01-01',vigenciaFin:'2026-12-31'},
  {id:'q',numero:'AU-5555',clienteId:'c2',aseguradoraId:'i1',pais:'GT',asesorId:'b',ramo:'Automóviles',vigenciaInicio:'2026-01-01',vigenciaFin:'2026-12-31'},
  {id:'z',numero:'AU-1234',clienteId:'c2',aseguradoraId:'i2',pais:'GT',asesorId:'b',vigenciaInicio:'2026-01-01',vigenciaFin:'2026-12-31'}]});
const file=()=>C.parse([H].concat(L).join('\r\n'));
const run=(c,choices)=>{const p=file();return C.review(p,C.mapColumns(p.headers).map,c||ctx(),choices);};

test('columns are recognised by their exact heading and duplicated names stay apart',()=>{
  const p=file(),m=C.mapColumns(p.headers),name=k=>p.headers[m.map[k]];
  assert.equal(p.headers[7],'PLACA (2)');
  assert.deepEqual(['numero','polizaNumero','tipo','fechaReporte','fechaSiniestro','descripcion','reserva'].map(name),['RECLAMO','POLIZA','COBERTURA','FEC_GRABA','FEC_SINIESTRO','DESCR_SINIESTRO','RESERVA']);
  assert.equal(m.map.montoReclamado,undefined);assert.ok(m.unmapped.includes('TIPO')&&m.unmapped.includes('numero'));
});
test('eight rows: exact edition, repaired description, unknown amount and every doubtful row held',()=>{
  const r=run();
  assert.deepEqual(plain(r.map(x=>x.status)),['crear','crear','crear','revisar','bloqueado','bloqueado','revisar','confirmar']);
  assert.deepEqual([r[0].policy.id,r[1].policy.id,r[2].policy.id],['p26','p25','q']);
  assert.equal(r[1].rec.descripcion,'Robo de espejo, sin testigos, en parqueo');assert.equal(r[1].rec.reserva,800);
  assert.equal(r[0].rec.reserva,1500);assert.equal(r[2].rec.reserva,null);assert.equal(r[0].rec.numero,'0009001');
  assert.match(r[4].errors[0],/no válida/);assert.match(r[5].errors[0],/fila 2/);assert.match(r[6].notes[0],/Ninguna vigencia/);assert.equal(r[7].notes.length,2);
  assert.equal(run(null,{9:{approved:true}})[7].status,'crear');assert.equal(run(null,{8:{policyId:'p25',approved:true}})[6].status,'revisar');
  assert.equal(run(null,{5:{policyId:'p26'}})[3].status,'revisar');
});
test('a hand-picked edition is checked from zero and is never stored outside its dates',async()=>{
  // Row 3 happened in 2025: choosing the 2026 edition cannot be saved, approved or not.
  for(const approved of [false,true]){const r=run(null,{3:{policyId:'p26',approved}})[1];assert.equal(r.status,'revisar');assert.equal(C.savable(r),false);assert.match(r.notes[0],/no cubre la fecha/);}
  const calls=[];await C.save(run(null,{3:{policyId:'p26',approved:true}}).filter(r=>r.line===3),ctx(),{now:'2027-01-02T10:00:00.000Z'},{batchDurable:async m=>calls.push(m),get:()=>null});assert.equal(calls.length,0);
  assert.equal(run(null,{3:{policyId:'p25'}})[1].status,'crear');
  const c=ctx();delete c.policies[1].vigenciaFin;assert.match(run(c,{2:{policyId:'p26',approved:true}})[0].notes[0],/no tiene fechas/);assert.equal(run(c,{2:{policyId:'p26',approved:true}})[0].status,'revisar');
});
test('plate and insured are those of the edition that will be stored',()=>{
  const c=ctx();c.vehicles=[{polizaId:'p25',placa:'P111AAA'},{polizaId:'p26',placa:'P444DDD'}];
  assert.equal(run(c)[0].status,'confirmar');assert.match(run(c)[0].notes[0],/placa/);assert.equal(run(c)[1].status,'crear');
  // Two editions cover the date and the second belongs to another owner.
  const d=ctx();d.policies.push({...d.policies[1],id:'p26b',clienteId:'c2'});assert.equal(run(d)[0].status,'revisar');
  const other=run(d,{2:{policyId:'p26b'}})[0];assert.equal(other.client.id,'c2');assert.equal(other.status,'confirmar');assert.match(other.notes[0],/asegurado/);
  assert.equal(run(d,{2:{policyId:'p26'}})[0].status,'crear');
});
test('an edition chosen inside its dates is saved once and keeps its link',async()=>{
  const c=ctx();c.policies.push({...c.policies[1],id:'p26b'});const pick={2:{policyId:'p26b'}},store={batchDurable:async ms=>c.claims.push(ms[0].payload),get:(_,id)=>c.claims.find(x=>x.id===id)};
  await C.save(run(c,pick).slice(0,1),c,{now:'2027-01-02T10:00:00.000Z'},store);assert.equal(c.claims.length,1);assert.equal(c.claims[0].polizaId,'p26b');
  assert.equal(run(c,pick)[0].status,'sin_cambios');
});
test('what is stored keeps reserve, claimed and paid amounts apart and never invents a status',()=>{
  const [m,a]=C.mutations(run()[0],ctx(),{now:'2027-01-02T10:00:00.000Z',file:'r.csv',user:'QA'}),p=m.payload;
  assert.deepEqual([p.polizaId,p.clienteId,p.asesorId,p.pais,p.fecha,p.fechaSiniestro,p.reserva,p.montoReclamado,p.montoIndemnizado,p.estado,p.estadoReportado],['p26','c1','a','GT','2026-03-16','2026-03-14',1500,null,null,'Reportado','']);
  assert.equal(a.payload.reclamoId,m.id);
});
test('importing again changes nothing, a new reserve is a visible difference, a manual claim is never duplicated silently',async()=>{
  const c=ctx(),store={batchDurable:async ms=>{const m=ms[0],i=c.claims.findIndex(x=>x.id===m.id);if(m.action==='insert'){assert.equal(i,-1);c.claims.push(m.payload);}else c.claims[i]={...c.claims[i],...m.payload};},get:(_,id)=>c.claims.find(x=>x.id===id)};
  const meta={now:'2027-01-02T10:00:00.000Z',file:'r.csv',user:'QA'};
  const res=await C.save(run(c),c,meta,store);assert.deepEqual(plain(res.map(x=>x.ok)),[true,true,true]);
  assert.deepEqual(plain(run(c).slice(0,3).map(x=>x.status)),['sin_cambios','sin_cambios','sin_cambios']);
  c.claims[0].reserva=900;const r=run(c)[0];assert.equal(r.status,'actualizar');assert.deepEqual(plain(r.diffs),[{key:'reserva',label:'Reserva',before:900,after:1500}]);
  await C.save([r],c,meta,store);assert.equal(c.claims.length,3);assert.equal(c.claims[0].reserva,1500);assert.equal(c.claims[0].bitacora.length,2);
  const d=ctx();d.claims=[{id:'m1',numero:'SIN-12345',polizaId:'p26',clienteId:'c1',aseguradoraId:'i1'}];
  assert.equal(run(d)[0].status,'revisar');assert.equal(run(d,{2:{claimId:'nuevo'}})[0].status,'crear');
  const linked=run(d,{2:{claimId:'m1'}})[0];assert.equal(linked.status,'actualizar');assert.equal(linked.diffs[0].key,'numeroAseguradora');
});
test('a failed save is reported on its own row',async()=>{
  const c=ctx();let n=0;const store={batchDurable:async ms=>{if(++n===2)throw Error('sin autorización');c.claims.push(ms[0].payload);},get:(_,id)=>c.claims.find(x=>x.id===id)};
  assert.deepEqual(plain((await C.save(run(c),c,{now:'2027-01-02T10:00:00.000Z'},store)).map(x=>x.ok)),[true,false,true]);
});
test('encodings, separators, title rows, dates and amounts',()=>{
  const latin=Uint8Array.from('PÓLIZA;RECLAMO;FECHA DE REPORTE\n1;2;01/02/2026',c=>c.charCodeAt(0)),d=C.decode(latin);
  assert.equal(d.encoding,'Windows-1252');assert.equal(C.parse(d.text).headers[0],'PÓLIZA');
  const broken=Buffer.from(Buffer.from('POLIZA;RECLAMO;DESCRIPCION\n1;2;Colisión','utf8').toString('latin1'),'utf8');
  assert.equal(C.parse(C.decode(broken).text).rows[0].cells[2],'Colisión');
  const t=C.parse('Reporte de pendientes;;\nPOLIZA;RECLAMO;COBERTURA\n1;2;Robo');assert.deepEqual([t.headers[0],t.rows.length,t.rows[0].line],['POLIZA',1,3]);
  assert.equal(C.dateOrder(['01/02/2026','03/25/2026']),'mdy');assert.equal(C.readDate('01/02/2026','mdy'),'2026-01-02');assert.equal(C.readDate('01/02/2026','dmy'),'2026-02-01');assert.equal(C.readDate('01/02/2026','mixto'),'');
  assert.deepEqual(['Q1,234.50','1.234.567','1.234,5','',' $ 10'].map(C.readAmount),[1234.5,1234567,1234.5,null,10]);assert.ok(Number.isNaN(C.readAmount('abc')));
});
test('a shifted row with no proof stays blocked',()=>{
  const p=C.parse('POLIZA,RECLAMO,COBERTURA,FECHA REPORTE\n1,2,Robo,parcial,01/02/2026');const r=C.review(p,C.mapColumns(p.headers).map,ctx());
  assert.equal(r[0].status,'bloqueado');
});
