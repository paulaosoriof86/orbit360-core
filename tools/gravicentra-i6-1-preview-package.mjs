import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import vm from 'node:vm';

const [sourceRoot, packageRoot, publicConfigPath] = process.argv.slice(2);
if (!sourceRoot || !packageRoot || !publicConfigPath) throw new Error('USAGE: package.mjs <sourceRoot> <packageRoot> <publicConfigJson>');
const SOURCE_SHA=process.env.SOURCE_SHA||'';
const PROJECT_ID=process.env.PROJECT_ID||'';
const HOSTING_SITE=process.env.HOSTING_SITE||'';
const TENANT_HINT=process.env.TENANT_HINT||'';
const RELEASE_GATE=process.env.RELEASE_GATE||'I6.1';
const BUILD_PREFIX=process.env.BUILD_PREFIX||'gi-i61';
const ENVIRONMENT_REF=process.env.ENVIRONMENT_REF||'firebase-hosting-preview-i6-1';
const TENANT_BRANDING_SNAPSHOT_FILE=process.env.TENANT_BRANDING_SNAPSHOT_FILE||'';
const SRC=path.resolve(sourceRoot,'orbit360-platform');
const FUNCTIONS_SRC=path.resolve(sourceRoot,'functions');
const PACKAGE=path.resolve(packageRoot);
const BUNDLE=path.join(PACKAGE,'bundle');
const SITE=path.join(BUNDLE,'site');
const BACKEND=path.join(BUNDLE,'backend');
const EVIDENCE=path.join(PACKAGE,'evidence');
for(const [k,v] of Object.entries({SOURCE_SHA,PROJECT_ID,HOSTING_SITE,TENANT_HINT})) if(!v) throw new Error('ENV_MISSING:'+k);
if(!/^[0-9a-f]{40}$/.test(SOURCE_SHA)) throw new Error('SOURCE_SHA_INVALID');
fs.rmSync(PACKAGE,{recursive:true,force:true}); fs.mkdirSync(SITE,{recursive:true}); fs.mkdirSync(BACKEND,{recursive:true}); fs.mkdirSync(EVIDENCE,{recursive:true});
const read=p=>fs.readFileSync(p,'utf8');
for(const p of ['index.html','product-runtime-config.js','sw.js']) if(!fs.existsSync(path.join(SRC,p))) throw new Error('REQUIRED_PRODUCT_FILE_MISSING:'+p);
const runtimeCfg=read(path.join(SRC,'product-runtime-config.js'));
if(!runtimeCfg.includes("hydrationContractVersion: 'fase-a-i2-20260919.5-team-canonical-required'")) throw new Error('HYDRATION_CONTRACT_VERSION_DRIFT');
if(!runtimeCfg.includes("hydrationContractSource: 'recovery/fase-a-clean-20260831'")) throw new Error('HYDRATION_CONTRACT_SOURCE_DRIFT');
if(!runtimeCfg.includes('enabled: false')) throw new Error('SOURCE_RUNTIME_CONFIG_MUST_BE_DISABLED');
// One canonical hydration contract; the release builder must never silently
// substitute a hardcoded collection list for the source approved at HEAD.
const sourceContext={window:{}};
vm.runInNewContext(runtimeCfg,sourceContext,{timeout:1000,filename:'product-runtime-config.js'});
const sourceContract=sourceContext.window.__ORBIT360_PRODUCT_PUBLIC_CONFIG__;
if(!sourceContract||sourceContract.enabled!==false)throw new Error('SOURCE_RUNTIME_CONFIG_UNTRUSTED');
const collect=(key)=>{
 const arr=sourceContract[key];
 if(!Array.isArray(arr)||!arr.length||arr.some(k=>typeof k!=='string'||!/^[A-Za-z][A-Za-z0-9]{0,69}$/.test(k))||new Set(arr).size!==arr.length)
  throw new Error('HYDRATION_SOURCE_COLLECTIONS_INVALID:'+key);
 return Array.from(arr);
};
const canonicalRequired=collect('requiredCollections');
const canonicalOptional=collect('optionalCollections');
if(canonicalRequired.some(k=>canonicalOptional.includes(k)))throw new Error('HYDRATION_SOURCE_REQUIRED_OPTIONAL_OVERLAP');
// Academy manuals/progress follow their independently authorized secure service.
// Keep the historical explicit exclusion, but record it in the build evidence.
const separateSecureService=new Set(['cursos','academyProgress']);
const runtimeOptional=canonicalOptional.filter(k=>!separateSecureService.has(k));
if(!runtimeOptional.includes('actividades'))throw new Error('B4_003_HISTORIAL_HYDRATION_SOURCE_MISSING');
if(runtimeOptional.length!==canonicalOptional.length-[...separateSecureService].filter(k=>canonicalOptional.includes(k)).length)
 throw new Error('HYDRATION_SOURCE_OMISSION_NOT_ACCOUNTED_FOR');
