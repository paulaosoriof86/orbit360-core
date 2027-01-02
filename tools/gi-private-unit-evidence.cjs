'use strict';
// Runs inside the owner-controlled harness *after* its existing signature,
// exclusive lease, fixture and cost checks. No dispatcher and no login here.
const assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const {readFileSync}=require('node:fs');
const path=require('node:path');
const pins={
  "office": {
    "pair": [
      "d457f4256a6544c12aca2cdb577f213e39487e24",
      "497f6880dd8c13e2e457c99e597f3db074fe8a53"
    ],
    "gate": "tools/gi-office-authenticated-browser-gate.cjs",
    "gateBlob": "90975806bd6b916bd40e15cd0dad1ede313849c1",
    "policy": "QA_MARKER_ONLY",
    "paths": [
      {
        "path": "orbit360-platform/core/quote-comparison-contracts-v1203.js",
        "original": "2de68d5f7c0758bd38c1e21436b3a4ab22727a65",
        "input": "2de68d5f7c0758bd38c1e21436b3a4ab22727a65",
        "composition": "505caca20242dacced64d8c9761311df4a789d63"
      },
      {
        "path": "orbit360-platform/modules/aseguradoras.js",
        "original": "bb2c0b20015a5b72503d72de4cc60321f898fe39",
        "input": "bb2c0b20015a5b72503d72de4cc60321f898fe39",
        "composition": "0faf57398566d4c6461a1d8964dfb80fd2273d63"
      }
    ]
  },
  "cobros": {
    "pair": [
      "637a2f866136c89f888e6fd7c6d639ace10ed1f5",
      "9db1ab66b6ede5bbad3e33b71bb71e2f64aefaf3"
    ],
    "gate": "tools/gi-cobros-authenticated-gate.cjs",
    "gateBlob": "7972062cafa75f3f8d02ebf0555fc8364191aac5",
    "policy": "READ_ONLY",
    "paths": [
      {
        "path": "orbit360-platform/data/store-firestore-product-operational-p0.js",
        "original": "743ec7f1776d881fdbd6e54df14d4b3fc4cb60fa",
        "input": "f256d8774a61fed1564b871d94e969b4dfeef695",
        "composition": "e3c94a55544cb729255b2277b45ee4a915925e93"
      },
      {
        "path": "tools/gravicentra-i6-6-frontend-preview-authority.cjs",
        "original": "78fbe237714ae6862da321e5e78954c64c6a93ec",
        "input": "d93bada08d705c9dcd7f4ce35979a58c4e6b345e",
        "composition": "3943d1f7e7c1745d19440291b5fa889dae50d3fc"
      }
    ]
  }
};
function gitBlob(p){
 const b=readFileSync(path.resolve(__dirname,'..',p));
 return createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex');
}
function checkBinding(unit,b,h){
 assert.ok(Object.hasOwn(pins,unit),'unknown owner');
 const p=pins[unit];
 assert.deepEqual(b.pair,p.pair,'wrong source pair');
 assert.equal(b.policy,p.policy,'wrong write scope');
 assert.equal(b.gateBlob,p.gateBlob,'wrong gate');
 assert.equal(gitBlob(p.gate),p.gateBlob,'changed gate');
 assert.equal(b.origin,h.origin,'origin');
 assert.match(h.origin,/^https:\/\/ays-orbit-360-lab--[a-z0-9-]+\.web\.app$/);
 assert.equal(b.runId,h.runId);assert.ok(typeof h.runId==='string'&&h.runId.trim());
 assert.equal(b.artifactSha256,h.artifactSha256);assert.match(h.artifactSha256,/^[a-f0-9]{64}$/);
 assert.equal(b.synthetic,true);assert.equal(b.businessWrites,0);
 assert.equal(b.markerWritesPerPositive,unit==='office'?1:0);
 for(const x of p.paths){
  assert.equal(b.inputBlobs[x.path],x.input,'wrong owner input');
  assert.notEqual(x.input,x.composition,'merged coverage cannot transfer');
 }
 return p;
}
async function run(unit,h,owner){
 const {origin,artifactSha256,runId}=h;
 const b=await owner.readVerifiedAdmission({unit,origin,artifactSha256,runId});
 const p=checkBinding(unit,b,h);
 const used=new Set();
 const io={...h,origin,artifactSha256,runId,async readAudit(...args){
   const a=await h.readAudit(...args);
   assert.ok(a.receiptId&&!used.has(a.receiptId),'duplicate audit');
   assert.equal(a.runId,runId);assert.equal(a.serverRead,true);
   if(unit==='cobros'){
    assert.equal(a.writes,0);assert.equal(a.markerWrites??0,0);
    assert.equal(a.otherBusinessWrites??0,0);
   }else{
    assert.equal(a.markerWrites,1);assert.equal(a.otherBusinessWrites,0);
   }
   used.add(a.receiptId);
   return a;
 }};
 const raw=await require(path.resolve(__dirname,'..',p.gate))(io);
 assert.equal(used.size,unit==='office'?24:56);
 assert.equal(raw.artifactSha256,artifactSha256);assert.equal(raw.runId,runId);
 const digest=createHash('sha256').update(JSON.stringify(unit==='office'?
   {runId,artifactSha256,origin,results:raw.results,negatives:raw.negatives}:raw.results)).digest('hex');
 assert.equal(digest,raw.sha256,'gate digest');
 return {unit,origin,runId,artifactSha256,sourcePair:[...p.pair],gateBlob:p.gateBlob,
  policy:p.policy,ownerPaths:structuredClone(p.paths),raw,compositionCertified:false,publicationAuthorized:false};
}
module.exports={checkBinding,run};
