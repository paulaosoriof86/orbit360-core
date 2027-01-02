/* Gravicentra Insurance · lector del calendario de marketing.
   Convierte filas de Excel/CSV en piezas. Entiende el registro orgánico con
   fecha, estado e historial dentro de una misma celda, y la plantilla simple.
   No escribe nada: la confirmación y las reglas están en el servidor. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else { root.Orbit = root.Orbit || {}; root.Orbit.marketingImport = api; }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const limpio = v => String(v == null ? '' : v).replace(/\r\n?/g, '\n').trim();
  const norm = v => limpio(v).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const COLUMNAS = [
    ['codigo', ['id', 'codigo', 'codigo contenido']], ['pais', ['pais']], ['fecha', ['fecha ventana local', 'fecha programada', 'fecha']],
    ['hora', ['hora local', 'hora sugerida', 'hora']], ['canal', ['canal', 'red social', 'red', 'plataforma']],
    ['titulo', ['tema titular', 'tema gancho', 'titulo', 'titular', 'tema', 'contenido']], ['audiencia', ['audiencia', 'segmento']],
    ['etapa', ['etapa', 'funnel']], ['objetivo', ['objetivo']], ['pilar', ['pilar', 'enfoque']], ['formato', ['formato', 'pieza', 'tipo']],
    ['pruebaRequerida', ['prueba requerida']], ['cta', ['cta', 'llamado']], ['estado', ['estado al corte', 'estado']], ['url', ['url publica', 'url', 'enlace publicado']],
    ['copy', ['copy', 'texto']], ['hashtags', ['hashtags']], ['porQueAhora', ['por que ahora']], ['textoAlternativo', ['texto alternativo', 'alt']],
    ['medios', ['medios', 'imagen', 'imagenes']], ['nota', ['nota', 'notas']], ['proveedor', ['programada en', 'proveedor']], ['proveedorRef', ['referencia de programacion']], ['fuente', ['fuente registro', 'fuente']]
  ];
  function mapear(encabezado) {
    const h = encabezado.map(norm), usado = new Set(), m = {};
    // Primero coincidencia exacta; después «empieza con», para encabezados con fecha de corte.
    for (const exacta of [true, false]) for (const [campo, nombres] of COLUMNAS) {
      if (m[campo] != null) continue;
      for (const n of nombres) { const i = h.findIndex((x, j) => x && !usado.has(j) && (exacta ? x === n : x.startsWith(n + ' '))); if (i >= 0) { m[campo] = i; usado.add(i); break; } }
    }
    return m;
  }
  function fechaDe(v) {
    if (v instanceof Date && !isNaN(v)) return v.toISOString().slice(0, 10);
    if (typeof v === 'number' && v > 25000 && v < 90000) return new Date(Math.round((v - 25569) * 864e5)).toISOString().slice(0, 10);
    const s = limpio(v); let m = /(20\d{2})-(\d{1,2})-(\d{1,2})/.exec(s), y, mo, d;
    if (m) [, y, mo, d] = m; else { m = /^(\d{1,2})\/(\d{1,2})\/(20\d{2})/.exec(s); if (!m) return ''; [, d, mo, y] = m; }
    const iso = `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`, t = new Date(iso + 'T00:00:00Z');
    return !isNaN(t) && t.toISOString().slice(0, 10) === iso ? iso : '';
  }
  function horaDe(v, respaldo) {
    if (typeof v === 'number' && v >= 0 && v < 1) { const t = Math.round(v * 1440); return String(Math.floor(t / 60)).padStart(2, '0') + ':' + String(t % 60).padStart(2, '0'); }
    for (const s of [limpio(v), limpio(respaldo)]) { const m = /(?:^|\D)([01]?\d|2[0-3]):([0-5]\d)/.exec(s); if (m) return m[1].padStart(2, '0') + ':' + m[2]; }
    return '';
  }
  const CANALES = [['instagram stories', 'Instagram Stories'], ['instagram reels', 'Instagram Reels'], ['instagram', 'Instagram Feed'], ['facebook', 'Facebook'], ['linkedin', 'LinkedIn'], ['whatsapp', 'WhatsApp'], ['email', 'Email'], ['correo', 'Email'], ['tiktok', 'TikTok'], ['youtube', 'YouTube']];
  const canalDe = v => { const n = norm(v), c = CANALES.find(x => n.startsWith(x[0])); return c ? c[1] : ''; };
  const ESTADO_SIMPLE = { idea: 'borrador', borrador: 'borrador', 'por aprobar': 'por_aprobar', pendiente: 'por_aprobar', aprobado: 'por_aprobar', aprobada: 'por_aprobar', programado: 'programada', programada: 'programada', publicado: 'publicada', publicada: 'publicada', medido: 'publicada', reserva: 'reserva', diferido: 'diferida', diferida: 'diferida', 'por comprobar': 'por_verificar', 'fecha pasada': 'vencida', vencida: 'vencida' };
  /* El historial va de lo más nuevo a lo más viejo: manda la primera señal. */
  function estadoDe(texto, url, fecha, hoy) {
    const simple = ESTADO_SIMPLE[norm(texto)], s = norm(texto);
    let e = simple || '';
    if (!e) {
      const señales = [['diferida', /\bdiferid[oa]\b/], ['vencida', /historico estacional|ventana objetivo [\d ]*(gt |co )?vencida|vencida sin (programacion|salida)/], ['reserva', /reserva excluyente/],
        ['programada', /programacion verificada|\bscheduled\b|pending autopublicacion/], ['por_verificar', /\bpublicado\b|buffer sent|\bsent\b/]]
        .map(([k, r]) => [k, s.search(r)]).filter(x => x[1] >= 0).sort((a, b) => a[1] - b[1]);
      e = señales.length ? señales[0][0] : 'borrador';
    }
    // Un enlace con fecha futura es de una salida anterior ya retirada.
    if (url && !(fecha > hoy)) return 'publicada';
    if (e === 'publicada') return 'por_verificar';
    if (e === 'programada' && fecha && fecha < hoy) return 'por_verificar';
    if (['borrador', 'por_aprobar'].includes(e) && fecha && fecha < hoy) return 'vencida';
    return e;
  }
  function referenciaDe(texto) {
    // Solo la referencia propia; «GT-032 ya programada (…)» pertenece a otra pieza.
    const s = limpio(texto).replace(/[A-Z]{2}-\d{3} (?:ya programada|vigente)[^\n.;]*/g, '');
    const b = /\bID\s+([0-9a-f]{24})\b/.exec(s) || /\bBuffer(?: sent)?[^\n]{0,80}?\b([0-9a-f]{24})\b/.exec(s); if (b) return { proveedor: 'Buffer', proveedorRef: b[1] };
    const m = /Metricool[^\n]*?\bID\s+(\d{9}(?:\s*\/\s*\d{9})*)/.exec(s); return m ? { proveedor: 'Metricool', proveedorRef: m[1].replace(/\s+/g, '') } : { proveedor: '', proveedorRef: '' };
  }
  function leerMatriz(matriz, opciones) {
    const hoy = (opciones && opciones.hoy) || new Date().toISOString().slice(0, 10);
    let fila0 = -1, mapa = null;
    for (let i = 0; i < Math.min(matriz.length, 12); i++) { const m = mapear(matriz[i] || []); if (m.titulo != null && m.canal != null && m.fecha != null) { fila0 = i; mapa = m; break; } }
    if (!mapa) return { reconocida: false, filas: [] };
    const filas = [];
    for (let i = fila0 + 1; i < matriz.length; i++) {
      const r = matriz[i] || [], v = k => mapa[k] == null ? '' : r[mapa[k]], titulo = limpio(v('titulo'));
      if (!titulo) continue;
      const fecha = fechaDe(v('fecha')), url = /^https:\/\//.test(limpio(v('url'))) ? limpio(v('url')) : '', crudo = limpio(v('estado')), propia = limpio(v('proveedorRef')), ref = propia ? { proveedor: limpio(v('proveedor')), proveedorRef: propia } : referenciaDe(crudo);
      const canal = canalDe(v('canal')), pais = (/\b(GT|CO)\b/.exec(limpio(v('pais')).toUpperCase()) || [])[1] || (/guatemala/i.test(v('pais')) ? 'GT' : /colombia/i.test(v('pais')) ? 'CO' : '');
      const estado = estadoDe(crudo, url, fecha, hoy), vigente = estado === 'publicada' ? url : '', ultima = crudo.split(/\n\s*HIST[ÓO]RICO/)[0].trim();
      const f = { codigo: limpio(v('codigo')).toUpperCase() || ('IMP-' + fecha.replace(/-/g, '') + '-' + canal.replace(/\s/g, '').toUpperCase().slice(0, 14) + '-' + (i + 1)), pais, fecha, hora: horaDe(v('hora'), v('fecha')), canal, titulo, url: vigente, estado, proveedor: ref.proveedor, proveedorRef: ref.proveedorRef,
        medios: limpio(v('medios')).split(/[\s,;]+/).filter(x => /^https:\/\//.test(x)), nota: limpio(v('nota')) || (ESTADO_SIMPLE[norm(crudo)] ? '' : ultima.slice(0, 900)) + (url && !vigente ? '\nEnlace de una salida anterior: ' + url : '') };
      for (const k of ['audiencia', 'etapa', 'objetivo', 'pilar', 'formato', 'pruebaRequerida', 'cta', 'copy', 'hashtags', 'porQueAhora', 'textoAlternativo', 'fuente']) f[k] = limpio(v(k));
      filas.push(f);
    }
    return { reconocida: true, filas };
  }
  /* Un libro puede traer muchas pestañas de trabajo. Se elige una sola: la que
     tenga más piezas con código, para no duplicar versiones anteriores. */
  function leerLibro(hojas, opciones) {
    const leidas = hojas.map(h => Object.assign({ hoja: h.nombre }, leerMatriz(h.matriz, opciones))).filter(h => h.reconocida && h.filas.length);
    const preferida = leidas.find(h => /ORGANICO|CALENDARIO GRAVICENTRA/i.test(h.hoja.normalize('NFD').replace(/[\u0300-\u036f]/g, '')));
    const elegida = preferida || leidas.slice().sort((a, b) => b.filas.length - a.filas.length)[0];
    return elegida ? { hoja: elegida.hoja, filas: elegida.filas, otras: leidas.filter(h => h !== elegida).map(h => h.hoja) } : { hoja: '', filas: [], otras: [] };
  }
  function leerCSV(texto) {
    const s = String(texto).replace(/^\uFEFF/, ''), linea = s.split('\n')[0], sep = [',', ';', '\t'].sort((a, b) => linea.split(b).length - linea.split(a).length)[0];
    const out = []; let f = [], c = '', q = false;
    for (let i = 0; i < s.length; i++) { const x = s[i]; if (q) { if (x === '"') { if (s[i + 1] === '"') { c += '"'; i++; } else q = false; } else c += x; } else if (x === '"') q = true; else if (x === sep) { f.push(c); c = ''; } else if (x === '\n') { f.push(c.replace(/\r$/, '')); out.push(f); f = []; c = ''; } else c += x; }
    if (c || f.length) { f.push(c); out.push(f); }
    return out;
  }
  return Object.freeze({ leerMatriz, leerLibro, leerCSV, estadoDe, referenciaDe, fechaDe, horaDe });
});