if(!read(path.join(SRC,'data/tenant-runtime-config-index.js')).includes("'alianzas-soluciones'")) throw new Error('TENANT_INDEX_MISSING');

const assetExt='(?:js|css|json|webmanifest|png|jpg|jpeg|webp|svg|ico|woff2?|ttf|pdf)';
const generic=new RegExp(`(?<![A-Za-z0-9_])(/?(?:[A-Za-z0-9_.-]+/)*[A-Za-z0-9_.-]+\\.${assetExt})(?:\\?[^\\s'\"<>)]*)?`,'g');
const htmlRef=/(?:src|href)=["']([^"']+)["']/gi;
const cssRef=/url\((?:["']?)([^)"']+)/gi;
const textExt=new Set(['.html','.js','.css','.json','.webmanifest','.svg']);
const queue=['index.html','product-runtime-config.js','sw.js']; const seen=new Set();
function norm(raw,parent=''){
  raw=String(raw||'').trim().split('#',1)[0].split('?',1)[0];
  if(!raw||/^(https?:|data:|blob:|mailto:|tel:|#|\/\/)/.test(raw)) return null;
  let c=raw.startsWith('/')?raw.slice(1):raw;
  if(/^\.\.?\//.test(c)) c=path.posix.normalize(path.posix.join(path.posix.dirname(parent),c));
  c=c.replace(/^\.\//,''); if(c==='..'||c.startsWith('../')) return null; return c;
}
function add(c){if(!c||seen.has(c)||queue.includes(c))return; const p=path.resolve(SRC,c); if(!p.startsWith(SRC+path.sep))return; if(fs.existsSync(p)&&fs.statSync(p).isFile())queue.push(c);}
while(queue.length){
  const rel=queue.shift(); if(seen.has(rel))continue;
  const p=path.resolve(SRC,rel); if(!p.startsWith(SRC+path.sep))throw new Error('PATH_ESCAPE:'+rel); if(!fs.existsSync(p)||!fs.statSync(p).isFile())throw new Error('REQUIRED_PRODUCT_FILE_MISSING:'+rel);
  if(/(^|\/)(?:lab|seeds?|demo-auth)(?:\/|[-_.])/i.test(rel))throw new Error('FORBIDDEN_PRODUCT_DEPENDENCY:'+rel);
  seen.add(rel); const out=path.join(SITE,rel); fs.mkdirSync(path.dirname(out),{recursive:true}); fs.copyFileSync(p,out);
  if(!textExt.has(path.extname(p).toLowerCase()))continue; const text=read(p);
  if(path.extname(p).toLowerCase()==='.html') for(const m of text.matchAll(htmlRef)){const c=norm(m[1],rel); if(c&&!fs.existsSync(path.resolve(SRC,c)))throw new Error(`HTML_LOCAL_REFERENCE_MISSING:${rel}:${c}`); add(c);}
  if(path.extname(p).toLowerCase()==='.css') for(const m of text.matchAll(cssRef))add(norm(m[1],rel));
  for(const m of text.matchAll(generic))add(norm(m[1],rel));
}
const requiredSite=['index.html','product-runtime-config.js','sw.js','core/product-app-p0.js','core/pwa.js','core/product-insurer-credential-provider-p0.js','data/tenant-runtime-config-index.js','data/store-firestore-product-readonly-p0.js','data/store-firestore-product-operational-p0.js','core/client-insurer-operational-directory-owner-v20260722.js'];
for(const p of requiredSite) if(!seen.has(p))throw new Error('REACHABILITY_CLOSURE_MISSING:'+p);
for(const p of seen) if(/^(tools|docs|reports|functions|\.github)\//.test(p))throw new Error('NON_PRODUCT_TREE_REACHED:'+p);
fs.writeFileSync(path.join(EVIDENCE,'reachable-files.txt'),[...seen].sort().join('\n')+'\n');

// I6.6 preserves the distinction between an executed entrypoint dependency
// and an approved, SHA-pinned product source. The latter must be present in
// the exact artifact when the release verifier requires byte parity; it must
// NOT silently become a new <script> in the canonical index. The currently
// approved configuration-domain bridge is intentionally dormant: its only
// historical loader belongs to excluded backend-LAB initialization.
if(RELEASE_GATE==='I6.6'){
  if(BUILD_PREFIX!=='gi-i66')throw new Error('I66_SIGNED_SUPPLEMENTAL_GATE_DRIFT');
  const manifestPath=path.resolve(sourceRoot,'artifacts/orbit360-recovery/release-control/I6_6_APPROVED_PRODUCT_DELTA_MANIFEST_20261110.json');
  const approved=JSON.parse(read(manifestPath));
  if(approved.schema!=='GRAVICENTRA_I6_6_APPROVED_PRODUCT_DELTAS_V1'||approved.activeGate!=='I6.6'||approved.dataMutationAuthorized!==false)
    throw new Error('I66_SIGNED_SUPPLEMENTAL_MANIFEST_INVALID');
  const terminalPins=new Map();
  for(const change of approved.changes||[])for(const pin of change.paths||[])terminalPins.set(pin.path,pin.gitBlobSha);
  // modules/correo.js was superseded by modules/correo-bandeja.js; its pinned
  // source stays in the artifact for byte parity and no page loads it.
  const supplementalAllowlist=new Set(['modules/config-domain-v20260804-bridge.js','modules/correo.js']);
  const supplemental=[];
  for(const [sourcePath,expectedBlob] of terminalPins){
    if(!sourcePath.startsWith('orbit360-platform/'))continue;
    const rel=sourcePath.slice('orbit360-platform/'.length);
    if(seen.has(rel)||rel.startsWith('assets/tenant/'))continue; // tenant assets enter via the approved branding copy below
    if(!supplementalAllowlist.has(rel))throw new Error('I66_APPROVED_PRODUCT_NOT_REACHABLE_OR_SUPPLEMENTAL:'+rel);
    const source=path.resolve(SRC,rel),destination=path.resolve(SITE,rel);
    if(!source.startsWith(SRC+path.sep)||!destination.startsWith(SITE+path.sep)||!fs.existsSync(source)||fs.lstatSync(source).isSymbolicLink())
      throw new Error('I66_SIGNED_SUPPLEMENTAL_SOURCE_UNSAFE:'+rel);
    const bytes=fs.readFileSync(source);
    const actualBlob=crypto.createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex');
    if(actualBlob!==expectedBlob)throw new Error('I66_SIGNED_SUPPLEMENTAL_BLOB_DRIFT:'+rel);
    fs.mkdirSync(path.dirname(destination),{recursive:true});fs.copyFileSync(source,destination);
    supplemental.push({path:rel,gitBlobSha:actualBlob,executedFromCanonicalEntrypoint:false});
  }
  if(supplemental.length!==supplementalAllowlist.size||supplemental.some(row=>!supplementalAllowlist.has(row.path)))
    throw new Error('I66_SIGNED_SUPPLEMENTAL_CLOSURE_DRIFT');
  fs.writeFileSync(path.join(EVIDENCE,'approved-dormant-source.json'),JSON.stringify({gate:'I6.6',supplemental},null,2)+'\n');
}

function copyTree(src,dst){for(const e of fs.readdirSync(src,{withFileTypes:true})){if(e.name==='node_modules'||e.name==='.git'||e.name.endsWith('.local'))continue;const a=path.join(src,e.name),b=path.join(dst,e.name);if(e.isDirectory()){fs.mkdirSync(b,{recursive:true});copyTree(a,b);}else if(e.isFile()){fs.mkdirSync(path.dirname(b),{recursive:true});fs.copyFileSync(a,b);}}}
copyTree(FUNCTIONS_SRC,BACKEND);
// B4-003/B4-004/B4-005: stage scoped callable names in ONE immutable Preview package without deploying the backend.
// The executor deploys ONLY the Preview target; LIVE stays undeployed until I5.
const SCOPED_PREVIEW=process.env.GRAVICENTRA_B4_003_SCOPED_PREVIEW==='true';
const GOALS_PREVIEW=process.env.GRAVICENTRA_B4_003_GOALS_PREVIEW==='true';
if(GOALS_PREVIEW&&!SCOPED_PREVIEW)throw new Error('B4_003_GOALS_PREVIEW_REQUIRES_SCOPED_PREVIEW');
if(SCOPED_PREVIEW){
 // Retain the exact B4 condition as historically certified. An I6.6 builder
 // uses a separate explicit exception; no historical gate is reinterpreted.
 if(!['I6.5-B4-003','I6.5-B4-004','I6.5-B4-005'].includes(RELEASE_GATE)||BUILD_PREFIX!=='gi-i65-b4'||!ENVIRONMENT_REF.includes('preview')){
  if(RELEASE_GATE!=='I6.6'||BUILD_PREFIX!=='gi-i66'||!ENVIRONMENT_REF.includes('preview'))
   throw new Error('B4_003_SCOPED_PREVIEW_BOUNDARY_DENIED');
 }
 const entry=path.join(BACKEND,'bootstrap.js');
 const base=read(entry);
 const alreadyIntegrated=base.includes("require('./b4-003-scoped-policy-callable')");
 if(base.includes('b4-003-scoped-policy-callable')&&!alreadyIntegrated)
  throw new Error('B4_003_SCOPED_EXPORT_DUPLICATE');
 if(!alreadyIntegrated)
  fs.writeFileSync(entry,base+'\n// B4-003 dual-name source; executor deploys Preview only.\nObject.assign(module.exports,require(\'./b4-003-scoped-policy-callable\'));\n');
 fs.writeFileSync(path.join(EVIDENCE,'scoped-preview-authorization.json'),JSON.stringify({gate:RELEASE_GATE,stagedExports:['orbit360ScopedPolicyReadPreview','orbit360ScopedPolicyRead'],deployedExport:'orbit360ScopedPolicyReadPreview',liveExportDeployed:false,sourceOnlyStaged:true,sharedRulesDeploy:false,livePromotion:false,realDataWrites:0})+'\n');
}


/* Private, five-file allowlist. Never serve role-restricted HTML from Hosting. */
const academyFiles=['manual-maestro.html','capacitacion-tecnica-interna.html','capacitacion-crm.html','manual-integraciones.html','comparativa-ia.html'];
const academySource=path.join(SRC,'docs'),academyPrivate=path.join(BACKEND,'secure-academia-manuals');
fs.mkdirSync(academyPrivate,{recursive:true});
for(const file of academyFiles){
 const input=path.join(academySource,file),out=path.join(academyPrivate,file);
 if(!fs.existsSync(input)||!fs.statSync(input).isFile()||fs.lstatSync(input).isSymbolicLink())throw new Error('ACADEMIA_MANUAL_SOURCE_MISSING_OR_UNSAFE:'+file);
 const html=fs.readFileSync(input,'utf8');
 if(!/^<!DOCTYPE html>/i.test(html)||!/<\/html>\s*$/i.test(html))throw new Error('ACADEMIA_MANUAL_INVALID:'+file);
 fs.copyFileSync(input,out);
 if(fs.existsSync(path.join(SITE,'docs',file)))throw new Error('ACADEMIA_ROLE_RESTRICTED_MANUAL_PUBLICLY_EXPOSED:'+file);
}

const TENANT_ASSETS=path.join(SRC,'assets','tenant');
if(fs.existsSync(TENANT_ASSETS)) copyTree(TENANT_ASSETS,path.join(SITE,'assets','tenant'));
for(const p of ['package.json','package-lock.json','bootstrap.js','product-active-role-contract.js','product-insurer-credentials.js']) if(!fs.existsSync(path.join(BACKEND,p)))throw new Error('BACKEND_REQUIRED_FILE_MISSING:'+p);

let raw=JSON.parse(read(publicConfigPath)); let result=raw&&raw.result||{}; let cfg=result.sdkConfig;
if(!cfg&&typeof result.fileContents==='string'){const m=result.fileContents.match(/initializeApp\((\{.*?\})\)/s);if(m)cfg=JSON.parse(m[1]);}
if(!cfg||typeof cfg!=='object')throw new Error('PUBLIC_FIREBASE_SDK_CONFIG_INVALID');
for(const k of ['apiKey','authDomain','projectId','appId']) if(!String(cfg[k]||'').trim())throw new Error('PUBLIC_FIREBASE_CONFIG_INCOMPLETE:'+k);
if(cfg.projectId!==PROJECT_ID)throw new Error('PUBLIC_FIREBASE_PROJECT_MISMATCH');
const canonical=Object.fromEntries(['apiKey','authDomain','projectId','appId','storageBucket'].map(k=>[k,cfg[k]||'']));
const cfgHash=crypto.createHash('sha256').update(JSON.stringify(Object.fromEntries(Object.entries(canonical).sort()))).digest('hex');
const buildId=`${BUILD_PREFIX}-${SOURCE_SHA.slice(0,12)}-${cfgHash.slice(0,12)}`;
const payload={scopedReadPreviewCandidate:SCOPED_PREVIEW,goalParticipationPreviewCandidate:GOALS_PREVIEW,enabled:true,environmentRef:ENVIRONMENT_REF,tenantHint:TENANT_HINT,projectId:cfg.projectId,authDomain:cfg.authDomain,appId:cfg.appId,apiKey:cfg.apiKey,storageBucket:cfg.storageBucket||'',buildId,sourceSha:SOURCE_SHA,hydrationContractVersion:'fase-a-i2-20260919.5-team-canonical-required',hydrationContractSource:'recovery/fase-a-clean-20260831',requiredCollections:canonicalRequired,optionalCollections:runtimeOptional};
fs.writeFileSync(path.join(SITE,'product-runtime-config.js'),'/* Generated only inside the certified I6.1 successor artifact. Public Firebase Web config; no secrets. */\nwindow.__ORBIT360_PRODUCT_PUBLIC_CONFIG__ = Object.freeze('+JSON.stringify(payload)+');\n');
fs.writeFileSync(path.join(EVIDENCE,'hydration-configuration-binding.json'),
 JSON.stringify({schema:'GRAVICENTRA_HYDRATION_SOURCE_BINDING_V1',sourceSha:SOURCE_SHA,required:canonicalRequired,
  runtimeOptional,secureServiceExcluded:[...separateSecureService].filter(k=>canonicalOptional.includes(k)),
  generatedExact:JSON.stringify(payload.requiredCollections)===JSON.stringify(canonicalRequired)
    &&JSON.stringify(payload.optionalCollections)===JSON.stringify(runtimeOptional),
  productionModified:false,firestoreRulesModified:false},null,2)+'\n');
fs.mkdirSync(path.join(SITE,'__recovery__'),{recursive:true});fs.writeFileSync(path.join(SITE,'__recovery__/build.json'),JSON.stringify({product:'Gravicentra Insurance',gate:RELEASE_GATE,sourceSha:SOURCE_SHA,buildId,environmentRef:ENVIRONMENT_REF})+'\n');
fs.writeFileSync(path.join(EVIDENCE,'public-config-descriptor.json'),JSON.stringify({projectId:cfg.projectId,authDomain:cfg.authDomain,appIdPresent:true,apiKeyPresent:true,storageBucketPresent:!!cfg.storageBucket,configSha256:cfgHash})+'\n');
if(!TENANT_BRANDING_SNAPSHOT_FILE||!fs.existsSync(TENANT_BRANDING_SNAPSHOT_FILE))throw new Error('TENANT_BRANDING_SNAPSHOT_FILE_REQUIRED');
const brandingSnapshot=JSON.parse(read(TENANT_BRANDING_SNAPSHOT_FILE));
if(
  brandingSnapshot.tenantId!==TENANT_HINT||
  !brandingSnapshot.branding||
  !String(brandingSnapshot.branding.displayName||'').trim()||
  !String(brandingSnapshot.branding.logo||'').trim()||
  !String(brandingSnapshot.branding.favicon||'').trim()||
  !/^[0-9a-f]{64}$/.test(String(brandingSnapshot.hash||''))
)throw new Error('TENANT_BRANDING_SNAPSHOT_INVALID');

const configuredFavicon=String(brandingSnapshot.branding.favicon).trim().replace(/^\/+/, '');
const tenantAssetPrefix='assets/tenant/'+TENANT_HINT+'/';
if(!configuredFavicon.startsWith(tenantAssetPrefix) ||
   !/^[a-z0-9_.-]+\.png$/i.test(configuredFavicon.slice(tenantAssetPrefix.length)) ||
   configuredFavicon.slice(tenantAssetPrefix.length).startsWith('.'))
  throw new Error('TENANT_PWA_FAVICON_PATH_NOT_REGISTERED');
const installIconPrefix=configuredFavicon.replace(/-\d+\.png$/i,'').replace(/\.png$/i,'');
const installIconPaths=[192,512].map(size=>({size,relative:installIconPrefix+'-'+size+'.png'}));
function verifyTenantPngIcon(icon){
  const file=path.join(SITE,icon.relative);
  if(!fs.existsSync(file)||fs.lstatSync(file).isSymbolicLink()||!fs.statSync(file).isFile())throw new Error('TENANT_PWA_ICON_MISSING:'+icon.size);
  const raw=fs.readFileSync(file);
  if(raw.length<33||!raw.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))||raw.toString('ascii',12,16)!=='IHDR'||
     raw.readUInt32BE(16)!==icon.size||raw.readUInt32BE(20)!==icon.size)
    throw new Error('TENANT_PWA_ICON_SIZE_OR_FORMAT_INVALID:'+icon.size);
  return crypto.createHash('sha256').update(raw).digest('hex');
}
const installedIconProof=installIconPaths.map(icon=>({size:icon.size,relative:icon.relative,sha256:verifyTenantPngIcon(icon)}));
const installedManifestPath=path.join(SITE,'manifest.webmanifest');
const installedManifest=JSON.parse(read(installedManifestPath));
if(installedManifest.id!=='/'||installedManifest.scope!=='/'||installedManifest.start_url!=='/')
  throw new Error('TENANT_PWA_APP_ID_SCOPE_DRIFT');
installedManifest.name='Gravicentra Insurance · '+String(brandingSnapshot.branding.displayName).trim();
installedManifest.icons=installIconPaths.map(icon=>({
  src:'/'+icon.relative+'?brand='+brandingSnapshot.hash.slice(0,12),
  sizes:icon.size+'x'+icon.size,
  type:'image/png',
  purpose:'any maskable'
}));
fs.writeFileSync(installedManifestPath,JSON.stringify(installedManifest,null,2)+'\n');
fs.writeFileSync(path.join(EVIDENCE,'tenant-pwa-icon-descriptor.json'),JSON.stringify({
  tenantId:TENANT_HINT,brandingHash:brandingSnapshot.hash,manifestPath:'/manifest.webmanifest',
  stablePwaId:'/',icons:installedIconProof
},null,2)+'\n');
const generatedBranding={
  schemaVersion:'gravicentra-tenant-branding-build-snapshot-v1',
  tenantId:TENANT_HINT,
  version:String(brandingSnapshot.version||''),
  hash:brandingSnapshot.hash,
  sourcePath:String(brandingSnapshot.sourcePath||''),
  sourceUpdatedAt:String(brandingSnapshot.sourceUpdatedAt||''),
  generatedAt:String(brandingSnapshot.generatedAt||''),
  branding:brandingSnapshot.branding
};
fs.mkdirSync(path.join(SITE,'data'),{recursive:true});
fs.writeFileSync(
  path.join(SITE,'data/tenant-public-branding-snapshot.generated.js'),
  '/* Generated inside certified artifact; public tenant branding, no secrets. */\nwindow.__ORBIT360_TENANT_BRANDING_SNAPSHOT__ = Object.freeze('+JSON.stringify(generatedBranding)+');\n'
);
let artifactIndex=read(path.join(SITE,'index.html'));
const brandingScript=/<script\s+src=["']core\/public-tenant-branding\.js[^"']*["']\s*><\/script>/i;
if(!brandingScript.test(artifactIndex))throw new Error('PUBLIC_BRANDING_SCRIPT_TAG_MISSING');
artifactIndex=artifactIndex.replace(
  brandingScript,
  '<script src="data/tenant-public-branding-snapshot.generated.js"></script>\n$&'
);
const iconLink=/(<link rel="icon"[^>]*href=")[^"]+("[^>]*>)/i;
const appleIconLink=/(<link rel="apple-touch-icon"[^>]*href=")[^"]+("[^>]*>)/i;
if(!iconLink.test(artifactIndex)||!appleIconLink.test(artifactIndex))throw new Error('TENANT_PWA_HTML_ICONS_MISSING');
artifactIndex=artifactIndex.replace(iconLink,(_,a,b)=>a+'/'+configuredFavicon+'?brand='+brandingSnapshot.hash.slice(0,12)+b)
  .replace(appleIconLink,(_,a,b)=>a+'/'+installIconPaths[0].relative+'?brand='+brandingSnapshot.hash.slice(0,12)+b);
fs.writeFileSync(path.join(SITE,'index.html'),artifactIndex);
fs.writeFileSync(
  path.join(EVIDENCE,'tenant-branding-snapshot-descriptor.json'),
  JSON.stringify({
    tenantId:TENANT_HINT,
    hash:brandingSnapshot.hash,
    version:brandingSnapshot.version,
    sourcePath:brandingSnapshot.sourcePath,
    sourceUpdatedAt:brandingSnapshot.sourceUpdatedAt
  })+'\n'
);

function pinReleaseRuntime(rel,replacements){
  const target=path.join(SITE,rel);
  let text=read(target);
  for(const [pattern,value,label] of replacements){
    if(!pattern.test(text)) throw new Error('RELEASE_RUNTIME_PIN_PATTERN_MISSING:'+rel+':'+label);
    text=text.replace(pattern,value);
  }
  fs.writeFileSync(target,text);
}
pinReleaseRuntime('core/pwa.js',[
  [/var RUNTIME_BUILD = '[^']+';/, "var RUNTIME_BUILD = '"+buildId+"';",'pwa-build'],
  [/var CRITICAL_RELEASE = '[^']+';/, "var CRITICAL_RELEASE = '"+buildId+"';",'pwa-critical']
]);
pinReleaseRuntime('sw.js',[
  [/var CACHE = '[^']+';/, "var CACHE = 'orbit360-"+buildId+"';",'sw-cache'],
  [/var BUILD = '[^']+';/, "var BUILD = '"+buildId+"';",'sw-build'],
  [/var CRITICAL_RELEASE = '[^']+';/, "var CRITICAL_RELEASE = '"+buildId+"';",'sw-critical']
]);

function bindBuildAssetsInIndex(){
  const target=path.join(SITE,'index.html');
  let html=read(target),bound=0;
  const bind=url=>{
    const raw=String(url||'');
    if(!raw||/^(?:https?:|data:|blob:|\/\/|#)/i.test(raw)||!/.(?:js|css)(?:[?#]|$)/i.test(raw))return raw;
    const hashAt=raw.indexOf('#'),hash=hashAt>=0?raw.slice(hashAt):'',base=hashAt>=0?raw.slice(0,hashAt):raw;
    const next=/([?&])orbitBuild=[^&#]*/.test(base)
      ? base.replace(/([?&])orbitBuild=[^&#]*/,'$1orbitBuild='+encodeURIComponent(buildId))
      : base+(base.includes('?')?'&':'?')+'orbitBuild='+encodeURIComponent(buildId);
    bound++;
    return next+hash;
  };
  html=html.replace(/(<script\b[^>]*\bsrc=["'])([^"']+)(["'])/gi,(m,a,u,z)=>a+bind(u)+z);
  html=html.replace(/(<link\b[^>]*\brel=["']stylesheet["'][^>]*\bhref=["'])([^"']+)(["'])/gi,(m,a,u,z)=>a+bind(u)+z);
  html=html.replace(/(<link\b[^>]*\bhref=["'])([^"']+\.css(?:[^"']*)?)(["'][^>]*\brel=["']stylesheet["'])/gi,(m,a,u,z)=>a+bind(u)+z);
  if(bound<10)throw new Error('BUILD_BOUND_ASSET_COUNT_TOO_LOW:'+bound);
  fs.writeFileSync(target,html);
  return bound;
}
const buildBoundAssetCount=bindBuildAssetsInIndex();

const freshnessHeaders=[
  {source:'/index.html',headers:[{key:'Cache-Control',value:'no-cache, no-store, must-revalidate, max-age=0'}]},
  {source:'/product-runtime-config.js',headers:[{key:'Cache-Control',value:'no-cache, no-store, must-revalidate, max-age=0'}]},
  {source:'/__recovery__/build.json',headers:[{key:'Cache-Control',value:'no-cache, no-store, must-revalidate, max-age=0'}]},
  {source:'/sw.js',headers:[{key:'Cache-Control',value:'no-cache, no-store, must-revalidate, max-age=0'}]},
  {source:'**/*.js',headers:[{key:'Cache-Control',value:'no-cache, must-revalidate, max-age=0'}]},
  {source:'**/*.css',headers:[{key:'Cache-Control',value:'no-cache, must-revalidate, max-age=0'}]}
];
fs.writeFileSync(path.join(BUNDLE,'firebase.json'),JSON.stringify({hosting:{site:HOSTING_SITE,public:'site',ignore:['firebase.json','backend/**','**/.*','**/node_modules/**'],headers:freshnessHeaders,rewrites:[{source:'**',destination:'/index.html'}]}})+'\n');
fs.writeFileSync(path.join(BUNDLE,'.firebaserc'),JSON.stringify({projects:{default:PROJECT_ID}})+'\n');
function manifest(root,out){const files=[];const walk=d=>{for(const e of fs.readdirSync(d,{withFileTypes:true})){const p=path.join(d,e.name);if(e.isDirectory()&&e.name!=='node_modules')walk(p);else if(e.isFile())files.push(p);}};walk(root);files.sort();const rows=files.map(p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex')+'  '+path.relative(root,p).split(path.sep).join('/'));const text=rows.join('\n')+'\n';fs.writeFileSync(out,text);return{count:rows.length,digest:crypto.createHash('sha256').update(text).digest('hex')};}
const siteM=manifest(SITE,path.join(EVIDENCE,'site-manifest.sha256')); const backendM=manifest(BACKEND,path.join(EVIDENCE,'backend-manifest.sha256')); const bundleM=manifest(BUNDLE,path.join(EVIDENCE,'bundle-manifest.sha256'));
const output={buildId,buildBoundAssetCount,hostedFileCount:siteM.count,hostedPayloadDigest:siteM.digest,backendFileCount:backendM.count,backendSourceDigest:backendM.digest,bundleFileCount:bundleM.count,bundleDigest:bundleM.digest,reachableProductFiles:seen.size};
fs.writeFileSync(path.join(EVIDENCE,'package-output.json'),JSON.stringify(output)+'\n'); console.log(JSON.stringify(output));
