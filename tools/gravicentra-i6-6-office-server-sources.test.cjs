'use strict';
// Server sources kept with the accumulated work. They load with their exact
// dependencies and refuse anything that is not the current authorized document.
const test=require('node:test'),assert=require('node:assert/strict'),path=require('node:path');
const at=f=>path.join(__dirname,'..','functions',f);
const {review}=require(at('gi-document-source-preconditions.js'));
const ref={tenantId:'t',pais:'GT',aseguradoraId:'a',documentId:'d',sourceHash:'h',fileRef:'f'};
const deps=(state={},allow=true)=>({tx:{},verifyIdToken:async()=>({uid:'u'}),authorize:async()=>allow,
  readInTransaction:async()=>({reference:ref,uid:'u',revoked:false,revision:'r1',docs:[],documentAbsent:true,hashAbsent:true,...state})});
const run=(state,allow,expected={revision:'r1',docs:[]})=>review(deps(state,allow),'token',ref,expected);
test('a current and authorized document passes and still writes nothing',async()=>{
  assert.deepEqual(await run(),{ok:true,code:'PRECONDITIONS_ONLY',writeAllowed:false});
});
test('another person, revision, company or an already stored document is refused',async()=>{
  for(const [state,allow,code] of [[{},false,'FORBIDDEN'],[{revoked:true},true,'FORBIDDEN'],[{uid:'x'},true,'FORBIDDEN'],
    [{revision:'r2'},true,'STALE'],[{documentAbsent:false},true,'REPLAY'],[{hashAbsent:false},true,'REPLAY']]){
    const out=await run(state,allow);assert.deepEqual([out.ok,out.code,out.writeAllowed],[false,code,false]);
  }
  assert.equal((await review(deps(),'',ref,{revision:'r1',docs:[]})).code,'INCOMPLETE');
});
test('the bound review and the extraction provider load with their own dependencies',()=>{
  const bound=require(at('gi-office-bound-review.js'));assert.deepEqual(Object.keys(bound),['check','finalizeBound']);
  const provider=require(at('gi-office-native-p09b-provider.js'));assert.throws(()=>provider({}));
});
