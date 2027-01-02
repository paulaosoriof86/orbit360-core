// Arma la demostración en una carpeta: node contigo-portal/demo/build.cjs SALIDA (necesita esbuild).
// El navegador ejecuta las reglas reales del servidor sobre una base en memoria.
const fs = require('node:fs'), path = require('node:path'), esbuild = require(process.env.ESBUILD || 'esbuild');
const aqui = __dirname, raiz = path.join(aqui, '../..'), sale = path.resolve(process.argv[2] || 'demo-contigo'), pub = path.join(raiz, 'contigo-portal/public'), plat = path.join(raiz, 'orbit360-platform');
const vacio = { name: 'demo', setup(b) { b.onResolve({ filter: /^(node:crypto|firebase-functions\/v2\/https|firebase-admin\/.*|\.\/product-operational-domain)$/ }, a => ({ path: a.path === 'node:crypto' ? path.join(aqui, 'cripto.js') : a.path.startsWith('firebase-functions') ? path.join(aqui, 'https.js') : path.join(aqui, 'nada.js') })); } };
fs.rmSync(sale, { recursive: true, force: true }); fs.cpSync(pub, path.join(sale, 'cliente'), { recursive: true }); ['sw.js', 'manifest.webmanifest', 'acceso.js', 'config.js'].forEach(f => fs.rmSync(path.join(sale, 'cliente', f)));
esbuild.build({ entryPoints: [path.join(aqui, 'datos.js')], bundle: true, format: 'iife', globalName: 'Demostracion', platform: 'browser', outfile: path.join(sale, 'servidor.js'), plugins: [vacio], charset: 'utf8' }).then(resto);
function resto() {
  const puente = fs.readFileSync(path.join(aqui, 'puente.js'), 'utf8'); fs.writeFileSync(path.join(sale, 'puente.js'), puente);
  const html = fs.readFileSync(path.join(pub, 'index.html'), 'utf8').replace(/<link rel="manifest".*\n/, '').replace('<script src="config.js"></script>\n<script src="acceso.js"></script>', '<script src="../puente.js"></script>'); fs.writeFileSync(path.join(sale, 'cliente/index.html'), html);
  fs.mkdirSync(path.join(sale, 'equipo/assets/premium/v1'), { recursive: true }); const js = path.join(plat, 'modules/riesgos.js'); if (fs.existsSync(js)) {
    const t = fs.readFileSync(js, 'utf8'); fs.writeFileSync(path.join(sale, 'equipo/riesgos.js'), t); ['tokens', 'base', 'riesgos'].forEach(f => fs.copyFileSync(path.join(plat, 'styles', f + '.css'), path.join(sale, 'equipo', f + '.css'))); fs.copyFileSync(path.join(aqui, 'equipo.html'), path.join(sale, 'equipo/index.html')); fs.readdirSync(path.join(plat, 'assets/premium/v1')).filter(f => f.endsWith('.webp') && !/fondo/.test(f) && (t + fs.readFileSync(path.join(raiz, 'functions/contigo-risk-contract.js'), 'utf8')).includes(`'${f.slice(0, -5)}'`)).forEach(f => fs.copyFileSync(path.join(plat, 'assets/premium/v1', f), path.join(sale, 'equipo/assets/premium/v1', f)));
  }
  fs.copyFileSync(path.join(aqui, 'index.html'), path.join(sale, 'index.html'));
}
