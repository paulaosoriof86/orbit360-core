// Diseño premium: sin datos de ejemplo, sin escrituras y con todos sus recursos presentes.
const t=require('node:test'),a=require('node:assert'),fs=require('fs'),p=require('path');
const R=p.join(__dirname,'../orbit360-platform'),l=f=>fs.readFileSync(p.join(R,f),'utf8');
const js=l('core/premium.js'),base=l('core/premium-base.js'),css=l('styles/premium.css'),html=l('index.html');
t('se carga después de la autenticación y antes de la PWA',()=>{const i=s=>html.indexOf(s);a.ok(i('styles/premium.css')>i('styles/v1197-empalme.css'));a.ok(i('core/premium-base.js')>i('core/auth-product-runtime-p0.js')&&i('core/premium.js')>i('core/premium-base.js')&&i('core/pwa.js')>i('core/premium.js'))});
t('no escribe ni pide lecturas',()=>a.doesNotMatch(js+base,/store\.(insert|update|remove|setPref)\(|_ensureCollections|callFunction|fetch\(|localStorage/));
t('no contiene textos de ejemplo',()=>a.doesNotMatch(js+base+css,/Nogal|Valeria|ejemplo\.com|Sof[ií]a|datos de ejemplo/i));
t('todos los iconos y fondos existen',()=>{const D=p.join(R,'assets/premium/v1'),s=new Set;for(const m of js.matchAll(/(?:i|[\w-]+):'([a-z]+)'(?=[,}])/g))if(/^[a-z]{4,}$/.test(m[1]))s.add(m[1]);const ico=js.match(/const ICO=\{(.*?)\}/)[1];for(const m of ico.matchAll(/:'([^']+)'/g))a.ok(fs.existsSync(p.join(D,m[1]+'.webp')),m[1]);for(const m of css.matchAll(/url\(\.\.\/(assets[^)]+)\)/g))a.ok(fs.existsSync(p.join(R,m[1])),m[1]);for(const f of['orbit.mjs','fondo-giplatoc.webp','fondo-giplatoo.webp'])a.ok(fs.existsSync(p.join(D,f)),f)});
