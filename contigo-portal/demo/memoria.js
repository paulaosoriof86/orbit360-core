// Firestore mínimo en memoria para la demostración. Ejecuta las mismas reglas del
// servidor en el navegador, con datos ficticios que se pierden al recargar.
const copia = x => x === undefined ? undefined : JSON.parse(JSON.stringify(x));
function crear() {
  const docs = new Map(); let n = 0;
  const snap = (r) => { const d = docs.get(r.path); return { exists: d !== undefined, id: r.id, ref: r, data: () => copia(d) }; };
  const poner = (r, x, o) => { docs.set(r.path, Object.assign({}, o && o.merge ? docs.get(r.path) : {}, copia(x))); };
  const nuevo = (r, x) => { if (docs.has(r.path)) throw Object.assign(new Error('ya existe'), { code: 6 }); poner(r, x); };
  const consulta = (path, fs, lim) => ({ where: (c, op, v) => consulta(path, [...fs, [c, op, v]], lim), limit: l => consulta(path, fs, l), get: async () => { let l = [...docs.keys()].filter(k => k.startsWith(path + '/') && !k.slice(path.length + 1).includes('/')).map(k => snap(doc(k))).filter(s => fs.every(([c, op, v]) => { const x = s.data()[c]; return op === '==' ? x === v : op === 'in' ? v.includes(x) : op === '>=' ? x >= v : false; })); if (lim) l = l.slice(0, lim); return { docs: l, size: l.length }; } });
  const doc = path => ({ path, id: path.split('/').pop(), collection: c => col(path + '/' + c), get: async () => snap(doc(path)), set: async (x, o) => poner(doc(path), x, o) });
  const col = path => Object.assign(consulta(path, [], 0), { doc: id => doc(path + '/' + (id || 'auto' + (++n))) });
  let cola = Promise.resolve();
  const runTransaction = fn => { const r = cola.then(async () => { const w = [], tx = { get: x => x.get(), set: (r, x, o) => w.push(() => poner(r, x, o)), create: (r, x) => w.push(() => nuevo(r, x)) }, v = await fn(tx); w.forEach(f => f()); return v; }); cola = r.catch(() => {}); return r; };
  return { collection: c => col(c), runTransaction, batch: () => { const w = []; return { set: (r, x, o) => w.push(() => poner(r, x, o)), create: (r, x) => w.push(() => nuevo(r, x)), commit: async () => { w.forEach(f => f()); } }; } };
}
module.exports = { crear };
