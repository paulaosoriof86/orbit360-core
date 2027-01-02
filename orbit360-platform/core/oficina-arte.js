/* ============================================================
   Gravicentra Insurance · figuras de la Oficina
   Personas y sala realistas, en los colores de la plataforma. Son figuras
   creadas para la Oficina: no representan a nadie del equipo. Si Dirección
   pone la foto real de una persona que lo aceptó, reemplaza al retrato.
   Solo dibuja: no lee datos ni ejecuta tareas.
   ============================================================ */
window.Orbit = window.Orbit || {};
Orbit.oficinaArte = (function () {
  // Cada lámina tiene 9 × 4 figuras, en este mismo orden.
  const FIGURAS = 'assets/oficina/figuras.webp', PARPADEO = 'assets/oficina/parpadeo.webp', RETRATOS = 'assets/oficina/retratos.webp', SALA = 'assets/oficina/sala.webp';
  // id: icono del puesto
  const QUIEN = {
    alys: 'tablero', cautelia: 'balanza', amalia: 'bandeja', celia: 'sobre', custodia: 'caja', aurora: 'mapa', lumina: 'paleta', metria: 'barras', comunia: 'megafono',
    nexia: 'diana', calia: 'credencial', alys_atencion: 'telefono', certia: 'medidor', portia: 'enchufe', primia: 'calculadora', valia: 'plantilla', claria: 'balanza', ampara: 'siniestros',
    emilia: 'polizas', endora: 'docx', insperia: 'vehiculos', carmina: 'pagos', concilia: 'cadena', causia: 'monedas', livia: 'recibo', tesora: 'cajafuerte', docelia: 'carpeta',
    savia: 'birrete', trazia: 'reloj', vigilia: 'riesgo', seguria: 'candado', nexora: 'engranaje', renata: 'renovar', vozia: 'campana', fidela: 'apreton', alianzia: 'alianzas'
  };
  const ORDEN = Object.keys(QUIEN), IZQUIERDA = new Set('celia aurora comunia alys_atencion portia valia emilia insperia causia tesora docelia vigilia nexora fidela'.split(' '));
  let fotos = {};
  const sitio = id => Math.max(0, ORDEN.indexOf(id));
  const lamina = (src, id) => { const n = sitio(id); return `background-image:url(${src});background-position:${(n % 9 * 12.5).toFixed(1)}% ${(Math.floor(n / 9) * 100 / 3).toFixed(3)}%`; };
  const foto = id => Object.prototype.hasOwnProperty.call(fotos, id) ? fotos[id] : '';
  const figura = (id, pose) => `<i class="ofa" data-pose="${pose || 'trabaja'}" aria-hidden="true"><i class="ofa-cuerpo" style="${lamina(FIGURAS, id)}"><i class="ofa-ojo${IZQUIERDA.has(id) ? ' izq' : ''}" style="${lamina(PARPADEO, id)}"></i></i></i>`;
  const busto = id => foto(id) ? `<img class="ofa-foto" src="${foto(id)}" alt="">` : `<i class="ofa-busto" aria-hidden="true" style="${lamina(RETRATOS, id)}"></i>`;
  const sala = () => `<img class="ofa-sala" src="${SALA}" alt="">`;
  // Solo entran imágenes ya comprobadas por el servidor.
  const ponerFotos = f => { fotos = Object.fromEntries(Object.entries(f || {}).filter(([id, x]) => ORDEN.includes(id) && /^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/.test(x))); };
  return { figura, busto, sala, foto, ponerFotos, icono: id => QUIEN[id] || QUIEN.alys };
})();
