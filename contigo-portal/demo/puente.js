// Une cada pantalla de la demostración con el servidor en memoria de la página principal.
(() => {
  const espera = new Map(); let n = 0, quien = new URLSearchParams(location.search).get('q') || 'familia';
  addEventListener('message', e => { if (e.source !== parent || !e.data || !espera.has(e.data.id)) return; const [ok, mal] = espera.get(e.data.id); espera.delete(e.data.id); e.data.error ? mal(Object.assign(new Error(e.data.error), { codigo: e.data.codigo })) : ok(e.data.r); });
  const pide = (de, accion, datos) => new Promise((ok, mal) => { const id = ++n; espera.set(id, [ok, mal]); parent.postMessage({ id, de, accion, datos }, '*'); });
  window.Puente = { pide }; window.CONTIGO = { demo: true };
  const correo = { familia: 'familia@ejemplo.com', empresa: 'empresa@ejemplo.com' }; let fn;
  const yo = () => ({ correo: correo[quien], verificado: true }), entra = async () => fn(yo());
  window.Acceso = { escuchar: async f => { fn = f; setTimeout(() => f(quien === 'nadie' ? null : yo()), 0); }, entrar: async c => { quien = /empresa/.test(c) ? 'empresa' : 'familia'; await entra(); }, crear: async c => { quien = /empresa/.test(c) ? 'empresa' : 'familia'; await entra(); }, verificar: async () => {}, recuperar: async () => {}, refrescar: async () => yo(), salir: async () => { fn(null); }, llamar: (accion, datos) => pide(quien, accion, datos) };
})();
