'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {checkBinding}=require('./gi-private-unit-evidence.cjs');
const expected={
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
for(const unit of ['office','cobros']){
 const p=expected[unit],other=expected[unit==='office'?'cobros':'office'];
 const h={runId:'fixture',artifactSha256:'a'.repeat(64),origin:'https://ays-orbit-360-lab--isolated.web.app'};
 const admission=()=>({...h,pair:p.pair,policy:p.policy,synthetic:true,gateBlob:p.gateBlob,businessWrites:0,
  markerWritesPerPositive:unit==='office'?1:0,inputBlobs:Object.fromEntries(p.paths.map(x=>[x.path,x.input]))});
 test(unit+' binding only',()=>assert.equal(checkBinding(unit,admission(),h).paths.length,2));
 for(const [name,change] of Object.entries({pair:a=>a.pair=other.pair,scope:a=>a.policy=other.policy,
  gate:a=>a.gateBlob=other.gateBlob,marker:a=>a.markerWritesPerPositive=unit==='office'?0:1,
  writes:a=>a.businessWrites=1,session:a=>a.runId='different',artifact:a=>a.artifactSha256='b'.repeat(64),
  merged:a=>a.inputBlobs[p.paths[0].path]=p.paths[0].composition,real:a=>a.synthetic=false})){
   test(unit+' rejects '+name,()=>{const a=admission();change(a);assert.throws(()=>checkBinding(unit,a,h))});
 }
}
