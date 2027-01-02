/* ============================================================
   Gravicentra Insurance · montaje de las piezas de marketing
   Une foto, logotipo, textos y pie legal en un lienzo del navegador.
   Sin red ni guardado: la pantalla decide qué hacer con el resultado.
   ============================================================ */
window.Orbit = window.Orbit || {};
Orbit.marketingMontaje = (function () {
  const W = 1080, TIT = "'Manrope',system-ui,sans-serif", TXT = "'Source Sans 3',system-ui,sans-serif";
  const esHistoria = canal => /Stories|Reels|TikTok/.test(String(canal || ''));
  const fuentes = () => document.fonts ? Promise.all([`700 60px ${TIT}`, `600 36px ${TXT}`].map(f => document.fonts.load(f).catch(() => {}))) : Promise.resolve();
  const cargar = src => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error('No se pudo abrir esa imagen.')); i.src = src; });
  function renglones(x, texto, ancho) {
    const out = [];
    String(texto || '').split('\n').forEach(linea => { let l = ''; linea.split(/\s+/).filter(Boolean).forEach(p => { const n = l ? l + ' ' + p : p; if (l && x.measureText(n).width > ancho) { out.push(l); l = p; } else l = n; }); if (l) out.push(l); });
    return out;
  }
  // Devuelve los avisos que la persona debe resolver antes de guardar.
  function dibujar(lienzo, o) {
    const alta = !!o.historia, H = alta ? 1920 : 1350, x = lienzo.getContext('2d'), M = 62, avisos = [], claro = o.fondo === 'claro';
    lienzo.width = W; lienzo.height = H; x.fillStyle = '#fff'; x.fillRect(0, 0, W, H); x.textBaseline = 'alphabetic';
    // En historias, la red tapa los extremos: el logotipo y el pie se corren hacia adentro.
    const cab = alta ? 400 : 168, bajo = alta ? 250 : 30, pie = o.pie.slice(0, 2), altoPie = 22 + pie.length * 41 + bajo;
    const e = Math.min(330 / o.logo.width, 112 / o.logo.height), lh = o.logo.height * e; x.drawImage(o.logo, M, cab - (alta ? 30 + lh : (168 + lh) / 2), o.logo.width * e, lh);
    const libre = H - cab - altoPie, minFoto = Math.round(libre * 0.45), izq = M + 44, an = W - izq - M;
    let t = alta ? 78 : 68, b;
    for (; ; t -= 4) {
      x.font = `700 ${t}px ${TIT}`; const tit = renglones(x, o.titulo, an); x.font = `600 36px ${TXT}`; const baj = renglones(x, o.bajada, an); x.font = `700 29px ${TIT}`; const ant = renglones(x, String(o.antetitulo || '').toUpperCase(), an);
      const ancha = (x.font = `700 ${t}px ${TIT}`, tit.some(l => x.measureText(l).width > an + 1));
      b = { tit, baj, ant, alto: 42 + ant.length * 36 + (ant.length ? 12 : 0) + tit.length * t * 1.12 + (baj.length ? 18 + baj.length * 46 : 0) + 42 };
      if ((b.alto <= libre - minFoto && tit.length <= 4 && !ancha) || t <= 44) { if (b.alto > libre - minFoto || ancha) avisos.push('El texto es largo para la pieza. Acórtalo.'); break; }
    }
    const altoTx = Math.min(b.alto, libre), altoFoto = libre - altoTx;
    const s = Math.max(W / o.foto.width, altoFoto / o.foto.height), sw = W / s, sh = altoFoto / s, foco = Math.min(1, Math.max(0, o.foco == null ? 0.35 : o.foco));
    if (s > 1.6) avisos.push('La foto es pequeña y se verá borrosa.');
    x.drawImage(o.foto, (o.foto.width - sw) / 2, (o.foto.height - sh) * foco, sw, sh, 0, cab, W, altoFoto);
    let y = cab + altoFoto; x.fillStyle = claro ? '#F4F5F7' : '#111111'; x.fillRect(0, y, W, altoTx); x.fillStyle = o.color; x.fillRect(M, y + 42, 12, altoTx - 84);
    y += 42; x.fillStyle = claro ? o.color : '#D9DDE2'; x.font = `700 29px ${TIT}`; b.ant.forEach(l => { y += 36; x.fillText(l, izq, y - 8); }); if (b.ant.length) y += 12;
    x.fillStyle = claro ? '#111111' : '#ffffff'; x.font = `700 ${t}px ${TIT}`; b.tit.forEach(l => { y += t * 1.12; x.fillText(l, izq, y - t * 0.24); });
    if (b.baj.length) { y += 18; x.font = `600 36px ${TXT}`; b.baj.forEach(l => { y += 46; x.fillText(l, izq, y - 12); }); }
    x.textAlign = 'center'; y = cab + libre + 22;
    pie.forEach((l, i) => { let f = 31; x.fillStyle = i ? '#575F69' : '#111111'; do { x.font = i ? `600 ${f}px ${TXT}` : `700 ${f}px ${TIT}`; f--; } while (f > 18 && x.measureText(l).width > W - 80); y += 41; x.fillText(l, W / 2, y - 10); });
    x.textAlign = 'left'; return avisos;
  }
  function exportar(lienzo) {
    const m = document.createElement('canvas'); m.width = 320; m.height = Math.round(320 * lienzo.height / lienzo.width); const x = m.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(lienzo, 0, 0, m.width, m.height);
    return { datos: lienzo.toDataURL('image/jpeg', 0.9), mini: m.toDataURL('image/jpeg', 0.72) };
  }
  return { dibujar, exportar, cargar, fuentes, esHistoria };
})();
