'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const read=p=>fs.readFileSync(path.resolve(__dirname,'..',p));
const p='orbit360-platform/modules/renovaciones.js', raw=read(p), source=raw.toString();
const manifest=JSON.parse(read('artifacts/orbit360-recovery/release-control/I6_6_APPROVED_PRODUCT_DELTA_MANIFEST_20261110.json'));
const id='I6_6_RENEWAL_RENDER_20261229';
test('Renewal owner: exact successor over the approved predecessor',()=>{
 const entries=manifest.changes.filter(c=>c.paths?.some(x=>x.path===p));
 const c=entries.at(-1), pin=c.paths.find(x=>x.path===p);
 assert.equal(c.id,id);assert.equal(c.dataWrites,0);
 assert.equal(pin.replaces.priorChangeId,entries.at(-2).id);
 assert.equal(pin.replaces.priorGitBlobSha,entries.at(-2).paths.find(x=>x.path===p).gitBlobSha);
 assert.equal(pin.gitBlobSha,crypto.createHash('sha1').update('blob '+raw.length+'\0').update(raw).digest('hex'));
 assert.equal(JSON.parse(read(c.receipt)).postimage,pin.gitBlobSha);
});
test('Renewal render reuses one 45-day snapshot and skips unused search rows',()=>{
 const render=source.slice(source.indexOf('function renderBody(host)'));
 assert.equal(render.match(/date45DispositionRows\(\)/g)?.length,1);
 assert.match(render,/disposition45=date45Disposition\(dispositionRows45\)/);
 assert.match(render,/searchRows=searchApplied\?cols\.flatMap/);
 assert.match(render,/index=searchApplied\?searchIndex\(searchRows\):null/);
});
