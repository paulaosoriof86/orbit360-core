'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const source=fs.readFileSync(path.join(__dirname,'../functions/document-drive-domain.js'),'utf8');
const start=source.indexOf('function oauthRedirectUri('),end=source.indexOf('\nasync function authorizationCodeTokens(');
assert.ok(start>0&&end>start);
class HttpsError extends Error{constructor(code,message){super(message);this.code=code;}}
const redirect=vm.runInNewContext('('+source.slice(start,end)+')',{URL,HttpsError,clean:(v,n)=>String(v??'').trim().slice(0,n)});
test('LIVE connects Drive from the staff address and both Firebase addresses',()=>{
  for(const origin of ['https://app.aysseguros.com','https://ays-orbit-360-lab.web.app','https://ays-orbit-360-lab.firebaseapp.com'])
    assert.equal(redirect(origin,false),origin);
});
test('other origins, insecure addresses and the wrong environment stay closed',()=>{
  for(const [origin,preview] of [['https://aysseguros.com',false],['https://app.aysseguros.com.evil.example',false],['http://app.aysseguros.com',false],
    ['https://app.aysseguros.com/?x=1',false],['https://u:p@app.aysseguros.com',false],['https://app.aysseguros.com',true],
    ['https://ays-orbit-360-lab--gi-i66-rc.web.app',false]])
    assert.throws(()=>redirect(origin,preview),{code:'permission-denied'});
});
