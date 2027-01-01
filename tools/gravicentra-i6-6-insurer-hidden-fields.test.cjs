'use strict';
// Editing one contact, portal or account sends the whole list back. The
// protected directory must therefore return every operational field it holds.
const test=require('node:test'),assert=require('node:assert/strict');
const {readProtectedDirectory}=require('../functions/b4-003-scoped-bootstrap-reader');
const trace={archivo:'fuente.xlsx',hoja:'GT',fila:4};
const stored={id:'asg_1',tenantId:'t-one',pais:'GT',nombre:'Prueba',
  contactos:[{id:'c1',nombre:'A',observaciones:'nota',fuenteTraza:trace,provenance:{sourceId:'s'},sourceRowId:'r1',password:'x'}],
  portales:[{id:'p1',nombre:'P',urlHint:'u',urlRef:'r',usuarioHint:'a***',estadoCredencial:'registrada',fuenteTraza:trace,password:'x'}],
  cuentas:[{id:'a1',banco:'B',numeroHint:'**1',accountRef:'backend_required',url:'https://x.invalid',uso:'pago',estado:'Sin verificar',fuenteTraza:trace,token:'x'}]};
const doc=(id,row)=>({id,exists:!!row,data:()=>row});
function db(){
  const member={uid:'u1',tenantId:'t-one',status:'active',roles:['Operativo'],activeRole:'Operativo',countries:['GT'],dataScopes:{default:'todos',modules:{}}};
  const items={orderBy(){return this;},startAfter(){return this;},where(){return this;},limit(){return this;},doc:()=>({get:async()=>doc('x',null)}),get:async()=>({docs:[doc('asg_1',stored)],size:1,empty:false})};
  const node={members:{doc:()=>({get:async()=>doc('u1',member)})},config:{doc:()=>({get:async()=>doc('access',{schemaVersion:'gravicentra-access-policy-v1',rolePermissions:{Operativo:{aseguradoras:{ver:true}}},roleScopes:{Operativo:'all'}})})},data:{doc:()=>({collection:()=>items})}};
  return {collection:()=>({doc:()=>({collection:name=>node[name]})})};
}
test('operational fields survive the read and secrets do not',async()=>{
  const r=await readProtectedDirectory({db:db(),auth:{uid:'u1',token:{}},request:{mode:'list',tenantId:'t-one',collection:'aseguradoras',country:'GT',activeRole:'Operativo'}});
  const row=r.rows[0];
  for(const key of ['contactos','portales','cuentas']){
    const {password,token,...expected}=stored[key][0];assert.deepEqual(row[key][0],expected);
  }
});
