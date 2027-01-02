'use strict';
// Original native source packager may invoke this on its isolated functions
// build staging directory. Copies only the exact canonical parser owners.
// No network, credential, environment enablement, build or deploy.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const pins={
 'gi-office-bound-p04-p07b.py':'2d55aea12cc44f07d6e1562df9b303eabc668816',
 'orbit360-extract-pdf-manifest-p07b.py':'613bf4f56d54b21e422539c3ee7afd56d47717f9',
 'orbit360-inspect-excel-p04.py':'6de2999c733b070a80e15efe84be41a8cc0a2fd0',
 'orbit360-extract-excel-rule-facts-p06b.py':'2f1b5061bb644c6e5313036fd332408a0d120ccf'
};
const blob=b=>crypto.createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex');
module.exports=function stage({sourceRoot,functionsStaging}){
 if(!sourceRoot||!functionsStaging)throw Error('EXACT_NATIVE_STAGING_REQUIRED');
 const src=fs.realpathSync(sourceRoot),dest=fs.realpathSync(functionsStaging);
 if(dest===path.join(src,'functions')||dest===src||!fs.existsSync(path.join(dest,'package.json')))throw Error('ISOLATED_FUNCTIONS_STAGING_REQUIRED');
 const out=path.join(dest,'office-parser');
 if(fs.existsSync(out))throw Error('PARSER_STAGING_ALREADY_EXISTS');
 const records=Object.entries(pins).map(([file,sha])=>{
  const b=fs.readFileSync(path.join(src,'tools',file));if(blob(b)!==sha)throw Error('PARSER_PIN_DRIFT_'+file);
  return {file,sha,sha256:crypto.createHash('sha256').update(b).digest('hex'),b};
 });
 fs.mkdirSync(out,{mode:0o700});
 for(const {file,b} of records)fs.writeFileSync(path.join(out,file),b,{flag:'wx',mode:0o600});
 return records.map(({file,sha,sha256})=>({file,sha,sha256}));
};
